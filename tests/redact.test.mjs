import test from 'node:test';
import assert from 'node:assert/strict';
import { scanSecrets, redactSecrets } from '../scripts/lib/redact.mjs';

test('redactSecrets masks major API key formats and respects warn/off modes', () => {
  const sample = [
    'OPENAI=sk-proj-abcdefghijklmnopqrstuvwxyz123456',
    'CLAUDE=sk-ant-api03-abcdefghijklmnopqrstuvwxyz1234',
    'GH=ghp_1234567890abcdefghijklmnopqrstuv',
    'AUTH=Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.payload.sig',
    '-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEAtest\n-----END RSA PRIVATE KEY-----',
  ].join('\n');

  const findings = scanSecrets(sample);
  assert.ok(findings.length >= 5);

  const masked = redactSecrets(sample, 'mask');
  assert.ok(masked.redactedCount >= 5);
  assert.ok(!masked.text.includes('sk-proj-'));
  assert.ok(!masked.text.includes('sk-ant-'));
  assert.ok(!masked.text.includes('ghp_1234'));
  assert.ok(!masked.text.includes('MIIEowIBAAKCAQEAtest'));
  assert.ok(masked.text.includes('[REDACTED:OPENAI_KEY]'));
  assert.ok(masked.text.includes('[REDACTED:PRIVATE_KEY]'));

  const warned = redactSecrets(sample, 'warn');
  assert.equal(warned.text, sample);
  assert.equal(warned.redactedCount, 0);
  assert.ok(warned.findings.length >= 5);

  const off = redactSecrets(sample, 'off');
  assert.equal(off.text, sample);
  assert.equal(off.findings.length, 0);
});
