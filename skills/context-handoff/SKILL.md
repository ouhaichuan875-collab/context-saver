---
name: context-handoff
description: >-
  Distill a long session into a high-fidelity lossless handoff packet with automatic
  persistent archiving of pasted screenshots, PDFs, and Office files (.docx/.pptx/.xlsx
  with plain-text mirrors), secret redaction, runtime/Git pre-flight checks, and
  one-click named session creation (Antigravity) or portable HANDOFF.md export
  (Claude Code / OpenAI Codex CLI / cross-agent). Activate when the user clicks the
  handoff card, accepts a Context Saver notice, or asks to hand off / migrate / start a
  fresh session ("context-handoff", "handoff", "一键迁移", "迁移对话", "开新对话接力", "省额度").
---

# Lossless Context Handoff Skill (`context-handoff` v3.0)

**Core goal:** Cut 85%–95% of redundant history tokens while keeping the next session's reasoning accuracy, memory fidelity, and file/media accessibility equal to or better than the current session.

**Language Rule (`auto`):** Always write the handoff packet, conversation titles, and final user summary in the **same language the user is currently using** (e.g., Simplified Chinese for Chinese conversations, English for English conversations).

---

## 1. Pre-flight Audit (Mandatory Before Writing Handoff)

Complete these 3 checks before drafting the handoff packet:

1. **Archive all attachments, pasted images, artifacts, and Git state:**
   Locate `collect-handoff-assets.mjs` in the installed plugin/runtime directory (typically `~/.gemini/config/plugins/context-saver/scripts/` on Antigravity or `~/.context-saver/runtime/scripts/` on Claude Code / Codex CLI) and run it:

   - **macOS / Linux (`bash` / `zsh`):**
     ```bash
     SCRIPT=$( [ -f "$HOME/.gemini/config/plugins/context-saver/scripts/collect-handoff-assets.mjs" ] && echo "$HOME/.gemini/config/plugins/context-saver/scripts/collect-handoff-assets.mjs" || echo "$HOME/.context-saver/runtime/scripts/collect-handoff-assets.mjs" )
     node "$SCRIPT"
     ```
   - **Windows (`PowerShell`):**
     ```powershell
     $script = if (Test-Path "$env:USERPROFILE\.gemini\config\plugins\context-saver\scripts\collect-handoff-assets.mjs") { "$env:USERPROFILE\.gemini\config\plugins\context-saver\scripts\collect-handoff-assets.mjs" } else { "$env:USERPROFILE\.context-saver\runtime\scripts\collect-handoff-assets.mjs" }
     node $script
     ```
   - **Claude Code / Codex CLI / Explicit files:** Pass `--transcript "<path>"` and/or `--files "<file1>,<file2>"` when archiving specific transcripts or Office/PDF files.

2. **Check ephemeral runtime state (background tasks / timers / subagents / browser):**
   - If there are running dev servers, builds, scheduled tasks, active subagents, or unsaved browser sessions, **explicitly inform the user that live processes do not transfer to a new session**:
     - Wait for critical file-producing jobs to finish before migrating, or
     - Record port numbers, PIDs (if known), and restart commands in the handoff packet.

3. **Record external paths and legacy formats:**
   - Include absolute paths and extracted hard parameters for any external files referenced outside uploads (e.g., desktop PDFs, CAD/simulation files, legacy `.doc`/`.ppt` or scanned PDFs).

---

## 2. Dual Naming Convention (Antigravity)

Never use vague titles like "Continue" or "New Chat":
- **New session title (`--title`):**
  - English: `[Handoff] <Project/Topic> - <Next Milestone>`
  - Chinese: `【接力】<核心项目或主题> - <下一阶段具体目标>`
- **Current session title (`--old-title`):**
  - English: `<Project/Topic> (Checkpoint - Handed Off)`
  - Chinese: `<核心项目或主题>（阶段小结·已迁移）`

---

## 3. Six Rules for Lossless Quality

1. **Optimize signal-to-noise, not word count:** A **1,500–3,000 word/char (~2K–4K token)** high-fidelity packet is ~3% of a 100K-token session. Strip only noise (raw terminal spam, huge tool JSON, overwritten drafts); **preserve** logic chains, exact numbers, interfaces, and user constraints.
2. **Mandatory "Decisions & Pitfalls" section:** Document *why* A was chosen over B, plus every failed attempt, root cause, and environment limitation so the next session never repeats dead ends.
3. **Lossless multimodal & Office handoff:**
   - **Pasted screenshots & photos:** Cite persistent vault paths from `collect-handoff-assets.mjs`, upload order, user notes, and key observed values. Zero vision token cost until the next session needs `read_file`.
   - **PDFs:** Summarize verified metrics/clauses and attach vault paths + key page numbers.
   - **Word (`.docx`) / PPT (`.pptx`) / Excel (`.xlsx`):** Provide both the **original vault path** and the auto-generated **`.extracted.txt` plain-text mirror** for instant `read_file`.
4. **Multi-generation provenance chain:** Always keep the previous session link/ID and transcript path. If the current session is itself a handoff, **pass through** earlier vault paths and immutable constraints verbatim to prevent telephone-game drift.
5. **No silent model downgrade (Antigravity):** `create-handoff-conversation.mjs` inherits the recorded active model and falls back to `settings.fallbackModel` (default `pro`), never silently dropping to a lighter tier.
6. **Controllable startup guard (anti-runaway):**
   - If the user asked to migrate **and immediately execute step X** -> instruct the next session to read key anchor files and start step 1 directly.
   - If the user only asked to **migrate / prepare the new session** -> instruct the next session to digest the context, output a concise 3–5 line readiness brief, and **pause for user confirmation** before editing files or running heavy commands.

---

## 4. Standard Handoff Templates

### Template A: Engineering / Project / Debugging
```markdown
[Lossless Context Handoff]
- Provenance: Previous session <Title / Link / Session ID> | Transcript: `<absolute transcript path>`

## 1. Current Goal & Acceptance Criteria
- <Overall goal, active milestone, and definition of done>

## 2. Completed Progress & Architecture
- <Completed work, key interfaces, schemas, parameters, and invariants>

## 3. Key Decisions & Rationale (Why A over B)
- <Important trade-offs, user preferences, and non-negotiable constraints>

## 4. Pitfalls & Ruled-Out Approaches (Do Not Repeat)
- <Failed attempts, exact error root causes, version/OS/permission limits>

## 5. Code Anchors, Git & Runtime Snapshot
- Environment: <Workspace path, Node/Python/toolchain versions, test/run commands, active ports>
- Git: <Current branch and uncommitted changes summary>
- Key files:
  - `<absolute path>`: <role / changes / verification status>

## 6. Archived Attachments, Screenshots & Office Docs (Persistent Vault)
- <Summary from collect-handoff-assets.mjs with vault paths, `.extracted.txt` mirrors, and extracted key numbers>
- <Relevant Artifacts paths>

## 7. Next Steps
1. <Step 1>
2. <Follow-up steps and open questions>

## Startup Instruction
<Choose one based on user intent:
- Immediate execution: "Read the most relevant anchor files in Sections 5-6 and proceed directly with Section 7 Step 1 without repeating this handoff."
- Pause & confirm: "Digest this handoff (read-only verification only if needed), reply with a 3-5 line readiness summary, and wait for my next instruction before editing files or running heavy commands.">
```

### Template B: Discussion / Research / Writing
```markdown
[Lossless Context Handoff]
- Provenance: Previous session <Title / Link / Session ID>

## 1. Topic, Background & Current Stage
- <What we are discussing/writing/learning and where we left off>

## 2. Core Arguments & Agreed Conclusions
- <Key thesis evolution, evidence, outlines, finalized sections>

## 3. Excluded Directions & Style Preferences
- <Rejected angles, desired tone, density, and structure>

## 4. Archived References & Screenshots (Persistent Vault)
- <Vault paths and extracted key points>

## 5. Next Point to Explore
- <Exact next question or section to continue>

Continue seamlessly with the same depth and tone without repeating the handoff background.
```

---

## 5. Execution Commands (Cross-Platform)

1. Write the drafted handoff packet to a temporary markdown file (e.g., `<Artifact Directory>/scratch/handoff.md` on Antigravity or `.context-saver-handoff.md`).
2. Run `create-handoff-conversation.mjs` (automatically applies configured secret redaction):
   - **Antigravity (one-click new conversation + dual naming + model inheritance):**
     ```bash
     # macOS / Linux
     node "$SCRIPT_DIR/create-handoff-conversation.mjs" \
       --title "[Handoff] <Topic> - <Next Milestone>" \
       --old-title "<Topic> (Checkpoint - Handed Off)" \
       --prompt-file "<handoff.md path>"
     ```
     ```powershell
     # Windows PowerShell
     node "$scriptDir\create-handoff-conversation.mjs" `
       --title "[Handoff] <Topic> - <Next Milestone>" `
       --old-title "<Topic> (Checkpoint - Handed Off)" `
       --prompt-file "<handoff.md path>"
     ```
     Optional flags: `--model <id>` (only if user explicitly overrides), `--archive-current` (when archiving old session), `--redact-mode <mask|warn|off>`.
   - **Claude Code / OpenAI Codex CLI / Cross-Agent Export:**
     Append `--export-only` (or let it auto-fallback when Antigravity RPC env vars are absent). It writes a redacted persistent `HANDOFF.md` and outputs ready-to-run resume commands (`claude "Read ... and continue."` / `codex "Read ... and continue."`).
3. Deliver to the user:
   - Clickable session link (Antigravity) **or** persistent `HANDOFF.md` path + resume command (Claude Code / Codex / fallback);
   - Concise audit summary: title, active model, archived attachment & Office extraction counts, secret redaction count (if any), and any un-transferred runtime process warnings.
