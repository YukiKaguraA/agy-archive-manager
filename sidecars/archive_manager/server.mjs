import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { validateSelection, resolveSelection } from './selection-export.mjs';
import { buildSelectionMarkdown, saveSelectionMarkdown } from './markdown-export.mjs';
import { accessSync, closeSync, constants, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { SidecarApp } from 'sidecar_sdk';
import { createTranslator, DEFAULT_LANGUAGE, getRequestLanguage, isSupportedLanguage, runWithLocale, t, UNASSIGNED_PROJECT, withRequestLocale } from './server-locale.mjs';
import { createReadingPositions } from './reading-positions.mjs';
import { bookmarkList, bookmarkMutation, replaceBookmarks } from './bookmarks.mjs';
import { indexMessages, matchingMessages, SYNTHETIC_STEP } from './message-locator.mjs';
import { filterSearch, beginSearch } from './search.mjs';
import { createConversationStats, isSafeConversationId, measureConversationSizeBytes } from './conversation-stats.mjs';
import { createSessionDetailStats } from './session-detail-stats.mjs';
import { createPluginUpdater } from './plugin-updater.mjs';
import { startSidebarInjector } from './sidebar_injector.mjs';
import { createModelsService } from './models-service.mjs';
import { classifyConversationSummary, isHiddenAuxiliarySession, MAX_SUMMARY_BYTES, normalizeUuid, readIndexedRelationship } from './summary-relations.mjs';
import {
  buildTransferPrompt, filePaths, inspectHandoffSnapshot, isWriteTool, normalizedPath,
  normalizeToolName, redactSensitiveText, toolArgs,
} from './session-handoff.mjs';
import { COMPACT_TRANSCRIPT, FULL_TRANSCRIPT, getVisibleTranscriptMessage, stripUserPromptWrappers } from './transcript-tail.mjs';
import { buildMarkdownExport, normalizeRoleDisplayName, sanitizeFilename, saveBatchMarkdownExport } from './markdown-export.mjs';
import { createStorageHealthScanner, readLanguageServerMemory, resolveStorageRoot } from './storage-health.mjs';
import {
  CONTEXT_GUARD_DEFAULTS, getContextGuardStatus, resolveDataDir, validContextGuardComfortCap,
  validContextGuardCriticalPct, validContextGuardDelivery, validContextGuardMode, validContextGuardWarnPct,
} from './context-guard.mjs';

const execFileAsync = promisify(execFile);
const __dirname = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = resolve(__dirname, '..', '..');
const HOME = homedir();
const AGY_DIR = join(HOME, '.gemini', 'antigravity');
const SUMMARIES_DB = join(AGY_DIR, 'conversation_summaries.db');
const BRAIN_DIR = join(AGY_DIR, 'brain');
const PROJECTS_DIR = join(HOME, '.gemini', 'config', 'projects');
const DATA_DIR = resolveDataDir();
const positions = createReadingPositions(join(DATA_DIR, 'reading-positions.json'), writeSidecarJson);
const READING_FIELDS = ['rememberReadingPosition', 'showConversationTimeline'];
const META_FILE = join(DATA_DIR, 'meta.json');
const PREFERENCES_FILE = join(DATA_DIR, 'preferences.json');
const DEFAULT_EXPORT_DIR = join(HOME, 'Documents', 'Antigravity-Exports');
const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_RETENTION_DAYS = 7;
const TRASH_SWEEP_INTERVAL_MS = 60 * 60 * 1000;
const inspectConversation = createConversationStats(AGY_DIR);
const inspectSessionDetail = createSessionDetailStats(AGY_DIR, { inspectConversation });

const LS_ADDRESS = process.env.ANTIGRAVITY_LS_ADDRESS || 'localhost:5387';
const CSRF_TOKEN = process.env.ANTIGRAVITY_CSRF_TOKEN || '';
const modelsService = createModelsService({ agyDir: AGY_DIR, lsAddress: LS_ADDRESS, csrfToken: CSRF_TOKEN });
const storageHealth = createStorageHealthScanner({ agyDir: AGY_DIR, getProcessMemory: () => readLanguageServerMemory(execFileAsync) });
const CURRENT_MODEL = '__current__';
const FOLLOW_SETTINGS = '__follow_settings__';
const NO_PROJECT = 'outside-of-project';

mkdirSync(DATA_DIR, { recursive: true });

// Guard against EPIPE on stdio pipes
for (const stream of [process.stdout, process.stderr]) {
  stream?.on?.('error', (err) => {
    if (err?.code === 'EPIPE') return;
  });
}

// Internal Antigravity ConversationService Connect HTTP+JSON client
async function callConversationService(method, body = {}) {
  const url = `http://${LS_ADDRESS}/product.v1.ConversationService/${method}`;
  const res = await fetch(url, {
    method: 'POST',
    signal: AbortSignal.timeout(15000),
    headers: {
      'Content-Type': 'application/json',
      'Connect-Protocol-Version': '1',
      'x-antigravity-csrf-token': CSRF_TOKEN,
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let parsed = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { raw: text };
  }
  if (!res.ok) {
    const msg = parsed?.message || parsed?.error || text || `HTTP ${res.status}`;
    const err = new Error(t('upstreamFailed', method, msg));
    err.notFound = parsed?.code === 'not_found';
    throw err;
  }
  if (!isRecord(parsed) || Object.hasOwn(parsed, 'raw')) {
    throw new Error(t('upstreamInvalidResponse', method));
  }
  return parsed;
}

async function listAllNativeConversations() {
  const all = new Map();
  const seenTokens = new Set();
  let pageToken = '';
  do {
    const req = { pageSize: 100, includeArchived: true };
    if (pageToken) req.pageToken = pageToken;
    const res = await callConversationService('ListConversations', req);
    const batch = res.conversations ?? [];
    if (!Array.isArray(batch) || batch.some((conversation) => typeof conversation?.id !== 'string' || !conversation.id)) {
      throw new Error(t('upstreamInvalidList'));
    }
    for (const conversation of batch) all.set(conversation.id, conversation);
    pageToken = res.nextPageToken ?? '';
    if (typeof pageToken !== 'string' || seenTokens.has(pageToken)) {
      throw new Error(t('upstreamInvalidPageToken'));
    }
    if (pageToken) seenTokens.add(pageToken);
  } while (pageToken);
  return [...all.values()];
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validTrashRecord(trash) {
  return isRecord(trash) && typeof trash.previousArchived === 'boolean' &&
    Number.isSafeInteger(trash.trashedAt) && trash.trashedAt > 0 &&
    trash.trashedAt <= 8640000000000000 - 365 * DAY_MS &&
    [undefined, 'moving', 'restoring'].includes(trash.phase);
}

function inTrash(entry) {
  return Boolean(entry?.trash && entry.trash.phase !== 'moving');
}

let metaCache;
let preferencesCache;

function fileRevision(stat) {
  return `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
}

function cacheWrittenJson(file, data) {
  try {
    return { revision: fileRevision(statSync(file)), data };
  } catch {
    return undefined;
  }
}

function copyMetaStore(store) {
  return { ...store, conversations: Object.assign(Object.create(null), store.conversations) };
}

function readMetaStore({ writable = true } = {}) {
  let revision;
  let raw;
  try {
    revision = fileRevision(statSync(META_FILE));
    if (revision === metaCache?.revision) {
      return writable ? copyMetaStore(metaCache.data) : metaCache.data;
    }
    metaCache = undefined;
    raw = readFileSync(META_FILE, 'utf8');
  } catch (err) {
    metaCache = undefined;
    if (err.code === 'ENOENT') return { conversations: Object.create(null) };
    throw new Error(t('metaRead'), { cause: err });
  }

  try {
    const store = JSON.parse(raw);
    if (!isRecord(store) || !isRecord(store.conversations)) throw new Error(t('metaInvalidShape'));
    if (Object.hasOwn(store, 'savedTags') &&
        (!Array.isArray(store.savedTags) || store.savedTags.some((tag) => typeof tag !== 'string'))) {
      throw new Error(t('metaInvalidEntry'));
    }
    for (const entry of Object.values(store.conversations)) {
      if (!isRecord(entry) ||
          (Object.hasOwn(entry, 'tags') && (!Array.isArray(entry.tags) || entry.tags.some((tag) => typeof tag !== 'string'))) ||
          (Object.hasOwn(entry, 'note') && typeof entry.note !== 'string') ||
          (Object.hasOwn(entry, 'trash') && !validTrashRecord(entry.trash))) {
        throw new Error(t('metaInvalidEntry'));
      }
    }
    const data = copyMetaStore(store);
    metaCache = { revision, data };
    return writable ? copyMetaStore(data) : data;
  } catch (err) {
    throw new Error(t('metaInvalid'), { cause: err });
  }
}

function readMetaForDisplay() {
  try {
    return { store: readMetaStore({ writable: false }), warnings: [] };
  } catch (err) {
    return { store: { conversations: Object.create(null) }, warnings: [err.message] };
  }
}

function writeSidecarJson(file, store) {
  const tempFile = join(DATA_DIR, `${basename(file, '.json')}-${randomUUID()}.tmp`);
  let ownsTemp = false;
  try {
    mkdirSync(DATA_DIR, { recursive: true });
    const handle = openSync(tempFile, 'wx');
    ownsTemp = true;
    try {
      writeFileSync(handle, JSON.stringify(store, null, 2), 'utf8');
    } finally {
      closeSync(handle);
    }
    renameSync(tempFile, file);
    ownsTemp = false;
  } finally {
    if (ownsTemp) {
      try { unlinkSync(tempFile); } catch {}
    }
  }
}

function writeMetaStore(store) {
  try {
    writeSidecarJson(META_FILE, store);
    metaCache = cacheWrittenJson(META_FILE, copyMetaStore(store));
  } catch (err) {
    throw new Error(t('metaWrite'), { cause: err });
  }
}

const VALID_THEME_ACCENTS = new Set(['host', 'blue', 'emerald', 'amber', 'violet', 'cyan', 'rose']);
const VALID_FONT_SCALES = new Set(['sm', 'md', 'lg', 'xl']);
const VALID_UPDATE_MODES = new Set(['manual', 'auto', 'off']);
const ROLE_NAME_FIELDS = ['userDisplayName', 'assistantDisplayName'];
const EXPORT_BOOLEAN_FIELDS = ['exportRedactSecrets', 'exportFrontmatter', 'exportIncludeActivity'];
const AI_HISTORY_BOOLEAN_FIELDS = ['aiHistoryMcpEnabled', 'aiHistoryIncludeArchived'];
const HANDOFF_FORK_FIELD = 'handoffForkEnabled';
const EXPORT_BATCH_LIMIT = 100;

function validRetention(days) {
  return Number.isInteger(days) && days >= 1 && days <= 365;
}

function validExportPath(value) {
  return typeof value === 'string' && !value.includes('\0') && isAbsolute(value) &&
    (process.platform !== 'win32' || (!/^[\\/][\\/][?.][\\/]/u.test(value) && parse(value).root.length > 1));
}

function validNewSessionModel(value) {
  return typeof value === 'string' && /^[^\s\p{C}]{1,128}$/u.test(value) && value !== FOLLOW_SETTINGS && !/^custom-/i.test(value);
}

function contextPreferenceError(store) {
  const warn = store.contextGuardWarnPct ?? CONTEXT_GUARD_DEFAULTS.contextGuardWarnPct;
  const critical = store.contextGuardCriticalPct ?? CONTEXT_GUARD_DEFAULTS.contextGuardCriticalPct;
  if (Object.hasOwn(store, 'defaultNewSessionModel') && !validNewSessionModel(store.defaultNewSessionModel)) return 'invalidDefaultModel';
  if (Object.hasOwn(store, 'contextGuardMode') && !validContextGuardMode(store.contextGuardMode)) return 'invalidContextGuardMode';
  if (Object.hasOwn(store, 'contextGuardDelivery') && !validContextGuardDelivery(store.contextGuardDelivery)) return 'invalidContextGuardDelivery';
  if ((Object.hasOwn(store, 'contextGuardWarnPct') && !validContextGuardWarnPct(store.contextGuardWarnPct)) ||
      (Object.hasOwn(store, 'contextGuardCriticalPct') && !validContextGuardCriticalPct(store.contextGuardCriticalPct)) ||
      warn >= critical) return 'invalidContextGuardThresholds';
  if (Object.hasOwn(store, 'contextGuardComfortCap') && !validContextGuardComfortCap(store.contextGuardComfortCap)) return 'invalidContextGuardComfortCap';
  return '';
}

function readPreferences() {
  let revision;
  let raw;
  try {
    revision = fileRevision(statSync(PREFERENCES_FILE));
    if (revision === preferencesCache?.revision) return preferencesCache.data;
    preferencesCache = undefined;
    raw = readFileSync(PREFERENCES_FILE, 'utf8');
  } catch (err) {
    preferencesCache = undefined;
    if (err.code === 'ENOENT') return {};
    throw new Error(t('preferencesRead'), { cause: err });
  }

  let store;
  try {
    store = JSON.parse(raw);
  } catch (err) {
    throw new Error(t('preferencesInvalid'), { cause: err });
  }
  if (!isRecord(store) ||
      (store.language != null && !isSupportedLanguage(store.language)) ||
      (store.exportDir != null && store.exportDir !== '' && !validExportPath(store.exportDir)) ||
      (store.trashRetentionDays !== undefined && !validRetention(store.trashRetentionDays)) ||
      (store.themeAccent !== undefined && !VALID_THEME_ACCENTS.has(store.themeAccent)) ||
      (store.fontScale !== undefined && !VALID_FONT_SCALES.has(store.fontScale)) ||
      (store.pluginUpdateMode !== undefined && !VALID_UPDATE_MODES.has(store.pluginUpdateMode)) ||
      [...READING_FIELDS, ...EXPORT_BOOLEAN_FIELDS, ...AI_HISTORY_BOOLEAN_FIELDS, HANDOFF_FORK_FIELD, 'subscribePrerelease'].some(field => Object.hasOwn(store, field) && typeof store[field] !== 'boolean') ||
      contextPreferenceError(store) ||
      ROLE_NAME_FIELDS.some(field => normalizeRoleDisplayName(store[field]) === null)) {
    throw new Error(t('preferencesInvalid'));
  }
  preferencesCache = { revision, data: store };
  return store;
}

function readPreferencesOrDefault() {
  try { return readPreferences(); } catch { return {}; }
}

function readPreferencesForUpdate() {
  try {
    return readPreferences();
  } catch {
    // Repairing a different setting must preserve the currently effective history policy.
    try {
      const store = JSON.parse(readFileSync(PREFERENCES_FILE, 'utf8'));
      if (isRecord(store) && AI_HISTORY_BOOLEAN_FIELDS.every(field =>
        !Object.hasOwn(store, field) || typeof store[field] === 'boolean')) {
        return Object.fromEntries(AI_HISTORY_BOOLEAN_FIELDS
          .filter(field => Object.hasOwn(store, field))
          .map(field => [field, store[field]]));
      }
    } catch {}
    return { aiHistoryMcpEnabled: false, aiHistoryIncludeArchived: false };
  }
}

function getExportDir() {
  return readPreferencesOrDefault().exportDir || DEFAULT_EXPORT_DIR;
}

function getTrashRetentionMs(store = readPreferencesOrDefault()) {
  return (store.trashRetentionDays ?? DEFAULT_RETENTION_DAYS) * DAY_MS;
}

function isDue(trash, retention, now) {
  return trash && !trash.phase && trash.trashedAt + retention <= now;
}

function summarizeTrash(retention, now = Date.now()) {
  const { store, warnings } = readMetaForDisplay();
  const entries = Object.values(store.conversations).filter(inTrash);
  return {
    totalCount: entries.length,
    expiredCount: entries.filter(({ trash }) => isDue(trash, retention, now)).length,
    ...(warnings.length ? { warning: warnings.join(' ') } : {}),
  };
}

let projectMapCache;

function loadProjectMap() {
  const byId = new Map();
  const byUri = new Map();
  const map = { byId, byUri };
  try {
    const revision = fileRevision(statSync(PROJECTS_DIR));
    const now = Date.now();
    if (revision === projectMapCache?.revision && now < projectMapCache.expiresAt) return projectMapCache.map;
    for (const file of readdirSync(PROJECTS_DIR)) {
      if (!file.endsWith('.json')) continue;
      try {
        const path = join(PROJECTS_DIR, file);
        const stat = lstatSync(path);
        if (!stat.isFile()) continue;
        const obj = JSON.parse(readFileSync(path, 'utf8'));
        const id = obj.id || obj.projectId || file.replace(/\.json$/i, '');
        const name = obj.name || obj.displayName || obj.title || '';
        if (Object.hasOwn(obj, 'sidecar') || typeof id !== 'string' || !id || typeof name !== 'string' || !name.trim()) continue;
        const resources = Array.isArray(obj.projectResources?.resources) ? obj.projectResources.resources : [];
        const folders = [...new Set([obj.folderUri, ...resources.map(resource => resource?.folderUri)]
          .filter(uri => typeof uri === 'string' && uri))];
        const project = { name: name.trim(), createdAtMs: stat.birthtimeMs || stat.mtimeMs, folders };
        byId.set(id, project);
        const uris = new Set(folders.map(normalizeWorkspaceUri));
        for (const uri of uris) {
          byUri.set(uri, byUri.has(uri) && byUri.get(uri) !== project ? null : project);
        }
      } catch {}
    }
    projectMapCache = { revision, map, expiresAt: now + 30_000 };
  } catch {
    projectMapCache = undefined;
  }
  return map;
}

function normalizeWorkspaceUri(uri) {
  let normalized = uri.replace(/\/$/u, '');
  try { normalized = decodeURIComponent(normalized); } catch {}
  return process.platform === 'win32' && normalized.startsWith('file:') ? normalized.toLowerCase() : normalized;
}

function workspaceFromIndex(raw) {
  try {
    const first = JSON.parse(raw)?.[0];
    if (typeof first !== 'string' || !first) return {};
    let path = first;
    try { path = decodeURIComponent(first); } catch {}
    return { workspaceUri: first, workspaceName: path.split(/[\\/]/).filter(Boolean).at(-1) || first };
  } catch { return {}; }
}

function parseIsoMs(tsStr) {
  if (!tsStr) return 0;
  const s = String(tsStr).trim();
  const normalized = s.includes('T') ? s : s.replace(' ', 'T');
  const t = Date.parse(normalized);
  return Number.isFinite(t) ? t : 0;
}

function getConversationStatus(conversation, nowMs = Date.now(), id = conversation.id,
    indexed = id ? loadDbStatsMap(id).get(id)?.relationship : null) {
  const annotations = conversation.annotations || {};
  const metadata = conversation.metadata || {};
  const state = conversation.state || {};
  const { runState = null } = state;
  const lastModified = state.updateTime || metadata.createTime || '';
  const lastModifiedMs = parseIsoMs(lastModified);
  const idleDays = lastModifiedMs > 0 ? Math.max(0, Math.floor((nowMs - lastModifiedMs) / 86400000)) : 0;
  const relation = classifyConversationSummary(conversation, id, indexed);
  return {
    archived: annotations.archived === true,
    pinned: annotations.pinned === true,
    starred: annotations.starred === true,
    runState,
    isRunning: runState === 'RUN_STATE_RUNNING' || runState === 'RUN_STATE_CANCELLING',
    isSubagent: isHiddenAuxiliarySession(relation),
    forkParentId: relation.isStandaloneFork ? relation.forkParentId : '',
    lastModified,
    lastModifiedMs,
    idleDays,
  };
}

function getStaleExclusion(status, staleDays) {
  if (status.isSubagent) return t('staleSubagent');
  if (status.archived) return t('staleArchived');
  if (status.pinned) return t('stalePinned');
  if (status.starred) return t('staleStarred');
  if (status.isRunning) return t('staleRunning');
  if (status.runState !== 'RUN_STATE_IDLE') return t('staleUnknown');
  if (status.idleDays < staleDays) return t('staleRecent', staleDays);
  return '';
}

let summaryDb;
let summaryDbIdleTimer;

export function closeSummaryDb() {
  clearTimeout(summaryDbIdleTimer);
  const previous = summaryDb;
  summaryDb = undefined;
  previous?.db.close();
}

function openReadOnlyDb() {
  let stat;
  try {
    stat = statSync(SUMMARIES_DB);
  } catch (err) {
    closeSummaryDb();
    if (err.code === 'ENOENT') return null;
    throw err;
  }
  const identity = `${stat.dev}:${stat.ino}:${stat.birthtimeMs}`;
  if (summaryDb?.identity !== identity) {
    closeSummaryDb();
    summaryDb = { db: new DatabaseSync(SUMMARIES_DB, { readOnly: true }), identity };
  }
  if (process.platform === 'win32') {
    // A Windows read handle prevents the host from replacing the DB while held.
    clearTimeout(summaryDbIdleTimer);
    summaryDbIdleTimer = setTimeout(closeSummaryDb, 100).unref();
  }
  return summaryDb;
}

// Read step_count and workspace fallback from read-only SQLite summary index
function loadDbStatsMap(scope, forkParentId) {
  const map = new Map();
  if (Array.isArray(scope) && !scope.length) return map;
  try {
    const index = openReadOnlyDb();
    if (!index) return map;
    const { db } = index;
    const { schema_version: schemaVersion } = db.prepare('PRAGMA schema_version').get();
    if (index.schemaVersion !== schemaVersion) {
      const columns = new Set(db.prepare('PRAGMA table_info(conversation_summaries)').all().map(({ name }) => name));
      index.extraColumns = ['group_id', 'source', 'parent_conversation_id', 'nesting_depth']
        .filter(name => columns.has(name)).map(name => ', ' + name).join('');
      index.hasRawSummary = columns.has('raw_summary');
      if (index.hasRawSummary) {
        index.extraColumns += `, CASE WHEN length(raw_summary) <= ${MAX_SUMMARY_BYTES} THEN raw_summary END AS raw_summary`;
      }
      index.schemaVersion = schemaVersion;
    }
    if (forkParentId && !index.hasRawSummary) return map;
    const sql = 'SELECT conversation_id, step_count, workspace_uris, preview' + index.extraColumns + ' FROM conversation_summaries';
    const ids = Array.isArray(scope) ? scope : [scope];
    for (let offset = 0; offset < ids.length; offset += 200) {
      const batch = ids.slice(offset, offset + 200);
      const rows = forkParentId ? db.prepare(sql + ' WHERE length(raw_summary) <= ? AND instr(lower(CAST(raw_summary AS TEXT)), ?) > 0')
        .iterate(MAX_SUMMARY_BYTES, forkParentId)
        : scope === undefined ? db.prepare(sql).iterate()
          : db.prepare(sql + ' WHERE conversation_id IN (' + batch.map(() => '?').join(', ') + ')').iterate(...batch);
      for (const r of rows) {
        const relationship = readIndexedRelationship(r);
        // The SQL substring test narrows I/O. Decode the field before trusting the match.
        if (forkParentId && relationship.fields.forkParentId !== forkParentId) continue;
        map.set(r.conversation_id, {
          stepCount: Number(r.step_count) || 0,
          ...workspaceFromIndex(r.workspace_uris),
          groupId: r.group_id,
          relationship,
          preview: (r.preview || '').trim(),
        });
      }
    }
  } catch {
    closeSummaryDb();
  }
  return map;
}

function normalizeTags(tags) {
  return [...new Set(tags.filter(tag => typeof tag === 'string').map(tag => tag.trim()).filter(Boolean))];
}

function nativeTagsOf(conversation) {
  const annotations = conversation.annotations?.tags;
  const metadata = conversation.metadata?.tags;
  return normalizeTags([...(Array.isArray(annotations) ? annotations : []), ...(Array.isArray(metadata) ? metadata : [])]);
}

function sameTags(left, right) {
  return left.length === right.length && left.every(tag => right.includes(tag));
}

function conversationItem(c, projectMap, dbInfo, localMeta, nowMs, trashRetentionMs, trans) {
  const md = c.metadata || {};
  const ann = c.annotations || {};
  const st = c.state || {};
  const projectId = md.projectId || '';
  const assigned = projectId && projectId !== 'outside-of-project';
  const knownProject = projectMap.byId.get(projectId) ||
    (dbInfo.workspaceUri && projectMap.byUri.get(normalizeWorkspaceUri(dbInfo.workspaceUri)));
  const projectName = knownProject?.name || dbInfo.workspaceName || (assigned ? projectId : '');
  const projectKey = assigned ? 'project:' + projectId : dbInfo.workspaceUri ? 'workspace:' + dbInfo.workspaceUri : 'unassigned';
  const groupId = [ann.conversationGroupId, ann.groupId, md.conversationGroupId, md.groupId, c.groupId, dbInfo.groupId]
    .find(id => typeof id === 'string' && id.trim())?.trim() || '';
  const nativeTags = nativeTagsOf(c);
  const localTags = Array.isArray(localMeta.tags) ? normalizeTags(localMeta.tags) : null;
  const status = getConversationStatus(c, nowMs, c.id, dbInfo.relationship ?? null);
  const trashedAt = inTrash(localMeta) && (status.archived || localMeta.trash.phase === 'restoring')
    ? localMeta.trash.trashedAt
    : null;
  return {
    id: c.id,
    title: (ann.title || st.summary || dbInfo.preview || '').trim() || trans('untitled'),
    summary: (st.summary || dbInfo.preview || '').trim(),
    stepCount: dbInfo.stepCount || 0,
    createTime: md.createTime || '',
    ...status,
    forkChildrenCount: 0,
    project: projectName || UNASSIGNED_PROJECT,
    projectLabel: projectName || trans('unassignedProject'),
    projectId, projectKey,
    projectCreatedAtMs: knownProject?.createdAtMs ?? null,
    groupId, groupKey: groupId ? 'group:' + groupId : 'ungrouped',
    groupLabel: groupId || trans('ungrouped'),
    tags: localTags ?? nativeTags,
    nativeTags, localTags,
    tagConflict: localTags !== null && !sameTags(localTags, nativeTags),
    note: localMeta.note || '',
    trashedAt,
    purgeAt: trashedAt === null ? null : trashedAt + trashRetentionMs,
  };
}

function setForkChildren(item, children) {
  item.forkChildrenCount = children.length;
  if (!children.length) return;
  item.forkChildren = children.sort((a, b) => b.lastModifiedMs - a.lastModifiedMs || compareId(a.id, b.id))
    .slice(0, 20).map(({ id, title, archived }) => ({ id, title: redactSensitiveText(title), archived }));
}

async function getPreviewForkChildren(parentId, toItem, store) {
  const normalized = normalizeUuid(parentId);
  if (!normalized) return [];
  const indexed = loadDbStatsMap(undefined, normalized);
  const candidates = [...indexed.keys()].filter(id => isSafeConversationId(id) && !store.conversations[id]?.trash);
  if (!candidates.length) return [];
  const items = await mapConcurrent(candidates, NATIVE_BATCH_CONCURRENCY, async id => {
    try {
      const native = await getNativeConversation(id);
      return toItem({ ...native, id }, indexed.get(id));
    } catch { return null; }
  });
  return items.filter(item => item && !item.isSubagent && item.forkParentId === normalized);
}

async function loadConversationData(id, { resolveForkOrigin = true } = {}) {
  // Older targeted replies omit the ID. unpackConversation has already rejected a different returned ID.
  const targeted = id === undefined ? null : await getNativeConversation(id);
  const nativeList = id === undefined ? await listAllNativeConversations() : [{ ...targeted, id }];
  const dbStats = loadDbStatsMap(id);
  const projectMap = loadProjectMap();
  const { store, warnings } = readMetaForDisplay();
  const nowMs = Date.now();
  const trashRetentionMs = getTrashRetentionMs();
  const trans = createTranslator();
  const toItem = (c, stats = dbStats.get(c.id)) =>
    conversationItem(c, projectMap, stats || {}, store.conversations[c.id] || {}, nowMs, trashRetentionMs, trans);
  const items = nativeList.map(c => toItem(c));
  if (resolveForkOrigin) {
    const visible = items.filter(item => !warnings.length && !item.isSubagent && !store.conversations[item.id]?.trash);
    const visibleOrigins = new Map(visible.map(item => [item.id.toLowerCase(), item]));
    const childrenByParent = new Map();
    if (id === undefined) {
      for (const item of visible) {
        if (!item.forkParentId || !visibleOrigins.has(item.forkParentId)) continue;
        if (!childrenByParent.has(item.forkParentId)) childrenByParent.set(item.forkParentId, []);
        childrenByParent.get(item.forkParentId).push(item);
      }
    }
    for (const item of items) {
      if (warnings.length || store.conversations[item.id]?.trash) {
        item.forkParentId = '';
        continue;
      }
      const children = id !== undefined && !item.isSubagent
        ? await getPreviewForkChildren(item.id, toItem, store)
        : childrenByParent.get(item.id.toLowerCase()) ?? [];
      let origin = visibleOrigins.get(item.forkParentId);
      if (id !== undefined && item.forkParentId && !store.conversations[item.forkParentId]?.trash) {
        try {
          const parentId = item.forkParentId;
          const native = await getNativeConversation(parentId);
          const parent = conversationItem({ ...native, id: parentId }, projectMap, loadDbStatsMap(parentId).get(parentId) || {},
            store.conversations[parentId] || {}, nowMs, trashRetentionMs, trans);
          if (!parent.isSubagent) origin = parent;
        } catch {}
      }
      // The parent and child lookups can both await the host. Recheck Trash after both complete.
      const current = id === undefined ? { store, warnings } : readMetaForDisplay();
      const entries = current.store.conversations;
      if (current.warnings.length || entries[item.id]?.trash) {
        item.forkParentId = '';
        continue;
      }
      setForkChildren(item, children.filter(child => !entries[child.id]?.trash));
      if (item.forkParentId) {
        const visibleOrigin = origin && !entries[origin.id]?.trash;
        item.forkParentExists = Boolean(visibleOrigin);
        item.forkParentTitle = visibleOrigin ? redactSensitiveText(origin.title) : '';
      }
    }
  }
  return { items, warnings, savedTags: getSavedTags(store), verifiedTarget: targeted && completeNativeIdentity(targeted, id) };
}

// A client passes its snapshot token between pages. Legacy unpaged calls always load fresh data.
const snapshots = new Map();
const snapshotFlights = new Map();
let snapshotGeneration = 0;
function invalidateSnapshots() {
  snapshotGeneration++;
  snapshots.clear();
  snapshotFlights.clear();
}

async function loadSnapshot(data, paged) {
  const locale = getRequestLanguage();
  const prior = snapshots.get(data.snapshotId);
  if (paged && !data.refresh && prior?.locale === locale) return prior;
  const generation = snapshotGeneration;
  let flight = snapshotFlights.get(locale);
  if (!flight) {
    const pending = loadConversationData().then(({ items, warnings, savedTags }) => {
      const visible = items.filter(c => !c.isSubagent);
      return {
        id: randomUUID(), locale, items: visible, ids: new Set(visible.map(c => c.id)), warnings, savedTags,
        results: new Map(), sizes: new Map(),
      };
    }).finally(() => {
      if (snapshotFlights.get(locale) === pending) snapshotFlights.delete(locale);
    });
    snapshotFlights.set(locale, pending);
    flight = pending;
  }
  const snapshot = await flight;
  // A paged reader may join a flight started by an unpaged reader.
  if (paged && generation === snapshotGeneration && !snapshots.has(snapshot.id)) {
    snapshots.set(snapshot.id, snapshot);
    if (snapshots.size > 6) snapshots.delete(snapshots.keys().next().value);
  }
  return snapshot;
}

async function getArchivedCount() {
  const all = await listAllNativeConversations();
  const { store } = readMetaForDisplay();
  const archived = all.filter(item => item.annotations?.archived === true && !inTrash(store.conversations[item.id]));
  const stats = loadDbStatsMap(archived.map(({ id }) => id));
  return archived.filter(item => !isHiddenAuxiliarySession(
    classifyConversationSummary(item, item.id, stats.get(item.id)?.relationship),
  )).length;
}

function activityFilePath(path, workspaceRoot) {
  if (path.length > 4096 || path.startsWith('//') || /[\p{Cc}"]/u.test(path) || redactSensitiveText(path) !== path) return null;
  if (isAbsolute(path)) return process.platform !== 'win32' || /^[A-Za-z]:\//u.test(path) ? path : null;
  if (!workspaceRoot || /^[A-Za-z][A-Za-z0-9+.-]*:/u.test(path)) return null;
  const target = resolve(workspaceRoot, path);
  const fromRoot = relative(workspaceRoot, target);
  return !fromRoot || isAbsolute(fromRoot) || fromRoot === '..' || fromRoot.startsWith('..' + sep) ? null : target;
}

function appendToolCount(tools, name, count) {
  const known = tools.find(tool => tool.name === name);
  if (known) known.count += count;
  else if (tools.length < 12) tools.push({ name, count });
}

function appendActivityFile(files, entry) {
  if (files.length === 12) return;
  const identity = entry.path || entry.name;
  const key = process.platform === 'win32' ? identity.toLowerCase() : identity;
  if (!files.some(file => {
    const value = file.path || file.name;
    return (process.platform === 'win32' ? value.toLowerCase() : value) === key;
  })) files.push(entry);
}

function appendActivityCommand(commands, command) {
  if (command && commands.length < 5 && !commands.includes(command)) commands.push(command);
}

function summarizeStepTools(calls, workspaceRoot) {
  if (!Array.isArray(calls) || !calls.length) return null;
  const result = { toolCount: 0, tools: [], files: [], commands: [] };
  for (const call of calls) {
    const tool = normalizeToolName(call);
    if (!tool) continue;
    result.toolCount++;
    appendToolCount(result.tools, redactSensitiveText(tool).slice(0, 80), 1);
    if (isWriteTool(tool) && result.files.length < 12) {
      for (const raw of filePaths(toolArgs(call), tool)) {
        const path = normalizedPath(raw);
        if (!path) continue;
        const display = redactSensitiveText(path);
        const name = basename(display).slice(0, 160);
        if (!name) continue;
        appendActivityFile(result.files, { name, path: activityFilePath(path, workspaceRoot), action: /^write/u.test(tool) ? 'write' : 'edit' });
        if (result.files.length === 12) break;
      }
    }
    if (tool === 'run_command' && result.commands.length < 5) {
      const args = toolArgs(call);
      const summary = [args.toolSummary, call.toolSummary, args.CommandLine, args.commandLine, args.command]
        .find(text => typeof text === 'string' && text.trim());
      appendActivityCommand(result.commands, redactSensitiveText(summary).replace(/\s+/gu, ' ').trim().slice(0, 160));
    }
  }
  return result.toolCount ? result : null;
}

function combineActivity(previous, next) {
  if (!previous || !next) return previous || next;
  previous.toolCount += next.toolCount;
  for (const { name, count } of next.tools) appendToolCount(previous.tools, name, count);
  for (const file of next.files) appendActivityFile(previous.files, file);
  for (const command of next.commands) appendActivityCommand(previous.commands, command);
  return previous;
}

function emptyExplicitInput(step) {
  if (!Number.isSafeInteger(step.step_index) || step.step_index < 0) return false;
  if (typeof step.content === 'string' &&
      (!step.content.trim() || /<USER_REQUEST>\s*<\/USER_REQUEST>/i.test(step.content))) return true;
  return [step.attachments, step.images, step.files].some(files => Array.isArray(files) && files.length > 0);
}

function readTranscript(logsDir, source, warnings, includeActivity, workspaceRoot, emptyInputs) {
  const filename = `${source}.jsonl`;
  let raw;
  try {
    raw = readFileSync(join(logsDir, filename), 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') warnings.push(t('transcriptUnreadable', filename));
    return null;
  }

  const messages = [];
  let badLines = 0;
  let indexable = true;
  let ordered = true;
  let lastRawIndex = -1;
  let pendingActivity = null;
  let lastAssistant = null;
  function finishActivity() {
    if (pendingActivity && lastAssistant) lastAssistant.activity = combineActivity(lastAssistant.activity, pendingActivity);
    pendingActivity = null;
    lastAssistant = null;
  }
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const step = JSON.parse(line);
      if (!isRecord(step) || typeof step.type !== 'string') throw new Error(t('transcriptInvalidRecord'));
      const index = step.step_index;
      if (Number.isSafeInteger(index)) {
        if (index < lastRawIndex) ordered = false;
        lastRawIndex = index;
      }
      if (step.type === 'USER_INPUT') finishActivity();
      const user = step.type === 'USER_INPUT' && step.source === 'USER_EXPLICIT';
      if (!user && step.type !== 'PLANNER_RESPONSE') continue;
      if (!user && includeActivity) pendingActivity = combineActivity(pendingActivity, summarizeStepTools(step.tool_calls, workspaceRoot));
      if (step.content != null && typeof step.content !== 'string') throw new Error(t('transcriptInvalidText'));
      const visibleMessage = getVisibleTranscriptMessage(step);
      if (!visibleMessage) {
        if (emptyInputs && user && emptyExplicitInput(step)) {
          emptyInputs.push({
            before: messages.length,
            prompt: { role: 'user', stepIndex: index, content: '', emptyPrompt: true,
              timestamp: typeof step.created_at === 'string' ? step.created_at : '' },
          });
        }
        continue;
      }
      if (!Number.isSafeInteger(index) || index < 0 || (messages.length && index <= messages.at(-1).stepIndex)) {
        indexable = false;
      }
      const { role, timestamp, content } = visibleMessage;
      const message = { role, stepIndex: index ?? messages.length, timestamp, content };
      if (index == null) message[SYNTHETIC_STEP] = true;
      if (!user) {
        if (pendingActivity) message.activity = pendingActivity;
        lastAssistant = message;
        pendingActivity = null;
      }
      messages.push(message);
    } catch {
      badLines++;
    }
  }
  finishActivity();
  if (badLines) warnings.push(t('transcriptMalformed', filename, badLines));
  return { source, messages, indexable, forkable: indexable && ordered && badLines === 0 };
}

const COMPACT_TRUNCATION_RE = /\r?\n<truncated \d+ bytes>\r?\n/;

function isCompatibleCompactText(fullText, compactText) {
  if (fullText.startsWith(compactText)) return true;
  const match = compactText.match(COMPACT_TRUNCATION_RE);
  if (!match) return false;
  const head = compactText.slice(0, match.index);
  const tail = compactText.slice(match.index + match[0].length);
  return fullText.length >= head.length + tail.length && fullText.startsWith(head) && fullText.endsWith(tail);
}

function mergeTranscripts(full, compact) {
  if (!full.indexable || !compact.indexable) return null;
  const indexed = new Map(full.messages.map((message) => [message.stepIndex, message]));
  let fullText;
  let shared = false;
  for (const message of compact.messages) {
    const original = indexed.get(message.stepIndex);
    if (!original) {
      // Repeated text with a different index may mean the compact log was reindexed.
      fullText ??= new Set(full.messages.map(({ role, content }) => JSON.stringify([role, content])));
      if (fullText.has(JSON.stringify([message.role, message.content]))) return null;
      indexed.set(message.stepIndex, message);
      continue;
    }
    // Compact logs can clip the end or elide the middle. Keep the full text when either aligns.
    if (message.role !== original.role || !isCompatibleCompactText(original.content, message.content) ||
        (message.timestamp && original.timestamp && message.timestamp !== original.timestamp)) {
      return null;
    }
    if (!original.activity && message.activity) indexed.set(message.stepIndex, { ...original, activity: message.activity });
    shared = true;
  }
  return shared ? [...indexed.values()].sort((a, b) => a.stepIndex - b.stepIndex) : null;
}

function loadFtsPreview(conversationId, warnings) {
  const messages = [];
  try {
    const index = openReadOnlyDb();
    if (index) {
      const { db } = index;
      const chunks = db.prepare(`
        SELECT chunk_index, user_body, agent_body
        FROM conversations_fts
        WHERE conversation_id = ?
        ORDER BY chunk_index ASC
      `).all(conversationId);
      for (const chunk of chunks) {
        const user = stripUserPromptWrappers(chunk.user_body);
        const assistant = (chunk.agent_body || '').trim();
        if (user) messages.push({ role: 'user', stepIndex: messages.length, timestamp: '', content: user });
        if (assistant) messages.push({ role: 'assistant', stepIndex: messages.length, timestamp: '', content: assistant });
      }
    }
  } catch {
    closeSummaryDb();
    warnings.push(t('ftsUnreadable'));
  }
  warnings.push(t(messages.length ? 'ftsOnly' : 'transcriptMissing'));
  return { source: messages.length ? 'fts' : 'none', messages };
}

function hasUnmatchedCompactMessages(full, compact) {
  const used = new Uint8Array(full.messages.length);
  for (const cm of compact.messages) {
    let matched = false;
    for (let i = 0; i < full.messages.length; i++) {
      if (used[i]) continue;
      const fm = full.messages[i];
      if (fm.role === cm.role && isCompatibleCompactText(fm.content, cm.content)) {
        used[i] = 1;
        matched = true;
        break;
      }
    }
    if (!matched) return true;
  }
  return false;
}

// Empty prompts are decorative preview rows. They must not certify that two
// transcripts align, displace real compact text, or change handoff boundaries.
function withEmptyInputs(log, inputs) {
  if (!inputs?.length) return log;
  const messages = [];
  let next = 0;
  for (let i = 0; i <= log.messages.length; i++) {
    while (inputs[next]?.before === i) messages.push(inputs[next++].prompt);
    if (i < log.messages.length) messages.push(log.messages[i]);
  }
  return { ...log, messages, forkable: log.forkable && log.messages.length > 0 };
}

function loadTranscript(conversationId, warnings, includeActivity, workspaceRoot, showEmptyInputs = false) {
  const logsDir = join(BRAIN_DIR, conversationId, '.system_generated', 'logs');
  const fullInputs = showEmptyInputs ? [] : null;
  const compactInputs = showEmptyInputs ? [] : null;
  const full = readTranscript(logsDir, 'transcript_full', warnings, includeActivity, workspaceRoot, fullInputs);
  const compact = readTranscript(logsDir, 'transcript', warnings, includeActivity, workspaceRoot, compactInputs);
  if (full?.messages.length && compact?.messages.length) {
    const merged = mergeTranscripts(full, compact);
    if (merged) {
      const supplemented = merged.length > full.messages.length;
      const fullSteps = supplemented && new Set(full.messages.map(message => message.stepIndex));
      const result = supplemented ? {
        source: 'transcript_full+transcript', messages: merged, indexable: true,
        forkable: full.forkable && compact.forkable,
        forkCompactSteps: merged.filter(message => !fullSteps.has(message.stepIndex)).map(message => message.stepIndex),
      } : { ...full, messages: merged };
      if (supplemented) warnings.push(t('transcriptMerged'));
      if (fullInputs?.length || compactInputs?.length) {
        const known = new Set(merged.map(message => message.stepIndex));
        for (const { prompt } of [...fullInputs, ...compactInputs]) {
          if (!known.has(prompt.stepIndex)) result.messages.push(prompt);
          known.add(prompt.stepIndex);
        }
        result.messages.sort((a, b) => a.stepIndex - b.stepIndex);
      }
      return result;
    }
    if (hasUnmatchedCompactMessages(full, compact)) {
      warnings.push(t('transcriptConflict'));
    }
  }
  if (full?.messages.length) return withEmptyInputs(full, fullInputs);
  if (compact?.messages.length) return withEmptyInputs(compact, compactInputs);
  if (fullInputs?.length) return withEmptyInputs(full, fullInputs);
  if (compactInputs?.length) return withEmptyInputs(compact, compactInputs);
  return loadFtsPreview(conversationId, warnings);
}

function activityWorkspaceRoot(projectId) {
  const folders = loadProjectMap().byId.get(projectId)?.folders;
  if (folders?.length !== 1 || !folders[0].startsWith('file:')) return null;
  try {
    const path = fileURLToPath(folders[0]).replace(/\\/g, '/');
    return activityFilePath(path, null);
  } catch {
    return null;
  }
}

async function loadConversationPreview(conversationId, {
  includeActivity = true, resolveForkOrigin = includeActivity, showEmptyInputs = false,
} = {}) {
  const { items: [conv], warnings, verifiedTarget } = await loadConversationData(conversationId, { resolveForkOrigin });
  const { source, messages, forkable, forkCompactSteps } = loadTranscript(conversationId, warnings,
    includeActivity, includeActivity ? activityWorkspaceRoot(conv.projectId) : null, showEmptyInputs);
  if (source === 'transcript') warnings.push(t('transcriptCompact'));

  return {
    ...conv,
    source,
    warnings,
    messageCount: messages.length,
    verifiedTarget,
    messages,
    forkable: Boolean(forkable && !conv.isSubagent && conv.trashedAt == null),
    ...(forkCompactSteps?.length ? { forkCompactSteps } : {}),
  };
}

function saveMarkdownSnapshot(stem, markdown) {
  const exportDir = getExportDir();
  mkdirSync(exportDir, { recursive: true });
  for (let attempt = 1; ; attempt++) {
    const filename = `${stem}${attempt > 1 ? `-${attempt}` : ''}.md`;
    const savedPath = join(exportDir, filename);
    let handle;
    try {
      handle = openSync(savedPath, 'wx');
    } catch (err) {
      if (err.code === 'EEXIST') continue;
      throw err;
    }
    try {
      try {
        writeFileSync(handle, markdown, 'utf8');
      } finally {
        closeSync(handle);
      }
    } catch (err) {
      try { unlinkSync(savedPath); } catch {}
      throw err;
    }
    return { filename, savedPath };
  }
}

// Start Sidecar HTTP app
const app = new SidecarApp();

function registerApi(path, handler) {
  app.api(path, withRequestLocale(handler));
}

// Keep each native mutation and its initial-state check in the same queue.
let pendingMutation = Promise.resolve();
function serializeMutation(handler) {
  return (data = {}) => {
    const result = pendingMutation.then(() => handler(data));
    pendingMutation = result.catch(() => {});
    return result;
  };
}

app.page('/', () => readFileSync(join(__dirname, 'index.html'), 'utf8'));

function preferenceResponse(store) {
  const contextPreferences = Object.fromEntries(Object.entries(CONTEXT_GUARD_DEFAULTS)
    .map(([key, fallback]) => [key, store[key] ?? fallback]));
  const aiHistoryMcpEnabled = store.aiHistoryMcpEnabled !== false;
  const aiHistoryIncludeArchived = store.aiHistoryIncludeArchived !== false;
  return {
    language: store.language ?? null,
    exportDir: store.exportDir || DEFAULT_EXPORT_DIR,
    defaultExportDir: DEFAULT_EXPORT_DIR,
    exportRedactSecrets: store.exportRedactSecrets === true,
    exportFrontmatter: store.exportFrontmatter === true,
    exportIncludeActivity: store.exportIncludeActivity === true,
    handoffForkEnabled: store.handoffForkEnabled !== false,
    aiHistoryMcpEnabled, aiHistoryIncludeArchived,
    aiHistoryStatus: {
      enabled: aiHistoryMcpEnabled,
      includeArchived: aiHistoryIncludeArchived,
      toolCount: aiHistoryMcpEnabled ? 4 : 0,
    },
    trashRetentionDays: store.trashRetentionDays ?? DEFAULT_RETENTION_DAYS,
    themeAccent: store.themeAccent ?? 'host',
    fontScale: store.fontScale ?? 'md',
    pluginUpdateMode: store.pluginUpdateMode ?? 'manual',
    rememberReadingPosition: store.rememberReadingPosition !== false,
    showConversationTimeline: store.showConversationTimeline !== false,
    readingPositionCount: readingCount(),
    subscribePrerelease: store.subscribePrerelease === true,
    userDisplayName: normalizeRoleDisplayName(store.userDisplayName),
    assistantDisplayName: normalizeRoleDisplayName(store.assistantDisplayName),
    defaultNewSessionModel: store.defaultNewSessionModel ?? CURRENT_MODEL,
    ...contextPreferences,
    contextGuardStatus: getContextGuardStatus(contextPreferences),
    trashSummary: summarizeTrash(getTrashRetentionMs(store)),
  };
}

registerApi('/api/preferences', serializeMutation(async data => {
  const writesLanguage = Object.hasOwn(data, 'language');
  const writesExport = Object.hasOwn(data, 'exportDir');
  const writesRetention = Object.hasOwn(data, 'trashRetentionDays');
  const writesAccent = Object.hasOwn(data, 'themeAccent');
  const writesFont = Object.hasOwn(data, 'fontScale');
  const writesUpdateMode = Object.hasOwn(data, 'pluginUpdateMode');
  const writesSubscription = Object.hasOwn(data, 'subscribePrerelease');
  const writesHandoffFork = Object.hasOwn(data, HANDOFF_FORK_FIELD);
  const rolePatch = ROLE_NAME_FIELDS.filter(field => Object.hasOwn(data, field))
    .map(field => [field, normalizeRoleDisplayName(data[field])]);
  const contextPatch = ['defaultNewSessionModel', ...Object.keys(CONTEXT_GUARD_DEFAULTS)]
    .filter(field => Object.hasOwn(data, field)).map(field => [field, data[field]]);
  const readingPatch = READING_FIELDS.filter(key => Object.hasOwn(data,key)).map(key => [key, data[key]]);
  if (readingPatch.some(([, value]) => typeof value !== 'boolean')) throw new Error(t('readingInvalid'));
  const exportPatch = EXPORT_BOOLEAN_FIELDS.filter(field => Object.hasOwn(data, field)).map(field => [field, data[field]]);
  const historyPatch = AI_HISTORY_BOOLEAN_FIELDS.filter(field => Object.hasOwn(data, field)).map(field => [field, data[field]]);
  if (!writesLanguage && !writesExport && !writesRetention && !writesAccent && !writesFont && !writesUpdateMode &&
      !readingPatch.length && !writesSubscription && !writesHandoffFork && !rolePatch.length && !contextPatch.length && !exportPatch.length && !historyPatch.length) {
    return preferenceResponse(readPreferences());
  }

  const { language, exportDir, trashRetentionDays, themeAccent, fontScale, pluginUpdateMode } = data;
  if (writesLanguage && !isSupportedLanguage(language)) throw new Error(t('invalidLanguage'));
  if (writesRetention && !validRetention(trashRetentionDays)) throw new Error(t('invalidTrashRetention'));
  if (writesAccent && !VALID_THEME_ACCENTS.has(themeAccent)) throw new Error(t('invalidThemeAccent'));
  if (writesFont && !VALID_FONT_SCALES.has(fontScale)) throw new Error(t('invalidFontScale'));
  if (writesSubscription && typeof data.subscribePrerelease !== 'boolean') throw new Error(t('invalidUpdateMode'));
  if (writesUpdateMode && !VALID_UPDATE_MODES.has(pluginUpdateMode)) throw new Error(t('invalidUpdateMode'));
  if (rolePatch.some(([, value]) => value === null)) throw new Error(t('invalidRoleDisplayName'));
  if (exportPatch.some(([, value]) => typeof value !== 'boolean')) throw new Error(t('invalidExportOptions'));
  if (historyPatch.some(([, value]) => typeof value !== 'boolean')) throw new Error(t('invalidAiHistoryOptions'));
  if (writesHandoffFork && typeof data.handoffForkEnabled !== 'boolean') throw new Error(t('invalidHandoffForkOption'));
  if (writesExport && exportDir !== null && exportDir !== '' && !validExportPath(exportDir)) {
    throw new Error(t('invalidExportDirectory'));
  }
  const previous = readPreferencesForUpdate();
  const next = { ...previous, ...Object.fromEntries([...readingPatch, ...contextPatch, ...exportPatch, ...historyPatch]) };
  const contextError = contextPreferenceError(next);
  if (contextError) throw new Error(t(contextError));
  if (writesLanguage) next.language = language;
  if (writesRetention) next.trashRetentionDays = trashRetentionDays;
  if (writesAccent) next.themeAccent = themeAccent;
  if (writesFont) next.fontScale = fontScale;
  if (writesSubscription) next.subscribePrerelease = data.subscribePrerelease;
  if (writesUpdateMode) next.pluginUpdateMode = pluginUpdateMode;
  if (writesHandoffFork) next.handoffForkEnabled = data.handoffForkEnabled;
  for (const [field, value] of rolePatch) {
    if (value) next[field] = value;
    else delete next[field];
  }
  if (writesExport && exportDir) {
    const path = resolve(exportDir);
    try {
      mkdirSync(path, { recursive: true });
      if (!statSync(path).isDirectory()) throw new Error();
      accessSync(path, constants.R_OK | constants.W_OK | constants.X_OK);
    } catch {
      throw new Error(t('exportDirectoryUnavailable', path));
    }
    next.exportDir = path;
  } else if (writesExport) {
    delete next.exportDir;
  }
  try {
    writeSidecarJson(PREFERENCES_FILE, next);
    preferencesCache = cacheWrittenJson(PREFERENCES_FILE, next);
    if (writesUpdateMode || writesSubscription) pluginUpdater.syncPolicy();
  }
  catch (err) { throw new Error(t('preferencesWrite'), { cause: err }); }

  invalidateTrashViews();
  const response = preferenceResponse(next);
  if (getTrashRetentionMs(next) < getTrashRetentionMs(previous)) response.dueCount = response.trashSummary.expiredCount;
  return response;
}));

function optionsOf(items, key, label, collator) {
  const options = new Map(items.map(item => [item[key], item[label]]));
  const labels = new Map();
  for (const name of options.values()) labels.set(name, (labels.get(name) || 0) + 1);
  return [...options].map(([key, label]) => ({
    key, label: labels.get(label) > 1 ? label + ' (' + key + ')' : label,
  }))
    .sort((a, b) => collator.compare(a.label, b.label) || compareId(a.key, b.key));
}

function compareId(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sortedItems(items, tab, sort, collator, sizeMap) {
  return items.sort((a, b) => {
    if (sort === 'updated' && (tab === 'active' || tab === 'all') && a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    const time = b.lastModifiedMs - a.lastModifiedMs;
    if (sort === 'steps') return b.stepCount - a.stepCount || time || compareId(a.id, b.id);
    if (sort === 'title') return collator.compare(a.title, b.title) || compareId(a.id, b.id);
    if (sort === 'size') return (sizeMap.get(b.id) ?? -1) - (sizeMap.get(a.id) ?? -1) || time || compareId(a.id, b.id);
    return time || compareId(a.id, b.id);
  });
}

function projectOrderFor(workspaceScope) {
  const names = new Map();
  for (const { projectLabel, projectKey } of workspaceScope) {
    if (!names.has(projectLabel)) names.set(projectLabel, new Set());
    names.get(projectLabel).add(projectKey);
  }
  const order = new Map();
  for (const [index, name] of nativeProjectOrder.entries()) {
    if (order.has(name)) order.set(name, Infinity);
    else if (names.get(name)?.size === 1) order.set(name, index);
  }
  return order;
}

function groupByWorkspace(items, collator, workspaceScope) {
  const groups = new Map();
  const labels = new Map(optionsOf(items, 'projectKey', 'projectLabel', collator)
    .map(({ key, label }) => [key, label]));
  for (const item of items) {
    const key = item.projectKey;
    if (!groups.has(key)) groups.set(key, {
      key, label: labels.get(key), name: item.projectLabel, createdAtMs: item.projectCreatedAtMs ?? Infinity,
      lastModifiedMs: 0, lastModified: '', items: [],
    });
    const group = groups.get(key);
    group.items.push(item);
    if (item.lastModifiedMs > group.lastModifiedMs) {
      group.lastModifiedMs = item.lastModifiedMs;
      group.lastModified = item.lastModified;
    }
  }
  const projectOrder = projectOrderFor(workspaceScope);
  const nativeRank = group => group.createdAtMs === Infinity ? Infinity : projectOrder.get(group.name) ?? Infinity;
  const summaries = [...groups.values()].sort((a, b) =>
    Number(a.key === 'unassigned') - Number(b.key === 'unassigned') ||
    nativeRank(a) - nativeRank(b) ||
    a.createdAtMs - b.createdAtMs || b.lastModifiedMs - a.lastModifiedMs ||
    collator.compare(a.label, b.label) || compareId(a.key, b.key))
    .map(({ key, label, lastModified, items }) => ({ key, label, lastModified, total: items.length }));
  return { groups, summaries };
}

const VALID_TIME_PRESETS = new Set([
  'today', 'this_week', 'last_week', 'this_month', 'last_month', 'this_year', 'older',
]);

function timePresetBounds(preset, now) {
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = now.getDate();
  const monday = day - (now.getDay() + 6) % 7;
  const thisMonth = new Date(year, month, 1).getTime();
  const thisYear = new Date(year, 0, 1).getTime();
  switch (preset) {
    case 'today': return [new Date(year, month, day).getTime(), Infinity];
    case 'this_week': return [new Date(year, month, monday).getTime(), Infinity];
    case 'last_week': return [
      new Date(year, month, monday - 7).getTime(), new Date(year, month, monday).getTime(),
    ];
    case 'this_month': return [thisMonth, Infinity];
    case 'last_month': return [new Date(year, month - 1, 1).getTime(), thisMonth];
    case 'this_year': return [thisYear, Infinity];
    case 'older': return [1, thisYear];
  }
}

function customDateBounds({ dateFrom = '', dateTo = '' }) {
  function midnight(value, end) {
    if (value === '') return end ? Infinity : -Infinity;
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(t('invalidSearchDate'));
    const [y, m, d] = value.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) {
      throw new Error(t('invalidSearchDate'));
    }
    // Local calendar arithmetic handles 23/25-hour days without clipping the selected date.
    return end ? new Date(y, m - 1, d + 1).getTime() : date.getTime();
  }
  const start = midnight(dateFrom, false), end = midnight(dateTo, true);
  if (start >= end) throw new Error(t('invalidSearchDate'));
  return dateFrom || dateTo ? [start, end] : null;
}

function checkedSearchScope(scope = 'all') {
  if (!['all', 'metadata', 'user', 'assistant'].includes(scope)) throw new Error(t('invalidSearchRange'));
  return scope;
}

function matchesTimePreset(timestamp, bounds) {
  return !bounds || (Number.isFinite(timestamp) && timestamp > 0 && timestamp >= bounds[0] && timestamp < bounds[1]);
}

registerApi('/api/conversations', async (data) => {
  const tab = String(data.tab || 'archived');
  const query = String(data.query || '').trim().toLowerCase();
  const searchMode = data.searchMode === 'keywords' ? 'keywords' : 'literal';
  const projectKey = String(data.projectKey || '');
  const grouped = data.grouped === true;
  const filterProjectKey = grouped ? '' : projectKey;
  const groupKey = String(data.groupKey || '');
  const project = String(data.project || '').trim();
  const tag = String(data.tag || '').trim();
  const sort = String(data.sort || 'updated');
  const forkOnly = data.forkOnly === true;
  const staleDays = Math.max(1, Number(data.staleDays) || 7);
  const searchScope = checkedSearchScope(data.searchScope);
  const customBounds = data.timePreset === 'custom' ? customDateBounds(data) : null;
  const requestedPreset = typeof data.timePreset === 'string' ? data.timePreset.trim() : '';
  const timePreset = VALID_TIME_PRESETS.has(requestedPreset) ? requestedPreset : '';
  const now = new Date();
  const dayBucket = timePreset ? [
    now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0'),
  ].join('-') : '';
  const paged = grouped || data.page !== undefined || data.pageSize !== undefined;
  const signal = beginSearch(data.searchClientId, data.searchSequence);
  const cancelled = { cancelled: true, items: [] };
  if (signal?.aborted) return cancelled;
  const snapshot = await loadSnapshot(data, paged);
  if (signal?.aborted) return cancelled;
  const filters = [tab, query, searchMode, searchScope, customBounds, filterProjectKey, groupKey, project, tag, sort, staleDays, grouped, forkOnly];
  if (timePreset) filters.push(timePreset, dayBucket);
  const key = JSON.stringify(filters);
  let result = snapshot.results.get(key);
  if (!result) {
    const collator = new Intl.Collator(snapshot.locale);
    const recycled = snapshot.items.filter(c => c.trashedAt !== null);
    const all = snapshot.items.filter(c => c.trashedAt === null);
    const scope = tab === 'trash' ? recycled : all;
    const stale = all.filter(c => !getStaleExclusion(c, staleDays));
    const counts = { all: all.length, archived: 0, active: 0, starred: 0, stale: stale.length, trash: recycled.length };
    const projectLabels = new Map();
    const tags = new Set();
    for (const c of all) {
      counts[c.archived ? 'archived' : 'active']++;
      if (c.starred) counts.starred++;
      if (!projectLabels.has(c.project) || c.project === c.projectLabel) projectLabels.set(c.project, c.projectLabel);
    }
    for (const c of scope) for (const value of c.tags) tags.add(value);
    if (tab !== 'trash') for (const value of snapshot.savedTags) tags.add(value);
    const bounds = timePreset ? timePresetBounds(timePreset, now) : customBounds;
    let filtered = (tab === 'stale' ? stale : scope).filter(c =>
      (tab !== 'archived' || c.archived) && (tab !== 'active' || !c.archived) && (tab !== 'starred' || c.starred) &&
      (!filterProjectKey || c.projectKey === filterProjectKey) && (filterProjectKey || !project || c.project === project) &&
      (!groupKey || c.groupKey === groupKey) && (!tag || c.tags.includes(tag)) &&
      (!forkOnly || c.forkParentId || c.forkChildrenCount > 0) &&
      matchesTimePreset(c.lastModifiedMs, bounds));
    const warnings = [...snapshot.warnings];
    if (query) {
      const search = await filterSearch(filtered, query, searchMode, SUMMARIES_DB, signal, searchScope);
      if (signal?.aborted) return cancelled;
      filtered = search.items;
      if (search.warning) warnings.push(t(search.warning));
    }
    let sizeMap;
    if (sort === 'size') {
      const measured = await mapConcurrent(filtered, 16, async ({ id }) => {
        if (signal?.aborted) return [id, null];
        if (!snapshot.sizes.has(id)) snapshot.sizes.set(id, measureConversationSizeBytes(AGY_DIR, id));
        return [id, await snapshot.sizes.get(id)];
      });
      if (signal?.aborted) return cancelled;
      sizeMap = new Map(measured);
    }
    const items = sortedItems(filtered, tab, sort, collator, sizeMap);
    result = {
      items, sizeMap,
      workspace: grouped ? groupByWorkspace(items, collator, snapshot.items) : null,
      counts, warnings, projectLabels: Object.fromEntries(projectLabels),
      projects: [...projectLabels.keys()].sort((a, b) => collator.compare(projectLabels.get(a), projectLabels.get(b))),
      projectOptions: optionsOf(scope, 'projectKey', 'projectLabel', collator),
      groupOptions: optionsOf(scope, 'groupKey', 'groupLabel', collator),
      allTags: [...tags].sort(collator.compare),
    };
    if (paged) {
      snapshot.results.set(key, result);
      if (snapshot.results.size > 4) snapshot.results.delete(snapshot.results.keys().next().value);
    }
  }

  const { items, workspace, sizeMap, ...metadata } = result;
  const pageItems = grouped ? workspace.groups.get(projectKey)?.items ?? [] : items;
  const total = grouped && !projectKey ? items.length : pageItems.length;
  const pageSize = paged ? Math.max(1, Math.min(500, Math.floor(Number(data.pageSize)) || 50)) : total;
  const pageCount = paged ? Math.max(1, Math.ceil(total / pageSize)) : 1;
  const page = paged ? Math.min(pageCount, Math.max(1, Math.floor(Number(data.page)) || 1)) : 1;
  const shown = paged ? pageItems.slice((page - 1) * pageSize, page * pageSize) : pageItems;
  return {
    ...(grouped && projectKey ? {} : metadata),
    page, pageSize, total, snapshotId: snapshot.id,
    ...(grouped && timePreset ? { timePresetDay: dayBucket } : {}),
    items: sizeMap ? shown.map(item => ({ ...item, sizeBytes: sizeMap.get(item.id) })) : shown,
    ...(grouped && !projectKey ? { groups: workspace.summaries } : {}),
    ...(tab === 'stale' && data.includeMatchingIds === true ? { matchingIds: (projectKey ? pageItems : items).map(c => c.id) } : {}),
  };
});

function hasTranscript(preview) {
  return ['transcript', 'transcript_full', 'transcript_full+transcript'].includes(preview.source);
}

// Cache only locator indices issued by verified previews, never the transcript bodies.
const readingIndices = new Map();
function cacheReadingIndex(id, index) {
  readingIndices.delete(id);
  readingIndices.set(id, index);
  if (readingIndices.size > 12) readingIndices.delete(readingIndices.keys().next().value);
  return index;
}
registerApi('/api/preview', async (data) => {
  const id = String(data.conversationId || '').trim();
  if (!isSafeConversationId(id)) throw new Error(t('missingConversationId'));
  const preview = await loadConversationPreview(id, { showEmptyInputs: true });
  const { store, warnings } = readMetaForDisplay();
  const entry = store.conversations[id];
  const navigable = preview.verifiedTarget && !warnings.length && !preview.isSubagent &&
    (!entry?.trash || (!entry.trash.phase && preview.archived));
  const eligible = navigable && !entry?.trash;
  delete preview.verifiedTarget;
  preview.bookmarks = eligible ? displayBookmarks(preview, entry) : [];
  preview.reading = null;
  if (eligible && hasTranscript(preview) && readPreferencesOrDefault().rememberReadingPosition !== false) {
    try { preview.reading = positions.get(id); }
    catch { preview.warnings.push(t('readingFailed')); }
  }
  if (navigable && hasTranscript(preview)) {
    const index = indexMessages(preview.messages);
    if (eligible) cacheReadingIndex(id, index);
    const matches = new Map();
    for (const record of preview.bookmarks) {
      const i = index.resolve(record);
      if (i >= 0) matches.set(i, matches.has(i) ? null : record);
    }
    for (const [i, message] of preview.messages.entries()) {
      if (index.locators[i]) message.locator = index.locators[i];
      message.bookmark = matches.get(i) ?? null;
    }
  }
  return preview;
});

async function checkedMessageSession(id, allowTrash = false) {
  if (!isSafeConversationId(id)) throw new Error(t('invalidDetailConversation'));
  const native = await getNativeConversation(id);
  if (!completeNativeIdentity(native, id)) throw new Error(t('unknownConversation'));
  const store = readMetaStore();
  const stats = loadDbStatsMap(id).get(id) || {};
  const item = conversationItem(native, loadProjectMap(), stats, store.conversations[id] || {},
    Date.now(), getTrashRetentionMs(), createTranslator());
  const trash = store.conversations[id]?.trash;
  if (item.isSubagent || trash?.phase || Boolean(trash) !== allowTrash || (allowTrash && !item.archived)) {
    throw new Error(t('detailNotAvailable'));
  }
  return { item, store };
}

function readingCount() {
  try { return positions.count(); } catch { return null; }
}
async function checkReading(id) {
  if (readPreferences().rememberReadingPosition === false) throw new Error(t('readingInvalid'));
  await checkedMessageSession(id);
}
registerApi('/api/reading-position', async ({conversationId}) => {
  await checkReading(conversationId);
  try { return positions.get(conversationId); } catch { throw new Error(t('readingFailed')); }
});
registerApi('/api/reading-position/save', serializeMutation(async data => {
  await checkReading(data.conversationId);
  let index = readingIndices.get(data.conversationId);
  if (!index) {
    // An older window can outlive the preview cache. Revalidate only its own transcript.
    const preview = loadTranscript(data.conversationId, [], false, undefined, true);
    if (!hasTranscript(preview)) throw new Error(t('readingInvalid'));
    index = cacheReadingIndex(data.conversationId, indexMessages(preview.messages));
  }
  const locator = index.locators[index.resolve(data.locator)];
  if (!locator) throw new Error(t('readingInvalid'));
  try { return positions.save(data.conversationId, { ...data, locator }); } catch { throw new Error(t('readingFailed')); }
}));
registerApi('/api/reading-position/clear', serializeMutation(async ({all, conversationId}) => {
  if (all === true ? conversationId !== undefined : !isSafeConversationId(conversationId)) throw new Error(t('readingInvalid'));
  try {
    positions.clear(conversationId);
    return { readingPositionCount: positions.count() };
  } catch { throw new Error(t('readingFailed')); }
}));

registerApi('/api/search-hits', async data => {
  const id = data.conversationId;
  const scope = checkedSearchScope(data.searchScope);
  const query = String(data.query || '').trim().toLowerCase();
  if (!query || scope === 'metadata') return { hits: [], hasMore: false };
  const { item } = await checkedMessageSession(id, data.tab === 'trash');
  if ((data.tab === 'active' && item.archived) || (data.tab === 'archived' && !item.archived) ||
      (data.tab === 'starred' && !item.starred)) throw new Error(t('detailNotAvailable'));
  const preview = loadTranscript(id, [], false);
  if (!hasTranscript(preview)) return { hits: [], hasMore: false };
  return matchingMessages(preview.messages, indexMessages(preview.messages), query, data.searchMode, scope, data);
});

function displayBookmarks(item, entry) {
  return bookmarkList(entry).map(record => ({ ...record, conversationId: item.id, title: item.title }));
}

registerApi('/api/bookmarks', async ({ conversationId }) => {
  if (conversationId !== undefined && !isSafeConversationId(conversationId)) throw new Error(t('invalidDetailConversation'));
  const { items, verifiedTarget } = await loadConversationData(conversationId, { resolveForkOrigin: false });
  // Catalog reads only current host metadata. In particular, never scan one log per bookmark.
  const store = readMetaStore({ writable: false });
  const bookmarks = [];
  for (const item of items) {
    const entry = store.conversations[item.id];
    if (!isSafeConversationId(item.id) || !item.runState || item.isSubagent || entry?.trash ||
        (conversationId !== undefined && !verifiedTarget)) continue;
    bookmarks.push(...displayBookmarks(item, entry));
  }
  bookmarks.sort((a, b) => b.createdAt - a.createdAt || compareId(a.id, b.id));
  return { bookmarks };
});

for (const operation of ['add', 'update', 'delete']) {
  registerApi('/api/bookmarks/' + operation, serializeMutation(async data => {
    const id = data.conversationId;
    const { item, store } = await checkedMessageSession(id);
    let index;
    if (operation === 'add') {
      const preview = loadTranscript(id, [], false);
      if (!hasTranscript(preview)) throw new Error(t('bookmarkUnavailable'));
      index = indexMessages(preview.messages);
    }
    const records = store.conversations[id]?.bookmarks;
    const result = bookmarkMutation(records === undefined ? [] : records, operation, data, index, t);
    if (result.records !== records) writeMetaStore(replaceBookmarks(store, id, result.records, t));
    if (!result.bookmark) return { ok: true };
    const [bookmark] = displayBookmarks(item, { bookmarks: [result.bookmark] });
    return { bookmark };
  }));
}

registerApi('/api/conversation-detail-stats', async ({ conversationId }) => {
  if (!isSafeConversationId(conversationId)) throw new Error(t('invalidDetailConversation'));
  const conversation = await getNativeConversation(conversationId);
  if (getConversationStatus(conversation, Date.now(), conversationId).isSubagent) {
    throw new Error(t('detailNotAvailable'));
  }
  const detail = await inspectSessionDetail(conversationId, { locale: getRequestLanguage() });
  if (!detail) throw new Error(t('detailNotAvailable'));
  return { ...detail, warnings: detail.warnings.map(key => t(key) ?? t('detailNotAvailable')) };
});

registerApi('/api/conversation-stats', async (data) => {
  if (!Array.isArray(data.conversationIds) || data.conversationIds.length > 50) {
    throw new Error(t('invalidStatsRequest'));
  }
  const ids = data.conversationIds.length ? trashIds(data) : [];
  if (!ids.length) return { stats: {} };
  const snapshot = await loadSnapshot(data, true);
  const stats = await Promise.all(ids.filter(id => snapshot.ids.has(id)).map(async id => [
    id, await inspectConversation(id) ?? {
      turnCount: null, turnStatus: 'unavailable', fileCount: null, sizeBytes: null, storageStatus: 'unavailable',
    },
  ]));
  return { stats: Object.fromEntries(stats) };
});

function parseArchiveRequest(data) {
  if (Object.hasOwn(data, 'undo')) {
    if (!Array.isArray(data.undo) || !data.undo.length ||
        ['conversationIds', 'conversationId', 'archived', 'staleDays'].some((key) => Object.hasOwn(data, key))) {
      throw new Error(t('invalidUndoRequest'));
    }
    const targets = new Map();
    for (const change of data.undo) {
      const id = typeof change?.id === 'string' ? change.id.trim() : '';
      if (!id || typeof change.previousArchived !== 'boolean' || typeof change.archived !== 'boolean' ||
          change.previousArchived === change.archived) {
        throw new Error(t('invalidUndoRecord'));
      }
      if (targets.has(id) && targets.get(id).archived !== change.previousArchived) {
        throw new Error(t('conflictingUndo', id));
      }
      targets.set(id, { id, archived: change.previousArchived, expectedArchived: change.archived });
    }
    const ops = [...targets.values()];
    const archived = ops.every((op) => op.archived === ops[0].archived) ? ops[0].archived : null;
    return { ops, archived };
  }

  const ids = Array.isArray(data.conversationIds) ? data.conversationIds : [data.conversationId];
  const uniqueIds = [...new Set(ids.map((id) => typeof id === 'string' ? id.trim() : '').filter(Boolean))];
  if (!uniqueIds.length) throw new Error(t('missingConversationId'));
  if (typeof data.archived !== 'boolean') throw new Error(t('missingArchiveState'));
  const { archived, staleDays } = data;
  if (Object.hasOwn(data, 'staleDays') && (!archived || !Number.isInteger(staleDays) || staleDays < 1)) {
    throw new Error(t('missingStaleDays'));
  }
  return { ops: uniqueIds.map((id) => ({ id, archived })), archived, staleDays };
}

function getKnownArchiveState(conversation) {
  if (conversation.annotations != null && !isRecord(conversation.annotations)) {
    throw new Error(t('unknownArchiveState'));
  }
  const archived = conversation.annotations?.archived;
  // The native archive annotation is optional. An absent annotation is unarchived.
  if (archived !== undefined && typeof archived !== 'boolean') throw new Error(t('unknownArchiveState'));
  return archived === true;
}

function unpackConversation(response, id) {
  const conversation = response.conversation ?? response;
  if (!isRecord(conversation) || (conversation.id !== undefined && conversation.id !== id) ||
      (conversation.id === undefined && !isRecord(conversation.state) && !isRecord(conversation.annotations))) {
    throw new Error(t('unknownConversation'));
  }
  return conversation;
}

async function getNativeConversation(id) {
  return unpackConversation(await callConversationService('GetConversation', { conversationId: id }), id);
}

async function updateNativeAnnotations(id, annotations) {
  const reply = await callConversationService('UpdateConversation', { conversationId: id, annotations });
  if (!Object.hasOwn(annotations, 'archived')) return reply;

  const repliedAnnotations = (reply.conversation ?? reply).annotations;
  const hasArchiveState = isRecord(repliedAnnotations) && Object.hasOwn(repliedAnnotations, 'archived') &&
    typeof repliedAnnotations.archived === 'boolean';
  const updated = hasArchiveState ? unpackConversation(reply, id) : await getNativeConversation(id);
  if (getKnownArchiveState(updated) !== annotations.archived) {
    throw new Error(t('unexpectedArchiveState'));
  }
  return reply;
}

function requireIdle(status, operation) {
  if (status.isRunning) throw trashFailure('running', operation === 'archive' ? 'runningArchive' : 'runningDelete');
  if (status.runState !== 'RUN_STATE_IDLE') {
    throw trashFailure('unknown_state', operation === 'archive' ? 'unknownArchive' : 'unknownDelete');
  }
}

const NATIVE_BATCH_CONCURRENCY = 4;

async function mapConcurrent(items, concurrency, run) {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await run(items[index]);
    }
  });
  // Keep the mutation queue occupied until all workers have stopped, even on an unexpected exception.
  const settled = await Promise.allSettled(workers);
  const failure = settled.find(worker => worker.status === 'rejected');
  if (failure) throw failure.reason;
  return results;
}

// Single or batch native archive / restore via ConversationService.UpdateConversation.
registerApi('/api/set-archived', serializeMutation(async (data) => {
  const { ops, archived, staleDays } = parseArchiveRequest(data);
  const result = { ok: true, archived, succeeded: [], unchanged: [], failed: [], changes: [] };
  const store = readMetaStore();
  const { conversations } = store;
  // Idle cleanup rechecks candidates in order. A batch that can reconcile Trash metadata also stays serial.
  const concurrency = staleDays !== undefined || ops.some(({ id }) => conversations[id]?.trash)
    ? 1 : NATIVE_BATCH_CONCURRENCY;
  const outcomes = await mapConcurrent(ops, concurrency, async op => {
    const { id, expectedArchived } = op;
    try {
      if (conversations[id]?.trash?.phase) throw new Error(t('restoreFromTrash'));
      // Earlier operations in a batch may take time. Read each candidate just before its update.
      const current = await getNativeConversation(id);
      const previousArchived = getKnownArchiveState(current);
      if (conversations[id]?.trash) {
        if (previousArchived) throw new Error(t('restoreFromTrash'));
        saveTrash(store, id, null);
      }
      const status = getConversationStatus(current);
      if (staleDays !== undefined) {
        const exclusion = getStaleExclusion(status, staleDays);
        if (exclusion) throw new Error(exclusion);
      }
      if (previousArchived === op.archived) {
        return { type: 'unchanged', id };
      }
      if (expectedArchived !== undefined && previousArchived !== expectedArchived) {
        throw new Error(t('undoStateChanged'));
      }
      if (op.archived) requireIdle(status, 'archive');
      try {
        await updateNativeAnnotations(id, { archived: op.archived });
      } finally {
        // Even an error can follow a successful host write.
        invalidateSnapshots();
      }
      return { type: 'succeeded', id, change: { id, previousArchived, archived: op.archived } };
    } catch (err) {
      return { type: 'failed', id, error: err.message };
    }
  });
  for (const { type, id, change, error } of outcomes) {
    if (type === 'failed') result.failed.push({ id, error });
    else result[type].push(id);
    if (change) result.changes.push(change);
  }
  if (result.changes.length) {
    invalidateCount();
  }
  result.ok = result.failed.length === 0;
  return result;
}));

function completeNativeIdentity(conv, id) {
  return conv.id === id && typeof conv.state?.runState === 'string' && conv.state.runState.length > 0;
}

function verifyConversationTags(conv, id) {
  const ann = conv.annotations;
  const md = conv.metadata;
  const invalidFields = [ann, md].some(record =>
    record !== undefined && (!isRecord(record) || (Object.hasOwn(record, 'tags') &&
      (!Array.isArray(record.tags) || record.tags.some(tag => typeof tag !== 'string')))));
  if (!completeNativeIdentity(conv, id) || invalidFields || (!ann && !Array.isArray(md?.tags))) {
    throw new Error(t('unconfirmedTags'));
  }
  return nativeTagsOf(conv);
}

async function verifiedNativeTags(id) {
  return verifyConversationTags(await getNativeConversation(id), id);
}

async function verifyTagUpdate(id, expected, reply) {
  const conversation = reply?.conversation ?? reply;
  if (Array.isArray(conversation?.annotations?.tags) && isRecord(conversation.metadata)) {
    try {
      const tags = verifyConversationTags(conversation, id);
      if (sameTags(normalizeTags(conversation.annotations.tags), expected) && sameTags(tags, expected)) return tags;
    } catch {
      // A sparse or malformed update response still gets the normal readback.
    }
  }
  return verifiedNativeTags(id);
}

function getSavedTags(store) {
  return normalizeTags(Array.isArray(store?.savedTags) ? store.savedTags : []);
}

function listAllOfficialWorkspaces() {
  const workspaces = [...loadProjectMap().byId]
    .filter(([id]) => id !== NO_PROJECT)
    .map(([projectId, { name, folders, createdAtMs }]) => ({
      projectId, projectKey: 'project:' + projectId, name, folders, createdAtMs,
    }));
  const order = projectOrderFor(workspaces.map(({ projectKey, name }) => ({ projectKey, projectLabel: name })));
  const collator = new Intl.Collator(getRequestLanguage());
  workspaces.sort((a, b) => (order.get(a.name) ?? Infinity) - (order.get(b.name) ?? Infinity) ||
    a.createdAtMs - b.createdAtMs || collator.compare(a.name, b.name) || compareId(a.projectId, b.projectId));
  workspaces.push({ projectId: NO_PROJECT, projectKey: 'unassigned', name: t('unassignedProject'), folders: [], createdAtMs: null });
  return workspaces;
}

registerApi('/api/workspaces', async () => ({ workspaces: listAllOfficialWorkspaces(), unassignedLabel: t('unassignedProject') }));

function preferredSessionModel(model) {
  if (model === undefined || model === '' || model === FOLLOW_SETTINGS) {
    return readPreferencesOrDefault().defaultNewSessionModel ?? CURRENT_MODEL;
  }
  if (!validNewSessionModel(model)) throw new Error(t('invalidDefaultModel'));
  return model;
}

registerApi('/api/models', async ({ force, sessionId }) => {
  if (sessionId && !isSafeConversationId(sessionId)) throw new Error(t('invalidCreateRequest'));
  const modelInfo = await modelsService.listOfficialModels({ force: force === true });
  const { modelId, label, source, fallbackFrom } = await modelsService.resolveEffectiveModel({
    preferredModel: preferredSessionModel(), sourceConversationId: sessionId, modelInfo,
  });
  return {
    ...modelInfo,
    ...(modelInfo.error ? { error: undefined, warning: t('modelsUnavailable') } : {}),
    effectiveModelId: modelId, effectiveModelLabel: label, modelSource: source, fallbackFrom,
  };
});

function validatedProjectId(value) {
  if (value === undefined || value === '') return NO_PROJECT;
  if (typeof value === 'string' && (value === NO_PROJECT || loadProjectMap().byId.has(value))) return value;
  throw new Error(t('invalidCreateRequest'));
}

function sessionInput({ title = '', prompt = '', tags = [], model }, projectId) {
  if (typeof title !== 'string' || [...title.trim()].length > 160 ||
      typeof prompt !== 'string' || prompt.length > 32_000 ||
      !Array.isArray(tags) || tags.some(tag => typeof tag !== 'string')) throw new Error(t('invalidCreateRequest'));
  const normalizedTags = normalizeTags(tags);
  if (normalizedTags.length > 20 || normalizedTags.some(tag => [...tag].length > 64)) throw new Error(t('invalidCreateRequest'));
  return { title: title.trim(), prompt, tags: normalizedTags, projectId, preferredModel: preferredSessionModel(model) };
}

function shortHostError(err) {
  return redactSensitiveText(err?.message || '').slice(0, 240);
}

async function createNativeSession(input, sourceConversationId = '') {
  const { title, prompt, tags, projectId, preferredModel } = input;
  const { modelId, label, source, fallbackFrom } = await modelsService.resolveEffectiveModel({ preferredModel, sourceConversationId });
  const warnings = fallbackFrom ? [t('sessionModelFallback', fallbackFrom)] : [];
  let id;
  let native;
  try {
    const reply = await callConversationService('CreateConversation', {
      projectId,
      ...(title ? { title } : {}),
      ...(modelId ? { model: modelId } : {}),
      ...(tags.length ? { tags } : {}),
      ...(prompt.trim() ? { prompt: [{ text: prompt }] } : {}),
    });
    native = reply.conversation ?? reply;
    id = native.id ?? native.conversationId ?? reply.conversationId ?? reply.id ?? reply.cascadeId;
    if (!isSafeConversationId(id) || id === sourceConversationId) throw new Error(t('unknownConversation'));
  } catch (err) {
    throw new Error(t('createConversationFailed', shortHostError(err)), { cause: err });
  } finally {
    // A response can be lost after the host has already created the chat.
    invalidateSnapshots();
  }
  invalidateCount();
  return {
    native, result: { ok: true, conversation: { id, projectId, title }, usedModel: modelId, usedModelLabel: label, modelSource: source, warnings },
  };
}

function matchesSessionAnnotations(conversation, annotations) {
  if (!isRecord(conversation?.annotations)) return false;
  return Object.entries(annotations).every(([key, expected]) => {
    const value = conversation.annotations[key];
    if (key === 'tags') return Array.isArray(value) && value.every(tag => typeof tag === 'string') &&
      sameTags(normalizeTags(value), expected) && sameTags(nativeTagsOf(conversation), expected);
    return value === expected || (value === undefined && expected === false);
  });
}

async function applyCreatedAnnotations(id, annotations, warnings, initial) {
  if (!Object.keys(annotations).length || (initial?.id === id && matchesSessionAnnotations(initial, annotations))) return true;
  let error;
  try {
    const reply = await updateNativeAnnotations(id, annotations);
    const conversation = unpackConversation(reply, id);
    if (conversation.id === id && matchesSessionAnnotations(conversation, annotations)) return true;
  } catch (err) {
    error = err;
  } finally {
    invalidateSnapshots();
  }
  try {
    if (matchesSessionAnnotations(await getNativeConversation(id), annotations)) return true;
  } catch (err) {
    error ??= err;
  }
  warnings.push(t('sessionAnnotationFailed', shortHostError(error)));
  return false;
}

registerApi('/api/create-conversation', serializeMutation(async data => {
  const input = sessionInput(data, validatedProjectId(data.projectId));
  const { native, result } = await createNativeSession(input);
  if (input.tags.length) await applyCreatedAnnotations(result.conversation.id, { tags: input.tags }, result.warnings, native);
  return result;
}));

async function transferSource(id, store) {
  if (!isSafeConversationId(id)) throw new Error(t('invalidCreateRequest'));
  if (store.conversations[id]?.trash) throw new Error(t('transferBlockedTrash'));
  const native = await getNativeConversation(id);
  const stats = loadDbStatsMap(id).get(id) || {};
  if (getConversationStatus(native, Date.now(), id, stats.relationship ?? null).isSubagent) throw new Error(t('transferBlockedSubagent'));
  const projectMap = loadProjectMap();
  const item = conversationItem({ ...native, id }, projectMap, stats, store.conversations[id] || {},
    Date.now(), getTrashRetentionMs(), createTranslator());
  const indexedProject = !item.projectId && stats.workspaceUri && projectMap.byUri.get(normalizeWorkspaceUri(stats.workspaceUri));
  const indexedId = indexedProject && [...projectMap.byId].find(([, project]) => project === indexedProject)?.[0];
  return { ...item, projectId: item.projectId || indexedId || (stats.workspaceUri ? null : NO_PROJECT) };
}

function forkOptions(data) {
  if (!Object.hasOwn(data, 'upToStepIndex')) return {};
  if (readPreferencesOrDefault().handoffForkEnabled === false) throw new Error(t('handoffForkDisabled'));
  const { upToStepIndex, forkTurnLabel = '', forkTranscriptSource, forkBoundary } = data;
  if (!Number.isSafeInteger(upToStepIndex) || upToStepIndex < 0 ||
      typeof forkTurnLabel !== 'string' || [...forkTurnLabel.trim()].length > 40 ||
      (forkTranscriptSource !== undefined && !['transcript', 'transcript_full'].includes(forkTranscriptSource)) ||
      (forkBoundary !== undefined && (!isRecord(forkBoundary) || !['user', 'assistant'].includes(forkBoundary.role) ||
        typeof forkBoundary.content !== 'string' || forkBoundary.content.length > 1024 * 1024 ||
        typeof forkBoundary.timestamp !== 'string' || forkBoundary.timestamp.length > 128))) {
    throw new Error(t('invalidForkRequest'));
  }
  return {
    upToStepIndex, forkTurnLabel: forkTurnLabel.trim(),
    expectedBoundary: forkBoundary,
    ...(forkTranscriptSource ? { filenames: [forkTranscriptSource === 'transcript' ? COMPACT_TRANSCRIPT : FULL_TRANSCRIPT] } : {}),
  };
}

async function prepareHandoff(source, targetProjectId, note, fork = {}) {
  const stats = await inspectHandoffSnapshot(AGY_DIR, source.id, fork);
  if (fork.upToStepIndex !== undefined && (!stats.found || stats.forkedUpToStep !== fork.upToStepIndex)) {
    throw new Error(t('forkStepUnavailable'));
  }
  const sameWorkspace = source.projectId === targetProjectId;
  const defaultPrompt = buildTransferPrompt({
    snapshot: stats, source, sameWorkspace, note,
    sourceProjectName: source.projectLabel,
    targetProjectName: loadProjectMap().byId.get(targetProjectId)?.name ?? t('unassignedProject'),
    locale: getRequestLanguage(),
    upToStepIndex: fork.upToStepIndex, forkTurnLabel: fork.forkTurnLabel,
  });
  // Transcript excerpts are already in the editable, redacted prompt.
  return {
    defaultPrompt,
    stats: {
      totalSteps: stats.totalSteps, actualTokens: stats.actualTokens, cacheHitRate: stats.cacheHitRate, compacted: stats.compacted,
      userTurns: stats.userTurns, lastModel: stats.lastModel, truncated: stats.truncated,
      ...(fork.upToStepIndex !== undefined ? { forkedUpToStep: stats.forkedUpToStep } : {}),
    },
  };
}

registerApi('/api/session-handoff-preview', async data => {
  const { conversationId, targetProjectId } = data;
  const fork = forkOptions(data);
  const source = await transferSource(conversationId, readMetaStore({ writable: false }));
  const target = targetProjectId === undefined ? source.projectId : validatedProjectId(targetProjectId);
  return {
    ok: true, sourceId: source.id, sourceTitle: redactSensitiveText(source.title), sourceProjectId: source.projectId,
    sourceProjectName: source.projectLabel,
    sameWorkspaceDefault: source.projectId === NO_PROJECT || loadProjectMap().byId.has(source.projectId),
    ...await prepareHandoff(source, target, undefined, fork),
  };
});

registerApi('/api/transfer-conversation', serializeMutation(async data => {
  const fork = forkOptions(data);
  const isFork = fork.upToStepIndex !== undefined;
  const { sourceId, note = '', inheritTags = true, inheritPinStar = true,
    inheritGroup = true, inheritLocalNote = true, archiveSource = !isFork } = data;
  if ([inheritTags, inheritPinStar, inheritGroup, inheritLocalNote, archiveSource].some(value => typeof value !== 'boolean') ||
      typeof note !== 'string' || note.length > 2000) throw new Error(t('invalidCreateRequest'));
  const store = readMetaStore();
  const source = await transferSource(sourceId, store);
  const target = validatedProjectId(data.targetProjectId ?? source.projectId);
  const tags = inheritTags ? source.tags : [];
  const suggestedTitle = [...redactSensitiveText(source.title)].slice(0, 160).join('');
  const input = sessionInput({ ...data, title: data.title ?? suggestedTitle, tags }, target);
  if (isFork || !input.prompt.trim()) {
    const handoffSource = inheritLocalNote ? source : { ...source, note: '' };
    const handoff = await prepareHandoff(handoffSource, target, note, fork);
    if (!input.prompt.trim()) input.prompt = handoff.defaultPrompt;
  }
  const { native, result } = await createNativeSession(input, sourceId);
  const { id } = result.conversation;
  const annotations = {
    ...(tags.length ? { tags } : {}),
    ...(inheritPinStar ? { pinned: source.pinned, starred: source.starred } : {}),
    ...(inheritGroup && source.groupId ? { conversationGroupId: source.groupId } : {}),
  };
  const annotationsSaved = await applyCreatedAnnotations(id, annotations, result.warnings, native);
  let noteSaved = false;
  if (inheritLocalNote && source.note) {
    try {
      store.conversations[id] = { ...store.conversations[id], note: source.note };
      writeMetaStore(store);
      invalidateSnapshots();
      noteSaved = true;
    } catch {
      result.warnings.push(t('sessionNoteFailed'));
    }
  }
  let sourceArchived = source.archived;
  if (archiveSource) {
    if (!annotationsSaved || (inheritLocalNote && source.note && !noteSaved)) {
      result.warnings.push(t('transferArchiveSkippedIncomplete'));
    } else {
      try {
        const current = await getNativeConversation(sourceId);
        sourceArchived = getKnownArchiveState(current);
        if (!sourceArchived) {
          const status = getConversationStatus(current, Date.now(), sourceId);
          if (status.isSubagent) throw new Error(t('transferBlockedSubagent'));
          requireIdle(status, 'archive');
          try {
            await updateNativeAnnotations(sourceId, { archived: true });
            sourceArchived = true;
            invalidateCount();
          } finally {
            invalidateSnapshots();
          }
        }
      } catch (err) {
        result.warnings.push(t('transferArchiveSkippedRunning', shortHostError(err)));
      }
    }
  }
  return {
    ...result, sourceId, sourceArchived,
    inherited: {
      tags: tags.length > 0 && annotationsSaved, pinStar: inheritPinStar && annotationsSaved,
      group: Boolean(annotations.conversationGroupId && annotationsSaved), localNote: noteSaved,
    },
  };
}));

registerApi('/api/storage-health', async ({ force }) => storageHealth.scan({
  force: force === true, locale: getRequestLanguage(),
  loadConversations: async () => (await loadConversationData(undefined, { resolveForkOrigin: false })).items,
}));

function setSavedTags(store, tags) {
  const next = normalizeTags(tags);
  if (next.length) store.savedTags = next;
  else delete store.savedTags;
}

function tagInventory(items, savedTags = []) {
  const tags = new Map();
  let taggedCount = 0;
  let totalCount = 0;
  let conflictSessions = 0;
  for (const conversation of items) {
    if (conversation.trashedAt !== null) continue;
    totalCount++;
    if (conversation.tagConflict) conflictSessions++;
    if (conversation.tags.length) taggedCount++;
    for (const name of conversation.tags) {
      if (!tags.has(name)) tags.set(name, {
        name, totalCount: 0, activeCount: 0, archivedCount: 0, starredCount: 0, conflictCount: 0, lastModifiedMs: 0,
      });
      const tag = tags.get(name);
      tag.totalCount++;
      tag[conversation.archived ? 'archivedCount' : 'activeCount']++;
      if (conversation.starred) tag.starredCount++;
      if (conversation.tagConflict) tag.conflictCount++;
      tag.lastModifiedMs = Math.max(tag.lastModifiedMs, conversation.lastModifiedMs);
    }
  }
  for (const name of savedTags) {
    if (!tags.has(name)) tags.set(name, {
      name, totalCount: 0, activeCount: 0, archivedCount: 0, starredCount: 0, conflictCount: 0, lastModifiedMs: 0,
    });
  }
  return {
    summary: { totalTags: tags.size, taggedCount, untaggedCount: totalCount - taggedCount, totalCount, conflictSessions },
    tags: [...tags.values()],
  };
}

registerApi('/api/tags', async data => {
  const snapshot = await loadSnapshot(data, true);
  return { snapshotId: snapshot.id, ...tagInventory(snapshot.items, snapshot.savedTags), warnings: snapshot.warnings };
});

function tagLabel(value) {
  const tag = typeof value === 'string' ? value.trim().replace(/^#+/u, '').trim() : '';
  if (!tag) throw new Error(t('invalidTagName'));
  return tag;
}

function removeSynchronizedTagOverride(store, id, previous) {
  if (!previous?.tags) return;
  const entry = { ...previous };
  delete entry.tags;
  if (Object.keys(entry).length) store.conversations[id] = entry;
  else delete store.conversations[id];
  try {
    writeMetaStore(store);
  } catch (err) {
    store.conversations[id] = previous;
    throw err;
  }
}

async function relocateTag(oldTag, newTag) {
  const store = readMetaStore();
  const saved = getSavedTags(store);
  const snapshot = await loadSnapshot({}, false);
  const candidates = snapshot.items.filter(item => item.trashedAt === null && item.tags.includes(oldTag));
  const merged = Boolean(newTag && (snapshot.items.some(item => item.trashedAt === null && item.tags.includes(newTag)) || saved.includes(newTag)));
  const result = { ok: true, succeeded: [], unchanged: [], skipped: [], failed: [] };
  const outcomes = await mapConcurrent(candidates, NATIVE_BATCH_CONCURRENCY, async ({ id }) => {
    try {
      const native = await getNativeConversation(id);
      const nativeTags = verifyConversationTags(native, id);
      const status = getConversationStatus(native);
      const previous = store.conversations[id];
      if (status.isSubagent || (previous?.trash && (status.archived || previous.trash.phase))) {
        return { type: 'skipped', id, code: 'tag_unavailable', error: t('tagSessionUnavailable') };
      }
      if (previous?.tags && !sameTags(normalizeTags(previous.tags), nativeTags)) {
        return { type: 'skipped', id, code: 'tag_conflict', error: t('tagConflictSkipped') };
      }
      if (!nativeTags.includes(oldTag)) {
        return { type: 'unchanged', id };
      }
      const next = normalizeTags(nativeTags.map(tag => tag === oldTag ? newTag : tag));
      if (next.length > 20) throw new Error(t('tagLimitExceeded'));
      let updateError;
      let reply;
      try {
        reply = await updateNativeAnnotations(id, { tags: next });
      } catch (err) {
        updateError = err;
      }
      try {
        if (!sameTags(await verifyTagUpdate(id, next, reply), next)) throw updateError ?? new Error(t('unconfirmedTags'));
        removeSynchronizedTagOverride(store, id, previous);
      } finally {
        invalidateSnapshots();
      }
      return { type: 'succeeded', id };
    } catch (err) {
      return { type: 'failed', id, error: err.message };
    }
  });
  for (const { type, id, ...details } of outcomes) {
    result[type].push(type === 'failed' || type === 'skipped' ? { id, ...details } : id);
  }
  result.ok = result.skipped.length === 0 && result.failed.length === 0;
  if (saved.includes(oldTag)) {
    let nextSaved = saved;
    if (newTag) {
      if (result.ok) nextSaved = saved.map(tag => tag === oldTag ? newTag : tag);
      else if (result.succeeded.length > 0) nextSaved = [...saved, newTag];
    } else if (result.ok) {
      nextSaved = saved.filter(tag => tag !== oldTag);
    }
    if (!sameTags(normalizeTags(nextSaved), saved)) {
      setSavedTags(store, nextSaved);
      try {
        writeMetaStore(store);
        invalidateSnapshots();
      } catch (err) {
        setSavedTags(store, saved);
        if (candidates.length === 0) throw err;
        result.failed.push({ id: 'savedTags', code: 'meta_write_failed', error: err.message });
        result.ok = false;
      }
    }
  }
  return newTag ? { ...result, oldTag, newTag, merged } : { ...result, tag: oldTag };
}

registerApi('/api/tags/create', serializeMutation(async data => {
  const tag = tagLabel(data.tag);
  if ([...tag].length > 64) throw new Error(t('invalidTagLength'));
  const store = readMetaStore();
  const saved = getSavedTags(store);
  const snapshot = await loadSnapshot({}, false);
  const inUse = snapshot.items.some(item => item.trashedAt === null && item.tags.includes(tag));
  const alreadySaved = saved.includes(tag);
  const alreadyExisted = alreadySaved || inUse;
  if (!alreadySaved) {
    setSavedTags(store, [...saved, tag]);
    writeMetaStore(store);
    invalidateSnapshots();
  }
  return { ok: true, tag, created: !alreadyExisted, alreadyExisted };
}));

registerApi('/api/tags/rename', serializeMutation(async data => {
  const oldTag = tagLabel(data.oldTag);
  const newTag = tagLabel(data.newTag);
  if (oldTag === newTag || [...newTag].length > 64) throw new Error(t('invalidTagRename'));
  return relocateTag(oldTag, newTag);
}));

registerApi('/api/tags/delete', serializeMutation(data => relocateTag(tagLabel(data.tag), null)));

registerApi('/api/meta/update', serializeMutation(async (data) => {
  const id = String(data.conversationId || '').trim();
  if (!id) throw new Error(t('missingConversationId'));
  const resolution = data.tagResolution;
  if (resolution !== undefined && !['native', 'local'].includes(resolution)) throw new Error(t('invalidTagResolution'));
  if (data.tags !== undefined && (!Array.isArray(data.tags) || data.tags.some(tag => typeof tag !== 'string'))) {
    throw new Error(t('invalidTags'));
  }
  const managesTags = Array.isArray(data.tags) || resolution !== undefined;
  const writesNote = typeof data.note === 'string';
  const needsWritableStore = managesTags || writesNote;
  const { store, warnings } = needsWritableStore ? { store: readMetaStore(), warnings: [] } : readMetaForDisplay();
  const prev = store.conversations[id] || {};
  const next = { ...prev };
  const nativeAnn = {};
  let nativeTags;
  let updateReply;
  if (typeof data.title === 'string' && data.title.trim()) nativeAnn.title = data.title.trim().slice(0, 160);
  if (typeof data.starred === 'boolean') nativeAnn.starred = data.starred;
  if (typeof data.pinned === 'boolean') nativeAnn.pinned = data.pinned;

  if (resolution === 'native') {
    nativeTags = await verifiedNativeTags(id);
  } else if (resolution === 'local') {
    if (!Array.isArray(prev.tags)) throw new Error(t('missingLocalTags'));
    nativeAnn.tags = normalizeTags(prev.tags);
  } else if (Array.isArray(data.tags)) {
    if (Array.isArray(prev.tags)) {
      const currentNative = await verifiedNativeTags(id);
      if (!sameTags(normalizeTags(prev.tags), currentNative)) {
        throw new Error(t('tagConflictSkipped'));
      }
    }
    nativeAnn.tags = normalizeTags(data.tags).slice(0, 20);
  }
  if (typeof data.archived === 'boolean') {
    const current = await getNativeConversation(id);
    if (prev.trash) {
      if (prev.trash.phase || getKnownArchiveState(current)) throw new Error(t('restoreFromTrash'));
      delete next.trash;
    }
    if (getKnownArchiveState(current) !== data.archived) {
      if (data.archived) requireIdle(getConversationStatus(current), 'archive');
      nativeAnn.archived = data.archived;
    }
  }
  if (Object.keys(nativeAnn).length) {
    try {
      updateReply = await updateNativeAnnotations(id, nativeAnn);
    } finally {
      invalidateSnapshots();
    }
    if (Object.hasOwn(nativeAnn, 'archived')) invalidateCount();
  }
  if (Object.hasOwn(nativeAnn, 'tags')) {
    nativeTags = await verifyTagUpdate(id, nativeAnn.tags, updateReply);
    if (!sameTags(nativeTags, nativeAnn.tags)) throw new Error(t('unconfirmedTags'));
  }
  if (managesTags) delete next.tags;
  if (writesNote) {
    next.note = data.note.trim().slice(0, 500);
    if (!next.note) delete next.note;
  }
  if (JSON.stringify(next) !== JSON.stringify(prev)) {
    const writable = needsWritableStore ? store : copyMetaStore(store);
    if (Object.keys(next).length) writable.conversations[id] = next;
    else delete writable.conversations[id];
    writeMetaStore(writable);
    invalidateSnapshots();
  }
  return {
    ok: true, conversationId: id, annotations: nativeAnn,
    meta: {
      tags: nativeTags ?? next.tags ?? [],
      ...(nativeTags === undefined ? {} : { nativeTags, tagConflict: false }),
      note: next.note || '',
    },
    warnings,
  };
}));

function trashIds(data) {
  const ids = data.conversationIds ?? [data.conversationId];
  if (!Array.isArray(ids) || !ids.length || ids.some(id => typeof id !== 'string' || !id.trim())) {
    throw new Error(t('missingConversationId'));
  }
  return [...new Set(ids.map(id => id.trim()))];
}

function invalidateTrashViews() {
  invalidateSnapshots();
  invalidateCount();
}

function saveTrash(store, id, trash) {
  const entry = { ...store.conversations[id] };
  if (trash) entry.trash = trash;
  else delete entry.trash;
  if (Object.keys(entry).length) store.conversations[id] = entry;
  else delete store.conversations[id];
  writeMetaStore(store);
  invalidateTrashViews();
}

function trashFailure(code, key, detail) {
  const reason = t(key);
  return Object.assign(new Error(detail ? reason + ' (' + detail + ')' : reason), { code });
}

async function checkedTrashConversation(id, requireIdentity = false) {
  const current = await getNativeConversation(id);
  const status = getConversationStatus(current);
  const metadata = current.metadata;
  if (requireIdentity && (current.id !== id || !isRecord(metadata) || !isRecord(current.annotations) ||
      (metadata.parentConversationId !== undefined && typeof metadata.parentConversationId !== 'string'))) {
    throw new Error(t('unknownConversation'));
  }
  if (status.isSubagent) throw trashFailure('subagent', 'deleteSubagent');
  requireIdle(status, 'delete');
  return getKnownArchiveState(current);
}

async function restoreTrashed(id) {
  const store = readMetaStore();
  const entry = store.conversations[id];
  if (!inTrash(entry)) throw trashFailure('not_in_trash', 'notInTrash');
  const archived = await checkedTrashConversation(id);
  const { trashedAt, previousArchived } = entry.trash;
  if (archived !== previousArchived) {
    saveTrash(store, id, { trashedAt, previousArchived, phase: 'restoring' });
    await updateNativeAnnotations(id, { archived: previousArchived });
  }
  saveTrash(store, id, null);
}

async function moveToTrash(id, archivedOnly) {
  const store = readMetaStore();
  const entry = store.conversations[id];
  if (inTrash(entry)) {
    if (entry.trash.phase === 'restoring') throw trashFailure('restore_pending', 'restoreFromTrash');
    const stillArchived = await checkedTrashConversation(id);
    if (stillArchived) return;
    if (archivedOnly) throw trashFailure('not_archived', 'deleteArchivedOnly');
    saveTrash(store, id, { previousArchived: false, trashedAt: Date.now(), phase: 'moving' });
    await updateNativeAnnotations(id, { archived: true });
    saveTrash(store, id, { previousArchived: false, trashedAt: Date.now() });
    return;
  }
  const archived = await checkedTrashConversation(id);
  if (archivedOnly && !archived) throw trashFailure('not_archived', 'deleteArchivedOnly');
  const previousArchived = entry?.trash?.previousArchived ?? archived;
  if (!archived) {
    saveTrash(store, id, { previousArchived, trashedAt: Date.now(), phase: 'moving' });
    await updateNativeAnnotations(id, { archived: true });
  }
  saveTrash(store, id, { previousArchived, trashedAt: Date.now() });
}

async function purgeTrashed(id, warnings) {
  const store = readMetaStore();
  const trash = store.conversations[id]?.trash;
  if (!trash || trash.phase !== undefined) throw trashFailure('not_in_trash', 'notInTrash');

  let present = true;
  try {
    if (!await checkedTrashConversation(id, true)) throw trashFailure('not_archived', 'deleteArchivedOnly');
  } catch (err) {
    if (!err.notFound) throw err;
    present = false;
  }

  const wasPresent = present;
  if (wasPresent) {
    let writeError;
    try {
      await callConversationService('DeleteConversation', { conversationId: id });
    } catch (err) {
      writeError = err;
    }
    invalidateTrashViews();
    try {
      const current = await getNativeConversation(id);
      if (!completeNativeIdentity(current, id)) throw new Error(t('unknownConversation'));
    } catch (err) {
      if (!err.notFound) throw trashFailure('unknown_outcome', 'deleteUnknown', err.message);
      if (writeError) warnings.push(t('deleteRecovered', id, writeError.message));
      present = false;
    }
    if (present) throw trashFailure('delete_failed', 'deleteRemains', writeError?.message);
  }

  delete store.conversations[id];
  writeMetaStore(store);
  readingIndices.delete(id);
  try { if (positions.get(id).position) positions.clear(id); }
  catch { warnings.push(t('readingFailed')); }
  invalidateTrashViews();
  return wasPresent;
}

async function applyTrashOperations(ids, operation) {
  const result = { ok: true, succeeded: [], failed: [], warnings: [] };
  for (const id of ids) {
    try {
      await operation(id, result.warnings);
      result.succeeded.push(id);
    } catch (err) {
      result.failed.push({ id, error: err.message, code: err.code || (err.notFound ? 'already_gone' : 'operation_failed') });
    }
  }
  result.ok = result.failed.length === 0;
  return result;
}

registerApi('/api/trash', serializeMutation(data => applyTrashOperations(trashIds(data), id => moveToTrash(id, false))));
registerApi('/api/restore-trash', serializeMutation(data => applyTrashOperations(trashIds(data), restoreTrashed)));
registerApi('/api/purge-trash', serializeMutation(data => applyTrashOperations(trashIds(data), purgeTrashed)));

// Keep old entry points reversible when a panel from an earlier version is still open.
registerApi('/api/delete-batch', serializeMutation(async data => {
  const result = await applyTrashOperations(trashIds(data), id => moveToTrash(id, true));
  return { ...result, deleted: result.succeeded, skipped: [], failed: result.failed.map(issue => ({ ...issue, reason: issue.error })) };
}));

registerApi('/api/delete', serializeMutation(async data => {
  const [id] = trashIds({ conversationId: data.conversationId });
  await moveToTrash(id, false);
  return { ok: true, deletedId: id, warnings: [] };
}));

async function reconcileTrashMove(id) {
  const store = readMetaStore();
  const { previousArchived } = store.conversations[id].trash;
  const archived = await checkedTrashConversation(id);
  const trash = archived ? { previousArchived, trashedAt: Date.now() } : null;
  saveTrash(store, id, trash);
}

export function sweepTrash(now = Date.now()) {
  return enqueueTrashSweep({ now });
}

const enqueueTrashSweep = serializeMutation(async ({ now, maxExpiredCount, expectedRetentionDays }) => {
  const { conversations } = readMetaStore();
  const retention = getTrashRetentionMs();
  if ((expectedRetentionDays !== undefined && retention !== expectedRetentionDays * DAY_MS) ||
      (maxExpiredCount !== undefined &&
        Object.values(conversations).filter(({ trash }) => isDue(trash, retention, now)).length > maxExpiredCount)) {
    throw new Error(t('trashSweepChanged'));
  }
  const pending = Object.entries(conversations).filter(([, entry]) => entry.trash?.phase);
  const settled = await applyTrashOperations(pending.map(([id]) => id), async id => {
    try {
      if (conversations[id].trash.phase === 'moving') await reconcileTrashMove(id);
      else await restoreTrashed(id);
    } catch (err) {
      if (!err.notFound) throw err;
      saveTrash(readMetaStore(), id, null);
    }
  });
  const latestStore = readMetaStore();
  const expired = Object.entries(latestStore.conversations).filter(([, { trash }]) => isDue(trash, retention, now));
  const skipped = [];
  const purged = await applyTrashOperations(expired.map(([id]) => id), async (id, warnings) => {
    try {
      if (!await purgeTrashed(id, warnings)) skipped.push({ id, code: 'already_gone', error: t('alreadyGone') });
    } catch (err) {
      if (err.code === 'not_archived') {
        saveTrash(readMetaStore(), id, null);
        skipped.push({ id, code: err.code, error: err.message });
        return;
      }
      if (['running', 'unknown_state', 'subagent'].includes(err.code)) {
        skipped.push({ id, code: err.code, error: err.message });
        return;
      }
      throw err;
    }
  });
  const skippedIds = new Set(skipped.map(item => item.id));
  purged.succeeded = purged.succeeded.filter(id => !skippedIds.has(id));
  return { settled, purged, skipped };
});

registerApi('/api/sweep-trash', async data => {
  const { maxExpiredCount, expectedRetentionDays } = data;
  if ((maxExpiredCount !== undefined && (!Number.isSafeInteger(maxExpiredCount) || maxExpiredCount < 0)) ||
      (expectedRetentionDays !== undefined && !validRetention(expectedRetentionDays))) {
    throw new Error(t('trashSweepChanged'));
  }
  const { settled, purged, skipped } = await enqueueTrashSweep({ now: Date.now(), maxExpiredCount, expectedRetentionDays });
  return {
    ok: settled.ok && purged.ok,
    purged: purged.succeeded, skipped, failed: [...settled.failed, ...purged.failed],
    warnings: [...settled.warnings, ...purged.warnings],
    trashSummary: summarizeTrash(getTrashRetentionMs()),
  };
});

function scheduleTrashSweep() {
  runWithLocale(getSidebarLanguage(), async () => sweepTrash())
    .catch(err => console.warn('[archive-manager] ' + err.message))
    .finally(() => setTimeout(scheduleTrashSweep, TRASH_SWEEP_INTERVAL_MS).unref());
}

function exportOptions(data) {
  const preferences = readPreferencesOrDefault();
  for (const key of ['redactSecrets', 'includeFrontmatter', 'includeActivity']) {
    if (Object.hasOwn(data, key) && typeof data[key] !== 'boolean') throw new Error(t('invalidExportOptions'));
  }
  return {
    preferences, t,
    redactSecrets: data.redactSecrets ?? (preferences.exportRedactSecrets === true),
    includeFrontmatter: data.includeFrontmatter ?? (preferences.exportFrontmatter === true),
    includeActivity: data.includeActivity ?? (preferences.exportIncludeActivity === true),
  };
}

async function exportSelection(data, save) {
  validateSelection(data, EXPORT_BATCH_LIMIT, t);
  const options = { ...exportOptions(data), includeNotes:data.includeNotes === true };
  const unavailable = group => ({
    skipped: group.locators?.length ?? new Set(group.bookmarkIds).size, reason:t('exportBatchUnavailable'),
  });
  const results = await mapConcurrent(data.groups, NATIVE_BATCH_CONCURRENCY, async group => {
    const id = group.conversationId;
    try {
      const {item,store} = await checkedMessageSession(id);
      const preview = loadTranscript(id, [], options.includeActivity,
        options.includeActivity ? activityWorkspaceRoot(item.projectId) : null, true);
      if (!hasTranscript(preview)) return unavailable(group);
      const records = bookmarkList(store.conversations[id]);
      const selected = resolveSelection(preview.messages,records,group,data.wholeTurns);
      const {title,projectLabel,archived} = item;
      return { ...selected, id, title, projectLabel, archived, reason:t('excerptMissing'),
        records:group.bookmarkIds ? JSON.stringify(records) : null };
    } catch { return unavailable(group); }
  });
  // A different conversation may have entered Trash while we awaited the native service.
  const latest = readMetaStore({writable:false});
  const entries = [], failed = [];
  for (const [i,group] of data.groups.entries()) {
    const meta = latest.conversations[group.conversationId];
    let result = results[i];
    if (meta?.trash || (result.records && JSON.stringify(bookmarkList(meta)) !== result.records)) result = unavailable(group);
    const {records,reason,skipped,...entry} = result;
    if (skipped) failed.push({group:i, count:skipped, reason});
    if (entry.messages?.length) entries.push(entry);
  }
  const {exportDir,userDisplayName,assistantDisplayName} = options.preferences;
  const token = createHash('sha256').update(JSON.stringify([data.title,data.groups,entries,failed,
    options.redactSecrets,options.includeFrontmatter,options.includeActivity,options.includeNotes,
    Boolean(data.wholeTurns),exportDir,userDisplayName,assistantDisplayName,getRequestLanguage()])).digest('hex');
  const review = {token, failed, skipped:failed.reduce((sum,x)=>sum+x.count,0),conversationCount:entries.length,
    messageCount:entries.reduce((sum,x)=>sum+x.messages.length,0),
    bookmarkCount:entries.reduce((sum,x)=>sum+x.bookmarkCount,0),exportDir:exportDir || DEFAULT_EXPORT_DIR};
  if (!save) return review;
  if (!entries.length || data.token !== token) return { ...review, changed:true, message:t('selectionChanged') };
  const markdown = buildSelectionMarkdown(entries,data.title,options);
  try {
    return { ok:true, ...saveSelectionMarkdown(review.exportDir,data.title,markdown,options.redactSecrets) };
  } catch (err) { throw new Error(t('exportBatchWriteFailed'),{cause:err}); }
}
registerApi('/api/export-selection/preview', data => exportSelection(data,false));
registerApi('/api/export-selection', data => exportSelection(data,true));

registerApi('/api/export', async (data) => {
  const id = String(data.conversationId || '').trim();
  if (!id) throw new Error(t('missingConversationId'));
  const options = exportOptions(data);
  const previewData = await loadConversationPreview(id, { includeActivity: options.includeActivity, resolveForkOrigin: false });
  const markdown = buildMarkdownExport(previewData, options);
  const title = options.redactSecrets ? redactSensitiveText(previewData.title) : previewData.title;
  const filenameId = options.redactSecrets ? redactSensitiveText(id) : id;
  const dateTag = new Date().toISOString().slice(0, 10);
  const stem = `${dateTag}_${sanitizeFilename(title)}_${sanitizeFilename(filenameId.slice(0, 8))}`;

  if (data.saveToDisk) {
    return { ok: true, ...saveMarkdownSnapshot(stem, markdown) };
  }
  return { ok: true, filename: `${stem}.md`, markdown };
});

registerApi('/api/export-batch', async data => {
  const options = exportOptions(data);
  let ids;
  let label = '';
  const warnings = [];
  if (Object.hasOwn(data, 'conversationIds')) {
    if (!Array.isArray(data.conversationIds) || !data.conversationIds.length ||
        data.conversationIds.some(id => typeof id !== 'string' || !isSafeConversationId(id.trim()))) {
      throw new Error(t('invalidBatchExportSelection'));
    }
    ids = [...new Set(data.conversationIds.map(id => id.trim()))];
    if (ids.length > EXPORT_BATCH_LIMIT) throw new Error(t('exportBatchLimit', EXPORT_BATCH_LIMIT));
  } else {
    if (typeof data.tag !== 'string' || !data.tag.trim()) throw new Error(t('invalidBatchExportSelection'));
    label = data.tag.trim();
    const snapshot = await loadSnapshot({}, false);
    ids = snapshot.items.filter(item => item.trashedAt == null && item.tags.includes(label))
      .sort((a, b) => b.lastModifiedMs - a.lastModifiedMs || compareId(a.id, b.id)).map(item => item.id);
    if (ids.length > EXPORT_BATCH_LIMIT) warnings.push(t('exportBatchTruncated', EXPORT_BATCH_LIMIT, ids.length));
  }
  const totalRequested = ids.length;
  if (!totalRequested) {
    return { ok: false, batchDir: null, indexPath: null, totalRequested, exportedCount: 0, failed: [], files: [],
      warnings: [t('exportBatchNoMatches')] };
  }
  const store = readMetaStore({ writable: false });
  const outcomes = await mapConcurrent(ids.slice(0, EXPORT_BATCH_LIMIT), NATIVE_BATCH_CONCURRENCY, async id => {
    try {
      const previewData = await loadConversationPreview(id, { includeActivity: options.includeActivity, resolveForkOrigin: false });
      if (previewData.trashedAt != null || store.conversations[id]?.trash || previewData.isSubagent) {
        return { failed: { id, error: t('exportBatchUnavailable') } };
      }
      const { title, projectLabel, lastModified } = previewData;
      return { entry: { previewData: { id, title, projectLabel, lastModified }, markdown: buildMarkdownExport(previewData, options) } };
    } catch {
      return { failed: { id, error: t('exportBatchLoadFailed') } };
    }
  });
  try {
    const result = saveBatchMarkdownExport({
      exportDir: options.preferences.exportDir || DEFAULT_EXPORT_DIR, label, ...options,
      entries: outcomes.flatMap(outcome => outcome.entry ? [outcome.entry] : []),
      failed: outcomes.flatMap(outcome => outcome.failed ? [outcome.failed] : []),
    });
    return { ...result, totalRequested, warnings };
  } catch (err) {
    throw new Error(t('exportBatchWriteFailed'), { cause: err });
  }
});

async function openInSystemExplorer(target, isFile) {
  if (process.platform === 'win32') {
    // Explorer parses the comma as a switch separator. Quote only the path.
    const args = [isFile ? `/select,"${target}"` : `"${target}"`];
    try {
      await execFileAsync('explorer.exe', args, { windowsVerbatimArguments: true, windowsHide: true, timeout: 15000 });
    } catch (err) {
      if (err.code !== 1) throw err;
    }
  } else if (process.platform === 'darwin') {
    await execFileAsync('open', isFile ? ['-R', target] : [target], { timeout: 15000 });
  } else {
    await execFileAsync('xdg-open', [isFile ? dirname(target) : target], { timeout: 15000 });
  }
}

registerApi('/api/reveal-file', async data => {
  const target = data.path ? resolve(String(data.path)) : getExportDir();
  if (!data.path) mkdirSync(target, { recursive: true });
  if (!existsSync(target)) throw new Error(t('pathNotFound', target));
  await openInSystemExplorer(target, Boolean(data.path && data.isFile));
  return { ok: true, path: target };
});

function isLocalDirectory(path) {
  try { return lstatSync(path).isDirectory(); } catch { return false; }
}

registerApi('/api/reveal-logs', async ({ conversationId }) => {
  if (!isSafeConversationId(conversationId)) throw new Error(t('invalidLogConversation'));
  const directory = join(BRAIN_DIR, conversationId);
  if (!isLocalDirectory(AGY_DIR) || !isLocalDirectory(BRAIN_DIR) || !isLocalDirectory(directory)) {
    throw new Error(t('rawLogDirectoryMissing'));
  }
  const generated = join(directory, '.system_generated');
  const logs = join(generated, 'logs');
  const target = isLocalDirectory(generated) && isLocalDirectory(logs) ? logs : directory;
  await openInSystemExplorer(target, false);
  return { ok: true, path: target };
});

function checkedStorageLocation(root, segments, isFile) {
  let target = root;
  try {
    for (const segment of segments.slice(0, -1)) {
      target = join(target, segment);
      if (!lstatSync(target).isDirectory()) return null;
    }
    target = join(target, segments.at(-1));
    const info = lstatSync(target);
    if (isFile ? !info.isFile() : !info.isDirectory()) return null;
    const canonical = realpathSync(target);
    return relative(target, canonical) === '' ? canonical : null;
  } catch {
    return null;
  }
}

registerApi('/api/reveal-storage', async ({ conversationId }) => {
  if (!isSafeConversationId(conversationId)) throw new Error(t('invalidLogConversation'));
  const configuredRoot = await resolveStorageRoot(AGY_DIR);
  let root;
  try { if (configuredRoot && isLocalDirectory(configuredRoot)) root = realpathSync(configuredRoot); } catch {}
  if (!root || !isLocalDirectory(configuredRoot)) throw new Error(t('storageLocationMissing'));

  const candidates = [
    { segments: ['brain', conversationId, '.system_generated', 'logs'], isFile: false },
    { segments: ['brain', conversationId], isFile: false },
    { segments: ['conversations', conversationId + '.db'], isFile: true },
    { segments: ['conversations', conversationId + '.pb'], isFile: true },
    { segments: ['annotations', conversationId + '.pbtxt'], isFile: true },
  ];
  for (const { segments, isFile } of candidates) {
    const path = checkedStorageLocation(root, segments, isFile);
    if (!path) continue;
    await openInSystemExplorer(path, isFile);
    return { ok: true, path };
  }
  throw new Error(t('storageLocationMissing'));
});

const windowsDirectoryDialog = `
  $ErrorActionPreference = 'Stop'
  [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
  Add-Type -AssemblyName System.Windows.Forms
  $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
  try {
    if ([IO.Directory]::Exists($env:AGY_EXPORT_PICKER_START)) { $dialog.SelectedPath = $env:AGY_EXPORT_PICKER_START }
    if ($dialog.ShowDialog() -eq [Windows.Forms.DialogResult]::OK) { [Console]::WriteLine($dialog.SelectedPath) }
  } finally {
    $dialog.Dispose()
  }
`;

function directoryPickers() {
  if (process.platform === 'win32') return [['powershell.exe', [
    '-NoProfile', '-NonInteractive', '-STA', '-Command', windowsDirectoryDialog,
  ], { windowsHide: false, env: { ...process.env, AGY_EXPORT_PICKER_START: getExportDir() } }]];
  if (process.platform === 'darwin') return [['osascript', [
    '-e', 'try', '-e', 'POSIX path of (choose folder)', '-e', 'on error number -128',
    '-e', 'return ""', '-e', 'end try',
  ]]];
  if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) return [];
  return [['zenity', ['--file-selection', '--directory']], ['kdialog', ['--getexistingdirectory']]];
}

registerApi('/api/pick-directory', async () => {
  for (const [file, args, options] of directoryPickers()) {
    try {
      const { stdout } = await execFileAsync(file, args, { ...options, timeout: 180000 });
      const path = stdout.replace(/\r?\n$/u, '');
      if (!path) return { cancelled: true };
      if (validExportPath(path)) return { path };
    } catch (err) {
      if ((file === 'zenity' || file === 'kdialog') && err.code === 1 && !err.stderr?.trim()) return { cancelled: true };
    }
  }
  return { unavailable: true, error: t('directoryPickerUnavailable') };
});

const pluginUpdater = createPluginUpdater({
  pluginRoot: PLUGIN_ROOT,
  dataDir: DATA_DIR,
  getUpdateMode: () => readPreferencesOrDefault().pluginUpdateMode ?? 'manual',
  getSubscribePrerelease: () => readPreferencesOrDefault().subscribePrerelease === true,
  t,
  onRestart: () => {
    setTimeout(async () => {
      try { await cleanupSidebar(); } catch {}
      process.exit(0);
    }, 350).unref?.();
  },
});

registerApi('/api/update-status', async (data) => {
  if (data.check) return pluginUpdater.checkForUpdate({ force: false });
  return pluginUpdater.getStatus();
});

registerApi('/api/check-update', async () => pluginUpdater.checkForUpdate({ force: true }));
// The updater serializes installs itself. Preferences must be able to revoke a pending download.
registerApi('/api/apply-update', async ({ channel, version, confirmed }) =>
  pluginUpdater.applyUpdate({ isAuto: false, channel, version, confirmed }));

app.run();

function getSidebarLanguage() {
  try {
    return readPreferences().language || DEFAULT_LANGUAGE;
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

let nativeProjectOrder = [];
function updateNativeProjectOrder(order) {
  if (JSON.stringify(order) === JSON.stringify(nativeProjectOrder)) return;
  nativeProjectOrder = order;
  invalidateSnapshots();
}

const { cleanup: cleanupSidebar, invalidateCount } =
  startSidebarInjector(getArchivedCount, getSidebarLanguage, updateNativeProjectOrder);
scheduleTrashSweep();

if (process.env.ANTIGRAVITY_LS_ADDRESS) {
  const runBackgroundUpdateCheck = () => {
    const preferences = readPreferencesOrDefault();
    if ((preferences.pluginUpdateMode ?? 'manual') === 'off') return;
    void runWithLocale(preferences.language, () => pluginUpdater.checkForUpdate({ force: false })).catch(() => {});
  };
  setTimeout(runBackgroundUpdateCheck, 60_000).unref?.();
  setInterval(runBackgroundUpdateCheck, 6 * 60 * 60 * 1000).unref?.();
}

process.on('SIGTERM', async () => {
  closeSummaryDb();
  await cleanupSidebar();
  process.exit(0);
});
process.on('SIGINT', async () => {
  closeSummaryDb();
  await cleanupSidebar();
  process.exit(0);
});
