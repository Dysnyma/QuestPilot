use std::fs;

use base64::{engine::general_purpose::STANDARD, Engine};
use questpilot_tauri_lib::{
    database::{backup, images, DatabaseStore},
    services::chaoshi_import::import_chaoxing_htm,
};
use rusqlite::Connection;
use questpilot_tauri_lib::services::import_service::ImportService;

const PNG: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

#[test]
fn batch_with_damaged_media_rolls_back_and_a_retry_keeps_short_answer_images() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("batch.db");
    let service = ImportService::new(DatabaseStore::open(&path).unwrap());
    let conn = Connection::open(&path).unwrap();
    conn.execute("INSERT INTO question_banks (id, name) VALUES (1, '测试')", []).unwrap();
    let picture = format!("![题图](data:image/png;base64,{PNG})");
    let question = |answer: &str| serde_json::from_value(serde_json::json!({
        "type": "short", "content": picture, "answer": answer, "analysis": picture
    })).unwrap();
    let damaged = question("![图](data:image/png;base64,AAAA)");
    assert!(service.import_questions(1, vec![question(&picture), damaged]).is_err());
    let count = || conn.query_row(
        "SELECT (SELECT count(*) FROM questions), (SELECT count(*) FROM question_images)",
        [], |row| Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?))
    ).unwrap();
    assert_eq!(count(), (0, 0));
    let result = service.import_questions(1, vec![question(&picture)]).unwrap();
    assert_eq!(result.success, 1);
    assert_eq!(count(), (1, 1));
    let answer: String = conn.query_row("SELECT answer FROM questions", [], |row| row.get(0)).unwrap();
    assert!(answer.starts_with("![题图](qp-img-"));
}

#[test]
fn local_and_embedded_images_survive_option_reordering_and_backup() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let db = root.join("source.db");
    let file = root.join("作业.htm");
    let png = root.join("图 1.png");
    fs::write(&png, STANDARD.decode(PNG).unwrap()).unwrap();
    fs::write(&file, r#"
      <div class="questionLi" id="question42" data="42" typename="单选题">
        <h3 class="mark_name">1. <img src="图%201.png"> 请选择</h3>
        <div class="answerBg"><span class="num_option">A</span><p class="answer_p"><img data-src="图%201.png"></p></div>
        <div class="answerBg"><span class="num_option">B</span><p class="answer_p">都不对</p></div>
      </div>"#).unwrap();
    let work = images::read_document(&file).unwrap();
    let data = format!("data:image/png;base64,{PNG}");
    let key = format!(r#"<div class="questionLi" id="question42" data="42">
      <div class="rightAnswerContent">B</div><div class="qtAnalysis">说明<img src="{data}"></div>
      <ul class="mark_letter"><li>A.都不对</li><li>B.<img src="{data}"></li></ul></div>"#);
    let store = DatabaseStore::open(&db).unwrap();
    let stats = import_chaoxing_htm(&store, "带图", &work, Some(&key), None, None).unwrap();
    assert_eq!((stats.parsed, stats.answered), (1, 1), "{:?}", stats.warnings);
    drop(store);
    fs::remove_file(&png).unwrap();
    let backup_file = root.join("backup.db");
    backup::export_learning_backup(&db, &backup_file).unwrap();
    let restored = root.join("restored.db");
    drop(DatabaseStore::open(&restored).unwrap());
    backup::restore_learning_backup(&restored, &backup_file).unwrap();
    let conn = Connection::open(&restored).unwrap();
    let digest: String = conn.query_row(
        "SELECT min(digest) FROM question_images HAVING count(*)=1",
        [], |r| r.get(0)
    ).unwrap();
    assert_eq!(images::load(&conn, &digest).unwrap(), data);
    let valid: bool = conn.query_row(
        "SELECT instr(content,?1)>0 AND instr(options,?1)>0 AND instr(analysis,?1)>0
         AND answer='A' AND instr(content,'base64')=0 FROM questions",
        [format!("qp-img-{digest}")], |r| r.get(0)
    ).unwrap();
    assert!(valid);
    let service = questpilot_tauri_lib::services::export_service::ExportService::new(
        DatabaseStore::open(&restored).unwrap()
    );
    let (_, questions) = service.prepare_export(stats.bank_id).unwrap();
    let csv = questpilot_tauri_lib::csv_tools::export_questions_to_csv(&questions).unwrap();
    assert!(!csv.contains("qp-img-"));
    let parsed = questpilot_tauri_lib::csv_tools::parse_csv_content(&csv).unwrap();
    assert_eq!(parsed.valid.len(), 1);
    assert!(parsed.valid[0].content.contains(&data));
}

#[test]
fn import_warns_about_unavailable_images_without_fetching_them() {
    let dir = tempfile::tempdir().unwrap();
    let store = DatabaseStore::open(dir.path().join("test.db")).unwrap();
    let html = r#"<div class="questionLi" id="question21" data="21" typename="简答题">
      <h3 class="mark_name">1. <img src="https://example.invalid/1.png" alt="电路图"></h3></div>"#;
    let stats = import_chaoxing_htm(&store, "缺图", html, None, None, None).unwrap();
    assert!(stats.warnings.iter().any(|s| s.contains("图片未导入")));
}

#[test]
fn structured_files_only_resolve_local_raster_images_inside_their_folder() {
    let dir = tempfile::tempdir().unwrap();
    let sub = dir.path().join("bank");
    fs::create_dir(&sub).unwrap();
    for folder in [dir.path(), sub.as_path()] {
        fs::write(folder.join("a.png"), STANDARD.decode(PNG).unwrap()).unwrap();
    }
    for ext in ["csv", "toml", "json"] {
        let file = sub.join(format!("file.{ext}"));
        fs::write(&file, "![图](a.png)").unwrap();
        let text = images::read_document(&file).unwrap();
        let expected = format!("![图](data:image/png;base64,{PNG})");
        if ext == "csv" {
            let mut reader = csv::ReaderBuilder::new().has_headers(false).from_reader(text.as_bytes());
            assert_eq!(reader.records().next().unwrap().unwrap().iter().collect::<Vec<_>>(), vec![expected]);
        } else {
            assert_eq!(text, expected);
        }
        for invalid in ["../a.png", "%2e%2e/a.png", "missing.png", "https://example.invalid/a.png"] {
            fs::write(&file, format!("![图]({invalid})")).unwrap();
            assert!(images::read_document(&file).is_err());
        }
    }
    fs::write(sub.join("图 (2).png"), STANDARD.decode(PNG).unwrap()).unwrap();
    let json = sub.join("local.json");
    fs::write(&json, r#"{"content":"![图](图 (2).png)"}"#).unwrap();
    assert!(images::read_document(&json).unwrap().contains(PNG));
    let conn = Connection::open_in_memory().unwrap();
    assert!(images::persist_text(&conn, "![图](data:image/png;base64,AAAA)").is_err());
    assert!(images::persist_text(&conn, "![图](data:image/svg+xml;base64,AAAA)").is_err());
}
