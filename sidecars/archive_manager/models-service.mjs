import { opendir } from 'node:fs/promises';
import {
  COMPACT_TRANSCRIPT, FULL_TRANSCRIPT, inspectBrainDirectory, inspectTranscriptLogs, isSafeConversationId, readTranscriptTail,
} from './transcript-tail.mjs';

const MODELS_ENDPOINT = '/exa.language_server_pb.LanguageServerService/GetUserStatus';
const CACHE_TTL_MS = 60_000;
const REQUEST_TIMEOUT_MS = 5000;
const RECENT_LIMIT = 8;
const MODEL_LOGS = [COMPACT_TRANSCRIPT, FULL_TRANSCRIPT];

function officialId(value) {
  return typeof value === 'string' && /^[^\p{C}\s]{1,128}$/u.test(value) && !/^custom-/i.test(value) &&
    value !== '__current__' && value !== '__follow_settings__' ? value : '';
}

function trimmed(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function enumValue(config) {
  const value = config?.modelOrAlias?.model || config?.modelOrAlias?.alias;
  return typeof value === 'number' ? String(value) : trimmed(value);
}

function parseModelStatus(body) {
  const config = body?.userStatus?.cascadeModelConfigData;
  if (!Array.isArray(config?.clientModelConfigs)) throw new Error('Missing model configuration');
  const defaultEnum = enumValue(config.defaultOverrideModelConfig);
  const modelsById = new Map();
  let defaultModelId = '';
  for (const row of config.clientModelConfigs) {
    const modelId = officialId(trimmed(row?.modelId));
    const label = trimmed(row?.label);
    if (!modelId || !label || modelsById.has(modelId)) continue;
    const value = enumValue(row);
    const isDefault = Boolean(defaultEnum && value === defaultEnum);
    if (isDefault && !defaultModelId) defaultModelId = modelId;
    modelsById.set(modelId, { modelId, label, tag: trimmed(row.tagTitle), enumValue: value, isDefault });
  }
  return { ok: true, models: Array.from(modelsById.values()), defaultModelId };
}

export function createModelsService({ agyDir, lsAddress, csrfToken, fetchImpl = globalThis.fetch }) {
  let cached;
  let cachedAt = 0;
  let inFlight;

  function unavailable(error) {
    return cached ? { ...cached, ok: false, stale: true, error } : { ok: false, models: [], defaultModelId: '', error };
  }

  async function requestModels() {
    if (!lsAddress || !csrfToken) return unavailable('Language Server connection is unavailable');
    const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    try {
      const response = await fetchImpl(`http://${lsAddress}${MODELS_ENDPOINT}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Connect-Protocol-Version': '1',
          'x-codeium-csrf-token': csrfToken,
          'x-antigravity-csrf-token': csrfToken,
        },
        body: '{}',
        signal,
      });
      if (!response.ok) return unavailable(`GetUserStatus returned HTTP ${Number(response.status) || 0}`);
      cached = parseModelStatus(await response.json());
      cachedAt = Date.now();
      return cached;
    } catch {
      return unavailable(signal.aborted ? 'GetUserStatus timed out' : 'GetUserStatus failed');
    }
  }

  async function listOfficialModels({ force = false } = {}) {
    if (!force && cached && Date.now() - cachedAt < CACHE_TTL_MS) return cached;
    inFlight ??= requestModels().finally(() => { inFlight = undefined; });
    return inFlight;
  }

  async function detectSessionLastModel(conversationId, officialIdSet = null) {
    const log = await readTranscriptTail(agyDir, conversationId, { filenames: MODEL_LOGS, maxBytes: 64 * 1024 });
    if (!log) return '';
    for (let index = log.rows.length - 1; index >= 0; index--) {
      const id = officialId(trimmed(log.rows[index].model));
      if (id && (!officialIdSet || officialIdSet.has(id))) return id;
    }
    return '';
  }

  async function detectRecentActiveOfficialModel(officialIdSet = null) {
    const brain = await inspectBrainDirectory(agyDir);
    if (!brain) return '';
    const recent = [];
    const compare = (a, b) => b.mtimeMs - a.mtimeMs || a.id.localeCompare(b.id);
    try {
      for await (const entry of await opendir(brain.path)) {
        if (!entry.isDirectory() || !isSafeConversationId(entry.name)) continue;
        const log = await inspectTranscriptLogs(agyDir, entry.name, MODEL_LOGS);
        if (!log) continue;
        recent.push({ id: entry.name, mtimeMs: log.mtimeMs });
        recent.sort(compare);
        if (recent.length > RECENT_LIMIT) recent.pop();
      }
    } catch {
      return '';
    }
    for (const { id } of recent) {
      const modelId = await detectSessionLastModel(id, officialIdSet);
      if (modelId) return modelId;
    }
    return '';
  }

  async function resolveEffectiveModel({ preferredModel = '__current__', sourceConversationId = '', force = false, modelInfo } = {}) {
    const info = modelInfo ?? await listOfficialModels({ force });
    const modelsById = new Map(info.models.map(model => [model.modelId, model]));
    const officialIds = modelsById.size ? new Set(modelsById.keys()) : null;
    const preferred = officialId(trimmed(preferredModel));
    if (preferred && (!officialIds || officialIds.has(preferred))) {
      return { modelId: preferred, label: modelsById.get(preferred)?.label ?? preferred, source: 'configured' };
    }
    const result = (modelId, source) => ({
      modelId, label: modelsById.get(modelId)?.label ?? modelId, source,
      ...(preferred ? { fallbackFrom: preferred } : {}),
    });
    const session = await detectSessionLastModel(sourceConversationId, officialIds);
    if (session) return result(session, 'session');
    const active = await detectRecentActiveOfficialModel(officialIds);
    if (active) return result(active, 'active');
    if (info.defaultModelId) return result(info.defaultModelId, 'default');
    return result('', 'host');
  }

  return { listOfficialModels, detectSessionLastModel, detectRecentActiveOfficialModel, resolveEffectiveModel };
}
