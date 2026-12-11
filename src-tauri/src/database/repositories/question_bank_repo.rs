use rusqlite::{params, OptionalExtension};

use super::super::validation::{normalize_bank_category, normalize_description, validate_bank_name};
use crate::database::{CreateQuestionBankInput, DatabaseStore, QuestionBank};

/// 题库数据访问对象（Phase 2：通过 `DatabaseStore::with_connection` /
/// `with_transaction` 直接访问 `rusqlite::Connection` / `Transaction`）。
///
/// 不再委托 `DatabaseStore` 的领域方法，自行持有 SQL 逻辑。
/// `DatabaseStore` 旧方法保留为兼容入口，本 Repository 是新主路径。
///
/// ## 层次关系
/// `QuestionBankService` → `QuestionBankRepository` → `DatabaseStore::with_connection/with_transaction`
///                                                          → `rusqlite::Connection`/`Transaction`
pub struct QuestionBankRepository {
    store: DatabaseStore,
}

impl QuestionBankRepository {
    pub fn new(store: DatabaseStore) -> Self {
        Self { store }
    }

    pub fn list_subjects(&self) -> Result<Vec<String>, String> {
        self.store.with_connection(|conn| {
            let mut stmt = conn.prepare("SELECT name FROM subjects ORDER BY name")
                .map_err(|error| error.to_string())?;
            let rows = stmt.query_map([], |row| row.get(0))
                .map_err(|error| error.to_string())?;
            rows.collect::<Result<Vec<_>, _>>().map_err(|error| error.to_string())
        })
    }

    pub fn create_subject(&self, name: String) -> Result<(), String> {
        let name = required_subject_name(name)?;
        self.store.with_transaction(|tx| {
            let changed = tx.execute(
                "INSERT INTO subjects (name) VALUES (?1) ON CONFLICT(name) DO NOTHING",
                [&name],
            ).map_err(|error| format!("创建科目失败: {error}"))?;
            if changed == 0 {
                return Err("这个科目名称已存在".into());
            }
            add_operation_log_sql(tx, "创建科目", format!("创建科目：{name}"))
        })
    }

    pub fn rename_subject(&self, current_name: &str, name: String) -> Result<(), String> {
        let name = required_subject_name(name)?;
        self.store.with_transaction(|tx| {
            let changed = tx.execute(
                "UPDATE subjects SET name = ?2 WHERE name = ?1
                 AND (name = ?2 OR NOT EXISTS (SELECT 1 FROM subjects WHERE name = ?2))",
                params![current_name, name],
            ).map_err(|error| format!("修改科目失败: {error}"))?;
            if changed == 0 {
                let exists: bool = tx.query_row(
                    "SELECT EXISTS(SELECT 1 FROM subjects WHERE name = ?1)", [current_name],
                    |row| row.get(0),
                ).map_err(|error| error.to_string())?;
                return Err(if exists { "这个科目名称已存在" } else { "原科目不存在，请刷新后重试" }.into());
            }
            if current_name != name {
                tx.execute(
                    "UPDATE question_banks SET subject = ?2 WHERE subject = ?1",
                    params![current_name, name],
                ).map_err(|error| format!("更新科目所属题库失败: {error}"))?;
                add_operation_log_sql(tx, "修改科目", format!("{current_name} → {name}"))?;
            }
            Ok(())
        })
    }

    /// 创建题库：名称校验 → INSERT → 写操作日志 → 返回完整题库记录（含题目数量）。
    pub fn create(&self, data: CreateQuestionBankInput) -> Result<QuestionBank, String> {
        let name = validate_bank_name(&data.name)?;
        let description = normalize_description(data.description);

        let (subject, chapter) = normalize_bank_category(data.subject, data.chapter)?;
        self.store.with_transaction(|conn| {
            conn.execute(
                "INSERT INTO question_banks (name, description, subject, chapter, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, datetime('now'), datetime('now'))",
                params![name, description, subject, chapter],
            )
            .map_err(|e| format!("创建题库失败: {e}"))?;

            let id = conn.last_insert_rowid();
            add_operation_log_sql(conn, "创建题库", format!("创建题库: {name}"))?;
            get_bank_by_id_sql(conn, id)?.ok_or_else(|| "创建题库后读取失败".to_string())
        })
    }

    /// 查询所有题库：LEFT JOIN questions 统计题目数量，按 `updated_at` 倒序。
    pub fn list_all(&self) -> Result<Vec<QuestionBank>, String> {
        self.store.with_connection(|conn| {
            let mut stmt = conn
                .prepare(
                    "SELECT qb.id, qb.name, qb.description, qb.created_at, qb.updated_at, \
                            COUNT(q.id) AS question_count, qb.subject, qb.chapter \
                     FROM question_banks qb \
                     LEFT JOIN questions q ON qb.id = q.bank_id \
                     GROUP BY qb.id \
                     ORDER BY qb.updated_at DESC",
                )
                .map_err(|e| format!("准备题库查询失败: {e}"))?;
            let rows = stmt
                .query_map([], map_question_bank)
                .map_err(|e| format!("查询题库失败: {e}"))?;
            rows.collect::<Result<Vec<_>, _>>()
                .map_err(|e| format!("读取题库结果失败: {e}"))
        })
    }

    /// 按 ID 查询题库；不存在则返回 `None`。
    pub fn find_by_id(&self, id: i64) -> Result<Option<QuestionBank>, String> {
        self.store
            .with_connection(|conn| get_bank_by_id_sql(conn, id))
    }

    /// 更新题库名称/描述：名称校验 → UPDATE → 写操作日志 → 返回更新后记录。
    /// 若 ID 不存在则返回 `None`。
    pub fn update(
        &self,
        id: i64,
        data: CreateQuestionBankInput,
    ) -> Result<Option<QuestionBank>, String> {
        let name = validate_bank_name(&data.name)?;
        let description = normalize_description(data.description);

        self.store.with_transaction(|conn| {
            let Some(previous) = get_bank_by_id_sql(conn, id)? else {
                return Ok(None);
            };
            let subject = data.subject.or(previous.subject);
            let chapter = data.chapter.or(previous.chapter);
            let (subject, chapter) = normalize_bank_category(subject, chapter)?;
            conn.execute(
                "UPDATE question_banks
                 SET name = ?1, description = ?2, subject = ?3, chapter = ?4, updated_at = datetime('now')
                 WHERE id = ?5",
                params![name, description, subject, chapter, id],
            )
            .map_err(|e| format!("更新题库失败: {e}"))?;

            add_operation_log_sql(conn, "更新题库", format!("更新题库: {name}"))?;
            get_bank_by_id_sql(conn, id)
        })
    }

    /// 删除题库：在单个事务内先删除题目、再删除题库，提交后写操作日志。
    ///
    /// - 事务内：`DELETE FROM questions WHERE bank_id = ?` 然后 `DELETE FROM question_banks WHERE id = ?`
    /// - 事务外：写 `operation_logs`（原行为：事务 commit 后同一连接写日志）
    /// - `wrong_book` 孤儿记录由 `WrongBookRepository` 的 cleanup 机制延迟清理（原行为）
    /// - `practice_records` 孤儿行保留作历史（原行为）
    pub fn delete(&self, id: i64) -> Result<(), String> {
        // Phase 1：原子事务删除题目 + 题库
        self.store.with_transaction(|tx| {
            tx.execute("DELETE FROM questions WHERE bank_id = ?1", params![id])
                .map_err(|e| format!("删除题库题目失败: {e}"))?;
            tx.execute("DELETE FROM question_banks WHERE id = ?1", params![id])
                .map_err(|e| format!("删除题库失败: {e}"))?;
            Ok(())
        })?;
        // Phase 2：事务提交后写操作日志（with_transaction 释放 borrow_mut 后可再 borrow）
        self.store.with_connection(|conn| {
            add_operation_log_sql(conn, "删除题库", format!("删除题库 ID: {id}"))
        })
    }
}

// ── 私有 SQL helper（接受 &Connection；行为与对应 queries.rs / validation.rs 函数一致）

fn required_subject_name(name: String) -> Result<String, String> {
    let (subject, _) = normalize_bank_category(Some(name), None)?;
    subject.ok_or_else(|| "科目名称不能为空".to_string())
}

/// 写入操作日志一行。
fn add_operation_log_sql(
    conn: &rusqlite::Connection,
    action: &str,
    detail: impl AsRef<str>,
) -> Result<(), String> {
    conn.execute(
        "INSERT INTO operation_logs (action, detail, created_at) VALUES (?1, ?2, datetime('now'))",
        params![action, detail.as_ref()],
    )
    .map_err(|e| format!("写入操作日志失败: {e}"))?;
    Ok(())
}

/// 按 ID 查询题库（含题目数量 JOIN），不存在返回 `None`。
fn get_bank_by_id_sql(
    conn: &rusqlite::Connection,
    id: i64,
) -> Result<Option<QuestionBank>, String> {
    conn.query_row(
        "SELECT qb.id, qb.name, qb.description, qb.created_at, qb.updated_at, \
                COUNT(q.id) AS question_count, qb.subject, qb.chapter \
         FROM question_banks qb \
         LEFT JOIN questions q ON qb.id = q.bank_id \
         WHERE qb.id = ?1 \
         GROUP BY qb.id",
        params![id],
        map_question_bank,
    )
    .optional()
    .map_err(|e| format!("读取题库失败: {e}"))
}

/// Row mapper：题库记录（含 question_count）。
fn map_question_bank(row: &rusqlite::Row<'_>) -> rusqlite::Result<QuestionBank> {
    Ok(QuestionBank {
        id: row.get(0)?,
        name: row.get(1)?,
        description: row.get(2)?,
        created_at: row.get(3)?,
        updated_at: row.get(4)?,
        question_count: row.get(5)?,
        subject: row.get(6)?,
        chapter: row.get(7)?,
    })
}
