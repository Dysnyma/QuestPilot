use questpilot_tauri_lib::database::{
    today_review::get_today_review, CreateQuestionBankInput, CreateQuestionInput, DatabaseStore,
    PracticeAttemptInput, PracticeAttemptQuestion, PracticeRepository, QuestionBankRepository,
    QuestionRepository,
};
use serde_json::json;

#[test]
fn today_review_refreshes_after_retry_and_ignores_deleted_questions_and_abandoned_attempts() {
    let folder = tempfile::tempdir().unwrap();
    let path = folder.path().join("questpilot.db");
    let open = || DatabaseStore::open(&path).unwrap();
    let banks = QuestionBankRepository::new(open());
    let create_bank = |name: &str, subject: &str| {
        banks
            .create(CreateQuestionBankInput {
                name: name.into(),
                description: None,
                subject: Some(subject.into()),
                chapter: None,
            })
            .unwrap()
            .id
    };
    let science = create_bank("作业一", "数据科学导论");
    let math = create_bank("练习", "线性代数");
    let questions = QuestionRepository::new(open());
    let create_question = |bank_id: i64, content: &str| {
        questions
            .create(
                bank_id,
                CreateQuestionInput {
                    r#type: "boolean".into(),
                    content: content.into(),
                    code: None,
                    options: None,
                    answer: "正确".into(),
                    analysis: None,
                    sub_questions: None,
                    points: None,
                    source_qid: None,
                    source_meta: None,
                    tags: None,
                    grading_mode: None,
                    rubric: None,
                },
            )
            .unwrap()
            .id
    };
    let repeated = create_question(science, "反复答错的题");
    let unanswered = create_question(science, "一次答错后漏答的题");
    let flagged = create_question(math, "答对但仍想回看的题");
    let deleted = create_question(math, "已经删除的题");
    let item = |bank_id, question_id, outcome: &str, flagged| PracticeAttemptQuestion {
        bank_id,
        question_id,
        position: question_id,
        snapshot: json!({ "type": "boolean", "flagged": flagged }),
        answer: match outcome {
            "correct" => Some(json!("正确")),
            "incorrect" => Some(json!("错误")),
            _ => None,
        },
        outcome: outcome.into(),
        is_correct: Some(outcome == "correct"),
        first_answer_at: None,
        last_answer_at: None,
    };
    let repo = PracticeRepository::new(open());
    let save = |day: u32, status: &str, rows| {
        let date = format!("2026-11-{day:02}T12:00:00Z");
        repo.save_attempt(PracticeAttemptInput {
            attempt_key: format!("review-{day}"),
            mode: "review".into(),
            status: status.into(),
            started_at: date.clone(),
            finished_at: date,
            duration_ms: 20_000,
            questions: rows,
            self_assessments: vec![],
        })
        .unwrap();
    };
    save(
        20,
        "submitted",
        vec![
            item(science, repeated, "incorrect", false),
            item(science, unanswered, "incorrect", false),
        ],
    );
    save(
        21,
        "timed_out",
        vec![
            item(science, repeated, "incorrect", true),
            item(science, unanswered, "unanswered", true),
            item(math, flagged, "correct", true),
            item(math, deleted, "unanswered", false),
        ],
    );
    save(22, "abandoned", vec![item(science, repeated, "correct", false)]);
    questions.delete_batch(&[deleted]).unwrap();

    let review = get_today_review(&open()).unwrap();
    assert_eq!(
        review.iter().map(|row| row.question_id).collect::<Vec<_>>(),
        vec![repeated, unanswered, flagged]
    );
    assert_eq!(review[0].wrong_since_correct, 2);
    assert!(review[0].flagged);
    assert_eq!(review[1].wrong_since_correct, 1);
    assert!(review[1].unanswered && review[1].flagged);
    assert_eq!(review[2].subject.as_deref(), Some("线性代数"));
    assert_eq!(review[2].bank_name, "练习");
    assert!(review[2].flagged && !review[2].unanswered);

    save(
        23,
        "submitted",
        vec![
            item(science, repeated, "correct", false),
            item(science, unanswered, "correct", false),
        ],
    );
    save(24, "submitted", vec![item(science, repeated, "incorrect", false)]);
    let review = get_today_review(&open()).unwrap();
    assert_eq!(review.len(), 1);
    assert_eq!(review[0].question_id, flagged);
}
