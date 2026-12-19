//! 学习通（超星）作业导出页解析服务。
//!
//! 作答页与批改页以题目 ID 配对。选项从可见节点读取，批改页有选项
//! 正文时用正文校验答案。无答案的题标记为待补答案。

use std::collections::HashMap;

use dom_query::{Document, NodeRef, Selection};
use regex::Regex;
use rusqlite::params;
use serde::{Deserialize, Serialize};

use crate::database::{
    images, normalize_bank_category, repositories::helpers::add_operation_log, CreateQuestionInput, DatabaseStore, ImportResult,
};

/// 学习通卷面题型 → 内部题型代码。
const TYPE_MAP: [(&str, &str); 7] = [
    ("单选题", "single"),
    ("多选题", "multiple"),
    ("判断题", "boolean"),
    ("填空题", "fill"),
    ("简答题", "short"),
    ("计算题", "short"),
    ("编程题", "coding"),
];

const QUESTION_SELECTOR: &str = ".questionLi[id^=question]";

/// 解析后的单道题目（尚未入库）。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChaoxingQuestion {
    pub source_qid: String,
    pub number: i64,
    pub r#type: String,
    pub content: String,
    pub options: Option<serde_json::Value>,
    pub blanks: usize,
    pub answer: Option<String>,
    pub pending_answer: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChaoxingImportStats {
    pub bank_id: i64,
    pub parsed: usize,
    pub answered: usize,
    pub pending_answer: usize,
    pub warnings: Vec<String>,
}

// ── 基础文本工具 ──────────────────────────────────────────────────────────────

fn decode_formula(value: &str) -> String {
    let mut bytes = value.bytes().peekable();
    let mut decoded = Vec::with_capacity(value.len());
    while let Some(byte) = bytes.next() {
        if byte == b'%' {
            let mut escape = bytes.clone();
            let hex = escape
                .next()
                .and_then(|first| char::from(first).to_digit(16))
                .zip(escape.next().and_then(|second| char::from(second).to_digit(16)));
            if let Some((first, second)) = hex {
                decoded.push((first * 16 + second) as u8);
                bytes = escape;
                continue;
            }
        }
        decoded.push(byte);
    }
    String::from_utf8_lossy(&decoded).trim_matches('"').replace("\\\\", "\\")
}

fn node_content(node: &NodeRef<'_>) -> String {
    if node.is_text() {
        return node.text().replace(['\r', '\n', '\t'], " ");
    }
    let name = node.node_name().unwrap_or_default();
    let children = || node.children().iter().map(node_content).collect::<String>();
    match name.as_ref() {
        "script" | "style" | "template" | "input" => String::new(),
        "br" => "\n\n".into(),
        "img" => {
            if node.has_class("ans-latex-moudle") && node.attr("data").is_some_and(|d| !d.is_empty()) {
                return node.attr("data").map(|data| format!("${}$", decode_formula(&data))).unwrap_or_default();
            }
            for attr in ["src", "data-src", "data-original", "data-actualsrc"] {
                if let Some(src) = node.attr(attr).filter(|s| s.starts_with("data:image/")) {
                    let src = src.split_whitespace().collect::<String>();
                    if images::is_supported(&src) {
                        return format!("![题图]({src})");
                    }
                }
            }
            let alt = node.attr("alt").unwrap_or_default();
            format!("【图片未导入】{alt}")
        }
        "pre" => {
            let text = node.text();
            let longest = text.split(|ch| ch != '`').map(str::len).max().unwrap_or(0);
            let fence = "`".repeat((longest + 1).max(3));
            format!("\n\n{fence}\n{}\n{fence}\n\n", text.trim_matches('\n'))
        }
        "code" => {
            let text = node.text();
            let longest = text.split(|ch| ch != '`').map(str::len).max().unwrap_or(0);
            let fence = "`".repeat(longest + 1);
            format!("{fence} {text} {fence}")
        }
        "p" | "div" => format!("\n\n{}\n\n", children().trim()),
        "table" => render_table(node),
        _ if node.is_element() => children(),
        _ => String::new(),
    }
}

fn render_table(table: &NodeRef<'_>) -> String {
    let mut rows = table.descendants_it().filter(|node| node.node_name().as_deref() == Some("tr"));
    let cells = |row: NodeRef<'_>| {
        row.children()
            .iter()
            .filter(|cell| matches!(cell.node_name().as_deref(), Some("td" | "th")))
            .map(|cell| node_content(cell).split_whitespace().collect::<Vec<_>>().join(" ").replace('|', "\\|"))
            .collect::<Vec<_>>()
    };
    let Some(header) = rows.next().map(cells).filter(|cells| !cells.is_empty()) else {
        return String::new();
    };
    let divider = vec!["---"; header.len()].join(" | ");
    let mut text = format!("\n\n| {} |\n| {divider} |\n", header.join(" | "));
    for row in rows {
        let mut values = cells(row);
        values.resize(header.len(), String::new());
        text.push_str(&format!("| {} |\n", values.join(" | ")));
    }
    text.push('\n');
    text
}

fn markdown(selection: &Selection<'_>) -> String {
    selection.nodes().first().map(node_content).unwrap_or_default().trim().to_string()
}

fn question_id(block: &Selection<'_>) -> Option<String> {
    let id = block.id()?;
    let id = id.strip_prefix("question")?;
    (!id.is_empty() && id.bytes().all(|byte| byte.is_ascii_digit())).then(|| id.to_string())
}

fn normalized_fill(value: &str) -> String {
    let numbered = Regex::new(r"(?:\(|（)([0-9]+)(?:\)|）)").expect("填空答案编号正则");
    let markers = numbered.captures_iter(value).collect::<Vec<_>>();
    if markers.first().and_then(|first| first.get(0)).is_none_or(|first| first.start() != 0)
        || markers.iter().enumerate().any(|(index, mark)| mark[1].parse::<usize>() != Ok(index + 1))
    {
        return value.to_string();
    }
    markers.iter().enumerate().map(|(index, mark)| {
        let start = mark.get(0).expect("完整匹配").end();
        let end = markers.get(index + 1).and_then(|next| next.get(0)).map_or(value.len(), |next| next.start());
        value[start..end].trim()
    }).collect::<Vec<_>>().join("|")
}

/// 解析学习通作答页。计算题复用简答题的多行输入。
pub fn parse_work_html(html: &str) -> Result<Vec<ChaoxingQuestion>, String> {
    let doc = Document::from(html);
    let blank_pattern = Regex::new(r"_+|＿+|（\s*）|\(\s*\)").expect("填空占位正则");
    let mut questions = Vec::new();
    for block in doc.select(QUESTION_SELECTOR).iter() {
        let Some(source_qid) = question_id(&block) else { continue };
        let Some(label) = block.attr("typename") else { continue };
        let Some((_, kind)) = TYPE_MAP.iter().find(|(name, _)| *name == label.as_ref()) else {
            continue;
        };
        let heading = block.select_single(".mark_name");
        let heading_text = heading.text();
        let Some(number) = heading_text.trim_start().split_once('.').and_then(|(number, _)| number.trim().parse::<i64>().ok()) else {
            return Err(format!("题目 {source_qid} 缺少可识别的题号"));
        };
        heading.select_single(".colorShallow").remove();
        let raw_content = markdown(&heading);
        let mut content = raw_content.split_once('.').map_or(raw_content.as_str(), |(_, stem)| stem).trim().to_string();
        if content.is_empty() {
            return Err(format!("第 {number} 题未识别到题干"));
        }
        let options = if matches!(*kind, "single" | "multiple") {
            let mut visible_options = block.select(".answerBg").iter().filter_map(|row| {
                let label = row.select_single(".num_option").text();
                let id = label.trim();
                let text = markdown(&row.select_single(".answer_p"));
                (id.len() == 1 && id.bytes().all(|b| b.is_ascii_uppercase()) && !text.is_empty())
                    .then(|| serde_json::json!({ "id": id, "text": text }))
            }).collect::<Vec<_>>();
            visible_options.sort_by(|a, b| a["id"].as_str().cmp(&b["id"].as_str()));
            if visible_options.len() < 2 || visible_options.windows(2).any(|pair| pair[0]["id"] == pair[1]["id"]) {
                return Err(format!("第 {number} 题的可见选项缺失或重复"));
            }
            Some(serde_json::Value::Array(visible_options))
        } else {
            None
        };
        let blanks = if *kind == "fill" {
            let explicit_blanks = block.select(".stem_answer .tiankong").length()
                .max(block.select(".stem_answer textarea").length());
            let stem_blanks = blank_pattern.find_iter(&content).count();
            if explicit_blanks > stem_blanks {
                content.push_str("\n\n");
                content.push_str(&vec!["＿＿"; explicit_blanks - stem_blanks].join("　"));
            }
            if explicit_blanks > 0 { explicit_blanks } else { stem_blanks }
        } else { 0 };
        questions.push(ChaoxingQuestion {
            source_qid, number, r#type: kind.to_string(), content, options, blanks,
            answer: None, pending_answer: true,
        });
    }
    if questions.is_empty() {
        return Err("页面中未解析到学习通作答题目".into());
    }
    Ok(questions)
}

#[derive(Default, Deserialize)]
struct AnswerEntry {
    answer: String,
    #[serde(default)]
    analysis: Option<String>,
    #[serde(skip)]
    options: HashMap<String, String>,
    #[serde(skip)]
    reference: bool,
}

#[derive(Deserialize)]
struct ReferenceAnswers {
    answers: HashMap<String, AnswerEntry>,
}

fn parse_answer_entries(input: &str) -> Result<HashMap<String, AnswerEntry>, String> {
    if input.trim_start_matches(['\u{feff}', ' ', '\r', '\n', '\t']).starts_with('{') {
        let input = input.trim_start_matches('\u{feff}');
        let ReferenceAnswers { mut answers } = serde_json::from_str(input)
            .map_err(|error| format!("参考答案 JSON 格式错误: {error}"))?;
        for entry in answers.values_mut() {
            entry.reference = true;
        }
        return Ok(answers);
    }
    let doc = Document::from(input);
    let mut answers = HashMap::new();
    for block in doc.select(QUESTION_SELECTOR).iter() {
        let Some(id) = question_id(&block) else { continue };
        let answer = markdown(&block.select_single(".rightAnswerContent"));
        if answer.is_empty() { continue; }
        let analysis = markdown(&block.select_single(".qtAnalysis"));
        let options = block.select(".mark_letter li").iter().filter_map(|option| {
            let text = markdown(&option);
            let (label, text) = text.split_once(['.', '、', '．'])?;
            (label.trim().len() == 1).then(|| (label.trim().to_string(), text.trim().to_string()))
        }).collect();
        answers.insert(id, AnswerEntry {
            answer,
            analysis: (!analysis.is_empty()).then_some(analysis),
            options,
            reference: false,
        });
    }
    if answers.is_empty() {
        return Err("答案页中未解析到任何「正确答案」".into());
    }
    Ok(answers)
}

/// 供只读验收程序统计答案覆盖率。
pub fn parse_answer_html(html: &str) -> Result<HashMap<String, String>, String> {
    Ok(parse_answer_entries(html)?.into_iter().map(|(id, entry)| (id, entry.answer)).collect())
}

fn matching_text(value: &str) -> String {
    images::for_matching(value).chars().filter(|ch| !ch.is_whitespace() && *ch != '`').collect()
}

fn verified_answer(question: &ChaoxingQuestion, entry: &AnswerEntry) -> Option<String> {
    let raw = entry.answer.trim();
    if raw.contains("【图片未导入】") || (question.r#type == "fill" && raw.contains("![题图](")) { return None; }
    if raw.is_empty() { return None; }
    match question.r#type.as_str() {
        "single" | "multiple" => {
            let options = question.options.as_ref()?.as_array()?;
            let keys = raw.chars().filter(|ch| !ch.is_whitespace() && !matches!(ch, ',' | '，' | '、' | '|'))
                .map(|ch| ch.to_string()).collect::<Vec<_>>();
            if keys.is_empty() || (question.r#type == "single" && keys.len() != 1) {
                return None;
            }
            let mut ids = Vec::new();
            for key in keys {
                let id = if entry.options.is_empty() {
                    options.iter().find(|option| option["id"] == key)?["id"].as_str()?
                } else {
                    let target = matching_text(entry.options.get(&key)?);
                    if target.contains("【图片未导入】") { return None; }
                    let mut matches = options.iter().filter(|option| option["text"].as_str()
                        .is_some_and(|text| matching_text(text) == target));
                    let first = matches.next()?;
                    if matches.next().is_some() { return None; }
                    first["id"].as_str()?
                };
                ids.push(id);
            }
            ids.sort_unstable();
            ids.dedup();
            Some(ids.join("|"))
        }
        "boolean" => match raw {
            "对" | "正确" | "√" => Some("正确".into()),
            "错" | "错误" | "×" => Some("错误".into()),
            _ => None,
        },
        "fill" => {
            let answer = normalized_fill(raw);
            let values = answer.split('|').collect::<Vec<_>>();
            (values.len() == question.blanks && values.iter().all(|value| !value.trim().is_empty()))
                .then_some(answer)
        }
        _ => Some(raw.to_string()),
    }
}

/// 合并作答页与答案页 → 待入库题目。
fn merge_questions(
    parsed: Vec<ChaoxingQuestion>,
    answers: &HashMap<String, AnswerEntry>,
) -> (Vec<CreateQuestionInput>, usize, Vec<String>) {
    let mut inputs = Vec::with_capacity(parsed.len());
    let mut answered = 0usize;
    let mut warnings = Vec::new();

    for q in parsed {
        let entry = answers.get(&q.source_qid);
        if q.content.contains("【图片未导入】")
            || q.options.as_ref().and_then(|v| v.as_array()).is_some_and(|opts|
                opts.iter().any(|o| o["text"].as_str().is_some_and(|s| s.contains("【图片未导入】"))))
            || entry.is_some_and(|e| e.answer.contains("【图片未导入】")
                || e.analysis.as_deref().is_some_and(|a| a.contains("【图片未导入】")))
        {
            warnings.push(format!("第 {} 题有图片未导入，请检查配套图片文件或改用内嵌图片的网页。", q.number));
        }
        let answer = entry.and_then(|entry| verified_answer(&q, entry));
        let pending = answer.is_none();
        if pending {
            warnings.push(format!("第 {} 题答案缺失或无法核对，以待补答案入库", q.number));
        } else {
            answered += 1;
        }
        let mut source_meta = serde_json::json!({ "platform": "chaoxing", "question_number": q.number });
        if q.blanks > 0 {
            source_meta["blank_count"] = serde_json::json!(q.blanks);
        }
        if let Some(entry) = entry {
            source_meta["answer_source"] = serde_json::json!(if entry.reference { "reference" } else { "official" });
        }
        if pending {
            source_meta["pending_answer"] = serde_json::json!(true);
        }

        inputs.push(CreateQuestionInput {
            r#type: q.r#type.clone(),
            content: q.content.clone(),
            code: None,
            options: q.options.clone(),
            answer: answer.unwrap_or_default(),
            analysis: entry.and_then(|entry| match (entry.reference, &entry.analysis) {
                (true, Some(analysis)) => Some(format!("来源：本地参考批改报告\n\n{analysis}")),
                (true, None) => Some("来源：本地参考批改报告".into()),
                (false, analysis) => analysis.clone(),
            }),
            sub_questions: None,
            points: None,
            source_qid: Some(q.source_qid.clone()),
            source_meta: Some(source_meta),
            tags: None,
            grading_mode: None,
            rubric: None,
        });
    }

    (inputs, answered, warnings)
}


#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnswerChange {
    pub question_id: i64,
    pub source_id: String,
    pub number: Option<i64>,
    pub current: String,
    pub proposed: String,
    pub current_source: Option<String>,
    pub source: String,
    pub analysis: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnswerSupplement {
    pub changes: Vec<AnswerChange>,
    pub unmatched: Vec<String>,
    pub missing: Vec<String>,
    pub unchanged: usize,
    pub updated: usize,
}

pub fn supplement_answers(
    store: &DatabaseStore,
    bank_id: i64,
    input: &str,
    selected: Option<Vec<AnswerChange>>,
) -> Result<AnswerSupplement, String> {
    let mut entries = parse_answer_entries(input)?;
    store.with_transaction(|tx| {
        let mut stmt = tx.prepare(
            "SELECT id, type, options, answer, source_qid, source_meta
             FROM questions WHERE bank_id = ?1 AND source_qid IS NOT NULL
               AND json_extract(source_meta, '$.platform') = 'chaoxing' ORDER BY id",
        ).map_err(|error| error.to_string())?;
        let questions = stmt.query_map([bank_id], |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?, row.get::<_, Option<String>>(2)?,
                row.get::<_, String>(3)?, row.get::<_, String>(4)?, row.get::<_, String>(5)?))
        }).map_err(|error| error.to_string())?
            .collect::<Result<Vec<_>, _>>().map_err(|error| error.to_string())?;
        if questions.is_empty() {
            return Err("本题库没有带学习通原题号的题目".into());
        }
        let mut source_counts = HashMap::new();
        for (_, _, _, _, source_id, _) in &questions {
            *source_counts.entry(source_id.clone()).or_insert(0) += 1;
        }
        let mut report = AnswerSupplement { changes: Vec::new(), unmatched: Vec::new(), missing: Vec::new(), unchanged: 0, updated: 0 };
        for (question_id, kind, options, current, source_id, metadata) in questions {
            if source_counts[&source_id] != 1 {
                continue;
            }
            let metadata: serde_json::Value = serde_json::from_str(&metadata).map_err(|error| error.to_string())?;
            let number = metadata["question_number"].as_i64();
            let label = number.map(|n| format!("第 {n} 题")).unwrap_or_else(|| source_id.clone());
            let Some(entry) = entries.remove(&source_id) else {
                if current.is_empty() { report.missing.push(label); }
                continue;
            };
            let question = ChaoxingQuestion {
                source_qid: source_id.clone(), number: number.unwrap_or_default(), r#type: kind,
                content: String::new(), options: options.and_then(|json| serde_json::from_str(&json).ok()),
                blanks: metadata["blank_count"].as_u64().unwrap_or_default() as usize,
                answer: None, pending_answer: false,
            };
            let Some(proposed) = verified_answer(&question, &entry) else {
                report.unmatched.push(label);
                continue;
            };
            let source = if entry.reference { "reference" } else { "official" };
            let current_source = metadata["answer_source"].as_str();
            if current == images::for_matching(&proposed) && current_source == Some(source) {
                report.unchanged += 1;
                continue;
            }
            report.changes.push(AnswerChange {
                question_id, source_id, number, current, proposed,
                current_source: current_source.map(str::to_owned),
                source: source.into(), analysis: entry.analysis,
            });
        }
        let mut remaining = entries.into_keys().collect::<Vec<_>>();
        remaining.sort();
        report.unmatched.extend(remaining);

        if let Some(selected) = selected {
            if selected.is_empty() { return Err("请选择要补入的答案".into()); }
            let mut ids = std::collections::HashSet::new();
            for change in selected {
                if !ids.insert(change.question_id) || !report.changes.contains(&change) {
                    return Err("题目或答案预览已变化，请重新预览".into());
                }
                tx.execute(
                    "UPDATE questions SET answer = ?1, analysis = COALESCE(?2, analysis),
                        source_meta = json_remove(json_set(source_meta, '$.answer_source', ?3), '$.pending_answer'),
                        updated_at = datetime('now') WHERE id = ?4 AND bank_id = ?5",
                    params![images::persist_text(tx, &change.proposed)?,
                        change.analysis.as_deref().map(|s| images::persist_text(tx, s)).transpose()?,
                        change.source, change.question_id, bank_id],
                ).map_err(|error| error.to_string())?;
                report.updated += 1;
            }
            tx.execute("UPDATE question_banks SET updated_at = datetime('now') WHERE id = ?1", [bank_id])
                .map_err(|error| error.to_string())?;
            tx.execute("INSERT INTO operation_logs (action, detail) VALUES ('补入批改页', ?1)",
                [format!("已更新 {} 道题的答案", report.updated)]).map_err(|error| error.to_string())?;
        }
        Ok(report)
    })
}

// ── 导入入口 ──────────────────────────────────────────────────────────────────

const INSERT_QUESTION_SQL: &str = "INSERT INTO questions \
     (bank_id, type, content, code, options, answer, analysis, sub_questions, \
      points, source_qid, source_meta, tags, grading_mode, rubric, \
      created_at, updated_at) \
   VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, \
           datetime('now'), datetime('now'))";

fn json_text(value: &Option<serde_json::Value>) -> Option<String> {
    value.as_ref().map(|v| serde_json::to_string(v).unwrap_or_default())
}

/// 完整导入管线：解析两页 → 合并 → 建题库 → 事务写入。
///
/// `ans_html` 为 `None` 时允许导入（全部题目以待补答案入库），
/// 以便用户先攒题库、后补答案。
pub fn import_chaoxing_htm(
    store: &DatabaseStore,
    bank_name: &str,
    work_html: &str,
    ans_html: Option<&str>,
    subject: Option<String>,
    chapter: Option<String>,
) -> Result<ChaoxingImportStats, String> {
    let (subject, chapter) = normalize_bank_category(subject, chapter)?;
    let mut parsed = parse_work_html(work_html)?;
    parsed.sort_by_key(|q| q.number);

    let answers = match ans_html {
        Some(html) if !html.trim().is_empty() => parse_answer_entries(html)?,
        _ => HashMap::new(),
    };

    let (mut inputs, answered, mut warnings) = merge_questions(parsed, &answers);
    let pending_answer = inputs.len() - answered;

    let (bank_id, inserted) = store.with_transaction(|tx| {
        tx.execute(
            "INSERT INTO question_banks (name, description, subject, chapter, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, datetime('now'), datetime('now'))",
            params![bank_name, "学习通作业导入", subject, chapter],
        )
        .map_err(|e| format!("创建题库失败: {e}"))?;
        let bank_id = tx.last_insert_rowid();
        let mut count = 0usize;
        {
            let mut stmt = tx
                .prepare(INSERT_QUESTION_SQL)
                .map_err(|e| format!("准备题目写入失败: {e}"))?;
            for q in &mut inputs {
                images::persist(tx, q)?;
                stmt.execute(params![
                    bank_id,
                    q.r#type.as_str(),
                    q.content.as_str(),
                    q.code.as_deref(),
                    json_text(&q.options),
                    q.answer.as_str(),
                    q.analysis.as_deref(),
                    json_text(&q.sub_questions),
                    q.points,
                    q.source_qid.as_deref(),
                    json_text(&q.source_meta),
                    json_text(&q.tags),
                    q.grading_mode.as_deref(),
                    q.rubric.as_deref(),
                ])
                .map_err(|e| format!("写入题目失败: {e}"))?;
                count += 1;
            }
        }
        add_operation_log(
            tx,
            "学习通导入",
            format!("题库「{bank_name}」导入 {count} 题（待补答案 {pending_answer}）"),
        )?;
        Ok::<(i64, usize), String>((bank_id, count))
    })?;

    warnings.truncate(20);
    Ok(ChaoxingImportStats {
        bank_id,
        parsed: inserted,
        answered,
        pending_answer,
        warnings,
    })
}

/// 供既有导入入口复用的轻量统计（与 `ImportResult` 对齐）。
pub fn to_import_result(stats: &ChaoxingImportStats) -> ImportResult {
    ImportResult {
        success: stats.parsed,
        failed: stats.pending_answer,
        errors: Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE_WORK: &str = r#"
    <div class="padBom50 questionLi fontLabel singleQuesId" typename=单选题 id=question1001 data=1001>
      <h3 class="mark_name">1. <span class=colorShallow>(单选题)</span>
        设A是<img style=x data=%224%5C%5Ctimes3%22 src=data:image/png;base64,AAA class=ans-latex-moudle data-original=https://x/a.png>矩阵，
        B是<img style=x data=%223%5C%5Ctimes2%22 src=data:image/png;base64,BBB class=ans-latex-moudle>矩阵。哪项正确?（&nbsp;&nbsp;）
      </h3>
      <div class="stem_answer qtDetail">
        <div class="clearfix answerBg" qid=1001 qtype=0 aria-label="A 数据选择">
          <span aria-hidden=true data=A class="choice1001 num_option">A</span>
          <p class="fl answer_p">数据</p>
        </div>
        <div class="clearfix answerBg" qid=1001 qtype=0 aria-label="B 信息组织">
          <span aria-hidden=true data=B class="choice1001 num_option">B</span>
          <p class="fl answer_p">信息</p>
        </div>
      </div>
    </div>
    <div class="padBom50 questionLi" typename=填空题 id=question1002 data=1002>
      <h3 class="mark_name">2. <span class=colorShallow>(填空题)</span>
        这体现了数据的 ____特性。
      </h3>
      <div class="stem_answer"><span class="tiankong fl">第1空</span></div>
    </div>
    <div class="padBom50 questionLi" typename=判断题 id=question1003 data=1003>
      <h3 class="mark_name">3. <span class=colorShallow>(判断题)</span> 栈是后进先出结构。</h3>
    </div>
    "#;

    const SAMPLE_ANSWER: &str = r#"
    <div class="marBom60 questionLi" id=question1001 data=1001>
      <span class="colorDeep"><i>我的答案:</i><span class=stuAnswerContent>A</span></span>
      <span class="colorGreen"><i>正确答案:</i><span class="rightAnswerContent workTextWrap">B</span></span>
    </div>
    <div class="marBom60 questionLi" id=question1002 data=1002>
      <span class="colorGreen"><i>正确答案:</i><span class="rightAnswerContent workTextWrap">多样性</span></span>
    </div>
    "#;

    #[test]
    fn parses_work_page_with_latex_options_and_blanks() {
        let result = parse_work_html(SAMPLE_WORK).expect("应能解析作答页");
        assert_eq!(result.len(), 3);
        assert_eq!(result[0].r#type, "single");
        assert_eq!(result[0].source_qid, "1001");
        assert!(result[0].content.contains("$4\\times3$"), "公式应还原: {}", result[0].content);
        assert!(result[0].content.contains("$3\\times2$"));
        let options = result[0].options.as_ref().and_then(|v| v.as_array()).expect("应有选项");
        assert_eq!(options.len(), 2);
        assert_eq!(options[0]["id"], "A");
        assert_eq!(result[1].r#type, "fill");
        assert_eq!(result[1].blanks, 1);
        assert_eq!(result[2].r#type, "boolean");
    }

    #[test]
    fn parses_answer_page_by_qid() {
        let answers = parse_answer_html(SAMPLE_ANSWER).expect("应能解析答案页");
        assert_eq!(answers.get("1001").map(String::as_str), Some("B"));
        assert_eq!(answers.get("1002").map(String::as_str), Some("多样性"));
    }

    #[test]
    fn uses_visible_option_labels_and_verifies_the_answer_text() {
        let work = SAMPLE_WORK.replace(
            r#"data=B class="choice1001 num_option">B</span>"#,
            r#"data=A class="choice1001 num_option">B</span>"#,
        );
        let answer = SAMPLE_ANSWER.replace(
            "<div class=\"marBom60 questionLi\" id=question1001 data=1001>",
            r#"<div class="marBom60 questionLi" id=question1001 data=1001>
              <ul class=mark_letter><li>A. 信息</li><li>B. 数据</li></ul>"#,
        );
        let questions = parse_work_html(&work).unwrap();
        let options = questions[0].options.as_ref().unwrap().as_array().unwrap();
        assert_eq!(options[1], serde_json::json!({ "id": "B", "text": "信息" }));
        let answers = parse_answer_entries(&answer).unwrap();
        let (merged, _, _) = merge_questions(questions, &answers);
        assert_eq!(merged[0].answer, "A");
    }

    #[test]
    fn imports_numbered_fill_choices_and_full_response_questions() {
        let page = r#"
        <div id=question42 class=questionLi typename=填空题>
          <h3 class=mark_name>1. <span class=colorShallow>(填空题)</span> 使用 train_test_split 得到 _____。</h3>
          <div class=stem_answer><textarea></textarea></div>
        </div>
        <div id=question43 class=questionLi typename=计算题>
          <h3 class=mark_name>2. <span class=colorShallow>(计算题)</span> 计算结果。</h3>
        </div>
        <div id=question44 class=questionLi typename=编程题>
          <h3 class=mark_name>3. <span class=colorShallow>(编程题)</span> 给出代码。<pre>if value &gt; 0:
    print(value)</pre></h3>
        </div>
        "#;
        let keys = r#"
        <div id=question42 class=questionLi><dd class=rightAnswerContent>(1) 30</dd></div>
        "#;
        let parsed = parse_work_html(page).unwrap();
        assert_eq!(parsed.len(), 3);
        assert_eq!(parsed[0].blanks, 1);
        assert_eq!(parsed[1].r#type, "short");
        assert_eq!(parsed[2].r#type, "coding");
        assert!(parsed[2].content.contains("if value > 0:\n    print(value)"));
        let (merged, _, _) = merge_questions(parsed, &parse_answer_entries(keys).unwrap());
        assert_eq!(merged[0].answer, "30");
    }

    #[test]
    fn answer_page_missing_answer_does_not_steal_next_question() {
        // 1001 缺 rightAnswerContent：旧实现（跨块懒惰匹配）会把 1002 的
        // 答案吞给 1001 造成错位；分块后 1001 跳过、1002 正常归位。
        const PARTIAL_ANSWER: &str = r#"
        <div class="marBom60 questionLi" id=question1001 data=1001>
          <span class="colorDeep"><i>我的答案:</i><span class=stuAnswerContent>A</span></span>
        </div>
        <div class="marBom60 questionLi" id=question1002 data=1002>
          <span class="colorGreen"><i>正确答案:</i><span class="rightAnswerContent workTextWrap">多样性</span></span>
        </div>
        "#;
        let answers = parse_answer_html(PARTIAL_ANSWER).expect("应能解析答案页");
        assert!(!answers.contains_key("1001"), "缺答案块不应写入 map");
        assert_eq!(answers.get("1002").map(String::as_str), Some("多样性"));
    }

    #[test]
    fn merge_fills_answers_and_flags_pending() {
        let parsed = parse_work_html(SAMPLE_WORK).expect("应能解析作答页");
        let answers = parse_answer_entries(SAMPLE_ANSWER).expect("应能解析答案页");
        let (inputs, answered, warnings) = merge_questions(parsed, &answers);

        assert_eq!(inputs.len(), 3);
        assert_eq!(answered, 2);
        assert_eq!(inputs[0].answer, "B");
        assert_eq!(inputs[1].answer, "多样性");
        assert_eq!(inputs[2].answer, "", "缺答案题应入库为空串");
        assert_eq!(warnings.len(), 1);
        assert!(warnings[0].contains("第 3 题"));
        let meta = inputs[2].source_meta.as_ref().expect("应有来源元数据");
        assert_eq!(meta["pending_answer"], serde_json::json!(true));
    }
}

