//! Question media is addressed by content. Questions and attempt snapshots only
//! carry a short Markdown reference, even when many questions use the same image.
use std::{path::{Path, Component}, sync::LazyLock};
use base64::{engine::general_purpose::STANDARD, Engine};
use regex::Regex;
use rusqlite::Connection;
use sha2::{Digest, Sha256};
use super::CreateQuestionInput;

const LIMIT: usize = 8 * 1024 * 1024;
static IMAGE: LazyLock<Regex> = LazyLock::new(|| Regex::new(
    r"!\[([^\]\r\n]*)\]\(((?:[^()\r\n]|\([^()\r\n]*\))+)\)"
).unwrap());

fn mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") { Some("png") }
    else if bytes.starts_with(b"\xff\xd8\xff") { Some("jpeg") }
    else if bytes.starts_with(b"GIF89a") || bytes.starts_with(b"GIF87a") { Some("gif") }
    else if bytes.starts_with(b"RIFF") && bytes.get(8..12)==Some(b"WEBP") { Some("webp") }
    else { None }
}

fn decode(src: &str) -> Result<Vec<u8>, String> {
    let (kind, body) = src.split_once(',').ok_or("图片数据不完整")?;
    if !matches!(kind.to_ascii_lowercase().as_str(), "data:image/png;base64" | "data:image/jpeg;base64" |
        "data:image/jpg;base64" | "data:image/webp;base64" | "data:image/gif;base64") {
        return Err("仅支持 PNG、JPEG、WebP 和 GIF 图片".into());
    }
    if body.len() > LIMIT.div_ceil(3)*4 { return Err("单张图片不能超过 8 MB".into()); }
    let bytes = STANDARD.decode(body).map_err(|_|"图片 Base64 数据损坏")?;
    if bytes.len()>LIMIT || mime(&bytes).is_none() { return Err("图片格式不符或超过 8 MB".into()); }
    Ok(bytes)
}

// Do not distribute images removed from questions. Old attempts still need
// their original images even if the current question was edited.
pub(super) fn copy_referenced(conn: &Connection) -> Result<(), String> {
    let any: bool = conn.query_row("SELECT EXISTS(SELECT 1 FROM source.question_images)", [],
        |row| row.get(0)).map_err(|e| e.to_string())?;
    if !any { return Ok(()); }
    let mut read = conn.prepare(
        "SELECT content, options, answer, analysis FROM source.questions
         UNION ALL SELECT snapshot, NULL, NULL, NULL FROM source.answer_attempts WHERE snapshot IS NOT NULL"
    ).map_err(|e| e.to_string())?;
    let mut copy = conn.prepare(
        "INSERT OR IGNORE INTO main.question_images SELECT digest, bytes FROM source.question_images WHERE digest=?1"
    ).map_err(|e| e.to_string())?;
    let mut rows = read.query([]).map_err(|e| e.to_string())?;
    while let Some(row) = rows.next().map_err(|e| e.to_string())? {
        for i in 0..4 {
            if let Some(text) = row.get::<_, Option<String>>(i).map_err(|e| e.to_string())? {
                for part in text.split("qp-img-").skip(1) {
                    if let Some(key) = part.get(..64) {
                        copy.execute([key]).map_err(|e| e.to_string())?;
                    }
                }
            }
        }
    }
    Ok(())
}

pub fn is_supported(src: &str) -> bool { decode(src).is_ok() }

fn data_url(bytes: &[u8]) -> Result<String, String> {
    let kind = mime(bytes).ok_or("无法识别图片格式")?;
    Ok(format!("data:image/{kind};base64,{}",STANDARD.encode(bytes)))
}

pub fn load(conn: &Connection, key: &str) -> Result<String, String> {
    if key.len()!=64 || !key.bytes().all(|b| b.is_ascii_hexdigit()) { return Err("图片编号无效".into()); }
    let bytes: Vec<u8>=conn.query_row("SELECT bytes FROM question_images WHERE digest=?1 AND length(bytes)<=?2",
        rusqlite::params![key,LIMIT],|row| row.get(0)).map_err(|_|"未找到题图")?;
    data_url(&bytes)
}

fn rewrite(text: &str, mut replace: impl FnMut(&str) -> Result<Option<String>, String>) -> Result<String, String> {
    if !text.contains("![") { return Ok(text.to_owned()); }
    let mut output = String::new();
    let mut pos = 0;
    for cap in IMAGE.captures_iter(text) {
        let src = cap.get(2).unwrap();
        if let Some(value) = replace(src.as_str())? {
            output.push_str(&text[pos..src.start()]);
            output.push_str(&value);
            pos=src.end();
        }
    }
    output.push_str(&text[pos..]);
    Ok(output)
}

fn digest(bytes: &[u8]) -> String { format!("{:x}", Sha256::digest(bytes)) }

pub fn persist_text(conn: &Connection, text: &str) -> Result<String, String> {
    rewrite(text, |src| {
        if let Some(key) = src.strip_prefix("qp-img-") {
            let exists: bool = conn.query_row("SELECT EXISTS(SELECT 1 FROM question_images WHERE digest=?1)", [key], |row|row.get(0)).map_err(|e| e.to_string())?;
            if !exists { return Err("题图丢失，请重新插入原图".into()); }
            return Ok(None);
        }
        if !src.starts_with("data:") {
            return Err("未载入题图。请保留配套图片目录再导入题库文件，或在编辑题目时插入图片。".into());
        }
        let bytes = decode(src)?;
        let key = digest(&bytes);
        conn.execute("INSERT OR IGNORE INTO question_images(digest,bytes) VALUES(?1,?2)",rusqlite::params![key,bytes])
            .map_err(|e| format!("保存题图失败：{e}"))?;
        Ok(Some(format!("qp-img-{key}")))
    })
}

// Match image-only options even after a previous import replaced the data URL.
pub fn for_matching(text: &str) -> String{
    rewrite(text, |src| {
        Ok(decode(src).ok().map(|bytes|format!("qp-img-{}",digest(&bytes))))
    }).unwrap_or_else(|_|text.into())
}

// Embed the bytes before CSV serialization, so the comma in a data URL
// is escaped correctly and the exported file works on another device.
pub fn embed_for_export(conn: &Connection, question: &mut super::Question) -> Result<(), String> {
    let expand = |text: &str| rewrite(text, |src| {
        src.strip_prefix("qp-img-").map(|key| load(conn, key)).transpose()
    });
    question.content = expand(&question.content)?;
    if let Some(options) = question.options.as_mut().and_then(|v| v.as_array_mut()) {
        for option in options {
            if let Some(text) = option["text"].as_str() {
                option["text"] = expand(text)?.into();
            }
        }
    }
    if let Some(analysis) = &mut question.analysis {
        *analysis = expand(analysis)?;
    }
    question.answer = expand(&question.answer)?;
    Ok(())
}

pub fn persist(conn: &Connection, q: &mut CreateQuestionInput) -> Result<(), String> {
    q.content=persist_text(conn,&q.content)?;
    if let Some(options) = q.options.as_mut().and_then(|v|v.as_array_mut()) {
        for opt in options {
            if let Some(text) = opt["text"].as_str() {opt["text"] = persist_text(conn, text)?.into(); }
        }
    }
    if let Some(analysis) = &mut q.analysis {*analysis = persist_text(conn, analysis)?; }
    if matches!(q.r#type.as_str(),"short"|"coding") {q.answer = persist_text(conn, &q.answer)?; }
    Ok(())
}

// Only resolve local raster files within the selected document's directory.
// Reject external URLs, parent traversal and symlink/junction escapes.
fn relative_image(dir: &Path, src: &str, remaining: &mut usize) -> Option<String> {
    if src.contains(':') || src.starts_with(['/', '\\']) { return None; }
    let raw = src.split(['?','#']).next()?;
    let file = decode_path(raw)?;
    if file.contains(':') || file.contains('\0') { return None; }
    let rel = Path::new(&file);
    if !rel.components().all(|p|matches!(p, Component::Normal(_)|Component::CurDir)) { return None; }
    if !matches!(rel.extension()?.to_str()?.to_ascii_lowercase().as_str(),"png"|"jpg"|"jpeg"|"webp"|"gif") { return None; }
    let path = dir.join(rel).canonicalize().ok()?;
    if !path.starts_with(dir) || !path.is_file() { return None; }
    let max = LIMIT.min(*remaining);
    if path.metadata().ok()?.len()>max as u64 { return None; }
    let bytes = std::fs::read(path).ok()?;
    if bytes.len()>max { return None; }
    let url = data_url(&bytes).ok()?;
    *remaining-=bytes.len();
    Some(url)
}

fn decode_path(s: &str) -> Option<String> {
    let mut out = Vec::new();
    let mut it = s.bytes();
    while let Some(b) = it.next() {
        out.push(if b==b'%' {
            let h = char::from(it.next()?).to_digit(16)?;
            let l = char::from(it.next()?).to_digit(16)?;
            (h*16+l) as u8
        } else {b});
    }
    String::from_utf8(out).ok()
}

pub fn read_document(path: &Path) -> Result<String, String> {
    let text = std::fs::read_to_string(path).map_err(|e| format!("读取文件失败：{e}"))?;
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    let Some(dir) = path.parent().and_then(|p|p.canonicalize().ok()) else { return Ok(text)};
    let mut budget = 64 * 1024 * 1024;
    if matches!(ext.as_str(),"htm"|"html") && text.contains("questionLi") {
        let doc = dom_query::Document::from(text.as_str());
        let mut changed = false;
        for img in doc.select(".questionLi img").nodes(){
            if img.has_class("ans-latex-moudle") && img.attr("data").is_some_and(|d| !d.is_empty()) { continue; }
            for attr in ["src","data-src","data-original","data-actualsrc"]{
                if let Some(src) = img.attr(attr) {
                    if src.starts_with("data:image/") { break; }
                    if let Some(url) = relative_image(&dir, &src, &mut budget) {
                        img.set_attr("src",&url);
                        changed=true;
                        break;
                    }
                }
            }
        }
        if changed{ return Ok(doc.html().to_string()); }
    } else if matches!(ext.as_str(),"json"|"csv"|"toml") && text.contains("![") {
        let mut resolve = |src: &str| {
            if src.starts_with("data:") { return Ok(None); }
            relative_image(&dir, src, &mut budget).map(Some).ok_or_else(|| {
                let name = src.chars().take(80).collect::<String>();
                format!("无法读取题图「{name}」。请使用题库同目录内的图片，单图限 8 MB，外部图片合计限 64 MB。")
            })
        };
        if ext == "csv" {
            let mut reader = csv::ReaderBuilder::new().has_headers(false).flexible(true)
                .from_reader(text.as_bytes());
            let mut writer = csv::WriterBuilder::new().flexible(true).from_writer(Vec::new());
            for row in reader.records() {
                let row = row.map_err(|e| e.to_string())?;
                let cells = row.iter().map(|cell| rewrite(cell, &mut resolve))
                    .collect::<Result<Vec<_>, _>>()?;
                writer.write_record(cells).map_err(|e| e.to_string())?;
            }
            let bytes = writer.into_inner().map_err(|e| e.to_string())?;
            return String::from_utf8(bytes).map_err(|e| e.to_string());
        }
        return rewrite(&text, resolve);
    }
    Ok(text)
}
