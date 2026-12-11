use std::fs;

use questpilot_tauri_lib::database::{
    learning_report::{prepare_learning_report, save_learning_report, LearningReportKind},
    DatabaseStore,
};
use rusqlite::Connection;
use serde_json::Value;

fn records(markdown: &str, heading: &str) -> Vec<Value> {
    markdown
        .split_once(&format!("## {heading}\n\n```jsonl\n"))
        .unwrap()
        .1
        .split_once("```\n")
        .unwrap()
        .0
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect()
}

#[test]
fn exports_only_chosen_subject_with_all_questions_and_versioned_attempts() {
    let temp = tempfile::tempdir().unwrap();
    let db = temp.path().join("local.db");
    let store = DatabaseStore::open(&db).unwrap();
    let content = Connection::open(&db).unwrap();
    content.execute_batch(
        "INSERT INTO subjects(name) VALUES ('空科目');
         INSERT INTO question_banks (id, name, subject, chapter) VALUES
           (1, '作业一', '数据科学', '清洗'), (2, '另一科题库', '其他科目', NULL);
         INSERT INTO questions(id, bank_id, type, content, answer, source_meta) VALUES
           (1, 1, 'single', '改版的现题', 'B', '{\"answer_source\":\"reference\"}'),
           (2, 1, 'short', '尚未练习', '', NULL),
           (3, 2, 'single', '其他科目私有题目', 'A', NULL),
           (5, 1, 'single', '只漏答', 'A', NULL),
           (6, 1, 'single', '仅主动结束', 'A', NULL);
         INSERT INTO practice_sessions(id, bank_id, mode, attempt_key, status, started_at, finished_at, duration_ms) VALUES
           (1, 1, 'exam', 'mixed-1', 'submitted', '2026-12-01T08:00:00Z', '2026-12-01T08:02:00Z', 120000),
           (2, 2, 'exam', 'mixed-1', 'submitted', '2026-12-01T08:00:00Z', '2026-12-01T08:02:00Z', 120000),
           (3, 1, 'ordered', 'abandoned-1', 'abandoned', '2026-12-01T08:02:00Z', '2026-12-01T08:03:00Z', 60000);
         INSERT INTO answer_attempts(session_id, bank_id, question_id, position, snapshot, answer, is_correct, outcome, score, graded_by, ai_feedback) VALUES
           (1, 1, 1, 1, '{\"type\":\"single\",\"content\":\"历史题干\",\"answer\":\"A\",\"flagged\":true}', '\"B\"', false, 'incorrect', NULL, NULL, NULL),
           (1, 1, 4, 3, '{\"type\":\"short\",\"content\":\"已删除历史题\",\"answer\":\"参考\",\"checkedSelfAssessmentPoints\":[\"说明原理\"]}', '\"我的答案\"', NULL, 'review', 0.5, 'self', '步骤遗漏'),
           (2, 2, 3, 2, '{\"type\":\"single\",\"content\":\"其他科目私有作答\",\"answer\":\"A\"}', '\"A\"', true, 'correct', NULL, NULL, NULL),
           (1, 1, 5, 4, '{\"type\":\"single\",\"content\":\"只漏答\",\"answer\":\"A\"}', NULL, false, 'unanswered', NULL, NULL, NULL),
           (3, 1, 6, 1, '{\"type\":\"single\",\"content\":\"仅主动结束\",\"answer\":\"A\"}', '\"A\"', true, 'correct', NULL, NULL, NULL);
         INSERT INTO practice_records(bank_id, total, correct, wrong, accuracy)
           VALUES (1, 5, 4, 1, 80);
         INSERT INTO settings(key, value) VALUES ('test_secret', '绝不导出的配置');"
    ).unwrap();
    content.execute("UPDATE questions SET code = ?1, analysis = ?2 WHERE id = 1",
        ["a\n```\nb", "保留解析"]).unwrap();
    drop(content);

    let path = temp.path().join("报告.md");
    let prepared = prepare_learning_report(&store, "数据科学", LearningReportKind::Full).unwrap();
    save_learning_report(&prepared, &path).unwrap();
    let summary = &prepared.summary;
    assert_eq!((summary.questions, summary.sessions), (4, 2));
    let report = fs::read_to_string(path).unwrap();
    assert_eq!(summary.bytes, report.len());
    assert!(!report.contains("其他科目"));
    assert!(!report.contains("绝不导出的配置"));
    assert!(report.contains("## 生成可导入的 AI 复习建议"));
    assert!(report.contains("\"questionId\":123"));
    let current = records(&report, "当前题库的全部题目");
    assert_eq!(current[0]["answerSource"], "reference");
    assert_eq!(current[0]["code"], "a\n```\nb");
    assert_eq!(current[1]["answerSource"], "missing");
    let sessions = records(&report, "答题场次（含机考）");
    assert_eq!(sessions[0]["totalBanks"], 2);
    assert_eq!(sessions[0]["durationMs"], 120000);
    let attempts = records(&report, "逐题作答（按场次时间）");
    let snapshots = records(&report, "历史题目快照（同内容去重）");
    assert_eq!(attempts.len(), 4);
    assert_eq!(attempts[0]["outcome"], "incorrect");
    assert_eq!(attempts[0]["snapshotId"], snapshots[0]["snapshotId"]);
    assert_eq!(snapshots[0]["question"]["answer"], "A");
    assert_eq!(attempts[1]["selfNote"], "步骤遗漏");
    assert_eq!(attempts[1]["selfCheckedPoints"][0], "说明原理");
    assert_eq!(snapshots[1]["question"]["content"], "已删除历史题");
    let performance = records(&report, "逐题表现（全部已完成场次）");
    assert_eq!(performance[0]["incorrect"], 1);
    assert_eq!(performance[0]["objectiveChanges"]["latestResult"], "incorrect");
    assert_eq!(performance[1]["practiceStatus"], "never_practiced");
    assert_eq!(performance[1]["lastResult"], Value::Null);
    assert_eq!(performance[2]["inCurrentBank"], false);
    assert_eq!(performance[2]["lastResult"], "partial");
    assert_eq!(performance[2]["correct"], 0);
    assert_eq!(performance[3]["practiceStatus"], "unanswered_only");
    assert_eq!(performance[3]["unanswered"], 1);
    assert_eq!(performance[3]["incorrect"], 0);
    assert_eq!(performance[3]["lastResult"], "unanswered");
    assert_eq!(performance[4]["practiceStatus"], "abandoned_only");
    assert_eq!(performance[4]["seen"], 0);
    assert_eq!(records(&report, "早期仅有汇总的练习")[0]["accuracyPercent"], 80);
    let empty = temp.path().join("空.md");
    let empty_report = prepare_learning_report(&store, "空科目", LearningReportKind::Full).unwrap();
    save_learning_report(&empty_report, &empty).unwrap();
    let summary = &empty_report.summary;
    assert_eq!((summary.questions, summary.sessions), (0, 0));
    assert!(prepare_learning_report(&store, "不存在", LearningReportKind::Full).is_err());
    assert!(save_learning_report(&prepared, &db).is_err());
}

#[test]
fn review_suggestions_load_only_matching_subject_and_keep_requested_order() {
    use questpilot_tauri_lib::services::question_service::QuestionService;

    let temp = tempfile::tempdir().unwrap();
    let db = temp.path().join("review-list.db");
    let store = DatabaseStore::open(&db).unwrap();
    let connection = Connection::open(&db).unwrap();
    connection.execute_batch(
        "INSERT INTO question_banks(id, name, subject) VALUES
             (1, '上册', '课程'), (2, '下册', '课程'), (3, '其他题库', '其他科目');
         INSERT INTO questions(id, bank_id, type, content, answer) VALUES
             (1, 1, 'boolean', '第一题', '正确'), (2, 2, 'boolean', '第二题', '正确'),
             (3, 3, 'boolean', '其他科目题', '正确');"
    ).unwrap();
    let service = QuestionService::new(store);
    let review = service.get_review_questions("课程", &[2, 99, 3, 1, 2]).unwrap();
    assert_eq!(review.iter().map(|question| question.id).collect::<Vec<_>>(), [2, 1]);
    assert!(service.get_review_questions("课程", &[0]).is_err());
    assert!(service.get_review_questions("", &[1]).is_err());
    assert!(service.get_review_questions("课程", &[1; 101]).is_err());
    connection.execute("UPDATE question_banks SET subject = '改科目' WHERE id = 2", []).unwrap();
    let review = service.get_review_questions("课程", &[2, 1]).unwrap();
    assert_eq!(review.iter().map(|question| question.id).collect::<Vec<_>>(), [1]);
}

#[test]
fn compact_report_prioritizes_review_and_saves_exact_preview_bytes() {
    let temp = tempfile::tempdir().unwrap();
    let db = temp.path().join("local.db");
    let store = DatabaseStore::open(&db).unwrap();
    let content = Connection::open(&db).unwrap();
    content.execute_batch(
        "INSERT INTO question_banks (id, name, subject, chapter) VALUES
           (1, '第一份题库', '课程', '第一章'), (2, '第二份题库', '课程', '第二章'),
           (3, '其他题库', '另一门', NULL);
         WITH RECURSIVE series(id) AS (VALUES (1) UNION ALL SELECT id + 1 FROM series WHERE id < 51)
         INSERT INTO questions(id, bank_id, type, content, answer)
           SELECT id, CASE WHEN id = 51 THEN 3 WHEN id > 45 THEN 2 ELSE 1 END,
               'single', '题目' || id, 'A' FROM series;
         WITH RECURSIVE series(id) AS (VALUES (1) UNION ALL SELECT id + 1 FROM series WHERE id < 5)
         INSERT INTO practice_sessions(id, bank_id, mode, attempt_key, status, started_at, finished_at, duration_ms)
           SELECT id, 2, 'ordered', 'attempt-' || id, 'submitted',
               '2026-12-0' || id || 'T01:00:00Z', '2026-12-0' || id || 'T01:02:00Z', 120000
           FROM series;
         INSERT INTO answer_attempts(session_id, bank_id, question_id, position, snapshot, answer, is_correct, outcome)
           SELECT id, 2, 50, 1, '{\"type\":\"single\",\"content\":\"题目50\",\"answer\":\"A\"}',
               CASE WHEN id = 5 THEN NULL WHEN id IN (2,4) THEN '\"A\"' ELSE '\"B\"' END, id IN (2,4),
               CASE WHEN id = 5 THEN 'unanswered' WHEN id IN (2,4) THEN 'correct' ELSE 'incorrect' END
           FROM practice_sessions;"
    ).unwrap();
    let full = prepare_learning_report(&store, "课程", LearningReportKind::Full).unwrap();
    let compact = prepare_learning_report(&store, "课程", LearningReportKind::Compact).unwrap();
    assert_eq!((full.summary.questions, full.summary.sessions), (50, 5));
    assert_eq!((compact.summary.questions, compact.summary.sessions), (40, 3));
    assert!(compact.summary.bytes < full.summary.bytes);
    content.execute("UPDATE questions SET content = '预览之后的编辑' WHERE id = 50", []).unwrap();

    let path = temp.path().join("compact.md");
    save_learning_report(&compact, &path).unwrap();
    let text = fs::read_to_string(path).unwrap();
    assert_eq!(text.len(), compact.summary.bytes);
    assert!(!text.contains("预览之后的编辑"));
    let current = records(&text, "当前题库的优先复习题");
    assert!(current.iter().any(|row| row["questionId"] == 46));
    assert!(current.iter().any(|row| row["questionId"] == 50));
    assert!(current.iter().all(|row| row["bankId"] != 3));
    let focus = records(&text, "选题原因");
    assert_eq!(focus[0]["questionId"], 50);
    assert_eq!(focus[0]["reasons"], serde_json::json!(["反复答错", "曾漏答"]));
    let attempts = records(&text, "逐题作答（按场次时间）");
    assert_eq!(attempts.iter().map(|row| row["attemptId"].as_str().unwrap()).collect::<Vec<_>>(),
        ["attempt-3", "attempt-4", "attempt-5"]);
    assert_eq!(records(&text, "历史题目快照（同内容去重）").len(), 1);
    let performance = records(&text, "逐题表现（全部已完成场次）");
    assert_eq!(performance.len(), 40);
    let practiced = performance.iter().find(|row| row["questionId"] == 50).unwrap();
    assert_eq!(practiced["seen"], 5);
    assert_eq!(practiced["answered"], 4);
    assert_eq!(practiced["correct"], 2);
    assert_eq!(practiced["incorrect"], 2);
    assert_eq!(practiced["unanswered"], 1);
    assert_eq!(practiced["lastResult"], "unanswered");
    assert_eq!(practiced["lastAt"], "2026-12-05T01:02:00Z");
    assert_eq!(practiced["objectiveChanges"], serde_json::json!({
        "previousResult": "incorrect", "latestResult": "correct",
        "wrongToRight": 2, "rightToWrong": 1,
    }));
}
