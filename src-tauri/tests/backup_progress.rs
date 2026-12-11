use questpilot_tauri_lib::database::{
    backup::{
        acknowledge_practice_restore, export_learning_backup_with_progress,
        pending_practice_restore, preview_learning_backup, restore_learning_backup,
    },
    backup_progress::PracticeProgress,
    DatabaseStore,
};
use rusqlite::Connection;
use serde_json::{json, Value};

fn draft(key: &str, parked: bool) -> Value {
    json!({
        "config": null, "deadline": null, "mode": "ordered", "answerMode": "feedback",
        "clock": { "attemptKey": key, "startedAt": 1796100000000_i64 },
        "pausedAt": if parked { Some(1796100010000_i64) } else { None },
        "bankId": 1, "questions": [
            { "id": 1, "bankId": 1, "type": "boolean", "content": "第一题", "answer": "正确" },
            { "id": 2, "bankId": 1, "type": "boolean", "content": "第二题", "answer": "正确" },
            { "id": 3, "bankId": 1, "type": "boolean", "content": "第三题", "answer": "错误" }
        ],
        "userAnswers": { "1": "正确" }, "flagged": [1], "checkedIds": [1],
        "answerTimes": {}, "selfAssessmentDrafts": {}
    })
}

#[test]
fn backup_previews_both_drafts_then_recovers_exact_positions_via_durable_receipt() {
    let directory = tempfile::tempdir().unwrap();
    let live = directory.path().join("live.db");
    let target = directory.path().join("target.db");
    let archive = directory.path().join("progress.qpbackup");
    DatabaseStore::open(&live).unwrap();
    DatabaseStore::open(&target).unwrap();
    let conn = Connection::open(&live).unwrap();
    conn.execute_batch(
        "INSERT INTO question_banks(id, name, subject) VALUES (1, '测试题库', '测试课程');
         INSERT INTO questions(id, bank_id, type, content, answer) VALUES
            (1, 1, 'boolean', '第一题', '正确'), (2, 1, 'boolean', '第二题', '正确'),
            (3, 1, 'boolean', '第三题', '错误');
         INSERT INTO settings(key, value) VALUES ('exam_templates', '[{\"name\":\"模板\"}]'),
            ('api_key', '不要备份的配置');"
    ).unwrap();
    let active = draft("active", false);
    let parked = draft("parked", true);
    let progress = PracticeProgress {
        active: Some(active.clone()),
        parked: vec![parked.clone()],
        positions: [("active".into(), 2), ("parked".into(), 3)].into(),
    };
    let summary = export_learning_backup_with_progress(&live, &archive, Some(progress)).unwrap();
    assert!(summary.includes_progress);
    assert_eq!(summary.drafts.len(), 2);
    let (preview, blocked) = preview_learning_backup(&target, &archive).unwrap();
    assert_eq!(blocked, None);
    assert_eq!(preview.subjects, ["测试课程"]);
    assert_eq!(preview.questions, 3);
    assert_eq!(preview.exam_templates, 1);
    let list = serde_json::to_value(preview.drafts).unwrap();
    assert_eq!(list[0]["active"], true);
    assert_eq!(list[0]["resumeQuestion"], 2);
    assert_eq!(list[1]["savedPosition"], true);
    assert_eq!(list[1]["resumeQuestion"], 3);
    assert_eq!(list[1]["answered"], 1);
    let target_conn = Connection::open(&target).unwrap();
    assert_eq!(target_conn.query_row("SELECT COUNT(*) FROM questions", [], |row| row.get::<_, i64>(0)).unwrap(), 0);
    assert!(pending_practice_restore(&target).unwrap().is_none());

    restore_learning_backup(&target, &archive).unwrap();
    let pending = pending_practice_restore(&target).unwrap().unwrap();
    assert_eq!(pending.progress.active, Some(active));
    assert_eq!(pending.progress.parked, [parked]);
    assert_eq!(pending.progress.positions.get("parked"), Some(&3));
    acknowledge_practice_restore(&target, "other-restore").unwrap();
    assert!(pending_practice_restore(&target).unwrap().is_some());
    acknowledge_practice_restore(&target, &pending.receipt).unwrap();
    assert!(pending_practice_restore(&target).unwrap().is_none());
    assert!(preview_learning_backup(&target, &archive).unwrap().1.is_some());
    assert!(restore_learning_backup(&target, &archive).is_err());
    assert_eq!(target_conn.query_row("SELECT COUNT(*) FROM settings WHERE key = 'api_key'", [], |row| row.get::<_, i64>(0)).unwrap(), 0);
}

#[test]
fn older_archives_preview_and_restore_without_browser_drafts() {
    let directory = tempfile::tempdir().unwrap();
    let live = directory.path().join("live.db");
    let archive = directory.path().join("legacy.qpbackup");
    let target = directory.path().join("restored.db");
    DatabaseStore::open(&live).unwrap();
    DatabaseStore::open(&target).unwrap();
    Connection::open(&live).unwrap().execute(
        "INSERT INTO question_banks(name, subject) VALUES ('旧题库','旧课程')", [],
    ).unwrap();
    export_learning_backup_with_progress(&live, &archive, None).unwrap();
    Connection::open(&archive).unwrap().execute_batch(
        "DROP TABLE backup_practice_progress; PRAGMA user_version = 3",
    ).unwrap();
    let (preview, blocked) = preview_learning_backup(&target, &archive).unwrap();
    assert_eq!(blocked, None);
    assert_eq!(preview.banks, 1);
    assert!(!preview.includes_progress);
    assert!(!restore_learning_backup(&target, &archive).unwrap().includes_progress);
    assert!(pending_practice_restore(&target).unwrap().is_none());
}
