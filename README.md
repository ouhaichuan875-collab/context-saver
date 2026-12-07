# Context Saver

**Zero-overhead context monitor and lossless multi-agent handoff plugin** for **Antigravity**, **Claude Code**, and **OpenAI Codex CLI**.

English | [简体中文](./README_zh.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](https://nodejs.org/)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-success.svg)](#)

Long AI coding sessions suffer from **context rot** (degrading reasoning accuracy, forgotten constraints) and snowballing token/quota costs. Standard `/compact` is lossy, while manual `HANDOFF.md` workflows drop pasted screenshots, uploaded PDFs, and Office spreadsheets/docs.

**Context Saver** stays completely silent (`0` extra tokens injected) until your session crosses a configurable threshold, then orchestrates a **lossless, secret-redacted handoff** with a persistent attachment vault and zero-dependency Office text extraction.

---

## Key Features

- **Zero-Overhead Monitoring:** Local Node.js hook (`PreInvocation` on Antigravity; `UserPromptSubmit` & `PreCompact` on Claude Code / Codex CLI) inspects transcript size and step count. Returns empty when below threshold or during cooldown—**no `always_on` prompt tax**.
- **Auto Language Detection (`language: "auto"`):** Automatically matches Chinese or English reminders, one-click cards, and handoff packets to the user's active conversation language.
- **Persistent Attachment & Multimodal Vault:** Automatically collects pasted screenshots (`Ctrl+V`), PDFs, inline base64 images, and Office files (`.docx` / `.pptx` / `.xlsx`) into `~/.context-saver/vault/` (survives old session deletion, auto-prunes after 60 days).
- **Zero-Dependency Office Text Mirrors:** Built-in stdlib Python 3 extractor converts `.docx` (paragraphs + tables), `.pptx` (slides + speaker notes), and `.xlsx` (real sheet names + column-aligned cells) into `.extracted.txt` mirrors for instant `read_file`.
- **Secret Redaction Guardrail:** Scans and masks leaked API keys, tokens, Bearer headers, and PEM private keys (`mask` / `warn` / `off`) before exporting or creating the next session.
- **One-Click Handoff & Cross-Agent Portability:**
  - **Antigravity:** Interactive `ask_question` card -> creates a named new conversation in the same project, inherits the active model (never silently downgrades to `flash`), optionally renames/archives the old session, with graceful fallback to portable export.
  - **Claude Code & OpenAI Codex CLI:** Exports a redacted `HANDOFF.md` + vault manifest with ready-to-run resume commands—even enabling **cross-agent handoff** (e.g., Antigravity -> Claude Code / Codex CLI).

---

## Multi-Agent Capability Matrix

| Capability | Antigravity | Claude Code | OpenAI Codex CLI |
| :--- | :---: | :---: | :---: |
| Zero-overhead context monitor hook | `PreInvocation` | `UserPromptSubmit` / `PreCompact` | `UserPromptSubmit` / `PreCompact` |
| Auto language (`en` / `zh` / `auto`) | Yes | Yes | Yes |
| Persistent attachment vault + Office `.extracted.txt` | Auto (`.user_uploaded` + transcript) | Transcript base64 + `--files` | Transcript base64 + `--files` |
| Secret redaction (`mask` / `warn` / `off`) | Yes | Yes | Yes |
| One-click named session + model inheritance | Yes (local RPC + auto fallback) | Portable `HANDOFF.md` + CLI resume | Portable `HANDOFF.md` + CLI resume |

---

## Architecture

```mermaid
flowchart LR
    U[User Turn] --> H[check-context.mjs<br/>0-token local check]
    H -->|Below threshold / Cooldown| S[Silent: 0 tokens injected]
    H -->|Threshold reached| N[Inject concise notice<br/>Auto EN / ZH]
    N -->|User approves handoff| A[collect-handoff-assets.mjs]
    A --> V[~/.context-saver/vault/<br/>Images, PDFs, Git, Artifacts]
    A --> P[extract_office.py<br/>.docx / .pptx / .xlsx -> .extracted.txt]
    V --> R[redact.mjs<br/>Mask API keys & secrets]
    P --> R
    R --> C[create-handoff-conversation.mjs]
    C -->|Antigravity RPC| AGY[Named New Conversation<br/>+ Model Inheritance]
    C -->|Claude / Codex / Fallback| EXP[Portable HANDOFF.md<br/>+ Resume CLI Command]
```

---

## Installation

### Prerequisites
- **Node.js >= 18** (required; zero npm runtime dependencies)
- **Python 3** (optional; enables zero-dependency `.docx` / `.pptx` / `.xlsx` text extraction)

### Option 1: Antigravity Native Install
```bash
agy plugin install https://github.com/ouhaichuan875-collab/context-saver
```

### Option 2: Universal Cross-Platform Installer (Antigravity / Claude Code / Codex CLI)
```bash
git clone https://github.com/ouhaichuan875-collab/context-saver.git
cd context-saver

# Preview planned changes without modifying any files
node scripts/install.mjs --target all --dry-run

# Install for one or all agents (merges hooks safely without overwriting existing hooks)
node scripts/install.mjs --target antigravity
node scripts/install.mjs --target claude
node scripts/install.mjs --target codex
# or: node scripts/install.mjs --target all
```

Verify your environment at any time:
```bash
node scripts/doctor.mjs
```

> **Note for OpenAI Codex CLI users:** Codex may ask you to review and trust newly registered hook commands in `~/.codex/hooks.json` on first run.

---

## Configuration (`settings.json`)

Edit `settings.json` to switch presets, language, or redaction policy (takes effect immediately, no restart required):

| Preset | Soft Threshold | Hard Threshold | Cooldown | Best For |
| :--- | :---: | :---: | :---: | :--- |
| `aggressive` | 50K tokens / 50 steps | 90K tokens / 90 steps | 25 steps / 25K | Lightweight tasks, strict quota control |
| `balanced` *(default)* | 80K tokens / 80 steps | 130K tokens / 130 steps | 35 steps / 35K | Daily engineering & deep discussions |
| `deep-project` | 120K tokens / 120 steps | 180K tokens / 180 steps | 45 steps / 45K | Large multi-file refactors & long docs |

Key options:
- `"language"`: `"auto"` (default), `"en"`, or `"zh"`
- `"oneClickCard"`: `true` (Antigravity `ask_question` card) or `false` (plain text reminder)
- `"fallbackModel"`: `"pro"` (Antigravity fallback if active model cannot be inherited)
- `"redaction": { "mode": "mask" }` (`"mask"`, `"warn"`, or `"off"`)

---

## Testing

Zero external test dependencies:

```bash
npm test
python3 -m unittest discover -s tests -p "test_*.py" -v
```

---

## Compatibility & Notes

- Token counts in hooks are estimated locally from transcript file size (`bytes / bytesPerToken`) to guarantee zero LLM overhead and sub-50ms execution.
- Antigravity one-click conversation creation uses the local `ConversationService` RPC exposed via runtime environment variables (`ANTIGRAVITY_LS_ADDRESS`, `ANTIGRAVITY_CSRF_TOKEN`). If those variables are absent or an upstream client changes the RPC schema, Context Saver automatically falls back to exporting a portable `HANDOFF.md` without losing any work.

---

## License

[MIT](./LICENSE) © 2026 **ocean**
