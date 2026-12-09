import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { classifyConversationSummary, isHiddenAuxiliarySession, MAX_SUMMARY_BYTES, readIndexedRelationship } from './summary-relations.mjs';
import { pathToFileURL } from 'node:url';
import { resolveDataDir } from './context-guard.mjs';
import { inspectHandoffSnapshot, redactSensitiveText } from './session-handoff.mjs';
import { createTranslator, DEFAULT_LANGUAGE, resolveLanguage } from './server-locale.mjs';
import { getVisibleTranscriptMessage, isSafeConversationId, readTranscriptPrefix, readTranscriptTail } from './transcript-tail.mjs';

const DAY = 86_400_000;
const READ_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
const LIST_PATH = '/product.v1.ConversationService/ListConversations';
const GET_PATH = '/product.v1.ConversationService/GetConversation';
const OUTSIDE_PROJECT = 'outside-of-project';
const SUMMARY_COLUMNS = [
  'conversation_id', 'title', 'preview', 'step_count', 'last_modified_time', 'workspace_uris',
  'project_id', 'parent_conversation_id', 'nesting_depth', 'archived',
];
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const string = value => typeof value === 'string' ? value.trim() : '';
const tagsOf = values => [...new Set((Array.isArray(values) ? values : []).map(string).filter(Boolean))];
const integer = value => Number.isSafeInteger(value) && value >= 0;
const unavailable = () => new Error('Conversation unavailable in the visible history.');

function safeText(value) {
  const withoutUriCredentials = string(value).replace(/(\b[a-z][a-z\d+.-]*:\/\/)([^\s/?#<>\\]+)/giu, (match, scheme, authority) => {
    const separator = authority.lastIndexOf('@');
    return separator < 0 ? match : `${scheme}[REDACTED]@${authority.slice(separator + 1)}`;
  });
  return string(redactSensitiveText(withoutUriCredentials));
}

export function resolveHistoryDataDir(env = process.env, home = homedir()) {
  function expanded(value) {
    return typeof value === 'string' && !/\$\{[^}]*\}/u.test(value) ? value : undefined;
  }
  return resolveDataDir({
    ARCHIVE_MANAGER_DATA_DIR: expanded(env.ARCHIVE_MANAGER_DATA_DIR),
    ANTIGRAVITY_EXECUTABLE_DATA_DIR: expanded(env.ANTIGRAVITY_EXECUTABLE_DATA_DIR),
  }, home);
}

// undefined means an absent file, null means its contents could not be verified.
function readJson(path, maxBytes = 256 * 1024) {
  let fd;
  let expected;
  try {
    expected = lstatSync(path, { bigint: true });
    if (!expected.isFile() || expected.size > BigInt(maxBytes)) return null;
    fd = openSync(path, READ_FLAGS);
    const opened = fstatSync(fd, { bigint: true });
    const sameRevision = stat => stat.isFile() && stat.dev === opened.dev && stat.ino === opened.ino &&
      stat.size === opened.size && stat.mtimeNs === opened.mtimeNs && stat.ctimeNs === opened.ctimeNs;
    if (!sameRevision(expected)) return null;
    const data = Buffer.alloc(Number(opened.size));
    for (let offset = 0; offset < data.length;) {
      const count = readSync(fd, data, offset, data.length - offset, offset);
      if (!count) return null;
      offset += count;
    }
    if (!sameRevision(lstatSync(path, { bigint: true }))) return null;
    const parsed = JSON.parse(data.toString('utf8'));
    return record(parsed) ? parsed : null;
  } catch (error) {
    return !expected && error.code === 'ENOENT' ? undefined : null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export function readHistoryPreferences(dataDir) {
  const file = readJson(join(dataDir, 'preferences.json'));
  return {
    aiHistoryMcpEnabled: file !== null && (file?.aiHistoryMcpEnabled === undefined || file.aiHistoryMcpEnabled === true),
    aiHistoryIncludeArchived: file !== null && (file?.aiHistoryIncludeArchived === undefined || file.aiHistoryIncludeArchived === true),
    language: resolveLanguage(file?.language ?? DEFAULT_LANGUAGE),
  };
}

function historyScope(dataDir, requestedArchive, allowedArchive) {
  const prefs = readHistoryPreferences(dataDir);
  if (!prefs.aiHistoryMcpEnabled) throw new Error('Archive Manager AI history is disabled or unavailable.');
  return {
    includeArchived: prefs.aiHistoryIncludeArchived && requestedArchive !== false && allowedArchive !== false,
    language: prefs.language,
  };
}

function readMeta(dataDir) {
  const file = readJson(join(dataDir, 'meta.json'), 16 * 1024 * 1024);
  if (file === undefined) return { conversations: {}, savedTags: [] };
  return record(file?.conversations) ? file : null;
}

function visibleInMeta(meta, id) {
  if (!meta) return false;
  if (!Object.hasOwn(meta.conversations, id)) return true;
  const entry = meta.conversations[id];
  // Hide both pending Trash transitions until they commit or roll back.
  return record(entry) && !Object.hasOwn(entry, 'trash');
}

function decode(value) {
  try { return decodeURIComponent(value); } catch { return value; }
}

function safeIdentifier(value) {
  const raw = safeText(value);
  const decoded = decode(raw);
  const safe = safeText(decoded);
  return safe === decoded ? raw : safe;
}

function normalizeUri(uri) {
  const normalized = decode(uri).replace(/\/$/u, '');
  return process.platform === 'win32' && /^file:/iu.test(normalized) ? normalized.toLowerCase() : normalized;
}

function readProjects(dir) {
  const byId = new Map();
  const byUri = new Map();
  let files;
  try { files = readdirSync(dir, { withFileTypes: true }); } catch { return { byId, byUri }; }
  for (const file of files) {
    if (!file.isFile() || !file.name.endsWith('.json')) continue;
    const project = readJson(join(dir, file.name));
    if (!project || Object.hasOwn(project, 'sidecar')) continue;
    const id = string(project.id) || string(project.projectId) || file.name.slice(0, -5);
    const name = string(project.name) || string(project.displayName) || string(project.title);
    if (!id || !name || id === OUTSIDE_PROJECT) continue;
    const resources = Array.isArray(project.projectResources?.resources) ? project.projectResources.resources : [];
    const folders = new Set([project.folderUri, ...resources.map(resource => resource?.folderUri)]
      .map(string).filter(Boolean).map(normalizeUri));
    byId.set(id, { id, name, folders });
  }
  for (const project of byId.values()) {
    for (const uri of project.folders) byUri.set(uri, byUri.has(uri) ? null : project);
  }
  return { byId, byUri };
}

function loopbackAddress(address) {
  try {
    const url = new URL(/^https?:\/\//iu.test(address) ? address : `http://${address}`);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null;
    if (url.hostname === 'localhost') url.hostname = '127.0.0.1';
    return ['127.0.0.1', '[::1]'].includes(url.hostname) ? url.origin : null;
  } catch { return null; }
}

function discoverLiveHub(env, agyDir) {
  const address = loopbackAddress(string(env.ANTIGRAVITY_LS_ADDRESS));
  const token = string(env.ANTIGRAVITY_CSRF_TOKEN);
  if (address && token) return { address, token };

  const directory = join(agyDir, 'daemon');
  let files;
  try {
    files = readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
      if (!entry.isFile() || !/^hub_.*\.json$/u.test(entry.name)) return [];
      const path = join(directory, entry.name);
      try { return [{ path, mtime: lstatSync(path).mtimeMs }]; } catch { return []; }
    });
  } catch { return null; }
  for (const { path } of files.sort((a, b) => b.mtime - a.mtime)) {
    const hub = readJson(path, 32 * 1024);
    if (!hub || !integer(hub.pid) || hub.pid < 1 || hub.pid > 0x7fffffff || !string(hub.csrfToken)) continue;
    try { process.kill(hub.pid, 0); } catch { continue; }
    const validPort = value => integer(value) && value > 0 && value <= 65_535;
    if (validPort(hub.httpPort)) return { address: `http://127.0.0.1:${hub.httpPort}`, token: hub.csrfToken };
    if (validPort(hub.httpsPort)) return { address: `https://127.0.0.1:${hub.httpsPort}`, token: hub.csrfToken };
  }
  return null;
}

async function requestHub(hub, fetchImpl, path, body, signal) {
  const response = await fetchImpl(`${hub.address}${path}`, {
    method: 'POST', redirect: 'error', signal, body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', 'Connect-Protocol-Version': '1', 'x-antigravity-csrf-token': hub.token },
  });
  return response.ok ? response.json() : null;
}

async function loadNativeCatalog(hub, fetchImpl) {
  if (!hub) return null;
  const signal = AbortSignal.timeout(2500);
  const items = new Map();
  const tokens = new Set();
  let pageToken = '';
  try {
    do {
      const body = { pageSize: 100, includeArchived: true };
      if (pageToken) body.pageToken = pageToken;
      const page = await requestHub(hub, fetchImpl, LIST_PATH, body, signal);
      if (!record(page)) return null;
      const batch = page.conversations ?? [];
      if (!Array.isArray(batch)) return null;
      for (const row of batch) {
        if (!record(row) || !isSafeConversationId(row.id) || items.has(row.id)) return null;
        items.set(row.id, row);
      }
      pageToken = page.nextPageToken ?? '';
      if (typeof pageToken !== 'string' || tokens.has(pageToken)) return null;
      if (pageToken) tokens.add(pageToken);
    } while (pageToken && !signal.aborted && tokens.size < 1000);
    return pageToken ? null : items;
  } catch { return null; }
}

async function loadNativeSession(id, hub, fetchImpl) {
  if (!hub) return null;
  try {
    const response = await requestHub(hub, fetchImpl, GET_PATH, { conversationId: id }, AbortSignal.timeout(2500));
    const row = response?.conversation ?? response;
    if (!record(row) || (row.id !== undefined && row.id !== id) ||
        (row.id === undefined && !record(row.state) && !record(row.annotations))) return null;
    return row;
  } catch { return null; }
}

function indexBoolean(value) {
  if (value === 1 || value === '1') return true;
  if (value === 0 || value === '0') return false;
  return null;
}

function sessionRelation(id, live, summary) {
  const relation = classifyConversationSummary(live, id, summary?.relationship);
  const forkParentId = relation.isStandaloneFork ? relation.forkParentId : '';
  const depths = [live?.nestingDepth, live?.metadata?.nestingDepth, summary?.nesting_depth];
  const invalidDepth = depths.some(depth => depth != null && !integer(depth));
  const knownRoot = Boolean(forkParentId) || depths.includes(0) || record(live?.metadata) ||
    [live?.parentConversationId, summary?.parent_conversation_id].some(parent => typeof parent === 'string');
  return { forkParentId, visible: knownRoot && !invalidDepth && !isHiddenAuxiliarySession(relation) };
}

function readSummaryIndex(db, id) {
  const indexed = new Map();
  try {
    const schema = new Set(db.prepare('PRAGMA table_info(conversation_summaries)').all().map(col => col.name));
    if (!schema.has('conversation_id')) return indexed;
    const columns = [...SUMMARY_COLUMNS, 'source'].filter(col => schema.has(col));
    if (schema.has('raw_summary')) columns.push(`CASE WHEN length(raw_summary) <= ${MAX_SUMMARY_BYTES} THEN raw_summary END AS raw_summary`);
    const sql = `SELECT ${columns.join(', ')} FROM conversation_summaries`;
    const rows = id === undefined ? db.prepare(sql).iterate() : db.prepare(`${sql} WHERE conversation_id = ?`).iterate(id);
    for (const { raw_summary, ...row } of rows) {
      row.relationship = readIndexedRelationship({ ...row, raw_summary });
      indexed.set(row.conversation_id, row);
    }
    return indexed;
  } catch { return new Map(); }
}

function readFtsSchema(db) {
  try {
    const { sql } = db.prepare("SELECT sql FROM sqlite_schema WHERE name = 'conversations_fts'").get() ?? {};
    const names = new Set(db.prepare('PRAGMA table_info(conversations_fts)').all().map(col => col.name));
    if (!names.has('conversation_id')) return null;
    return { fts: /\bUSING\s+fts5\s*\(/iu.test(sql ?? ''), names };
  } catch { return null; }
}

function readArchivedIndex(db, fts, indexed, id) {
  const statuses = new Map();
  if (!fts?.names.has('archived')) return statuses;
  try {
    const sql = 'SELECT conversation_id, archived FROM conversations_fts';
    const rows = id === undefined ? db.prepare(sql).iterate() : db.prepare(`${sql} WHERE conversation_id = ?`).iterate(id);
    for (const row of rows) {
      if (!indexed.has(row.conversation_id)) continue;
      const status = indexBoolean(row.archived);
      const previous = statuses.get(row.conversation_id);
      statuses.set(row.conversation_id, previous === undefined || previous === status ? status : null);
    }
    return statuses;
  } catch { return new Map(); }
}

function indexArchiveState(summary, statuses, id) {
  const summaryState = indexBoolean(summary?.archived);
  if (!statuses.has(id)) return summaryState;
  const ftsState = statuses.get(id);
  return summaryState === null || summaryState === ftsState ? ftsState : null;
}

function archiveState(native, indexedStatus) {
  if (!native) return indexedStatus;
  if (native.annotations != null && !record(native.annotations)) return null;
  const status = native.annotations?.archived;
  // ListConversations uses an optional protobuf bool, defaulting to unarchived.
  return status === undefined || typeof status === 'boolean' ? status === true : null;
}

function workspaceOf(native, summary, projects, t) {
  const projectId = string(native?.metadata?.projectId) || string(summary?.project_id);
  let uri = '';
  try { uri = string(JSON.parse(summary?.workspace_uris)?.[0]); } catch {}
  const assigned = projectId && projectId !== OUTSIDE_PROJECT;
  const uriProject = uri ? projects.byUri.get(normalizeUri(uri)) : null;
  const project = assigned ? (projects.byId.get(projectId) ?? uriProject) : uriProject;
  const id = project?.id || (assigned ? projectId : '') || uri || 'unassigned';
  const key = project || assigned ? `project:${id}` : uri ? `workspace:${uri}` : id;
  const label = safeText(project?.name) || safeText(decode(safeIdentifier(uri)).split(/[\\/]/u).filter(Boolean).at(-1)) ||
    (assigned ? safeIdentifier(id) : t('unassignedProject'));
  return { projectLabel: label, projectId: safeIdentifier(id), projectKey: safeIdentifier(key), officialId: project?.id };
}

function toItem(id, native, summary, archived, meta, projects, t, forkParentId) {
  const annotation = native?.annotations;
  const timestamp = string(native?.state?.updateTime) || string(native?.metadata?.createTime) || string(summary?.last_modified_time);
  const ms = Date.parse(timestamp.includes('T') ? timestamp : timestamp.replace(' ', 'T'));
  const updatedAt = Number.isFinite(ms) ? safeText(timestamp) : '';
  const indexedTitle = string(summary?.title) || string(summary?.preview);
  const title = string(annotation?.title) || string(native?.state?.summary) || indexedTitle || t('untitled');
  const tags = meta?.tags ?? meta?.localTags;
  const nativeTags = [...tagsOf(annotation?.tags), ...tagsOf(native?.metadata?.tags)];
  return {
    id, title: safeText(title), ...workspaceOf(native, summary, projects, t), archived,
    ...(forkParentId ? { forkParentId: safeIdentifier(forkParentId) } : {}),
    pinned: annotation?.pinned === true, starred: annotation?.starred === true,
    tags: tagsOf((Array.isArray(tags) ? tags : nativeTags).map(safeText)),
    note: safeText(meta?.note ?? meta?.localNote), summary: safeText(string(native?.state?.summary) || summary?.preview),
    stepCount: integer(summary?.step_count) ? summary.step_count : 0,
    updatedAt, lastModifiedMs: Number.isFinite(ms) ? ms : 0,
  };
}

function catalogRows({ native, indexed, archivedIndex, meta, projects, scope }) {
  if (!meta) return [];
  const items = [];
  const t = createTranslator(scope.language);
  for (const id of (native ?? indexed).keys()) {
    if (!isSafeConversationId(id) || safeText(id) !== id || !visibleInMeta(meta, id)) continue;
    const live = native?.get(id);
    const summary = indexed.get(id);
    const { forkParentId, visible } = sessionRelation(id, live, summary);
    if (!visible) continue;
    const archived = archiveState(live, indexArchiveState(summary, archivedIndex, id));
    if (!scope.includeArchived && archived !== false) continue;
    const local = Object.hasOwn(meta.conversations, id) ? meta.conversations[id] : null;
    items.push(toItem(id, live, summary, archived, local, projects, t, forkParentId));
  }
  return items.sort((a, b) => b.lastModifiedMs - a.lastModifiedMs || a.id.localeCompare(b.id));
}

function auxiliaryFile(path) {
  try {
    const stat = lstatSync(path);
    return stat.isFile() ? stat.size : null;
  } catch (error) {
    return error.code === 'ENOENT' ? 0 : null;
  }
}

function openIndex(agyDir) {
  const path = join(agyDir, 'conversation_summaries.db');
  try {
    if (!lstatSync(path).isFile()) return null;
    const wal = auxiliaryFile(`${path}-wal`);
    const shm = auxiliaryFile(`${path}-shm`);
    if (wal === null || shm === null || auxiliaryFile(`${path}-journal`) !== 0) return null;
    if (wal > 0) return shm > 0 ? new DatabaseSync(path, { readOnly: true }) : null;
    // An ordinary SQLite reader can create -wal/-shm files on a dormant WAL database.
    // With no pending WAL pages, read the checkpointed database without journals.
    const uri = pathToFileURL(path);
    uri.search = 'immutable=1&mode=ro';
    return new DatabaseSync(uri.href, { readOnly: true });
  } catch { return null; }
}

async function withCatalog(deps, requestedArchive, useCatalog) {
  const { env = process.env, home = homedir(), agyDir = join(home, '.gemini', 'antigravity'),
    dataDir = resolveHistoryDataDir(env, home), projectsDir = join(home, '.gemini', 'config', 'projects'),
    fetchImpl = globalThis.fetch, includeArchived } = deps;
  historyScope(dataDir, requestedArchive, includeArchived);
  const hub = discoverLiveHub(env, agyDir);
  const native = await loadNativeCatalog(hub, fetchImpl);
  const scope = historyScope(dataDir, requestedArchive, includeArchived);
  const meta = readMeta(dataDir);
  const projects = readProjects(projectsDir);
  const metadataSource = native ? 'live-hub' : 'sqlite-fallback';
  const db = meta ? openIndex(agyDir) : null;
  try {
    const indexed = db ? readSummaryIndex(db) : new Map();
    const fts = db ? readFtsSchema(db) : null;
    const archivedIndex = !native && fts ? readArchivedIndex(db, fts, indexed) : new Map();
    const items = catalogRows({ native, indexed, archivedIndex, meta, projects, scope });
    return useCatalog({ items, db, fts, metadataSource, ...scope, meta, projects, agyDir, dataDir, hub, fetchImpl });
  } finally {
    db?.close();
  }
}

function countEntry(map, key, display, item) {
  const count = map.get(key) ?? { ...display, count: 0, updatedAt: '', modifiedMs: 0 };
  if (item) {
    count.count++;
    if (item.lastModifiedMs > count.modifiedMs) {
      count.updatedAt = item.updatedAt;
      count.modifiedMs = item.lastModifiedMs;
    }
  }
  map.set(key, count);
}

function sortedCounts(map, field) {
  return [...map.values()].sort((a, b) => b.count - a.count || b.modifiedMs - a.modifiedMs || a[field].localeCompare(b[field]))
    .map(({ modifiedMs, ...entry }) => entry);
}

export function listHistoryTagsAndWorkspaces({ includeEmpty = false } = {}, deps = {}) {
  return withCatalog(deps, undefined, ({ items, meta, projects, includeArchived, metadataSource }) => {
    const tags = new Map();
    const workspaces = new Map();
    if (meta && includeEmpty === true) {
      for (const value of tagsOf(meta.savedTags)) {
        const tag = safeText(value);
        if (tag) countEntry(tags, tag, { tag });
      }
      for (const project of projects.byId.values()) {
        const id = safeIdentifier(project.id);
        countEntry(workspaces, id, { id, name: safeText(project.name) });
      }
    }
    for (const item of items) {
      for (const tag of item.tags) countEntry(tags, tag, { tag }, item);
      if (item.officialId) {
        const id = item.projectId;
        countEntry(workspaces, id, { id, name: item.projectLabel }, item);
      }
    }
    return { includeArchived, metadataSource, tags: sortedCounts(tags, 'tag'), workspaces: sortedCounts(workspaces, 'id') };
  });
}

function wordsFor(query) {
  const text = string(query).toLowerCase();
  const words = text ? [...new Set(text.split(/\s+/u))] : [];
  if (text.length > 4096 || words.length > 64) throw new Error('History search query is too long.');
  return words;
}

function clip(text, budget) {
  if (text.length <= budget) return text;
  return text.slice(0, budget - 1).replace(/[\uD800-\uDBFF]$/u, '').trimEnd() + '…';
}

function clipAround(text, budget, index) {
  if (text.length <= budget) return text;
  const start = Math.max(0, index - Math.floor(budget / 4));
  const excerpt = text.slice(start).replace(/^[\uDC00-\uDFFF]/u, '');
  return clip((start ? '…' : '') + excerpt, budget);
}

function searchBodies(db, fts, pending, snippets) {
  const columns = ['user_body', 'agent_body'].filter(name => fts?.names.has(name));
  if (!db || !columns.length || !pending.size) return;
  const candidateSql = 'conversation_id IN (SELECT value FROM json_each(?))';
  const fieldsSql = `SELECT conversation_id, ${columns.join(', ')} FROM conversations_fts`;
  const bodyText = text => safeText(text).replace(/\s+/gu, ' ');
  const allWords = new Set([...pending.values()].flatMap(terms => [...terms]));
  const asciiWords = [...allWords].filter(word => /^[a-z0-9]+$/iu.test(word));

  function scan(rows, matchWord, normalize = text => text.toLowerCase()) {
    for (const row of rows) {
      const id = row.conversation_id;
      const missing = pending.get(id);
      if (!missing?.size) continue;
      for (const column of columns) {
        const text = bodyText(row[column]);
        if (!text) continue;
        const normalized = normalize(text);
        for (const word of missing) {
          const index = matchWord(normalized, word);
          if (index < 0) continue;
          missing.delete(word);
          if (!snippets.has(id)) snippets.set(id, clipAround(text, 200, index));
        }
      }
    }
  }

  if (fts.fts && asciiWords.length) {
    let indexed = false;
    try {
      const find = db.prepare(`${fieldsSql} WHERE conversations_fts MATCH ? AND ${candidateSql}`);
      for (const word of asciiWords) {
        const ids = [...pending].filter(([, terms]) => terms.has(word)).map(([id]) => id);
        if (!ids.length) continue;
        const match = new RegExp(`(?<![\\p{L}\\p{N}])${word}(?![\\p{L}\\p{N}])`, 'u');
        scan(find.iterate(`{${columns.join(' ')}} : "${word}"`, JSON.stringify(ids)),
          (text, term) => term === word ? text.search(match) : -1,
          text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, ''));
      }
      indexed = true;
    } catch { /* Use literal matching if this local index does not support MATCH. */ }
    if (indexed) {
      for (const [id, terms] of pending) {
        if (asciiWords.some(word => terms.has(word))) pending.delete(id);
      }
    }
  }

  const ids = [...pending].filter(([, terms]) => terms.size).map(([id]) => id);
  if (!ids.length) return;
  try {
    scan(db.prepare(`${fieldsSql} WHERE ${candidateSql}`).iterate(JSON.stringify(ids)), (text, term) => text.indexOf(term));
  } catch { /* Metadata matches are still available. */ }
}

function boundedInteger(value, min, max, fallback) {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, Math.trunc(value))) : fallback;
}

function resultItem({ id, title, projectLabel, archived, pinned, starred, tags, note, stepCount, updatedAt, forkParentId }) {
  return { id, title, projectLabel, archived, pinned, starred, tags, note, stepCount, updatedAt,
    ...(forkParentId ? { forkParentId } : {}) };
}

export async function searchHistory({ query = '', tag = '', workspace = '', includeArchived, days = 0, limit = 8 } = {}, deps = {}) {
  const words = wordsFor(query);
  const tagFilter = string(tag).toLowerCase();
  const workspaceFilter = string(workspace).toLowerCase();
  const max = boundedInteger(limit, 1, 20, 8);
  const now = deps.now ?? Date.now;
  const since = Number.isSafeInteger(days) && days > 0 ? (typeof now === 'function' ? now() : now) - days * DAY : null;
  return withCatalog(deps, includeArchived, ({ items, db, fts, includeArchived, metadataSource }) => {
    const candidates = items.filter(item => {
      if (since !== null && (!item.updatedAt || item.lastModifiedMs < since)) return false;
      if (tagFilter && !item.tags.some(value => value.toLowerCase() === tagFilter)) return false;
      return !workspaceFilter || [item.projectId, item.projectKey].some(value => value.toLowerCase() === workspaceFilter) ||
        item.projectLabel.toLowerCase().includes(workspaceFilter);
    });
    const pending = new Map();
    const snippets = new Map();
    for (const item of candidates) {
      const fields = [item.title, item.summary, item.projectLabel, item.note, ...item.tags].map(value => value.toLowerCase());
      pending.set(item.id, new Set(words.filter(word => !fields.some(value => value.includes(word)))));
    }
    searchBodies(db, fts, pending, snippets);
    const matches = candidates.filter(item => pending.get(item.id)?.size === 0);
    const results = matches.slice(0, max).map(item => ({ ...resultItem(item), snippet: snippets.get(item.id) ?? '' }));
    return { totalMatches: matches.length, returnedCount: results.length, includeArchived, metadataSource, items: results };
  });
}

async function visibleSession(id, deps) {
  if (!isSafeConversationId(id)) throw new Error('Invalid conversation ID.');
  return withCatalog(deps, undefined, ({ items, agyDir, dataDir, metadataSource, hub, fetchImpl }) => {
    const item = items.find(item => item.id === id);
    if (!item) throw unavailable();
    return { item, agyDir, dataDir, metadataSource, hub, fetchImpl };
  });
}

function checkIndexedArchiveState(agyDir, id) {
  const db = openIndex(agyDir);
  if (!db) return false;
  try {
    const indexed = readSummaryIndex(db, id);
    const summary = indexed.get(id);
    if (!summary || !sessionRelation(id, null, summary).visible) return false;
    const statuses = readArchivedIndex(db, readFtsSchema(db), indexed, id);
    return indexArchiveState(summary, statuses, id) === false;
  } finally { db.close(); }
}

async function checkSessionScope(session, deps) {
  const { item, agyDir, dataDir, metadataSource, hub, fetchImpl } = session;
  const { includeArchived } = historyScope(dataDir, undefined, deps.includeArchived);
  if (!includeArchived) {
    if (item.archived !== false) throw unavailable();
    if (metadataSource === 'live-hub') {
      const live = await loadNativeSession(item.id, hub, fetchImpl);
      const relation = classifyConversationSummary(live && { forkParentId: item.forkParentId, ...live }, item.id);
      if (!live || archiveState(live, null) !== false || isHiddenAuxiliarySession(relation) ||
          [live.nestingDepth, live.metadata?.nestingDepth].some(depth => depth != null && !integer(depth))) throw unavailable();
    } else if (!checkIndexedArchiveState(agyDir, item.id)) throw unavailable();
  }
  historyScope(dataDir, undefined, deps.includeArchived);
  if (!visibleInMeta(readMeta(dataDir), item.id)) throw unavailable();
}

export async function getSessionBrief({ conversationId, upToStepIndex = null } = {}, deps = {}) {
  if (upToStepIndex !== null && !integer(upToStepIndex)) throw new Error('Invalid step index.');
  const session = await visibleSession(conversationId, deps);
  const { item, agyDir, metadataSource } = session;
  const snapshot = await inspectHandoffSnapshot(agyDir, conversationId, { upToStepIndex });
  await checkSessionScope(session, deps);
  if (upToStepIndex !== null && !snapshot.found) throw unavailable();
  return {
    ...resultItem(item), projectId: item.projectId, ...(upToStepIndex === null ? { summary: item.summary } : {}), metadataSource,
    ...snapshot,
    recentUsers: snapshot.recentUsers.map(safeText), modifiedFiles: snapshot.modifiedFiles.map(safeText),
    recentCommands: snapshot.recentCommands.map(safeText), lastModel: safeText(snapshot.lastModel), lastReply: safeText(snapshot.lastReply),
  };
}

const explicit = row => row.type === 'USER_INPUT' && row.source === 'USER_EXPLICIT';
const excerptRow = row => explicit(row) || row.type === 'PLANNER_RESPONSE';

function rowText(row) {
  const raw = row.content ?? row.text;
  if (typeof raw === 'string') return raw;
  if (typeof raw?.text === 'string') return raw.text;
  return Array.isArray(raw?.parts) ? raw.parts.map(part => string(part?.text)).join('\n') : '';
}

function turnsOf(rows, absolute) {
  const turns = [];
  let turn;
  for (const row of rows) {
    if (!excerptRow(row)) continue;
    const raw = rowText(row).replace(/<(ADDITIONAL_METADATA|USER_SETTINGS_CHANGE|SYSTEM_MESSAGE|CONTEXT_SUMMARY)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/giu, '');
    const message = getVisibleTranscriptMessage({ ...row, content: raw });
    const content = safeText(message?.content?.replace(/<\/?USER_REQUEST\b[^>]*>/giu, ''));
    if (explicit(row)) {
      if (content === '/compact') {
        turn = undefined;
        continue;
      }
      turn = { turn: absolute ? turns.length + 1 : null, user: null, assistant: [], assistantTimestamp: '' };
      turns.push(turn);
      if (content) turn.user = { content, timestamp: safeText(message.timestamp) };
    } else if (turn && content) {
      turn.assistantTimestamp ||= safeText(message.timestamp);
      turn.assistant.push(content);
    }
  }
  return turns;
}

function selectTurns(turns, { fromTurn, toTurn, words }) {
  if (fromTurn !== null || toTurn !== null) return turns.slice((fromTurn ?? 1) - 1, toTurn ?? turns.length);
  if (!words.length) return turns.slice(-3);
  const match = turns.findLastIndex(turn => {
    const fields = [turn.user?.content ?? '', ...turn.assistant].map(text => text.toLowerCase());
    return words.every(word => fields.some(field => field.includes(word)));
  });
  return match < 0 ? [] : turns.slice(Math.max(0, match - 1), match + 2);
}

function* transcriptMessages(turns) {
  for (const { turn, user, assistant, assistantTimestamp } of turns) {
    if (user?.content) yield { turn, role: 'user', ...user };
    const content = safeText(assistant.join('\n\n'));
    if (content) yield { turn, role: 'assistant', timestamp: assistantTimestamp, content };
  }
}

function messagesWithin(turns, budget, { fromTurn, toTurn, words }) {
  const balanced = fromTurn === null && toTurn === null;
  const entries = balanced ? [...transcriptMessages(turns)] : transcriptMessages(turns);
  const messages = [];
  let truncated = false;
  let remaining = balanced ? entries.length : 1;
  for (const message of entries) {
    if (budget <= 0) return { messages, truncated: true };
    const available = Math.floor(budget / remaining);
    const lower = words.length && message.content.length > available ? message.content.toLowerCase() : '';
    const match = words.map(word => lower.indexOf(word)).find(index => index >= 0) ?? -1;
    const content = clipAround(message.content, available, match);
    messages.push({ ...message, content });
    truncated ||= message.content.length > available;
    budget -= content.length;
    if (balanced) remaining--;
  }
  return { messages, truncated };
}

export async function readSessionExcerpt({ conversationId, query = '', fromTurn = null, toTurn = null, maxChars = 4000 } = {}, deps = {}) {
  if ([fromTurn, toTurn].some(turn => turn !== null && (!integer(turn) || turn === 0)) ||
      (fromTurn !== null && toTurn !== null && fromTurn > toTurn)) throw new Error('Invalid transcript turn range.');
  const words = wordsFor(query);
  const budget = boundedInteger(maxChars, 500, 12000, 4000);
  const session = await visibleSession(conversationId, deps);
  const log = await readTranscriptPrefix(session.agyDir, conversationId, excerptRow);
  if (!log) throw unavailable();
  const prefix = turnsOf(log.rows, true);
  const selection = { fromTurn, toTurn, words };
  let turns = selectTurns(prefix, selection);
  if (log.truncated && fromTurn === null && toTurn === null) {
    const tail = await readTranscriptTail(session.agyDir, conversationId, { filenames: [log.filename] });
    const recent = selectTurns(turnsOf(tail?.rows ?? [], false), selection);
    if (recent.length) turns = recent;
  }
  const result = messagesWithin(turns, budget, selection);
  await checkSessionScope(session, deps);
  return {
    conversationId, title: session.item.title, source: log.filename, totalTurns: log.truncated ? null : prefix.length,
    ...(session.item.forkParentId ? { forkParentId: session.item.forkParentId } : {}),
    returnedFromTurn: result.messages[0]?.turn ?? null, returnedToTurn: result.messages.at(-1)?.turn ?? null,
    truncated: log.truncated || result.truncated, messages: result.messages,
  };
}
