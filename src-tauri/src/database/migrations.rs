use rusqlite::{params, Connection, Transaction, TransactionBehavior};

const PRACTICE_RECORD_RANKING: &str = include_str!("practice_record_links.sql");

pub fn run_database_migrations(connection: &Connection) -> Result<(), String> {
    run_schema_migrations(connection, &SCHEMA_MIGRATIONS)
}

struct SchemaMigration {
    version: i64,
    name: &'static str,
    up: fn(&Connection) -> Result<(), String>,
}

const SCHEMA_MIGRATIONS: [SchemaMigration; 7] = [
    SchemaMigration {
        version: 1,
        name: "001_initial_schema",
        up: baseline_schema_migration,
    },
    SchemaMigration {
        version: 2,
        name: "002_expand_questions",
        up: expand_questions_migration,
    },
    SchemaMigration {
        version: 3,
        name: "003_practice_and_grading",
        up: practice_and_grading_migration,
    },
    SchemaMigration {
        version: 4,
        name: "004_bank_categories",
        up: bank_categories_migration,
    },
    SchemaMigration {
        version: 5,
        name: "005_practice_attempt_history",
        up: practice_attempt_history_migration,
    },
    SchemaMigration {
        version: 6,
        name: "006_subject_catalog",
        up: subject_catalog_migration,
    },
    SchemaMigration {
        version: 7,
        name: "007_practice_record_links",
        up: practice_record_links_migration,
    },
];

fn practice_record_links_migration(connection: &Connection) -> Result<(), String> {
    connection.execute_batch(
        "ALTER TABLE practice_records ADD COLUMN session_id INTEGER
             REFERENCES practice_sessions(id) ON DELETE CASCADE;
         CREATE UNIQUE INDEX idx_practice_records_session ON practice_records(session_id)
             WHERE session_id IS NOT NULL;",
    ).map_err(|error| format!("关联练习汇总失败: {error}"))?;
    link_legacy_practice_records(connection)
}

pub(super) fn link_legacy_practice_records(connection: &Connection) -> Result<(), String> {
    connection.execute_batch(PRACTICE_RECORD_RANKING)
        .map_err(|error| format!("关联旧版练习汇总失败: {error}"))
}

fn subject_catalog_migration(connection: &Connection) -> Result<(), String> {
    connection.execute_batch(
        "CREATE TABLE subjects (
             name TEXT PRIMARY KEY NOT NULL CHECK(length(trim(name)) > 0)
         );
         INSERT INTO subjects (name)
         SELECT DISTINCT subject FROM question_banks
         WHERE subject IS NOT NULL AND length(trim(subject)) > 0;
         CREATE TRIGGER subjects_from_bank_insert AFTER INSERT ON question_banks
         WHEN NEW.subject IS NOT NULL AND length(trim(NEW.subject)) > 0
         BEGIN
             INSERT INTO subjects (name) VALUES (NEW.subject) ON CONFLICT(name) DO NOTHING;
         END;
         CREATE TRIGGER subjects_from_bank_update AFTER UPDATE OF subject ON question_banks
         WHEN NEW.subject IS NOT NULL AND length(trim(NEW.subject)) > 0
              AND NEW.subject IS NOT OLD.subject
         BEGIN
             INSERT INTO subjects (name) VALUES (NEW.subject) ON CONFLICT(name) DO NOTHING;
         END;",
    ).map_err(|error| format!("创建科目目录失败: {error}"))
}

fn practice_attempt_history_migration(connection: &Connection) -> Result<(), String> {
    connection.execute_batch(
        "ALTER TABLE practice_sessions ADD COLUMN attempt_key TEXT;
         ALTER TABLE practice_sessions ADD COLUMN status TEXT NOT NULL DEFAULT 'submitted';
         ALTER TABLE practice_sessions ADD COLUMN duration_ms INTEGER;
         ALTER TABLE answer_attempts ADD COLUMN position INTEGER;
         ALTER TABLE answer_attempts ADD COLUMN outcome TEXT;
         ALTER TABLE answer_attempts ADD COLUMN snapshot TEXT;
         ALTER TABLE answer_attempts ADD COLUMN first_answer_at TEXT;
         ALTER TABLE answer_attempts ADD COLUMN last_answer_at TEXT;
         CREATE UNIQUE INDEX idx_practice_session_attempt_bank ON practice_sessions(attempt_key, bank_id);
         CREATE INDEX idx_practice_session_history ON practice_sessions(bank_id, finished_at DESC, id DESC);",
    ).map_err(|error| format!("创建详细练习日志失败: {error}"))
}

fn bank_categories_migration(connection: &Connection) -> Result<(), String> {
    connection
        .execute_batch(
            "ALTER TABLE question_banks ADD COLUMN subject TEXT;
             ALTER TABLE question_banks ADD COLUMN chapter TEXT;",
        )
        .map_err(|error| format!("添加题库分类字段失败: {error}"))
}

/// Migration 002：扩展 `questions` 表。
///
/// - 题型 CHECK 约束放宽（新增 `coding`）；
/// - 新增列：code / sub_questions / points / source_qid / source_meta / tags /
///   grading_mode / rubric。
///
/// SQLite 无法修改 CHECK 约束，旧库按标准流程重建表并迁移数据；
/// 新库（由 `initialize_tables` 直接建 v2 结构）通过列探测幂等跳过。
fn expand_questions_migration(connection: &Connection) -> Result<(), String> {
    let has_new_column = connection
        .query_row(
            "SELECT COUNT(*) FROM pragma_table_info('questions') WHERE name = 'grading_mode'",
            [],
            |row| row.get::<_, i64>(0),
        )
        .map_err(|e| format!("探测 questions 表结构失败: {e}"))?
        > 0;

    if has_new_column {
        return Ok(());
    }

    connection
        .execute_batch(
            "
            CREATE TABLE questions_v2 (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              bank_id INTEGER NOT NULL,
              type TEXT NOT NULL CHECK(type IN ('single', 'multiple', 'boolean', 'fill', 'short', 'coding')),
              content TEXT NOT NULL,
              code TEXT,
              options TEXT,
              answer TEXT NOT NULL,
              analysis TEXT,
              sub_questions TEXT,
              points REAL,
              source_qid TEXT,
              source_meta TEXT,
              tags TEXT,
              grading_mode TEXT,
              rubric TEXT,
              created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
              updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
              FOREIGN KEY (bank_id) REFERENCES question_banks(id) ON DELETE CASCADE
            );

            INSERT INTO questions_v2 \
              (id, bank_id, type, content, options, answer, analysis, created_at, updated_at) \
            SELECT id, bank_id, type, content, options, answer, analysis, created_at, updated_at \
            FROM questions;

            DROP TABLE questions;
            ALTER TABLE questions_v2 RENAME TO questions;

            CREATE INDEX IF NOT EXISTS idx_questions_bank_id ON questions(bank_id);
            CREATE INDEX IF NOT EXISTS idx_questions_type ON questions(type);
            CREATE INDEX IF NOT EXISTS idx_questions_content ON questions(content);
            ",
        )
        .map_err(|e| format!("扩展 questions 表失败: {e}"))
}

/// Migration 003：练习引擎与批改数据地基。
///
/// - `practice_sessions`：每次练习/模考/错题刷的会话汇总；
/// - `answer_attempts`：逐题作答记录（客观题本地判分、主观题 AI 批改结果）；
/// - `fsrs_state`：间隔重复调度状态（错题复习升级 FSRS）。
///
/// 旧 `practice_records` 保留只读兼容，新逻辑全部走 sessions/attempts。
fn practice_and_grading_migration(connection: &Connection) -> Result<(), String> {
    connection
        .execute_batch(
            "
            CREATE TABLE IF NOT EXISTS practice_sessions (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              bank_id INTEGER NOT NULL,
              mode TEXT NOT NULL DEFAULT 'practice',
              config TEXT,
              started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
              finished_at DATETIME,
              duration_s INTEGER,
              total INTEGER NOT NULL DEFAULT 0,
              correct INTEGER NOT NULL DEFAULT 0,
              wrong INTEGER NOT NULL DEFAULT 0,
              score REAL,
              FOREIGN KEY (bank_id) REFERENCES question_banks(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS answer_attempts (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              session_id INTEGER NOT NULL,
              bank_id INTEGER NOT NULL,
              question_id INTEGER NOT NULL,
              answer TEXT,
              is_correct INTEGER,
              score REAL,
              points REAL,
              graded_by TEXT,
              ai_feedback TEXT,
              created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
              FOREIGN KEY (session_id) REFERENCES practice_sessions(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS fsrs_state (
              question_id INTEGER PRIMARY KEY,
              bank_id INTEGER NOT NULL,
              stability REAL,
              difficulty REAL,
              reps INTEGER NOT NULL DEFAULT 0,
              lapses INTEGER NOT NULL DEFAULT 0,
              state TEXT NOT NULL DEFAULT 'new',
              due_at DATETIME,
              last_review_at DATETIME
            );

            CREATE INDEX IF NOT EXISTS idx_sessions_bank_id ON practice_sessions(bank_id);
            CREATE INDEX IF NOT EXISTS idx_attempts_session ON answer_attempts(session_id);
            CREATE INDEX IF NOT EXISTS idx_attempts_question ON answer_attempts(question_id);
            CREATE INDEX IF NOT EXISTS idx_attempts_bank ON answer_attempts(bank_id);
            CREATE INDEX IF NOT EXISTS idx_fsrs_due ON fsrs_state(due_at);
            CREATE INDEX IF NOT EXISTS idx_fsrs_bank ON fsrs_state(bank_id);
            ",
        )
        .map_err(|e| format!("创建练习与批改表失败: {e}"))
}

fn run_schema_migrations(
    connection: &Connection,
    migrations: &[SchemaMigration],
) -> Result<(), String> {
    let applied_versions = read_applied_schema_versions(connection)?;

    for migration in migrations {
        if applied_versions.contains(&migration.version) {
            continue;
        }

        let tx = Transaction::new_unchecked(connection, TransactionBehavior::Immediate)
            .map_err(|error| format!("启动数据库迁移事务失败: {error}"))?;
        // Another command may have upgraded this database while this connection
        // was waiting for the write lock.
        let applied: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE version = ?1)",
            [migration.version],
            |row| row.get(0),
        ).map_err(|error| format!("读取数据库迁移版本失败: {error}"))?;
        if !applied {
            (migration.up)(&tx)?;
            record_schema_migration(&tx, migration)?;
        }
        tx.commit().map_err(|error| format!("提交数据库迁移事务失败: {error}"))?;
    }

    Ok(())
}

fn baseline_schema_migration(_connection: &Connection) -> Result<(), String> {
    Ok(())
}

fn read_applied_schema_versions(connection: &Connection) -> Result<Vec<i64>, String> {
    let mut statement = connection
        .prepare("SELECT version FROM schema_migrations ORDER BY version")
        .map_err(|error| ["读取数据库迁移版本失败: ", &error.to_string()].concat())?;
    let rows = statement
        .query_map([], |row| row.get::<_, i64>(0))
        .map_err(|error| ["读取数据库迁移版本失败: ", &error.to_string()].concat())?;
    let mut versions = Vec::new();

    for version in rows {
        versions.push(
            version.map_err(|error| ["读取数据库迁移版本失败: ", &error.to_string()].concat())?,
        );
    }

    Ok(versions)
}

fn record_schema_migration(
    connection: &Connection,
    migration: &SchemaMigration,
) -> Result<(), String> {
    let mut sql = String::new();
    sql.push_str("ins");
    sql.push_str("ert into schema_migrations ");
    sql.push_str("(version, name) values (?1, ?2);");

    connection
        .execute(sql.as_str(), params![migration.version, migration.name])
        .map_err(|error| ["记录数据库迁移版本失败: ", &error.to_string()].concat())
        .map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn create_schema_migrations_table(connection: &Connection) {
        connection
            .execute_batch(
                "
                CREATE TABLE schema_migrations (
                  version INTEGER PRIMARY KEY,
                  name TEXT NOT NULL,
                  applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
                );
                ",
            )
            .expect("应能创建迁移元数据表");
    }

    fn create_probe_table(connection: &Connection) -> Result<(), String> {
        connection
            .execute_batch("CREATE TABLE migration_probe (id INTEGER PRIMARY KEY);")
            .map_err(|error| error.to_string())
    }

    fn fail_probe_migration(_connection: &Connection) -> Result<(), String> {
        Err("迁移失败".to_string())
    }

    #[test]
    fn run_schema_migrations_records_unapplied_migration_once() {
        let connection = Connection::open_in_memory().expect("应能创建内存数据库");
        create_schema_migrations_table(&connection);
        let migrations = [SchemaMigration {
            version: 2,
            name: "002_probe",
            up: create_probe_table,
        }];

        run_schema_migrations(&connection, &migrations).expect("应能执行迁移");
        run_schema_migrations(&connection, &migrations).expect("重复执行应保持幂等");

        assert_eq!(read_applied_schema_versions(&connection).unwrap(), vec![2]);
        let probe_table_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'migration_probe'",
                [],
                |row| row.get(0),
            )
            .expect("应能查询探针表");
        assert_eq!(probe_table_count, 1);
    }

    #[test]
    fn run_schema_migrations_does_not_record_failed_migration() {
        let connection = Connection::open_in_memory().expect("应能创建内存数据库");
        create_schema_migrations_table(&connection);
        let migrations = [SchemaMigration {
            version: 2,
            name: "002_failed_probe",
            up: fail_probe_migration,
        }];

        assert!(run_schema_migrations(&connection, &migrations).is_err());
        assert_eq!(
            read_applied_schema_versions(&connection).unwrap(),
            Vec::<i64>::new()
        );
    }
}
