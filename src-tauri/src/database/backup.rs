use std::path::Path;

use rusqlite::{params, Connection, OpenFlags, OptionalExtension, TransactionBehavior};
use serde::Serialize;

use super::{migrations::link_legacy_practice_records, schema::initialize_database_schema};
use super::backup_progress::{DraftPreview, PendingPracticeRestore, PracticeProgress};

const APPLICATION_ID: i64 = 0x51504c54;
const VERSION: i64 = 5;
const PENDING_PROGRESS_KEY: &str = "pending_backup_practice_restore";
const TABLES: &[&str] = &[
    "subjects", "question_images", "question_banks", "questions", "practice_sessions", "practice_records",
    "answer_attempts", "wrong_book", "fsrs_state",
];

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupSummary {
    pub subjects: Vec<String>,
    pub banks: i64,
    pub questions: i64,
    pub attempts: i64,
    pub answers: i64,
    pub wrong_questions: i64,
    pub self_assessments: i64,
    pub exam_templates: i64,
    pub drafts: Vec<DraftPreview>,
    pub includes_progress: bool,
}

pub fn export_learning_backup(database: &Path, destination: &Path) -> Result<BackupSummary, String> {
    export_learning_backup_with_progress(database, destination, None)
}

pub fn export_learning_backup_with_progress(
    database: &Path, destination: &Path, progress: Option<PracticeProgress>,
) -> Result<BackupSummary, String> {
    let drafts = progress.as_ref().map(PracticeProgress::preview).transpose()?.unwrap_or_default();
    let directory = destination.parent().ok_or("请选择备份保存位置")?;
    let output = tempfile::NamedTempFile::new_in(directory).map_err(|error| error.to_string())?;
    let mut conn = Connection::open(output.path()).map_err(|error| error.to_string())?;
    initialize_database_schema(&conn)?;
    conn.execute_batch("PRAGMA trusted_schema = OFF; DELETE FROM ai_prompts;")
        .map_err(|error| error.to_string())?;
    attach_readonly(&conn, database)?;
    let mut result = copy_learning_data(&mut conn, false, VERSION, None)?;
    conn.execute_batch(
        "CREATE TABLE backup_practice_progress(id INTEGER PRIMARY KEY CHECK(id = 1), data TEXT NOT NULL)"
    ).map_err(|error| error.to_string())?;
    if let Some(progress) = progress {
        let payload = serde_json::to_string(&progress).map_err(|error| error.to_string())?;
        conn.execute("INSERT INTO backup_practice_progress(id, data) VALUES (1, ?1)", [payload])
            .map_err(|error| error.to_string())?;
        result.includes_progress = true;
        result.drafts = drafts;
    }
    conn.pragma_update(None, "application_id", APPLICATION_ID).map_err(|error| error.to_string())?;
    conn.pragma_update(None, "user_version", VERSION).map_err(|error| error.to_string())?;
    drop(conn);
    output.as_file().sync_all().map_err(|error| error.to_string())?;
    output.persist_noclobber(destination)
        .map_err(|error| format!("保存备份失败，请选择一个新文件名: {}", error.error))?;
    Ok(result)
}

pub fn restore_learning_backup(database: &Path, backup: &Path) -> Result<BackupSummary, String> {
    let mut conn = Connection::open(database).map_err(|error| error.to_string())?;
    conn.execute_batch("PRAGMA foreign_keys = ON; PRAGMA trusted_schema = OFF;")
        .map_err(|error| error.to_string())?;
    attach_readonly(&conn, backup)?;
    let version = read_backup_version(&conn)?;
    let progress = read_backup_progress(&conn, version)?;
    copy_learning_data(&mut conn, true, version, progress)
}

pub fn preview_learning_backup(
    database: &Path, backup: &Path,
) -> Result<(BackupSummary, Option<String>), String> {
    let mut conn = Connection::open_with_flags(database, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|error| error.to_string())?;
    conn.execute_batch("PRAGMA trusted_schema = OFF;").map_err(|error| error.to_string())?;
    attach_readonly(&conn, backup)?;
    let tx = conn.transaction().map_err(|error| error.to_string())?;
    let version = read_backup_version(&tx)?;
    for table in TABLES {
        if (*table != "subjects" || version != 1) && (*table != "question_images" || version >= 5) {
            check_backup_table(&tx, table, *table == "practice_records" && version < 3)?;
        }
    }
    let progress = read_backup_progress(&tx, version)?;
    let drafts = progress.as_ref().map(PracticeProgress::preview).transpose()?.unwrap_or_default();
    let mut summary = summarize(&tx, "source", version)?;
    summary.includes_progress = progress.is_some();
    summary.drafts = drafts;
    Ok((summary, check_restore_target(&tx).err()))
}

fn read_backup_version(conn: &Connection) -> Result<i64, String> {
    let signature: i64 = conn.query_row("PRAGMA source.application_id", [], |r| r.get(0))
        .map_err(|error| error.to_string())?;
    let version: i64 = conn.query_row("PRAGMA source.user_version", [], |r| r.get(0))
        .map_err(|error| error.to_string())?;
    if signature != APPLICATION_ID || !(1..=VERSION).contains(&version) {
        return Err("请选择本版本支持的 QuestPilot 学习备份文件".into());
    }
    Ok(version)
}

fn read_backup_progress(conn: &Connection, version: i64) -> Result<Option<PracticeProgress>, String> {
    if version < 4 {
        return Ok(None);
    }
    let table: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM pragma_table_list
         WHERE schema = 'source' AND name = 'backup_practice_progress' AND type = 'table')",
        [], |row| row.get(0),
    ).map_err(|error| error.to_string())?;
    if !table {
        return Err("备份缺少练习进度表".into());
    }
    let payload: Option<String> = conn.query_row(
        "SELECT data FROM source.backup_practice_progress WHERE id = 1", [], |row| row.get(0),
    ).optional().map_err(|error| error.to_string())?;
    payload.as_deref().map(serde_json::from_str).transpose()
        .map_err(|_| "备份中的练习进度格式无效".into())
}

pub fn pending_practice_restore(database: &Path) -> Result<Option<PendingPracticeRestore>, String> {
    if !database.is_file() {
        return Ok(None);
    }
    let conn = Connection::open_with_flags(database, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|error| error.to_string())?;
    let has_settings: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'settings')",
        [], |row| row.get(0),
    ).map_err(|error| error.to_string())?;
    if !has_settings {
        return Ok(None);
    }
    let payload: Option<String> = conn.query_row(
        "SELECT value FROM settings WHERE key = ?1", [PENDING_PROGRESS_KEY], |row| row.get(0),
    ).optional().map_err(|error| error.to_string())?;
    payload.as_deref().map(serde_json::from_str).transpose().map_err(|error| error.to_string())
}

pub fn acknowledge_practice_restore(database: &Path, receipt: &str) -> Result<(), String> {
    let conn = Connection::open(database).map_err(|error| error.to_string())?;
    conn.execute(
        "DELETE FROM settings WHERE key = ?1 AND json_extract(value, '$.receipt') = ?2",
        params![PENDING_PROGRESS_KEY, receipt],
    ).map_err(|error| error.to_string())?;
    Ok(())
}

fn attach_readonly(conn: &Connection, path: &Path) -> Result<(), String> {
    let path = path.canonicalize().map_err(|error| error.to_string())?;
    let mut uri = url::Url::from_file_path(&path).map_err(|_| "无法读取数据库文件路径")?;
    uri.query_pairs_mut().append_pair("mode", "ro");
    conn.execute("ATTACH DATABASE ?1 AS source", [uri.as_str()])
        .map_err(|error| format!("读取数据库失败: {error}"))?;
    Ok(())
}

fn check_restore_target(conn: &Connection) -> Result<(), String> {
    for table in TABLES {
        // Deleted questions can leave unused cached images behind.
        if *table == "question_images" { continue; }
        if count(conn, "main", table)? != 0 {
            return Err("当前数据库已有学习数据，请在空白学习数据库中恢复。".into());
        }
    }
    let has_settings: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM main.settings WHERE
         key = ?1 OR (key = 'exam_templates' AND value != '[]'))",
        [PENDING_PROGRESS_KEY], |row| row.get(0),
    ).map_err(|error| error.to_string())?;
    if has_settings {
        return Err("当前设备已有模拟卷模板或尚未完成的草稿恢复。".into());
    }
    Ok(())
}

fn check_backup_table(conn: &Connection, table: &str, legacy_summary: bool) -> Result<(), String> {
    let is_table: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM pragma_table_list WHERE schema = 'source' AND name = ?1 AND type = 'table')",
        [table], |row| row.get(0),
    ).map_err(|error| error.to_string())?;
    if !is_table { return Err(format!("备份缺少学习数据表 {table}")); }
    let schema_matches: bool = conn.query_row(
        "SELECT NOT EXISTS(
            SELECT name FROM pragma_table_info(?1, 'main') WHERE NOT (?2 AND name = 'session_id')
            EXCEPT SELECT name FROM pragma_table_info(?1, 'source')
         )",
        params![table, legacy_summary], |row| row.get(0),
    ).map_err(|error| error.to_string())?;
    if !schema_matches { return Err(format!("学习数据表 {table} 的版本不兼容")); }
    Ok(())
}

fn copy_learning_data(
    conn: &mut Connection, require_empty: bool, source_version: i64, progress: Option<PracticeProgress>,
) -> Result<BackupSummary, String> {
    let drafts = progress.as_ref().map(PracticeProgress::preview).transpose()?.unwrap_or_default();
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|error| error.to_string())?;
    if require_empty {
        check_restore_target(&tx)?;
        tx.execute("DELETE FROM settings WHERE key = 'exam_templates' AND value = '[]'", [])
            .map_err(|error| error.to_string())?;
    }

    for table in TABLES {
        if (*table == "subjects" && source_version == 1) || (*table == "question_images" && source_version < 5) {
            continue;
        }
        if *table == "question_images" && !require_empty {
            // Old installations can request a backup before the first schema upgrade.
            let has_media: bool = tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM source.sqlite_master WHERE type='table' AND name='question_images')",
                [], |row| row.get(0),
            ).map_err(|e| e.to_string())?;
            if has_media {
                check_backup_table(&tx, table, false)?;
                super::images::copy_referenced(&tx)?;
            }
            continue;
        }
        let legacy_summary = *table == "practice_records" && source_version < 3;
        check_backup_table(&tx, table, legacy_summary)?;
        let mut stmt = tx.prepare("SELECT name FROM pragma_table_info(?1, 'main') WHERE NOT (?2 AND name = 'session_id') ORDER BY cid")
            .map_err(|error| error.to_string())?;
        let names = stmt.query_map(rusqlite::params![table, legacy_summary], |row| row.get::<_, String>(0))
            .map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>().map_err(|error| error.to_string())?;
        let columns = names.iter().map(|name| format!("\"{}\"", name.replace('"', "\"\"")))
            .collect::<Vec<_>>().join(", ");
        let duplicates = if *table == "question_images" { " OR IGNORE" } else { "" };
        tx.execute(
            &format!("INSERT{duplicates} INTO main.{table} ({columns}) SELECT {columns} FROM source.{table}"),
            [],
        ).map_err(|error| format!("复制学习数据失败（{table}）: {error}"))?;
        // Preserve retired IDs as historical snapshots can still reference them.
        tx.execute(
            "INSERT INTO main.sqlite_sequence (name, seq)
             SELECT name, MAX(seq) FROM source.sqlite_sequence
             WHERE name = ?1 AND NOT EXISTS (SELECT 1 FROM main.sqlite_sequence WHERE name = ?1)
             GROUP BY name", [table],
        ).map_err(|error| error.to_string())?;
        tx.execute(
            "UPDATE main.sqlite_sequence
             SET seq = MAX(seq, COALESCE((SELECT MAX(seq) FROM source.sqlite_sequence WHERE name = ?1), 0))
             WHERE name = ?1", [table],
        ).map_err(|error| error.to_string())?;
    }
    tx.execute(
        "INSERT INTO main.settings (key, value) SELECT key, value FROM source.settings WHERE key = 'exam_templates'",
        [],
    ).map_err(|error| error.to_string())?;
    if source_version < 3 {
        link_legacy_practice_records(&tx)?;
    }
    let broken_links: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM pragma_foreign_key_check)", [], |row| row.get(0),
    ).map_err(|error| error.to_string())?;
    if broken_links { return Err("备份中的学习数据关联不完整".into()); }
    let mut result = summarize(&tx, "main", VERSION)?;
    result.includes_progress = progress.is_some();
    if let Some(progress) = progress.filter(|_| !drafts.is_empty()) {
        let receipt = tx.query_row("SELECT lower(hex(randomblob(16)))", [], |row| row.get(0))
            .map_err(|error| error.to_string())?;
        let data = serde_json::to_string(&PendingPracticeRestore { receipt, progress })
            .map_err(|error| error.to_string())?;
        tx.execute(
            "INSERT INTO main.settings(key, value) VALUES (?1, ?2)", params![PENDING_PROGRESS_KEY, data],
        ).map_err(|error| error.to_string())?;
    }
    result.drafts = drafts;
    tx.commit().map_err(|error| error.to_string())?;
    Ok(result)
}

fn summarize(conn: &Connection, schema: &str, version: i64) -> Result<BackupSummary, String> {
    let subjects_sql = if version == 1 {
        format!("SELECT DISTINCT subject FROM {schema}.question_banks WHERE subject IS NOT NULL ORDER BY subject")
    } else {
        format!("SELECT name FROM {schema}.subjects ORDER BY name")
    };
    let mut query = conn.prepare(&subjects_sql).map_err(|error| error.to_string())?;
    let subjects = query.query_map([], |row| row.get(0)).map_err(|error| error.to_string())?
        .collect::<Result<Vec<_>, _>>().map_err(|error| error.to_string())?;
    let scalar = |sql: String| conn.query_row(&sql, [], |row| row.get(0)).map_err(|error| error.to_string());
    Ok(BackupSummary {
        subjects,
        banks: count(conn, schema, "question_banks")?,
        questions: count(conn, schema, "questions")?,
        attempts: scalar(format!("SELECT COUNT(DISTINCT attempt_key) FROM {schema}.practice_sessions"))?,
        answers: count(conn, schema, "answer_attempts")?,
        wrong_questions: count(conn, schema, "wrong_book")?,
        self_assessments: scalar(format!("SELECT COUNT(*) FROM {schema}.answer_attempts WHERE graded_by = 'self'"))?,
        exam_templates: scalar(format!("SELECT COALESCE((SELECT json_array_length(value)
            FROM {schema}.settings WHERE key = 'exam_templates'), 0)"))?,
        drafts: Vec::new(),
        includes_progress: false,
    })
}

fn count(conn: &Connection, schema: &str, table: &str) -> Result<i64, String> {
    conn.query_row(&format!("SELECT COUNT(*) FROM {schema}.{table}"), [], |row| row.get(0))
        .map_err(|error| error.to_string())
}
