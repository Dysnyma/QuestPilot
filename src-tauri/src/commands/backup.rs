use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::{AppHandle, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

use crate::database::backup::{self, BackupSummary};
use crate::database::backup_progress::{PendingPracticeRestore, PracticeProgress};
use crate::error::AppError;

#[tauri::command]
pub async fn backup_learning_data(
    app: AppHandle, window: WebviewWindow, progress: PracticeProgress,
) -> Result<Option<BackupSummary>, AppError> {
    let Some(file) = window.dialog().file().add_filter("QuestPilot 学习备份", &["qpbackup"])
        .set_file_name("QuestPilot-学习备份.qpbackup").blocking_save_file() else { return Ok(None); };
    let mut path = file.into_path().map_err(|error| error.to_string())?;
    if path.extension().is_none() {
        path.set_extension("qpbackup");
    }
    tauri::async_runtime::spawn_blocking(move || {
        super::open_store(&app)?;
        Ok(Some(backup::export_learning_backup_with_progress(&super::database_path(&app)?, &path, Some(progress))?))
    }).await.map_err(|error| AppError::Database(error.to_string()))?
}

#[derive(Default)]
pub struct LearningBackupPreviews(Mutex<PreviewCache>);

#[derive(Default)]
struct PreviewCache {
    next_id: u64,
    latest: Option<(u64, Arc<tempfile::NamedTempFile>)>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LearningBackupPreview {
    preview_id: u64,
    file_name: String,
    summary: BackupSummary,
    blocked_reason: Option<String>,
}

#[tauri::command]
pub async fn preview_learning_backup(
    app: AppHandle, window: WebviewWindow, previews: State<'_, LearningBackupPreviews>,
) -> Result<Option<LearningBackupPreview>, AppError> {
    let Some(file) = window.dialog().file().add_filter("QuestPilot 学习备份", &["qpbackup"])
        .blocking_pick_file() else { return Ok(None); };
    let path = file.into_path().map_err(|error| error.to_string())?;
    let file_name = path.file_name().ok_or("备份文件名无效")?.to_string_lossy().into_owned();
    let (staged, summary, blocked_reason) = tauri::async_runtime::spawn_blocking(move || {
        super::open_store(&app)?;
        let staged = tempfile::NamedTempFile::new().map_err(|error| error.to_string())?;
        std::fs::copy(path, staged.path()).map_err(|error| format!("读取备份失败：{error}"))?;
        let (summary, blocked_reason) = backup::preview_learning_backup(&super::database_path(&app)?, staged.path())?;
        Ok::<_, AppError>((staged, summary, blocked_reason))
    }).await.map_err(|error| AppError::Database(error.to_string()))??;
    let mut cache = previews.0.lock().map_err(|_| "无法保存备份预览")?;
    cache.next_id += 1;
    let preview_id = cache.next_id;
    cache.latest = Some((preview_id, Arc::new(staged)));
    Ok(Some(LearningBackupPreview { preview_id, file_name, summary, blocked_reason }))
}

#[tauri::command]
pub async fn restore_learning_data(
    app: AppHandle, previews: State<'_, LearningBackupPreviews>, preview_id: u64,
) -> Result<BackupSummary, AppError> {
    let staged = previews.0.lock().map_err(|_| "无法读取备份预览")?.latest.as_ref()
        .filter(|(id, _)| *id == preview_id).map(|(_, path)| Arc::clone(path))
        .ok_or("备份预览已失效，请重新选择文件")?;
    tauri::async_runtime::spawn_blocking(move || {
        Ok(backup::restore_learning_backup(&super::database_path(&app)?, staged.path())?)
    }).await.map_err(|error| AppError::Database(error.to_string()))?
}

#[tauri::command]
pub fn discard_learning_backup_preview(previews: State<'_, LearningBackupPreviews>, preview_id: u64) {
    if let Ok(mut cache) = previews.0.lock() {
        if cache.latest.as_ref().is_some_and(|(id, _)| *id == preview_id) {
            cache.latest = None;
        }
    }
}

#[tauri::command]
pub fn get_pending_practice_restore(app: AppHandle) -> Result<Option<PendingPracticeRestore>, AppError> {
    Ok(backup::pending_practice_restore(&super::database_path(&app)?)?)
}

#[tauri::command]
pub fn acknowledge_practice_restore(app: AppHandle, receipt: String) -> Result<(), AppError> {
    Ok(backup::acknowledge_practice_restore(&super::database_path(&app)?, &receipt)?)
}
