//! AI 批改服务：主观题（简答/编程）评阅与编程题本地运行验证。
//!
//! 评阅走 `ai.rs` 的 provider 网关（`expect_json = true`，响应自动解析为 JSON）；
//! 输出契约（见 `GRADING_SYSTEM_PROMPT`）与既有《批改报告》风格对齐：
//! 分小问得分 + 判断依据 + 改进建议。

use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::ai::{self, AiConfig, AiRequest};

const GRADING_SYSTEM_PROMPT: &str = "你是一位严格但友善的阅卷老师。请根据题目、评分标准（rubric）和参考答案批改学生作答。\
你必须只输出一个 JSON 对象，不要输出任何其他文字。JSON 结构如下：\n\
{\n\
  \"verdict\": \"correct\" | \"partial\" | \"wrong\",\n\
  \"totalScore\": 数字（按 rubric 满分折算，未给 rubric 时按 0-10 分制）,\n\
  \"subScores\": [{\"no\": 小问题号, \"score\": 得分, \"max\": 满分, \"comment\": \"该小问的判断依据（引用参考答案关键点，指出学生答案的对与漏）\"}],\n\
  \"strengths\": [\"学生做对的要点\"],\n\
  \"problems\": [\"学生答错或遗漏的要点\"],\n\
  \"advice\": \"针对薄弱点的具体改进建议（可含速判口诀）\"\n\
}\n\
评分要求：严格按 rubric 的要点给分，要点覆盖按比例给部分分；学生答案与参考答案表述不同但语义一致应给分；\
comment 必须具体引用学生答案中的关键句，不得空泛。";

const GRADING_MAX_TOKENS: u32 = 2048;
const RUN_TIMEOUT_MS: u64 = 15_000;

/// 构造批改请求（JSON 输出，温度调低保证评分稳定）。
pub fn build_grading_request(config: &AiConfig, user_prompt: &str) -> Result<AiRequest, String> {
    let body = json!({
        "model": ai::default_model(config.model_id.as_str()),
        "messages": [
            { "role": "system", "content": GRADING_SYSTEM_PROMPT },
            { "role": "user", "content": user_prompt }
        ],
        "temperature": 0.2,
        "max_tokens": GRADING_MAX_TOKENS,
    });

    ai::build_provider_request(config, body, true)
}

/// 调用 AI 完成一次批改（返回解析后的 JSON：verdict/subScores/advice 等）。
pub async fn grade_with_ai(config: &AiConfig, user_prompt: &str) -> Result<serde_json::Value, String> {
    let request = build_grading_request(config, user_prompt)?;
    ai::send_request(&request).await
}

/// 由题目与学生作答构造批改 prompt。
///
/// `question` 为 `questions` 表的 JSON 视图（content/code/answer/analysis/
/// subQuestions/rubric/points），由命令层从数据库读取后传入，
/// 保持本函数纯函数化以便单测。
pub fn build_grading_prompt(question: &serde_json::Value, student_answer: &str) -> String {
    let content = question
        .get("content")
        .and_then(serde_json::Value::as_str)
        .unwrap_or("");
    let code = question.get("code").and_then(serde_json::Value::as_str).unwrap_or("");
    let answer = question.get("answer").and_then(serde_json::Value::as_str).unwrap_or("");
    let analysis = question.get("analysis").and_then(serde_json::Value::as_str).unwrap_or("");
    let rubric = question.get("rubric").and_then(serde_json::Value::as_str).unwrap_or("");
    let points = question
        .get("points")
        .and_then(serde_json::Value::as_f64)
        .map(|v| v.to_string())
        .unwrap_or_default();
    let sub_questions = question.get("subQuestions").cloned().unwrap_or(serde_json::Value::Null);

    let mut sections = Vec::new();
    sections.push(format!("【题目】\n{content}"));
    if !code.trim().is_empty() {
        sections.push(format!("【题目代码】\n{code}"));
    }
    if !points.is_empty() {
        sections.push(format!("【本题满分】{points}"));
    }
    if sub_questions.is_array() && !sub_questions.as_array().expect("已判断为数组").is_empty() {
        sections.push(format!("【小问结构】\n{sub_questions}"));
    }
    if !rubric.trim().is_empty() {
        sections.push(format!("【评分标准 rubric】\n{rubric}"));
    }
    if !answer.trim().is_empty() {
        sections.push(format!("【参考答案】\n{answer}"));
    }
    if !analysis.trim().is_empty() {
        sections.push(format!("【解析参考】\n{analysis}"));
    }
    sections.push(format!("【学生作答】\n{}", student_answer.trim()));

    sections.join("\n\n")
}

// ── 编程题本地运行 ────────────────────────────────────────────────────────────

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunResult {
    pub stdout: String,
    pub stderr: String,
    pub exit_code: Option<i32>,
    pub duration_ms: u64,
    pub timed_out: bool,
}

/// 在隔离临时目录以子进程运行学生代码（当前支持 Python）。
///
/// 超时 `RUN_TIMEOUT_MS` 后强杀进程；运行目录用后即删。
pub fn run_code_blocking(code: &str, language: &str) -> Result<RunResult, String> {
    if !matches!(language.trim().to_lowercase().as_str(), "python" | "python3" | "py") {
        return Err(format!("暂不支持的运行语言: {language}（当前支持 python）"));
    }

    let dir = std::env::temp_dir().join(format!(
        "quiz_run_{}_{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.subsec_nanos())
            .unwrap_or(0)
    ));
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建临时运行目录失败: {e}"))?;

    let script_path = dir.join("main.py");
    std::fs::write(&script_path, code).map_err(|e| format!("写入临时脚本失败: {e}"))?;

    let started = std::time::Instant::now();
    let program = ["python", "py"]
        .iter()
        .find(|candidate| {
            std::process::Command::new(candidate)
                .arg("--version")
                .output()
                .is_ok()
        })
        .copied()
        .ok_or_else(|| "未找到 Python 解释器（请确认 python 或 py 在 PATH 中）".to_string())?;

    let mut child = std::process::Command::new(program)
        .arg(&script_path)
        .current_dir(&dir)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .map_err(|e| format!("启动 Python 失败: {e}"))?;

    // spawn 成功后立即接管两个管道并各起一个读线程：
    // try_wait 轮询期间若无人读管道，子进程输出超过管道缓冲（~64KB）会
    // 阻塞其写端，导致本该正常结束的程序被误判为超时。读线程在 EOF
    // （含 kill 触发的 EOF）自然退出，主线程结束后 join 取回输出。
    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();
    let stdout_reader = stdout_pipe.map(|mut pipe| {
        std::thread::spawn(move || {
            use std::io::Read;
            let mut buf = String::new();
            let _ = pipe.read_to_string(&mut buf);
            buf
        })
    });
    let stderr_reader = stderr_pipe.map(|mut pipe| {
        std::thread::spawn(move || {
            use std::io::Read;
            let mut buf = String::new();
            let _ = pipe.read_to_string(&mut buf);
            buf
        })
    });

    let mut timed_out = false;
    let deadline = started + std::time::Duration::from_millis(RUN_TIMEOUT_MS);
    let exit_code = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status.code(),
            Ok(None) => {
                if std::time::Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    timed_out = true;
                    break None;
                }
                std::thread::sleep(std::time::Duration::from_millis(100));
            }
            Err(e) => {
                let _ = std::fs::remove_dir_all(&dir);
                return Err(format!("等待进程失败: {e}"));
            }
        }
    };

    let stdout = stdout_reader
        .and_then(|handle| handle.join().ok())
        .unwrap_or_default();
    let stderr = stderr_reader
        .and_then(|handle| handle.join().ok())
        .unwrap_or_default();

    let duration_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
    let _ = std::fs::remove_dir_all(&dir);

    Ok(RunResult {
        stdout,
        stderr,
        exit_code,
        duration_ms,
        timed_out,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn grading_prompt_includes_all_sections() {
        let question = json!({
            "content": "说明 DIKW 各层含义并举例。",
            "code": null,
            "answer": "数据→信息→知识→智慧",
            "analysis": "课件第 9 页",
            "rubric": "每层 2 分：定义 1 分、举例 1 分",
            "points": 8.0,
            "subQuestions": [
                { "no": 1, "prompt": "定义", "points": 1 },
                { "no": 2, "prompt": "举例", "points": 1 }
            ]
        });
        let prompt = build_grading_prompt(&question, "  学生答案全文  ");
        assert!(prompt.contains("【题目】"));
        assert!(prompt.contains("DIKW"));
        assert!(prompt.contains("【本题满分】8"));
        assert!(prompt.contains("【评分标准 rubric】"));
        assert!(prompt.contains("每层 2 分"));
        assert!(prompt.contains("【参考答案】"));
        assert!(prompt.contains("【小问结构】"));
        assert!(prompt.contains("学生答案全文"), "学生作答应 trim 后原样进入");
        assert!(!prompt.contains("【题目代码】"), "空代码块不应出现");
    }

    #[test]
    fn grading_prompt_skips_empty_sections() {
        let question = json!({ "content": "简述栈的特点。", "answer": "", "rubric": "" });
        let prompt = build_grading_prompt(&question, "后进先出");
        assert!(!prompt.contains("【参考答案】"));
        assert!(!prompt.contains("【评分标准 rubric】"));
        assert!(prompt.contains("【学生作答】"));
    }

    #[test]
    fn run_code_rejects_unsupported_language() {
        let error = run_code_blocking("print(1)", "java").unwrap_err();
        assert!(error.contains("暂不支持"));
    }

    #[test]
    fn run_code_executes_python() {
        let result = run_code_blocking("print('A|72'.strip())", "python").expect("应能运行");
        assert!(!result.timed_out);
        assert!(result.stdout.trim().contains("A|72"), "stdout: {}", result.stdout);
    }

    #[test]
    fn run_code_reports_stderr_and_exit_code() {
        let result =
            run_code_blocking("raise SystemExit(3)", "python").expect("应能运行");
        assert_eq!(result.exit_code, Some(3));
    }
}
