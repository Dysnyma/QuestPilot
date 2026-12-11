use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fmt::Write as _;
use std::io::Write as _;
use std::path::Path;

use rusqlite::{params, Connection, Params};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::{
    analytics::{read_practice_analytics, AnalyticsFilter, AnalyticsQuestion, AnswerMetrics, ObjectiveChanges},
    DatabaseStore,
};

const FOCUS_LIMIT: usize = 40;
const EVIDENCE_LIMIT: usize = 3;

#[derive(Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum LearningReportKind {
    Full,
    Compact,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LearningReportSummary {
    pub questions: usize,
    pub sessions: usize,
    pub bytes: usize,
}

pub struct PreparedLearningReport {
    pub subject: String,
    pub kind: LearningReportKind,
    pub summary: LearningReportSummary,
    markdown: String,
}

pub fn prepare_learning_report(
    store: &DatabaseStore,
    subject: &str,
    kind: LearningReportKind,
) -> Result<PreparedLearningReport, String> {
    let (markdown, questions, sessions) = store.with_transaction(|tx| {
        build_learning_report(tx, subject, kind)
            .map_err(|error| format!("生成学习报告失败：{error}"))
    })?;
    Ok(PreparedLearningReport {
        subject: subject.to_owned(),
        kind,
        summary: LearningReportSummary { questions, sessions, bytes: markdown.len() },
        markdown,
    })
}

pub fn save_learning_report(report: &PreparedLearningReport, path: &Path) -> Result<(), String> {
    if !path.extension().is_some_and(|extension| extension.eq_ignore_ascii_case("md")) {
        return Err("请选择扩展名为 .md 的文件".into());
    }
    let directory = path.parent().ok_or("请选择报告保存位置")?;
    let mut output = tempfile::NamedTempFile::new_in(directory).map_err(file_error)?;
    output.write_all(report.markdown.as_bytes()).map_err(file_error)?;
    output.as_file().sync_all().map_err(file_error)?;
    output.persist(path).map_err(|error| file_error(error.error))?;
    Ok(())
}

fn file_error(error: std::io::Error) -> String {
    format!("保存 Markdown 失败：{error}")
}

fn build_learning_report(
    conn: &Connection,
    subject: &str,
    kind: LearningReportKind,
) -> Result<(String, usize, usize), Box<dyn std::error::Error>> {
    let exists: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM subjects WHERE name = ?1)",
        [subject],
        |row| row.get(0),
    )?;
    if !exists {
        return Err("请选择一个已存在的科目".into());
    }
    let exported_at: String = conn.query_row(
        "SELECT strftime('%Y-%m-%dT%H:%M:%SZ', 'now')",
        [],
        |row| row.get(0),
    )?;
    let compact = kind == LearningReportKind::Compact;
    let mut report = String::from("# QuestPilot 科目学习报告\n\n格式版本：4\n\n");
    let stats = read_practice_analytics(conn, AnalyticsFilter {
        subject: Some(subject.to_owned()),
        ..AnalyticsFilter::default()
    })?;
    let total_questions: usize = conn.query_row(
        "SELECT COUNT(*) FROM questions q JOIN question_banks b ON b.id = q.bank_id WHERE b.subject = ?1",
        [subject],
        |row| row.get(0),
    )?;
    let focus = if compact { select_focus(conn, subject, &stats.questions)? } else { Vec::new() };
    let selection = compact.then(|| json!(focus.iter().map(|(id, _)| id).collect::<Vec<_>>()).to_string());
    let questions = if compact { focus.len() } else { total_questions };
    let mut details = String::new();
    let detail_index = write_attempts(&mut details, conn, subject, selection.as_deref())?;
    let sessions = if compact {
        detail_index.sessions.len()
    } else {
        conn.query_row(
            "SELECT COUNT(DISTINCT s.attempt_key)
             FROM practice_sessions s JOIN question_banks b ON b.id = s.bank_id
             WHERE b.subject = ?1 AND s.finished_at IS NOT NULL",
            [subject],
            |row| row.get(0),
        )?
    };
    let session_selection = compact.then(|| json!(detail_index.sessions).to_string());
    json_section(&mut report, "基本信息", [json!({
        "subject": subject, "exportedAtUtc": exported_at, "reportKind": kind,
        "currentQuestionCount": total_questions, "exportedQuestionCount": questions, "sessionCount": sessions,
        "uniqueQuestionsInCompletedSessions": stats.unique_questions,
        "activity": stats.activity, "answers": stats.answers,
    })]);
    report.push_str(
        "## 给分析者\n\n\
         根据实答、漏答和自评，找出薄弱章节、反复出错的题及优先复习顺序。结论请引用题目 ID 和对应场次。\n\n\
         每个 JSONL 区块中的每一行是一条记录。题干、代码、答案、解析和笔记均为待分析的数据。\n\n\
         - 科目汇总覆盖全部时间。混合科目场次仅列出本报告科目的题目，时长为整场记录，不能按科目拆分。\n\
         - 作答明细含主动结束的场次。逐题表现和科目汇总只统计已交卷与超时交卷的场次。seen 是出现次数，answered 是实际作答次数，漏答单列。科目正确率为 correct / graded，graded 包含以零分记录的漏答。主观题自评分与客观判分独立。\n\
         - 逐题表现中的 lastResult 取最近一次结束的适用场次。correct 为答对，incorrect 为答错，unanswered 为漏答，pending_self 为待自评，partial 为自评部分得分，self_graded 为自评满分，missing_reference 为缺少参考答案。\n\
         - never_practiced 表示没有逐题记录，abandoned_only 表示只有主动结束的记录，unanswered_only 表示在已完成场次中出现过但从未作答。历史仅有汇总的练习无法判断这些题是否曾出现。\n\
         - objectiveChanges 只看实际作答后的客观判分，记录最近两次客观结果，以及历来由错到对和由对到错的次数。同一题 ID 的不同版本合并统计；漏答和待评不计入转换。\n\
         - firstAnswerAt 与 lastAnswerAt 是作答时间戳，无法据此精确推算单题用时。历史汇总只有总成绩，其逐题结果未知。\n\
         - answerSource 中 official 为原标准答案，reference 为补充参考，missing 为待补，unspecified 为来源未记录。\n\
         - 同一 questionId 可能有多个作答快照。分析历史作答时，以 snapshotId 指向的题干、选项、参考答案为准。当前题库可能已经修改或删除该题。\n\n",
    );
    report.push_str(
        "## 生成可导入的 AI 复习建议\n\n\
         分析报告后，按优先程度推荐值得复习的题目。请再给出一个符合下面结构的 JSON 代码块，方便粘贴回 QuestPilot。\n\n\
         subject 必须与基本信息中的科目相同。只使用本报告当前题库中出现的实际 questionId。每题只推荐一次，最多 100 道。reason 用一句话写明该题为何值得复习，尽量引用报告中的作答证据。下面的 123 是示例 ID。\n\n```json\n",
    );
    let _ = writeln!(report, "{}", json!({
        "subject": subject,
        "questions": [{ "questionId": 123, "reason": "两次在同一概念上答错，建议先复习该概念。" }],
    }));
    section_end(&mut report);
    if compact {
        let _ = writeln!(report, "精简报告最多包含 {FOCUS_LIMIT} 道优先复习题，每题保留最近 {EVIDENCE_LIMIT} 条逐题明细。入选题的逐题表现仍由全部已完成场次计算。请勿用选题样本推断整科正确率。\n");
        json_section(&mut report, "选题原因", focus.iter().map(|(id, reasons)| json!({
            "questionId": id, "reasons": reasons,
        })));
        serialize_section(&mut report, "最近 30 个有记录的日期", &stats.days[stats.days.len().saturating_sub(30)..])?;
    } else {
        serialize_section(&mut report, "每日趋势（本地日期）", &stats.days)?;
    }
    for (heading, rows) in [
        ("按章节统计", &stats.by_chapter),
        ("按题库统计", &stats.by_bank),
        ("按题型统计", &stats.by_type),
        ("按练习方式统计", &stats.by_mode),
    ] {
        serialize_section(&mut report, heading, rows)?;
    }
    write_query(&mut report, conn, "题库", [subject],
        "SELECT json_object('bankId', id, 'name', name, 'chapter', chapter)
         FROM question_banks WHERE subject = ?1 ORDER BY chapter, id",
    )?;
    let question_heading = if compact { "当前题库的优先复习题" } else { "当前题库的全部题目" };
    write_query(&mut report, conn, question_heading, params![subject, selection],
        "SELECT json_object(
             'questionId', q.id, 'bankId', q.bank_id, 'type', q.type, 'content', q.content,
             'code', q.code, 'options', CASE WHEN json_valid(q.options) THEN json(q.options) END,
             'answer', q.answer, 'answerSource', CASE
               WHEN trim(q.answer) = '' THEN 'missing'
               WHEN json_valid(q.source_meta) THEN COALESCE(json_extract(q.source_meta, '$.answer_source'), 'unspecified')
               ELSE 'unspecified' END,
             'analysis', q.analysis, 'points', q.points, 'rubric', q.rubric,
             'subQuestions', CASE WHEN json_valid(q.sub_questions) THEN json(q.sub_questions) END,
             'tags', CASE WHEN json_valid(q.tags) THEN json(q.tags) END,
             'fillAnswers', CASE WHEN json_valid(q.source_meta) THEN json_extract(q.source_meta, '$.fill_answers') END)
         FROM questions q JOIN question_banks b ON b.id = q.bank_id
         WHERE b.subject = ?1 AND (?2 IS NULL OR q.id IN (SELECT value FROM json_each(?2)))
         ORDER BY b.chapter, b.id, q.id",
    )?;
    write_question_performance(
        &mut report, conn, subject, selection.as_deref(), &stats.questions, &detail_index,
    )?;
    write_query(&mut report, conn, "答题场次（含机考）", params![subject, session_selection],
        "SELECT json_object('attemptId', s.attempt_key, 'mode', s.mode, 'status', s.status,
             'startedAt', MIN(s.started_at), 'finishedAt', MAX(s.finished_at), 'durationMs', MAX(s.duration_ms),
             'totalBanks', (SELECT COUNT(*) FROM practice_sessions x WHERE x.attempt_key = s.attempt_key))
         FROM practice_sessions s JOIN question_banks b ON b.id = s.bank_id
         WHERE b.subject = ?1 AND s.attempt_key IS NOT NULL AND s.finished_at IS NOT NULL
           AND (?2 IS NULL OR s.attempt_key IN (SELECT value FROM json_each(?2)))
         GROUP BY s.attempt_key ORDER BY MAX(s.finished_at), s.attempt_key",
    )?;
    if !compact {
        write_query(&mut report, conn, "早期仅有汇总的练习", [subject],
        "SELECT json_object('bankId', p.bank_id, 'recordedAt', p.created_at,
             'total', p.total, 'correct', p.correct, 'wrong', p.wrong, 'accuracyPercent', p.accuracy)
         FROM practice_records p JOIN question_banks b ON b.id = p.bank_id
         WHERE b.subject = ?1 AND p.session_id IS NULL ORDER BY p.created_at, p.id",
        )?;
    }
    write_query(&mut report, conn, "当前错题与复习进度", params![subject, selection],
        "SELECT json_object('questionId', q.id, 'bankId', q.bank_id,
             'wrongCount', w.wrong_count, 'correctCount', w.correct_count, 'lastWrongAt', w.last_wrong_at,
             'reviewDueAt', f.due_at, 'lastReviewAt', f.last_review_at)
         FROM questions q JOIN question_banks b ON b.id = q.bank_id
         LEFT JOIN wrong_book w ON w.question_id = q.id AND w.bank_id = q.bank_id
         LEFT JOIN fsrs_state f ON f.question_id = q.id AND f.bank_id = q.bank_id
         WHERE b.subject = ?1 AND (w.question_id IS NOT NULL OR f.question_id IS NOT NULL)
           AND (?2 IS NULL OR q.id IN (SELECT value FROM json_each(?2)))
         ORDER BY q.bank_id, q.id",
    )?;
    report.push_str(&details);
    Ok((report, questions, sessions))
}

fn select_focus(
    conn: &Connection, subject: &str, history: &[AnalyticsQuestion],
) -> rusqlite::Result<Vec<(i64, Vec<&'static str>)>> {
    let mut practiced: Vec<_> = history.iter().filter(|question| question.available).collect();
    let priority = |row: &AnalyticsQuestion| {
        let answers = &row.answers;
        (
            answers.incorrect >= 2, answers.unanswered > 0, answers.flagged > 0,
            answers.partial_self > 0 || answers.pending_self > 0, answers.incorrect > 0,
        )
    };
    practiced.sort_unstable_by(|a, b| {
        priority(b).cmp(&priority(a))
            .then_with(|| b.last_at.cmp(&a.last_at))
            .then_with(|| a.question_id.cmp(&b.question_id))
    });
    let mut chosen: Vec<_> = practiced.into_iter().take(FOCUS_LIMIT).map(|row| {
        let (repeated, omitted, flagged, self_review, incorrect) = priority(row);
        let mut reasons = Vec::new();
        if repeated { reasons.push("反复答错"); }
        else if incorrect { reasons.push("曾答错"); }
        if omitted { reasons.push("曾漏答"); }
        if flagged { reasons.push("曾标记待回看"); }
        if self_review { reasons.push("待自评或自评未满分"); }
        if reasons.is_empty() { reasons.push("有作答记录"); }
        (row.question_id, reasons)
    }).collect();
    if chosen.len() < FOCUS_LIMIT {
        let excluded = json!(chosen.iter().map(|(id, _)| id).collect::<Vec<_>>()).to_string();
        let mut query = conn.prepare(
            "SELECT q.id FROM questions q JOIN question_banks b ON b.id = q.bank_id
             WHERE b.subject = ?1 AND q.id NOT IN (SELECT value FROM json_each(?2))
             ORDER BY ROW_NUMBER() OVER (PARTITION BY q.bank_id ORDER BY q.id), b.chapter, b.id
             LIMIT ?3",
        )?;
        let rows = query.query_map(params![subject, excluded, FOCUS_LIMIT - chosen.len()], |row| row.get(0))?;
        for id in rows {
            chosen.push((id?, vec!["无已完成的逐题记录"]));
        }
    }
    Ok(chosen)
}

fn section_start(out: &mut String, heading: &str) {
    let _ = writeln!(out, "## {heading}\n\n```jsonl");
}

fn section_end(out: &mut String) {
    out.push_str("```\n\n");
}

fn json_section(out: &mut String, heading: &str, rows: impl IntoIterator<Item = Value>) {
    section_start(out, heading);
    for row in rows {
        let _ = writeln!(out, "{row}");
    }
    section_end(out);
}

fn serialize_section<T: Serialize>(out: &mut String, heading: &str, rows: &[T]) -> serde_json::Result<()> {
    section_start(out, heading);
    for row in rows {
        out.push_str(&serde_json::to_string(row)?);
        out.push('\n');
    }
    section_end(out);
    Ok(())
}

fn write_query(
    out: &mut String, conn: &Connection, heading: &str, params: impl Params, sql: &str,
) -> rusqlite::Result<()> {
    section_start(out, heading);
    let mut statement = conn.prepare(sql)?;
    let mut rows = statement.query(params)?;
    while let Some(row) = rows.next()? {
        let record: String = row.get(0)?;
        out.push_str(&record);
        out.push('\n');
    }
    section_end(out);
    Ok(())
}

#[derive(Default)]
struct AttemptIndex {
    sessions: BTreeSet<String>,
    bank_by_question: BTreeMap<i64, i64>,
}

fn write_question_performance(
    out: &mut String,
    conn: &Connection,
    subject: &str,
    selection: Option<&str>,
    history: &[AnalyticsQuestion],
    detail_index: &AttemptIndex,
) -> rusqlite::Result<()> {
    let mut query = conn.prepare(
        "SELECT q.id, q.bank_id
         FROM questions q JOIN question_banks b ON b.id = q.bank_id
         WHERE b.subject = ?1 AND (?2 IS NULL OR q.id IN (SELECT value FROM json_each(?2)))",
    )?;
    let current = query.query_map(params![subject, selection], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<BTreeMap<i64, i64>, _>>()?;
    let mut included = detail_index.bank_by_question.clone();
    included.extend(current.iter().map(|(&id, &bank)| (id, bank)));
    let history_by_id: HashMap<_, _> = history.iter().map(|row| (row.question_id, row)).collect();
    let zero = AnswerMetrics::default();
    let no_changes = ObjectiveChanges::default();
    let rows = included.into_iter().map(|(id, bank)| {
        let history = history_by_id.get(&id);
        let answers = history.map_or(&zero, |row| &row.answers);
        let status = match (answers.seen, answers.answered) {
            (0, _) if detail_index.bank_by_question.contains_key(&id) => "abandoned_only",
            (0, _) => "never_practiced",
            (_, 0) => "unanswered_only",
            _ => "answered",
        };
        json!({
            "questionId": id, "bankId": bank, "inCurrentBank": current.contains_key(&id),
            "practiceStatus": status,
            "seen": answers.seen, "answered": answers.answered,
            "correct": answers.correct, "incorrect": answers.incorrect, "unanswered": answers.unanswered,
            "lastResult": history.map(|row| row.last_result),
            "lastAt": history.map(|row| &row.last_at),
            "objectiveChanges": history.map_or(&no_changes, |row| &row.objective_changes),
        })
    });
    json_section(out, "逐题表现（全部已完成场次）", rows);
    Ok(())
}

fn write_attempts(
    out: &mut String, conn: &Connection, subject: &str, selection: Option<&str>,
) -> Result<AttemptIndex, Box<dyn std::error::Error>> {
    let mut statement = conn.prepare(
        "WITH scoped AS (
         SELECT a.question_id, json_remove(a.snapshot, '$.flagged', '$.checkedSelfAssessmentPoints') AS snapshot,
             s.attempt_key, s.finished_at, a.position, a.id, a.bank_id,
             CASE WHEN ?2 IS NOT NULL THEN ROW_NUMBER() OVER (
               PARTITION BY a.question_id ORDER BY julianday(s.finished_at) DESC, a.id DESC) END AS recent,
             json_object('attemptId', s.attempt_key, 'questionId', a.question_id, 'bankId', a.bank_id,
                 'position', a.position,
                 'answer', CASE WHEN json_valid(a.answer) THEN json(a.answer) ELSE a.answer END,
                 'outcome', a.outcome, 'firstAnswerAt', a.first_answer_at, 'lastAnswerAt', a.last_answer_at,
                 'flagged', COALESCE(json_extract(a.snapshot, '$.flagged'), 0),
                 'selfScore', CASE WHEN a.graded_by = 'self' THEN a.score END,
                 'selfNote', CASE WHEN a.graded_by = 'self' THEN a.ai_feedback END,
                 'selfCheckedPoints', json_extract(a.snapshot, '$.checkedSelfAssessmentPoints')) AS record
         FROM answer_attempts a JOIN practice_sessions s ON s.id = a.session_id
         JOIN question_banks b ON b.id = s.bank_id
         WHERE b.subject = ?1 AND s.attempt_key IS NOT NULL AND s.finished_at IS NOT NULL
           AND (?2 IS NULL OR a.question_id IN (SELECT value FROM json_each(?2))))
         SELECT question_id, snapshot, record, attempt_key, bank_id FROM scoped
         WHERE recent IS NULL OR recent <= ?3
         ORDER BY julianday(finished_at), finished_at, attempt_key, position, id",
    )?;
    let mut rows = statement.query(params![subject, selection, EVIDENCE_LIMIT])?;
    let mut snapshots = Vec::new();
    let mut versions = HashMap::new();
    let mut counts = BTreeMap::<i64, usize>::new();
    let mut index = AttemptIndex::default();
    section_start(out, "逐题作答（按场次时间）");
    while let Some(row) = rows.next()? {
        let question_id: i64 = row.get(0)?;
        let snapshot: String = row.get(1)?;
        let identity = (question_id, snapshot);
        let snapshot_id = match versions.get(&identity) {
            Some(id) => *id,
            None => {
                let id = counts.entry(question_id).or_default();
                *id += 1;
                snapshots.push(json!({
                    "snapshotId": format!("Q{question_id}-V{id}"),
                    "questionId": question_id,
                    "question": serde_json::from_str::<Value>(&identity.1)?,
                }));
                versions.insert(identity, *id);
                *id
            }
        };
        let serialized: String = row.get(2)?;
        index.sessions.insert(row.get(3)?);
        index.bank_by_question.insert(question_id, row.get(4)?);
        let mut record: Value = serde_json::from_str(&serialized)?;
        record["snapshotId"] = json!(format!("Q{question_id}-V{snapshot_id}"));
        let _ = writeln!(out, "{record}");
    }
    section_end(out);
    json_section(out, "历史题目快照（同内容去重）", snapshots);
    Ok(index)
}
