#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadSettings } from './lib/config.mjs';
import { redactSecrets } from './lib/redact.mjs';
import {
  uriToLocalPath,
  normalizePathKey,
  detectPythonCommand,
  getDefaultVaultBase,
} from './lib/runtime.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pluginRoot = path.resolve(__dirname, '..');
const extractPy = path.join(__dirname, 'extract_office.py');

function parseArgs(argv, settings) {
  const args = {
    agent: 'auto',
    conversationId: '',
    explicitConversationId: false,
    transcriptPath: '',
    extraFiles: [],
    cwd: process.cwd(),
    dryRun: false,
    vaultBase: getDefaultVaultBase(),
    maxAgeDays: settings.vaultMaxAgeDays || 60,
    redactMode: settings.redaction?.mode || 'mask',
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--agent' && argv[i + 1]) args.agent = argv[++i].toLowerCase();
    else if (a === '--conversation-id' && argv[i + 1]) {
      args.conversationId = argv[++i];
      args.explicitConversationId = true;
    } else if (a === '--transcript' && argv[i + 1]) args.transcriptPath = argv[++i];
    else if (a === '--files' && argv[i + 1]) {
      args.extraFiles.push(
        ...argv[++i]
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      );
    } else if (a === '--cwd' && argv[i + 1]) args.cwd = argv[++i];
    else if (a === '--vault-base' && argv[i + 1]) args.vaultBase = argv[++i];
    else if (a === '--max-age-days' && argv[i + 1]) args.maxAgeDays = Number(argv[++i]) || 60;
    else if (a === '--redact-mode' && argv[i + 1]) args.redactMode = argv[++i];
    else if (a === '--dry-run') args.dryRun = true;
  }

  // Only inherit ANTIGRAVITY_CONVERSATION_ID when user did not pass an explicit --transcript
  if (!args.explicitConversationId && !args.transcriptPath) {
    args.conversationId = process.env.ANTIGRAVITY_CONVERSATION_ID || '';
  }
  return args;
}

function cleanUserRequest(raw) {
  if (!raw) return '';
  const m = String(raw).match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/i);
  const text = (m ? m[1] : String(raw)).replace(/\s+/g, ' ').trim();
  return text.length > 140 ? text.slice(0, 140) + '...' : text;
}

function cleanupOldVaults(vaultBase, maxAgeDays) {
  if (!fs.existsSync(vaultBase)) return;
  const cutoff = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;
  for (const entry of fs.readdirSync(vaultBase, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const full = path.join(vaultBase, entry.name);
    try {
      const st = fs.statSync(full);
      if (st.mtimeMs < cutoff) {
        fs.rmSync(full, { recursive: true, force: true });
      }
    } catch {
      // ignore
    }
  }
}

function getGitSnapshot(cwd) {
  try {
    const inside = execFileSync('git', ['rev-parse', '--is-inside-work-tree'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (inside !== 'true') return null;

    const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();

    const statusRaw = execFileSync('git', ['status', '--short'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();

    const lines = statusRaw ? statusRaw.split(/\r?\n/) : [];
    return {
      branch,
      dirtyCount: lines.length,
      changes: lines.slice(0, 30),
      truncated: lines.length > 30,
    };
  } catch {
    return null;
  }
}

function extractOfficeText(srcFile, dstTxt, pyInfo) {
  const ext = path.extname(srcFile).toLowerCase();
  if (!['.docx', '.pptx', '.xlsx'].includes(ext)) return null;
  if (!pyInfo) return null;

  try {
    const out = execFileSync(pyInfo.cmd, [...pyInfo.prefixArgs, extractPy, srcFile, dstTxt], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 15000,
    }).trim();
    if (out.startsWith('OK:') && fs.existsSync(dstTxt)) {
      return { extractedPath: dstTxt, chars: Number(out.slice(3)) || 0 };
    }
  } catch {
    // ignore extraction error; original file is still preserved
  }
  return null;
}

function formatSize(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function mimeToExt(mime) {
  const m = String(mime || '').toLowerCase();
  if (m.includes('png')) return '.png';
  if (m.includes('jpeg') || m.includes('jpg')) return '.jpg';
  if (m.includes('webp')) return '.webp';
  if (m.includes('gif')) return '.gif';
  if (m.includes('pdf')) return '.pdf';
  return '.bin';
}

function extractInlineBase64Images(node, found = []) {
  if (!node || typeof node !== 'object') return found;
  if (Array.isArray(node)) {
    for (const item of node) extractInlineBase64Images(item, found);
    return found;
  }

  // Claude-style content block: { type: "image", source: { type: "base64", media_type, data } }
  if (
    node.type === 'image' &&
    node.source?.type === 'base64' &&
    typeof node.source.data === 'string' &&
    node.source.data.length > 32
  ) {
    found.push({
      mimeType: node.source.media_type || 'image/png',
      base64: node.source.data,
    });
    return found;
  }

  // OpenAI / Codex data URL style: { image_url: "data:image/png;base64,..." }
  const urlStr =
    typeof node.image_url === 'string'
      ? node.image_url
      : typeof node.image_url?.url === 'string'
        ? node.image_url.url
        : '';
  const dataMatch = urlStr.match(/^data:([^;]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (dataMatch) {
    found.push({
      mimeType: dataMatch[1],
      base64: dataMatch[2].replace(/\s+/g, ''),
    });
    return found;
  }

  for (const val of Object.values(node)) {
    if (val && typeof val === 'object') {
      extractInlineBase64Images(val, found);
    }
  }
  return found;
}

function main() {
  const settings = loadSettings(pluginRoot);
  const args = parseArgs(process.argv.slice(2), settings);
  const pyInfo = detectPythonCommand();

  const resolvedAgent =
    args.agent !== 'auto'
      ? args.agent
      : args.conversationId && !args.transcriptPath
        ? 'antigravity'
        : args.transcriptPath.toLowerCase().includes('.codex')
          ? 'codex'
          : args.transcriptPath.toLowerCase().includes('.claude')
            ? 'claude'
            : args.conversationId
              ? 'antigravity'
              : 'generic';

  const brainDir =
    resolvedAgent === 'antigravity' && args.conversationId
      ? path.join(os.homedir(), '.gemini', 'antigravity', 'brain', args.conversationId)
      : '';

  const transcriptPath =
    args.transcriptPath ||
    (brainDir ? path.join(brainDir, '.system_generated', 'logs', 'transcript.jsonl') : '');
  const uploadedDir = brainDir ? path.join(brainDir, '.user_uploaded') : '';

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
  const idTag = (args.conversationId || resolvedAgent).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 12);
  const vaultDir = path.join(args.vaultBase, `${stamp}_${idTag || 'session'}`);
  const vaultUploadedDir = path.join(vaultDir, 'uploaded');

  const seenSrc = new Set();
  const uploadedItems = [];
  const inlineImages = [];

  // 1. Parse transcript JSONL (Antigravity USER_INPUT.media + Claude/Codex inline base64 images)
  if (transcriptPath && fs.existsSync(transcriptPath)) {
    const lines = fs.readFileSync(transcriptPath, 'utf8').split(/\r?\n/).filter(Boolean);
    lines.forEach((line, lineIdx) => {
      let step;
      try {
        step = JSON.parse(line);
      } catch {
        return;
      }

      // Antigravity format
      if (step.type === 'USER_INPUT' && Array.isArray(step.media) && step.media.length > 0) {
        const note = cleanUserRequest(step.content);
        step.media.forEach((m, idx) => {
          const localPath = uriToLocalPath(m.uri);
          if (!localPath || !fs.existsSync(localPath)) return;
          const normKey = normalizePathKey(localPath);
          if (seenSrc.has(normKey)) return;
          seenSrc.add(normKey);
          uploadedItems.push({
            stepIndex: step.step_index ?? lineIdx,
            orderInStep: idx + 1,
            totalInStep: step.media.length,
            mimeType: m.mime_type || '',
            originalPath: localPath,
            userNote: note,
            size: fs.statSync(localPath).size,
          });
        });
        return;
      }

      // Generic / Claude Code / Codex inline base64 images
      const foundImgs = extractInlineBase64Images(step);
      if (foundImgs.length > 0) {
        const note = cleanUserRequest(
          typeof step.content === 'string'
            ? step.content
            : typeof step.prompt === 'string'
              ? step.prompt
              : ''
        );
        foundImgs.forEach((img, idx) => {
          inlineImages.push({
            stepIndex: lineIdx + 1,
            orderInStep: idx + 1,
            totalInStep: foundImgs.length,
            mimeType: img.mimeType,
            base64: img.base64,
            userNote: note,
          });
        });
      }
    });
  }

  // 2. Fallback scan of Antigravity .user_uploaded directory
  if (uploadedDir && fs.existsSync(uploadedDir)) {
    const entries = fs.readdirSync(uploadedDir, { withFileTypes: true });
    for (const e of entries) {
      if (!e.isFile()) continue;
      const full = path.join(uploadedDir, e.name);
      const normKey = normalizePathKey(full);
      if (seenSrc.has(normKey)) continue;
      seenSrc.add(normKey);
      uploadedItems.push({
        stepIndex: -1,
        orderInStep: 0,
        totalInStep: 0,
        mimeType: '',
        originalPath: full,
        userNote: '',
        size: fs.statSync(full).size,
      });
    }
  }

  // 3. Explicitly provided --files (for Claude Code / Codex CLI / external attachments)
  for (const rawFile of args.extraFiles) {
    const localPath = path.resolve(args.cwd, uriToLocalPath(rawFile));
    if (!fs.existsSync(localPath) || !fs.statSync(localPath).isFile()) continue;
    const normKey = normalizePathKey(localPath);
    if (seenSrc.has(normKey)) continue;
    seenSrc.add(normKey);
    uploadedItems.push({
      stepIndex: -2,
      orderInStep: 0,
      totalInStep: 0,
      mimeType: '',
      originalPath: localPath,
      userNote: '',
      size: fs.statSync(localPath).size,
    });
  }

  // 4. Persist files & inline images to vault + extract Office text mirrors
  const totalUploadsCount = uploadedItems.length + inlineImages.length;
  if (!args.dryRun && totalUploadsCount > 0) {
    cleanupOldVaults(args.vaultBase, args.maxAgeDays);
    fs.mkdirSync(vaultUploadedDir, { recursive: true });
  }

  const persistedUploads = uploadedItems.map((item, idx) => {
    const seq = String(idx + 1).padStart(2, '0');
    const baseName = path.basename(item.originalPath);
    const stepTag = item.stepIndex >= 0 ? `step${item.stepIndex}_` : '';
    const dstName = `${seq}_${stepTag}${baseName}`;
    const dstPath = path.join(vaultUploadedDir, dstName);

    let extractedTextPath = null;
    let extractedChars = 0;

    if (!args.dryRun) {
      fs.copyFileSync(item.originalPath, dstPath);
      const extRes = extractOfficeText(dstPath, `${dstPath}.extracted.txt`, pyInfo);
      if (extRes) {
        extractedTextPath = extRes.extractedPath;
        extractedChars = extRes.chars;
      }
    }

    return {
      index: idx + 1,
      stepIndex: item.stepIndex,
      orderInStep: item.orderInStep,
      totalInStep: item.totalInStep,
      mimeType: item.mimeType,
      ext: path.extname(item.originalPath).toLowerCase(),
      size: item.size,
      sizeHuman: formatSize(item.size),
      vaultPath: args.dryRun ? item.originalPath : dstPath,
      extractedTextPath,
      extractedChars,
      userNote: item.userNote,
    };
  });

  inlineImages.forEach((img, i) => {
    const idx = persistedUploads.length + 1;
    const seq = String(idx).padStart(2, '0');
    const ext = mimeToExt(img.mimeType);
    const dstName = `${seq}_step${img.stepIndex}_inline_${i + 1}${ext}`;
    const dstPath = path.join(vaultUploadedDir, dstName);
    const buf = Buffer.from(img.base64, 'base64');

    if (!args.dryRun) {
      fs.writeFileSync(dstPath, buf);
    }

    persistedUploads.push({
      index: idx,
      stepIndex: img.stepIndex,
      orderInStep: img.orderInStep,
      totalInStep: img.totalInStep,
      mimeType: img.mimeType,
      ext,
      size: buf.length,
      sizeHuman: formatSize(buf.length),
      vaultPath: dstPath,
      extractedTextPath: null,
      extractedChars: 0,
      userNote: img.userNote,
    });
  });

  // 5. Scan Antigravity Artifacts
  const artifacts = [];
  if (brainDir && fs.existsSync(brainDir)) {
    for (const e of fs.readdirSync(brainDir, { withFileTypes: true })) {
      if (!e.isFile()) continue;
      if (
        e.name.startsWith('.') ||
        e.name.endsWith('.metadata.json') ||
        e.name.includes('.resolved')
      ) {
        continue;
      }
      const full = path.join(brainDir, e.name);
      artifacts.push({
        name: e.name,
        path: full,
        sizeHuman: formatSize(fs.statSync(full).size),
      });
    }
  }

  // 6. Workspace Git snapshot
  const git = getGitSnapshot(args.cwd);

  // 7. Generate Markdown manifest
  const mdLines = [];
  if (persistedUploads.length > 0) {
    mdLines.push('### Archived Attachments & Pasted Images (Persistent Vault)');
    const groups = new Map();
    for (const u of persistedUploads) {
      const key = String(u.stepIndex);
      if (!groups.has(key)) {
        groups.set(key, { stepIndex: u.stepIndex, userNote: u.userNote, items: [] });
      }
      groups.get(key).items.push(u);
    }
    for (const g of groups.values()) {
      const stepLabel =
        g.stepIndex >= 0
          ? `Step ${g.stepIndex}`
          : g.stepIndex === -2
            ? 'Explicit --files'
            : 'Directory Scan';
      const notePart = g.userNote ? ` | Note: "${g.userNote}"` : '';
      mdLines.push(`#### ${stepLabel} (${g.items.length} file(s))${notePart}`);
      for (const u of g.items) {
        const orderTag = u.totalInStep > 1 ? `${u.orderInStep}/${u.totalInStep}` : `#${u.index}`;
        const extTag = u.extractedTextPath
          ? `\n  - Extracted plain text (ready for read_file): \`${u.extractedTextPath}\` (${u.extractedChars} chars)`
          : '';
        mdLines.push(`- [${orderTag}] \`${u.vaultPath}\` (${u.ext || u.mimeType}, ${u.sizeHuman})${extTag}`);
      }
    }
  }
  if (artifacts.length > 0) {
    mdLines.push('');
    mdLines.push('### Previous Session Artifacts');
    for (const a of artifacts) {
      mdLines.push(`- \`${a.path}\` (${a.sizeHuman})`);
    }
  }
  if (git) {
    mdLines.push('');
    mdLines.push(`### Workspace Git Snapshot (branch: ${git.branch}, uncommitted: ${git.dirtyCount})`);
    if (git.changes.length > 0) {
      mdLines.push(
        '```text\n' + git.changes.join('\n') + (git.truncated ? '\n... (truncated)' : '') + '\n```'
      );
    }
  }

  const rawManifest = mdLines.join('\n');
  const redactionRes = redactSecrets(rawManifest, args.redactMode);
  const manifestMd = redactionRes.text;

  let manifestFile = null;
  let createdVaultDir = null;
  if (!args.dryRun && (persistedUploads.length > 0 || artifacts.length > 0)) {
    fs.mkdirSync(vaultDir, { recursive: true });
    createdVaultDir = vaultDir;
    manifestFile = path.join(vaultDir, 'assets-manifest.md');
    fs.writeFileSync(manifestFile, manifestMd, 'utf8');
  }

  process.stdout.write(
    JSON.stringify(
      {
        ok: true,
        agent: resolvedAgent,
        pythonAvailable: Boolean(pyInfo),
        conversationId: args.conversationId || null,
        transcriptPath: transcriptPath && fs.existsSync(transcriptPath) ? transcriptPath : null,
        vaultDir: createdVaultDir,
        manifestFile,
        uploadedCount: persistedUploads.length,
        officeExtractedCount: persistedUploads.filter((x) => x.extractedTextPath).length,
        artifactCount: artifacts.length,
        redaction: {
          mode: args.redactMode,
          findingsCount: redactionRes.findings.length,
          redactedCount: redactionRes.redactedCount,
        },
        uploads: persistedUploads,
        artifacts,
        git,
      },
      null,
      2
    ) + '\n'
  );
}

main();
