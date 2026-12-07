import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const checkScript = path.join(repoRoot, 'scripts', 'check-context.mjs');

function runHook(payload, extraEnv = {}, cliArgs = []) {
  return spawnSync(process.execPath, [checkScript, ...cliArgs], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, ...extraEnv },
  });
}

test('Antigravity PreInvocation: silent below threshold, triggers auto-zh/en card, respects cooldown and upgrade', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-hook-agy-'));
  const transcript = path.join(tmpDir, 'transcript.jsonl');
  fs.writeFileSync(transcript, 'x'.repeat(1000), 'utf8');
  const env = { CONTEXT_SAVER_DATA: tmpDir };

  // Below threshold -> {}
  let res = runHook(
    {
      conversationId: 'conv-1',
      invocationNum: 1,
      initialNumSteps: 10,
      transcriptPath: transcript,
      lastUserInput: '帮我看下这个报错',
      modelName: 'gemini-pro',
    },
    env
  );
  assert.equal(res.status, 0);
  assert.deepEqual(JSON.parse(res.stdout), {});

  // Soft threshold reached (Chinese input -> auto zh)
  res = runHook(
    {
      conversationId: 'conv-1',
      invocationNum: 1,
      initialNumSteps: 85,
      transcriptPath: transcript,
      lastUserInput: '继续优化一下这里的逻辑',
      modelName: 'gemini-pro',
    },
    env
  );
  const softOut = JSON.parse(res.stdout);
  assert.ok(softOut.injectSteps?.[0]?.systemMessage?.systemMessage.includes('省额度提醒'));
  assert.ok(softOut.injectSteps[0].systemMessage.systemMessage.includes('ask_question'));

  // Within cooldown -> {}
  res = runHook(
    {
      conversationId: 'conv-1',
      invocationNum: 1,
      initialNumSteps: 90,
      transcriptPath: transcript,
      lastUserInput: '再改一下',
      modelName: 'gemini-pro',
    },
    env
  );
  assert.deepEqual(JSON.parse(res.stdout), {});

  // Upgrade soft -> hard bypasses cooldown
  res = runHook(
    {
      conversationId: 'conv-1',
      invocationNum: 1,
      initialNumSteps: 135,
      transcriptPath: transcript,
      lastUserInput: 'Please review the final patch',
      modelName: 'gemini-pro',
    },
    env
  );
  const hardOut = JSON.parse(res.stdout);
  assert.ok(hardOut.injectSteps?.[0]?.systemMessage?.systemMessage.includes('Strong Notice'));

  // Explicit handoff request -> {}
  res = runHook(
    {
      conversationId: 'conv-2',
      invocationNum: 1,
      initialNumSteps: 150,
      transcriptPath: transcript,
      lastUserInput: '请帮我一键迁移到新对话',
    },
    env
  );
  assert.deepEqual(JSON.parse(res.stdout), {});

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('Claude Code UserPromptSubmit and Codex CLI PreCompact protocol output', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-hook-multi-'));
  const bigTranscript = path.join(tmpDir, 'session.jsonl');
  // > 80K tokens * 3.5 bytes/token = 280KB
  fs.writeFileSync(bigTranscript, '{"role":"user"}\n'.repeat(20000), 'utf8');
  const env = { CONTEXT_SAVER_DATA: tmpDir };

  // Claude Code UserPromptSubmit
  const claudeRes = runHook(
    {
      session_id: 'claude-sess-1',
      hook_event_name: 'UserPromptSubmit',
      transcript_path: bigTranscript,
      prompt: 'Let us refactor the auth module next.',
    },
    env
  );
  assert.equal(claudeRes.status, 0);
  const claudeOut = JSON.parse(claudeRes.stdout);
  assert.equal(claudeOut.hookSpecificOutput?.hookEventName, 'UserPromptSubmit');
  assert.ok(claudeOut.hookSpecificOutput?.additionalContext.includes('context-handoff'));

  // Codex CLI PreCompact
  const codexRes = runHook(
    {
      session_id: 'codex-sess-1',
      hook_event_name: 'PreCompact',
      transcript_path: bigTranscript,
      turn_id: 'turn-42',
      model: 'gpt-5',
      prompt: '帮我继续整理测试',
    },
    env
  );
  assert.equal(codexRes.status, 0);
  const codexOut = JSON.parse(codexRes.stdout);
  assert.equal(codexOut.hookSpecificOutput?.hookEventName, 'PreCompact');
  assert.ok(codexOut.hookSpecificOutput?.additionalContext.includes('压缩前提醒'));

  fs.rmSync(tmpDir, { recursive: true, force: true });
});
