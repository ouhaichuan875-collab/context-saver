# Changelog

## [3.0.0] - 2026-12-07

### Added
- Multi-agent support for **Antigravity**, **Claude Code**, and **OpenAI Codex CLI** via a unified zero-dependency core (`scripts/check-context.mjs`, `scripts/collect-handoff-assets.mjs`, `scripts/create-handoff-conversation.mjs`).
- Auto language detection (`language: "auto" | "en" | "zh"`) for zero-overhead bilingual hook notices, cards, and handoff templates.
- Built-in secret redaction engine (`scripts/lib/redact.mjs`) with `mask` / `warn` / `off` modes.
- Cross-platform `scripts/doctor.mjs` diagnostics and `scripts/install.mjs` safe installer/uninstaller (with `--dry-run` and non-destructive hook merging).
- Enhanced `.xlsx` extraction in `scripts/extract_office.py` with real sheet names from `xl/workbook.xml` and sparse column alignment.
- Portable `--export-only` mode and automatic graceful fallback when Antigravity local RPC is unavailable.
- Zero-dependency Node.js + Python unit test suite and 3-OS GitHub Actions CI (`ubuntu-latest`, `macos-latest`, `windows-latest`).

### Fixed
- Fixed POSIX `file:///` URI leading-slash truncation by switching `uriToLocalPath` to `node:url`'s `fileURLToPath`.
- Fixed Python command portability across macOS/Linux/Windows (`python3` / `python` / `py -3` auto-detection).
- Fixed case-sensitive path deduplication on POSIX filesystems and `vaultDir` return consistency when only artifacts are present.
