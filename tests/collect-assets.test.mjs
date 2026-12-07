import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { uriToLocalPath } from '../scripts/lib/runtime.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const collectScript = path.join(repoRoot, 'scripts', 'collect-handoff-assets.mjs');

// 1x1 transparent PNG in base64
const TINY_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

test('uriToLocalPath handles both current OS file URLs and preserves leading slash on POSIX paths', () => {
  const sampleLocal = path.join(os.tmpdir(), 'sample file.png');
  const fileUrl = pathToFileURL(sampleLocal).href;
  assert.equal(uriToLocalPath(fileUrl), path.normalize(sampleLocal));

  if (process.platform !== 'win32') {
    assert.equal(uriToLocalPath('file:///Users/ocean/pic.png'), '/Users/ocean/pic.png');
  }
});

test('collect-handoff-assets archives transcript media, inline base64 images, explicit --files, and redacts secrets', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-collect-'));
  const vaultBase = path.join(tmpDir, 'vault');
  const srcImg = path.join(tmpDir, 'screenshot.png');
  const extraTxt = path.join(tmpDir, 'notes.txt');
  fs.writeFileSync(srcImg, Buffer.from(TINY_PNG_B64, 'base64'));
  fs.writeFileSync(extraTxt, 'extra reference', 'utf8');

  // Create an expired vault directory (> 60 days old) to test cleanup
  const oldVault = path.join(vaultBase, '20200101_000000_old');
  fs.mkdirSync(oldVault, { recursive: true });
  const oldTime = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  fs.utimesSync(oldVault, oldTime, oldTime);

  const transcript = path.join(tmpDir, 'transcript.jsonl');
  const lines = [
    JSON.stringify({
      type: 'USER_INPUT',
      step_index: 3,
      content: '<USER_REQUEST>Check this image with token sk-proj-1234567890abcdefghijklmnop</USER_REQUEST>',
      media: [{ uri: pathToFileURL(srcImg).href, mime_type: 'image/png' }],
    }),
    JSON.stringify({
      role: 'user',
      prompt: 'Inline base64 image from Claude/Codex',
      content: [
        {
          type: 'image',
          source: { type: 'base64', media_type: 'image/png', data: TINY_PNG_B64 },
        },
      ],
    }),
  ];
  fs.writeFileSync(transcript, lines.join('\n') + '\n', 'utf8');

  const res = spawnSync(
    process.execPath,
    [
      collectScript,
      '--transcript',
      transcript,
      '--files',
      extraTxt,
      '--vault-base',
      vaultBase,
      '--cwd',
      tmpDir,
    ],
    { encoding: 'utf8' }
  );

  assert.equal(res.status, 0, res.stderr);
  const out = JSON.parse(res.stdout);
  assert.equal(out.ok, true);
  assert.equal(out.uploadedCount, 3);
  assert.ok(out.vaultDir && fs.existsSync(out.vaultDir));
  assert.ok(out.manifestFile && fs.existsSync(out.manifestFile));
  assert.equal(fs.existsSync(oldVault), false, 'expired vault should be cleaned up');

  const manifestContent = fs.readFileSync(out.manifestFile, 'utf8');
  assert.ok(!manifestContent.includes('sk-proj-1234567890abcdefghijklmnop'));
  assert.ok(manifestContent.includes('[REDACTED:OPENAI_KEY]'));
  assert.equal(out.redaction.redactedCount, 1);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});
