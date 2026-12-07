#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSettings, getStateFilePath, loadState, saveState } from './lib/config.mjs';
import { detectLanguage, formatMetrics, buildHookInstruction } from './lib/i18n.mjs';
import { detectAgentFromPayload } from './lib/runtime.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pluginRoot = path.resolve(__dirname, '..');

function parseCliAgent(argv) {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--agent' && argv[i + 1]) {
      return argv[i + 1].toLowerCase();
    }
  }
  return '';
}

function emitAntigravity(obj) {
  process.stdout.write(JSON.stringify(obj));
}

function emitHookOutput(agent, eventName, instruction) {
  if (agent === 'antigravity') {
    if (!instruction) {
      emitAntigravity({});
      return;
    }
    emitAntigravity({
      injectSteps: [
        {
          systemMessage: {
            systemMessage: instruction,
          },
        },
      ],
    });
    return;
  }

  // Claude Code & OpenAI Codex CLI protocol:
  // Silent exit (empty stdout) when no context needs to be injected.
  if (!instruction) return;

  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: eventName || 'UserPromptSubmit',
        additionalContext: instruction,
      },
    })
  );
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8').trim();
}

function inspectTranscript(transcriptPath) {
  if (!transcriptPath || !fs.existsSync(transcriptPath)) {
    return { bytes: 0, lineCount: 0 };
  }
  try {
    const stat = fs.statSync(transcriptPath);
    const bytes = stat.size;
    // Fast newline count (capped at 16MB to stay well within hook timeout)
    let lineCount = 0;
    if (bytes > 0 && bytes <= 16 * 1024 * 1024) {
      const buf = fs.readFileSync(transcriptPath);
      for (let i = 0; i < buf.length; i++) {
        if (buf[i] === 0x0a) lineCount += 1;
      }
      if (buf[buf.length - 1] !== 0x0a) lineCount += 1;
    }
    return { bytes, lineCount };
  } catch {
    return { bytes: 0, lineCount: 0 };
  }
}

async function main() {
  const cliAgent = parseCliAgent(process.argv.slice(2));
  const settings = loadSettings(pluginRoot);
  const rawInput = await readStdin();

  if (!rawInput) {
    emitHookOutput(cliAgent || 'antigravity', 'PreInvocation', '');
    return;
  }

  const payload = JSON.parse(rawInput);
  const agent = cliAgent || detectAgentFromPayload(payload);
  const eventName =
    payload.hook_event_name || (agent === 'antigravity' ? 'PreInvocation' : 'UserPromptSubmit');

  const convId = payload.conversationId || payload.session_id || 'unknown';
  const statePath = getStateFilePath(pluginRoot);
  const state = loadState(statePath);
  const prev = state[convId] || {};

  const userInput = String(payload.lastUserInput ?? payload.prompt ?? '');
  const lang = detectLanguage(settings.language, userInput, prev.lang);

  // Record active model and detected language for handoff inheritance (zero LLM overhead)
  const modelName =
    typeof payload.modelName === 'string'
      ? payload.modelName.trim()
      : typeof payload.model === 'string'
        ? payload.model.trim()
        : '';

  if ((modelName && modelName !== prev.modelName) || lang !== prev.lang) {
    state[convId] = {
      ...prev,
      modelName: modelName || prev.modelName || '',
      lang,
      updatedAt: Date.now(),
    };
    saveState(statePath, state);
  }

  if (!settings.enabled) {
    emitHookOutput(agent, eventName, '');
    return;
  }

  // For Antigravity PreInvocation, only evaluate on first invocation of each user turn
  if (
    agent === 'antigravity' &&
    typeof payload.invocationNum === 'number' &&
    payload.invocationNum > 1
  ) {
    emitHookOutput(agent, eventName, '');
    return;
  }

  // Skip if user is already explicitly asking for handoff or compaction
  if (
    eventName !== 'PreCompact' &&
    /(一键迁移|迁移对话|迁移聊天|开个?新对话|开新窗口|context-handoff|\/compact|\bhandoff\b|hand off|new session)/i.test(
      userInput
    )
  ) {
    emitHookOutput(agent, eventName, '');
    return;
  }

  const transcriptPath = payload.transcriptPath || payload.transcript_path || '';
  const { bytes, lineCount } = inspectTranscript(transcriptPath);
  const steps =
    typeof payload.initialNumSteps === 'number'
      ? payload.initialNumSteps
      : lineCount;

  const estTokens = bytes > 0 ? Math.round(bytes / (settings.bytesPerToken || 3.5)) : 0;

  let level = null;
  if (eventName === 'PreCompact') {
    if (estTokens > 0 || steps > 0) {
      level = estTokens >= settings.hardTokens || steps >= settings.hardSteps ? 'hard' : 'soft';
    }
  } else if (estTokens >= settings.hardTokens || steps >= settings.hardSteps) {
    level = 'hard';
  } else if (estTokens >= settings.softTokens || steps >= settings.softSteps) {
    level = 'soft';
  }

  if (!level) {
    emitHookOutput(agent, eventName, '');
    return;
  }

  if (eventName !== 'PreCompact' && prev.lastLevel) {
    const upgraded = prev.lastLevel === 'soft' && level === 'hard';
    const stepDelta = steps - (prev.lastSteps || 0);
    const tokenDelta = estTokens - (prev.lastEstTokens || 0);
    const cooledDown =
      stepDelta >= settings.cooldownSteps || tokenDelta >= settings.cooldownTokens;
    if (!upgraded && !cooledDown) {
      emitHookOutput(agent, eventName, '');
      return;
    }
  }

  state[convId] = {
    ...prev,
    modelName: modelName || prev.modelName || '',
    lang,
    lastLevel: level,
    lastSteps: steps,
    lastEstTokens: estTokens,
    remindCount: (prev.remindCount || 0) + 1,
    updatedAt: Date.now(),
  };
  saveState(statePath, state);

  const metrics = formatMetrics(estTokens, steps, lang);
  const instruction = buildHookInstruction({
    lang,
    level,
    metrics,
    oneClickCard: settings.oneClickCard,
    agent,
    eventName,
  });

  emitHookOutput(agent, eventName, instruction);
}

main().catch(() => {
  const cliAgent = parseCliAgent(process.argv.slice(2));
  emitHookOutput(cliAgent || 'antigravity', 'PreInvocation', '');
});
