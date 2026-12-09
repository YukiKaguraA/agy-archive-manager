import { randomUUID } from 'node:crypto';
import {
  closeSync, constants, fstatSync, fsyncSync, lstatSync, mkdirSync, mkdtempSync, openSync,
  readSync, readdirSync, renameSync, rmdirSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, normalize, relative } from 'node:path';
import { createTranslator, resolveLanguage } from './server-locale.mjs';
import { COMPACT_TRANSCRIPT, FULL_TRANSCRIPT, isSafeConversationId, readTranscriptTail } from './transcript-tail.mjs';

export const CONTEXT_GUARD_DEFAULTS = Object.freeze({
  contextGuardMode: 'off',
  contextGuardDelivery: 'banner',
  contextGuardWarnPct: 75,
  contextGuardCriticalPct: 90,
  contextGuardComfortCap: 400000,
});

const GUARD_PATTERN = /(?:ctx|context)[-_]?guard/i;
const WINDOWS_DEVICE_PATH = /^[\\/]{2}[?.][\\/]/u;
const READ_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
const CONFIG_DIR = join(homedir(), '.gemini', 'config');
const STATE_NAME = 'context-guard-state.json';
const CONTINUE_URL = 'sidecar://archive-manager/archive_manager/';
const TRANSCRIPT_NAMES = [COMPACT_TRANSCRIPT, FULL_TRANSCRIPT];
const MODEL_WINDOWS = [
  ['gemini-4', 512000], ['gemini-3', 1000000], ['gemini-2.5', 1000000], ['gemini-2', 1000000],
  ['gemini-pro', 512000], ['claude', 200000], ['gpt-5', 256000], ['codex', 256000], ['qwen', 256000], ['deepseek', 128000],
];
const NOTICE_RANK = { normal: 0, warn: 1, critical: 2 };
const MAX_CONTEXT_ENTRIES = 50;
const LOCK_OWNER = /^(\d+)-[\da-f-]{36}$/u;

export const validContextGuardMode = value => ['auto', 'on', 'off'].includes(value);
export const validContextGuardDelivery = value => ['banner', 'hybrid', 'ai'].includes(value);
const integerInRange = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
export const validContextGuardWarnPct = value => integerInRange(value, 50, 95);
export const validContextGuardCriticalPct = value => integerInRange(value, 60, 98);
export const validContextGuardComfortCap = value => value === 0 || integerInRange(value, 50000, 2000000);

export function resolveDataDir(env = process.env, home = homedir()) {
  return env.ARCHIVE_MANAGER_DATA_DIR || env.ANTIGRAVITY_EXECUTABLE_DATA_DIR ||
    join(home, '.gemini', 'antigravity', 'sidecar_data', 'archive-manager', 'archive_manager', 'data');
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readJson(path, maxBytes = 256 * 1024) {
  let fd;
  try {
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.size > maxBytes) return null;
    fd = openSync(path, READ_FLAGS);
    const opened = fstatSync(fd);
    if (!opened.isFile() || opened.dev !== stat.dev || opened.ino !== stat.ino || opened.size > maxBytes) return null;
    const buffer = Buffer.alloc(opened.size);
    let bytes = 0;
    while (bytes < buffer.length) {
      const read = readSync(fd, buffer, bytes, buffer.length - bytes, null);
      if (read === 0) break;
      bytes += read;
    }
    const value = JSON.parse(buffer.toString('utf8', 0, bytes).replace(/^\uFEFF/u, ''));
    return isRecord(value) ? value : null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function readDirectories(path) {
  try {
    return readdirSync(path, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name);
  } catch {
    return [];
  }
}

function isDirectory(path) {
  try { return lstatSync(path).isDirectory(); } catch { return false; }
}

function configuredPluginEnabled(config, name) {
  const entry = config?.plugins?.[name];
  if (typeof entry?.enabled === 'boolean') return entry.enabled;
  if (typeof entry?.disabled === 'boolean') return !entry.disabled;
  if (typeof entry === 'boolean') return entry;
  if (Array.isArray(config?.disabledPlugins) && config.disabledPlugins.includes(name)) return false;
  return undefined;
}

function findContextHooks(hooks, directoryMatches = false) {
  return Object.entries(hooks ?? {}).flatMap(([name, spec]) => {
    if (spec?.enabled === false || !Array.isArray(spec?.PreInvocation)) return [];
    const named = GUARD_PATTERN.test(name) || directoryMatches;
    return spec.PreInvocation.some(handler => handler?.enabled !== false &&
      typeof handler?.command === 'string' && handler.command.trim() && (named || GUARD_PATTERN.test(handler.command))) ? [name] : [];
  });
}

function isLocalAbsolutePath(path) {
  return typeof path === 'string' && isAbsolute(path) && !WINDOWS_DEVICE_PATH.test(path) && !path.includes('\0');
}

export function detectCompetingContextGuards({
  pluginsDir = join(CONFIG_DIR, 'plugins'), configPath = join(CONFIG_DIR, 'config.json'), workspacePaths = [],
} = {}) {
  const config = readJson(configPath, 1024 * 1024);
  const competitors = new Set();
  for (const name of readDirectories(pluginsDir)) {
    const pluginName = name.toLowerCase();
    if (pluginName === 'archive-manager') continue;
    const enabled = configuredPluginEnabled(config, name);
    if (enabled === false) continue;
    const directory = join(pluginsDir, name);
    if (pluginName === 'obsidian-prism') {
      if (!isLocalAbsolutePath(directory) || /^[\\/]{2}/u.test(directory) ||
          !isDirectory(pluginsDir) || !isDirectory(directory)) continue;
      const manifest = readJson(join(directory, 'plugin.json'));
      if (manifest?.disabled === true || manifest?.enabled === false) continue;
      const prismConfig = readJson(join(directory, 'config.json'), 1024 * 1024);
      if (prismConfig?.contextGuard === 'on' || prismConfig?.contextGuard === true) competitors.add(name);
      continue;
    }
    const directoryMatches = GUARD_PATTERN.test(name);
    const hooks = readJson(join(directory, 'hooks.json'));
    if (hooks ? findContextHooks(hooks, directoryMatches).length === 0 : !directoryMatches) continue;
    if (enabled === undefined && readJson(join(directory, 'plugin.json'))?.disabled === true) continue;
    competitors.add(name);
  }

  for (const workspace of Array.isArray(workspacePaths) ? workspacePaths : []) {
    if (!isLocalAbsolutePath(workspace)) continue;
    const customizations = join(workspace, '.agents');
    if (!isDirectory(workspace) || !isDirectory(customizations)) continue;
    for (const name of findContextHooks(readJson(join(customizations, 'hooks.json')))) competitors.add(name);
  }

  return { yielded: competitors.size > 0, competitors: [...competitors].sort() };
}

export function getContextGuardStatus(preferences = {}, options = {}) {
  const mode = preferences?.contextGuardMode ?? CONTEXT_GUARD_DEFAULTS.contextGuardMode;
  if (mode === 'off') return { effectiveState: 'disabled', competitors: [] };
  const { yielded, competitors } = detectCompetingContextGuards(options);
  return { effectiveState: mode !== 'on' && yielded ? 'yielded' : 'active', competitors };
}

function readGuardPreferences(dataDir) {
  const raw = readJson(join(dataDir, 'preferences.json')) ?? {};
  const prefs = { ...CONTEXT_GUARD_DEFAULTS, language: resolveLanguage(raw.language) };
  if (validContextGuardMode(raw.contextGuardMode)) prefs.contextGuardMode = raw.contextGuardMode;
  if (validContextGuardDelivery(raw.contextGuardDelivery)) prefs.contextGuardDelivery = raw.contextGuardDelivery;
  if (validContextGuardWarnPct(raw.contextGuardWarnPct)) prefs.contextGuardWarnPct = raw.contextGuardWarnPct;
  if (validContextGuardCriticalPct(raw.contextGuardCriticalPct)) prefs.contextGuardCriticalPct = raw.contextGuardCriticalPct;
  if (prefs.contextGuardWarnPct >= prefs.contextGuardCriticalPct) {
    prefs.contextGuardWarnPct = CONTEXT_GUARD_DEFAULTS.contextGuardWarnPct;
    prefs.contextGuardCriticalPct = CONTEXT_GUARD_DEFAULTS.contextGuardCriticalPct;
  }
  if (validContextGuardComfortCap(raw.contextGuardComfortCap)) prefs.contextGuardComfortCap = raw.contextGuardComfortCap;
  return prefs;
}

function transcriptFilename(agyDir, conversationId, path) {
  if (!isSafeConversationId(conversationId) || typeof path !== 'string') return null;
  const expanded = /^~[\\/]/u.test(path) ? join(homedir(), path.slice(2)) : path;
  if (!isLocalAbsolutePath(expanded)) return null;
  const directory = join(agyDir, 'brain', conversationId, '.system_generated', 'logs');
  return TRANSCRIPT_NAMES.find(name => relative(join(directory, name), normalize(expanded)) === '') ?? null;
}

function nonnegativeInteger(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function parseTailMetrics(rows) {
  let sample;
  let checkpoint = false;
  const userSteps = new Set();
  for (let index = rows.length - 1; index >= 0; index--) {
    const row = rows[index];
    if (row?.type === 'USER_INPUT' && row.source === 'USER_EXPLICIT' && nonnegativeInteger(row.step_index)) {
      userSteps.add(row.step_index);
    }
    if (row?.type === 'CHECKPOINT') checkpoint = true;
    if (!sample && !checkpoint && row?.type === 'PLANNER_RESPONSE') {
      const input = nonnegativeInteger(row.input_tokens) ? row.input_tokens : 0;
      const cache = nonnegativeInteger(row.cache_read_tokens) ? row.cache_read_tokens : 0;
      const currentTokens = input + cache;
      if (!Number.isSafeInteger(currentTokens) || currentTokens === 0) continue;
      sample = {
        currentTokens,
        model: typeof row.model === 'string' ? row.model.trim() : '',
        sampleStep: nonnegativeInteger(row.step_index) ? row.step_index : null,
        sampleTime: typeof row.created_at === 'string' ? Date.parse(row.created_at) || null : null,
      };
    }
  }
  return { sample, checkpoint, userSteps: [...userSteps] };
}

async function readMetrics(payload, agyDir, preferences) {
  const filename = transcriptFilename(agyDir, payload.conversationId, payload.transcriptPath);
  if (!filename) return null;
  const options = { filenames: [filename], maxBytes: 256 * 1024 };
  let tail = await readTranscriptTail(agyDir, payload.conversationId, options);
  let parsed = parseTailMetrics(tail?.rows ?? []);
  const needsEarlierRows = parsed.sample ? parsed.userSteps.length === 0 : !parsed.checkpoint;
  if (!tail || (tail.truncated && needsEarlierRows)) {
    tail = await readTranscriptTail(agyDir, payload.conversationId, { ...options, maxBytes: 1024 * 1024 });
    parsed = parseTailMetrics(tail?.rows ?? []);
  }
  if (!parsed.sample) return null;

  const model = parsed.sample.model || (typeof payload.modelName === 'string' ? payload.modelName : '');
  const label = model.toLowerCase().replace(/[\s_]+/gu, '-').replace(/^model-/u, '');
  const physicalWindow = MODEL_WINDOWS.find(([prefix]) => label.startsWith(prefix))?.[1] ?? 200000;
  const cap = preferences.contextGuardComfortCap;
  const effectiveBudget = cap > 0 ? Math.min(cap, physicalWindow) : physicalWindow;
  const ratio = parsed.sample.currentTokens / effectiveBudget * 100;
  const level = ratio >= preferences.contextGuardCriticalPct ? 'critical'
    : ratio >= preferences.contextGuardWarnPct ? 'warn' : 'normal';
  return { ...parsed.sample, userSteps: parsed.userSteps, effectiveBudget, physicalWindow, ratioPct: Math.round(ratio), level };
}

function removeLock(lockPath, owner) {
  try { unlinkSync(join(lockPath, owner)); } catch { return; }
  try { rmdirSync(lockPath); } catch {}
}

function clearDeadLock(lockPath) {
  try {
    if (!isDirectory(lockPath)) return false;
    const owners = readdirSync(lockPath);
    if (owners.length === 0) {
      rmdirSync(lockPath);
      return true;
    }
    const match = owners.length === 1 && LOCK_OWNER.exec(owners[0]);
    const pid = match && Number(match[1]);
    if (!pid || pid > 2147483647) return false;
    try { process.kill(pid, 0); } catch (error) {
      if (error.code !== 'ESRCH') return false;
      removeLock(lockPath, owners[0]);
      return true;
    }
  } catch {}
  return false;
}

function acquireStateLock(lockPath) {
  // Publish a nonempty directory with a single rename. A recovering hook can
  // only remove the dead owner's unique marker, even when another hook wins.
  const owner = `${process.pid}-${randomUUID()}`;
  const pending = mkdtempSync(`${lockPath}.`);
  let acquired = false;
  try {
    writeFileSync(join(pending, owner), '', { flag: 'wx', mode: 0o600 });
    try { renameSync(pending, lockPath); } catch {
      if (!clearDeadLock(lockPath)) return null;
      try { renameSync(pending, lockPath); } catch { return null; }
    }
    acquired = true;
    return () => removeLock(lockPath, owner);
  } finally {
    if (!acquired) {
      try { unlinkSync(join(pending, owner)); } catch {}
      try { rmdirSync(pending); } catch {}
    }
  }
}

function writeState(path, conversations) {
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    const fd = openSync(temp, 'wx', 0o600);
    try {
      writeFileSync(fd, JSON.stringify({ conversations }) + '\n');
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, path);
  } finally {
    try { unlinkSync(temp); } catch {}
  }
}

function withState(dataDir, conversationId, update) {
  mkdirSync(dataDir, { recursive: true });
  const path = join(dataDir, STATE_NAME);
  const release = acquireStateLock(`${path}.lock`);
  if (!release) return null;
  try {
    const prior = readJson(path)?.conversations;
    const conversations = new Map(Object.entries(isRecord(prior) ? prior : {}));
    const previous = conversations.get(conversationId) ?? {};
    const { next, result } = update(previous);
    if (JSON.stringify(previous) !== JSON.stringify(next)) {
      conversations.set(conversationId, { ...next, updatedAt: Date.now() });
      const recent = [...conversations].sort((a, b) => (b[1]?.updatedAt ?? 0) - (a[1]?.updatedAt ?? 0));
      writeState(path, Object.fromEntries(recent.slice(0, MAX_CONTEXT_ENTRIES)));
    }
    return result;
  } finally {
    release();
  }
}

function isOlderSample(metrics, previous) {
  if (metrics.sampleTime && previous.sampleTime) return metrics.sampleTime < previous.sampleTime;
  return metrics.sampleStep !== null && nonnegativeInteger(previous.sampleStep) && metrics.sampleStep < previous.sampleStep;
}

function observe(metrics, previous) {
  const next = { ...previous };
  if (previous.notice && previous.lastTokens >= 30000 && metrics.currentTokens <= previous.lastTokens * 0.65) {
    next.reliefFromTokens = previous.lastTokens;
    delete next.notice;
  }
  const turnStep = previous.turnStep ?? -1;
  const newTurns = metrics.userSteps.filter(step => step > turnStep);
  return Object.assign(next, {
    lastTokens: metrics.currentTokens,
    lastRatioPct: metrics.ratioPct,
    lastLevel: metrics.level,
    sampleStep: metrics.sampleStep,
    sampleTime: metrics.sampleTime,
    turnStep: Math.max(turnStep, ...newTurns),
    turnNumber: (previous.turnNumber ?? 0) + newTurns.length,
  });
}

function shouldNotify(metrics, next) {
  if (metrics.level === 'normal') return false;
  const notice = next.notice;
  if (!notice || NOTICE_RANK[metrics.level] > NOTICE_RANK[notice.level]) return true;
  const elapsed = next.turnNumber - notice.turn;
  return elapsed > 0 && (metrics.ratioPct >= notice.ratioPct + 8 || (metrics.level === 'critical' && elapsed >= 2));
}

function renderNotice(level, metrics, prefs, previousTokens) {
  const text = createTranslator(prefs.language);
  const format = new Intl.NumberFormat(prefs.language).format;
  const withBanner = prefs.contextGuardDelivery !== 'ai';
  const withAi = prefs.contextGuardDelivery === 'ai' || (prefs.contextGuardDelivery === 'hybrid' && level === 'critical');
  let banner;
  let systemMessage;
  if (level === 'relief') {
    const values = [format(previousTokens), format(metrics.currentTokens)];
    if (withBanner) banner = text('ctxGuardReliefBanner', ...values);
    if (withAi) systemMessage = text('ctxGuardReliefAiNotice', ...values);
  } else {
    const metric = `${format(metrics.currentTokens)} / ${format(metrics.effectiveBudget)} (${metrics.ratioPct}%)`;
    const advice = text(level === 'critical' ? 'ctxGuardCriticalAdvice' : 'ctxGuardWarnAdvice');
    if (withBanner) banner = text('ctxGuardBanner', level, metric, advice);
    if (withAi) systemMessage = text('ctxGuardAiNotice', level, metric, advice, level === 'critical');
  }
  const userMarkdown = banner ? `${banner}\n\n[${text('ctxGuardContinueLink')}](${CONTINUE_URL})` : '';
  return { emit: Boolean(userMarkdown || systemMessage), level, userMarkdown, systemMessage: systemMessage ?? '', metrics };
}

async function handleContextGuard({
  payload = {}, dataDir = resolveDataDir(), agyDir = join(homedir(), '.gemini', 'antigravity'),
  pluginsDir, configPath, workspacePaths = payload?.workspacePaths,
} = {}, stop = false) {
  const prefs = readGuardPreferences(dataDir);
  if (prefs.contextGuardMode === 'off') return { emit: false, disabled: true };
  if (prefs.contextGuardMode === 'auto') {
    const competition = detectCompetingContextGuards({ pluginsDir, configPath, workspacePaths });
    if (competition.yielded) return { emit: false, ...competition };
  }
  const metrics = await readMetrics(payload ?? {}, agyDir, prefs);
  if (!metrics) return { emit: false };
  return withState(dataDir, payload.conversationId, previous => {
    if (isOlderSample(metrics, previous)) return { next: previous, result: { emit: false, metrics } };
    const next = observe(metrics, previous);
    let result = { emit: false, level: metrics.level, metrics };
    if (!stop && next.reliefFromTokens != null) {
      result = renderNotice('relief', metrics, prefs, next.reliefFromTokens);
      delete next.reliefFromTokens;
    } else if (!stop && shouldNotify(metrics, next)) {
      result = renderNotice(metrics.level, metrics, prefs);
      if (result.emit) next.notice = { level: metrics.level, ratioPct: metrics.ratioPct, turn: next.turnNumber };
    }
    return { next, result };
  }) ?? { emit: false };
}

export const evaluateContextGuard = options => handleContextGuard(options);
export const recordStopTelemetry = options => handleContextGuard(options, true);
