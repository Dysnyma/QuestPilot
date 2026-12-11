use questpilot_tauri_lib::database::{
    legacy_database_candidates, legacy_database_status, replace_target_with_legacy_candidate,
    ApiConfig, ChatHistoryInput, ChatHistoryRepository, CreatePromptInput, CreateQuestionBankInput,
    CreateQuestionInput, DatabaseStore, DraftRepository, PracticeRecordInput, PracticeRepository,
    PromptRepository, QuestionBankRepository, QuestionRepository, SettingsRepository,
    StatsRepository, WrongBookPracticeResult, WrongBookRepository,
};
use rusqlite::Connection;
use serde_json::json;
use std::path::Path;
use std::sync::Once;
use tempfile::tempdir;

static KEYRING_MOCK: Once = Once::new();

/// 每次操作打开一个新 `DatabaseStore`（模拟生产环境 command 层的调用模式）。
fn open_store_at(path: &Path) -> DatabaseStore {
    KEYRING_MOCK.call_once(|| {
        keyring::set_default_credential_builder(keyring::mock::default_credential_builder());
    });
    DatabaseStore::open(path).expect("应能打开数据库")
}

fn read_schema_migrations(db_path: &Path) -> Vec<(i64, String)> {
    let connection = Connection::open(db_path).expect("应能打开迁移元数据数据库");
    let mut statement = connection
        .prepare("SELECT version, name FROM schema_migrations ORDER BY version")
        .expect("应能读取迁移元数据");

    statement
        .query_map([], |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
        })
        .expect("应能查询迁移元数据")
        .map(|row| row.expect("应能解析迁移元数据行"))
        .collect()
}

fn sample_single_question(content: &str, answer: &str) -> CreateQuestionInput {
    CreateQuestionInput {
        r#type: "single".to_string(),
        content: content.to_string(),
        code: None,
        options: Some(json!([
            { "id": "A", "text": "选项 A" },
            { "id": "B", "text": "选项 B" }
        ])),
        answer: answer.to_string(),
        analysis: Some("解析".to_string()),
        sub_questions: None,
        points: None,
        source_qid: None,
        source_meta: None,
        tags: None,
        grading_mode: None,
        rubric: None,
    }
}

fn sample_boolean_question(content: &str) -> CreateQuestionInput {
    CreateQuestionInput {
        r#type: "boolean".to_string(),
        content: content.to_string(),
        code: None,
        options: None,
        answer: "正确".to_string(),
        analysis: None,
        sub_questions: None,
        points: None,
        source_qid: None,
        source_meta: None,
        tags: None,
        grading_mode: None,
        rubric: None,
    }
}

#[test]
fn database_store_initializes_core_tables() {
    let temp_dir = tempdir().expect("应能创建临时目录");
    let db_path = temp_dir.path().join("questpilot.db");

    let store = DatabaseStore::open(&db_path).expect("应能打开数据库");
    let table_count = store
        .table_count(&[
            "question_banks",
            "questions",
            "operation_logs",
            "settings",
            "drafts",
            "ai_prompts",
            "chat_history",
            "wrong_book",
            "practice_records",
            "schema_migrations",
        ])
        .expect("应能统计核心表");

    assert_eq!(table_count, 10);
}

#[test]
fn database_store_records_current_schema_migration_once() {
    let temp_dir = tempdir().expect("应能创建临时目录");
    let db_path = temp_dir.path().join("questpilot.db");

    let store = DatabaseStore::open(&db_path).expect("应能打开数据库");
    drop(store);

    assert_eq!(
        read_schema_migrations(&db_path),
        vec![
            (1, "001_initial_schema".to_string()),
            (2, "002_expand_questions".to_string()),
            (3, "003_practice_and_grading".to_string()),
            (4, "004_bank_categories".to_string()),
            (5, "005_practice_attempt_history".to_string()),
            (6, "006_subject_catalog".to_string()),
            (7, "007_practice_record_links".to_string()),
        ]
    );

    let reopened = DatabaseStore::open(&db_path).expect("应能重复打开数据库");
    drop(reopened);

    assert_eq!(
        read_schema_migrations(&db_path),
        vec![
            (1, "001_initial_schema".to_string()),
            (2, "002_expand_questions".to_string()),
            (3, "003_practice_and_grading".to_string()),
            (4, "004_bank_categories".to_string()),
            (5, "005_practice_attempt_history".to_string()),
            (6, "006_subject_catalog".to_string()),
            (7, "007_practice_record_links".to_string()),
        ]
    );
}

#[test]
fn database_store_upgrades_file_without_schema_migration_metadata() {
    let temp_dir = tempdir().expect("应能创建临时目录");
    let db_path = temp_dir.path().join("questpilot.db");

    {
        let connection = Connection::open(&db_path).expect("应能创建旧数据库文件");
        connection
            .execute_batch(
                "
                CREATE TABLE question_banks (
                  id INTEGER PRIMARY KEY AUTOINCREMENT,
                  name TEXT NOT NULL,
                  description TEXT,
                  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
                );
                ",
            )
            .expect("应能创建旧版题库表");
    }

    let upgraded = DatabaseStore::open(&db_path).expect("应能升级旧数据库文件");
    drop(upgraded);

    assert_eq!(
        read_schema_migrations(&db_path),
        vec![
            (1, "001_initial_schema".to_string()),
            (2, "002_expand_questions".to_string()),
            (3, "003_practice_and_grading".to_string()),
            (4, "004_bank_categories".to_string()),
            (5, "005_practice_attempt_history".to_string()),
            (6, "006_subject_catalog".to_string()),
            (7, "007_practice_record_links".to_string()),
        ]
    );
}

#[test]
fn database_store_writes_bank_questions_and_random_queries() {
    let temp_dir = tempdir().expect("应能创建临时目录");
    let db_path = temp_dir.path().join("questpilot.db");
    let bank = QuestionBankRepository::new(open_store_at(&db_path))
        .create(CreateQuestionBankInput {
            name: "  408  ".to_string(),
            description: Some("  数据结构  ".to_string()),
            subject: None,
            chapter: None,
        })
        .expect("应能创建题库");

    assert_eq!(bank.name, "408");
    assert_eq!(bank.description.as_deref(), Some("数据结构"));
    assert_eq!(bank.question_count, 0);

    let import_result = QuestionRepository::new(open_store_at(&db_path))
        .create_batch(
            bank.id,
            vec![
                sample_single_question("第 1 题", "A"),
                CreateQuestionInput {
                    r#type: "boolean".to_string(),
                    content: "Rust 适合做本地核心层".to_string(),
                    code: None,
                    options: None,
                    answer: "正确".to_string(),
                    analysis: None,
                    sub_questions: None,
                    points: None,
                    source_qid: None,
                    source_meta: None,
                    tags: None,
                    grading_mode: None,
                    rubric: None,
                },
                sample_single_question("无效答案题", "C"),
            ],
        )
        .expect("批量导入应返回结果");

    assert_eq!(import_result.success, 2);
    assert_eq!(import_result.failed, 1);
    assert_eq!(import_result.errors[0].index, 2);

    let banks = QuestionBankRepository::new(open_store_at(&db_path))
        .list_all()
        .expect("应能读取题库列表");
    assert_eq!(banks[0].question_count, 2);

    let random = QuestionRepository::new(open_store_at(&db_path))
        .get_random(bank.id, Some(10), None)
        .expect("应能随机抽题");
    assert_eq!(random.len(), 2);

    let singles = QuestionRepository::new(open_store_at(&db_path))
        .get_random(bank.id, Some(10), Some("single".to_string()))
        .expect("应能按题型随机抽题");
    assert_eq!(singles.len(), 1);
    assert_eq!(singles[0].r#type, "single");
}

#[test]
fn database_store_persists_theme_setting() {
    let temp_dir = tempdir().expect("应能创建临时目录");
    let db_path = temp_dir.path().join("questpilot.db");

    assert_eq!(
        SettingsRepository::new(open_store_at(&db_path))
            .get_theme()
            .expect("应能读取默认主题"),
        "system"
    );

    SettingsRepository::new(open_store_at(&db_path))
        .set_theme("dark".to_string())
        .expect("应能保存主题设置");

    assert_eq!(
        SettingsRepository::new(open_store_at(&db_path))
            .get_theme()
            .expect("应能读取保存后的主题"),
        "dark"
    );
}

#[test]
fn database_store_can_open_from_legacy_candidate_when_target_is_missing() {
    let temp_dir = tempdir().expect("应能创建临时目录");
    let target_path = temp_dir.path().join("questpilot.db");
    let legacy_path = temp_dir.path().join("question-bank.db");

    QuestionBankRepository::new(DatabaseStore::open(&legacy_path).expect("应能创建旧数据库"))
        .create(CreateQuestionBankInput {
            name: "旧题库".to_string(),
            description: None,
            subject: None,
            chapter: None,
        })
        .expect("旧数据库应能写入题库");

    let migrated = DatabaseStore::open_with_legacy_candidates(&target_path, &[legacy_path])
        .expect("应能从旧库候选路径迁移并打开");
    let banks = QuestionBankRepository::new(migrated)
        .list_all()
        .expect("应能读取迁移后的题库");

    assert!(target_path.exists());
    assert_eq!(banks.len(), 1);
    assert_eq!(banks[0].name, "旧题库");
}

#[test]
fn database_store_replaces_empty_target_with_legacy_candidate() {
    let temp_dir = tempdir().expect("应能创建临时目录");
    let target_path = temp_dir.path().join("questpilot.db");
    let legacy_path = temp_dir.path().join("QuestPilot").join("questpilot.db");

    assert!(QuestionBankRepository::new(open_store_at(&target_path))
        .list_all()
        .expect("应能读取空库题库")
        .is_empty());

    QuestionBankRepository::new(
        DatabaseStore::open(&legacy_path).expect("应能创建 Electron 候选库"),
    )
    .create(CreateQuestionBankInput {
        name: "Electron 题库".to_string(),
        description: Some("来自 Electron 当前数据目录".to_string()),
        subject: None,
        chapter: None,
    })
    .expect("候选库应能写入题库");

    let migrated = DatabaseStore::open_with_legacy_candidates(&target_path, &[legacy_path])
        .expect("应能用候选库替换无用户数据的 Tauri 空库");
    let banks = QuestionBankRepository::new(migrated)
        .list_all()
        .expect("应能读取迁移后的题库");

    assert_eq!(banks.len(), 1);
    assert_eq!(banks[0].name, "Electron 题库");
}

#[test]
fn database_store_keeps_target_when_it_has_user_data() {
    let temp_dir = tempdir().expect("应能创建临时目录");
    let target_path = temp_dir.path().join("questpilot.db");
    let legacy_path = temp_dir.path().join("QuestPilot").join("questpilot.db");

    QuestionBankRepository::new(open_store_at(&target_path))
        .create(CreateQuestionBankInput {
            name: "Tauri 题库".to_string(),
            description: None,
            subject: None,
            chapter: None,
        })
        .expect("Tauri 库应能写入题库");

    QuestionBankRepository::new(
        DatabaseStore::open(&legacy_path).expect("应能创建 Electron 候选库"),
    )
    .create(CreateQuestionBankInput {
        name: "Electron 题库".to_string(),
        description: None,
        subject: None,
        chapter: None,
    })
    .expect("Electron 候选库应能写入题库");

    let migrated = DatabaseStore::open_with_legacy_candidates(&target_path, &[legacy_path])
        .expect("目标库已有用户数据时应保留目标库");
    let banks = QuestionBankRepository::new(migrated)
        .list_all()
        .expect("应能读取目标库题库");

    assert_eq!(banks.len(), 1);
    assert_eq!(banks[0].name, "Tauri 题库");
}

#[test]
fn legacy_database_status_reports_explicit_reset_needed() {
    let temp_dir = tempdir().expect("应能创建临时目录");
    let target_path = temp_dir.path().join("questpilot.db");
    let legacy_path = temp_dir.path().join("QuestPilot").join("questpilot.db");

    QuestionBankRepository::new(open_store_at(&target_path))
        .create(CreateQuestionBankInput {
            name: "Tauri 题库".to_string(),
            description: None,
            subject: None,
            chapter: None,
        })
        .expect("Tauri 库应能写入题库");

    QuestionBankRepository::new(
        DatabaseStore::open(&legacy_path).expect("应能创建 Electron 候选库"),
    )
    .create(CreateQuestionBankInput {
        name: "Electron 题库".to_string(),
        description: None,
        subject: None,
        chapter: None,
    })
    .expect("Electron 候选库应能写入题库");

    let status =
        legacy_database_status(&target_path, &[legacy_path.clone()]).expect("应能读取旧库迁移状态");

    assert!(status.target_exists);
    assert!(status.target_has_user_data);
    assert_eq!(status.recommended_action, "requires_explicit_reset");
    assert_eq!(status.candidates.len(), 1);
    assert!(status.candidates[0].has_user_data);
}

#[test]
fn replace_target_with_legacy_candidate_backs_up_existing_target() {
    let temp_dir = tempdir().expect("应能创建临时目录");
    let target_path = temp_dir.path().join("questpilot.db");
    let legacy_path = temp_dir.path().join("QuestPilot").join("questpilot.db");

    QuestionBankRepository::new(open_store_at(&target_path))
        .create(CreateQuestionBankInput {
            name: "Tauri 题库".to_string(),
            description: None,
            subject: None,
            chapter: None,
        })
        .expect("Tauri 库应能写入题库");

    QuestionBankRepository::new(
        DatabaseStore::open(&legacy_path).expect("应能创建 Electron 候选库"),
    )
    .create(CreateQuestionBankInput {
        name: "Electron 题库".to_string(),
        description: None,
        subject: None,
        chapter: None,
    })
    .expect("Electron 候选库应能写入题库");

    let result = replace_target_with_legacy_candidate(
        &target_path,
        &legacy_path,
        &[legacy_path.clone()],
        "BACKUP_AND_REPLACE",
    )
    .expect("应能显式备份并替换目标库");

    let backup_path = result.backup_path.expect("已有目标库时应创建备份");
    let backup_banks = QuestionBankRepository::new(open_store_at(&backup_path))
        .list_all()
        .expect("应能读取备份库题库");
    assert_eq!(backup_banks.len(), 1);
    assert_eq!(backup_banks[0].name, "Tauri 题库");

    let replaced_banks = QuestionBankRepository::new(open_store_at(&target_path))
        .list_all()
        .expect("应能读取替换后的题库");
    assert_eq!(replaced_banks.len(), 1);
    assert_eq!(replaced_banks[0].name, "Electron 题库");
}

#[test]
fn replace_target_with_legacy_candidate_requires_confirmation() {
    let temp_dir = tempdir().expect("应能创建临时目录");
    let target_path = temp_dir.path().join("questpilot.db");
    let legacy_path = temp_dir.path().join("QuestPilot").join("questpilot.db");

    QuestionBankRepository::new(
        DatabaseStore::open(&legacy_path).expect("应能创建 Electron 候选库"),
    )
    .create(CreateQuestionBankInput {
        name: "Electron 题库".to_string(),
        description: None,
        subject: None,
        chapter: None,
    })
    .expect("Electron 候选库应能写入题库");

    let error = replace_target_with_legacy_candidate(
        &target_path,
        &legacy_path,
        &[legacy_path.clone()],
        "WRONG",
    )
    .expect_err("确认短语错误时不得替换目标库");

    assert!(error.contains("确认"));
    assert!(!target_path.exists());
}

#[test]
fn replace_target_with_legacy_candidate_rejects_non_candidate_path() {
    let temp_dir = tempdir().expect("应能创建临时目录");
    let target_path = temp_dir.path().join("questpilot.db");
    let allowed_path = temp_dir.path().join("QuestPilot").join("questpilot.db");
    let external_path = temp_dir.path().join("Other").join("questpilot.db");

    QuestionBankRepository::new(DatabaseStore::open(&external_path).expect("应能创建外部库"))
        .create(CreateQuestionBankInput {
            name: "不应导入的题库".to_string(),
            description: None,
            subject: None,
            chapter: None,
        })
        .expect("外部库应能写入题库");

    let error = replace_target_with_legacy_candidate(
        &target_path,
        &external_path,
        &[allowed_path],
        "BACKUP_AND_REPLACE",
    )
    .expect_err("非候选路径不得替换目标库");

    assert!(error.contains("候选列表"));
    assert!(!target_path.exists());
}

#[test]
fn legacy_database_candidates_include_current_electron_data_dirs() {
    let temp_dir = tempdir().expect("应能创建临时目录");
    let target_path = temp_dir
        .path()
        .join("com.questpilot.desktop")
        .join("questpilot.db");

    let candidates = legacy_database_candidates(&target_path);

    assert!(candidates.contains(&temp_dir.path().join("QuestPilot").join("questpilot.db")));
    assert!(candidates.contains(&temp_dir.path().join("questpilot").join("questpilot.db")));
    assert!(candidates.contains(
        &temp_dir
            .path()
            .join("question-bank-assistant")
            .join("question-bank.db")
    ));
    assert!(!candidates.contains(&target_path));
}

#[test]
fn database_store_updates_reads_and_deletes_banks() {
    let temp_dir = tempdir().expect("应能创建临时目录");
    let db_path = temp_dir.path().join("questpilot.db");

    let bank = QuestionBankRepository::new(open_store_at(&db_path))
        .create(CreateQuestionBankInput {
            name: "原题库".to_string(),
            description: Some("原描述".to_string()),
            subject: None,
            chapter: None,
        })
        .expect("应能创建题库");

    let updated = QuestionBankRepository::new(open_store_at(&db_path))
        .update(
            bank.id,
            CreateQuestionBankInput {
                name: "新题库".to_string(),
                description: Some("新描述".to_string()),
                subject: None,
                chapter: None,
            },
        )
        .expect("应能更新题库")
        .expect("题库应存在");

    assert_eq!(updated.name, "新题库");
    assert_eq!(updated.description.as_deref(), Some("新描述"));

    let by_id = QuestionBankRepository::new(open_store_at(&db_path))
        .find_by_id(bank.id)
        .expect("应能按 ID 读取题库");
    assert_eq!(by_id.expect("题库应存在").name, "新题库");

    QuestionBankRepository::new(open_store_at(&db_path))
        .delete(bank.id)
        .expect("应能删除题库");

    assert!(QuestionBankRepository::new(open_store_at(&db_path))
        .find_by_id(bank.id)
        .expect("删除后查询不应失败")
        .is_none());
}

#[test]
fn database_store_supports_question_crud_and_pagination_search() {
    let temp_dir = tempdir().expect("应能创建临时目录");
    let db_path = temp_dir.path().join("questpilot.db");

    let bank = QuestionBankRepository::new(open_store_at(&db_path))
        .create(CreateQuestionBankInput {
            name: "题库".to_string(),
            description: None,
            subject: None,
            chapter: None,
        })
        .expect("应能创建题库");

    let first = QuestionRepository::new(open_store_at(&db_path))
        .create(bank.id, sample_single_question("二叉树的高度", "A"))
        .expect("应能创建题目");
    let second = QuestionRepository::new(open_store_at(&db_path))
        .create(bank.id, sample_boolean_question("图可以用邻接矩阵表示"))
        .expect("应能创建第二题");

    assert_eq!(first.bank_id, bank.id);
    assert_eq!(first.r#type, "single");
    assert_eq!(second.r#type, "boolean");

    let page = QuestionRepository::new(open_store_at(&db_path))
        .list_by_bank(bank.id, 0, 1, None)
        .expect("应能分页读取题目");
    assert_eq!(page.len(), 1);

    let boolean_page = QuestionRepository::new(open_store_at(&db_path))
        .list_by_bank(bank.id, 0, 20, Some("boolean".to_string()))
        .expect("应能按题型筛选读取题目");
    assert_eq!(boolean_page.len(), 1);
    assert_eq!(boolean_page[0].id, second.id);

    let search = QuestionRepository::new(open_store_at(&db_path))
        .search(bank.id, "二叉树".to_string(), None, 0, 20)
        .expect("应能搜索题干");
    assert_eq!(search.len(), 1);
    assert_eq!(search[0].id, first.id);

    let total = QuestionRepository::new(open_store_at(&db_path))
        .count(bank.id, "".to_string(), None)
        .expect("应能统计题目数量");
    assert_eq!(total, 2);

    let updated = QuestionRepository::new(open_store_at(&db_path))
        .update(
            first.id,
            CreateQuestionInput {
                r#type: "single".to_string(),
                content: "平衡二叉树的特点".to_string(),
                code: None,
                options: Some(json!([
                    { "id": "A", "text": "左右子树高度差不超过 1" },
                    { "id": "B", "text": "所有结点度数相同" }
                ])),
                answer: "A".to_string(),
                analysis: Some("AVL 树满足该性质".to_string()),
                sub_questions: None,
                points: None,
                source_qid: None,
                source_meta: None,
                tags: None,
                grading_mode: None,
                rubric: None,
            },
        )
        .expect("应能更新题目")
        .expect("题目应存在");

    assert_eq!(updated.content, "平衡二叉树的特点");
    assert_eq!(updated.analysis.as_deref(), Some("AVL 树满足该性质"));

    let by_id = QuestionRepository::new(open_store_at(&db_path))
        .find_by_id(first.id)
        .expect("按 ID 查询不应失败")
        .expect("题目应存在");
    assert_eq!(by_id.content, "平衡二叉树的特点");

    QuestionRepository::new(open_store_at(&db_path))
        .delete_batch(&[first.id, second.id])
        .expect("应能批量删除题目");
    assert_eq!(
        QuestionRepository::new(open_store_at(&db_path))
            .count(bank.id, "".to_string(), None)
            .expect("删除后统计不应失败"),
        0
    );
}

#[test]
fn database_store_supports_practice_records_stats_and_logs() {
    let temp_dir = tempdir().expect("应能创建临时目录");
    let db_path = temp_dir.path().join("questpilot.db");

    let bank = QuestionBankRepository::new(open_store_at(&db_path))
        .create(CreateQuestionBankInput {
            name: "练习题库".to_string(),
            description: None,
            subject: None,
            chapter: None,
        })
        .expect("应能创建题库");

    QuestionRepository::new(open_store_at(&db_path))
        .create_batch(
            bank.id,
            vec![
                sample_single_question("排序算法", "A"),
                sample_boolean_question("栈是先进后出结构"),
            ],
        )
        .expect("应能批量创建题目");

    PracticeRepository::new(open_store_at(&db_path))
        .save_record(PracticeRecordInput {
            bank_id: bank.id,
            total: 2,
            correct: 1,
            wrong: 1,
            accuracy: 50,
        })
        .expect("应能保存练习记录");

    let records = PracticeRepository::new(open_store_at(&db_path))
        .get_records(bank.id, Some(10))
        .expect("应能读取练习记录");
    assert_eq!(records.len(), 1);
    assert_eq!(records[0].accuracy, 50);

    let stats = PracticeRepository::new(open_store_at(&db_path))
        .get_all_stats()
        .expect("应能读取练习统计");
    assert_eq!(stats.len(), 1);
    assert_eq!(stats[0].bank_id, bank.id);
    assert_eq!(stats[0].practice_count, 1);
    assert_eq!(stats[0].avg_accuracy, 50);

    let dashboard = StatsRepository::new(open_store_at(&db_path))
        .get_dashboard()
        .expect("应能读取仪表盘统计");
    assert_eq!(dashboard.total_questions, 2);
    assert!(dashboard.today_questions >= 2);
    assert!(dashboard.week_questions >= 2);
    assert_eq!(dashboard.type_distribution.len(), 2);

    let single_distribution = StatsRepository::new(open_store_at(&db_path))
        .get_type_distribution(Some(bank.id))
        .expect("应能按题库读取题型分布")
        .into_iter()
        .find(|item| item.r#type == "single")
        .expect("应包含单选题统计");
    assert_eq!(single_distribution.count, 1);

    let logs = StatsRepository::new(open_store_at(&db_path))
        .get_operation_logs(Some(10))
        .expect("应能读取操作日志");
    assert!(!logs.is_empty());
    assert_eq!(logs[0].action, "完成练习");
}

#[test]
fn database_store_supports_wrong_book_workflow() {
    let temp_dir = tempdir().expect("应能创建临时目录");
    let db_path = temp_dir.path().join("questpilot.db");

    let bank = QuestionBankRepository::new(open_store_at(&db_path))
        .create(CreateQuestionBankInput {
            name: "错题题库".to_string(),
            description: None,
            subject: None,
            chapter: None,
        })
        .expect("应能创建题库");
    let first = QuestionRepository::new(open_store_at(&db_path))
        .create(bank.id, sample_single_question("错题 1", "A"))
        .expect("应能创建题目");
    let second = QuestionRepository::new(open_store_at(&db_path))
        .create(bank.id, sample_boolean_question("错题 2"))
        .expect("应能创建第二题");

    assert_eq!(
        SettingsRepository::new(open_store_at(&db_path))
            .get_wrong_book_threshold()
            .expect("应能读取默认阈值"),
        3
    );
    SettingsRepository::new(open_store_at(&db_path))
        .set_wrong_book_threshold(2)
        .expect("应能设置错题移除阈值");
    assert_eq!(
        SettingsRepository::new(open_store_at(&db_path))
            .get_wrong_book_threshold()
            .expect("应能读取保存阈值"),
        2
    );

    WrongBookRepository::new(open_store_at(&db_path))
        .update_from_practice_tx(
            &[
                WrongBookPracticeResult {
                    question_id: first.id,
                    bank_id: bank.id,
                    is_correct: false,
                },
                WrongBookPracticeResult {
                    question_id: second.id,
                    bank_id: bank.id,
                    is_correct: false,
                },
            ],
            2,
        )
        .expect("应能同步错题本");

    let counts = WrongBookRepository::new(open_store_at(&db_path))
        .get_counts_by_bank()
        .expect("应能读取错题计数");
    assert_eq!(counts.len(), 1);
    assert_eq!(counts[0].bank_id, bank.id);
    assert_eq!(counts[0].count, 2);

    let items = WrongBookRepository::new(open_store_at(&db_path))
        .get_items(Some(bank.id), 0, 20)
        .expect("应能读取错题列表");
    assert_eq!(items.len(), 2);
    assert!(items.iter().any(|item| item.question_id == first.id));

    let random = WrongBookRepository::new(open_store_at(&db_path))
        .get_random_questions(Some(bank.id), Some(10))
        .expect("应能随机读取错题");
    assert_eq!(random.len(), 2);

    WrongBookRepository::new(open_store_at(&db_path))
        .update_from_practice_tx(
            &[
                WrongBookPracticeResult {
                    question_id: first.id,
                    bank_id: bank.id,
                    is_correct: true,
                },
                WrongBookPracticeResult {
                    question_id: first.id,
                    bank_id: bank.id,
                    is_correct: true,
                },
            ],
            2,
        )
        .expect("连续答对应能同步错题本");
    assert_eq!(
        WrongBookRepository::new(open_store_at(&db_path))
            .count_items(Some(bank.id))
            .expect("应能统计错题数量"),
        1
    );

    WrongBookRepository::new(open_store_at(&db_path))
        .remove_item(second.id)
        .expect("应能移除单个错题");
    assert_eq!(
        WrongBookRepository::new(open_store_at(&db_path))
            .count_items(Some(bank.id))
            .expect("移除后统计不应失败"),
        0
    );

    WrongBookRepository::new(open_store_at(&db_path))
        .update_from_practice_tx(
            &[WrongBookPracticeResult {
                question_id: second.id,
                bank_id: bank.id,
                is_correct: false,
            }],
            2,
        )
        .expect("应能使用默认阈值同步错题");
    WrongBookRepository::new(open_store_at(&db_path))
        .clear(Some(bank.id))
        .expect("应能清空指定题库错题");
    assert_eq!(
        WrongBookRepository::new(open_store_at(&db_path))
            .count_items(Some(bank.id))
            .expect("清空后统计不应失败"),
        0
    );
}

#[test]
fn database_store_supports_draft_and_api_config() {
    let temp_dir = tempdir().expect("应能创建临时目录");
    let db_path = temp_dir.path().join("questpilot.db");

    assert!(DraftRepository::new(open_store_at(&db_path))
        .load()
        .expect("读取空草稿不应失败")
        .is_none());

    DraftRepository::new(open_store_at(&db_path))
        .save(json!({
            "type": "single",
            "content": "CPU 的基本组成包括什么？",
            "answer": "运算器|控制器"
        }))
        .expect("应能保存草稿");
    let draft = DraftRepository::new(open_store_at(&db_path))
        .load()
        .expect("应能读取草稿")
        .expect("草稿应存在");
    assert_eq!(draft["type"], "single");
    assert_eq!(draft["content"], "CPU 的基本组成包括什么？");
    assert!(draft.get("savedAt").and_then(|v| v.as_str()).is_some());

    DraftRepository::new(open_store_at(&db_path))
        .clear()
        .expect("应能清除草稿");
    assert!(DraftRepository::new(open_store_at(&db_path))
        .load()
        .expect("清除后读取不应失败")
        .is_none());

    let default_config = SettingsRepository::new(open_store_at(&db_path))
        .get_api_config()
        .expect("应能读取默认 API 配置");
    assert_eq!(default_config.api_url, "https://api.openai.com");
    assert_eq!(default_config.model_id, "gpt-3.5-turbo");
    assert_eq!(default_config.provider, "custom");
    assert_eq!(default_config.api_key, "");

    SettingsRepository::new(open_store_at(&db_path))
        .set_api_config(ApiConfig {
            api_key: "token-test".to_string(),
            api_url: "https://api.example.com".to_string(),
            model_id: "model-x".to_string(),
            provider: "openai".to_string(),
        })
        .expect("应能保存 API 配置");
    let saved_config = SettingsRepository::new(open_store_at(&db_path))
        .get_api_config()
        .expect("应能读取保存后的 API 配置");
    assert_eq!(saved_config.api_key, "token-test");
    assert_eq!(saved_config.api_url, "https://api.example.com");
    assert_eq!(saved_config.model_id, "model-x");
    assert_eq!(saved_config.provider, "openai");

    SettingsRepository::new(open_store_at(&db_path))
        .set_api_config(ApiConfig {
            api_key: "   ".to_string(),
            api_url: "https://api.updated.example.com".to_string(),
            model_id: "model-y".to_string(),
            provider: "custom".to_string(),
        })
        .expect("空 API Key 应保留已有配置");
    let preserved_config = SettingsRepository::new(open_store_at(&db_path))
        .get_api_config()
        .expect("应能读取保留后的 API 配置");
    assert_eq!(preserved_config.api_key, "token-test");
    assert_eq!(preserved_config.api_url, "https://api.updated.example.com");
    assert_eq!(preserved_config.model_id, "model-y");
    assert_eq!(preserved_config.provider, "custom");
}

#[test]
fn database_store_supports_prompt_crud_with_default_prompt_guard() {
    let temp_dir = tempdir().expect("应能创建临时目录");
    let db_path = temp_dir.path().join("questpilot.db");

    let prompts = PromptRepository::new(open_store_at(&db_path))
        .list_all()
        .expect("应能读取 Prompt 列表");
    assert_eq!(prompts.len(), 1);
    assert!(prompts[0].is_default);
    assert_eq!(prompts[0].name, "默认");

    let created = PromptRepository::new(open_store_at(&db_path))
        .create(CreatePromptInput {
            name: "  考研导师  ".to_string(),
            content: "  先诊断用户哪里没懂，再回答。  ".to_string(),
        })
        .expect("应能创建 Prompt");
    assert_eq!(created.name, "考研导师");
    assert_eq!(created.content, "先诊断用户哪里没懂，再回答。");
    assert!(!created.is_default);

    let updated = PromptRepository::new(open_store_at(&db_path))
        .update(
            created.id,
            CreatePromptInput {
                name: "408 导师".to_string(),
                content: "用 408 复习视角回答。".to_string(),
            },
        )
        .expect("应能更新 Prompt")
        .expect("Prompt 应存在");
    assert_eq!(updated.name, "408 导师");

    let by_id = PromptRepository::new(open_store_at(&db_path))
        .find_by_id(created.id)
        .expect("按 ID 读取 Prompt 不应失败")
        .expect("Prompt 应存在");
    assert_eq!(by_id.content, "用 408 复习视角回答。");

    let default_prompt = prompts.into_iter().find(|p| p.is_default).unwrap();
    assert!(PromptRepository::new(open_store_at(&db_path))
        .delete(default_prompt.id)
        .is_err());

    PromptRepository::new(open_store_at(&db_path))
        .delete(created.id)
        .expect("应能删除非默认 Prompt");
    assert!(PromptRepository::new(open_store_at(&db_path))
        .find_by_id(created.id)
        .expect("删除后查询不应失败")
        .is_none());
}

#[test]
fn database_store_supports_chat_history_crud() {
    let temp_dir = tempdir().expect("应能创建临时目录");
    let db_path = temp_dir.path().join("questpilot.db");

    let prompt = PromptRepository::new(open_store_at(&db_path))
        .create(CreatePromptInput {
            name: "答疑 Prompt".to_string(),
            content: "保持简洁。".to_string(),
        })
        .expect("应能创建 Prompt");

    let saved = ChatHistoryRepository::new(open_store_at(&db_path))
        .save(ChatHistoryInput {
            title: Some("  二叉树问题  ".to_string()),
            messages: json!([
                { "role": "user", "content": "什么是满二叉树？" },
                { "role": "assistant", "content": "所有分支结点都有两个孩子。" }
            ]),
            prompt_id: Some(prompt.id),
        })
        .expect("应能保存聊天记录");
    assert_eq!(saved.title, "二叉树问题");
    assert_eq!(saved.prompt_id, Some(prompt.id));
    assert!(
        saved
            .messages
            .as_ref()
            .expect("保存结果应包含消息")
            .as_array()
            .expect("消息应为数组")
            .len()
            == 2
    );

    let list = ChatHistoryRepository::new(open_store_at(&db_path))
        .list_all(Some(50))
        .expect("应能读取聊天记录列表");
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].id, saved.id);
    assert!(list[0].messages.is_none());

    let updated = ChatHistoryRepository::new(open_store_at(&db_path))
        .update(
            saved.id,
            json!([
                { "role": "user", "content": "更新后的问题" },
                { "role": "assistant", "content": "更新后的回答" }
            ]),
        )
        .expect("应能更新聊天记录")
        .expect("聊天记录应存在");
    assert_eq!(
        updated.messages.as_ref().expect("更新结果应包含消息")[0]["content"],
        "更新后的问题"
    );

    let by_id = ChatHistoryRepository::new(open_store_at(&db_path))
        .find_by_id(saved.id)
        .expect("按 ID 读取聊天记录不应失败")
        .expect("聊天记录应存在");
    assert_eq!(
        by_id.messages.as_ref().expect("详情应包含消息")[1]["content"],
        "更新后的回答"
    );

    ChatHistoryRepository::new(open_store_at(&db_path))
        .delete(saved.id)
        .expect("应能删除聊天记录");
    assert!(ChatHistoryRepository::new(open_store_at(&db_path))
        .find_by_id(saved.id)
        .expect("删除后查询不应失败")
        .is_none());
}

#[test]
fn question_bank_categories_persist_and_can_be_cleared() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("questpilot.db");
    let repository = QuestionBankRepository::new(DatabaseStore::open(&path).unwrap());
    let bank = repository.create(CreateQuestionBankInput {
        name: "作业".into(),
        description: None,
        subject: None,
        chapter: None,
    }).unwrap();
    let changes = |subject: &str, chapter: &str| CreateQuestionBankInput {
        name: bank.name.clone(),
        description: None,
        subject: Some(subject.into()),
        chapter: Some(chapter.into()),
    };
    repository.update(bank.id, changes(" 数据科学 ", " 数据预处理 ")).unwrap();
    let reopened = QuestionBankRepository::new(DatabaseStore::open(&path).unwrap());
    let stored = reopened.find_by_id(bank.id).unwrap().unwrap();
    assert_eq!(stored.subject.as_deref(), Some("数据科学"));
    assert_eq!(stored.chapter.as_deref(), Some("数据预处理"));
    assert!(reopened.update(bank.id, changes("", "孤立章节")).is_err());
    assert_eq!(reopened.update(bank.id, changes("", "")).unwrap().unwrap().subject, None);
}

#[test]
fn detailed_practice_logs_split_mixed_attempts_and_retry_without_duplicates() {
    use questpilot_tauri_lib::database::{PracticeAttemptInput, PracticeAttemptQuestion};
    use serde_json::json;
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("questpilot.db");
    let banks = QuestionBankRepository::new(DatabaseStore::open(&path).unwrap());
    let add = |name: &str| banks.create(CreateQuestionBankInput {
        name: name.into(), description: None, subject: None, chapter: None,
    }).unwrap().id;
    let first = add("作业一");
    let second = add("作业二");
    let questions = QuestionRepository::new(DatabaseStore::open(&path).unwrap());
    let first_question = questions.create(first, sample_boolean_question("第一题")).unwrap().id;
    let second_question = questions.create(second, sample_boolean_question("第二题")).unwrap().id;
    let raw = rusqlite::Connection::open(&path).unwrap();
    raw.execute_batch("CREATE TRIGGER fail_wrong_book BEFORE INSERT ON wrong_book
                       BEGIN SELECT RAISE(ABORT, 'simulated interruption'); END;").unwrap();
    let repo = PracticeRepository::new(DatabaseStore::open(&path).unwrap());
    let commit = |status: &str, key: &str| {
        let row = |bank_id, position, answer, outcome: &str, is_correct| PracticeAttemptQuestion {
            bank_id,
            question_id: if bank_id == first {first_question} else {second_question},
            position,
            snapshot: json!({ "type": "single", "content": "旧题干", "answer": "B" }),
            answer,
            outcome: outcome.into(),
            is_correct,
            first_answer_at: Some("2026-11-28T12:00:01.000Z".into()),
            last_answer_at: Some("2026-11-28T12:00:04.000Z".into()),
        };
        repo.save_attempt(PracticeAttemptInput {
            attempt_key: key.into(), mode: "exam".into(), status: status.into(),
            started_at: "2026-11-28T12:00:00.000Z".into(),
            finished_at: "2026-11-28T12:00:10.000Z".into(), duration_ms: 10_000,
            questions: vec![
                row(first, 2, Some(json!("B")), "correct", Some(true)),
                row(second, 1, None, "unanswered", (status != "abandoned").then_some(false)),
            ],
            self_assessments: vec![],
        })
    };
    assert!(commit("submitted", "session-one").is_err());
    assert!(repo.get_records(first, None).unwrap().is_empty());
    raw.execute_batch("DROP TRIGGER fail_wrong_book;").unwrap();
    commit("submitted", "session-one").unwrap();
    commit("submitted", "session-one").unwrap();
    commit("abandoned", "session-two").unwrap();
    let dashboard = StatsRepository::new(DatabaseStore::open(&path).unwrap()).get_dashboard().unwrap();
    assert_eq!(dashboard.completed_attempts, 1);
    let wrong_count = raw.query_row("SELECT wrong_count FROM wrong_book WHERE question_id = ?1",
        [second_question], |row| row.get::<_, i64>(0)).unwrap();
    assert_eq!(wrong_count, 1);
    let history = repo.attempt_history(first, 1).unwrap();
    assert_eq!(history.total_sessions, 2);
    assert_eq!(history.completed_sessions, 1);
    assert_eq!(history.average_duration_ms, 10_000);
    assert_eq!(history.by_type[0].correct, 1);
    assert_eq!(repo.get_records(first, None).unwrap().len(), 1);
    assert_eq!(repo.get_records(second, None).unwrap()[0].accuracy, 0);
    let session = history.sessions.iter().find(|entry| entry.status == "submitted").unwrap();
    let details = repo.attempt_detail(first, session.id).unwrap();
    assert_eq!(details[0].position, 2);
    assert_eq!(details[0].answer, Some(json!("B")));
    assert_eq!(details[0].snapshot["content"], "旧题干");
    assert_eq!(details[0].last_answer_at.as_deref(), Some("2026-11-28T12:00:04.000Z"));
    assert!(repo.attempt_detail(second, session.id).unwrap().is_empty());
}

#[test]
fn editing_questions_keeps_import_source_and_scoring_metadata() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("questpilot.db");
    let bank = QuestionBankRepository::new(DatabaseStore::open(&path).unwrap())
        .create(CreateQuestionBankInput { name: "作业".into(), description: None, subject: None, chapter: None }).unwrap();
    let repo = QuestionRepository::new(DatabaseStore::open(&path).unwrap());
    let mut input = sample_boolean_question("原始题目");
    input.source_qid = Some("42".into());
    input.source_meta = Some(serde_json::json!({"platform":"chaoxing","answer_source":"official"}));
    input.points = Some(2.0);
    input.rubric = Some("标准".into());
    let old = repo.create(bank.id, input).unwrap();
    let changed = repo.update(old.id, sample_boolean_question("修改题目")).unwrap().unwrap();
    assert_eq!(changed.source_qid, old.source_qid);
    assert_eq!(changed.source_meta, old.source_meta);
    assert_eq!(changed.points, Some(2.0));
    assert_eq!(changed.rubric.as_deref(), Some("标准"));
}

#[test]
fn fill_questions_keep_per_blank_alternatives_and_allow_literal_pipes() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("questpilot.db");
    let bank = QuestionBankRepository::new(DatabaseStore::open(&path).unwrap()).create(CreateQuestionBankInput {
        name: "填空".into(), description: None, subject: None, chapter: None,
    }).unwrap();
    let repo = QuestionRepository::new(DatabaseStore::open(&path).unwrap());
    let make_input = |meta| {
        let mut input = sample_boolean_question("填写 ____ 和 ____。");
        input.r#type = "fill".into();
        input.answer = "append()|a|b".into();
        input.source_meta = Some(meta);
        input
    };
    let mut metadata = serde_json::json!({
        "platform": "chaoxing", "blank_count": 2,
        "fill_answers": [["append()", "append"], ["a|b", "a | b"]]
    });
    let saved = repo.create(bank.id, make_input(metadata.clone())).unwrap();
    assert_eq!(repo.find_by_id(saved.id).unwrap().unwrap().source_meta.as_ref(), Some(&metadata));
    metadata["fill_answers"][1] = serde_json::json!([]);
    assert!(repo.update(saved.id, make_input(metadata)).is_err());
    assert_eq!(repo.find_by_id(saved.id).unwrap().unwrap().source_meta, saved.source_meta);
}

#[test]
fn learning_backup_keeps_coding_attempts_self_assessments_and_templates() {
    use questpilot_tauri_lib::database::{backup, ExamQuota, ExamTemplate, PracticeAttemptInput,
        PracticeAttemptQuestion, SelfAssessment};
    use serde_json::json;

    let directory = tempfile::tempdir().unwrap();
    let live = directory.path().join("原始 数据.db");
    let backup_path = directory.path().join("课程备份.qpbackup");
    let restored = directory.path().join("已恢复.db");
    let bank = QuestionBankRepository::new(DatabaseStore::open(&live).unwrap())
        .create(CreateQuestionBankInput {
            name: "作业四".into(), description: None, subject: Some("数据科学".into()), chapter: None,
        }).unwrap();
    let questions = QuestionRepository::new(DatabaseStore::open(&live).unwrap());
    let mut code = sample_boolean_question("写出代码");
    code.r#type = "coding".into();
    code.answer = "print(1)".into();
    let coding = questions.create(bank.id, code).unwrap();
    let missed = questions.create(bank.id, sample_boolean_question("判断题")).unwrap();
    let raw = rusqlite::Connection::open(&live).unwrap();
    raw.execute("INSERT INTO settings (key, value) VALUES ('ai_api_key', 'fake-test-credential')", []).unwrap();

    let practice = PracticeRepository::new(DatabaseStore::open(&live).unwrap());
    practice.save_exam_templates(vec![ExamTemplate {
        name: "期末".into(), bank_ids: vec![bank.id], minutes: 45,
        quotas: vec![ExamQuota { kind: "coding".into(), count: 1, points: 5.0 }],
    }]).unwrap();
    practice.save_attempt(PracticeAttemptInput {
        attempt_key: "backup-test".into(), mode: "ordered".into(), status: "submitted".into(),
        self_assessments: vec![SelfAssessment { question_id: coding.id, score: None, note: "初次手推有遗漏".into(), checked_points: vec!["写出关键步骤".into()] }],
        started_at: "2026-11-28T12:00:00Z".into(), finished_at: "2026-11-28T12:00:10Z".into(),
        duration_ms: 10_000,
        questions: vec![
            PracticeAttemptQuestion {
                bank_id: bank.id, question_id: coding.id, position: 1, snapshot: json!({"type":"coding","content": coding.content, "points":5, "flagged": true}),
                answer: Some(json!("print(2)")), outcome: "review".into(), is_correct: None,
                first_answer_at: None, last_answer_at: None,
            },
            PracticeAttemptQuestion {
                bank_id: bank.id, question_id: missed.id, position: 2, snapshot: json!({"type":"boolean"}),
                answer: Some(json!("错误")), outcome: "incorrect".into(), is_correct: Some(false),
                first_answer_at: None, last_answer_at: None,
            },
        ],
    }).unwrap();
    let saved_inline = practice.self_assessments("backup-test").unwrap();
    assert_eq!(saved_inline[0].note, "初次手推有遗漏");
    assert_eq!(saved_inline[0].score, None);
    assert_eq!(saved_inline[0].checked_points, vec!["写出关键步骤"]);
    assert!(practice.save_self_assessment("backup-test", SelfAssessment {
        question_id: coding.id, score: Some(6.0), note: String::new(), checked_points: vec![],
    }).is_err());
    practice.save_self_assessment("backup-test", SelfAssessment {
        question_id: coding.id, score: Some(2.5), note: "输出值错误".into(),
        checked_points: saved_inline[0].checked_points.clone(),
    }).unwrap();
    let exported = backup::export_learning_backup(&live, &backup_path).unwrap();
    assert_eq!((exported.banks, exported.questions, exported.attempts, exported.answers, exported.wrong_questions), (1, 2, 1, 2, 1));
    let stored = rusqlite::Connection::open(&backup_path).unwrap();
    let copied_key: i64 = stored.query_row("SELECT COUNT(*) FROM settings WHERE key = 'ai_api_key'", [], |row| row.get(0)).unwrap();
    assert_eq!(copied_key, 0);
    DatabaseStore::open(&restored).unwrap();
    assert!(backup::restore_learning_backup(&restored, &live).is_err());
    assert_eq!(backup::restore_learning_backup(&restored, &backup_path).unwrap().answers, 2);
    assert!(backup::restore_learning_backup(&restored, &backup_path).is_err());
    let store = || DatabaseStore::open(&restored).unwrap();
    let repo = PracticeRepository::new(store());
    let history = repo.attempt_history(bank.id, 1).unwrap();
    let rows = repo.attempt_detail(bank.id, history.sessions[0].id).unwrap();
    assert_eq!(rows[0].snapshot["flagged"], true);
    assert_eq!(rows[0].answer, Some(json!("print(2)")));
    let restored_assessments = repo.self_assessments("backup-test").unwrap();
    assert_eq!(restored_assessments[0].score, Some(2.5));
    assert_eq!(restored_assessments[0].note, "输出值错误");
    assert_eq!(restored_assessments[0].checked_points, vec!["写出关键步骤"]);
    assert_eq!(repo.exam_templates().unwrap()[0].quotas[0].points, 5.0);
    let coding = QuestionRepository::new(store()).find_by_id(coding.id).unwrap().unwrap();
    assert_eq!(coding.r#type, "coding");
    assert_eq!(coding.answer, "print(1)");
    assert_eq!(WrongBookRepository::new(store()).get_counts_by_bank().unwrap()[0].count, 1);
}

#[test]
fn supplements_answers_in_place_and_rejects_a_stale_conflict() {
    use questpilot_tauri_lib::services::chaoshi_import::supplement_answers;

    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("questpilot.db");
    let bank = QuestionBankRepository::new(DatabaseStore::open(&path).unwrap())
        .create(CreateQuestionBankInput { name: "学习通作业".into(), description: None, subject: None, chapter: None }).unwrap();
    let store = DatabaseStore::open(&path).unwrap();
    let repo = QuestionRepository::new(DatabaseStore::open(&path).unwrap());
    let mut input = sample_boolean_question("原题目");
    input.source_qid = Some("42".into());
    input.source_meta = Some(serde_json::json!({"platform": "chaoxing", "question_number": 1, "answer_source": "reference"}));
    let question = repo.create(bank.id, input).unwrap();
    let grade = r#"<div class="questionLi" id="question42"><span class="rightAnswerContent">错误</span></div>"#;
    let preview = supplement_answers(&store, bank.id, grade, None).unwrap();
    assert_eq!(preview.changes[0].question_id, question.id);
    assert_eq!(preview.changes[0].current_source.as_deref(), Some("reference"));
    assert_eq!(preview.changes[0].source, "official");
    assert_eq!(repo.find_by_id(question.id).unwrap().unwrap().answer, question.answer);
    let selected = preview.changes;
    let updated = supplement_answers(&store, bank.id, grade, Some(selected.clone())).unwrap();
    assert_eq!(updated.updated, 1);
    let changed = repo.find_by_id(question.id).unwrap().unwrap();
    assert_eq!(changed.bank_id, bank.id);
    assert_eq!(changed.answer, "错误");
    assert_eq!(changed.source_meta.unwrap()["answer_source"], "official");
    assert!(supplement_answers(&store, bank.id, grade, Some(selected)).is_err());
}

#[test]
fn analytics_deduplicates_mixed_exams_and_keeps_outcomes_and_filters_distinct() {
    use questpilot_tauri_lib::database::{
        analytics::{get_practice_analytics, AnalyticsFilter}, PracticeAttemptInput,
        PracticeAttemptQuestion, SelfAssessment,
    };
    use serde_json::json;
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("questpilot.db");
    let banks = QuestionBankRepository::new(DatabaseStore::open(&path).unwrap());
    let create_bank = |name: &str, chapter: &str| banks.create(CreateQuestionBankInput {
        name: name.into(), description: None, subject: Some("数据科学".into()), chapter: Some(chapter.into()),
    }).unwrap().id;
    let first = create_bank("作业二", "数据预处理");
    let second = create_bank("作业四", "编程");
    let repo = PracticeRepository::new(DatabaseStore::open(&path).unwrap());
    let item = |bank_id, question_id, kind: &str, result: &str, right, answered, flagged| PracticeAttemptQuestion {
        bank_id, question_id, position: question_id,
        snapshot: json!({ "type": kind, "content": "题目", "points": 2, "answer": "参考", "flagged": flagged }),
        answer: if answered { Some(json!("作答")) } else { None },
        outcome: result.into(), is_correct: right, first_answer_at: None, last_answer_at: None,
    };
    let save = |key: &str, date: &str, status: &str, duration_ms, questions| {
        repo.save_attempt(PracticeAttemptInput {
            attempt_key: key.into(), mode: "exam".into(), status: status.into(),
            started_at: date.into(), finished_at: date.into(), duration_ms, questions, self_assessments: vec![],
        }).unwrap();
    };
    save("mixed", "2026-11-01T12:00:00Z", "submitted", 20_000, vec![
        item(first, 1, "single", "incorrect", Some(false), true, true),
        item(second, 2, "coding", "review", None, true, false),
    ]);
    save("resume", "2026-11-03T12:00:00Z", "timed_out", 40_000, vec![
        item(first, 1, "single", "correct", Some(true), true, false),
        item(first, 3, "single", "unanswered", Some(false), false, false),
        item(second, 2, "coding", "review", None, true, false),
    ]);
    save("abandoned", "2026-11-04T12:00:00Z", "abandoned", 90_000, vec![
        item(first, 1, "single", "incorrect", Some(false), true, false),
    ]);
    repo.save_self_assessment("mixed", SelfAssessment { question_id: 2, score: Some(0.5), note: "".into(), checked_points: vec![] }).unwrap();
    let store = DatabaseStore::open(&path).unwrap();
    let stats = get_practice_analytics(&store, AnalyticsFilter::default()).unwrap();
    assert_eq!((stats.activity.completed, stats.activity.timed_out, stats.activity.abandoned), (2, 1, 1));
    assert_eq!(stats.activity.duration_ms, 60_000);
    assert_eq!(stats.activity.median_ms, Some(30_000));
    assert_eq!((stats.answers.seen, stats.answers.answered, stats.answers.graded, stats.answers.correct), (5, 4, 3, 1));
    assert_eq!((stats.answers.incorrect, stats.answers.unanswered, stats.answers.flagged), (1, 1, 1));
    assert_eq!((stats.answers.pending_self, stats.answers.self_graded, stats.answers.partial_self), (1, 1, 1));
    assert_eq!((stats.answers.earned_points, stats.answers.graded_points), (2.5, 8.0));
    assert_eq!(stats.unique_questions, 3);
    assert_eq!(stats.questions[0].recovered, 1);
    assert_eq!(stats.by_subject[0].completed, 2);
    assert_eq!(stats.by_chapter.len(), 2);
    assert_eq!(stats.recent[2].banks, vec![first, second]);
    let selected = get_practice_analytics(&store, AnalyticsFilter {
        chapter: Some("编程".into()), mode: Some("exam".into()),
        since: Some("2026-11-02T00:00:00Z".into()), until: Some("2026-11-04T00:00:00Z".into()),
        ..Default::default()
    }).unwrap();
    assert_eq!(selected.activity.completed, 1);
    assert_eq!(selected.answers.seen, 1);
    assert_eq!(selected.answers.pending_self, 1);
    assert_eq!(selected.activity.duration_ms, 40_000);
    let selected_session = &selected.recent[0];
    assert_eq!(selected_session.banks, vec![second]);
    let review = repo.attempt_review(selected_session.session_id).unwrap().unwrap();
    assert_eq!(review.attempt_key, "resume");
    assert_eq!(review.status, "timed_out");
    assert_eq!(review.duration_ms, 40_000);
    assert_eq!(
        review.questions.iter().map(|row| (row.position, row.bank_id)).collect::<Vec<_>>(),
        vec![(1, first), (2, second), (3, first)],
    );
    assert_eq!(review.questions[2].outcome, "unanswered");
    assert!(repo.attempt_review(i64::MAX).unwrap().is_none());
    assert!(get_practice_analytics(&store, AnalyticsFilter {
        since: Some("invalid".into()), ..Default::default()
    }).is_err());
}

#[test]
fn clearing_learning_data_keeps_other_subjects_and_question_banks() {
    use questpilot_tauri_lib::database::{
        analytics::{get_practice_analytics, AnalyticsFilter},
        repositories::practice_repo::LearningHistoryScope,
        PracticeAttemptInput, PracticeAttemptQuestion, SelfAssessment,
    };
    let folder = tempdir().unwrap();
    let path = folder.path().join("questpilot.db");
    let open = || DatabaseStore::open(&path).unwrap();
    let banks = QuestionBankRepository::new(open());
    let create_bank = |name: &str, subject: Option<&str>| {
        banks.create(CreateQuestionBankInput {
            name: name.into(),
            description: None,
            subject: subject.map(str::to_string),
            chapter: None,
        }).unwrap().id
    };
    let data = create_bank("预处理", Some("数据科学"));
    let data_two = create_bank("算法", Some("数据科学"));
    let python = create_bank("练习题", Some("Python"));
    let unclassified = create_bank("旧题库", None);
    let items = QuestionRepository::new(open());
    let repo = PracticeRepository::new(open());
    let conn = Connection::open(&path).unwrap();
    let bank_ids = [data, data_two, python, unclassified];
    let question_ids = bank_ids.map(|bank| {
        let q = items.create(bank, sample_single_question("测试题", "A")).unwrap();
        conn.execute("INSERT INTO fsrs_state (question_id, bank_id) VALUES (?1, ?2)", [q.id, bank]).unwrap();
        conn.execute("INSERT INTO wrong_book (question_id, bank_id, wrong_count) VALUES (?1, ?2, 3)", [q.id, bank]).unwrap();
        repo.save_record(PracticeRecordInput { bank_id: bank, total: 1, correct: 1, wrong: 0, accuracy: 100 }).unwrap();
        q.id
    });
    repo.save_attempt(PracticeAttemptInput {
        attempt_key: "mixed".into(),
        mode: "exam".into(),
        status: "submitted".into(),
        started_at: "2026-11-15T12:00:00Z".into(),
        finished_at: "2026-11-15T12:00:30Z".into(),
        duration_ms: 30_000,
        questions: bank_ids.into_iter().zip(question_ids).enumerate().map(|(i, (bank_id, question_id))| {
            PracticeAttemptQuestion {
                bank_id, question_id, position: i as i64 + 1,
                snapshot: json!({"type": "short", "content": "测试题", "answer": "示例", "points": 1, "flagged": true}),
                answer: Some(json!("作答")),
                outcome: "review".into(), is_correct: None,
                first_answer_at: None, last_answer_at: None,
            }
        }).collect(),
        self_assessments: vec![],
    }).unwrap();
    for question_id in [question_ids[0], question_ids[2]] {
        repo.save_self_assessment("mixed", SelfAssessment {
            question_id, score: Some(0.5), note: "自评".into(), checked_points: vec![],
        }).unwrap();
    }
    conn.execute("INSERT INTO drafts (id, data) VALUES (1, '{}')", []).unwrap();
    conn.execute("INSERT INTO operation_logs (action) VALUES ('学习通导入')", []).unwrap();
    let non_practice_logs: i64 = conn.query_row(
        "SELECT COUNT(*) FROM operation_logs WHERE action NOT IN ('答题日志', '完成练习')",
        [], |row| row.get(0),
    ).unwrap();
    assert!(repo.clear_learning_history(LearningHistoryScope::Subject { name: " ".into() }).is_err());
    let stats_for = |subject: Option<&str>| get_practice_analytics(&open(), AnalyticsFilter {
        subject: subject.map(str::to_string), ..Default::default()
    }).unwrap();
    assert_eq!(stats_for(Some("数据科学")).answers.seen, 2);
    assert_eq!(stats_for(Some("")).recent[0].banks, vec![unclassified]);
    assert_eq!(stats_for(None).activity.completed, 1);

    repo.clear_learning_history(LearningHistoryScope::Subject { name: "数据科学".into() }).unwrap();
    assert!(stats_for(Some("数据科学")).recent.is_empty());
    assert_eq!(stats_for(None).recent[0].banks, vec![python, unclassified]);
    assert_eq!(repo.self_assessments("mixed").unwrap()[0].question_id, question_ids[2]);
    assert_eq!(repo.self_assessments("mixed").unwrap().len(), 1);
    let history_tables = ["practice_sessions", "answer_attempts", "practice_records", "wrong_book", "fsrs_state"];
    for table in history_tables {
        let kept = conn.prepare(&format!("SELECT bank_id FROM {table} ORDER BY bank_id")).unwrap()
            .query_map([], |row| row.get::<_,i64>(0)).unwrap().collect::<Result<Vec<_>,_>>().unwrap();
        assert_eq!(kept, vec![python, unclassified], "{table}");
    }
    repo.clear_learning_history(LearningHistoryScope::Uncategorized).unwrap();
    assert!(stats_for(Some("")).recent.is_empty());
    assert_eq!(stats_for(None).recent[0].banks, vec![python]);

    repo.clear_learning_history(LearningHistoryScope::All).unwrap();
    repo.clear_learning_history(LearningHistoryScope::All).unwrap();
    assert!(stats_for(None).recent.is_empty());
    for table in history_tables {
        let count: i64 = conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| row.get(0)).unwrap();
        assert_eq!(count, 0, "{table}");
    }
    for (table, expected) in [("questions", 4), ("question_banks", 4), ("subjects", 2), ("drafts", 1), ("operation_logs", non_practice_logs)] {
        let count: i64 = conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| row.get(0)).unwrap();
        assert_eq!(count, expected, "{table}");
    }
}

#[test]
fn single_log_deletion_updates_stats_and_preserves_other_attempts_after_migration_and_restore() {
    use questpilot_tauri_lib::database::{
        analytics::{get_practice_analytics, AnalyticsFilter},
        backup::{export_learning_backup, restore_learning_backup},
        today_review::get_today_review,
        PracticeAttemptInput, PracticeAttemptQuestion, SelfAssessment,
    };

    let folder = tempdir().unwrap();
    let db = folder.path().join("old.db");
    let open = || DatabaseStore::open(&db).unwrap();
    let banks = QuestionBankRepository::new(open());
    let create = |name: &str| {
        banks.create(CreateQuestionBankInput {
            name: name.into(),
            description: None,
            subject: None,
            chapter: None,
        }).unwrap().id
    };
    let first = create("作业一");
    let second = create("作业二");
    let questions = QuestionRepository::new(open());
    let first_q = questions.create(first, sample_boolean_question("练习题")).unwrap().id;
    let second_q = questions.create(second, sample_boolean_question("另一题")).unwrap().id;
    let repo = PracticeRepository::new(open());
    let record = |bank_id, question_id, position, kind: &str, flagged| PracticeAttemptQuestion {
        bank_id, question_id, position,
        snapshot: json!({"type":kind, "content":"作答", "points":1, "answer":"正确", "flagged":flagged}),
        answer: Some(json!("正确")),
        outcome: if kind == "short" { "review" } else { "correct" }.into(),
        is_correct: (kind != "short").then_some(true),
        first_answer_at: None,
        last_answer_at: None,
    };
    let save = |attempt_key: &str, mode: &str, time: &str, questions| {
        repo.save_attempt(PracticeAttemptInput {
            attempt_key: attempt_key.into(), mode: mode.into(), status: "submitted".into(),
            started_at: time.into(), finished_at: time.into(), duration_ms: 90_000,
            questions, self_assessments: vec![],
        }).unwrap();
    };
    save("keep", "ordered", "2026-11-15T13:10:11.100Z", vec![
        record(first, first_q, 1, "boolean", false),
    ]);
    save("remove", "exam", "2026-11-15T13:10:11.800Z", vec![
        record(first, first_q, 1, "boolean", true),
        record(second, second_q, 2, "short", false),
    ]);
    repo.save_self_assessment("remove", SelfAssessment {
        question_id: second_q, score: Some(0.5), note: "会随场次删除".into(), checked_points: vec![],
    }).unwrap();
    repo.save_record(PracticeRecordInput {
        bank_id: first, total: 2, correct: 0, wrong: 2, accuracy: 0,
    }).unwrap();
    let history = repo.attempt_history(first, 1).unwrap();
    let remove_id = history.sessions[0].id;
    assert_eq!(history.sessions[0].bank_count, 2);

    let package = folder.path().join("old.qpbackup");
    export_learning_backup(&db, &package).unwrap();
    for (path, is_backup) in [(&db, false), (&package, true)] {
        let conn = Connection::open(path).unwrap();
        conn.execute_batch(
            "PRAGMA foreign_keys=OFF;
             DROP INDEX idx_practice_records_session;
             ALTER TABLE practice_records DROP COLUMN session_id;
             DELETE FROM schema_migrations WHERE version = 7;",
        ).unwrap();
        if is_backup { conn.pragma_update(None, "user_version", 2).unwrap(); }
    }
    let restored = folder.path().join("restored.db");
    drop(DatabaseStore::open(&restored).unwrap());
    restore_learning_backup(&restored, &package).unwrap();

    for path in [&db, &restored] {
        let store = DatabaseStore::open(path).unwrap();
        let repo = PracticeRepository::new(DatabaseStore::open(path).unwrap());

        repo.delete_attempt(second, remove_id).unwrap();
        assert_eq!(repo.attempt_history(first, 1).unwrap().total_sessions, 2);
        assert_eq!(repo.get_records(first, None).unwrap().len(), 3);
        assert_eq!(get_today_review(&store).unwrap()[0].question_id, first_q);

        repo.delete_attempt(first, remove_id).unwrap();
        repo.delete_attempt(first, remove_id).unwrap();
        let stats = get_practice_analytics(&store, AnalyticsFilter::default()).unwrap();
        assert_eq!(stats.activity.completed, 1);
        assert_eq!(stats.answers.seen, 1);
        assert_eq!(repo.attempt_history(first, 1).unwrap().sessions[0].attempt_key, "keep");
        assert_eq!(repo.attempt_history(second, 1).unwrap().total_sessions, 0);
        assert!(repo.attempt_detail(first, remove_id).unwrap().is_empty());
        assert!(repo.self_assessments("remove").unwrap().is_empty());
        assert!(get_today_review(&store).unwrap().is_empty());
        let records = repo.get_records(first, None).unwrap();
        assert_eq!(records.len(), 2);
        assert!(records.iter().any(|row| row.accuracy == 0));
        assert!(records.iter().any(|row| row.accuracy == 100));
        assert!(QuestionRepository::new(DatabaseStore::open(path).unwrap()).find_by_id(second_q).unwrap().is_some());
    }
}

#[test]
fn subjects_survive_without_banks_and_rename_keeps_existing_bank_ids_and_chapters() {
    use questpilot_tauri_lib::database::backup;
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("questpilot.db");
    let store = || DatabaseStore::open(&path).unwrap();
    let banks = QuestionBankRepository::new(store());
    let first = banks.create(CreateQuestionBankInput {
        name: "作业二".into(), description: None, subject: Some("数据科学".into()), chapter: Some("数据预处理".into()),
    }).unwrap();
    let second = banks.create(CreateQuestionBankInput {
        name: "作业三".into(), description: None, subject: Some("数据科学".into()), chapter: Some("数据可视化".into()),
    }).unwrap();
    drop(banks);
    let legacy = rusqlite::Connection::open(&path).unwrap();
    legacy.execute_batch(
        "DROP TRIGGER subjects_from_bank_insert;
         DROP TRIGGER subjects_from_bank_update;
         DROP TABLE subjects;
         DELETE FROM schema_migrations WHERE version = 6;",
    ).unwrap();
    drop(legacy);

    let banks = QuestionBankRepository::new(store());
    assert_eq!(banks.list_subjects().unwrap(), vec!["数据科学"]);
    banks.create_subject("  高等数学  ".into()).unwrap();
    assert!(banks.create_subject("高等数学".into()).is_err());
    assert!(banks.create_subject("   ".into()).is_err());
    assert!(banks.rename_subject("数据科学", "高等数学".into()).is_err());
    assert!(banks.rename_subject("不存在", "学科".into()).is_err());
    banks.rename_subject("数据科学", "数据科学导论".into()).unwrap();
    banks.rename_subject("高等数学", "线性代数".into()).unwrap();
    assert_eq!(banks.list_subjects().unwrap(), vec!["数据科学导论", "线性代数"]);
    for (id, chapter) in [(first.id, "数据预处理"), (second.id, "数据可视化")] {
        let bank = banks.find_by_id(id).unwrap().unwrap();
        assert_eq!(bank.subject.as_deref(), Some("数据科学导论"));
        assert_eq!(bank.chapter.as_deref(), Some(chapter));
    }
    assert_eq!(banks.list_all().unwrap().len(), 2);

    let package = directory.path().join("学习.qpbackup");
    let restored = directory.path().join("restored.db");
    DatabaseStore::open(&restored).unwrap();
    backup::export_learning_backup(&path, &package).unwrap();
    backup::restore_learning_backup(&restored, &package).unwrap();
    let imported = QuestionBankRepository::new(DatabaseStore::open(&restored).unwrap());
    assert_eq!(imported.list_subjects().unwrap(), vec!["数据科学导论", "线性代数"]);

    let old_package = directory.path().join("旧版.qpbackup");
    std::fs::copy(&package, &old_package).unwrap();
    let old = rusqlite::Connection::open(&old_package).unwrap();
    old.execute_batch("DROP TRIGGER subjects_from_bank_insert;
                       DROP TRIGGER subjects_from_bank_update;
                       DROP TABLE subjects;
                       PRAGMA user_version = 1;").unwrap();
    drop(old);
    let legacy_restored = directory.path().join("legacy-restored.db");
    DatabaseStore::open(&legacy_restored).unwrap();
    backup::restore_learning_backup(&legacy_restored, &old_package).unwrap();
    let imported = QuestionBankRepository::new(DatabaseStore::open(&legacy_restored).unwrap());
    assert_eq!(imported.list_subjects().unwrap(), vec!["数据科学导论"]);
}
