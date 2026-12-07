#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const COPY_ITEMS = [
  'plugin.json',
  'hooks.json',
  'settings.json',
  'package.json',
  'LICENSE',
  'README.md',
  'README_zh.md',
  'scripts',
  'skills',
];

function parseArgs(argv) {
  const args = {
    target: 'all',
    dryRun: false,
    uninstall: false,
    home: os.homedir(),
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--target' && argv[i + 1]) args.target = argv[++i].toLowerCase();
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--uninstall') args.uninstall = true;
    else if (a === '--home' && argv[i + 1]) args.home = path.resolve(argv[++i]);
  }
  return args;
}

function copyFiltered(src, dst) {
  const base = path.basename(src);
  if (['.git', '.state', '__pycache__', 'node_modules', 'tests'].includes(base)) {
    return;
  }
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyFiltered(path.join(src, entry), path.join(dst, entry));
    }
  } else if (st.isFile()) {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
  }
}

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return {};
  }
}

function mergeHookEntries(existingObj, agent, commandStr, uninstall = false) {
  const next = { ...existingObj };
  next.hooks = next.hooks && typeof next.hooks === 'object' ? { ...next.hooks } : {};

  const events = ['UserPromptSubmit', 'PreCompact'];
  for (const ev of events) {
    const list = Array.isArray(next.hooks[ev]) ? [...next.hooks[ev]] : [];
    const filtered = list.filter((entry) => {
      const hooksArr = Array.isArray(entry?.hooks) ? entry.hooks : [];
      return !hooksArr.some((h) => String(h?.command || '').includes('check-context.mjs'));
    });

    if (!uninstall) {
      filtered.push({
        matcher: ev === 'UserPromptSubmit' ? '' : '',
        hooks: [
          {
            type: 'command',
            command: commandStr,
            timeout: 5,
          },
        ],
      });
    }

    if (filtered.length > 0) {
      next.hooks[ev] = filtered;
    } else {
      delete next.hooks[ev];
    }
  }
  return next;
}

function installRuntime(runtimeDir, dryRun, actions) {
  actions.push(`Copy runtime files -> ${runtimeDir}`);
  if (dryRun) return;
  fs.mkdirSync(runtimeDir, { recursive: true });
  for (const item of COPY_ITEMS) {
    const src = path.join(repoRoot, item);
    if (fs.existsSync(src)) {
      copyFiltered(src, path.join(runtimeDir, item));
    }
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const validTargets = ['antigravity', 'claude', 'codex', 'all'];
  if (!validTargets.includes(args.target)) {
    throw new Error(`Invalid --target "${args.target}". Use: ${validTargets.join(', ')}`);
  }

  const targets =
    args.target === 'all' ? ['antigravity', 'claude', 'codex'] : [args.target];
  const actions = [];
  const runtimeDir = path.join(args.home, '.context-saver', 'runtime');
  const checkScriptPath = path.join(runtimeDir, 'scripts', 'check-context.mjs');

  if (targets.includes('antigravity')) {
    const dst = path.join(args.home, '.gemini', 'config', 'plugins', 'context-saver');
    if (args.uninstall) {
      actions.push(`[antigravity] Remove ${dst}`);
      if (!args.dryRun && fs.existsSync(dst)) {
        fs.rmSync(dst, { recursive: true, force: true });
      }
    } else {
      actions.push(`[antigravity] Install plugin -> ${dst}`);
      if (!args.dryRun) {
        fs.mkdirSync(dst, { recursive: true });
        for (const item of COPY_ITEMS) {
          const src = path.join(repoRoot, item);
          if (fs.existsSync(src)) {
            copyFiltered(src, path.join(dst, item));
          }
        }
      }
    }
  }

  const needsSharedRuntime = targets.includes('claude') || targets.includes('codex');
  if (needsSharedRuntime && !args.uninstall) {
    installRuntime(runtimeDir, args.dryRun, actions);
  }

  if (targets.includes('claude')) {
    const skillDst = path.join(args.home, '.claude', 'skills', 'context-handoff');
    const settingsPath = path.join(args.home, '.claude', 'settings.json');
    const cmd = `node "${checkScriptPath}" --agent claude`;

    if (args.uninstall) {
      actions.push(`[claude] Remove skill ${skillDst}`);
      actions.push(`[claude] Remove hook entries from ${settingsPath}`);
      if (!args.dryRun) {
        if (fs.existsSync(skillDst)) fs.rmSync(skillDst, { recursive: true, force: true });
        if (fs.existsSync(settingsPath)) {
          const updated = mergeHookEntries(readJsonSafe(settingsPath), 'claude', cmd, true);
          fs.writeFileSync(settingsPath, JSON.stringify(updated, null, 2) + '\n', 'utf8');
        }
      }
    } else {
      actions.push(`[claude] Install skill -> ${skillDst}`);
      actions.push(`[claude] Merge UserPromptSubmit/PreCompact hooks -> ${settingsPath}`);
      if (!args.dryRun) {
        copyFiltered(path.join(repoRoot, 'skills', 'context-handoff'), skillDst);
        fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
        const updated = mergeHookEntries(readJsonSafe(settingsPath), 'claude', cmd, false);
        fs.writeFileSync(settingsPath, JSON.stringify(updated, null, 2) + '\n', 'utf8');
      }
    }
  }

  if (targets.includes('codex')) {
    const skillDst = path.join(args.home, '.codex', 'skills', 'context-handoff');
    const hooksPath = path.join(args.home, '.codex', 'hooks.json');
    const cmd = `node "${checkScriptPath}" --agent codex`;

    if (args.uninstall) {
      actions.push(`[codex] Remove skill ${skillDst}`);
      actions.push(`[codex] Remove hook entries from ${hooksPath}`);
      if (!args.dryRun) {
        if (fs.existsSync(skillDst)) fs.rmSync(skillDst, { recursive: true, force: true });
        if (fs.existsSync(hooksPath)) {
          const updated = mergeHookEntries(readJsonSafe(hooksPath), 'codex', cmd, true);
          fs.writeFileSync(hooksPath, JSON.stringify(updated, null, 2) + '\n', 'utf8');
        }
      }
    } else {
      actions.push(`[codex] Install skill -> ${skillDst}`);
      actions.push(`[codex] Merge UserPromptSubmit/PreCompact hooks -> ${hooksPath}`);
      if (!args.dryRun) {
        copyFiltered(path.join(repoRoot, 'skills', 'context-handoff'), skillDst);
        fs.mkdirSync(path.dirname(hooksPath), { recursive: true });
        const updated = mergeHookEntries(readJsonSafe(hooksPath), 'codex', cmd, false);
        fs.writeFileSync(hooksPath, JSON.stringify(updated, null, 2) + '\n', 'utf8');
      }
    }
  }

  process.stdout.write(
    JSON.stringify(
      {
        ok: true,
        dryRun: args.dryRun,
        uninstall: args.uninstall,
        targets,
        actions,
      },
      null,
      2
    ) + '\n'
  );
}

main();
