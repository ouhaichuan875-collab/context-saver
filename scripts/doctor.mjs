#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSettings, getStateFilePath } from './lib/config.mjs';
import { detectPythonCommand, getDefaultVaultBase } from './lib/runtime.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pluginRoot = path.resolve(__dirname, '..');

function checkDirWritable(dirPath) {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
    const probe = path.join(dirPath, `.probe_${process.pid}_${Date.now()}`);
    fs.writeFileSync(probe, 'ok', 'utf8');
    fs.unlinkSync(probe);
    return { ok: true, path: dirPath };
  } catch (err) {
    return { ok: false, path: dirPath, error: err?.message || String(err) };
  }
}

function main() {
  const argv = process.argv.slice(2);
  const asJson = argv.includes('--json');
  const noWriteCheck = argv.includes('--no-write-check');
  const homeIdx = argv.indexOf('--home');
  const homeDir = homeIdx >= 0 && argv[homeIdx + 1] ? path.resolve(argv[homeIdx + 1]) : os.homedir();

  const nodeMajor = Number(process.versions.node.split('.')[0]) || 0;
  const pyInfo = detectPythonCommand(true);
  const settingsPath = path.join(pluginRoot, 'settings.json');
  const settings = loadSettings(pluginRoot);

  let settingsValid = false;
  try {
    JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    settingsValid = true;
  } catch {
    settingsValid = false;
  }

  const vaultBase = getDefaultVaultBase();
  const stateFile = getStateFilePath(pluginRoot);

  const report = {
    ok: nodeMajor >= 18 && settingsValid,
    platform: process.platform,
    node: {
      ok: nodeMajor >= 18,
      version: process.versions.node,
      requirement: '>=18.0.0',
    },
    python: {
      ok: Boolean(pyInfo),
      command: pyInfo ? [pyInfo.cmd, ...pyInfo.prefixArgs].join(' ') : null,
      version: pyInfo?.version || null,
      note: pyInfo
        ? 'Office (.docx/.pptx/.xlsx) text extraction enabled.'
        : 'Python 3 not found; attachments still archive safely, but Office text extraction is skipped.',
    },
    settings: {
      ok: settingsValid,
      path: settingsPath,
      enabled: settings.enabled,
      preset: settings.preset,
      language: settings.language,
      redactionMode: settings.redaction?.mode || 'mask',
      thresholds: {
        softTokens: settings.softTokens,
        softSteps: settings.softSteps,
        hardTokens: settings.hardTokens,
        hardSteps: settings.hardSteps,
      },
    },
    storage: noWriteCheck
      ? { skipped: true, vaultBase, stateFile }
      : {
          vault: checkDirWritable(vaultBase),
          stateDir: checkDirWritable(path.dirname(stateFile)),
        },
    detectedAgents: {
      antigravityConfigDir: fs.existsSync(path.join(homeDir, '.gemini', 'config')),
      antigravityRpcActive: Boolean(
        process.env.ANTIGRAVITY_LS_ADDRESS && process.env.ANTIGRAVITY_CSRF_TOKEN
      ),
      claudeDir: fs.existsSync(path.join(homeDir, '.claude')),
      codexDir: fs.existsSync(path.join(homeDir, '.codex')),
    },
  };

  if (!noWriteCheck && (!report.storage.vault.ok || !report.storage.stateDir.ok)) {
    report.ok = false;
  }

  if (asJson) {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    process.exit(report.ok ? 0 : 1);
  }

  const mark = (ok) => (ok ? '[OK]' : '[FAIL]');
  const lines = [
    'Context Saver Doctor',
    '--------------------',
    `${mark(report.node.ok)} Node.js: v${report.node.version} (requires ${report.node.requirement})`,
    `${pyInfo ? '[OK]' : '[WARN]'} Python 3: ${pyInfo ? `${pyInfo.version} (${report.python.command})` : report.python.note}`,
    `${mark(report.settings.ok)} Settings: preset=${report.settings.preset}, language=${report.settings.language}, redaction=${report.settings.redactionMode}`,
  ];
  if (!noWriteCheck) {
    lines.push(`${mark(report.storage.vault.ok)} Vault writable: ${report.storage.vault.path}`);
    lines.push(`${mark(report.storage.stateDir.ok)} State writable: ${report.storage.stateDir.path}`);
  }
  lines.push(
    `[INFO] Detected agents: Antigravity=${report.detectedAgents.antigravityConfigDir}, ClaudeCode=${report.detectedAgents.claudeDir}, CodexCLI=${report.detectedAgents.codexDir}`
  );
  process.stdout.write(lines.join('\n') + '\n');
  process.exit(report.ok ? 0 : 1);
}

main();
