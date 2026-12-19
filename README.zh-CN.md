# QuestPilot

[English](README.md) | 简体中文

**QuestPilot 学习版**可以在本机管理题库、按科目练习、模拟机考和复盘。常规导入与答题无需联网。使用 AI 解析时，题目文本会发送给你配置的服务商。

## 原项目与署名

本版本基于 [Congmoow/QuestPilot](https://github.com/Congmoow/QuestPilot) 开发。原项目版权所有 © 2026 WangZhongWu，原许可见仓库中的 [LICENSE](LICENSE)。

原作者已书面同意公开修改版源码和相关文档，授权见 [QuestPilot Issue #17](https://github.com/Congmoow/QuestPilot/issues/17#issuecomment-7503919065)。

本版本增加了学习通 HTML 导入、按科目和章节管理题库、整卷和单题练习、限时模拟机考、练习暂存及详细的学习统计。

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

本仓库提供修改版源码和演示题。需要使用桌面版才能读写本地题库。 [从源码运行桌面版](#快速开始)

## 功能特性

| 功能 | 说明 |
|---|---|
| **题库管理** | 创建/编辑/删除题库；分页浏览、关键字搜索、按题型筛选 |
| **题型支持** | 单选、多选、判断、填空、简答和编程题（建议使用 JSON 导入编程题） |
| **导入** | 学习通 HTML、CSV、JSON、TOML、手动录入、AI 解析，支持本地配图 |
| **导出** | 单个题库可导出 CSV，图片内嵌。完整学习数据请用备份功能 |
| **练习** | 按科目和题型合练、逐题反馈、单题练习、限时机考、练习暂存与历史复盘 |
| **错题本和标记本** | 按科目和题库查找做错或标记过的题目 |
| **AI 问答** | 多轮对话，支持自定义系统 Prompt；聊天记录本地持久化 |
| **仪表盘** | 总题数、今日/近 7 日新增、题型分布图表、操作日志时间线 |
| **主题** | 亮色/暗色/跟随系统；AI 提供商配置（OpenAI、Claude、Gemini、DeepSeek、千问、自定义） |
| **离线优先** | 全部数据存于本地 SQLite，无需账号，无云同步 |

---

## 界面预览

![仪表盘](image/README/dashboard.png)

---

## 技术亮点

### Command → Service → Repository 架构

Rust 后端严格遵循三层分离，覆盖每一个业务域：

```
Tauri Command  →  Service  →  Repository  →  DatabaseStore (with_connection / with_transaction)  →  SQLite
```

- **Command 层**（`src/commands/`）：薄层包装，解析 invoke 参数，调用 `ServiceXxx::new(store).method()`，返回结果。无 SQL，无业务逻辑。
- **Service 层**（`src/services/`）：负责业务规则——阈值计算、级联删除保护、多 Repo 协调、分页计算。
- **Repository 层**（`src/database/repositories/`）：通过 `DatabaseStore::with_connection` 和 `with_transaction` 直接执行 SQL，不委托领域方法。
- **`repositories/helpers.rs`**：集中共享的 row mapper 和 SQL helper（`add_operation_log`、`find_question_by_id`、`query_questions` 等），跨 Repository 复用。

### 事务安全的批量操作

批量导入与错题本更新在单个 `rusqlite::Transaction` 内执行。任一 SQL 失败自动回滚整批操作——不会留下半成品数据。错题本更新包含：孤儿记录清理、错误次数 upsert、正确次数递增、达阈值删除，一次性原子完成。

### Async 命令的 `!Send` 两阶段模式

`DatabaseStore` 持有 `RefCell<Connection>`，因此是 `!Send`。每个 async Tauri 命令严格遵循两阶段模式：所有 DB 访问在 `.await` **之前**完成并析构 store，以满足 Rust 的 `Send` 约束，无需任何 unsafe 代码。

### 凭据处理

AI API Key 优先存入**系统密钥管理器**（Windows Credential Manager，通过 `keyring` crate）。若密钥库写入失败，或旧版本曾以明文存入 SQLite，应用会透明地回退到 SQLite，并在下次读取时尝试迁移。

> 完整设计说明和代码约束请参阅 [src-tauri/ARCHITECTURE.md](src-tauri/ARCHITECTURE.md)。

### 版本化 SQLite Schema 迁移

数据库使用 `schema_migrations` 表追踪已执行的迁移。`DatabaseStore::open` 在启动时运行待执行的迁移，操作幂等——重复打开已迁移的数据库不会重复执行。

### 前端数据层

React 渲染进程使用 **TanStack Query** 对 Tauri `invoke` 调用进行缓存、去重与后台刷新，统一收口在有类型的 `src/api/index.ts` 适配层。**Zod** 在边界处校验响应，提前捕获 Rust 与 TypeScript 之间的 Schema 漂移。

---

## 架构

```
┌──────────────────────────────────────────┐
│  React 18（渲染进程）                     │
│  TanStack Query + Zod 类型化 invoke 层    │
└──────────────────┬───────────────────────┘
                   │  Tauri IPC (invoke)
┌──────────────────▼───────────────────────┐
│  Command 层  (src/commands/)             │  薄层：解析 → service → 返回
├──────────────────────────────────────────┤
│  Service 层  (src/services/)             │  业务规则，多 Repo 协调
├──────────────────────────────────────────┤
│  Repository 层 (src/database/            │  通过 with_connection /
│                 repositories/)           │  with_transaction 直接执行 SQL
├──────────────────────────────────────────┤
│  DatabaseStore  (RefCell<Connection>)    │  连接生命周期 + Schema 迁移
└──────────────────┬───────────────────────┘
                   │
              SQLite（bundled rusqlite）
```

**核心约定**
- Command 和 Service 文件中不允许出现 SQL。
- Repository 只调用 `with_connection` / `with_transaction`，不调用 DatabaseStore 领域方法。
- 所有 `!Send` 类型必须在 `.await` 之前析构。

---

## 技术栈

| 层 | 技术 |
|---|---|
| 桌面框架 | Tauri 2 |
| 前端框架 | React 18 + React Router 6 |
| 数据请求 | TanStack Query 5 |
| Schema 校验 | Zod 4 |
| 构建工具 | Vite 5 |
| 样式方案 | Tailwind CSS + PostCSS |
| 后端语言 | Rust（edition 2021） |
| 数据库 | SQLite via `rusqlite` 0.32（bundled） |
| HTTP 客户端 | `reqwest` 0.13（rustls，无 OpenSSL） |
| 凭据存储 | `keyring` 3（Windows Credential Manager） |
| 动画 | Framer Motion 11 |
| 图表 | Recharts 2 |
| Markdown + 公式 | react-markdown 10 + KaTeX |
| CSV | PapaParse（前端）+ `csv` crate（Rust） |
| 图标 | lucide-react |

---

## 快速开始

### 环境要求

- **Node.js** ≥ 18，**npm** ≥ 9
- **Rust** stable（通过 [rustup](https://rustup.rs/) 安装）
- **Windows WebView2 Runtime**（Windows 10 21H2+ 和 Windows 11 已预装）

### 安装

```bash
npm install
```

### 开发运行

```bash
# 完整桌面应用（Vite 开发服务器 + Tauri 窗口）
npm run tauri:dev

# 仅渲染进程预览（无 Tauri IPC）
npm run dev          # 访问 http://localhost:5173
```

### 构建

```bash
# Tauri release 构建 + Windows NSIS 安装包
npm run tauri:build
# 产物：src-tauri/target/release/bundle/nsis/QuestPilot_<version>_x64-setup.exe
```

### 下载预构建安装包

[上游发布页](https://github.com/Congmoow/QuestPilot/releases) 提供原版安装包。如需本文介绍的修改版功能，请按上面的步骤运行或构建本仓库源码。

---

## 配置

### AI API

进入**系统设置 → AI API 配置**：

| 字段 | 说明 |
|---|---|
| **提供商** | OpenAI、Claude、Gemini、DeepSeek、千问，或任意 OpenAI 兼容自定义端点 |
| **API 地址** | 预设自动填充；自定义模式可填写任意 Base URL |
| **API Key** | 优先存入系统密钥管理器；不可用时回退到 SQLite，并兼容旧版本的迁移 |
| **模型** | 如 `gpt-4o-mini`、`claude-3-5-sonnet-20241022`、`gemini-1.5-pro` |

Claude 和 Gemini 走各自专用请求格式；其他提供商使用 `/v1/chat/completions`。

### 错题本阈值

**系统设置 → 错题本设置** — 设置"连续答对多少次后自动移除错题"（默认 3 次）。

---

## 数据存储

所有数据本地存储于 `%APPDATA%\com.questpilot.desktop\questpilot.db`，不会自动上传。

**旧版迁移**：首次启动时，应用会查找旧 Electron 版本遗留的 `questpilot.db` 或 `question-bank.db` 并自动迁移。如新数据库已有用户数据，设置页提供手动备份替换流程。

---

## 测试

```bash
# Rust 集成测试
npm run test:rust          # 等价于：cargo test --manifest-path src-tauri/Cargo.toml

# 前端单元 + API 契约测试
npm test                   # 等价于：vitest run

# 仅桌面 invoke API 契约测试
npm run test:api-contract

# Playwright 端到端测试
npm run test:e2e
```

测试布局：

| 测试套件 | 位置 | 覆盖内容 |
|---|---|---|
| Rust 集成测试 | `src-tauri/tests/` | Repository CRUD、Schema 迁移、旧版迁移、错题本工作流 |
| 单元/契约测试 | `tests/unit/` | 运行时适配器归一化、API 类型契约 |
| 端到端测试 | `tests/e2e/` | 完整用户流程（Playwright） |

---

## 路线图

- 补充更多 Repository 层集成测试
- 完善备份与恢复工作流
- 支持更多导入格式（如 Markdown）
- 探索更丰富的练习分析与间隔重复策略

---

## 贡献

欢迎提交 Issue 和 Pull Request。建议 PR 包含：

- **改动说明** — 做了什么与为什么
- **截图** — 涉及 UI 的改动
- **验证步骤** — 如何测试

---

## 许可证

本项目仅供学习、课程作业、技术交流和个人研究参考使用。
具体限制与免责声明请查看仓库根目录的 [`LICENSE`](LICENSE) 文件。
