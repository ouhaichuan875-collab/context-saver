const SECRET_PATTERNS = [
  {
    type: 'PRIVATE_KEY',
    regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    replace: () => '[REDACTED:PRIVATE_KEY]',
  },
  {
    type: 'ANTHROPIC_KEY',
    regex: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g,
    replace: () => '[REDACTED:ANTHROPIC_KEY]',
  },
  {
    type: 'OPENAI_KEY',
    regex: /\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{20,}\b/g,
    replace: () => '[REDACTED:OPENAI_KEY]',
  },
  {
    type: 'GITHUB_TOKEN',
    regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
    replace: () => '[REDACTED:GITHUB_TOKEN]',
  },
  {
    type: 'GOOGLE_API_KEY',
    regex: /\bAIza[0-9A-Za-z_-]{30,}\b/g,
    replace: () => '[REDACTED:GOOGLE_API_KEY]',
  },
  {
    type: 'AWS_ACCESS_KEY',
    regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
    replace: () => '[REDACTED:AWS_ACCESS_KEY]',
  },
  {
    type: 'SLACK_TOKEN',
    regex: /\bxox[baprs]-[0-9A-Za-z-]{15,}\b/g,
    replace: () => '[REDACTED:SLACK_TOKEN]',
  },
  {
    type: 'BEARER_TOKEN',
    regex: /(\bBearer\s+)([A-Za-z0-9._-]{20,})/gi,
    replace: (_m, prefix) => `${prefix}[REDACTED:BEARER_TOKEN]`,
  },
  {
    type: 'GENERIC_SECRET',
    regex: /(\b(?:api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|password|secret[_-]?key)\s*[:=]\s*["']?)([A-Za-z0-9/+=._-]{16,})(["']?)/gi,
    replace: (_m, prefix, _val, suffix) => `${prefix}[REDACTED:GENERIC_SECRET]${suffix}`,
  },
];

function previewMatch(raw) {
  const s = String(raw || '').replace(/\s+/g, ' ').trim();
  if (s.length <= 12) return '***';
  return `${s.slice(0, 6)}...${s.slice(-4)}`;
}

export function scanSecrets(text) {
  const content = String(text || '');
  const findings = [];
  for (const rule of SECRET_PATTERNS) {
    const re = new RegExp(rule.regex.source, rule.regex.flags);
    let m;
    while ((m = re.exec(content)) !== null) {
      const before = content.slice(0, m.index);
      const line = before.split('\n').length;
      findings.push({
        type: rule.type,
        line,
        preview: previewMatch(m[0]),
      });
    }
  }
  return findings;
}

export function redactSecrets(text, mode = 'mask') {
  const content = String(text || '');
  if (mode === 'off') {
    return { text: content, findings: [], redactedCount: 0 };
  }

  const findings = scanSecrets(content);
  if (mode === 'warn' || findings.length === 0) {
    return { text: content, findings, redactedCount: 0 };
  }

  let redacted = content;
  let redactedCount = 0;
  for (const rule of SECRET_PATTERNS) {
    const re = new RegExp(rule.regex.source, rule.regex.flags);
    redacted = redacted.replace(re, (...args) => {
      redactedCount += 1;
      return rule.replace(...args);
    });
  }

  return { text: redacted, findings, redactedCount };
}
