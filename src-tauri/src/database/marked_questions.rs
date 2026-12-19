use super::DatabaseStore;
use serde::Serialize;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MarkedQuestion {
    question_id: i64,
    bank_id: i64,
    subject: Option<String>,
    bank_name: String,
    question_type: String,
    content: String,
    submitted: u64,
    drafts: u64,
    last_submission: Option<String>,
}

pub fn read(store: &DatabaseStore, drafts: &[(String, i64)]) -> Result<Vec<MarkedQuestion>, String> {
    let json = serde_json::to_string(drafts).map_err(|e| e.to_string())?;
    store.with_connection(|conn| query(conn, &json).map_err(|e| e.to_string()))
}

fn query(conn: &rusqlite::Connection, drafts: &str) -> rusqlite::Result<Vec<MarkedQuestion>> {
    // Count a question once per attempt, even after recovery of an already committed draft.
    let mut stmt = conn.prepare(
        "WITH marks AS (
            SELECT a.question_id AS id, s.attempt_key AS attempt, s.finished_at AS finished
            FROM answer_attempts a JOIN practice_sessions s ON s.id = a.session_id
            WHERE s.status IN ('submitted', 'timed_out') AND s.finished_at IS NOT NULL
              AND s.attempt_key IS NOT NULL AND json_extract(a.snapshot, '$.flagged') = 1
            UNION
            SELECT json_extract(d.value, '$[1]'), json_extract(d.value, '$[0]'), NULL
            FROM json_each(?1) d
            WHERE NOT EXISTS (
                SELECT 1 FROM practice_sessions s
                WHERE s.attempt_key = json_extract(d.value, '$[0]') AND s.finished_at IS NOT NULL
            )
        ), totals AS (
            SELECT id, COUNT(DISTINCT CASE WHEN finished IS NOT NULL THEN attempt END) AS submitted,
                   SUM(finished IS NULL) AS drafts, MAX(finished) AS latest
            FROM marks GROUP BY id
        )
        SELECT q.id, b.subject, b.name, q.type, q.content, t.submitted, t.drafts, t.latest, b.id
        FROM totals t JOIN questions q ON q.id = t.id JOIN question_banks b ON b.id = q.bank_id
        ORDER BY t.submitted + t.drafts DESC, t.latest DESC, q.id",
    )?;
    let rows = stmt.query_map([drafts], |row| {
        Ok(MarkedQuestion {
            question_id: row.get(0)?,
            subject: row.get(1)?,
            bank_name: row.get(2)?,
            question_type: row.get(3)?,
            content: row.get(4)?,
            submitted: row.get(5)?,
            drafts: row.get(6)?,
            last_submission: row.get(7)?,
            bank_id: row.get(8)?,
        })
    })?;
    rows.collect()
}

#[test]
fn marks_survive_unmarked_retries_and_follow_session_deletion() {
    let db = rusqlite::Connection::open_in_memory().unwrap();
    db.execute_batch(
        r#"CREATE TABLE question_banks(id, subject, name);
           CREATE TABLE questions(id, bank_id, type, content);
           CREATE TABLE practice_sessions(id, attempt_key, status, finished_at);
           CREATE TABLE answer_attempts(session_id, question_id, snapshot);
           INSERT INTO question_banks VALUES (1,'甲','练习'),(2,'乙','练习');
           INSERT INTO questions VALUES (1,1,'fill','A'),(2,2,'short','B');
           INSERT INTO practice_sessions VALUES
             (1,'a','submitted','2026-12-01'),(2,'b','timed_out','2026-12-02'),
             (3,'c','submitted','2026-12-03'),(4,'d','abandoned','2026-12-04');
           INSERT INTO answer_attempts VALUES
             (1,1,'{"flagged":true}'),(2,1,'{"flagged":true}'),
             (3,1,'{"flagged":false}'),(4,2,'{"flagged":true}');"#,
    ).unwrap();
    let rows = query(&db, r#"[["a",1],["e",2],["e",2],["f",99]]"#).unwrap();
    assert_eq!(rows.len(), 2);
    assert_eq!((rows[0].submitted, rows[0].drafts), (2, 0));
    assert_eq!(rows[0].last_submission.as_deref(), Some("2026-12-02"));
    assert_eq!(rows[1].subject.as_deref(), Some("乙"));
    assert_eq!((rows[1].submitted, rows[1].drafts), (0, 1));
    db.execute("DELETE FROM practice_sessions WHERE id=2", []).unwrap();
    let rows = query(&db, "[]").unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].submitted, 1);
}
