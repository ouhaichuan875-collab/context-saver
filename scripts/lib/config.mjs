import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_SETTINGS = {
  enabled: true,
  preset: 'balanced',
  language: 'auto',
  oneClickCard: true,
  bytesPerToken: 3.5,
  fallbackModel: 'pro',
  vaultMaxAgeDays: 60,
  redaction: {
    mode: 'mask',
  },
  softTokens: 80000,
  softSteps: 80,
  hardTokens: 130000,
  hardSteps: 130,
  cooldownSteps: 35,
  cooldownTokens: 35000,
};

export function loadSettings(pluginRoot, customSettingsPath = '') {
  const settingsPath =
    customSettingsPath ||
    process.env.CONTEXT_SAVER_SETTINGS ||
    path.join(pluginRoot, 'settings.json');

  try {
    const raw = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    const presetCfg = raw.presets?.[raw.preset || 'balanced'] || {};
    const redactionMode = ['mask', 'warn', 'off'].includes(raw.redaction?.mode)
      ? raw.redaction.mode
      : DEFAULT_SETTINGS.redaction.mode;

    return {
      ...DEFAULT_SETTINGS,
      ...presetCfg,
      ...raw,
      language: ['auto', 'en', 'zh'].includes(raw.language) ? raw.language : 'auto',
      redaction: { mode: redactionMode },
      softTokens: raw.softTokens ?? presetCfg.softTokens ?? DEFAULT_SETTINGS.softTokens,
      softSteps: raw.softSteps ?? presetCfg.softSteps ?? DEFAULT_SETTINGS.softSteps,
      hardTokens: raw.hardTokens ?? presetCfg.hardTokens ?? DEFAULT_SETTINGS.hardTokens,
      hardSteps: raw.hardSteps ?? presetCfg.hardSteps ?? DEFAULT_SETTINGS.hardSteps,
      cooldownSteps: raw.cooldownSteps ?? presetCfg.cooldownSteps ?? DEFAULT_SETTINGS.cooldownSteps,
      cooldownTokens:
        raw.cooldownTokens ?? presetCfg.cooldownTokens ?? DEFAULT_SETTINGS.cooldownTokens,
    };
  } catch {
    return { ...DEFAULT_SETTINGS, redaction: { ...DEFAULT_SETTINGS.redaction } };
  }
}

export function getStateFilePath(pluginRoot) {
  const baseDir =
    process.env.CONTEXT_SAVER_DATA ||
    process.env.PLUGIN_DATA ||
    path.join(pluginRoot, '.state');
  fs.mkdirSync(baseDir, { recursive: true });
  return path.join(baseDir, 'state.json');
}

export function loadState(statePath) {
  try {
    return JSON.parse(fs.readFileSync(statePath, 'utf8'));
  } catch {
    return {};
  }
}

export function saveState(statePath, state, maxAgeDays = 14) {
  const now = Date.now();
  const maxAgeMs = maxAgeDays * 24 * 60 * 60 * 1000;
  for (const key of Object.keys(state)) {
    if (!state[key]?.updatedAt || now - state[key].updatedAt > maxAgeMs) {
      delete state[key];
    }
  }
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2), 'utf8');
}
