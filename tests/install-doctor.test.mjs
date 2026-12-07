import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const installScript = path.join(repoRoot, 'scripts', 'install.mjs');
const doctorScript = path.join(repoRoot, 'scripts', 'doctor.mjs');

test('install.mjs installs all targets, preserves existing hooks, and cleanly uninstalls', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-home-'));
  const claudeSettings = path.join(fakeHome, '.claude', 'settings.json');
  const codexHooks = path.join(fakeHome, '.codex', 'hooks.json');
  fs.mkdirSync(path.dirname(claudeSettings), { recursive: true });
  fs.mkdirSync(path.dirname(codexHooks), { recursive: true });

  // Pre-existing user hook that must not be clobbered
  const existingHook = {
    hooks: {
      UserPromptSubmit: [{ matcher: '', hooks: [{ type: 'command', command: 'echo keep-me' }] }],
    },
  };
  fs.writeFileSync(claudeSettings, JSON.stringify(existingHook, null, 2), 'utf8');
  fs.writeFileSync(codexHooks, JSON.stringify(existingHook, null, 2), 'utf8');

  // Dry run should not create antigravity plugin dir
  let res = spawnSync(
    process.execPath,
    [installScript, '--target', 'all', '--home', fakeHome, '--dry-run'],
    { encoding: 'utf8' }
  );
  assert.equal(res.status, 0, res.stderr);
  assert.equal(
    fs.existsSync(path.join(fakeHome, '.gemini', 'config', 'plugins', 'context-saver')),
    false
  );

  // Actual install
  res = spawnSync(process.execPath, [installScript, '--target', 'all', '--home', fakeHome], {
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(
    fs.existsSync(
      path.join(fakeHome, '.gemini', 'config', 'plugins', 'context-saver', 'plugin.json')
    ),
    true
  );
  assert.equal(
    fs.existsSync(path.join(fakeHome, '.claude', 'skills', 'context-handoff', 'SKILL.md')),
    true
  );
  assert.equal(
    fs.existsSync(path.join(fakeHome, '.codex', 'skills', 'context-handoff', 'SKILL.md')),
    true
  );

  const mergedClaude = JSON.parse(fs.readFileSync(claudeSettings, 'utf8'));
  assert.equal(mergedClaude.hooks.UserPromptSubmit.length, 2);
  assert.ok(
    mergedClaude.hooks.UserPromptSubmit.some((e) =>
      e.hooks.some((h) => h.command === 'echo keep-me')
    )
  );

  // Doctor check on fakeHome
  const docRes = spawnSync(
    process.execPath,
    [doctorScript, '--json', '--home', fakeHome, '--no-write-check'],
    { encoding: 'utf8' }
  );
  assert.equal(docRes.status, 0, docRes.stderr);
  const docOut = JSON.parse(docRes.stdout);
  assert.equal(docOut.ok, true);
  assert.equal(docOut.detectedAgents.claudeDir, true);
  assert.equal(docOut.detectedAgents.codexDir, true);

  // Uninstall removes only context-saver hooks and keeps user hooks
  res = spawnSync(
    process.execPath,
    [installScript, '--target', 'all', '--home', fakeHome, '--uninstall'],
    { encoding: 'utf8' }
  );
  assert.equal(res.status, 0, res.stderr);
  const afterClaude = JSON.parse(fs.readFileSync(claudeSettings, 'utf8'));
  assert.equal(afterClaude.hooks.UserPromptSubmit.length, 1);
  assert.equal(afterClaude.hooks.UserPromptSubmit[0].hooks[0].command, 'echo keep-me');

  fs.rmSync(fakeHome, { recursive: true, force: true });
});
