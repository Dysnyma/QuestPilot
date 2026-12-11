use tauri::AppHandle;

use crate::database;
use crate::error::AppError;
use crate::services::question_bank_service::QuestionBankService;

use super::open_store;

#[tauri::command(rename_all = "camelCase")]
#[tracing::instrument(skip(app), err)]
pub fn question_bank_create(
    app: AppHandle,
    data: database::CreateQuestionBankInput,
) -> Result<database::QuestionBank, AppError> {
    QuestionBankService::new(open_store(&app)?).create(data)
}

#[tauri::command(rename_all = "camelCase")]
#[tracing::instrument(skip(app), err)]
pub fn question_bank_get_all(app: AppHandle) -> Result<Vec<database::QuestionBank>, AppError> {
    QuestionBankService::new(open_store(&app)?).list_all()
}

#[tauri::command(rename_all = "camelCase")]
#[tracing::instrument(skip(app), err)]
pub fn question_bank_get_by_id(
    app: AppHandle,
    id: i64,
) -> Result<Option<database::QuestionBank>, AppError> {
    QuestionBankService::new(open_store(&app)?).get_by_id(id)
}

#[tauri::command(rename_all = "camelCase")]
#[tracing::instrument(skip(app), err)]
pub fn question_bank_update(
    app: AppHandle,
    id: i64,
    data: database::CreateQuestionBankInput,
) -> Result<Option<database::QuestionBank>, AppError> {
    QuestionBankService::new(open_store(&app)?).update(id, data)
}

#[tauri::command(rename_all = "camelCase")]
#[tracing::instrument(skip(app), err)]
pub fn question_bank_delete(app: AppHandle, id: i64) -> Result<(), AppError> {
    QuestionBankService::new(open_store(&app)?).delete(id)
}

#[tauri::command]
pub fn question_bank_get_subjects(app: AppHandle) -> Result<Vec<String>, AppError> {
    Ok(database::QuestionBankRepository::new(open_store(&app)?).list_subjects()?)
}

#[tauri::command]
pub fn question_bank_create_subject(app: AppHandle, name: String) -> Result<(), AppError> {
    Ok(database::QuestionBankRepository::new(open_store(&app)?).create_subject(name)?)
}

#[tauri::command(rename_all = "camelCase")]
pub fn question_bank_rename_subject(app: AppHandle, current_name: String, name: String) -> Result<(), AppError> {
    Ok(database::QuestionBankRepository::new(open_store(&app)?).rename_subject(&current_name, name)?)
}
