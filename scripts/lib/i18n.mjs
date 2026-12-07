const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/;
const LATIN_WORD_RE = /[A-Za-z]{3,}/;

export function detectLanguage(settingLang = 'auto', textSample = '', prevLang = '') {
  if (settingLang === 'zh' || settingLang === 'en') {
    return settingLang;
  }

  const sample = String(textSample || '').trim();
  if (sample) {
    if (CJK_RE.test(sample)) return 'zh';
    if (LATIN_WORD_RE.test(sample)) return 'en';
  }

  if (prevLang === 'zh' || prevLang === 'en') {
    return prevLang;
  }

  const envLocale = (
    process.env.LC_ALL ||
    process.env.LANG ||
    Intl.DateTimeFormat().resolvedOptions().locale ||
    ''
  ).toLowerCase();

  return envLocale.startsWith('zh') ? 'zh' : 'en';
}

export function formatK(num) {
  if (num >= 1000) {
    return `${(num / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  }
  return String(num);
}

export function formatMetrics(estTokens, steps, lang) {
  const parts = [];
  if (lang === 'zh') {
    if (estTokens > 0) parts.push(`约 ${formatK(estTokens)} tokens`);
    if (steps > 0) parts.push(`${steps} 步`);
    return parts.join(' / ') || '较长';
  }
  if (estTokens > 0) parts.push(`~${formatK(estTokens)} tokens`);
  if (steps > 0) parts.push(`${steps} steps`);
  return parts.join(' / ') || 'long';
}

export function buildHookInstruction({
  lang = 'en',
  level = 'soft',
  metrics = '',
  oneClickCard = true,
  agent = 'antigravity',
  eventName = 'PreInvocation',
}) {
  const isPreCompact = eventName === 'PreCompact';

  if (lang === 'zh') {
    if (isPreCompact) {
      return (
        `【Context Saver 压缩前提醒】当前会话即将压缩（${metrics}）。` +
        `为防止关键决策、避坑清单或附件路径在有损压缩中丢失，建议提醒用户可先触发 context-handoff 技能生成高保真交接包与独立保险库归档。`
      );
    }

    const urgency =
      level === 'hard'
        ? '【省额度强提醒】当前对话上下文已很长'
        : '【省额度提醒】当前对话上下文已偏长';

    if (agent === 'antigravity') {
      const interactionHint = oneClickCard
        ? `请在完成本轮正文回复后，调用 ask_question 弹出一个极简的一键选择卡片（标题简明标出当前 ${metrics}，选项依次为：` +
          `"(Recommended) 一键迁移并自动命名新对话（高保真详尽交接 + 保留模型）"、` +
          `"一键迁移并归档当前旧对话"、` +
          `"留在原窗口原地瘦身（稍后我自己输入 /compact）"、` +
          `"暂不处理，继续当前对话"` +
          `），让用户点一下即可决定。`
        : `请在回复末尾用 2~3 行简短提醒用户可选择“一键迁移到新对话”或直接输入 /compact 原地压缩。`;

      return (
        `${urgency}（${metrics}）。请先正常完成用户本轮请求，并结合上下文依赖度自行判断：` +
        `若当前任务已完成阶段性目标、切入了相对独立的新问题，或后续不再需要完整历史记录，${interactionHint}` +
        `若用户本轮正处于强依赖完整历史细节的连续排错中途，则本次无需打扰、不要弹窗。` +
        `一旦用户点选或同意迁移，立即读取并严格执行 context-handoff 技能（含双端自动命名、模型继承与高保真无损交接）。`
      );
    }

    return (
      `${urgency}（${metrics}）。请先正常完成用户本轮请求，并在合适时机（阶段收尾或切换独立子任务时）于回复末尾用 2~3 行简短提醒：` +
      `当前会话较长，可输入“执行 context-handoff”生成高保真交接包（自动归档附件与 Office 文本镜像）后开新会话无缝接力，或使用 /compact 原地压缩。` +
      `若正处于连续排错中途则无需打扰。一旦用户同意迁移，立即读取并严格执行 context-handoff 技能。`
    );
  }

  // English
  if (isPreCompact) {
    return (
      `[Context Saver Pre-Compact Notice] This session is about to compact (${metrics}). ` +
      `Consider reminding the user that they can run the context-handoff skill to archive attachments and save a lossless HANDOFF.md before lossy compaction.`
    );
  }

  const urgency =
    level === 'hard'
      ? '[Context Saver Strong Notice] This conversation context is very long'
      : '[Context Saver Notice] This conversation context is getting long';

  if (agent === 'antigravity') {
    const interactionHint = oneClickCard
      ? `After completing the user's current request, call ask_question to show a compact one-click card (mentioning ${metrics} in the prompt, with options in order: ` +
        `"(Recommended) One-click handoff to a named new conversation (lossless + keep model)", ` +
        `"One-click handoff and archive this conversation", ` +
        `"Stay here and compact in place (I will run /compact)", ` +
        `"Skip for now, continue here"). `
      : `At the end of your reply, add a brief 2-3 line note suggesting a lossless handoff to a new conversation or /compact in place. `;

    return (
      `${urgency} (${metrics}). First answer the user's request normally, then judge context dependency: ` +
      `if a milestone just finished, the topic shifted, or full history is no longer needed, ${interactionHint}` +
      `If the user is mid-way through tightly coupled debugging, do not interrupt or show a card. ` +
      `Once the user chooses or agrees to hand off, immediately read and follow the context-handoff skill.`
    );
  }

  return (
    `${urgency} (${metrics}). First answer the user's request normally. If a milestone just finished or the topic shifted, ` +
    `add a concise 2-3 line note at the end suggesting running the context-handoff skill to archive assets and export a lossless HANDOFF.md for a fresh session (or using /compact). ` +
    `Do not interrupt mid-debugging. Once the user agrees, immediately read and follow the context-handoff skill.`
  );
}
