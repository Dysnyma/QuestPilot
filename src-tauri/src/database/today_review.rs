use serde::Serialize;

use super::DatabaseStore;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TodayReviewItem {
    pub question_id: i64,
    pub subject: Option<String>,
    pub bank_name: String,
    pub content: String,
    pub wrong_since_correct: u64,
    pub unanswered: bool,
    pub flagged: bool,
}

pub fn get_today_review(store: &DatabaseStore) -> Result<Vec<TodayReviewItem>, String> {
    store.with_connection(|connection| {
        // Newest-first rows before the first correct answer belong to the current
        // run of mistakes. A blank answer is never counted as a wrong answer here.
        let mut statement = connection
            .prepare(
                "WITH history AS (
                     SELECT a.question_id, a.is_correct, a.answer IS NULL AS unanswered,
                            COALESCE(json_extract(a.snapshot, '$.flagged'), 0) = 1 AS flagged,
                            julianday(s.finished_at) AS finished,
                            ROW_NUMBER() OVER recent_first AS position,
                            SUM(CASE WHEN a.is_correct = 1 AND a.answer IS NOT NULL THEN 1 ELSE 0 END)
                              OVER recent_first AS later_correct
                     FROM answer_attempts a
                     JOIN practice_sessions s ON s.id = a.session_id
                     JOIN questions q ON q.id = a.question_id AND q.bank_id = s.bank_id
                     WHERE s.attempt_key IS NOT NULL AND s.finished_at IS NOT NULL
                       AND s.status IN ('submitted', 'timed_out')
                     WINDOW recent_first AS (
                         PARTITION BY a.question_id
                         ORDER BY julianday(s.finished_at) DESC, s.id DESC, a.id DESC
                         ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
                     )
                 ), reasons AS (
                     SELECT question_id,
                            SUM(CASE WHEN later_correct = 0 AND NOT unanswered AND is_correct = 0
                                     THEN 1 ELSE 0 END) AS wrong_since_correct,
                            MAX(CASE WHEN position = 1 THEN unanswered ELSE 0 END) AS unanswered,
                            MAX(CASE WHEN position = 1 THEN flagged ELSE 0 END) AS flagged,
                            MAX(CASE WHEN position = 1 THEN finished END) AS latest
                     FROM history
                     GROUP BY question_id
                 )
                 SELECT q.id, b.subject, b.name, q.content, r.wrong_since_correct,
                        r.unanswered, r.flagged
                 FROM reasons r
                 JOIN questions q ON q.id = r.question_id
                 JOIN question_banks b ON b.id = q.bank_id
                 WHERE r.wrong_since_correct >= 2 OR r.unanswered OR r.flagged
                 ORDER BY (r.wrong_since_correct >= 2) DESC, r.wrong_since_correct DESC,
                          r.unanswered DESC, r.flagged DESC, r.latest DESC, q.id",
            )
            .map_err(|error| error.to_string())?;
        let rows = statement
            .query_map([], |row| {
                Ok(TodayReviewItem {
                    question_id: row.get(0)?,
                    subject: row.get(1)?,
                    bank_name: row.get(2)?,
                    content: row.get(3)?,
                    wrong_since_correct: row.get(4)?,
                    unanswered: row.get(5)?,
                    flagged: row.get(6)?,
                })
            })
            .map_err(|error| error.to_string())?;
        rows.collect::<rusqlite::Result<_>>()
            .map_err(|error| error.to_string())
    })
}
