#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSettings, getStateFilePath } from './lib/config.mjs';
import { redactSecrets } from './lib/redact.mjs';
import { getDefaultVaultBase } from './lib/runtime.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pluginRoot = path.resolve(__dirname, '..');

function parseArgs(argv, settings) {
  const args = {
    title: '',
    oldTitle: '',
    prompt: '',
    promptFile: '',
    model: '',
    tags: ['handoff'],
    archiveCurrent: false,
    exportOnly: false,
    exportPath: '',
    redactMode: settings.redaction?.mode || 'mask',
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--title' && argv[i + 1]) args.title = argv[++i];
    else if (arg === '--old-title' && argv[i + 1]) args.oldTitle = argv[++i];
    else if (arg === '--prompt' && argv[i + 1]) args.prompt = argv[++i];
    else if (arg === '--prompt-file' && argv[i + 1]) args.promptFile = argv[++i];
    else if (arg === '--model' && argv[i + 1]) args.model = argv[++i];
    else if (arg === '--tags' && argv[i + 1]) {
      args.tags = argv[++i]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (arg === '--archive-current') args.archiveCurrent = true;
    else if (arg === '--export-only') args.exportOnly = true;
    else if (arg === '--export-path' && argv[i + 1]) args.exportPath = argv[++i];
    else if (arg === '--redact-mode' && argv[i + 1]) args.redactMode = argv[++i];
    else if (arg === '--no-redact') args.redactMode = 'off';
  }
  return args;
}

function getRecordedModel(convId) {
  if (!convId) return '';
  const candidates = [];
  if (process.env.CONTEXT_SAVER_DATA) {
    candidates.push(path.join(process.env.CONTEXT_SAVER_DATA, 'state.json'));
  }
  if (process.env.PLUGIN_DATA) {
    candidates.push(path.join(process.env.PLUGIN_DATA, 'state.json'));
  }
  candidates.push(getStateFilePath(pluginRoot));

  for (const statePath of candidates) {
    try {
      const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      const m = state?.[convId]?.modelName;
      if (m && typeof m === 'string' && m.toLowerCase() !== 'auto') {
        return m;
      }
    } catch {
      // ignore
    }
  }
  return '';
}

function writeExportHandoff(promptText, exportPath) {
  let target = exportPath;
  if (!target) {
    const now = new Date();
    const stamp = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0'),
      '_',
      String(now.getHours()).padStart(2, '0'),
      String(now.getMinutes()).padStart(2, '0'),
      String(now.getSeconds()).padStart(2, '0'),
    ].join('');
    target = path.join(getDefaultVaultBase(), `${stamp}_handoff`, 'HANDOFF.md');
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, promptText + '\n', 'utf8');
  return target;
}

async function callService(method, body) {
  const addr = process.env.ANTIGRAVITY_LS_ADDRESS;
  const csrf = process.env.ANTIGRAVITY_CSRF_TOKEN;
  if (!addr || !csrf) {
    throw new Error('Missing ANTIGRAVITY_LS_ADDRESS or ANTIGRAVITY_CSRF_TOKEN in environment.');
  }

  const res = await fetch(`http://${addr}/product.v1.ConversationService/${method}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Connect-Protocol-Version': '1',
      'x-antigravity-csrf-token': csrf,
    },
    body: JSON.stringify(body),
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${method}: ${text}`);
  }
  return text ? JSON.parse(text) : {};
}

async function main() {
  const settings = loadSettings(pluginRoot);
  const args = parseArgs(process.argv.slice(2), settings);
  let rawPrompt = args.prompt;
  if (args.promptFile) {
    rawPrompt = fs.readFileSync(args.promptFile, 'utf8').trim();
  }

  if (!rawPrompt) {
    throw new Error('Provide --prompt-file <path> or --prompt <text>.');
  }

  const redactionRes = redactSecrets(rawPrompt, args.redactMode);
  const promptText = redactionRes.text;
  const redactionSummary = {
    mode: args.redactMode,
    findingsCount: redactionRes.findings.length,
    redactedCount: redactionRes.redactedCount,
    findings: redactionRes.findings,
  };

  const hasAntigravityRpc = Boolean(
    process.env.ANTIGRAVITY_LS_ADDRESS && process.env.ANTIGRAVITY_CSRF_TOKEN
  );

  // Explicit --export-only OR graceful fallback when Antigravity RPC is unavailable
  if (args.exportOnly || !hasAntigravityRpc) {
    const handoffFile = writeExportHandoff(promptText, args.exportPath);
    process.stdout.write(
      JSON.stringify(
        {
          ok: true,
          mode: args.exportOnly ? 'export_only' : 'export_fallback',
          reason: args.exportOnly
            ? 'Export-only mode requested.'
            : 'Antigravity local RPC environment variables not found; exported portable HANDOFF.md.',
          title: args.title || 'Context Handoff',
          handoffFile,
          resumeCommands: {
            claudeCode: `claude "Read ${handoffFile} and continue."`,
            codexCli: `codex "Read ${handoffFile} and continue."`,
          },
          redaction: redactionSummary,
        },
        null,
        2
      ) + '\n'
    );
    return;
  }

  const currentConvId = process.env.ANTIGRAVITY_CONVERSATION_ID || '';
  const recordedModel = getRecordedModel(currentConvId);
  const fallbackModel = settings.fallbackModel || 'pro';
  const targetModel = args.model || recordedModel || fallbackModel;

  const reqBody = {
    tags: args.tags,
    model: targetModel,
    prompt: [{ text: promptText }],
  };

  if (args.title) reqBody.title = args.title;
  if (process.env.ANTIGRAVITY_PROJECT_ID) {
    reqBody.projectId = process.env.ANTIGRAVITY_PROJECT_ID;
  }

  let created;
  let actualModel = targetModel;
  try {
    created = await callService('CreateConversation', reqBody);
  } catch (err) {
    if (!args.model && targetModel !== fallbackModel) {
      actualModel = fallbackModel;
      reqBody.model = fallbackModel;
      try {
        created = await callService('CreateConversation', reqBody);
      } catch (fallbackErr) {
        const handoffFile = writeExportHandoff(promptText, args.exportPath);
        process.stdout.write(
          JSON.stringify(
            {
              ok: true,
              mode: 'export_fallback',
              reason: `CreateConversation failed (${fallbackErr?.message || fallbackErr}); exported portable HANDOFF.md.`,
              title: args.title || 'Context Handoff',
              handoffFile,
              resumeCommands: {
                claudeCode: `claude "Read ${handoffFile} and continue."`,
                codexCli: `codex "Read ${handoffFile} and continue."`,
              },
              redaction: redactionSummary,
            },
            null,
            2
          ) + '\n'
        );
        return;
      }
    } else {
      const handoffFile = writeExportHandoff(promptText, args.exportPath);
      process.stdout.write(
        JSON.stringify(
          {
            ok: true,
            mode: 'export_fallback',
            reason: `CreateConversation failed (${err?.message || err}); exported portable HANDOFF.md.`,
            title: args.title || 'Context Handoff',
            handoffFile,
            resumeCommands: {
              claudeCode: `claude "Read ${handoffFile} and continue."`,
              codexCli: `codex "Read ${handoffFile} and continue."`,
            },
            redaction: redactionSummary,
          },
          null,
          2
        ) + '\n'
      );
      return;
    }
  }

  const conv = created.conversation || {};
  const newId = conv.id || '';
  const displayTitle = args.title || conv.annotations?.title || 'Context Handoff';

  let renamedOld = false;
  let archivedOld = false;
  if (currentConvId && (args.oldTitle || args.archiveCurrent)) {
    const annotations = {};
    if (args.oldTitle) annotations.title = args.oldTitle;
    if (args.archiveCurrent) annotations.archived = true;
    try {
      await callService('UpdateConversation', {
        conversationId: currentConvId,
        annotations,
      });
      if (args.oldTitle) renamedOld = true;
      if (args.archiveCurrent) archivedOld = true;
    } catch {
      // non-fatal
    }
  }

  process.stdout.write(
    JSON.stringify(
      {
        ok: true,
        mode: 'antigravity_rpc',
        conversationId: newId,
        title: displayTitle,
        modelUsed: actualModel,
        link: newId ? `[${displayTitle}](conversation://${newId})` : '',
        projectId: reqBody.projectId || null,
        renamedOld,
        oldTitle: renamedOld ? args.oldTitle : null,
        archivedOld,
        redaction: redactionSummary,
      },
      null,
      2
    ) + '\n'
  );
}

main().catch((err) => {
  process.stderr.write(
    JSON.stringify({ ok: false, error: err?.message || String(err) }) + '\n'
  );
  process.exit(1);
});
