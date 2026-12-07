import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const createScript = path.join(repoRoot, 'scripts', 'create-handoff-conversation.mjs');

test('create-handoff-conversation exports portable redacted HANDOFF.md in fallback/export-only mode', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-export-'));
  const promptFile = path.join(tmpDir, 'draft.md');
  const exportFile = path.join(tmpDir, 'out', 'HANDOFF.md');
  fs.writeFileSync(
    promptFile,
    'Handoff body with leaked key ghp_1234567890abcdefghijklmnopqrstuv',
    'utf8'
  );

  const res = spawnSync(
    process.execPath,
    [createScript, '--export-only', '--prompt-file', promptFile, '--export-path', exportFile],
    {
      encoding: 'utf8',
      env: { ...process.env, ANTIGRAVITY_LS_ADDRESS: '', ANTIGRAVITY_CSRF_TOKEN: '' },
    }
  );

  assert.equal(res.status, 0, res.stderr);
  const out = JSON.parse(res.stdout);
  assert.equal(out.ok, true);
  assert.equal(out.mode, 'export_only');
  assert.equal(out.handoffFile, exportFile);
  assert.ok(out.resumeCommands.claudeCode.includes(exportFile));
  assert.ok(out.resumeCommands.codexCli.includes(exportFile));

  const written = fs.readFileSync(exportFile, 'utf8');
  assert.ok(written.includes('[REDACTED:GITHUB_TOKEN]'));
  assert.ok(!written.includes('ghp_1234567890'));

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('create-handoff-conversation inherits model, falls back to pro, and renames/archives old session via RPC', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-rpc-'));
  fs.writeFileSync(
    path.join(tmpDir, 'state.json'),
    JSON.stringify({ 'old-conv': { modelName: 'custom-rejected-model', updatedAt: Date.now() } }),
    'utf8'
  );

  const calls = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const parsed = JSON.parse(body || '{}');
      calls.push({ url: req.url, body: parsed });

      if (req.url.endsWith('/CreateConversation')) {
        if (parsed.model === 'custom-rejected-model') {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'unsupported model' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            conversation: { id: 'new-conv-99', annotations: { title: parsed.title } },
          })
        );
        return;
      }

      if (req.url.endsWith('/UpdateConversation')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
      }

      res.writeHead(404);
      res.end();
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const { stdout } = await execFileAsync(
      process.execPath,
      [
        createScript,
        '--title',
        '[Handoff] Demo - Next',
        '--old-title',
        'Demo (Checkpoint)',
        '--archive-current',
        '--prompt',
        'Clean handoff prompt',
      ],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          CONTEXT_SAVER_DATA: tmpDir,
          ANTIGRAVITY_LS_ADDRESS: `127.0.0.1:${port}`,
          ANTIGRAVITY_CSRF_TOKEN: 'test-csrf',
          ANTIGRAVITY_CONVERSATION_ID: 'old-conv',
          ANTIGRAVITY_PROJECT_ID: 'proj-1',
        },
      }
    );

    const out = JSON.parse(stdout);
    assert.equal(out.ok, true);
    assert.equal(out.mode, 'antigravity_rpc');
    assert.equal(out.conversationId, 'new-conv-99');
    assert.equal(out.modelUsed, 'pro');
    assert.equal(out.renamedOld, true);
    assert.equal(out.archivedOld, true);
    assert.equal(calls.length, 3);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
