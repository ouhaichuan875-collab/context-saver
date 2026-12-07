# Context Saver

**面向 Antigravity、Claude Code 与 OpenAI Codex CLI 的零额度上下文监测与全资产无损接力插件。**

[English](./README.md) | 简体中文

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](https://nodejs.org/)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-success.svg)](#)

长对话既会引发 **Context Rot（上下文腐烂，推理精度下降、忘掉前期约束）**，又会让每轮配额/Token 消耗滚雪球式暴涨。内置 `/compact` 属于有损压缩，而传统纯文本 `HANDOFF.md` 方案往往会弄丢直接粘贴的截图、上传的 PDF 以及 Word/PPT/Excel 文档。

**Context Saver** 在对话未达拐点前**完全静默（0 额外 Token 注入）**，到达阈值后才智能触发提醒，一键完成**全资产持久化归档、Office 零依赖纯文本镜像提取、密钥自动脱敏与高保真无损换窗接力**。

---

## 核心特性

- **真·零额度监测**：本地 Node.js Hook（Antigravity 使用 `PreInvocation`；Claude Code / Codex CLI 使用 `UserPromptSubmit` 与 `PreCompact`）读取会话日志体积与步数，未达阈值或冷却期内 0 注入，无常驻规则开销。
- **自动双语跟随（`language: "auto"`）**：零开销自动识别当前对话语种，中英文提示语、一键选择卡片与交接包正文自动切换。
- **独立持久化资产保险库**：自动捞取 `Ctrl+V` 粘贴截图、PDF、内联 base64 图片及 Office 文档至 `~/.context-saver/vault/`（脱离旧对话生命周期，旧对话删除不丢，60 天自动清理过期目录）。
- **零第三方依赖 Office 文本提取**：内置纯 Python 标准库提取器，自动将 `.docx`（段落+表格）、`.pptx`（分页+演讲者备注）、`.xlsx`（解析真实 Sheet 名 + 稀疏列对齐）转为 `.extracted.txt`，新会话可直接 `read_file` 秒读。
- **隐私密钥脱敏护栏**：在生成清单和交接包前自动扫描/遮罩常见 API Key、GitHub Token、Bearer 凭证与私钥块（支持 `mask` / `warn` / `off` 三档）。
- **一键闭环建窗 & 跨 Agent 接力**：
  - **Antigravity**：弹出 `ask_question` 一键点选卡片 → 自动创建同项目新对话、双端规范命名、继承当前模型档位（防静默降级 `flash`）、可选归档旧对话；若本地 RPC 不可用则自动优雅降级为导出模式。
  - **Claude Code & OpenAI Codex CLI**：自动导出脱敏后的持久化 `HANDOFF.md` 与保险库清单，附带可直接执行的新会话接力命令——同时支持 **跨 Agent 无缝接力**（例如 Antigravity → Claude Code / Codex CLI）。

---

## 三端能力对比

| 能力维度 | Antigravity | Claude Code | OpenAI Codex CLI |
| :--- | :---: | :---: | :---: |
| 零额度上下文监测 Hook | `PreInvocation` | `UserPromptSubmit` / `PreCompact` | `UserPromptSubmit` / `PreCompact` |
| `auto` 自动中英文切换 | 支持 | 支持 | 支持 |
| 独立保险库 + Office `.extracted.txt` | 自动（`.user_uploaded` + 日志） | 日志 base64 + `--files` | 日志 base64 + `--files` |
| 密钥自动脱敏（`mask`/`warn`/`off`） | 支持 | 支持 | 支持 |
| 一键双端命名建窗 + 模型继承 | 支持（含自动降级） | 便携 `HANDOFF.md` + CLI 接力命令 | 便携 `HANDOFF.md` + CLI 接力命令 |

---

## 工作原理

```mermaid
flowchart LR
    U[用户发起新一轮] --> H[check-context.mjs<br/>本地零开销检测]
    H -->|未达阈值 / 冷却期内| S[静默放行：0 Token 注入]
    H -->|达到软/硬阈值| N[注入极短提醒<br/>自动匹配中/英文]
    N -->|用户确认迁移| A[collect-handoff-assets.mjs]
    A --> V[~/.context-saver/vault/<br/>截图 / PDF / Git / Artifacts]
    A --> P[extract_office.py<br/>.docx / .pptx / .xlsx -> .extracted.txt]
    V --> R[redact.mjs<br/>API Key 与私钥脱敏]
    P --> R
    R --> C[create-handoff-conversation.mjs]
    C -->|Antigravity 本地 RPC| AGY[自动双端命名新建对话<br/>+ 继承模型档位]
    C -->|Claude / Codex / 降级| EXP[导出便携 HANDOFF.md<br/>+ 一键接力 CLI 命令]
```

---

## 安装方式

### 环境要求
- **Node.js >= 18**（必需，零 npm 运行时依赖）
- **Python 3**（可选，用于零依赖提取 `.docx` / `.pptx` / `.xlsx` 文本镜像）

### 方式一：Antigravity 原生一键安装
```bash
agy plugin install https://github.com/ouhaichuan875-collab/context-saver
```

### 方式二：跨平台通用安装器（支持 Antigravity / Claude Code / Codex CLI）
```bash
git clone https://github.com/ouhaichuan875-collab/context-saver.git
cd context-saver

# 先预览安装动作，不改动任何文件
node scripts/install.mjs --target all --dry-run

# 按需安装单端或全端（增量合并 Hook，不覆盖你原有的其他配置）
node scripts/install.mjs --target antigravity
node scripts/install.mjs --target claude
node scripts/install.mjs --target codex
# 或一次性全装：node scripts/install.mjs --target all
```

随时运行一键环境体检：
```bash
node scripts/doctor.mjs
```

> **Codex CLI 用户提示**：首次注册 `~/.codex/hooks.json` 后，Codex CLI 可能会提示你确认并信任新增的本地 Hook 命令。

---

## 配置说明（`settings.json`）

修改 `settings.json` 即时生效，无需重启：

| 预设名 (`preset`) | 轻提醒 | 强提醒 | 冷却周期 | 适用场景 |
| :--- | :---: | :---: | :---: | :--- |
| `aggressive` | `50K tokens / 50 步` | `90K tokens / 90 步` | `25 步 / 25K` | 轻量对话、更积极控耗 |
| `balanced`（默认） | `80K tokens / 80 步` | `130K tokens / 130 步` | `35 步 / 35K` | 绝大多数工程开发与深度讨论 |
| `deep-project` | `120K tokens / 120 步` | `180K tokens / 180 步` | `45 步 / 45K` | 大型多文件重构与长文档精读 |

常用配置项：
- `"language"`：`"auto"`（默认自动跟随）、`"zh"` 或 `"en"`
- `"oneClickCard"`：`true`（Antigravity 弹出 `ask_question` 一键卡片）或 `false`（末尾纯文本提醒）
- `"fallbackModel"`：`"pro"`（无法继承原模型时的兜底档位）
- `"redaction": { "mode": "mask" }`（`"mask"` 自动遮罩 / `"warn"` 仅告警 / `"off"` 关闭）

---

## 运行测试

零第三方测试依赖，克隆即可跑全量测试：

```bash
npm test
python -m unittest discover -s tests -p "test_*.py" -v
```

---

## 兼容性与原理说明

- Hook 监测采用本地日志文件字节估算（`bytes / bytesPerToken`）结合步数统计，确保零额外 LLM 消耗与毫秒级响应。
- Antigravity 一键建新对话依赖运行时环境变量暴露的本地 `ConversationService` RPC（`ANTIGRAVITY_LS_ADDRESS`、`ANTIGRAVITY_CSRF_TOKEN`）。若未来版本协议变更或环境变量缺失，脚本会自动降级为导出脱敏 `HANDOFF.md` 与保险库路径，不会丢失任何成果。

---

## 开源协议

[MIT](./LICENSE) © 2026 **ocean**
