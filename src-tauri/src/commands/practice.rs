use tauri::AppHandle;

use crate::database::{self, repositories::practice_repo::LearningHistoryScope};
use crate::error::AppError;
use crate::services::practice_service::PracticeService;

use super::open_store;

#[tauri::command(rename_all = "camelCase")]
#[tracing::instrument(skip(app), err)]
pub fn practice_save_record(
    app: AppHandle,
    record: database::PracticeRecordInput,
) -> Result<serde_json::Value, AppError> {
    PracticeService::new(open_store(&app)?).save_record(record)?;
    Ok(serde_json::json!({ "success": true }))
}

#[tauri::command(rename_all = "camelCase")]
#[tracing::instrument(skip(app), err)]
pub fn practice_get_records(
    app: AppHandle,
    bank_id: i64,
    limit: Option<u32>,
) -> Result<Vec<database::PracticeRecord>, AppError> {
    Ok(PracticeService::new(open_store(&app)?).get_records(bank_id, limit)?)
}

#[tauri::command(rename_all = "camelCase")]
#[tracing::instrument(skip(app), err)]
pub fn practice_get_all_stats(app: AppHandle) -> Result<Vec<database::PracticeStats>, AppError> {
    Ok(PracticeService::new(open_store(&app)?).get_all_stats()?)
}


#[tauri::command(rename_all = "camelCase")]
pub fn practice_save_attempt(app: AppHandle, attempt: database::PracticeAttemptInput) -> Result<(), AppError> {
    Ok(database::PracticeRepository::new(open_store(&app)?).save_attempt(attempt)?)
}

#[tauri::command(rename_all = "camelCase")]
pub fn practice_get_attempt_history(app: AppHandle, bank_id: i64, page: u32) -> Result<database::PracticeHistory, AppError> {
    Ok(database::PracticeRepository::new(open_store(&app)?).attempt_history(bank_id, page)?)
}

#[tauri::command(rename_all = "camelCase")]
pub fn practice_delete_attempt(app: AppHandle, bank_id: i64, session_id: i64) -> Result<(), AppError> {
    Ok(database::PracticeRepository::new(open_store(&app)?).delete_attempt(bank_id, session_id)?)
}

#[tauri::command(rename_all = "camelCase")]
pub fn practice_get_attempt_detail(app: AppHandle, bank_id: i64, session_id: i64) -> Result<Vec<database::PracticeAttemptQuestion>, AppError> {
    Ok(database::PracticeRepository::new(open_store(&app)?).attempt_detail(bank_id, session_id)?)
}

#[tauri::command(rename_all = "camelCase")]
pub fn practice_get_attempt_review(app: AppHandle, session_id: i64) -> Result<Option<database::PracticeAttemptReview>, AppError> {
    Ok(database::PracticeRepository::new(open_store(&app)?).attempt_review(session_id)?)
}

#[tauri::command(rename_all = "camelCase")]
pub fn practice_get_self_assessments(app: AppHandle, attempt_key: String) -> Result<Vec<database::SelfAssessment>, AppError> {
    Ok(database::PracticeRepository::new(open_store(&app)?).self_assessments(&attempt_key)?)
}

#[tauri::command(rename_all = "camelCase")]
pub fn practice_save_self_assessment(app: AppHandle, attempt_key: String, input: database::SelfAssessment) -> Result<(), AppError> {
    Ok(database::PracticeRepository::new(open_store(&app)?).save_self_assessment(&attempt_key, input)?)
}

#[tauri::command]
pub async fn practice_clear_learning_history(app: AppHandle, scope: LearningHistoryScope) -> Result<(), AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        Ok(database::PracticeRepository::new(open_store(&app)?).clear_learning_history(scope)?)
    }).await.map_err(|error| AppError::Database(error.to_string()))?
}

#[tauri::command]
pub fn practice_get_exam_templates(app: AppHandle) -> Result<Vec<database::ExamTemplate>, AppError> {
    Ok(database::PracticeRepository::new(open_store(&app)?).exam_templates()?)
}

#[tauri::command]
pub fn practice_save_exam_templates(app: AppHandle, templates: Vec<database::ExamTemplate>) -> Result<(), AppError> {
    Ok(database::PracticeRepository::new(open_store(&app)?).save_exam_templates(templates)?)
}
