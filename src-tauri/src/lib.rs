pub mod ai;
pub mod commands;
pub mod csv_tools;
pub mod database;
pub mod error;
pub mod services;
pub mod toml_tools;

use commands::{
    ai_cmd::{ai_chat, ai_import_questions_direct, ai_parse_questions},
    chaoshi_cmd::{chaoshi_import_htm, chaoshi_select_file, chaoshi_supplement_answers},
    grading_cmd::{grading_grade_coding, grading_grade_question, grading_run_code},
    csv::{csv_download_template, csv_export, csv_import, csv_parse_file, csv_select_file},
    draft::{draft_clear, draft_load, draft_save},
    practice::{practice_clear_learning_history, practice_delete_attempt, practice_get_all_stats, practice_get_attempt_detail, practice_get_attempt_history,
        practice_get_attempt_review, practice_get_records, practice_save_attempt, practice_get_self_assessments, practice_save_self_assessment,
        practice_get_exam_templates, practice_save_exam_templates, practice_save_record},
    prompt_chat::{
        chat_history_delete, chat_history_get_all, chat_history_get_by_id, chat_history_save,
        chat_history_update, prompt_create, prompt_delete, prompt_get_all, prompt_get_by_id,
        prompt_update,
    },
    question::{
        question_create, question_create_batch, question_delete, question_find_duplicates,
        question_get_by_bank_id, question_get_by_id, question_get_random, question_search,
        question_update,
    },
    question_bank::{
        question_bank_create, question_bank_delete, question_bank_get_all, question_bank_get_by_id,
        question_bank_update, question_bank_get_subjects, question_bank_create_subject, question_bank_rename_subject,
    },
    settings::{
        migration_backup_and_replace_from_legacy, migration_get_legacy_status,
        settings_get_api_config, settings_get_theme, settings_get_wrong_book_threshold,
        settings_set_api_config, settings_set_theme, settings_set_wrong_book_threshold,
        settings_test_api_connection,
    },
    stats::{stats_get_dashboard, stats_get_operation_logs, stats_get_practice_analytics, stats_get_today_review, stats_get_type_distribution},
    toml::{read_text_file, toml_parse_file, toml_select_file},
    icon::get_file_icon,
    window::{window_close, window_is_maximized, window_maximize, window_minimize},
    wrong_book::{
        wrong_book_clear, wrong_book_get_counts_by_bank, wrong_book_get_items,
        wrong_book_get_random_questions, wrong_book_remove_item, wrong_book_update_from_practice,
    },
};

struct PortableDataDirectory(std::path::PathBuf);

pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .init();

    let context = tauri::generate_context!();
    let builder = tauri::Builder::default();
    #[cfg(feature = "portable")]
    let (builder, context) = {
        let mut context = context;
        let executable = std::env::current_exe().expect("无法定位 QuestPilot 便携版");
        let data_directory = executable.parent().expect("无法定位便携版目录").join("data");
        let windows = &mut context.config_mut().app.windows;
        let startup_windows: Vec<_> = windows
            .iter_mut()
            .filter(|window| window.create)
            .map(|window| {
                window.create = false;
                window.clone()
            })
            .collect();
        let webview_directory = data_directory.join("webview");
        let portable_builder = builder
            .manage(PortableDataDirectory(data_directory))
            .setup(move |app| {
                for window in &startup_windows {
                    tauri::WebviewWindowBuilder::from_config(app, window)?
                        .data_directory(webview_directory.clone())
                        .build()?;
                }
                Ok(())
            });
        (portable_builder, context)
    };

    builder
        .manage(commands::stats::LearningReportPreviews::default())
        .manage(commands::backup::LearningBackupPreviews::default())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            window_minimize,
            window_maximize,
            window_close,
            window_is_maximized,
            question_bank_create,
            chaoshi_import_htm,
            chaoshi_supplement_answers,
            chaoshi_select_file,
            grading_grade_question,
            grading_run_code,
            grading_grade_coding,
            question_bank_get_all,
            question_bank_get_by_id,
            question_bank_update,
            question_bank_get_subjects,
            question_bank_create_subject,
            question_bank_rename_subject,
            question_bank_delete,
            question_create,
            question_create_batch,
            question_get_by_bank_id,
            question_get_random,
            question_get_by_id,
            commands::question::question_get_review_questions,
            question_update,
            question_delete,
            question_search,
            question_find_duplicates,
            stats_get_dashboard,
            stats_get_practice_analytics,
            commands::stats::stats_preview_learning_report,
            commands::stats::stats_export_learning_report,
            stats_get_today_review,
            commands::stats::stats_get_marked_questions,
            stats_get_operation_logs,
            stats_get_type_distribution,
            settings_get_theme,
            settings_set_theme,
            settings_get_api_config,
            settings_set_api_config,
            settings_test_api_connection,
            migration_get_legacy_status,
            migration_backup_and_replace_from_legacy,
            ai_parse_questions,
            ai_chat,
            ai_import_questions_direct,
            settings_get_wrong_book_threshold,
            settings_set_wrong_book_threshold,
            draft_save,
            draft_load,
            draft_clear,
            prompt_get_all,
            prompt_get_by_id,
            prompt_create,
            prompt_update,
            prompt_delete,
            chat_history_save,
            chat_history_update,
            chat_history_get_all,
            chat_history_get_by_id,
            chat_history_delete,
            commands::backup::backup_learning_data,
            commands::backup::preview_learning_backup,
            commands::backup::restore_learning_data,
            commands::backup::discard_learning_backup_preview,
            commands::backup::get_pending_practice_restore,
            commands::backup::acknowledge_practice_restore,
            practice_save_record,
            practice_get_records,
            practice_save_attempt,
            practice_get_self_assessments,
            practice_save_self_assessment,
            practice_get_exam_templates,
            practice_save_exam_templates,
            practice_get_attempt_history,
            practice_get_attempt_detail,
            practice_get_attempt_review,
            practice_delete_attempt,
            practice_get_all_stats,
            practice_clear_learning_history,
            wrong_book_get_counts_by_bank,
            wrong_book_get_items,
            wrong_book_get_random_questions,
            wrong_book_update_from_practice,
            wrong_book_remove_item,
            commands::wrong_book::wrong_book_remove_filtered,
            wrong_book_clear,
            csv_download_template,
            csv_select_file,
            csv_parse_file,
            csv_import,
            csv_export,
            commands::toml::json_select_file,
            toml_select_file,
            toml_parse_file,
            read_text_file,
            commands::question_image_get,
            get_file_icon
        ])
        .run(context)
        .expect("启动 QuestPilot Tauri 应用失败");
}
