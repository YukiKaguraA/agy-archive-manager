import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, parse, sep } from 'node:path';
import { isSafeConversationId } from './conversation-stats.mjs';

const MiB = 1024 * 1024;
const MAX_LINE_BYTES = MiB;
const MAX_SCAN_BYTES = 128 * MiB;
const MAX_UNINDEXED_BYTES = 32 * MiB;
const MAX_LEDGER_STEPS = 100000;
const FINGERPRINT_BYTES = 32768;
const STAT_OPTIONS = { bigint: true };
const READ_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0) |
  (constants.O_NOATIME ?? 0);
const decoder = new TextDecoder('utf-8', { fatal: true });

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function numeric(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function sameFile(a, b) {
  return a.dev === b.dev && a.ino === b.ino;
}

export function unchangedFile(a, b) {
  return sameFile(a, b) && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
}

export async function localFileSnapshot(path) {
  // Reject network/device syntax and linked components, including directories.
  if (typeof path !== 'string' || !isAbsolute(path) || /^[\\/]{2}/u.test(path) ||
      (process.platform === 'win32' && (!/^[A-Za-z]:[\\/]/u.test(path) || path.slice(2).includes(':')))) {
    return { state: 'unavailable' };
  }
  const root = parse(path).root;
  let current = root;
  const parts = path.slice(root.length).split(process.platform === 'win32' ? /[\\/]/u : sep).filter(Boolean);
  if (!parts.length) return { state: 'not-file' };
  const parents = [];
  try {
    for (const [index, part] of parts.entries()) {
      if (part === '.' || part === '..' ||
          (process.platform === 'win32' && /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:[. ]|$)/iu.test(part))) {
        return { state: 'unavailable' };
      }
      current = join(current, part);
      const stat = await lstat(current, STAT_OPTIONS);
      if (stat.isSymbolicLink()) return { state: 'unavailable' };
      if (index === parts.length - 1) return stat.isFile() ? { state: 'file', stat, parents } : { state: 'not-file' };
      if (!stat.isDirectory()) return { state: 'not-file' };
      parents.push(stat);
    }
  } catch (error) {
    return { state: error.code === 'ENOENT' ? 'missing' : 'unavailable' };
  }
  return { state: 'unavailable' };
}

export async function checkLocalFile(path) {
  return (await localFileSnapshot(path)).state;
}

export function unchangedLocalFile(expected, current) {
  return expected.state === 'file' && current.state === 'file' && unchangedFile(expected.stat, current.stat) &&
    current.parents.length === expected.parents.length &&
    current.parents.every((parent, index) => sameFile(expected.parents[index], parent));
}

async function withLocalFile(path, maxBytes, read) {
  const expected = await localFileSnapshot(path);
  if (expected.state !== 'file') return { state: expected.state };
  if (expected.stat.size > BigInt(maxBytes)) return { state: 'unavailable' };
  let handle;
  try {
    handle = await open(path, READ_FLAGS);
    const opened = await handle.stat(STAT_OPTIONS);
    if (!opened.isFile() || !unchangedFile(expected.stat, opened)) return { state: 'unavailable' };
    const value = await read(handle, opened);
    const current = await localFileSnapshot(path);
    if (!unchangedLocalFile(expected, current) || !unchangedFile(opened, await handle.stat(STAT_OPTIONS))) {
      return { state: 'unavailable' };
    }
    await handle.close();
    handle = null;
    return { state: 'file', stat: opened, value };
  } catch {
    return { state: 'unavailable' };
  } finally {
    await handle?.close().catch(() => {});
  }
}

async function readBytes(handle, position, length) {
  const bytes = Buffer.allocUnsafe(length);
  let offset = 0;
  while (offset < bytes.length) {
    const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, position + offset);
    if (!bytesRead) throw new Error('Incomplete ledger read');
    offset += bytesRead;
  }
  return bytes;
}

function parseJson(bytes) {
  return JSON.parse(decoder.decode(bytes));
}

export async function readJsonIfSafe(path, cache, maxBytes = 2 * MiB) {
  const result = await withLocalFile(path, maxBytes, async (handle, stat) => {
    const previous = cache.get(path);
    if (previous && unchangedFile(previous.stat, stat)) return previous.value;
    return parseJson(await readBytes(handle, 0, Number(stat.size)));
  });
  if (result.state !== 'file') {
    cache.delete(path);
    return null;
  }
  cache.set(path, { stat: result.stat, value: result.value });
  return result.value;
}

export function defaultAgyContextCatalogPath() {
  const home = homedir();
  let dataHome = process.env.XDG_STATE_HOME || join(home, '.local', 'state');
  if (process.platform === 'win32') dataHome = process.env.LOCALAPPDATA || join(home, 'AppData', 'Local');
  if (process.platform === 'darwin') dataHome = join(home, 'Library', 'Application Support');
  return join(dataHome, 'AntigravityContextMeter', 'pricing_catalog_cache.json');
}

export async function computeHeadTailFingerprint(handle, size, mtimeMs) {
  const length = Math.min(size, FINGERPRINT_BYTES);
  const hash = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  const headHash = hash(await readBytes(handle, 0, length));
  const tailHash = size <= length ? headHash : hash(await readBytes(handle, size - length, length));
  return { size, mtimeMs: Math.trunc(mtimeMs), headHash, tailHash };
}

function modelKey(value) {
  return typeof value === 'string' ? value.trim().toLowerCase().replace(/^models\//u, '') : '';
}

function catalogTiers(catalog) {
  const models = new Map();
  if (!record(catalog?.models)) return models;
  for (const [key, entries] of Object.entries(catalog.models)) {
    const normalized = modelKey(key);
    if (!normalized || !Array.isArray(entries)) continue;
    const tiers = entries.filter(tier => record(tier) &&
      [tier.inputPerMillion, tier.outputPerMillion, tier.cacheReadPerMillion].every(rate => numeric(rate) !== null) &&
      [tier.minPromptTokens, tier.maxPromptTokens].every(bound => bound == null || numeric(bound) !== null) &&
      (tier.minPromptTokens == null || tier.maxPromptTokens == null || tier.minPromptTokens <= tier.maxPromptTokens));
    if (tiers.length) models.set(normalized, tiers);
  }
  return models;
}

function savingsRate(pricing, call, promptTokens) {
  const key = modelKey(call.modelKey) || modelKey(call.modelExactId) || modelKey(call.model);
  const tiers = pricing.get(key);
  if (!tiers) return null;
  const tier = tiers.find(rate => (rate.minPromptTokens == null || promptTokens >= rate.minPromptTokens) &&
    (rate.maxPromptTokens == null || promptTokens <= rate.maxPromptTokens)) ?? tiers[0];
  return tier ? Math.max(0, tier.inputPerMillion - tier.cacheReadPerMillion) : null;
}

function summarizeCalls(catalog) {
  const pricing = catalogTiers(catalog);
  const models = new Map();
  const summary = {
    source: 'agy-context', stepCount: 0, inputTokens: 0, cacheReadTokens: 0, outputTokens: 0,
    totalTokens: 0, thinkingTokens: null, responseTokens: null, peakContextTokens: null,
    contextLimitTokens: null, peakContextRatio: null, compactionCount: null, revertedStepCount: null,
    costUsd: null, savedCostUsd: null, pricedSteps: 0, unpricedSteps: 0,
  };
  let speedOutput = 0;
  let duration = 0;
  let tpsSum = 0;
  let tpsCount = 0;
  let ttftSum = 0;
  let ttftCount = 0;
  return {
    add(call) {
      if (call.outcomeStatus === 'failed' || call.outcomeStatus === 'network') return;
      const input = numeric(call.inputTokens) ?? 0;
      const cache = numeric(call.cacheReadTokens) ?? numeric(call.cacheTokens) ?? 0;
      const output = numeric(call.outputTokens) ?? 0;
      const thinking = numeric(call.thinkingTokens);
      const response = numeric(call.responseTokens);
      const total = input + cache + output;
      summary.stepCount++;
      summary.inputTokens += input;
      summary.cacheReadTokens += cache;
      summary.outputTokens += output;
      summary.totalTokens += total;
      if (thinking !== null) summary.thinkingTokens = (summary.thinkingTokens ?? 0) + thinking;
      if (response !== null) summary.responseTokens = (summary.responseTokens ?? 0) + response;
      if (input + cache > 0) summary.peakContextTokens = Math.max(summary.peakContextTokens ?? 0, input + cache);
      const elapsed = numeric(call.durationSec);
      if (elapsed > 0 && output > 0) {
        duration += elapsed;
        speedOutput += output;
      }
      if (numeric(call.tps) > 0) {
        tpsSum += call.tps;
        tpsCount++;
      }
      if (numeric(call.ttftSec) > 0) {
        ttftSum += call.ttftSec;
        ttftCount++;
      }
      const name = [call.modelLabel, call.model, call.modelKey].find(value => typeof value === 'string' && value.trim())?.trim();
      if (name && !models.has(name)) {
        models.set(name, { name, steps: 0, totalTokens: 0, costUsd: null, hasUnpricedSteps: false });
      }
      const model = models.get(name);
      if (model) {
        model.steps++;
        model.totalTokens += total;
      }
      const cost = call.isPriced === true ? numeric(call.costUSD) : null;
      if (cost !== null) {
        summary.costUsd = (summary.costUsd ?? 0) + cost;
        summary.pricedSteps++;
        if (model) model.costUsd = (model.costUsd ?? 0) + cost;
      } else if (total > 0) {
        summary.unpricedSteps++;
        if (model) model.hasUnpricedSteps = true;
      }
      const rate = savingsRate(pricing, call, input + cache);
      if (rate !== null) summary.savedCostUsd = (summary.savedCostUsd ?? 0) + cache / 1e6 * rate;
    },
    finish() {
      if (!summary.stepCount) return null;
      const promptTokens = summary.inputTokens + summary.cacheReadTokens;
      const avgTokPerSec = duration > 0 ? speedOutput / duration : tpsCount ? tpsSum / tpsCount : null;
      const avgTtftSec = ttftCount ? ttftSum / ttftCount : null;
      if ([promptTokens, avgTokPerSec, avgTtftSec, ...Object.values(summary)]
        .some(value => typeof value === 'number' && !Number.isFinite(value))) {
        throw new Error('Ledger totals exceed supported ranges');
      }
      return {
        ...summary,
        cacheHitRate: promptTokens > 0 ? summary.cacheReadTokens / promptTokens : null,
        avgTokPerSec,
        avgTtftSec,
        models: [...models.values()].sort((a, b) => b.totalTokens - a.totalTokens || a.name.localeCompare(b.name)),
      };
    },
  };
}

function callConversationId(call) {
  return typeof call?.cascadeId === 'string' ? call.cascadeId.trim().toLowerCase() : '';
}

async function readIndexedCalls(handle, size, ranges, id, summary) {
  if (!Array.isArray(ranges) || ranges.length > MAX_LEDGER_STEPS) throw new Error('Invalid ledger ranges');
  if (ranges.some(range => !Array.isArray(range) || range.length !== 2 || !range.every(Number.isSafeInteger))) {
    throw new Error('Invalid ledger range');
  }
  const ordered = [...ranges].sort(([a], [b]) => a - b);
  let bytes = 0;
  let previousEnd = 0;
  for (const [start, end] of ordered) {
    const length = end - start;
    bytes += length;
    if (start < previousEnd || length <= 0 || end > size || length > MAX_LINE_BYTES || bytes > MAX_SCAN_BYTES) {
      throw new Error('Ledger range out of bounds');
    }
    previousEnd = end;
  }
  for (const [start, end] of ordered) {
    const call = parseJson(await readBytes(handle, start, end - start));
    if (!record(call) || callConversationId(call) !== id) throw new Error('Ledger range has the wrong conversation');
    summary.add(call);
  }
}

export async function readAgyContextLedger(conversationId, {
  agyContextLedgerPath, agyContextIndexPath, agyContextCatalogPath = defaultAgyContextCatalogPath(), cache = new Map(),
} = {}) {
  if (!isSafeConversationId(conversationId)) return { telemetry: null, ledgerStatus: 'unreadable' };
  const id = conversationId.toLowerCase();
  const read = await withLocalFile(agyContextLedgerPath, Number.MAX_SAFE_INTEGER, async (handle, stat) => {
    const size = Number(stat.size);
    const index = await readJsonIfSafe(agyContextIndexPath, cache, 16 * MiB);
    const fingerprint = index?.version === 1 && record(index.fingerprint) && record(index.byCascadeId)
      ? await computeHeadTailFingerprint(handle, size, Number(stat.mtimeMs)) : null;
    const indexed = fingerprint && Object.entries(fingerprint).every(([key, value]) => index.fingerprint[key] === value);
    if (indexed && !Object.hasOwn(index.byCascadeId, id)) return { telemetry: null, ledgerStatus: 'unrecorded' };
    if (indexed && Array.isArray(index.byCascadeId[id]) && !index.byCascadeId[id].length) {
      return { telemetry: null, ledgerStatus: 'unrecorded' };
    }
    if (!indexed && size > MAX_UNINDEXED_BYTES) return { telemetry: null, ledgerStatus: 'unreadable' };
    const catalog = await readJsonIfSafe(agyContextCatalogPath, cache, 4 * MiB);
    const summary = summarizeCalls(catalog);
    if (indexed) {
      await readIndexedCalls(handle, size, index.byCascadeId[id], id, summary);
    } else {
      const ledger = parseJson(await readBytes(handle, 0, size));
      if (!record(ledger?.calls)) return { telemetry: null, ledgerStatus: 'incompatible' };
      let matched = 0;
      for (const key of Object.keys(ledger.calls)) {
        const call = ledger.calls[key];
        if (!record(call) || callConversationId(call) !== id) continue;
        if (++matched > MAX_LEDGER_STEPS) return { telemetry: null, ledgerStatus: 'unreadable' };
        summary.add(call);
      }
    }
    const telemetry = summary.finish();
    return { telemetry, ledgerStatus: telemetry ? 'ok' : 'unrecorded' };
  });
  if (read.state === 'file') return read.value;
  return { telemetry: null, ledgerStatus: read.state === 'missing' ? 'missing' : 'unreadable' };
}
