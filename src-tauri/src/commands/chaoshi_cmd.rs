//! 学习通作业 htm 导入命令。

use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

use crate::error::AppError;
use crate::services::chaoshi_import::{self, ChaoxingImportStats};

use super::open_store;

/// 弹出文件选择框选取学习通导出的 .htm/.html 页面。
#[tauri::command(rename_all = "camelCase")]
#[tracing::instrument(skip(window), err)]
pub fn chaoshi_select_file(window: tauri::WebviewWindow) -> Result<Option<String>, AppError> {
    let file_path = window
        .dialog()
        .file()
        .add_filter("学习通导出页面", &["htm", "html", "json"])
        .blocking_pick_file();

    Ok(file_path.map(|path| path.to_string()))
}

/// 导入学习通「作业作答页」与可选「答案页」HTML。
///
/// - `bank_name`：新题库名称（每次导入独立建库，便于按作业归档）；
/// - `work_html`：SingleFile 导出的作答页 HTML 全文；
/// - `ans_html`：批改页 HTML 或参考答案 JSON（可选；缺省时全部题目
///   以"待补答案"入库）。
#[tauri::command(rename_all = "camelCase")]
#[tracing::instrument(skip(app, work_html, ans_html), err)]
pub fn chaoshi_import_htm(
    app: AppHandle,
    bank_name: String,
    work_html: String,
    ans_html: Option<String>,
    subject: Option<String>,
    chapter: Option<String>,
) -> Result<ChaoxingImportStats, AppError> {
    let store = open_store(&app)?;
    let bank_name = bank_name.trim().to_string();
    if bank_name.is_empty() {
        return Err(AppError::Config("题库名称不能为空".into()));
    }
    Ok(chaoshi_import::import_chaoxing_htm(
        &store,
        &bank_name,
        &work_html,
        ans_html.as_deref(),
        subject,
        chapter,
    )?)
}

#[tauri::command(rename_all = "camelCase")]
pub fn chaoshi_supplement_answers(
    app: AppHandle,
    bank_id: i64,
    contents: String,
    selected: Option<Vec<chaoshi_import::AnswerChange>>,
) -> Result<chaoshi_import::AnswerSupplement, AppError> {
    Ok(chaoshi_import::supplement_answers(&open_store(&app)?, bank_id, &contents, selected)?)
}
