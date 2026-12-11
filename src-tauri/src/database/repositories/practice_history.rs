use std::collections::{BTreeMap, HashMap, HashSet};

use rusqlite::{params, OptionalExtension};

use super::PracticeRepository;
use crate::database::{
    PracticeAttemptInput, PracticeAttemptQuestion, PracticeAttemptReview, PracticeAttemptSummary, PracticeHistory,
    PracticeTypeStat, SelfAssessment, WrongBookPracticeResult,
};

impl PracticeRepository {
    pub fn save_attempt(&self, attempt: PracticeAttemptInput) -> Result<(), String> {
        let banks = group_questions(&attempt)?;
        let assessments = collect_assessments(&attempt)?;
        self.store.with_transaction(|tx| {
            let threshold = tx.query_row(
                "SELECT COALESCE((SELECT CAST(value AS INTEGER) FROM settings
                                  WHERE key = 'wrong_book_threshold' AND CAST(value AS INTEGER) > 0), 3)",
                [],
                |row| row.get::<_, i64>(0),
            ).map_err(|error| error.to_string())?;
            let mut wrong_book_results = Vec::new();
            let mut saved = false;
            for (bank_id, questions) in banks {
                if !super::bank_exists_sql(tx, bank_id)? {
                    continue;
                }
                let correct = questions.iter().filter(|row| row.is_correct == Some(true)).count() as i64;
                let graded = questions.iter().filter(|row| row.is_correct.is_some()).count() as i64;
                let accuracy = (graded > 0).then(|| (100.0 * correct as f64 / graded as f64).round() as i64);
                let inserted = tx.execute(
                    "INSERT INTO practice_sessions
                      (bank_id, mode, started_at, finished_at, duration_s, total, correct, wrong,
                       score, attempt_key, status, duration_ms)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
                     ON CONFLICT(attempt_key, bank_id) DO NOTHING",
                    params![bank_id, attempt.mode, attempt.started_at, attempt.finished_at,
                        attempt.duration_ms / 1000, questions.len() as i64, correct, graded - correct,
                        accuracy, attempt.attempt_key, attempt.status, attempt.duration_ms],
                ).map_err(|error| format!("保存答题日志失败: {error}"))?;
                if inserted == 0 {
                    continue;
                }
                saved = true;
                let session_id = tx.last_insert_rowid();
                let mut insert = tx.prepare(
                    "INSERT INTO answer_attempts
                      (session_id, bank_id, question_id, answer, is_correct, position, outcome,
                       snapshot, first_answer_at, last_answer_at, score, graded_by, ai_feedback)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
                ).map_err(|error| error.to_string())?;
                for row in questions {
                    if let Some(is_correct) = row.is_correct.filter(|_| attempt.status != "abandoned") {
                        wrong_book_results.push(WrongBookPracticeResult {
                            question_id: row.question_id, bank_id, is_correct,
                        });
                    }
                    let assessment = assessments.get(&row.question_id);
                    let mut snapshot = row.snapshot.clone();
                    if let Some(assessment) = assessment {
                        snapshot["checkedSelfAssessmentPoints"] = serde_json::json!(assessment.checked_points);
                    }
                    insert.execute(params![session_id, bank_id, row.question_id,
                        row.answer.as_ref().map(|value| value.to_string()), row.is_correct,
                        row.position, row.outcome, snapshot.to_string(),
                        row.first_answer_at, row.last_answer_at,
                        assessment.and_then(|entry| entry.score), assessment.map(|_| "self"),
                        assessment.map(|entry| entry.note.as_str())])
                        .map_err(|error| format!("保存逐题明细失败: {error}"))?;
                }
                if let Some(accuracy) = accuracy.filter(|_| attempt.status != "abandoned") {
                    tx.execute(
                        "INSERT INTO practice_records (bank_id, total, correct, wrong, accuracy, created_at, session_id)
                         VALUES (?1, ?2, ?3, ?4, ?5, datetime(?6), ?7)",
                        params![bank_id, graded, correct, graded - correct, accuracy, attempt.finished_at, session_id],
                    ).map_err(|error| format!("同步练习汇总失败: {error}"))?;
                }
            }
            if !wrong_book_results.is_empty() {
                crate::database::repositories::wrong_book_repo::apply_practice_results(tx, &wrong_book_results, threshold)?;
            }
            if saved {
                super::add_operation_log_sql(tx, "答题日志", "已记录本次答题明细")?;
            }
            Ok(())
        })
    }

    pub fn delete_attempt(&self, bank_id: i64, session_id: i64) -> Result<(), String> {
        self.store.with_connection(|conn| {
            conn.execute(
                "DELETE FROM practice_sessions WHERE attempt_key = (
                    SELECT attempt_key FROM practice_sessions WHERE bank_id = ?1 AND id = ?2
                )",
                params![bank_id, session_id],
            ).map_err(|error| format!("删除本次答题日志失败: {error}"))?;
            Ok(())
        })
    }

    pub fn attempt_history(&self, bank_id: i64, page: u32) -> Result<PracticeHistory, String> {
        let offset = i64::from(page.saturating_sub(1)) * 20;
        self.store.with_connection(|conn| {
            let (total_sessions, completed_sessions, average_duration_ms) = conn.query_row(
                "SELECT COUNT(*), COUNT(CASE WHEN status != 'abandoned' THEN 1 END),
                        COALESCE(CAST(AVG(CASE WHEN status != 'abandoned' THEN duration_ms END) AS INTEGER), 0)
                 FROM practice_sessions WHERE bank_id = ?1 AND attempt_key IS NOT NULL",
                [bank_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            ).map_err(|error| error.to_string())?;
            let mut sessions_query = conn.prepare(
                "SELECT s.id, s.mode, s.status, s.started_at, s.finished_at, s.duration_ms,
                        s.total, COUNT(a.answer), COUNT(a.is_correct), s.correct, s.attempt_key,
                        (SELECT COUNT(*) FROM practice_sessions WHERE attempt_key = s.attempt_key)
                 FROM practice_sessions s JOIN answer_attempts a ON a.session_id = s.id
                 WHERE s.bank_id = ?1 AND s.attempt_key IS NOT NULL
                 GROUP BY s.id ORDER BY s.finished_at DESC, s.id DESC LIMIT 20 OFFSET ?2",
            ).map_err(|error| error.to_string())?;
            let sessions = sessions_query.query_map(params![bank_id, offset], |row| {
                Ok(PracticeAttemptSummary {
                    id: row.get(0)?, mode: row.get(1)?, status: row.get(2)?,
                    started_at: row.get(3)?, finished_at: row.get(4)?, duration_ms: row.get(5)?,
                    total: row.get(6)?, answered: row.get(7)?, graded: row.get(8)?, correct: row.get(9)?,
                    attempt_key: row.get(10)?, bank_count: row.get(11)?,
                })
            }).map_err(|error| error.to_string())?.collect::<Result<Vec<_>, _>>()
                .map_err(|error| error.to_string())?;
            let mut types_query = conn.prepare(
                "SELECT json_extract(a.snapshot, '$.type'), COUNT(*), COUNT(a.answer),
                        COUNT(a.is_correct), COALESCE(SUM(a.is_correct), 0)
                 FROM answer_attempts a JOIN practice_sessions s ON s.id = a.session_id
                 WHERE s.bank_id = ?1 AND s.attempt_key IS NOT NULL AND s.status != 'abandoned'
                 GROUP BY json_extract(a.snapshot, '$.type')",
            ).map_err(|error| error.to_string())?;
            let by_type = types_query.query_map([bank_id], |row| Ok(PracticeTypeStat {
                question_type: row.get(0)?, seen: row.get(1)?, answered: row.get(2)?,
                graded: row.get(3)?, correct: row.get(4)?,
            })).map_err(|error| error.to_string())?.collect::<Result<Vec<_>, _>>()
                .map_err(|error| error.to_string())?;
            Ok(PracticeHistory { sessions, total_sessions, completed_sessions, average_duration_ms, by_type })
        })
    }

    pub fn attempt_detail(&self, bank_id: i64, session_id: i64) -> Result<Vec<PracticeAttemptQuestion>, String> {
        self.store.with_connection(|conn| {
            let mut query = conn.prepare(
                "SELECT a.bank_id, a.question_id, a.position, a.snapshot, a.answer, a.outcome,
                        a.is_correct, a.first_answer_at, a.last_answer_at
                 FROM answer_attempts a JOIN practice_sessions s ON s.id = a.session_id
                 WHERE s.bank_id = ?1 AND s.id = ?2 AND s.attempt_key IS NOT NULL
                 ORDER BY a.position",
            ).map_err(|error| error.to_string())?;
            let rows = query.query_map(params![bank_id, session_id], read_attempt_question)
                .map_err(|error| error.to_string())?;
            rows.collect::<Result<Vec<_>, _>>().map_err(|error| error.to_string())
        })
    }

    pub fn attempt_review(&self, session_id: i64) -> Result<Option<PracticeAttemptReview>, String> {
        self.store.with_transaction(|tx| {
            let review = tx.query_row(
                "SELECT attempt_key, mode, status, started_at, finished_at, COALESCE(duration_ms, 0)
                 FROM practice_sessions
                 WHERE id = ?1 AND attempt_key IS NOT NULL AND finished_at IS NOT NULL",
                [session_id],
                |row| Ok(PracticeAttemptReview {
                    attempt_key: row.get(0)?, mode: row.get(1)?, status: row.get(2)?,
                    started_at: row.get(3)?, finished_at: row.get(4)?, duration_ms: row.get(5)?,
                    questions: Vec::new(),
                }),
            ).optional().map_err(|error| error.to_string())?;
            let Some(mut review) = review else { return Ok(None); };
            let mut query = tx.prepare(
                "SELECT a.bank_id, a.question_id, a.position, a.snapshot, a.answer, a.outcome,
                        a.is_correct, a.first_answer_at, a.last_answer_at
                 FROM answer_attempts a JOIN practice_sessions s ON s.id = a.session_id
                 WHERE s.attempt_key = ?1
                 ORDER BY a.position, a.id",
            ).map_err(|error| error.to_string())?;
            review.questions = query.query_map([&review.attempt_key], read_attempt_question)
                .map_err(|error| error.to_string())?
                .collect::<Result<Vec<_>, _>>().map_err(|error| error.to_string())?;
            Ok(Some(review))
        })
    }
}

fn read_attempt_question(row: &rusqlite::Row<'_>) -> rusqlite::Result<PracticeAttemptQuestion> {
    Ok(PracticeAttemptQuestion {
        bank_id: row.get(0)?, question_id: row.get(1)?, position: row.get(2)?,
        snapshot: decode_json(row.get(3)?, 3)?,
        answer: row.get::<_, Option<String>>(4)?.map(|text| decode_json(text, 4)).transpose()?,
        outcome: row.get(5)?,
        is_correct: row.get(6)?, first_answer_at: row.get(7)?, last_answer_at: row.get(8)?,
    })
}

fn decode_json(value: String, index: usize) -> rusqlite::Result<serde_json::Value> {
    serde_json::from_str(&value).map_err(|error| rusqlite::Error::FromSqlConversionFailure(
        index,
        rusqlite::types::Type::Text,
        Box::new(error),
    ))
}

fn group_questions(attempt: &PracticeAttemptInput) -> Result<BTreeMap<i64, Vec<&PracticeAttemptQuestion>>, String> {
    if attempt.attempt_key.is_empty() || attempt.questions.is_empty() || attempt.duration_ms < 0
        || !matches!(attempt.mode.as_str(), "ordered" | "random" | "wrong" | "exam" | "review")
        || !matches!(attempt.status.as_str(), "submitted" | "timed_out" | "abandoned")
    {
        return Err("无效的答题日志".into());
    }
    let mut banks: BTreeMap<i64, Vec<_>> = BTreeMap::new();
    let mut positions = HashSet::new();
    for row in &attempt.questions {
        let correct = match row.outcome.as_str() {
            "correct" => Some(true),
            "incorrect" => Some(false),
            "unanswered" => row.is_correct.filter(|correct| !correct),
            "review" => None,
            _ => return Err("无效的逐题结果".into()),
        };
        if correct != row.is_correct || row.bank_id <= 0 || row.question_id <= 0 || row.position <= 0
            || !positions.insert(row.position) || !row.snapshot["type"].is_string()
        {
            return Err("无效的逐题结果".into());
        }
        banks.entry(row.bank_id).or_default().push(row);
    }
    Ok(banks)
}

fn valid_assessment(input: &SelfAssessment) -> bool {
    input.score.is_none_or(|score| score.is_finite() && score >= 0.0)
        && input.note.chars().count() <= 4000
        && input.checked_points.len() <= 24
        && input.checked_points.iter().all(|point| !point.trim().is_empty() && point.chars().count() <= 1000)
}

fn collect_assessments(attempt: &PracticeAttemptInput) -> Result<HashMap<i64, &SelfAssessment>, String> {
    let mut entries = HashMap::new();
    if attempt.self_assessments.is_empty() {
        return Ok(entries);
    }
    if attempt.mode == "exam" {
        return Err("机考交卷后才能自评".into());
    }
    let questions: HashMap<_, _> = attempt.questions.iter().map(|row| (row.question_id, row)).collect();
    for entry in &attempt.self_assessments {
        let question = questions.get(&entry.question_id).ok_or("自评题目不在本次练习中")?;
        let maximum = question.snapshot["points"].as_f64().filter(|points| points.is_finite() && *points > 0.0).unwrap_or(1.0);
        if !valid_assessment(entry)
            || entry.score.is_some_and(|score| score > maximum)
            || question.outcome != "review"
            || !matches!(question.snapshot["type"].as_str(), Some("short" | "coding"))
            || !question.answer.as_ref().and_then(serde_json::Value::as_str).is_some_and(|answer| !answer.trim().is_empty())
            || entries.insert(entry.question_id, entry).is_some()
        {
            return Err("本次练习含有无效的题目自评".into());
        }
    }
    Ok(entries)
}

impl PracticeRepository {
    pub fn self_assessments(&self, key: &str) -> Result<Vec<crate::database::SelfAssessment>, String> {
        self.store.with_connection(|conn| {
            let mut stmt = conn.prepare(
                "SELECT a.question_id, a.score, COALESCE(a.ai_feedback, ''),
                        json_extract(a.snapshot, '$.checkedSelfAssessmentPoints')
                 FROM answer_attempts a
                 JOIN practice_sessions s ON s.id = a.session_id
                 WHERE s.attempt_key = ?1 AND a.graded_by = 'self'",
            ).map_err(|error| error.to_string())?;
            let rows = stmt.query_map([key], |row| Ok(crate::database::SelfAssessment {
                question_id: row.get(0)?, score: row.get(1)?, note: row.get(2)?,
                checked_points: row.get::<_, Option<String>>(3)?
                    .and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_default(),
            })).map_err(|error| error.to_string())?;
            rows.collect::<Result<Vec<_>, _>>().map_err(|error| error.to_string())
        })
    }

    pub fn save_self_assessment(&self, key: &str, input: crate::database::SelfAssessment) -> Result<(), String> {
        if !valid_assessment(&input) {
            return Err("自评分数或失分说明无效".into());
        }
        let checked = serde_json::to_string(&input.checked_points).map_err(|error| error.to_string())?;
        self.store.with_transaction(|tx| {
            let changed = tx.execute(
                "UPDATE answer_attempts SET score = ?1,
                   graded_by = CASE WHEN ?1 IS NOT NULL OR ?2 != '' OR ?5 != '[]' THEN 'self' END,
                   ai_feedback = ?2,
                   snapshot = json_set(snapshot, '$.checkedSelfAssessmentPoints', json(?5))
                 WHERE question_id = ?3 AND outcome = 'review'
                   AND json_extract(snapshot, '$.type') IN ('short', 'coding')
                   AND (?1 IS NULL OR ?1 <= COALESCE(json_extract(snapshot, '$.points'), 1))
                   AND session_id IN (SELECT id FROM practice_sessions WHERE attempt_key = ?4
                                      AND status IN ('submitted', 'timed_out'))",
                params![input.score, input.note, input.question_id, key, checked],
            ).map_err(|error| error.to_string())?;
            if changed != 1 { return Err("此题无法自评，或得分超出本题分值".into()); }
            Ok(())
        })
    }

    pub fn exam_templates(&self) -> Result<Vec<crate::database::ExamTemplate>, String> {
        use rusqlite::OptionalExtension;
        self.store.with_connection(|conn| {
            let text: Option<String> = conn.query_row(
                "SELECT value FROM settings WHERE key = 'exam_templates'", [], |row| row.get(0),
            ).optional().map_err(|error| error.to_string())?;
            serde_json::from_str(text.as_deref().unwrap_or("[]")).map_err(|error| error.to_string())
        })
    }

    pub fn save_exam_templates(&self, templates: Vec<crate::database::ExamTemplate>) -> Result<(), String> {
        use std::collections::HashSet;
        let mut names = HashSet::new();
        if templates.len() > 100 || templates.iter().any(|template| {
            let mut types = HashSet::new();
            template.name.trim().is_empty() || template.name.chars().count() > 80
                || !names.insert(template.name.as_str()) || !(1..=300).contains(&template.minutes)
                || template.bank_ids.is_empty() || template.bank_ids.iter().any(|id| *id <= 0)
                || template.quotas.is_empty() || template.quotas.iter().any(|quota|
                    !matches!(quota.kind.as_str(), "single" | "multiple" | "boolean" | "fill" | "short" | "coding")
                    || !types.insert(quota.kind.as_str()) || !(1..=1000).contains(&quota.count)
                    || !quota.points.is_finite() || quota.points <= 0.0 || quota.points > 1000.0)
        }) {
            return Err("模拟卷模板配置无效".into());
        }
        let json = serde_json::to_string(&templates).map_err(|error| error.to_string())?;
        self.store.with_connection(|conn| {
            conn.execute("INSERT INTO settings (key, value) VALUES ('exam_templates', ?1)
                          ON CONFLICT(key) DO UPDATE SET value = excluded.value", [json])
                .map_err(|error| error.to_string())?;
            Ok(())
        })
    }
}
