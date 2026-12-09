import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import {
  getSessionBrief, listHistoryTagsAndWorkspaces, readHistoryPreferences,
  readSessionExcerpt, resolveHistoryDataDir, searchHistory,
} from '../sidecars/archive_manager/history-query.mjs';

const NOW = Date.parse('2026-11-30T12:00:00Z');
const DATE = '2026-11-30T10:00:00Z';
const KEY = 'sk-fixture-1234567890abcdefgh';

function json(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value));
}

function fixture(t, { createDb = true } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'archive-history-test-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const deps = { home, env: {}, now: () => NOW };
  const agyDir = join(home, '.gemini', 'antigravity');
  const dataDir = resolveHistoryDataDir({}, home);
  const projectsDir = join(home, '.gemini', 'config', 'projects');
  const dbPath = join(agyDir, 'conversation_summaries.db');
  const preferencesPath = join(dataDir, 'preferences.json');
  const metaPath = join(dataDir, 'meta.json');
  const workspaceUri = 'file:///fixture/shared%20room';
  json(join(projectsDir, 'project.json'), { id: 'project', name: 'Shared Room', folderUri: workspaceUri });
  json(join(projectsDir, 'empty.json'), { id: 'empty', displayName: 'Empty' });
  json(join(projectsDir, 'sidecar.json'), { id: 'sidecar', name: 'Sidecar', sidecar: {} });
  json(metaPath, { conversations: {}, savedTags: ['saved'] });
  function addRows(rows) {
    const db = new DatabaseSync(dbPath);
    try {
      const addSummary = db.prepare('INSERT INTO conversation_summaries VALUES (?, ?, ?, 8, ?, ?, ?, ?, ?)');
      const addChunk = db.prepare('INSERT INTO conversations_fts VALUES (?, ?, ?, ?)');
      for (const { id, title = id, summary = '', updated = DATE, project = 'project', parent = '', depth = 0, chunks = [[0, '', '']] } of rows) {
        addSummary.run(id, title, summary, updated, JSON.stringify([workspaceUri]), project, parent, depth);
        for (const chunk of chunks) addChunk.run(id, ...chunk);
      }
    } finally {
      db.close();
    }
  }
  if (createDb) {
    const db = new DatabaseSync(dbPath);
    try {
      db.exec(`CREATE TABLE conversation_summaries (
        conversation_id TEXT PRIMARY KEY, title TEXT, preview TEXT, step_count INTEGER, last_modified_time TEXT,
        workspace_uris TEXT, project_id TEXT, parent_conversation_id TEXT, nesting_depth INTEGER
      ); CREATE VIRTUAL TABLE conversations_fts USING fts5(conversation_id UNINDEXED, archived UNINDEXED, user_body, agent_body);`);
    } finally {
      db.close();
    }
  }
  function logs(id) { return join(agyDir, 'brain', id, '.system_generated', 'logs'); }
  function transcript(id, rows, file = 'transcript_full.jsonl') {
    const directory = logs(id);
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, file), rows.map(row => JSON.stringify(row)).join('\n') + '\n');
  }
  return { deps, dataDir, agyDir, metaPath, preferencesPath, dbPath, addRows, logs, transcript };
}

const user = (step_index, content, source = 'USER_EXPLICIT') => ({ type: 'USER_INPUT', source, step_index, content });
const assistant = (step_index, content, extra = {}) => ({ type: 'PLANNER_RESPONSE', step_index, content, ...extra });

test('native forks remain searchable and readable by step, while side questions stay hidden', async t => {
  const { deps, dbPath, addRows, transcript } = fixture(t);
  const parent = '01234567-89ab-cdef-0123-456789abcdef';
  addRows([{ id: 'native-fork', title: 'Shared fixture', parent }, { id: 'native-btw', title: 'Shared fixture' }]);
  const fork = Buffer.concat([Buffer.from([194, 1, 36]), Buffer.from(parent)]);
  const db = new DatabaseSync(dbPath);
  try {
    db.exec('ALTER TABLE conversation_summaries ADD COLUMN raw_summary BLOB');
    const add = db.prepare('UPDATE conversation_summaries SET raw_summary = ? WHERE conversation_id = ?');
    add.run(fork, 'native-fork');
    add.run(Buffer.concat([fork, Buffer.from([176, 1, 22])]), 'native-btw');
  } finally { db.close(); }
  for (const id of ['native-fork', 'native-btw']) transcript(id, [user(0, 'Initial'), assistant(1, 'First'), user(2, 'Later')]);
  const hits = await searchHistory({ query: 'shared fixture', includeArchived: false }, deps);
  assert.deepEqual(hits.items.map(item => [item.id, item.forkParentId]), [['native-fork', parent]]);
  const brief = await getSessionBrief({ conversationId: 'native-fork', upToStepIndex: 1 }, deps);
  assert.equal(brief.forkParentId, parent);
  assert.equal(brief.lastReply, 'First');
  assert.doesNotMatch(JSON.stringify(brief), /Later/);
  const excerpt = await readSessionExcerpt({ conversationId: 'native-fork' }, deps);
  assert.equal(excerpt.forkParentId, parent);
  await assert.rejects(getSessionBrief({ conversationId: 'native-btw' }, deps), /unavailable/i);
  await assert.rejects(readSessionExcerpt({ conversationId: 'native-btw' }, deps), /unavailable/i);
});

test('resolves canonical settings and tolerates missing and broken preferences', t => {
  const { deps, dataDir, preferencesPath } = fixture(t);
  assert.equal(resolveHistoryDataDir({ ARCHIVE_MANAGER_DATA_DIR: 'custom', ANTIGRAVITY_EXECUTABLE_DATA_DIR: 'native' }, deps.home), 'custom');
  assert.equal(resolveHistoryDataDir({ ARCHIVE_MANAGER_DATA_DIR: '${PLUGIN_DATA}', ANTIGRAVITY_EXECUTABLE_DATA_DIR: 'native' }, deps.home), 'native');
  assert.equal(resolveHistoryDataDir({ ARCHIVE_MANAGER_PLUGIN_DATA: 'different-root' }, deps.home), dataDir);
  const defaults = { aiHistoryMcpEnabled: true, aiHistoryIncludeArchived: true, language: 'zh-CN' };
  assert.deepEqual(readHistoryPreferences(dataDir), defaults);
  writeFileSync(preferencesPath, '{{');
  assert.deepEqual(readHistoryPreferences(dataDir), { ...defaults, aiHistoryMcpEnabled: false, aiHistoryIncludeArchived: false });
  json(preferencesPath, { aiHistoryMcpEnabled: false, language: 'en' });
  assert.deepEqual(readHistoryPreferences(dataDir), { ...defaults, aiHistoryMcpEnabled: false, language: 'en' });
});

test('searches mixed body and metadata words, filters scope, caps results, and releases its SQLite lock', async t => {
  const { deps, dbPath, metaPath, addRows } = fixture(t);
  addRows([
    { id: 'match', title: `Brace ${KEY}`, chunks: [[0, `token=${'z'.repeat(110)}中文${'z'.repeat(110)}`, ''], [0, '', '定位 中文 with the bracket detail']] },
    { id: 'old', updated: '2020-01-01T00:00:00Z', title: 'Brace', chunks: [[0, '', '定位 中文']] },
    { id: 'archive', title: 'Brace', chunks: [[1, '', '定位 中文']] },
    { id: 'substring', title: 'Brace', chunks: [[0, '', 'pre定位 中文izedBraces']] },
    ...Array.from({ length: 22 }, (_, i) => ({ id: `extra-${i}` })),
  ]);
  json(metaPath, { conversations: { match: { tags: [`note-${KEY}`, 'work'], note: `api_key=${KEY}` }, old: { tags: ['work'] }, archive: { tags: ['work'] } } });
  const scoped = await searchHistory({ query: 'brace 定位 中文', tag: 'work', workspace: 'shared', days: 3, includeArchived: false }, deps);
  assert.equal(scoped.metadataSource, 'sqlite-fallback');
  assert.equal(scoped.totalMatches, 1);
  assert.equal(scoped.returnedCount, 1);
  assert.equal(scoped.items[0].id, 'match');
  assert.match(scoped.items[0].snippet, /定位|中文|REDACTED/);
  assert.ok(scoped.items[0].snippet.length <= 200);
  assert.doesNotMatch(JSON.stringify(scoped), /fixture-123456|zzzzzzzz/);
  assert.equal((await searchHistory({ query: 'bracket', limit: 0 }, deps)).items[0].id, 'match');
  assert.equal((await searchHistory({ query: 'izedBraces' }, deps)).totalMatches, 0);
  assert.equal((await searchHistory({ limit: 99 }, deps)).returnedCount, 20);
  assert.equal((await searchHistory({ workspace: 'project:project' }, deps)).returnedCount, 8);
  renameSync(dbPath, `${dbPath}.moved`);
});

test('never exposes trash, subagents or archive-state conflicts through any history tool', async t => {
  const { deps, metaPath, preferencesPath, addRows, transcript } = fixture(t);
  const hidden = ['trash', 'moving', 'restoring', 'child', 'nested', 'unknown-parent', 'archived', 'unknown-archive', 'archive-conflict'];
  addRows([
    { id: 'normal' }, { id: 'trash' }, { id: 'moving' }, { id: 'restoring' },
    { id: 'child', parent: 'normal' }, { id: 'nested', depth: 1 }, { id: 'unknown-parent', parent: null, depth: null },
    { id: 'archived', chunks: [[1, '', '']] }, { id: 'unknown-archive', chunks: [] }, { id: 'archive-conflict', chunks: [[0, '', ''], [1, '', '']] },
  ]);
  json(metaPath, {
    savedTags: ['saved', 'visible'],
    conversations: {
      normal: { tags: ['visible'] },
      trash: { trash: { previousArchived: false, trashedAt: NOW }, tags: ['private-tag'] },
      moving: { trash: { previousArchived: false, trashedAt: NOW, phase: 'moving' }, tags: ['private-tag'] },
      restoring: { trash: { previousArchived: false, trashedAt: NOW, phase: 'restoring' }, tags: ['private-tag'] },
      child: { tags: ['private-tag'] },
    },
  });
  json(preferencesPath, { aiHistoryIncludeArchived: false });
  assert.deepEqual((await searchHistory({ includeArchived: true }, deps)).items.map(item => item.id), ['normal']);
  assert.deepEqual(await listHistoryTagsAndWorkspaces({}, deps), {
    includeArchived: false, metadataSource: 'sqlite-fallback',
    tags: [{ tag: 'visible', count: 1, updatedAt: DATE }],
    workspaces: [{ id: 'project', name: 'Shared Room', count: 1, updatedAt: DATE }],
  });
  const all = await listHistoryTagsAndWorkspaces({ includeEmpty: true }, deps);
  assert.deepEqual(all.tags.map(item => item.tag), ['visible', 'saved']);
  assert.deepEqual(all.workspaces.map(item => item.id), ['project', 'empty']);
  for (const id of hidden) {
    transcript(id, [user(0, 'private text')]);
    await assert.rejects(getSessionBrief({ conversationId: id }, deps), /unavailable/i);
    await assert.rejects(readSessionExcerpt({ conversationId: id }, deps), /unavailable/i);
  }
  json(preferencesPath, { aiHistoryIncludeArchived: true });
  const exposed = (await searchHistory({}, deps)).items;
  assert.equal(exposed.find(item => item.id === 'archived').archived, true);
  assert.equal(exposed.find(item => item.id === 'unknown-archive').archived, null);
  writeFileSync(metaPath, '{ broken');
  assert.deepEqual((await searchHistory({}, deps)).items, []);
  await assert.rejects(getSessionBrief({ conversationId: 'normal' }, deps), /unavailable/i);
});

test('uses loopback Hub pages, merges native fields and local tags, and falls back safely', async t => {
  const { deps, addRows, metaPath, agyDir } = fixture(t);
  addRows([{ id: 'native' }, { id: 'indexed-child', depth: 1 }, { id: 'native-child' }]);
  json(metaPath, { conversations: { native: { tags: ['local-tag'] } } });
  const calls = [];
  const native = { id: 'native', metadata: { projectId: 'project', tags: ['metadata'], createTime: DATE },
    annotations: { title: 'Native Title', tags: ['native-tag'], pinned: true }, state: { summary: 'Native summary' } };
  const env = { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:15123', ANTIGRAVITY_CSRF_TOKEN: 'fixture-csrf' };
  const fetchImpl = async (url, options) => {
    const payload = JSON.parse(options.body);
    calls.push([url, options.method, options.redirect, payload]);
    assert.equal(options.headers['x-antigravity-csrf-token'], 'fixture-csrf');
    return Response.json(payload.pageToken ? { conversations: [{ id: 'unindexed', metadata: {} }] } : { conversations: [
      native, { id: 'indexed-child', metadata: {} }, { id: 'native-child', metadata: { parentConversationId: 'native' } },
      { id: 'unknown-native', annotations: { title: 'Unproven' } },
    ], nextPageToken: 'next' });
  };
  const result = await searchHistory({}, { ...deps, env, fetchImpl });
  assert.equal(result.metadataSource, 'live-hub');
  assert.deepEqual(result.items.map(item => item.id), ['native', 'unindexed']);
  assert.equal(result.items[0].title, 'Native Title');
  assert.equal(result.items[0].pinned, true);
  assert.deepEqual(result.items[0].tags, ['local-tag']);
  assert.deepEqual(calls.map(call => call.slice(1)), [
    ['POST', 'error', { pageSize: 100, includeArchived: true }],
    ['POST', 'error', { pageSize: 100, includeArchived: true, pageToken: 'next' }],
  ]);
  assert.ok(calls.every(([url]) => String(url) === 'http://127.0.0.1:15123/product.v1.ConversationService/ListConversations'));
  const negative = await searchHistory({}, { ...deps, env: { ...env, ANTIGRAVITY_LS_ADDRESS: 'evil.example:333' }, fetchImpl });
  assert.equal(negative.metadataSource, 'sqlite-fallback');
  assert.equal(calls.length, 2);
  json(join(agyDir, 'daemon', 'hub_active.json'), { pid: process.pid, httpPort: 15123, csrfToken: 'fixture-csrf' });
  assert.equal((await searchHistory({}, { ...deps, fetchImpl })).metadataSource, 'live-hub');
  assert.equal((await searchHistory({}, { ...deps, env, fetchImpl: async () => { throw new Error('fixture-failure'); } })).metadataSource, 'sqlite-fallback');
});

test('brief and excerpt only expose redacted visible rows, with range, nearby context and length bounds', async t => {
  const { deps, addRows, transcript } = fixture(t);
  addRows([{ id: 'transcript', title: `Archive ${KEY}` }]);
  transcript('transcript', [
    user(0, 'system prompt', 'USER_INTERNAL'), assistant(1, 'before explicit'),
    user(2, '<ADDITIONAL_METADATA>hidden wrapper</ADDITIONAL_METADATA><USER_REQUEST>first</USER_REQUEST>'),
    assistant(3, 'first answer'), user(4, 'Second 定位'), assistant(5, `token=${KEY}`, {
      input_tokens: 4, cache_read_tokens: 6, model: 'fixture-model',
      tool_calls: [{ name: 'edit_file', args: { Path: `/tmp/${KEY}/note.txt` } }],
    }),
    user(6, 'third'), assistant(7, 'third answer'), user(8, 'fourth'), assistant(9, '🐉'.repeat(500)),
  ], 'transcript.jsonl');
  const brief = await getSessionBrief({ conversationId: 'transcript', upToStepIndex: 5 }, deps);
  assert.equal(Object.hasOwn(brief, 'summary'), false);
  assert.equal(brief.totalSteps, 6);
  assert.equal(brief.userTurns, 2);
  assert.equal(brief.actualTokens, 10);
  assert.equal(brief.cacheHitRate, 60);
  assert.equal(brief.lastModel, 'fixture-model');
  assert.doesNotMatch(JSON.stringify(brief), /fixture-123456|hidden wrapper/);
  const range = await readSessionExcerpt({ conversationId: 'transcript', fromTurn: 2, toTurn: 3 }, deps);
  assert.equal(range.source, 'transcript.jsonl');
  assert.equal(range.totalTurns, 4);
  assert.equal(range.returnedFromTurn, 2);
  assert.equal(range.returnedToTurn, 3);
  assert.deepEqual(range.messages.map(({ turn, role }) => [turn, role]), [[2, 'user'], [2, 'assistant'], [3, 'user'], [3, 'assistant']]);
  assert.doesNotMatch(JSON.stringify(range), /fixture-123456|hidden wrapper|system prompt/);
  const nearby = await readSessionExcerpt({ conversationId: 'transcript', query: '定位' }, deps);
  assert.equal(nearby.returnedFromTurn, 1);
  assert.equal(nearby.returnedToTurn, 3);
  const short = await readSessionExcerpt({ conversationId: 'transcript', maxChars: 2 }, deps);
  assert.equal(short.truncated, true);
  assert.equal(short.messages.reduce((sum, item) => sum + item.content.length, 0) <= 500, true);
  assert.equal(short.returnedFromTurn, 2);
  assert.equal(short.returnedToTurn, 4);
  await assert.rejects(readSessionExcerpt({ conversationId: 'transcript', fromTurn: 4, toTurn: 2 }, deps), /turn/i);
  await assert.rejects(getSessionBrief({ conversationId: '../transcript' }, deps), /ID/i);
});

test('rejects linked log directories and uses bounded scans with accurate absolute ranges', async t => {
  const { deps, addRows, transcript, logs } = fixture(t);
  addRows([{ id: 'large' }, { id: 'link' }]);
  transcript('large', [user(0, 'visible'), assistant(1, 'answer'), { type: 'OTHER', content: 'x'.repeat(16 * 1024 * 1024) }, user(2, 'past input cap')]);
  mkdirSync(dirname(logs('link')), { recursive: true });
  symlinkSync(logs('large'), logs('link'), process.platform === 'win32' ? 'junction' : 'dir');
  const excerpt = await readSessionExcerpt({ conversationId: 'large', fromTurn: 1, toTurn: 1 }, deps);
  assert.equal(excerpt.truncated, true);
  assert.equal(excerpt.totalTurns, null);
  assert.equal(excerpt.returnedFromTurn, 1);
  assert.deepEqual(excerpt.messages.map(item => item.content), ['visible', 'answer']);
  await assert.rejects(readSessionExcerpt({ conversationId: 'link' }, deps), /unavailable/i);
});

test('reads dormant WAL databases without creating journals and sees existing active WAL commits', async t => {
  const { deps, addRows, dbPath } = fixture(t);
  addRows([{ id: 'checkpointed' }]);
  const walPath = `${dbPath}-wal`;
  const shmPath = `${dbPath}-shm`;
  const host = new DatabaseSync(dbPath);
  try { host.exec('PRAGMA journal_mode=WAL'); } finally { host.close(); }
  assert.equal(existsSync(walPath), false);
  assert.equal(existsSync(shmPath), false);
  assert.deepEqual((await searchHistory({}, deps)).items.map(item => item.id), ['checkpointed']);
  assert.equal(existsSync(walPath), false);
  assert.equal(existsSync(shmPath), false);

  const activeHost = new DatabaseSync(dbPath);
  try {
    activeHost.exec("PRAGMA wal_autocheckpoint=0; INSERT INTO conversation_summaries (conversation_id, nesting_depth) VALUES ('wal-only', 0)");
    assert.equal(existsSync(walPath), true);
    assert.equal(existsSync(shmPath), true);
    assert.deepEqual((await searchHistory({}, deps)).items.map(item => item.id), ['checkpointed', 'wal-only']);
  } finally {
    activeHost.close();
  }
});

test('redacts workspace URI credentials before extracting fallback labels', async t => {
  const { deps, dbPath, addRows } = fixture(t);
  addRows([{ id: 'credential', project: '' }, { id: 'encoded', project: '' }]);
  const db = new DatabaseSync(dbPath);
  try {
    const update = db.prepare('UPDATE conversation_summaries SET workspace_uris = ? WHERE conversation_id = ?');
    update.run(JSON.stringify(['https://demo:syntheticpassword@fixture.example']), 'credential');
    update.run(JSON.stringify(['file://demo:Secret%2Fword@fixture.example/token%3DfakeSecretValue']), 'encoded');
  } finally { db.close(); }
  const result = await searchHistory({}, deps);
  assert.doesNotMatch(JSON.stringify(result), /syntheticpassword|Secret%2Fword|fakeSecretValue/);
  assert.equal(result.items.find(item => item.id === 'credential').projectLabel, '[REDACTED]@fixture.example');
  const brief = await getSessionBrief({ conversationId: 'encoded' }, deps);
  assert.doesNotMatch(JSON.stringify(brief), /Secret%2Fword|fakeSecretValue/);
});

test('rechecks strict archive visibility through a targeted read before exposing transcript text', async t => {
  const { deps, preferencesPath, addRows, transcript } = fixture(t);
  addRows([{ id: 'became-archived' }]);
  transcript('became-archived', [user(0, 'post-change transcript')]);
  json(preferencesPath, { aiHistoryIncludeArchived: false });
  const env = { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:15123', ANTIGRAVITY_CSRF_TOKEN: 'fixture-csrf' };
  const calls = [];
  const row = { id: 'became-archived', metadata: {} };
  const fetchImpl = async (url, options) => {
    const method = url.split('/').at(-1);
    calls.push([method, JSON.parse(options.body)]);
    return method === 'ListConversations' ? Response.json({ conversations: [row] }) :
      Response.json({ conversation: { ...row, annotations: { archived: true } } });
  };
  await assert.rejects(readSessionExcerpt({ conversationId: row.id }, { ...deps, env, fetchImpl }), /unavailable/i);
  assert.deepEqual(calls, [['ListConversations', { pageSize: 100, includeArchived: true }], ['GetConversation', { conversationId: row.id }]]);
});

test('short query excerpts preserve the hit and both neighboring turns', async t => {
  const { deps, addRows, transcript } = fixture(t);
  addRows([{ id: 'query-focus' }]);
  transcript('query-focus', [
    user(0, 'prior '.repeat(1000)), assistant(1, 'prior answer'),
    user(2, 'target'), assistant(3, `${'filler '.repeat(1000)}关键词 ${'suffix '.repeat(1000)}`),
    user(4, 'after'), assistant(5, 'after answer'),
  ]);
  const excerpt = await readSessionExcerpt({ conversationId: 'query-focus', query: '关键词', maxChars: 500 }, deps);
  assert.equal(excerpt.truncated, true);
  assert.equal(excerpt.returnedFromTurn, 1);
  assert.equal(excerpt.returnedToTurn, 3);
  assert.match(excerpt.messages.find(message => message.turn === 2 && message.role === 'assistant').content, /关键词/);
  assert.ok(excerpt.messages.reduce((count, message) => count + message.content.length, 0) <= 500);
});
