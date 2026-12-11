//! AI 批改与代码运行命令。

use serde_json::json;
use tauri::AppHandle;

use crate::ai;
use crate::error::AppError;
use crate::services::grading_service::{self, RunResult};
use crate::services::settings_service::SettingsService;

use super::{ai_config_from_database, open_store};

/// AI 批改一道主观题（简答/编程评阅模式）。
///
/// 返回结构化 JSON：verdict / totalScore / subScores / strengths / problems / advice。
/// 批改结果当前仅返回给前端展示；持久化到 `answer_attempts` 由练习引擎接入。
#[tauri::command(rename_all = "camelCase")]
#[tracing::instrument(skip(app, student_answer), err)]
pub async fn grading_grade_question(
    app: AppHandle,
    question_id: i64,
    student_answer: String,
) -> Result<serde_json::Value, AppError> {
    if student_answer.trim().is_empty() {
        return Err(AppError::Config("学生作答不能为空".into()));
    }

    // Phase 1：同步读取题目与 AI 配置，Service 在语句末析构（!Send 不跨越 await）
    let store = open_store(&app)?;
    let question = crate::database::repositories::question_repo::QuestionRepository::new(store)
        .find_by_id(question_id)?
        .ok_or_else(|| AppError::Config("题目不存在".into()))?;
    let config = ai_config_from_database(SettingsService::new(open_store(&app)?).get_api_config()?);

    let question_json = serde_json::to_value(&question)
        .map_err(|e| AppError::Database(format!("题目序列化失败: {e}")))?;
    let prompt = grading_service::build_grading_prompt(&question_json, &student_answer);

    // Phase 2：异步 AI 调用（无 !Send 类型存活）
    let graded = grading_service::grade_with_ai(&config, &prompt)
        .await
        .map_err(AppError::Ai)?;

    Ok(json!({
        "questionId": question_id,
        "questionType": question.r#type,
        "grading": graded,
    }))
}

/// 本地运行学生代码（当前支持 Python），带 15 秒超时保护。
///
/// 返回 stdout/stderr/exitCode/durationMs/timedOut，供"实际运行验证"型批改使用。
#[tauri::command(rename_all = "camelCase")]
#[tracing::instrument(skip(code), err)]
pub async fn grading_run_code(
    code: String,
    language: String,
) -> Result<RunResult, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        grading_service::run_code_blocking(&code, &language)
    })
    .await
    .map_err(|e| AppError::Database(format!("运行任务失败: {e}")))?
    .map_err(AppError::from)
}

/// 将运行结果交给 AI 对照题目要求评阅（编程题 ai_run 模式的第二步）。
#[tauri::command(rename_all = "camelCase")]
#[tracing::instrument(skip(app, student_answer), err)]
pub async fn grading_grade_coding(
    app: AppHandle,
    question_id: i64,
    student_answer: String,
    run_result: RunResult,
) -> Result<serde_json::Value, AppError> {
    if student_answer.trim().is_empty() {
        return Err(AppError::Config("学生代码不能为空".into()));
    }

    let store = open_store(&app)?;
    let question = crate::database::repositories::question_repo::QuestionRepository::new(store)
        .find_by_id(question_id)?
        .ok_or_else(|| AppError::Config("题目不存在".into()))?;
    let config = ai_config_from_database(SettingsService::new(open_store(&app)?).get_api_config()?);

    let question_json = serde_json::to_value(&question)
        .map_err(|e| AppError::Database(format!("题目序列化失败: {e}")))?;
    let mut prompt = grading_service::build_grading_prompt(&question_json, &student_answer);
    prompt.push_str(&format!(
        "\n\n【实际运行结果】\nstdout:\n{}\nstderr:\n{}\nexitCode: {:?}（timedOut: {}）",
        run_result.stdout, run_result.stderr, run_result.exit_code, run_result.timed_out
    ));

    let graded = ai::chat_with_ai(&config, vec![ai::AiMessage {
        role: "user".to_string(),
        content: prompt,
    }], None)
    .await
    .map_err(AppError::Ai)?;

    Ok(json!({
        "questionId": question_id,
        "questionType": question.r#type,
        "run": run_result,
        "grading": graded,
    }))
}
