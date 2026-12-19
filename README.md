# QuestPilot

[中文使用说明](README.zh-CN.md) · [题目导入指南](docs/题目导入.md) · [English](#import-questions)

**QuestPilot** is a local-first, AI-powered desktop application for building, practising, and analysing question banks. Question banks and study history are stored locally. AI features send the submitted content to your configured provider. Built with **Tauri 2 + React 18 + Rust + SQLite**.

## Upstream and attribution

This version is based on [Congmoow/QuestPilot](https://github.com/Congmoow/QuestPilot). The original project is copyright © 2026 WangZhongWu. See the original [study-only license](LICENSE) included in this repository.

The original author granted permission to publish the modified source code and its documentation in [QuestPilot issue #17](https://github.com/Congmoow/QuestPilot/issues/17#issuecomment-7503919065).

This version adds Chaoxing HTML import, question banks organised by subject and chapter, full-paper and per-question practice, timed mock exams, practice drafts, and detailed study statistics.

![Tauri](https://img.shields.io/badge/Tauri-2.x-24C8DB?logo=tauri&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![Rust](https://img.shields.io/badge/Rust-Backend-000000?logo=rust&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-Local--First-003B57?logo=sqlite&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-Type--Safe-3178C6?logo=typescript&logoColor=white)
![License](https://img.shields.io/badge/License-Study%20Only-lightgrey)

---

## 第一次导入题目

**已有同学发来的 CSV？** 打开「题库管理」→「新建题库」，然后进「题目导入」→「CSV」，选好目标题库，选择文件并点击「解析文件」。核对有效题数后，点击「导入 … 道题目」。

**想先试一道题？** 新建一个测试题库，打开「题目导入」→「AI / JSON / TOML」→「JSON 批量导入」，复制下面的内容，点「解析 JSON」。在右侧选择目标题库，点「导入到题库」。全程无需 API Key。

```json
[
  {
    "题型": "单选题",
    "题目": "下列哪个数是偶数？",
    "选项": ["3", "4", "5", "7"],
    "答案": "B",
    "解析": "4 能被 2 整除。"
  }
]
```

导入后，去「题库管理」打开题库检查题目，再到「练习与机考」选择该题库开始练习。

| 手里的资料 | 在「题目导入」里选什么 | 示例与说明 |
| --- | --- | --- |
| 学习通作业网页 | 学习通，必选作答页，可附批改页。填写名称后直接新建题库 | [保存网页、后补答案](docs/题目导入.md#学习通作业) |
| Excel、WPS 表格 | CSV，按模板排好 10 列，另存为 CSV UTF-8 | [CSV 模板](docs/导入模板/示例.csv) |
| 结构化题目、AI 生成的题目 | AI / JSON / TOML，选择文件或粘贴内容 | [JSON 六种题型](docs/导入模板/示例.json) · [TOML 五种题型](docs/导入模板/示例.toml) |
| 含图片的题目 | 用「选择文件」导入题库，保留旁边的 `images` 文件夹 | [带图示例](docs/带图题库示例/) · [操作说明](docs/带图题库示例/使用说明.md) |
| 少量题目、截图 | 手动录入，选题库和题型，在相应位置粘贴截图，点「立即提交」 | [插图与常见问题](docs/题目导入.md#带图题目) |

**[完整导入指南](docs/题目导入.md)** · [多选和多空怎么写](docs/题目导入.md#题型与答案) · [导入失败怎么办](docs/题目导入.md#排查问题)

本仓库提供修改版源码和演示题。需要使用桌面版才能读写本地题库。[从源码运行桌面版](README.zh-CN.md#快速开始)

## Import questions

Run the desktop app from this repository with `npm install` and `npm run tauri:dev` after setting up the [build prerequisites](#prerequisites). The browser preview has no local database access.

1. In **题库管理**, create a bank with **新建题库**. For a Chaoxing assignment, skip this step and use **题目导入 → 学习通** to create a bank directly from the saved work page and optional graded page.
2. Under **题目导入 → AI / JSON / TOML → JSON 批量导入**, choose the [sample JSON](docs/导入模板/示例.json) with **选择文件**, or paste its contents and press **解析 JSON**. No API key is needed.
3. Check the preview, choose the destination bank and click **导入到题库**. Open **练习与机考** to practise.

[CSV template](docs/导入模板/示例.csv) · [TOML template](docs/导入模板/示例.toml) · [Image example](docs/带图题库示例/) · [Full guide in Chinese](docs/题目导入.md)

For local images, keep the `images` folder next to the file and import by file. Use `![diagram](images/diagram.png)` in the question, an option, the explanation or a written reference answer. Only the optional AI parser sends the supplied text to a configured AI provider during import.

## Features

| Category | Highlights |
|---|---|
| **Question banks** | Create / edit / delete banks; per-bank question management with pagination, keyword search, and type filter |
| **Question types** | Single-choice, multiple-choice, true/false, fill-in-the-blank, short answer and coding (JSON) |
| **Import** | Chaoxing HTML, CSV, JSON, TOML, manual entry, local images and optional AI parsing |
| **Export** | CSV export with UTF-8 BOM for Excel compatibility |
| **Practice** | Random question draws, immediate scoring with explanations, practice history & accuracy trends |
| **Wrong-question notebook** | Auto-records wrong answers; configurable correct-answer threshold for auto-removal; random wrong-question practice |
| **AI Q&A** | Multi-turn chat with custom system prompts; session history persisted locally |
| **Dashboard** | Total questions, daily / weekly additions, type distribution chart, operation log timeline |
| **Settings** | Light / dark / system theme; AI provider config (OpenAI, Claude, Gemini, DeepSeek, Qwen, custom) |
| **Offline first** | All data in local SQLite — no account, no cloud sync required |

---

## Screenshots

![Dashboard](image/README/dashboard.png)

---

## Technical Highlights

### Command → Service → Repository Architecture

The Rust backend follows a strict three-layer separation enforced across every domain:

```
Tauri Command  →  Service  →  Repository  →  DatabaseStore (with_connection / with_transaction)  →  SQLite
```

- **Commands** (`src/commands/`) are thin wrappers: parse invoke params, call `ServiceXxx::new(store).method()`, return the result. No SQL, no business logic.
- **Services** (`src/services/`) own business rules — threshold calculation, cascade-delete guards, multi-repo coordination, pagination math.
- **Repositories** (`src/database/repositories/`) execute SQL directly via `DatabaseStore::with_connection` and `with_transaction`. No domain method delegation.
- **`repositories/helpers.rs`** centralises shared row mappers and SQL helpers (`add_operation_log`, `find_question_by_id`, `query_questions`, etc.) reused across repositories.

### Transaction-Safe Batch Operations

Batch imports and wrong-book updates run inside a single `rusqlite::Transaction`. Any SQL failure auto-rolls back the entire batch — no partial state is left behind. The wrong-book update covers orphan cleanup, wrong-count upsert, correct-count increment, and threshold deletion in one atomic unit.

### Async-Safe AI Commands (`!Send` Two-Phase Pattern)

`DatabaseStore` wraps `RefCell<Connection>` and is therefore `!Send`. Every async Tauri command follows a strict two-phase pattern: all DB access completes and the store is dropped **before** any `.await`, satisfying Rust’s `Send` bound without unsafe code.

### Credential Handling

AI API keys are stored in the **system keychain** (Windows Credential Manager via the `keyring` crate) when available. If the keychain write fails — or if a key was saved in plaintext by an older app version — the app transparently falls back to SQLite and attempts migration on the next read.

> Full design details and code invariants are documented in [src-tauri/ARCHITECTURE.md](src-tauri/ARCHITECTURE.md).

### Versioned SQLite Schema Migration

The database uses a `schema_migrations` table to track applied migrations. `DatabaseStore::open` runs pending migrations on startup and is idempotent — reopening a fully-migrated database applies nothing.

### Frontend Data Layer

The React renderer uses **TanStack Query** for cache, deduplication, and background revalidation of Tauri `invoke` calls, all behind a typed `src/api/index.ts` adapter. **Zod** validates responses at the boundary, catching schema drift between Rust and TypeScript early.

---

## Architecture

```
┌──────────────────────────────────────────┐
│  React 18 (renderer process)             │
│  TanStack Query + Zod typed invoke layer │
└──────────────────┬───────────────────────┘
                   │  Tauri IPC (invoke)
┌──────────────────▼───────────────────────┐
│  Command layer  (src/commands/)          │  thin: parse → service → return
├──────────────────────────────────────────┤
│  Service layer  (src/services/)          │  business rules, multi-repo coordination
├──────────────────────────────────────────┤
│  Repository layer (src/database/         │  direct SQL via with_connection /
│                    repositories/)        │  with_transaction
├──────────────────────────────────────────┤
│  DatabaseStore  (RefCell<Connection>)    │  connection lifecycle + schema migration
└──────────────────┬───────────────────────┘
                   │
              SQLite (bundled rusqlite)
```

**Key invariants**
- No SQL in Command or Service files.
- Repositories call only `with_connection` / `with_transaction` — never domain methods on `DatabaseStore`.
- All `!Send` types must be dropped before any `.await` point.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Desktop shell | Tauri 2 |
| Frontend framework | React 18 + React Router 6 |
| Data fetching | TanStack Query 5 |
| Schema validation | Zod 4 |
| Build tool | Vite 5 |
| Styling | Tailwind CSS + PostCSS |
| Backend language | Rust (edition 2021) |
| Database | SQLite via `rusqlite` 0.32 (bundled) |
| HTTP client | `reqwest` 0.13 (rustls, no OpenSSL) |
| Credential storage | `keyring` 3 (Windows Credential Manager) |
| Animation | Framer Motion 11 |
| Charts | Recharts 2 |
| Markdown + math | react-markdown 10 + KaTeX |
| CSV | PapaParse (frontend) + `csv` crate (Rust) |
| Icons | lucide-react |

---

## Getting Started

### Prerequisites

- **Node.js** ≥ 18 and **npm** ≥ 9
- **Rust** stable (install via [rustup](https://rustup.rs/))
- **Windows WebView2 Runtime** (pre-installed on Windows 10 21H2+ and Windows 11)

### Install

```bash
npm install
```

### Run in Development

```bash
# Full desktop app (Vite dev server + Tauri window)
npm run tauri:dev

# Renderer preview only (no Tauri IPC)
npm run dev          # then open http://localhost:5173
```

### Build

```bash
# Tauri release build + Windows NSIS installer
npm run tauri:build
# Output: src-tauri/target/release/bundle/nsis/QuestPilot_<version>_x64-setup.exe
```

### Download Pre-built Installer

The [upstream installers](https://github.com/Congmoow/QuestPilot/releases) are for the original edition. Build this repository to use the features described here.

---

## Configuration

### AI API

Open **System Settings → AI API Configuration**:

| Field | Notes |
|---|---|
| **Provider** | OpenAI, Claude, Gemini, DeepSeek, Qwen, or any custom OpenAI-compatible endpoint |
| **API URL** | Filled automatically for presets; custom mode accepts any base URL |
| **API Key** | Stored in the system keychain when available; falls back to SQLite with compatibility migration for older app versions |
| **Model** | e.g. `gpt-4o-mini`, `claude-3-5-sonnet-20241022`, `gemini-1.5-pro` |

Claude and Gemini use their own request formats. All other providers use `/v1/chat/completions`.

### Wrong-Question Threshold

**System Settings → Wrong-Question Settings** — configure how many consecutive correct answers remove a question from the notebook (default: 3).

---

## Data Storage

All data is stored locally under `%APPDATA%\com.questpilot.desktop\questpilot.db` and never uploaded automatically.

**Legacy migration**: on first launch the app looks for a `questpilot.db` or `question-bank.db` from the previous Electron-based version and migrates it automatically. If the new database already contains user data, the Settings page provides a manual backup-and-replace flow.

---

## Testing

```bash
# Rust integration tests
npm run test:rust          # runs: cargo test --manifest-path src-tauri/Cargo.toml

# Frontend unit + API contract tests
npm test                   # runs: vitest run

# Desktop invoke API contract tests only
npm run test:api-contract

# Playwright end-to-end tests
npm run test:e2e
```

Test layout:

| Suite | Location | What it covers |
|---|---|---|
| Rust integration | `src-tauri/tests/` | Repository CRUD, schema migrations, legacy migration, wrong-book workflow |
| Unit / contract | `tests/unit/` | Runtime adapter normalisation, API type contracts |
| End-to-end | `tests/e2e/` | Full user flows via Playwright |

---

## Roadmap

- Add more repository-level integration tests
- Improve backup and restore workflows
- Support additional import formats such as Markdown
- Explore richer practice analytics and spaced repetition strategies

---

## Contributing

Issues and PRs are welcome. Suggested PR contents:

- **Change summary** — what changed and why
- **Screenshots** — for UI-facing changes
- **Verification steps** — how you tested it

---

## License

This project is for study, coursework, technical exchange, and personal research only.
See [`LICENSE`](LICENSE) for restrictions and disclaimers.
