//! 学习通 htm 解析器 · 真实文件验收脚本
//!
//! 用法（PowerShell/bash）：
//!   cargo run --example chaoshi_acceptance -- <作答页.htm> [答案页.htm]
//!
//! 输出解析统计：题数、题型分布、公式还原数、答案覆盖率。
//! 仅做解析验证，不写数据库。

use std::collections::BTreeMap;
use std::path::PathBuf;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() < 2 {
        eprintln!("用法: cargo run --example chaoshi_acceptance -- <作答页.htm> [答案页.htm]");
        std::process::exit(1);
    }

    let work_path = PathBuf::from(&args[1]);
    let ans_path = args.get(2).map(PathBuf::from);

    let work_html =
        std::fs::read_to_string(&work_path).unwrap_or_else(|e| panic!("读取 {} 失败: {e}", work_path.display()));

    let parsed = questpilot_tauri_lib::services::chaoshi_import::parse_work_html(&work_html)
        .unwrap_or_else(|e| panic!("作答页解析失败: {e}"));

    println!("═══ 作答页 {} ═══", work_path.display());
    println!("解析题目: {} 道", parsed.len());

    let mut by_type: BTreeMap<String, usize> = BTreeMap::new();
    let mut latex_questions = 0usize;
    let numbers_ok = parsed.iter().map(|q| q.number).eq((1..=parsed.len() as i64).collect::<Vec<_>>());
    for q in &parsed {
        *by_type.entry(q.r#type.clone()).or_default() += 1;
        if q.content.contains('$') {
            latex_questions += 1;
        }
    }
    println!("题型分布: {:?}", by_type);
    println!("含公式题: {} 道", latex_questions);
    println!("题号连续 1..{}: {}", parsed.len(), numbers_ok);

    let mut answered = 0usize;
    if let Some(ans_path) = ans_path {
        let ans_html = std::fs::read_to_string(&ans_path)
            .unwrap_or_else(|e| panic!("读取 {} 失败: {e}", ans_path.display()));
        let answers = questpilot_tauri_lib::services::chaoshi_import::parse_answer_html(&ans_html)
            .unwrap_or_else(|e| panic!("答案页解析失败: {e}"));
        println!("═══ 答案页 {} ═══", ans_path.display());
        println!("答案条目: {} 条", answers.len());
        answered = parsed.iter().filter(|q| answers.contains_key(&q.source_qid)).count();
        println!("qid 对齐命中: {}/{}", answered, parsed.len());
    } else {
        println!("═══（未提供答案页，全部题目将以待补答案入库）═══");
    }

    println!("═══ 结论 ═══");
    println!(
        "可入库 {} 题，其中带答案 {} 题、待补答案 {} 题",
        parsed.len(),
        answered,
        parsed.len() - answered
    );
}
