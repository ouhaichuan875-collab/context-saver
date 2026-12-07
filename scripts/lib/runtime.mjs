import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function uriToLocalPath(uri) {
  if (!uri) return '';
  const raw = String(uri).trim();
  if (!raw) return '';

  if (/^file:\/\//i.test(raw)) {
    try {
      return path.normalize(fileURLToPath(raw));
    } catch {
      // Fallback for non-standard file:// strings
      let p = decodeURIComponent(raw.replace(/^file:\/\//i, ''));
      if (/^\/[A-Za-z]:[\\/]/.test(p)) {
        p = p.slice(1);
      }
      return path.normalize(p);
    }
  }

  return path.normalize(raw);
}

export function normalizePathKey(filePath) {
  const norm = path.normalize(String(filePath || ''));
  return process.platform === 'win32' ? norm.toLowerCase() : norm;
}

let cachedPython;

export function detectPythonCommand(forceRefresh = false) {
  if (cachedPython !== undefined && !forceRefresh) {
    return cachedPython;
  }

  const candidates =
    process.platform === 'win32'
      ? [
          { cmd: 'python', prefixArgs: [] },
          { cmd: 'py', prefixArgs: ['-3'] },
          { cmd: 'python3', prefixArgs: [] },
        ]
      : [
          { cmd: 'python3', prefixArgs: [] },
          { cmd: 'python', prefixArgs: [] },
        ];

  for (const cand of candidates) {
    try {
      const out = execFileSync(cand.cmd, [...cand.prefixArgs, '--version'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 5000,
      }).trim();
      if (/Python\s+3\./i.test(out)) {
        cachedPython = { ...cand, version: out };
        return cachedPython;
      }
    } catch {
      // try next candidate
    }
  }

  cachedPython = null;
  return null;
}

export function detectAgentFromPayload(payload = {}) {
  if (!payload || typeof payload !== 'object') return 'antigravity';
  if ('conversationId' in payload || 'initialNumSteps' in payload || 'invocationNum' in payload) {
    return 'antigravity';
  }
  if ('hook_event_name' in payload || 'session_id' in payload || 'transcript_path' in payload) {
    const tp = String(payload.transcript_path || '').toLowerCase();
    if ('turn_id' in payload || tp.includes('.codex')) {
      return 'codex';
    }
    return 'claude';
  }
  return 'generic';
}

export function getDefaultVaultBase() {
  if (process.env.CONTEXT_SAVER_VAULT) {
    return path.resolve(process.env.CONTEXT_SAVER_VAULT);
  }
  return path.join(os.homedir(), '.context-saver', 'vault');
}
