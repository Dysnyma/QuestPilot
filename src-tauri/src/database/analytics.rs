use std::collections::{BTreeMap, HashMap, HashSet};

use rusqlite::params;
use serde::{Deserialize, Serialize};

use super::DatabaseStore;

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsFilter {
    pub since: Option<String>,
    pub until: Option<String>,
    pub subject: Option<String>,
    pub chapter: Option<String>,
    pub bank_id: Option<i64>,
    pub mode: Option<String>,
}

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnswerMetrics {
    pub seen: u64,
    pub answered: u64,
    pub graded: u64,
    pub correct: u64,
    pub incorrect: u64,
    pub unanswered: u64,
    pub flagged: u64,
    pub pending_self: u64,
    pub self_graded: u64,
    pub partial_self: u64,
    pub missing_reference: u64,
    pub earned_points: f64,
    pub graded_points: f64,
}

impl AnswerMetrics {
    fn record(&mut self, question: &ScoredQuestion) {
        self.seen += 1;
        self.answered += u64::from(question.answered);
        self.unanswered += u64::from(!question.answered);
        self.flagged += u64::from(question.flagged);
        self.graded += u64::from(question.correct.is_some());
        self.correct += u64::from(question.correct == Some(true));
        self.incorrect += u64::from(question.answered && question.correct == Some(false));
        self.pending_self += u64::from(question.answered && question.manual && question.self_score.is_none());
        self.self_graded += u64::from(question.self_score.is_some());
        self.partial_self += u64::from(question.self_score.is_some_and(|score| score < question.points));
        self.missing_reference += u64::from(question.missing_reference);
        if let Some(score) = question.self_score.or_else(|| {
            question.correct.map(|correct| if correct { question.points } else { 0.0 })
        }) {
            self.earned_points += score;
            self.graded_points += question.points;
        }
    }
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Activity {
    pub completed: u64,
    pub timed_out: u64,
    pub abandoned: u64,
    pub duration_ms: u64,
    pub average_ms: Option<u64>,
    pub median_ms: Option<u64>,
    pub shortest_ms: Option<u64>,
    pub longest_ms: Option<u64>,
}

impl Activity {
    fn record(&mut self, attempt: &AnalyticsSession) {
        if attempt.status == "abandoned" {
            self.abandoned += 1;
        } else {
            self.completed += 1;
            self.timed_out += u64::from(attempt.status == "timed_out");
            self.duration_ms = self.duration_ms.saturating_add(attempt.duration_ms);
        }
    }

    fn summarize(&mut self, durations: &mut [u64]) {
        durations.sort_unstable();
        if let (Some(first), Some(last)) = (durations.first(), durations.last()) {
            let count = durations.len();
            let lo = durations[(count - 1) / 2];
            let hi = durations[count / 2];
            self.average_ms = Some(self.duration_ms / self.completed);
            self.median_ms = Some(lo + (hi - lo) / 2);
            self.shortest_ms = Some(*first);
            self.longest_ms = Some(*last);
        }
    }
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsDay {
    pub day: String,
    pub answers: AnswerMetrics,
    pub activity: Activity,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsBreakdown {
    pub key: String,
    pub label: String,
    pub answers: AnswerMetrics,
    pub completed: usize,
    #[serde(skip)]
    attempts: HashSet<usize>,
}

impl AnalyticsBreakdown {
    fn record(&mut self, question: &ScoredQuestion, attempt: usize) {
        self.answers.record(question);
        if self.attempts.insert(attempt) {
            self.completed += 1;
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsSession {
    pub session_id: i64,
    pub finished_at: String,
    pub mode: String,
    pub status: String,
    pub duration_ms: u64,
    pub banks: Vec<i64>,
    pub answers: AnswerMetrics,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsQuestion {
    pub question_id: i64,
    pub bank_id: i64,
    pub question_type: String,
    pub content: String,
    pub available: bool,
    pub answers: AnswerMetrics,
    pub last_at: String,
    pub last_result: &'static str,
    pub recovered: u64,
    #[serde(skip)]
    pub(super) objective_changes: ObjectiveChanges,
    #[serde(skip)]
    last_wrong_day: Option<String>,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ObjectiveChanges {
    previous_result: Option<&'static str>,
    latest_result: Option<&'static str>,
    wrong_to_right: u64,
    right_to_wrong: u64,
}

impl ObjectiveChanges {
    fn record(&mut self, result: &'static str) {
        if !matches!(result, "correct" | "incorrect") {
            return;
        }
        match (self.latest_result, result) {
            (Some("incorrect"), "correct") => self.wrong_to_right += 1,
            (Some("correct"), "incorrect") => self.right_to_wrong += 1,
            _ => {}
        }
        self.previous_result = self.latest_result;
        self.latest_result = Some(result);
    }
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PracticeAnalytics {
    pub activity: Activity,
    pub answers: AnswerMetrics,
    pub unique_questions: usize,
    pub days: Vec<AnalyticsDay>,
    pub by_type: Vec<AnalyticsBreakdown>,
    pub by_bank: Vec<AnalyticsBreakdown>,
    pub by_subject: Vec<AnalyticsBreakdown>,
    pub by_chapter: Vec<AnalyticsBreakdown>,
    pub by_mode: Vec<AnalyticsBreakdown>,
    pub questions: Vec<AnalyticsQuestion>,
    pub recent: Vec<AnalyticsSession>,
}

struct ScoredQuestion {
    answered: bool,
    flagged: bool,
    correct: Option<bool>,
    points: f64,
    manual: bool,
    self_score: Option<f64>,
    missing_reference: bool,
}

impl ScoredQuestion {
    fn result(&self) -> &'static str {
        if !self.answered { return "unanswered"; }
        if let Some(score) = self.self_score {
            return if score < self.points { "partial" } else { "self_graded" };
        }
        match self.correct {
            Some(true) => "correct",
            Some(false) => "incorrect",
            None if self.manual => "pending_self",
            None => "missing_reference",
        }
    }
}

pub fn get_practice_analytics(store: &DatabaseStore, filter: AnalyticsFilter) -> Result<PracticeAnalytics, String> {
    store.with_connection(|conn| read_practice_analytics(conn, filter))
}

pub(super) fn read_practice_analytics(conn: &rusqlite::Connection, filter: AnalyticsFilter) -> Result<PracticeAnalytics, String> {
    if filter.mode.as_deref().is_some_and(|mode| !matches!(mode, "ordered" | "random" | "wrong" | "exam" | "review"))
        || filter.bank_id.is_some_and(|id| id <= 0)
    {
        return Err("统计范围无效".into());
    }
    {
        let valid_period: bool = conn.query_row(
            "SELECT (?1 IS NULL OR julianday(?1) IS NOT NULL)
                AND (?2 IS NULL OR julianday(?2) IS NOT NULL)
                AND (?1 IS NULL OR ?2 IS NULL OR julianday(?1) < julianday(?2))",
            params![filter.since, filter.until],
            |row| row.get(0),
        ).map_err(|error| error.to_string())?;
        if !valid_period { return Err("请选择有效的统计时间范围".into()); }
        let mut stmt = conn.prepare(
            "WITH scoped AS (
                 SELECT s.id, s.attempt_key, s.finished_at, s.mode, s.status, s.bank_id,
                        s.duration_ms, b.name, b.subject, b.chapter,
                        COALESCE(date(s.finished_at, 'localtime'), substr(s.finished_at, 1, 10)) AS day
                 FROM practice_sessions s JOIN question_banks b ON b.id = s.bank_id
                 WHERE s.attempt_key IS NOT NULL AND s.finished_at IS NOT NULL
                   AND (?1 IS NULL OR julianday(s.finished_at) >= julianday(?1))
                   AND (?2 IS NULL OR julianday(s.finished_at) < julianday(?2))
                   AND (?3 IS NULL OR COALESCE(b.subject, '') = ?3)
                   AND (?4 IS NULL OR b.chapter = ?4)
                   AND (?5 IS NULL OR s.bank_id = ?5)
                   AND (?6 IS NULL OR s.mode = ?6)
             )
             SELECT s.attempt_key, s.finished_at, s.day, s.mode, s.status, s.duration_ms, s.bank_id,
                    s.name, a.question_id, COALESCE(json_extract(a.snapshot, '$.type'), 'unknown'),
                    COALESCE(json_extract(a.snapshot, '$.content'), ''), q.id IS NOT NULL,
                    a.answer IS NOT NULL, a.is_correct, COALESCE(json_extract(a.snapshot, '$.flagged'), 0),
                    CAST(json_extract(a.snapshot, '$.points') AS REAL),
                    CASE WHEN a.graded_by = 'self' THEN a.score END,
                    length(trim(COALESCE(json_extract(a.snapshot, '$.answer'), ''))) = 0,
                    s.subject, s.chapter, s.id
             FROM scoped s
             JOIN answer_attempts a ON a.session_id = s.id
             LEFT JOIN questions q ON q.id = a.question_id AND q.bank_id = s.bank_id
             ORDER BY julianday(s.finished_at), s.finished_at, s.attempt_key, s.id, a.position, a.id",
        ).map_err(|error| error.to_string())?;
        let mut rows = stmt.query(params![filter.since, filter.until, filter.subject, filter.chapter,
            filter.bank_id, filter.mode]).map_err(|error| error.to_string())?;
        let mut stats = PracticeAnalytics::default();
        let mut days = BTreeMap::<String, AnalyticsDay>::new();
        let mut by_type = BTreeMap::<String, AnalyticsBreakdown>::new();
        let mut by_bank = BTreeMap::<i64, AnalyticsBreakdown>::new();
        let mut by_subject = BTreeMap::<String, AnalyticsBreakdown>::new();
        let mut by_chapter = BTreeMap::<(String, String), AnalyticsBreakdown>::new();
        let mut by_mode = BTreeMap::<String, AnalyticsBreakdown>::new();
        let mut question_history = HashMap::<i64, AnalyticsQuestion>::new();
        let mut attempts = Vec::<AnalyticsSession>::new();
        let mut attempt_indices = HashMap::<String, usize>::new();
        let mut durations = Vec::new();

        let mut next = || -> rusqlite::Result<()> {
            while let Some(row) = rows.next()? {
                let key: String = row.get(0)?;
                let finished_at: String = row.get(1)?;
                let day_key: String = row.get(2)?;
                let mode: String = row.get(3)?;
                let status: String = row.get(4)?;
                let duration = row.get::<_, Option<i64>>(5)?.unwrap_or_default().max(0) as u64;
                let bank_id: i64 = row.get(6)?;
                let bank_label: String = row.get(7)?;
                let session_id: i64 = row.get(20)?;
                let day = days.entry(day_key.clone()).or_insert_with(|| AnalyticsDay {
                    day: day_key.clone(), ..Default::default()
                });
                let index = *attempt_indices.entry(key).or_insert_with(|| {
                    let attempt = AnalyticsSession {
                        session_id,
                        finished_at: finished_at.clone(), mode: mode.clone(), status: status.clone(),
                        duration_ms: duration, banks: Vec::new(), answers: AnswerMetrics::default(),
                    };
                    stats.activity.record(&attempt);
                    day.activity.record(&attempt);
                    if status != "abandoned" { durations.push(duration); }
                    attempts.push(attempt);
                    attempts.len() - 1
                });
                let attempt = &mut attempts[index];
                if !attempt.banks.contains(&bank_id) { attempt.banks.push(bank_id); }
                if status == "abandoned" { continue; }

                let question_id: i64 = row.get(8)?;
                let question_type: String = row.get(9)?;
                let points = row.get::<_, Option<f64>>(15)?
                    .filter(|value| value.is_finite() && *value > 0.0).unwrap_or(1.0);
                let question = ScoredQuestion {
                    answered: row.get(12)?, correct: row.get(13)?, flagged: row.get(14)?,
                    points, manual: matches!(question_type.as_str(), "short" | "coding"),
                    self_score: row.get::<_, Option<f64>>(16)?
                        .filter(|value| value.is_finite() && *value >= 0.0 && *value <= points),
                    missing_reference: row.get(17)?,
                };
                stats.answers.record(&question);
                day.answers.record(&question);
                attempt.answers.record(&question);
                by_type.entry(question_type.clone()).or_insert_with(|| AnalyticsBreakdown {
                    key: question_type.clone(), label: question_type.clone(), ..Default::default()
                }).record(&question, index);
                by_bank.entry(bank_id).or_insert_with(|| AnalyticsBreakdown {
                    key: bank_id.to_string(), label: bank_label, ..Default::default()
                }).record(&question, index);
                by_mode.entry(mode.clone()).or_insert_with(|| AnalyticsBreakdown {
                    key: mode.clone(), label: mode.clone(), ..Default::default()
                }).record(&question, index);

                let subject = row.get::<_, Option<String>>(18)?.unwrap_or_else(|| "未分类".into());
                let chapter = row.get::<_, Option<String>>(19)?.unwrap_or_else(|| "未设置章节".into());
                by_subject.entry(subject.clone()).or_insert_with(|| AnalyticsBreakdown {
                    key: subject.clone(), label: subject.clone(), ..Default::default()
                }).record(&question, index);
                by_chapter.entry((subject.clone(), chapter.clone())).or_insert_with(|| {
                    let label = format!("{subject} · {chapter}");
                    AnalyticsBreakdown { key: format!("{subject:?}/{chapter:?}"), label, ..Default::default() }
                }).record(&question, index);

                let content: String = row.get(10)?;
                let available: bool = row.get(11)?;
                let result = question.result();
                let history = question_history.entry(question_id).or_insert_with(|| AnalyticsQuestion {
                    question_id, bank_id, question_type: question_type.clone(),
                    content: String::new(), available, answers: AnswerMetrics::default(),
                    last_at: String::new(), last_result: result, recovered: 0,
                    objective_changes: ObjectiveChanges::default(), last_wrong_day: None,
                });
                history.answers.record(&question);
                history.objective_changes.record(result);
                history.content = content;
                history.question_type = question_type;
                history.last_at = finished_at;
                history.last_result = result;
                if result == "incorrect" {
                    history.last_wrong_day = Some(day_key);
                } else if result == "correct" && history.last_wrong_day.as_ref().is_some_and(|day| *day != day_key) {
                    history.recovered += 1;
                    history.last_wrong_day = None;
                }
            }
            Ok(())
        };
        next().map_err(|error| error.to_string())?;
        stats.activity.summarize(&mut durations);
        stats.unique_questions = question_history.len();
        stats.questions = question_history.into_values().collect();
        stats.questions.sort_unstable_by_key(|question| question.question_id);
        stats.days = days.into_values().collect();
        stats.by_type = by_type.into_values().collect();
        stats.by_bank = by_bank.into_values().collect();
        stats.by_subject = by_subject.into_values().collect();
        stats.by_chapter = by_chapter.into_values().collect();
        stats.by_mode = by_mode.into_values().collect();
        stats.recent = attempts.into_iter().rev().take(20).collect();
        Ok(stats)
    }
}
