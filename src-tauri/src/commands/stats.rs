use std::collections::VecDeque;
use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::{AppHandle, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

use crate::database;
use crate::database::learning_report::{
    self, LearningReportKind, LearningReportSummary, PreparedLearningReport,
};
use crate::error::AppError;
use crate::services::stats_service::StatsService;

use super::open_store;

#[tauri::command(rename_all = "camelCase")]
#[tracing::instrument(skip(app), err)]
pub fn stats_get_dashboard(app: AppHandle) -> Result<database::DashboardStats, AppError> {
    StatsService::new(open_store(&app)?).get_dashboard()
}

#[tauri::command(rename_all = "camelCase")]
#[tracing::instrument(skip(app), err)]
pub fn stats_get_operation_logs(
    app: AppHandle,
    limit: Option<u32>,
) -> Result<Vec<database::OperationLog>, AppError> {
    StatsService::new(open_store(&app)?).get_operation_logs(limit)
}

#[tauri::command(rename_all = "camelCase")]
#[tracing::instrument(skip(app), err)]
pub fn stats_get_type_distribution(
    app: AppHandle,
    bank_id: Option<i64>,
) -> Result<Vec<database::TypeDistribution>, AppError> {
    StatsService::new(open_store(&app)?).get_type_distribution(bank_id)
}

#[tauri::command]
pub async fn stats_get_today_review(
    app: AppHandle,
) -> Result<Vec<database::today_review::TodayReviewItem>, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        Ok(database::today_review::get_today_review(&open_store(&app)?)?)
    })
    .await
    .map_err(|error| AppError::Database(error.to_string()))?
}

#[tauri::command]
pub async fn stats_get_marked_questions(
    app: AppHandle,
    drafts: Vec<(String, i64)>,
) -> Result<Vec<database::marked_questions::MarkedQuestion>, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        Ok(database::marked_questions::read(&open_store(&app)?, &drafts)?)
    })
    .await
    .map_err(|error| AppError::Database(error.to_string()))?
}

#[tauri::command]
pub async fn stats_get_practice_analytics(
    app: AppHandle,
    filter: database::analytics::AnalyticsFilter,
) -> Result<database::analytics::PracticeAnalytics, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        Ok(database::analytics::get_practice_analytics(&open_store(&app)?, filter)?)
    }).await.map_err(|error| AppError::Database(error.to_string()))?
}

#[tauri::command]
pub async fn stats_preview_learning_report(
    app: AppHandle,
    previews: State<'_, LearningReportPreviews>,
    subject: String,
    kind: LearningReportKind,
) -> Result<LearningReportPreview, AppError> {
    if subject.trim().is_empty() {
        return Err("请先选择要导出的科目".into());
    }
    let report = tauri::async_runtime::spawn_blocking(move || {
        learning_report::prepare_learning_report(&open_store(&app).map_err(|error| error.to_string())?, &subject, kind)
    }).await.map_err(|error| AppError::Database(error.to_string()))??;
    let summary = report.summary.clone();
    let mut cache = previews.0.lock().map_err(|_| "无法保存报告预览")?;
    cache.next_id += 1;
    let preview_id = cache.next_id;
    if cache.reports.len() == 2 {
        cache.reports.pop_front();
    }
    cache.reports.push_back((preview_id, Arc::new(report)));
    Ok(LearningReportPreview { preview_id, summary })
}

#[derive(Default)]
pub struct LearningReportPreviews(Mutex<PreviewCache>);

#[derive(Default)]
struct PreviewCache {
    next_id: u64,
    reports: VecDeque<(u64, Arc<PreparedLearningReport>)>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LearningReportPreview {
    preview_id: u64,
    #[serde(flatten)]
    summary: LearningReportSummary,
}

#[tauri::command]
pub async fn stats_export_learning_report(
    window: WebviewWindow,
    previews: State<'_, LearningReportPreviews>,
    preview_id: u64,
) -> Result<Option<LearningReportSummary>, AppError> {
    let report = previews.0.lock().map_err(|_| "无法读取报告预览")?
        .reports.iter().find(|(id, _)| *id == preview_id).map(|(_, report)| Arc::clone(report))
        .ok_or("这份预览已过期，请关闭弹窗后重新打开")?;
    let name: String = report.subject.chars().take(60).map(|character| {
        if character.is_control() || "\\/:*?\"<>|".contains(character) { '_' } else { character }
    }).collect();
    let suffix = match report.kind {
        LearningReportKind::Full => "学习报告",
        LearningReportKind::Compact => "AI精简报告",
    };
    let Some(file) = window.dialog().file().add_filter("Markdown 学习报告", &["md"])
        .set_file_name(format!("{}-{suffix}.md", name.trim()))
        .blocking_save_file() else { return Ok(None); };
    let mut path = file.into_path().map_err(|error| AppError::Config(error.to_string()))?;
    if path.extension().is_none() {
        path.set_extension("md");
    }
    tauri::async_runtime::spawn_blocking(move || {
        learning_report::save_learning_report(&report, &path)?;
        Ok(Some(report.summary.clone()))
    }).await.map_err(|error| AppError::Database(error.to_string()))?
}
