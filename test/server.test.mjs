import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { after, beforeEach, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { handoffMessages } from '../sidecars/archive_manager/handoff-locale.mjs';

const home = mkdtempSync(join(tmpdir(), 'archive-manager-test-'));
const agyDir = join(home, '.gemini', 'antigravity');
const dataDir = join(home, 'data');
const metaFile = join(dataDir, 'meta.json');
const preferencesFile = join(dataDir, 'preferences.json');
const dbFile = join(agyDir, 'conversation_summaries.db');
const routes = new Map();
const updateRoot = join(home, 'test-plugin');
mkdirSync(updateRoot);
writeFileSync(join(updateRoot, 'plugin.json'), JSON.stringify({ name:'archive-manager', version:'2.6.0-rc1' }));
let archivedCount;
let onProjectOrder;
const explorerCalls = [];
let commandOutput = '';
let invalidations;
let conversations;
let requests;
let failures;
let afterUpdate;
let ignoredUpdates;
let sparseUpdates;
let deleteReply;
let getReply;
let beforeRpc;
let createdCount;

const testBindings = Symbol.for('archive-manager-test');
globalThis[testBindings] = {
  routes,
  registerCount: (callback) => { archivedCount = callback; },
  registerOrder: (callback) => { onProjectOrder = callback; },
  explorerCalls, commandOutput: () => commandOutput,
  invalidateCount: () => { invalidations++; },
};

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'node:child_process' && context.parentURL?.endsWith('/server.mjs')) {
      return { url: `data:text/javascript,${encodeURIComponent(`
        export function execFile(file, args, options, done) {
          const fixture = globalThis[Symbol.for('archive-manager-test')];
          fixture.explorerCalls.push({ file, args, options });
          done(null, { stdout: fixture.commandOutput(), stderr: '' });
        }`)}`, shortCircuit: true };
    }
    if (specifier === './plugin-updater.mjs' && context.parentURL?.endsWith('/server.mjs')) {
      // Exercise the real update routes without targeting the checkout or restarting the test host.
      return { url: `data:text/javascript,${encodeURIComponent(`
        import { createPluginUpdater as create } from ${JSON.stringify(new URL(specifier, context.parentURL).href)};
        export const createPluginUpdater = options => create({
          ...options, pluginRoot: ${JSON.stringify(updateRoot)}, onRestart() {}
        });`)}`, shortCircuit: true };
    }
    if (specifier === 'sidecar_sdk') {
      return { url: `data:text/javascript,${encodeURIComponent(`
        export class SidecarApp {
          page() {}
          api(path, handler) { globalThis[Symbol.for('archive-manager-test')].routes.set(path, handler); }
          run() {}
        }`)}`, shortCircuit: true };
    }
    if (specifier === './sidebar_injector.mjs' && context.parentURL?.endsWith('/server.mjs')) {
      return { url: `data:text/javascript,${encodeURIComponent(`
        export function startSidebarInjector(callback, language, order) {
          const tools = globalThis[Symbol.for('archive-manager-test')];
          tools.registerCount(callback);
          tools.registerOrder(order);
          return { cleanup() {}, invalidateCount: tools.invalidateCount };
        }`)}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, request) => {
  const method = new URL(url).pathname.split('/').at(-1);
  const input = JSON.parse(request.body);
  requests.push({ method, input });
  if (beforeRpc) await beforeRpc(method, input);
  if (failures.has(`${method}:${input.conversationId || ''}`)) {
    return Response.json({ message: 'request rejected' }, { status: 500 });
  }
  const conv = conversations.get(input.conversationId);
  if (method === 'ListConversations') return Response.json({ conversations: [...conversations.values()] });
  if (method === 'GetUserStatus') return Response.json({ userStatus: { cascadeModelConfigData: {
    defaultOverrideModelConfig: { modelOrAlias: { model: 'MODEL_TEST' } },
    clientModelConfigs: [{ modelId: 'gemini-test', label: 'Gemini Test', modelOrAlias: { model: 'MODEL_TEST' } }],
  } } });
  if (method === 'CreateConversation') {
    const id = 'new-session-' + ++createdCount;
    addConversation(id);
    const created = conversations.get(id);
    created.annotations.title = input.title || id;
    created.metadata.projectId = input.projectId;
    created.metadata.tags = input.tags || [];
    return Response.json({ conversation: created });
  }
  if (method === 'GetConversation' && getReply) return getReply(input.conversationId);
  if (method === 'GetConversation') return conv ? Response.json(conv.topLevel ? conv : { conversation: conv }) : Response.json({ code: 'not_found' }, { status: 404 });
  if (method === 'UpdateConversation') {
    if (!ignoredUpdates.has(input.conversationId)) Object.assign(conv.annotations, input.annotations);
    afterUpdate?.(input.conversationId);
    if (sparseUpdates.has(input.conversationId)) {
      return Response.json({ conversation: { id: conv.id, state: conv.state } });
    }
    return Response.json(conv);
  }
  if (method === 'DeleteConversation') {
    if (deleteReply) return deleteReply(input.conversationId);
    conversations.delete(input.conversationId);
  }
  return Response.json({});
};

for (const key of ['HOME', 'USERPROFILE', 'ANTIGRAVITY_EXECUTABLE_DATA_DIR']) {
  process.env[key] = key === 'ANTIGRAVITY_EXECUTABLE_DATA_DIR' ? dataDir : home;
}
process.env.ANTIGRAVITY_CSRF_TOKEN = 'fixture-token';
const server = await import('../sidecars/archive_manager/server.mjs');
hooks.deregister();

beforeEach(() => {
  server.closeSummaryDb();
  conversations = new Map();
  requests = [];
  failures = new Set();
  ignoredUpdates = new Set();
  sparseUpdates = new Set();
  afterUpdate = null;
  deleteReply = null;
  getReply = null;
  beforeRpc = null;
  createdCount = 0;
  invalidations = 0;
  explorerCalls.length = 0;
  commandOutput = '';
  onProjectOrder?.([]);
  for (const file of [metaFile, preferencesFile, dbFile, join(dataDir, 'reading-positions.json'), join(dataDir, 'meta.json.tmp')]) {
    rmSync(file, { force: true });
  }
});

after(() => {
  server.closeSummaryDb();
  globalThis.fetch = originalFetch;
  delete globalThis[testBindings];
  rmSync(home, { force: true, recursive: true });
});

function addConversation(id, { archived = false, pinned = false, starred = false, days = 14, runState = 'RUN_STATE_IDLE', parentConversationId } = {}) {
  conversations.set(id, {
    id,
    annotations: { archived, pinned, starred, title: id },
    metadata: { parentConversationId },
    state: { runState, updateTime: new Date(Date.now() - days * 86400000).toISOString() },
  });
}

function call(path, input) {
  return routes.get(`/api/${path}`)(input);
}

function mutationIds(method) {
  return requests.filter((request) => request.method === method).map((request) => request.input.conversationId);
}

function testProject(context, id, value) {
  const path = join(home, '.gemini', 'config', 'projects', id + '.json');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify({ id, ...value }));
  context.after(() => rmSync(path, { force: true }));
}

test('official workspaces include empty projects and keep native order, excluding sidecar projects', async context => {
  testProject(context, 'older', { name: 'Older', folderUri: 'file:///d:/older' });
  testProject(context, 'empty', { name: 'Empty', projectResources: { resources: [{ folderUri: 'file:///D:/empty' }] } });
  testProject(context, 'internal', { name: 'Internal', sidecar: {} });
  onProjectOrder(['Empty', 'Older']);
  const { workspaces } = await call('workspaces', { locale: 'en' });
  const relevant = workspaces.filter(workspace => ['older', 'empty', 'internal', 'outside-of-project'].includes(workspace.projectId));
  assert.deepEqual(relevant.map(workspace => workspace.projectId), ['empty', 'older', 'outside-of-project']);
  assert.deepEqual(relevant[0].folders, ['file:///D:/empty']);
});

test('create resolves the selected model and verifies the annotation tags in the new workspace', async context => {
  testProject(context, 'new-workspace', { name: 'Empty Workspace' });
  const models = await call('models', { force: true, locale: 'en' });
  assert.equal(models.effectiveModelId, 'gemini-test');
  assert.equal(models.models[0].label, 'Gemini Test');
  const created = await call('create-conversation', {
    projectId: 'new-workspace', title: ' New Chat ', prompt: 'Start here', tags: [' alpha ', 'alpha'], model: 'gemini-test',
  });
  const callArgs = requests.find(request => request.method === 'CreateConversation').input;
  assert.deepEqual(callArgs, { title: 'New Chat', projectId: 'new-workspace', model: 'gemini-test', tags: ['alpha'], prompt: [{ text: 'Start here' }] });
  assert.deepEqual(conversations.get(created.conversation.id).annotations.tags, ['alpha']);
  const preview = await call('preview', { conversationId: created.conversation.id });
  assert.equal(preview.tagConflict, false);
  assert.deepEqual(created.warnings, []);
  await assert.rejects(call('create-conversation', { projectId: 'unknown-project' }));
  assert.equal(mutationIds('CreateConversation').length, 1);
});

test('transfer supports same and other workspaces, safe inheritance and a fresh idle check before archiving', async context => {
  testProject(context, 'src', { name: 'Source' });
  testProject(context, 'dst', { name: 'Target' });
  addConversation('transfer-origin', { pinned: true, starred: true });
  const source = conversations.get('transfer-origin');
  source.metadata.projectId = 'src';
  source.annotations.tags = ['tag'];
  source.annotations.conversationGroupId = 'group-test';
  writeFileSync(metaFile, JSON.stringify({ conversations: { [source.id]: { note: 'Keep note' } } }));
  writeTranscript(source.id, 'transcript_full.jsonl', [user(0, 'Fix the widget; token=private-example'),
    { type: 'PLANNER_RESPONSE', step_index: 1, content: 'Verified', input_tokens: 110, cache_read_tokens: 90 }]);
  const preview = await call('session-handoff-preview', { conversationId: source.id, locale: 'en' });
  assert.equal(preview.sourceProjectId, 'src');
  assert.match(preview.defaultPrompt, /Source/);
  assert.match(preview.defaultPrompt, /Fix the widget/);
  assert.doesNotMatch(preview.defaultPrompt, /private-example/);
  assert.equal(preview.stats.actualTokens, 200);

  const first = await call('transfer-conversation', { sourceId: source.id, targetProjectId: 'src', archiveSource: false, locale: 'en' });
  const firstConversation = conversations.get(first.conversation.id);
  assert.equal(firstConversation.metadata.projectId, 'src');
  assert.deepEqual(firstConversation.annotations.tags, ['tag']);
  assert.equal(firstConversation.annotations.starred, true);
  assert.equal(firstConversation.annotations.pinned, true);
  assert.equal(firstConversation.annotations.conversationGroupId, 'group-test');
  assert.equal(JSON.parse(readFileSync(metaFile, 'utf8')).conversations[firstConversation.id].note, 'Keep note');

  beforeRpc = method => {
    if (method === 'CreateConversation') source.state.runState = 'RUN_STATE_RUNNING';
  };
  const second = await call('transfer-conversation', { sourceId: source.id, targetProjectId: 'dst', locale: 'en' });
  assert.equal(conversations.get(second.conversation.id).metadata.projectId, 'dst');
  assert.equal(second.sourceArchived, false);
  assert.ok(second.warnings.length);
  assert.equal(source.annotations.archived, false);
  assert.match(requests.filter(request => request.method === 'CreateConversation').at(-1).input.prompt[0].text, /Target/);

  beforeRpc = null;
  source.state.runState = 'RUN_STATE_IDLE';
  const third = await call('transfer-conversation', { sourceId: source.id, targetProjectId: 'dst', prompt: 'Ready' });
  assert.equal(third.sourceArchived, true);
  assert.equal(source.annotations.archived, true);
});

test('transfer rejects child and pending Trash entries and retains the original if inheritance fails', async () => {
  addConversation('child', { parentConversationId: 'origin' });
  addConversation('indexed-child');
  addConversation('trash-moving');
  addConversation('origin', { pinned: true });
  mkdirSync(agyDir, { recursive: true });
  const db = new DatabaseSync(dbFile);
  db.exec(`
    CREATE TABLE conversation_summaries (
      conversation_id TEXT, step_count INTEGER, workspace_uris TEXT, preview TEXT, nesting_depth INTEGER
    );
    INSERT INTO conversation_summaries VALUES ('indexed-child', 1, '[]', '', 1);
  `);
  db.close();
  writeFileSync(metaFile, JSON.stringify({ conversations: {
    'trash-moving': { trash: { previousArchived: false, trashedAt: Date.now(), phase: 'moving' } },
  } }));
  for (const id of ['child', 'indexed-child', 'trash-moving']) {
    await assert.rejects(call('session-handoff-preview', { conversationId: id }));
    await assert.rejects(call('transfer-conversation', { sourceId: id }));
  }
  assert.equal(mutationIds('CreateConversation').length, 0);
  ignoredUpdates.add('new-session-1');
  const partial = await call('transfer-conversation', { sourceId: 'origin', prompt: 'Reviewed handoff' });
  assert.equal(partial.conversation.id, 'new-session-1');
  assert.equal(partial.sourceArchived, false);
  assert.ok(partial.warnings.length);
  assert.equal(conversations.get('origin').annotations.archived, false);
});

test('preferences validate context thresholds together and do not write on invalid updates', async () => {
  const defaults = await call('preferences', {});
  assert.equal(defaults.defaultNewSessionModel, '__current__');
  assert.equal(defaults.contextGuardMode, 'off');
  assert.equal(defaults.contextGuardStatus.effectiveState, 'disabled');
  assert.equal(defaults.contextGuardWarnPct, 75);
  assert.equal(defaults.contextGuardCriticalPct, 90);
  assert.equal(defaults.contextGuardComfortCap, 400000);
  const saved = await call('preferences', {
    contextGuardMode: 'on', contextGuardDelivery: 'hybrid', contextGuardWarnPct: 80,
    contextGuardCriticalPct: 94, contextGuardComfortCap: 512000, defaultNewSessionModel: 'gemini-test',
  });
  assert.equal(saved.contextGuardStatus.effectiveState, 'active');
  assert.equal(saved.defaultNewSessionModel, 'gemini-test');
  const disk = readFileSync(preferencesFile, 'utf8');
  await assert.rejects(call('preferences', { contextGuardWarnPct: 95 }));
  await assert.rejects(call('preferences', { contextGuardComfortCap: 100 }));
  await assert.rejects(call('preferences', { defaultNewSessionModel: 'bad model' }));
  assert.equal(readFileSync(preferencesFile, 'utf8'), disk);
});

test('storage health is loaded only when requested and sees conversation metadata', async () => {
  addConversation('health-main');
  const path = join(agyDir, 'conversations');
  mkdirSync(path, { recursive: true });
  writeFileSync(join(path, 'health-main.db'), Buffer.alloc(17));
  await call('preferences', {});
  assert.equal(mutationIds('ListConversations').length, 0);
  const health = await call('storage-health', { force: true });
  assert.equal(health.categories.main.bytes, 17);
  assert.equal(health.topConsumers.find(item => item.id === 'health-main')?.canPreview, true);
  await call('storage-health', {});
  assert.equal(mutationIds('ListConversations').length, 1);
});

test('time presets use local activity dates and half-open boundaries across a Sunday and a new year', async context => {
  context.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 0, 11, 12) });
  const entries = [
    ['november', new Date(2025, 10, 30, 23, 59, 59, 999)],
    ['december-start', new Date(2025, 11, 1)],
    ['prior-monday', new Date(2025, 11, 29)],
    ['prior-year-end', new Date(2025, 11, 31, 23, 59, 59, 999)],
    ['new-year', new Date(2026, 0, 1)],
    ['before-monday', new Date(2026, 0, 4, 23, 59, 59, 999)],
    ['monday', new Date(2026, 0, 5)],
    ['before-today', new Date(2026, 0, 10, 23, 59, 59, 999)],
    ['today', new Date(2026, 0, 11)],
    ['no-time', null],
  ];
  for (const [id, date] of entries) {
    addConversation(id);
    conversations.get(id).state.updateTime = date?.toISOString() ?? '';
  }
  const results = {
    today: ['today'],
    this_week: ['monday', 'before-today', 'today'],
    last_week: ['prior-monday', 'prior-year-end', 'new-year', 'before-monday'],
    this_month: ['new-year', 'before-monday', 'monday', 'before-today', 'today'],
    last_month: ['december-start', 'prior-monday', 'prior-year-end'],
    this_year: ['new-year', 'before-monday', 'monday', 'before-today', 'today'],
    older: ['november', 'december-start', 'prior-monday', 'prior-year-end'],
    unexpected: entries.map(([id]) => id),
  };
  for (const [timePreset, ids] of Object.entries(results)) {
    const result = await call('conversations', { tab: 'all', timePreset, pageSize: 50 });
    assert.deepEqual(result.items.map(({ id }) => id).sort(), ids.sort(), timePreset);
    assert.equal(result.counts.all, entries.length);
  }
});

test('time preset recomputes a retained snapshot after local midnight and composes with stale query IDs', async context => {
  const beforeMidnight = new Date(2026, 7, 1, 23, 59, 59);
  const atMidnight = new Date(2026, 7, 2);
  context.mock.timers.enable({ apis: ['Date'], now: beforeMidnight });
  const entries = [
    ['needle-yesterday', new Date(2026, 7, 1, 10)],
    ['needle-stale-month', new Date(2026, 6, 6)],
    ['different-stale-month', new Date(2026, 6, 9)],
    ['needle-stale-outside', new Date(2026, 5, 1)],
  ];
  for (const [id, date] of entries) {
    addConversation(id);
    conversations.get(id).state.updateTime = date.toISOString();
  }
  const options = { tab: 'all', timePreset: 'today', pageSize: 50 };
  const before = await call('conversations', options);
  assert.deepEqual(before.items.map(({ id }) => id), ['needle-yesterday']);
  const beforeGroups = await call('conversations', { ...options, grouped: true, snapshotId: before.snapshotId });
  assert.equal(beforeGroups.timePresetDay, '2026-08-01');
  assert.deepEqual(beforeGroups.groups.map(({ key, total }) => [key, total]), [['unassigned', 1]]);
  context.mock.timers.setTime(atMidnight.getTime());
  const after = await call('conversations', { ...options, snapshotId: before.snapshotId });
  assert.equal(after.total, 0);
  const afterGroup = await call('conversations', {
    ...options, grouped: true, projectKey: 'unassigned', snapshotId: before.snapshotId,
  });
  assert.equal(afterGroup.timePresetDay, '2026-08-02');
  assert.equal(afterGroup.total, 0);
  assert.equal(mutationIds('ListConversations').length, 1);
  const stale = await call('conversations', {
    tab: 'stale', staleDays: 7, snapshotId: before.snapshotId, pageSize: 50,
    includeMatchingIds: true, query: 'needle', timePreset: 'last_month',
  });
  assert.deepEqual(stale.items.map(({ id }) => id), ['needle-stale-month']);
  assert.deepEqual(stale.matchingIds, ['needle-stale-month']);
  assert.equal(stale.counts.stale, 3);
});

test('tag inventory reuses the visible snapshot and excludes trashed conversations and subagents', async () => {
  addConversation('one');
  addConversation('two', { archived: true, starred: true });
  addConversation('trash', { archived: true });
  addConversation('child', { parentConversationId: 'one' });
  addConversation('untagged');
  for (const id of ['one', 'two', 'trash', 'child']) conversations.get(id).annotations.tags = ['tag'];
  await call('trash', { conversationIds: ['trash'] });
  const listing = await call('conversations', { tab: 'all', grouped: true });
  const inventory = await call('tags', { snapshotId: listing.snapshotId });
  assert.equal(inventory.snapshotId, listing.snapshotId);
  assert.deepEqual(inventory.summary, { totalTags: 1, taggedCount: 2, untaggedCount: 1, totalCount: 3, conflictSessions: 0 });
  assert.deepEqual(inventory.tags.map(row => [row.name, row.activeCount, row.archivedCount, row.starredCount]), [['tag', 1, 1, 1]]);
  assert.equal(mutationIds('ListConversations').length, 1);
});

test('concurrent list and tag requests share one fresh snapshot even when an unpaged reader starts first', async () => {
  addConversation('shared');
  conversations.get('shared').annotations.tags = ['topic'];
  const [unpaged, paged, inventory] = await Promise.all([
    call('conversations', { tab: 'all' }),
    call('conversations', { tab: 'all', grouped: true }),
    call('tags', {}),
  ]);
  assert.equal(unpaged.snapshotId, paged.snapshotId);
  assert.equal(inventory.snapshotId, paged.snapshotId);
  assert.equal((await call('tags', { snapshotId: paged.snapshotId })).tags[0].name, 'topic');
  assert.equal(mutationIds('ListConversations').length, 1);
});

test('snapshot flights are locale-scoped and cleared when a shared load fails', async () => {
  failures.add('ListConversations:');
  const failed = await Promise.allSettled([
    call('tags', { locale: 'en' }), call('tags', { locale: 'en' }), call('tags', { locale: 'ja' }),
  ]);
  assert.ok(failed.every(result => result.status === 'rejected'));
  assert.equal(failed[0].reason, failed[1].reason);
  assert.notEqual(failed[0].reason.message, failed[2].reason.message);
  assert.equal(mutationIds('ListConversations').length, 2);
  failures.clear();
  const retried = await call('tags', { locale: 'en' });
  assert.ok(retried.snapshotId);
  assert.equal(mutationIds('ListConversations').length, 3);
});

test('an invalidated snapshot flight cannot replace or remove the new generation', async () => {
  const releases = [];
  beforeRpc = method => {
    if (method === 'ListConversations') return new Promise(resolve => releases.push(resolve));
  };
  const old = call('tags', {});
  onProjectOrder(['New project order']);
  const fresh = call('tags', {});
  releases[0]();
  const outdated = await old;
  const joined = call('tags', { snapshotId: outdated.snapshotId });
  const pending = releases.length;
  for (const release of releases.slice(1)) release();
  const [first, second] = await Promise.all([fresh, joined]);
  assert.equal(pending, 2);
  assert.notEqual(outdated.snapshotId, first.snapshotId);
  assert.equal(second.snapshotId, first.snapshotId);
});

test('bulk tag operations check native reads, preserve local conflicts and merge tags without truncation', async () => {
  for (const id of ['matching', 'conflict', 'too-many', 'ignored', 'changed']) addConversation(id, { archived: true });
  for (const conv of conversations.values()) conv.annotations.tags = ['old', 'keep'];
  conversations.get('matching').annotations.tags.push('target');
  conversations.get('too-many').annotations.tags = ['old', ...Array.from({ length: 21 }, (_, i) => 'name-' + i)];
  ignoredUpdates.add('ignored');
  afterUpdate = () => { conversations.get('changed').annotations.tags = ['keep']; };
  const stored = { conversations: { matching: { tags: ['old', 'keep', 'target'], note: 'preserve' }, conflict: { tags: ['old'] } } };
  writeFileSync(metaFile, JSON.stringify(stored));
  const result = await call('tags/rename', { oldTag: ' #old ', newTag: '#target' });
  assert.equal(result.merged, true);
  assert.deepEqual(result.succeeded, ['matching']);
  assert.deepEqual(result.unchanged, ['changed']);
  assert.deepEqual(result.skipped.map(({ code }) => code), ['tag_conflict']);
  assert.deepEqual(result.failed.map(({ id }) => id), ['too-many', 'ignored']);
  assert.deepEqual(conversations.get('matching').annotations.tags, ['target', 'keep']);
  assert.deepEqual(JSON.parse(readFileSync(metaFile)).conversations, {
    matching: { note: 'preserve' }, conflict: stored.conversations.conflict,
  });
  const deletion = await call('tags/delete', { tag: 'target' });
  assert.deepEqual(deletion.succeeded, ['matching']);
  assert.deepEqual(conversations.get('matching').annotations.tags, ['keep']);
  assert.equal(conversations.get('matching').annotations.archived, true);
  assert.deepEqual(mutationIds('DeleteConversation'), []);
});

test('bulk tag rename reconciles a lost write reply only when the host confirms the new tag', async () => {
  addConversation('lost-reply');
  conversations.get('lost-reply').annotations.tags = ['old'];
  writeFileSync(metaFile, JSON.stringify({ conversations: { 'lost-reply': { tags: ['old'], note: 'preserve' } } }));
  afterUpdate = () => { throw new Error('lost response'); };
  const result = await call('tags/rename', { oldTag: 'old', newTag: 'replacement' });
  assert.deepEqual(result.succeeded, ['lost-reply']);
  assert.deepEqual(JSON.parse(readFileSync(metaFile)).conversations['lost-reply'], { note: 'preserve' });
});

test('detail statistics target one verified conversation and reject unsafe identifiers', async () => {
  addConversation('detail-stats');
  const logs = join(agyDir, 'brain', 'detail-stats', '.system_generated', 'logs');
  mkdirSync(logs, { recursive: true });
  writeFileSync(join(logs, 'transcript_full.jsonl'), JSON.stringify({
    type: 'PLANNER_RESPONSE', content: 'test', input_tokens: 21, output_tokens: 9,
  }) + '\n');
  const detail = await call('conversation-detail-stats', { conversationId: 'detail-stats' });
  assert.equal(detail.telemetry.source, 'transcript');
  assert.equal(detail.telemetry.totalTokens, 30);
  assert.deepEqual(mutationIds('GetConversation'), ['detail-stats']);
  assert.deepEqual(mutationIds('ListConversations'), []);
  await assert.rejects(call('conversation-detail-stats', { conversationId: '../foo' }));
  await assert.rejects(call('conversation-detail-stats', { conversationId: 'CON' }));
});

test('delete sends idle conversations to the recycle bin and restores their original archive state', async () => {
  addConversation('active', { starred: true, pinned: true });
  addConversation('archived', { archived: true });
  writeFileSync(metaFile, JSON.stringify({ conversations: { active: { note: 'keep', tags: ['keep'] } } }));
  assert.equal((await call('delete', { conversationId: 'active' })).ok, true);
  assert.deepEqual((await call('delete-batch', { conversationIds: ['archived'] })).succeeded, ['archived']);
  const original = JSON.parse(readFileSync(metaFile)).conversations;
  assert.equal(original.active.trash.previousArchived, false);
  assert.equal(original.archived.trash.previousArchived, true);
  assert.deepEqual((await call('trash', { conversationIds: ['active'] })).succeeded, ['active']);
  assert.deepEqual(JSON.parse(readFileSync(metaFile)).conversations, original);
  const visible = await call('conversations', { tab: 'all' });
  assert.equal(visible.total, 0);
  assert.equal(visible.counts.trash, 2);
  assert.equal(await archivedCount(), 0);
  const bin = await call('conversations', { tab: 'trash' });
  assert.equal(bin.items.find(({ id }) => id === 'active').purgeAt, original.active.trash.trashedAt + 7 * 86400000);
  assert.deepEqual((await call('restore-trash', { conversationIds: ['active', 'archived'] })).succeeded, ['active', 'archived']);
  assert.equal(conversations.get('active').annotations.archived, false);
  assert.equal(conversations.get('archived').annotations.archived, true);
  assert.deepEqual(JSON.parse(readFileSync(metaFile)).conversations.active, { note: 'keep', tags: ['keep'] });
  assert.deepEqual(mutationIds('DeleteConversation'), []);
});

test('automatic cleanup waits 168 hours, skips changed state, and shares the restore queue', async () => {
  for (const id of ['expired', 'fresh', 'active', 'running', 'restored']) addConversation(id, { archived: true });
  await call('trash', { conversationIds: [...conversations.keys()] });
  conversations.get('active').annotations.archived = false;
  conversations.get('running').state.runState = 'RUN_STATE_RUNNING';
  const store = JSON.parse(readFileSync(metaFile));
  const expiry = store.conversations.expired.trash.trashedAt + 7 * 86400000;
  store.conversations.fresh.trash.trashedAt += 86400000;
  store.conversations.restored.trash.trashedAt -= 86400000;
  writeFileSync(metaFile, JSON.stringify(store));
  const restore = call('restore-trash', { conversationIds: ['restored'] });
  const early = server.sweepTrash(expiry - 1);
  await Promise.all([restore, early]);
  assert.deepEqual(mutationIds('DeleteConversation'), []);
  await server.sweepTrash(expiry + 3600000);
  assert.deepEqual(mutationIds('DeleteConversation'), ['expired']);
  assert.equal(conversations.has('restored'), true);
  assert.equal(conversations.has('active'), true);
  assert.equal(JSON.parse(readFileSync(metaFile)).conversations.active?.trash, undefined);
});

test('a trashed conversation reactivated in host returns to active and can be archived or trashed again', async () => {
  addConversation('reactivated');
  await call('trash', { conversationIds: ['reactivated'] });
  assert.equal((await call('conversations', { tab: 'trash' })).total, 1);

  conversations.get('reactivated').annotations.archived = false;
  assert.deepEqual((await call('conversations', { tab: 'active' })).items.map(x => x.id), ['reactivated']);
  assert.equal((await call('conversations', { tab: 'trash' })).total, 0);

  const archived = await call('set-archived', { conversationIds: ['reactivated'], archived: true });
  assert.deepEqual(archived.succeeded, ['reactivated']);
  assert.equal(conversations.get('reactivated').annotations.archived, true);
  assert.equal(JSON.parse(readFileSync(metaFile)).conversations.reactivated?.trash, undefined);

  assert.deepEqual((await call('trash', { conversationIds: ['reactivated'] })).succeeded, ['reactivated']);
  assert.equal((await call('conversations', { tab: 'trash' })).total, 1);
});

test('a lost archive confirmation can be reconciled without prematurely purging the conversation', async () => {
  addConversation('journal');
  afterUpdate = id => {
    failures.add(`GetConversation:${id}`);
    sparseUpdates.add(id);
  };
  assert.deepEqual((await call('trash', { conversationIds: ['journal'] })).succeeded, []);
  const pending = JSON.parse(readFileSync(metaFile)).conversations.journal.trash;
  assert.equal(pending.phase, 'moving');
  failures.clear();
  afterUpdate = null;
  await server.sweepTrash(Date.now());
  const committed = JSON.parse(readFileSync(metaFile)).conversations.journal.trash;
  assert.equal(committed.phase, undefined);
  assert.equal(committed.previousArchived, false);
  assert.deepEqual(mutationIds('DeleteConversation'), []);
});

test('permanent deletion requires a committed trash marker and verified host metadata', async () => {
  addConversation('ordinary-archive', { archived: true });
  addConversation('malformed', { archived: true });
  await call('trash', { conversationIds: ['malformed'] });
  conversations.get('malformed').metadata = [];
  const result = await call('purge-trash', { conversationIds: ['ordinary-archive', 'malformed'] });
  assert.deepEqual(result.succeeded, []);
  assert.equal(result.failed[0].code, 'not_in_trash');
  assert.deepEqual(mutationIds('DeleteConversation'), []);
});

test('the sweep clears obsolete pending operations only on explicit native absence', async () => {
  const pending = phase => ({ note: 'keep', trash: { previousArchived: false, trashedAt: Date.now(), phase } });
  writeFileSync(metaFile, JSON.stringify({ conversations: { gone: pending('moving'), unknown: pending('restoring') } }));
  getReply = id => id === 'gone' ? Response.json({ code: 'not_found' }, { status: 404 }) : Response.json({}, { status: 404 });
  await server.sweepTrash();
  const { conversations: entries } = JSON.parse(readFileSync(metaFile));
  assert.deepEqual(entries.gone, { note: 'keep' });
  assert.equal(entries.unknown.trash.phase, 'restoring');
  assert.deepEqual(mutationIds('DeleteConversation'), []);
});

test('an interrupted restore remains recoverable after its original deadline', async () => {
  addConversation('pending-restore');
  const request = { conversationIds: ['pending-restore'] };
  await call('trash', request);
  const data = JSON.parse(readFileSync(metaFile));
  const marker = data.conversations['pending-restore'].trash;
  marker.trashedAt -= 8 * 86400000;
  writeFileSync(metaFile, JSON.stringify(data));
  afterUpdate = id => {
    sparseUpdates.add(id);
    failures.add(`GetConversation:${id}`);
  };
  assert.equal((await call('restore-trash', request)).ok, false);
  assert.equal(JSON.parse(readFileSync(metaFile)).conversations['pending-restore'].trash.phase, 'restoring');
  await server.sweepTrash();
  assert.deepEqual(mutationIds('DeleteConversation'), []);
  failures.clear();
  await server.sweepTrash();
  assert.equal(conversations.get('pending-restore').annotations.archived, false);
  assert.equal(Object.hasOwn(JSON.parse(readFileSync(metaFile)).conversations, 'pending-restore'), false);
});

test('grouped lists count the full filtered result before loading pages for one workspace', async () => {
  for (let i = 0; i < 54; i++) {
    addConversation(`needle-${i}`, { days: i });
    conversations.get(`needle-${i}`).metadata.projectId = i < 53 ? 'A' : 'B';
  }
  addConversation('outside');
  const input = { tab: 'active', grouped: true, pageSize: 50, query: 'needle', searchClientId: 'grouped' };
  const first = await call('conversations', { ...input, searchSequence: 1 });
  assert.deepEqual(first.items, []);
  assert.deepEqual(first.groups.map(({ key, total }) => [key, total]), [['project:A', 53], ['project:B', 1]]);
  const pages = [];
  for (const page of [1, 2]) {
    const response = await call('conversations', {
      ...input, projectKey: 'project:A', snapshotId: first.snapshotId, page, searchSequence: page + 1,
    });
    pages.push(response.items);
  }
  assert.deepEqual(pages.map(page => page.length), [50, 3]);
  assert.equal(new Set(pages.flat().map(({ id }) => id)).size, 53);
  assert.equal(mutationIds('ListConversations').length, 1);
});

test('workspace headers follow native order and always place unassigned last', async () => {
  const projects = join(home, '.gemini', 'config', 'projects');
  mkdirSync(projects, { recursive: true });
  for (const id of ['A', 'B']) writeFileSync(join(projects, id + '.json'), JSON.stringify({ id, name: id }));
  for (const [id, days, projectId] of [['recent-unassigned', 0], ['a', 1, 'A'], ['b', 15, 'B']]) {
    addConversation(id, { days });
    if (projectId) conversations.get(id).metadata.projectId = projectId;
  }
  const initial = await call('conversations', { tab: 'all', grouped: true });
  onProjectOrder?.(['B', 'A']);
  const reordered = await call('conversations', { tab: 'all', grouped: true, snapshotId: initial.snapshotId });
  assert.notEqual(reordered.snapshotId, initial.snapshotId);
  assert.deepEqual(reordered.groups.map(group => group.key), ['project:B', 'project:A', 'unassigned']);
  for (const id of ['A', 'B']) rmSync(join(projects, id + '.json'));
});

test('workspace URI fallback recognizes nested project resources and ignores sidecar projects', async () => {
  const projects = join(home, '.gemini', 'config', 'projects');
  mkdirSync(projects, { recursive: true });
  const path = join(projects, 'time-known.json');
  const virtual = join(projects, 'time-virtual.json');
  const workspace = 'file:///d:/Example%20Workspace';
  writeFileSync(path, JSON.stringify({ id: 'time-known', name: 'Known',
    projectResources: { resources: [{ folderUri: workspace }] } }));
  writeFileSync(virtual, JSON.stringify({ id: 'time-virtual', name: 'Virtual', sidecar: {} }));
  try {
    addConversation('via-workspace', { days: 20 });
    addConversation('virtual', { days: 1 });
    conversations.get('virtual').metadata.projectId = 'time-virtual';
    mkdirSync(agyDir, { recursive: true });
    const db = new DatabaseSync(dbFile);
    db.exec('CREATE TABLE conversation_summaries (conversation_id TEXT, step_count INTEGER, workspace_uris TEXT, preview TEXT)');
    db.prepare('INSERT INTO conversation_summaries VALUES (?, 0, ?, ?)').run('via-workspace', JSON.stringify([workspace]), '');
    db.close();
    const result = await call('conversations', { tab: 'all', grouped: true });
    assert.deepEqual(result.groups.map(group => group.label), ['Known', 'time-virtual']);
  } finally {
    rmSync(path);
    rmSync(virtual);
  }
});

test('preferences merge export path, language and retention without cleaning until a sweep', async () => {
  addConversation('due', { archived: true });
  const trashedAt = Date.now() - 4 * 86400000;
  writeFileSync(metaFile, JSON.stringify({ conversations: { due: { trash: {trashedAt, previousArchived: true} } } }));
  const dir = join(home, 'custom-exports');
  await call('preferences', { exportDir: dir, language: 'ja' });
  const result = await call('preferences', { trashRetentionDays: 3 });
  assert.deepEqual(result.trashSummary, { totalCount: 1, expiredCount: 1 });
  assert.equal(result.dueCount, 1);
  assert.equal(result.language, 'ja');
  assert.equal(result.exportDir, dir);
  const saved = readFileSync(preferencesFile, 'utf8');
  await assert.rejects(call('preferences', { exportDir: 'relative', trashRetentionDays: 7 }));
  await assert.rejects(call('preferences', { trashRetentionDays: 366 }));
  assert.equal(readFileSync(preferencesFile, 'utf8'), saved);
  assert.equal((await call('conversations', { tab: 'trash' })).items[0].purgeAt, trashedAt + 3 * 86400000);
  assert.deepEqual(mutationIds('DeleteConversation'), []);
  const exported = await call('export', { conversationId: 'due', saveToDisk: true });
  assert.equal(dirname(exported.savedPath), dir);
  assert.deepEqual(Object.keys(exported).sort(), ['filename', 'ok', 'savedPath']);
  assert.equal(readFileSync(exported.savedPath, 'utf8'),
    (await call('export', { conversationId: 'due' })).markdown);
  assert.equal((await call('reveal-file', {})).path, dir);
  await assert.rejects(call('sweep-trash', { maxExpiredCount: 0 }));
  await assert.rejects(call('sweep-trash', { expectedRetentionDays: 7 }));
  assert.deepEqual(mutationIds('DeleteConversation'), []);
  assert.deepEqual((await call('sweep-trash', {})).purged, ['due']);
  const reset = await call('preferences', { exportDir: null });
  assert.equal(reset.exportDir, reset.defaultExportDir);
  assert.equal(reset.trashRetentionDays, 3);
});

test('log paths come from validated IDs and prefer the raw logs directory', async () => {
  const dir = join(agyDir, 'brain', 'raw-test');
  const logs = join(dir, '.system_generated', 'logs');
  mkdirSync(dir, { recursive: true });
  assert.equal((await call('reveal-logs', { conversationId: 'raw-test' })).path, dir);
  mkdirSync(logs, { recursive: true });
  assert.equal((await call('reveal-logs', { conversationId: 'raw-test' })).path, logs);
  for (const id of ['../foo', 'CON', 'missing-id']) {
    await assert.rejects(call('reveal-logs', { conversationId: id }));
  }
  assert.equal(explorerCalls.length, 2);
  if (process.platform === 'win32') {
    const file = join(logs, 'name, with spaces.md');
    writeFileSync(file, 'test');
    await call('reveal-file', { path: file, isFile: true });
    assert.equal(explorerCalls.at(-1).file, 'explorer.exe');
    assert.deepEqual(explorerCalls.at(-1).args, [`/select,"${file}"`]);
    assert.equal(explorerCalls.at(-1).options.windowsVerbatimArguments, true);
  }
});

test('the Windows folder picker distinguishes cancellation and a Unicode path without writing preferences', {
  skip: process.platform !== 'win32',
}, async () => {
  assert.deepEqual(await call('pick-directory', {}), { cancelled: true });
  const chosen = join(home, '导出目录');
  commandOutput = chosen + '\r\n';
  assert.deepEqual(await call('pick-directory', {}), { path: chosen });
  assert.equal(existsSync(preferencesFile), false);
  assert.ok(explorerCalls.every(({ args }) => args.includes('-STA')));
});

test('statistics use the conversation snapshot and only inspect recognized IDs', async () => {
  addConversation('sized');
  const logs = join(agyDir, 'brain', 'sized', '.system_generated', 'logs');
  mkdirSync(logs, { recursive: true });
  const transcript = JSON.stringify({ type: 'USER_INPUT', source: 'USER_EXPLICIT', step_index: 0, content: 'test' }) + '\n';
  writeFileSync(join(logs, 'transcript_full.jsonl'), transcript);
  const listing = await call('conversations', { grouped: true });
  const { stats } = await call('conversation-stats', { snapshotId: listing.snapshotId, conversationIds: ['sized', '../outside'] });
  assert.equal(stats.sized.turnCount, 1);
  assert.equal(stats.sized.fileCount, 1);
  assert.equal(stats.sized.sizeBytes, Buffer.byteLength(transcript));
  assert.equal(Object.hasOwn(stats, '../outside'), false);
  assert.equal(mutationIds('ListConversations').length, 1);
});

test('language preference persists in a separate file and rejects unsupported values', async () => {
  const existingNotes = JSON.stringify({ conversations: { 'note-id': { note: '保留备注' } } });
  writeFileSync(metaFile, existingNotes);
  assert.equal((await call('preferences', { locale: 'en' })).language, null);
  assert.equal(existsSync(preferencesFile), false);

  assert.equal((await call('preferences', { language: 'en' })).language, 'en');
  assert.deepEqual(JSON.parse(readFileSync(preferencesFile, 'utf8')), { language: 'en' });
  assert.equal((await call('preferences', { locale: 'zh-CN' })).language, 'en');
  for (const language of ['fr', 'EN', null, 1, ['en']]) {
    await assert.rejects(call('preferences', { locale: 'en', language }), /Unsupported language/);
  }
  assert.equal((await call('preferences', {})).language, 'en');
  assert.equal((await call('preferences', { locale: 'en', language: 'zh-CN' })).language, 'zh-CN');
  assert.deepEqual(JSON.parse(readFileSync(preferencesFile, 'utf8')), { language: 'zh-CN' });
  for (const language of ['zh-TW', 'ja', 'ko']) {
    assert.equal((await call('preferences', { language })).language, language);
    assert.deepEqual(JSON.parse(readFileSync(preferencesFile, 'utf8')), { language });
    assert.equal((await call('preferences', { locale: 'en' })).language, language);
  }
  assert.equal(readFileSync(metaFile, 'utf8'), existingNotes);
  assert.deepEqual(readdirSync(dataDir).sort(), ['meta.json', 'preferences.json']);
});

test('invalid preference data stays on disk until a valid language is saved', async () => {
  const invalid = '{"language":"invalid"}';
  writeFileSync(preferencesFile, invalid);
  await assert.rejects(call('preferences', { locale: 'en' }), /Invalid format in the preferences file preferences\.json/);
  assert.equal(readFileSync(preferencesFile, 'utf8'), invalid);
  assert.equal((await call('preferences', { language: 'en' })).language, 'en');
  assert.equal((await call('preferences', {})).language, 'en');
});

test('repairing other settings preserves the AI history privacy choices', async () => {
  writeFileSync(preferencesFile, JSON.stringify({
    themeAccent: 'invalid', aiHistoryMcpEnabled: false, aiHistoryIncludeArchived: false,
  }));
  const repaired = await call('preferences', { language: 'ko' });
  assert.deepEqual(repaired.aiHistoryStatus, { enabled: false, includeArchived: false, toolCount: 0 });
  assert.equal((await call('preferences', {})).aiHistoryMcpEnabled, false);
});

test('repairing unreadable or malformed AI history settings keeps tools off until explicitly enabled', async () => {
  for (const raw of ['{', '{"aiHistoryIncludeArchived":"false"}']) {
    writeFileSync(preferencesFile, raw);
    const repaired = await call('preferences', { language: 'ja' });
    assert.deepEqual(repaired.aiHistoryStatus, { enabled: false, includeArchived: false, toolCount: 0 });
    const enabled = await call('preferences', { aiHistoryMcpEnabled: true });
    assert.deepEqual(enabled.aiHistoryStatus, { enabled: true, includeArchived: false, toolCount: 4 });
  }
});

test('all five server dictionaries agree on keys, types, and translation function arity', () => {
  const source = readFileSync(new URL('../sidecars/archive_manager/server-locale.mjs', import.meta.url), 'utf8');
  const literal = source.slice(source.indexOf('const messages ='), source.indexOf('export function isSupportedLanguage'));
  const dictionaries = runInNewContext(literal + '\nmessages;', { UNASSIGNED_PROJECT: '', handoffMessages });
  const signature = dictionary => Object.keys(dictionary).sort().map(key => {
    const value = dictionary[key];
    return [key, typeof value, typeof value === 'function' ? value.length : null];
  });
  for (const locale of ['en', 'zh-TW', 'ja', 'ko']) {
    assert.ok(dictionaries[locale], locale);
    assert.deepEqual(signature(dictionaries[locale]), signature(dictionaries['zh-CN']), locale);
  }
});

test('concurrent requests keep independent languages in archive and delete safety errors', async () => {
  addConversation('running', { runState: 'RUN_STATE_RUNNING' });
  addConversation('pinned', { pinned: true });
  addConversation('upstream-error');
  failures.add('UpdateConversation:upstream-error');

  const archive = { conversationIds: ['pinned', 'upstream-error'], archived: true, staleDays: 7 };
  const [english, chinese, traditional, japanese] = await Promise.all([
    call('set-archived', { ...archive, locale: 'en' }),
    call('set-archived', { ...archive, locale: 'zh-CN' }),
    call('set-archived', { ...archive, locale: 'zh-TW' }),
    call('set-archived', { ...archive, locale: 'ja' }),
    assert.rejects(call('delete', { conversationId: 'running', locale: 'zh-TW' }), /停止後再刪除/),
    assert.rejects(call('delete', { conversationId: 'running', locale: 'ja' }), /停止してから削除/),
    assert.rejects(call('delete', { conversationId: 'running', locale: 'en' }), /Stop it before deleting/),
    assert.rejects(call('delete', { conversationId: 'running', locale: 'ko' }), /중지한 뒤 삭제해 주세요/),
    assert.rejects(call('delete', { conversationId: 'running' }), /请先停止后再删除/),
  ]);
  assert.deepEqual(english.failed, [
    { id: 'pinned', error: 'The conversation is pinned' },
    { id: 'upstream-error', error: 'ConversationService.UpdateConversation failed: request rejected' },
  ]);
  assert.deepEqual(chinese.failed, [
    { id: 'pinned', error: '会话已置顶' },
    { id: 'upstream-error', error: 'ConversationService.UpdateConversation 失败: request rejected' },
  ]);
  assert.deepEqual(traditional.failed, [
    { id: 'pinned', error: '這個會話已置頂' },
    { id: 'upstream-error', error: 'ConversationService.UpdateConversation 失敗: request rejected' },
  ]);
  assert.deepEqual(japanese.failed, [
    { id: 'pinned', error: '会話はピン留めされています' },
    { id: 'upstream-error', error: 'ConversationService.UpdateConversation に失敗しました: request rejected' },
  ]);
  assert.deepEqual(mutationIds('DeleteConversation'), []);
});

test('project labels and fallback titles follow the request without changing project filter values', async () => {
  addConversation('outside');
  delete conversations.get('outside').annotations.title;
  addConversation('named');
  conversations.get('named').annotations.title = '未命名会话';
  conversations.get('named').metadata.projectId = '实际项目';

  const [english, chinese] = await Promise.all([
    call('conversations', { tab: 'all', locale: 'en' }),
    call('conversations', { tab: 'all', locale: 'unsupported' }),
  ]);
  assert.deepEqual(new Set(english.projects), new Set(chinese.projects));
  assert.deepEqual(english.projects, ['未归属项目', '实际项目']);
  assert.deepEqual(chinese.projects, ['实际项目', '未归属项目']);
  assert.equal(english.projectLabels['未归属项目'], 'No project');
  assert.equal(chinese.projectLabels['未归属项目'], '未归属项目');
  const outside = english.items.find(({ id }) => id === 'outside');
  assert.equal(outside.project, '未归属项目');
  assert.equal(outside.projectLabel, 'No project');
  assert.equal(outside.title, 'Untitled conversation');
  const named = english.items.find(({ id }) => id === 'named');
  assert.equal(named.projectLabel, '实际项目');
  assert.equal(named.title, '未命名会话');
  for (const query of ['未归属项目', 'no project']) {
    const result = await call('conversations', { tab: 'all', locale: 'en', project: outside.project, query });
    assert.deepEqual(result.items.map(({ id }) => id), ['outside']);
  }
});

test('title and tag sorting follow the requested language', async () => {
  addConversation('alpha');
  conversations.get('alpha').annotations.tags = ['Alpha'];
  addConversation('china');
  Object.assign(conversations.get('china').annotations, { title: '中国', tags: ['中国'] });

  const [english, chinese] = await Promise.all([
    call('conversations', { tab: 'all', sort: 'title', locale: 'en' }),
    call('conversations', { tab: 'all', sort: 'title' }),
  ]);
  assert.deepEqual(english.items.map(({ id }) => id), ['alpha', 'china']);
  assert.deepEqual(chinese.items.map(({ id }) => id), ['china', 'alpha']);
  assert.deepEqual(english.allTags, ['Alpha', '中国']);
  assert.deepEqual(chinese.allTags, ['中国', 'Alpha']);
});

test('archive records only actual changes and keeps per-item failures', async () => {
  addConversation('active');
  addConversation('archived', { archived: true });
  addConversation('failed');
  addConversation('running', { runState: 'RUN_STATE_RUNNING' });
  addConversation('unknown', { runState: null });
  failures.add('UpdateConversation:failed');

  const result = await call('set-archived', {
    conversationIds: ['active', 'archived', 'failed', 'running', 'unknown', 'active', 'missing'],
    archived: true,
  });

  assert.equal(result.ok, false);
  assert.deepEqual(result.succeeded, ['active']);
  assert.deepEqual(result.unchanged, ['archived']);
  assert.deepEqual(result.failed.map(({ id }) => id), ['failed', 'running', 'unknown', 'missing']);
  assert.deepEqual(result.changes, [{ id: 'active', previousArchived: false, archived: true }]);
  assert.deepEqual(mutationIds('UpdateConversation'), ['active', 'failed']);
  assert.equal(invalidations, 1);
});

test('archive serializes concurrent requests so only one records the same transition', async () => {
  addConversation('same');
  const input = { conversationIds: ['same'], archived: true };

  const [first, second] = await Promise.all([call('set-archived', input), call('set-archived', input)]);

  assert.deepEqual(first.changes, [{ id: 'same', previousArchived: false, archived: true }]);
  assert.deepEqual(second.changes, []);
  assert.deepEqual(second.unchanged, ['same']);
  assert.deepEqual(mutationIds('UpdateConversation'), ['same']);
  assert.equal(invalidations, 1);
});

for (const operation of ['archive', 'archive with a Trash marker', 'tag rename', 'trash']) {
  test(`${operation} bounds concurrent writes and returns results in input order`, async () => {
    const ids = Array.from({ length: 7 }, (_, index) => `job-${index}`);
    for (const id of ids) {
      addConversation(id);
      conversations.get(id).annotations.tags = ['old'];
    }
    const stored = Object.fromEntries(ids.map(id => [id, { tags: ['old'], note: id }]));
    const reconcilesTrash = operation === 'archive with a Trash marker';
    if (reconcilesTrash) stored[ids[1]].trash = { trashedAt: Date.now(), previousArchived: false };
    writeFileSync(metaFile, JSON.stringify({ conversations: stored }));
    const completed = [];
    let active = 0;
    let peak = 0;
    beforeRpc = async (method, input) => {
      if (method !== 'UpdateConversation') return;
      peak = Math.max(peak, ++active);
      await delay(input.conversationId === ids[0] ? 60 : 5);
      completed.push(input.conversationId);
      active--;
    };
    const result = operation.startsWith('archive') ? await call('set-archived', { conversationIds: ids, archived: true })
      : operation === 'tag rename' ? await call('tags/rename', { oldTag: 'old', newTag: 'replacement' })
      : await call('trash', { conversationIds: ids });
    const serial = operation === 'trash' || reconcilesTrash;
    assert.equal(peak, serial ? 1 : 4);
    if (serial) assert.deepEqual(completed, ids);
    else assert.notEqual(completed[0], ids[0]);
    assert.deepEqual(result.succeeded, ids);
    if (operation === 'tag rename') {
      assert.deepEqual(JSON.parse(readFileSync(metaFile, 'utf8')).conversations,
        Object.fromEntries(ids.map(id => [id, { note: id }])));
    }
    if (reconcilesTrash) {
      delete stored[ids[1]].trash;
      assert.deepEqual(JSON.parse(readFileSync(metaFile, 'utf8')).conversations, stored);
    }
  });
}

test('undo restores each recorded prior state, skips already-restored IDs and rejects invalid records', async () => {
  addConversation('restore', { archived: true, runState: 'RUN_STATE_RUNNING' });
  addConversation('rearchive');
  addConversation('already-restored');
  await assert.rejects(call('set-archived', {
    undo: [{ id: 'rearchive', previousArchived: false, archived: false }],
  }));
  const result = await call('set-archived', { undo: [
    { id: 'restore', previousArchived: false, archived: true },
    { id: 'rearchive', previousArchived: true, archived: false },
    { id: 'already-restored', previousArchived: false, archived: true },
  ] });

  assert.equal(result.ok, true);
  assert.equal(result.archived, null);
  assert.deepEqual(result.succeeded, ['restore', 'rearchive']);
  assert.deepEqual(result.unchanged, ['already-restored']);
  assert.deepEqual(result.changes, [
    { id: 'restore', previousArchived: true, archived: false },
    { id: 'rearchive', previousArchived: false, archived: true },
  ]);
  assert.deepEqual(mutationIds('UpdateConversation'), ['restore', 'rearchive']);
});

test('stale candidates are rechecked against the same native eligibility used by the list', async () => {
  addConversation('eligible');
  addConversation('already', { archived: true });
  addConversation('pinned', { pinned: true });
  addConversation('starred', { starred: true });
  addConversation('running', { runState: 'RUN_STATE_CANCELLING' });
  addConversation('recent', { days: 2 });
  addConversation('unknown', { runState: 'RUN_STATE_FUTURE' });
  addConversation('child', { parentConversationId: 'eligible' });

  const list = await call('conversations', { tab: 'stale', staleDays: 7 });
  assert.deepEqual(list.items.map(({ id }) => id), ['eligible']);
  assert.equal(list.counts.stale, 1);
  const result = await call('set-archived', { conversationIds: [...conversations.keys()], archived: true, staleDays: 7 });
  assert.deepEqual(result.succeeded, ['eligible']);
  assert.deepEqual(result.failed.map(({ id }) => id), ['already', 'pinned', 'starred', 'running', 'recent', 'unknown', 'child']);
  assert.deepEqual(mutationIds('UpdateConversation'), ['eligible']);
});

test('later stale candidates are refreshed when native state changes during a batch', async () => {
  addConversation('first');
  addConversation('pinned-during-batch');
  addConversation('started-during-batch');
  addConversation('became-recent');
  afterUpdate = (id) => {
    if (id !== 'first') return;
    conversations.get('pinned-during-batch').annotations.pinned = true;
    conversations.get('started-during-batch').state.runState = 'RUN_STATE_RUNNING';
    conversations.get('became-recent').state.updateTime = new Date().toISOString();
  };

  const result = await call('set-archived', { conversationIds: [...conversations.keys()], archived: true, staleDays: 7 });

  assert.deepEqual(result.succeeded, ['first']);
  assert.deepEqual(result.failed.map(({ id }) => id), ['pinned-during-batch', 'started-during-batch', 'became-recent']);
  assert.deepEqual(mutationIds('UpdateConversation'), ['first']);
});

test('an update response with unchanged native state does not create an undo record', async () => {
  addConversation('ignored');
  ignoredUpdates.add('ignored');

  const result = await call('set-archived', { conversationIds: ['ignored'], archived: true });

  assert.deepEqual(result.failed.map(({ id }) => id), ['ignored']);
  assert.deepEqual(result.succeeded, []);
  assert.deepEqual(result.changes, []);
  assert.equal(invalidations, 0);
});

test('an update reply without archive annotations is confirmed through a targeted read', async () => {
  addConversation('ignored-restore', { archived: true });
  addConversation('successful-archive');
  ignoredUpdates.add('ignored-restore');
  sparseUpdates.add('ignored-restore');
  sparseUpdates.add('successful-archive');

  const restore = await call('set-archived', { conversationIds: ['ignored-restore'], archived: false });
  const archive = await call('set-archived', { conversationIds: ['successful-archive'], archived: true });

  assert.deepEqual(restore.failed.map(({ id }) => id), ['ignored-restore']);
  assert.deepEqual(restore.changes, []);
  assert.deepEqual(archive.changes, [{ id: 'successful-archive', previousArchived: false, archived: true }]);
  assert.deepEqual(mutationIds('GetConversation'), ['ignored-restore', 'ignored-restore', 'successful-archive', 'successful-archive']);
  assert.equal(invalidations, 1);
});

test('delete only accepts an explicit idle state in either existing native response shape', async () => {
  addConversation('missing', { runState: null });
  addConversation('unknown', { runState: 'RUN_STATE_FUTURE' });
  addConversation('running', { runState: 'RUN_STATE_CANCELLING' });
  addConversation('idle');
  addConversation('top-level');
  conversations.get('top-level').topLevel = true;

  for (const id of ['missing', 'unknown', 'running', 'absent']) {
    await assert.rejects(call('delete', { conversationId: id }));
  }
  assert.equal((await call('delete', { conversationId: 'idle' })).ok, true);
  assert.equal((await call('delete', { conversationId: 'top-level' })).ok, true);
  assert.deepEqual(mutationIds('DeleteConversation'), []);
  assert.deepEqual(mutationIds('UpdateConversation'), ['idle', 'top-level']);
});

test('damaged metadata stays on disk and prevents moving or purging a session', async () => {
  addConversation('damaged');
  const damaged = '{"conversations": {"damaged": {"tags": [1]}}}';
  writeFileSync(metaFile, damaged);

  const list = await call('conversations', { tab: 'all' });
  assert.equal(list.items.length, 1);
  assert.ok(list.warnings.some((warning) => /meta\.json/.test(warning)));
  await assert.rejects(call('meta/update', { conversationId: 'damaged', note: 'new' }), /meta\.json/);
  const updated = await call('meta/update', { conversationId: 'damaged', pinned: true });
  assert.equal(updated.ok, true);
  await assert.rejects(call('delete', { conversationId: 'damaged' }), /meta\.json/);
  assert.equal((await call('purge-trash', { conversationIds: ['damaged'] })).ok, false);
  assert.deepEqual(mutationIds('DeleteConversation'), []);
  assert.equal(readFileSync(metaFile, 'utf8'), damaged);
});

test('metadata preserves valid extra fields and avoids creating a file for annotation-only updates', async () => {
  addConversation('meta');
  await call('meta/update', { conversationId: 'meta', pinned: true });
  assert.equal(existsSync(metaFile), false);

  const store = { schema: 1, conversations: { meta: { tags: ['existing'], extra: 'keep' }, other: { note: 'retain' } } };
  writeFileSync(metaFile, JSON.stringify(store));
  const unrelatedTemp = join(dataDir, 'meta.json.tmp');
  writeFileSync(unrelatedTemp, 'unrelated');
  await call('meta/update', { conversationId: 'meta', note: ' updated ' });

  store.conversations.meta.note = 'updated';
  assert.deepEqual(JSON.parse(readFileSync(metaFile, 'utf8')), store);
  assert.equal(readFileSync(unrelatedTemp, 'utf8'), 'unrelated');
  assert.deepEqual(readdirSync(dataDir).sort(), ['meta.json', 'meta.json.tmp']);
});

test('sidebar count uses only native conversations and propagates upstream errors', async () => {
  addConversation('visible', { archived: true });
  addConversation('child', { archived: true, parentConversationId: 'visible' });
  addConversation('active');
  mkdirSync(agyDir, { recursive: true });
  writeFileSync(dbFile, 'invalid sqlite');
  writeFileSync(metaFile, 'invalid meta');

  assert.equal(await archivedCount(), 1);
  assert.deepEqual(requests.map(({ method }) => method), ['ListConversations']);
  failures.add('ListConversations:');
  await assert.rejects(archivedCount(), /request rejected/);
});

function writeTranscript(id, filename, steps) {
  const path = join(agyDir, 'brain', id, '.system_generated', 'logs', filename);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, steps.map((step) => typeof step === 'string' ? step : JSON.stringify(step)).join('\n'));
}

function user(step_index, content) {
  return { type: 'USER_INPUT', source: 'USER_EXPLICIT', step_index, content };
}

function reply(step_index, content) {
  return { type: 'PLANNER_RESPONSE', step_index, content };
}

test('role name preferences normalize Unicode names, patch independently and reset by removing the keys', async () => {
  const exportDir = join(home, 'role-exports');
  const base = { locale: 'en', language: 'ja', exportDir, themeAccent: 'violet' };
  await call('preferences', base);
  const first = await call('preferences', { userDisplayName: '  🌙  Team\u00a0 Lead  ' });
  assert.equal(first.userDisplayName, '🌙 Team Lead');
  assert.equal(first.assistantDisplayName, '');
  const assistantDisplayName = '🤖'.repeat(32);
  const second = await call('preferences', { assistantDisplayName });
  assert.equal(second.userDisplayName, first.userDisplayName);
  assert.equal(second.assistantDisplayName, assistantDisplayName);
  assert.equal((await call('preferences', {})).language, 'ja');
  await call('preferences', { userDisplayName: null, assistantDisplayName: '  ' });
  assert.deepEqual(JSON.parse(readFileSync(preferencesFile, 'utf8')), { language: 'ja', exportDir, themeAccent: 'violet' });
});

test('role name input rejects controls and invalid types or lengths without changing preferences', async () => {
  await call('preferences', { language: 'ja' });
  const original = readFileSync(preferencesFile, 'utf8');
  for (const invalid of ['a'.repeat(33), 'one\ntwo', 'one\rtwo', 'one\u0000two', 'one\u0085two', 42, {}]) {
    await assert.rejects(call('preferences', {
      locale: 'en', language: 'en', userDisplayName: 'valid', assistantDisplayName: invalid,
    }), /Card display names/);
    assert.equal(readFileSync(preferencesFile, 'utf8'), original);
  }
  const corrupt = '{"language":"ja","assistantDisplayName":false}';
  writeFileSync(preferencesFile, corrupt);
  await assert.rejects(call('preferences', { locale: 'en' }), /Invalid format in the preferences file/);
  assert.equal(readFileSync(preferencesFile, 'utf8'), corrupt);
});

test('Markdown exports use custom role text and preserve each locale default after clearing', async () => {
  const id = 'custom-roles';
  addConversation(id);
  writeTranscript(id, 'transcript_full.jsonl', [user(0, 'Sample question'), reply(1, 'Sample reply')]);
  await call('preferences', { userDisplayName: 'Leader', assistantDisplayName: '🌿 Helper' });
  const custom = await call('export', { conversationId: id, locale: 'ko' });
  assert.deepEqual(custom.markdown.match(/^## .+$/gm), ['## Leader', '## 🌿 Helper']);
  assert.ok(custom.markdown.includes('Sample question\n') && custom.markdown.includes('Sample reply\n'));

  await call('preferences', { userDisplayName: 'Reviewer #', assistantDisplayName: '**Helper**' });
  const literal = await call('export', { conversationId: id, locale: 'en' });
  assert.deepEqual(literal.markdown.match(/^## .+$/gm), ['## Reviewer \\#', '## \\*\\*Helper\\*\\*']);

  await call('preferences', { userDisplayName: '', assistantDisplayName: null });
  for (const [locale, expected] of [
    ['zh-CN', ['## 👤 用户', '## 🤖 助手']],
    ['en', ['## 👤 User', '## 🤖 Assistant']],
    ['zh-TW', ['## 👤 使用者', '## 🤖 助理']],
    ['ja', ['## 👤 ユーザー', '## 🤖 アシスタント']],
    ['ko', ['## 👤 사용자', '## 🤖 어시스턴트']],
  ]) {
    const result = await call('export', { conversationId: id, locale });
    assert.deepEqual(result.markdown.match(/^## .+$/gm), expected);
  }
});

test('preview merges compatible partial transcripts without repeating text or leaking tool steps', async () => {
  addConversation('merge');
  writeTranscript('merge', 'transcript_full.jsonl', [user(0, '<USER_REQUEST>First</USER_REQUEST>'), '{ broken', reply(4, 'Last')]);
  writeTranscript('merge', 'transcript.jsonl', [user(0, 'First'), reply(1, 'Recovered'), { type: 'TOOL_CALL', content: 'secret' }, '{ broken']);

  const preview = await call('preview', { conversationId: 'merge' });
  assert.equal(preview.source, 'transcript_full+transcript');
  assert.deepEqual(preview.messages.map(({ content }) => content), ['First', 'Recovered', 'Last']);
  assert.ok(preview.warnings.some((warning) => /transcript_full.*1/.test(warning)));
  assert.ok(preview.warnings.some((warning) => /transcript\.jsonl.*1/.test(warning)));
  const exp = await call('export', { conversationId: 'merge' });
  assert.ok(exp.markdown.includes(preview.source));
  for (const warning of preview.warnings) assert.ok(exp.markdown.includes(warning));
  assert.ok(!exp.markdown.includes('secret'));
});

test('preview groups tool-only steps with visible assistant messages and never crosses a user turn', async () => {
  addConversation('activity');
  const file = join(home, 'source.mjs');
  const planner = (step_index, tool_calls, content = '') => ({ type: 'PLANNER_RESPONSE', step_index, content, tool_calls });
  writeTranscript('activity', 'transcript_full.jsonl', [
    user(0, 'First'),
    planner(1, [{ name: 'apply_patch', args: { Path: file } }]),
    planner(2, [{ name: 'run_command', args: { CommandLine: 'test --token synthetic-hidden' } }], 'Checked'),
    planner(3, [{ name: 'read_file' }]),
    user(4, 'Second'),
    reply(5, 'Visible'),
  ]);
  const result = await call('preview', { conversationId: 'activity' });
  assert.equal(result.forkable, true);
  assert.deepEqual(result.messages.map(({ content }) => content), ['First', 'Checked', 'Second', 'Visible']);
  const activity = result.messages[1].activity;
  assert.equal(activity.toolCount, 3);
  assert.deepEqual(activity.tools.map(({ name, count }) => [name, count]), [['apply_patch', 1], ['run_command', 1], ['read_file', 1]]);
  assert.equal(activity.files[0].name, 'source.mjs');
  assert.equal(activity.files[0].path.replaceAll('\\', '/'), file.replaceAll('\\', '/'));
  assert.doesNotMatch(activity.commands[0], /synthetic-hidden/);
  assert.equal(Object.hasOwn(result.messages[3], 'activity'), false);
});

test('preview supplements compatible full messages with compact tool activity without duplicating calls', async () => {
  addConversation('activity-compact');
  writeTranscript('activity-compact', 'transcript_full.jsonl', [user(0, 'Ask'), reply(2, 'Complete')]);
  writeTranscript('activity-compact', 'transcript.jsonl', [
    user(0, 'Ask'), { type: 'PLANNER_RESPONSE', step_index: 1, tool_calls: [{ name: 'read_file' }] }, reply(2, 'Complete'),
  ]);
  const result = await call('preview', { conversationId: 'activity-compact' });
  assert.equal(result.source, 'transcript_full');
  assert.equal(result.messages[1].activity.toolCount, 1);
  assert.equal(result.messages[1].activity.tools[0].name, 'read_file');
});

test('nested fork previews recheck Trash after both lineage directions have been loaded', async () => {
  const [origin, branch, child] = [1, 2, 3].map(n =>
    '01234567-89ab-cdef-0123-456789abcde' + n);
  for (const id of [origin, branch, child]) addConversation(id);
  mkdirSync(agyDir, { recursive: true });
  const db = new DatabaseSync(dbFile);
  try {
    db.exec('CREATE TABLE conversation_summaries (conversation_id, step_count, workspace_uris, preview, raw_summary BLOB)');
    const add = db.prepare("INSERT INTO conversation_summaries VALUES (?, 1, '[]', '', ?)");
    add.run(branch, Buffer.concat([Buffer.from([194, 1, 36]), Buffer.from(origin)]));
    add.run(child, Buffer.concat([Buffer.from([194, 1, 36]), Buffer.from(branch)]));
  } finally { db.close(); }
  assert.equal((await call('preview', { conversationId: branch })).forkChildrenCount, 1);
  beforeRpc = (method, { conversationId }) => {
    if (method !== 'GetConversation' || conversationId !== origin) return;
    writeFileSync(metaFile, JSON.stringify({ conversations: {
      [child]: { trash: { previousArchived: false, trashedAt: Date.now(), phase: 'moving' } },
    } }));
  };
  const final = await call('preview', { conversationId: branch });
  assert.equal(final.forkParentExists, true);
  assert.equal(final.forkChildrenCount, 0);
  assert.equal(JSON.stringify(final).includes(child), false);
});

test('native forks show their visible origin, while side questions and hidden origins stay private', async () => {
  const origin = '01234567-89ab-cdef-0123-456789abcdef';
  addConversation(origin);
  conversations.get(origin).annotations.title = 'sk-test-abcdefghi1234567890';
  addConversation('native-fork', { parentConversationId: origin });
  addConversation('native-btw');
  mkdirSync(agyDir, { recursive: true });
  const db = new DatabaseSync(dbFile);
  try {
    db.exec('CREATE TABLE conversation_summaries (conversation_id, step_count, workspace_uris, preview, raw_summary)');
    const fork = Buffer.concat([Buffer.from([194, 1, 36]), Buffer.from(origin)]);
    const add = db.prepare("INSERT INTO conversation_summaries VALUES (?, 1, '[]', '', ?)");
    add.run('native-fork', fork);
    add.run('native-btw', Buffer.concat([fork, Buffer.from([176, 1, 22])]));
  } finally { db.close(); }
  const listed = (await call('conversations', { tab: 'active' })).items;
  const branch = listed.find(item => item.id === 'native-fork');
  assert.equal(listed.some(item => item.id === 'native-btw'), false);
  assert.equal(branch.forkParentId, origin);
  assert.equal(branch.forkParentExists, true);
  assert.doesNotMatch(branch.forkParentTitle, /abcdefghi/);
  assert.equal((await call('preview', { conversationId: 'native-fork' })).forkParentExists, true);
  writeFileSync(metaFile, JSON.stringify({ conversations: {
    [origin]: { trash: { trashedAt: Date.now(), previousArchived: false, phase: 'moving' } },
  } }));
  const hidden = await call('preview', { conversationId: 'native-fork' });
  assert.equal(hidden.forkParentExists, false);
  assert.equal(hidden.forkParentTitle, '');
  for (const id of ['native-fork', 'native-btw']) conversations.get(id).annotations.archived = true;
  const archived = (await call('conversations', { tab: 'archived' })).items;
  assert.deepEqual(archived.map(item => item.id), ['native-fork']);
});

test('descendant lineage counts visible forks, redacts titles, and applies the fork-only filter to a reused snapshot', async () => {
  const origin = 'ffeeddcc-bbaa-9988-7766-554433221100';
  const visible = Array.from({ length: 23 }, (_, index) => 'rank-' + String(index + 1).padStart(2, '0'));
  const privateIds = ['moving-fork', 'trashed-fork', 'aux-fork', 'deleted-fork'];
  addConversation(origin);
  // Keep the parent older than the dated children regardless of the day this test runs.
  conversations.get(origin).state.updateTime = '2026-11-30T10:00:00Z';
  addConversation('unrelated');
  for (const id of [...visible, ...privateIds.slice(0, -1)]) {
    addConversation(id, { archived: id === 'rank-23' || id === 'trashed-fork' });
    if (visible.includes(id)) conversations.get(id).state.updateTime = '2026-12-' + id.slice(-2) + 'T10:00:00Z';
  }
  conversations.get('rank-23').annotations.title = 'api_key=private-catalog-fixture-secret';
  writeFileSync(metaFile, JSON.stringify({ conversations: {
    'moving-fork': { trash: { previousArchived: false, trashedAt: Date.now(), phase: 'moving' } },
    'trashed-fork': { trash: { previousArchived: false, trashedAt: Date.now() } },
  } }));
  mkdirSync(agyDir, { recursive: true });
  const db = new DatabaseSync(dbFile);
  try {
    db.exec('CREATE TABLE conversation_summaries (conversation_id, step_count, workspace_uris, preview, raw_summary)');
    const fork = Buffer.concat([Buffer.from([194, 1, 36]), Buffer.from(origin)]);
    const add = db.prepare("INSERT INTO conversation_summaries VALUES (?, 1, '[]', '', ?)");
    for (const id of [...visible, ...privateIds]) {
      add.run(id, id === 'aux-fork' ? Buffer.concat([fork, Buffer.from([176, 1, 22])]) : fork);
    }
  } finally { db.close(); }
  const base = { tab: 'all', pageSize: 100 };
  const all = await call('conversations', base);
  const root = all.items.find(item => item.id === origin);
  const brief = await call('preview', { conversationId: origin });
  for (const item of [root, brief]) {
    assert.equal(item.forkChildrenCount, 23);
    assert.deepEqual(item.forkChildren.map(({ id }) => id), visible.slice().reverse().slice(0, 20));
    assert.equal(item.forkChildren[0].archived, true);
    assert.doesNotMatch(item.forkChildren[0].title, /fixture-secret/);
  }
  const forks = await call('conversations', { ...base, snapshotId: all.snapshotId, forkOnly: true, pageSize: 2 });
  assert.equal(forks.total, 24);
  assert.equal(forks.items.length, 2);
  const last = await call('conversations', { ...base, snapshotId: all.snapshotId, forkOnly: true, pageSize: 2, page: 12 });
  assert.equal(last.items.some(item => item.id === origin), true);
  assert.equal(mutationIds('ListConversations').length, 1);
});

test('size sorting measures filtered disk artifacts and returns deterministic byte counts', async () => {
  for (const id of ['big', 'small', 'older', 'unknown', 'outside']) addConversation(id);
  conversations.get('small').annotations.pinned = true;
  conversations.get('small').state.updateTime = '2026-12-09T10:00:00Z';
  conversations.get('older').state.updateTime = '2026-11-09T10:00:00Z';
  conversations.get('outside').annotations.archived = true;
  const directory = join(agyDir, 'conversations');
  mkdirSync(directory, { recursive: true });
  for (const [name, size] of [['big.db', 10], ['big.db-wal', 6], ['big.pb', 4], ['small.pb', 8], ['older.db', 8], ['outside.db', 99]]) {
    writeFileSync(join(directory, name), Buffer.alloc(size));
  }
  const first = await call('conversations', { tab: 'active', sort: 'size', page: 1, pageSize: 2 });
  assert.deepEqual(first.items.map(({ id, sizeBytes }) => [id, sizeBytes]), [['big', 20], ['small', 8]]);
  const second = await call('conversations', { tab: 'active', sort: 'size', page: 2, pageSize: 2, snapshotId: first.snapshotId });
  assert.deepEqual(second.items.map(({ id, sizeBytes }) => [id, sizeBytes]), [['older', 8], ['unknown', null]]);
  const ordinary = await call('conversations', { tab: 'active', sort: 'updated' });
  assert.equal(ordinary.items.every(item => !Object.hasOwn(item, 'sizeBytes')), true);
});

test('handoff fork routes default on and reject node-scoped requests when disabled', async () => {
  addConversation('opt-in-fork');
  writeTranscript('opt-in-fork', 'transcript_full.jsonl', [user(0, 'Initial request')]);
  const params = { sourceId: 'opt-in-fork', conversationId: 'opt-in-fork', upToStepIndex: 0, locale: 'en' };
  assert.equal((await call('preferences', {})).handoffForkEnabled, true);
  await assert.rejects(call('preferences', { handoffForkEnabled: 'true', locale: 'en' }), /Boolean/);
  assert.equal((await call('session-handoff-preview', params)).ok, true);
  assert.equal((await call('transfer-conversation', params)).ok, true);
  assert.equal(mutationIds('CreateConversation').length, 1);
  assert.equal((await call('preferences', { handoffForkEnabled: false })).handoffForkEnabled, false);
  for (const route of ['session-handoff-preview', 'transfer-conversation']) {
    await assert.rejects(call(route, params), /native Fork/i);
  }
  assert.equal(mutationIds('CreateConversation').length, 1);
  assert.equal((await call('preferences', { handoffForkEnabled: true })).handoffForkEnabled, true);
  assert.equal((await call('session-handoff-preview', params)).ok, true);
});

test('fork preview and submission isolate the chosen node and leave the original unarchived by default', async () => {
  addConversation('fork-origin');
  conversations.get('fork-origin').state.summary = 'Future summary';
  writeFileSync(metaFile, JSON.stringify({ conversations: { 'fork-origin': { note: 'Future note' } } }));
  writeTranscript('fork-origin', 'transcript_full.jsonl', [
    user(0, 'Initial request'), reply(2, 'First finding'), user(3, 'Chosen request'), reply(4, 'Future result'),
  ]);
  const body = { conversationId: 'fork-origin', upToStepIndex: 3, forkTurnLabel: 'Turn 2', forkTranscriptSource: 'transcript_full', locale: 'en' };
  const preview = await call('session-handoff-preview', body);
  assert.match(preview.defaultPrompt, /Turn 2/);
  assert.match(preview.defaultPrompt, /Chosen request/);
  assert.doesNotMatch(preview.defaultPrompt, /Future/);
  const transferred = await call('transfer-conversation', { ...body, sourceId: body.conversationId });
  assert.equal(transferred.sourceArchived, false);
  assert.equal(conversations.get('fork-origin').annotations.archived, false);
  assert.doesNotMatch(requests.find(({ method }) => method === 'CreateConversation').input.prompt[0].text, /Future/);
  await assert.rejects(call('transfer-conversation', { ...body, sourceId: body.conversationId, upToStepIndex: 39, prompt: 'Edited' }));
  await assert.rejects(call('transfer-conversation', { ...body, sourceId: body.conversationId, prompt: 'Edited',
    forkBoundary: { role: 'user', content: 'Different message at the same step', timestamp: '' } }));
  await assert.rejects(call('session-handoff-preview', { ...body, upToStepIndex: -1 }));
  assert.equal(mutationIds('CreateConversation').length, 1);
});

test('fork checks both mixed-transcript provenance and the existing Trash and child restrictions', async () => {
  addConversation('mixed');
  addConversation('child-fork', { parentConversationId: 'mixed' });
  addConversation('trashed-fork', { archived: true });
  writeFileSync(metaFile, JSON.stringify({ conversations: {
    'trashed-fork': { trash: { previousArchived: false, trashedAt: Date.now() } },
  } }));
  writeTranscript('mixed', 'transcript_full.jsonl', [user(0, 'Start'), reply(4, 'Later full')]);
  writeTranscript('mixed', 'transcript.jsonl', [user(0, 'Start'), reply(2, 'Compact only'), reply(4, 'Later full')]);
  const result = await call('preview', { conversationId: 'mixed' });
  assert.equal(result.forkable, true);
  assert.deepEqual(result.forkCompactSteps, [2]);
  const preview = await call('session-handoff-preview', { conversationId: 'mixed', upToStepIndex: 2, forkTranscriptSource: 'transcript' });
  assert.match(preview.defaultPrompt, /Compact only/);
  assert.doesNotMatch(preview.defaultPrompt, /Later full/);
  for (const sourceId of ['child-fork', 'trashed-fork']) {
    await assert.rejects(call('transfer-conversation', { sourceId, upToStepIndex: 0, prompt: 'Edited' }));
  }
  assert.equal(mutationIds('CreateConversation').length, 0);
});

test('transcript merge builds its text index only for missing step indices and rejects duplicated text', () => {
  const source = readFileSync(new URL('../sidecars/archive_manager/server.mjs', import.meta.url), 'utf8');
  const mergeCode = source.slice(source.indexOf('const COMPACT_TRUNCATION_RE'), source.indexOf('function loadFtsPreview'));
  const serialized = [];
  const merge = runInNewContext(mergeCode + '\nmergeTranscripts;', {
    JSON: { stringify(value) { serialized.push(value); return JSON.stringify(value); } },
  });
  const first = { role: 'user', content: 'First', stepIndex: 0 };
  const last = { role: 'assistant', content: 'End', stepIndex: 3 };
  const full = { indexable: true, messages: [first, last] };
  assert.deepEqual(Array.from(merge(full, full)), full.messages);
  assert.equal(serialized.length, 0);
  const extra = { role: 'assistant', content: 'Recovered', stepIndex: 1 };
  assert.deepEqual(Array.from(merge(full, { indexable: true, messages: [first, extra, last] })), [first, extra, last]);
  assert.equal(serialized.length, 3);
  assert.equal(merge(full, { indexable: true, messages: [first, { ...last, stepIndex: 1 }] }), null);
});

test('preview keeps readable full transcript text when overlapping indexes conflict', async () => {
  addConversation('conflict');
  writeTranscript('conflict', 'transcript_full.jsonl', [user(0, 'Different'), '{ broken']);
  writeTranscript('conflict', 'transcript.jsonl', [user(0, 'First'), reply(1, 'Recovered')]);

  const preview = await call('preview', { conversationId: 'conflict' });
  assert.equal(preview.source, 'transcript_full');
  assert.deepEqual(preview.messages.map(({ content }) => content), ['Different']);
  assert.ok(preview.warnings.some((warning) => /无法可靠对齐/.test(warning)));
  const exp = await call('export', { conversationId: 'conflict' });
  assert.ok(exp.markdown.includes('无法可靠对齐'));
});

test('preview stays silent when non-monotonic full logs already contain every compact message', async () => {
  addConversation('non-monotonic');
  writeTranscript('non-monotonic', 'transcript_full.jsonl', [user(10, 'First'), reply(1, 'Second')]);
  writeTranscript('non-monotonic', 'transcript.jsonl', [user(10, 'First'), reply(1, 'Second')]);

  const preview = await call('preview', { conversationId: 'non-monotonic' });
  assert.equal(preview.source, 'transcript_full');
  assert.deepEqual(preview.messages.map(({ content }) => content), ['First', 'Second']);
  assert.deepEqual(preview.warnings, []);
});

test('preview keeps the longer full answer when a compatible compact log clips it and supplies extra text', async () => {
  addConversation('clipped-answer');
  const fullAnswer = 'Long answer. The remaining details are available in the complete text.';
  writeTranscript('clipped-answer', 'transcript_full.jsonl', [user(0, 'First'), reply(2, fullAnswer), '{ broken']);
  writeTranscript('clipped-answer', 'transcript.jsonl', [user(0, 'First'), reply(2, 'Long answer.'), user(3, 'Extra')]);

  const preview = await call('preview', { conversationId: 'clipped-answer' });
  assert.equal(preview.source, 'transcript_full+transcript');
  assert.deepEqual(preview.messages.map(({ content }) => content), ['First', fullAnswer, 'Extra']);
  assert.ok(preview.warnings.some((warning) => /不完整/.test(warning)));
});

test('preview aligns middle-truncated compact transcripts without false warnings', async () => {
  const fullAnswer = 'Start of a long answer.\nMiddle body that was removed in compact logs.\nEnd of the long answer.';
  const compactAnswer = 'Start of a long answer.\n<truncated 46 bytes>\nEnd of the long answer.';

  addConversation('mid-trunc-clean');
  writeTranscript('mid-trunc-clean', 'transcript_full.jsonl', [user(0, 'First'), reply(2, fullAnswer)]);
  writeTranscript('mid-trunc-clean', 'transcript.jsonl', [user(0, 'First'), reply(2, compactAnswer)]);
  const clean = await call('preview', { conversationId: 'mid-trunc-clean' });
  assert.equal(clean.source, 'transcript_full');
  assert.deepEqual(clean.messages.map(({ content }) => content), ['First', fullAnswer]);
  assert.deepEqual(clean.warnings, []);

  addConversation('mid-trunc-merge');
  writeTranscript('mid-trunc-merge', 'transcript_full.jsonl', [user(0, 'First'), reply(2, fullAnswer), '{ broken']);
  writeTranscript('mid-trunc-merge', 'transcript.jsonl', [user(0, 'First'), reply(2, compactAnswer), user(3, 'Recovered')]);
  const merged = await call('preview', { conversationId: 'mid-trunc-merge' });
  assert.equal(merged.source, 'transcript_full+transcript');
  assert.deepEqual(merged.messages.map(({ content }) => content), ['First', fullAnswer, 'Recovered']);
  assert.ok(!merged.warnings.some((warning) => /无法可靠对齐/.test(warning)));
});

test('FTS fallback identifies indexed excerpts as potentially incomplete', async () => {
  addConversation('fts');
  mkdirSync(agyDir, { recursive: true });
  const db = new DatabaseSync(dbFile);
  db.exec('CREATE TABLE conversations_fts (conversation_id, chunk_index, user_body, agent_body)');
  db.prepare('INSERT INTO conversations_fts VALUES (?, ?, ?, ?)').run('fts', 0, 'User excerpt', 'Agent excerpt');
  db.close();

  const preview = await call('preview', { conversationId: 'fts' });
  assert.equal(preview.source, 'fts');
  assert.deepEqual(preview.messages.map(({ content }) => content), ['User excerpt', 'Agent excerpt']);
  assert.ok(preview.warnings.some((warning) => /不完整/.test(warning)));
});

test('preview can report an unreadable index without claiming indexed content', async () => {
  addConversation('unreadable-preview');
  mkdirSync(dbFile, { recursive: true });
  try {
    const preview = await call('preview', { conversationId: 'unreadable-preview' });
    assert.equal(preview.source, 'none');
    assert.deepEqual(preview.messages, []);
    assert.ok(preview.warnings.some((warning) => /无法读取全文索引/.test(warning)));
  } finally {
    rmdirSync(dbFile);
  }
});

test('Markdown exports translate labels and warnings in four languages while preserving user content', async () => {
  const id = 'bilingual-export';
  addConversation(id, { archived: true, pinned: true, starred: true });
  conversations.get(id).annotations.title = '保留标题';
  writeFileSync(metaFile, JSON.stringify({ conversations: { [id]: { tags: ['测试标签'], note: '用户备注' } } }));
  const prompt = '保留用户消息 / English / 日本語';
  const replyText = '保留助手回答\n\n```js\nconst value = "中文";\n```';
  writeTranscript(id, 'transcript.jsonl', [user(0, prompt), reply(1, replyText), '{ broken']);

  const chinese = await call('export', { conversationId: id, saveToDisk: true });
  const english = await call('export', { conversationId: id, locale: 'en', saveToDisk: true });

  const [traditional, japanese] = await Promise.all(['zh-TW', 'ja'].map(locale =>
    call('export', { conversationId: id, locale, saveToDisk: true })
  ));
  for (const [result, phrases] of [
    [chinese, ['**会话 ID**:', '**所属项目**: 未归属项目', '## 👤 用户', '## 🤖 助手']],
    [traditional, ['**會話 ID**:', '**所屬專案**: 未歸屬專案', '**封存狀態**: 已封存', '**標籤**: #测试标签',
      '**備註**: 用户备注', '**提示**: 內容來自精簡記錄', '## 👤 使用者', '## 🤖 助理']],
    [japanese, ['**会話 ID**:', '**プロジェクト**: プロジェクトなし', '**アーカイブ状態**: アーカイブ済み',
      '**タグ**: #测试标签', '**メモ**: 用户备注', '**警告**: 内容は簡略ログ', '## 👤 ユーザー', '## 🤖 アシスタント']],
    [english, ['**Conversation ID**:', '## 👤 User', '## 🤖 Assistant']],
  ]) {
    const markdown = readFileSync(result.savedPath, 'utf8');
    for (const phrase of ['# 保留标题', prompt, replyText, ...phrases]) {
      assert.ok(markdown.includes(phrase), phrase);
    }
  }
  assert.equal(new Set([chinese, english, traditional, japanese].map(result => result.filename)).size, 4);
  for (const phrase of [
    '**Project**: No project', '**Archive status**: Archived', '**Pin status**: Pinned',
    '**Star status**: Starred', '**Last updated**:', '**Tags**: #测试标签', '**Note**: 用户备注',
    '**Transcript source**: `transcript`', '**Warning**: This transcript is from the compact log and may be incomplete',
    '**Warning**: Could not parse 1 line in transcript.jsonl. The transcript may be incomplete',
    '# 保留标题', '## 👤 User', '保留用户消息', '## 🤖 Assistant', '保留助手回答',
  ]) {
    assert.ok(readFileSync(english.savedPath, 'utf8').includes(phrase), phrase);
  }
  assert.notEqual(english.filename, chinese.filename);
});

test('same-day exports use exclusive filenames and preserve successive snapshots', async () => {
  const id = 'exported';
  addConversation(id);
  writeTranscript(id, 'transcript_full.jsonl', [user(0, 'Earlier content')]);
  const first = await call('export', { conversationId: id, saveToDisk: true });
  writeTranscript(id, 'transcript_full.jsonl', [user(0, 'Later content')]);
  const [second, third] = await Promise.all([
    call('export', { conversationId: id, saveToDisk: true }),
    call('export', { conversationId: id, saveToDisk: true }),
  ]);

  assert.equal(new Set([first.filename, second.filename, third.filename]).size, 3);
  assert.match(readFileSync(first.savedPath, 'utf8'), /Earlier content/);
  assert.match(readFileSync(second.savedPath, 'utf8'), /Later content/);
});

test('AI history preferences default on, persist independently, and reject non-boolean values', async () => {
  const defaults = await call('preferences', {});
  assert.equal(defaults.aiHistoryMcpEnabled, true);
  assert.equal(defaults.aiHistoryIncludeArchived, true);
  assert.deepEqual(defaults.aiHistoryStatus, { enabled: true, includeArchived: true, toolCount: 4 });
  assert.equal(existsSync(preferencesFile), false);

  const disabled = await call('preferences', { aiHistoryMcpEnabled: false });
  assert.deepEqual(disabled.aiHistoryStatus, { enabled: false, includeArchived: true, toolCount: 0 });
  const excludeArchive = await call('preferences', { aiHistoryIncludeArchived: false, language: 'ja' });
  assert.deepEqual(excludeArchive.aiHistoryStatus, { enabled: false, includeArchived: false, toolCount: 0 });
  const persisted = readFileSync(preferencesFile, 'utf8');
  for (const input of [{ aiHistoryMcpEnabled: 'false' }, { aiHistoryIncludeArchived: 0 }, { aiHistoryMcpEnabled: null }]) {
    await assert.rejects(call('preferences', { locale: 'en', ...input }), /boolean/i);
  }
  assert.equal(readFileSync(preferencesFile, 'utf8'), persisted);
  const enabled = await call('preferences', { aiHistoryMcpEnabled: true });
  assert.deepEqual(enabled.aiHistoryStatus, { enabled: true, includeArchived: false, toolCount: 4 });
});

test('saving the panel setting withdraws the running MCP tools without restarting it', { timeout: 10000 }, async context => {
  const entry = fileURLToPath(new URL('../sidecars/archive_manager/history-mcp.mjs', import.meta.url));
  const child = spawn(process.execPath, [entry], {
    env: { ...process.env, ARCHIVE_MANAGER_DATA_DIR: dataDir },
    stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true,
  });
  const stopped = once(child, 'close');
  context.after(() => { if (child.exitCode === null) child.kill(); });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const notifications = [];
  async function readUntil(predicate) {
    for (;;) {
      const { value, done } = await lines.next();
      assert.equal(done, false, 'MCP exited before replying');
      const message = JSON.parse(value);
      if (message.method) notifications.push(message.method);
      if (predicate(message)) return message;
    }
  }
  function send(method, params, id) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    return id === undefined ? undefined : readUntil(message => message.id === id);
  }
  try {
    await send('initialize', { protocolVersion: '2025-03-26' }, 1);
    send('notifications/initialized');
    assert.equal((await send('tools/list', {}, 2)).result.tools.length, 4);
    await call('preferences', { aiHistoryMcpEnabled: false });
    assert.deepEqual((await send('tools/list', {}, 3)).result.tools, []);
    assert.equal((await send('tools/call', { name: 'search', arguments: {} }, 4)).result.isError, true);
    if (!notifications.includes('notifications/tools/list_changed')) {
      await readUntil(message => message.method === 'notifications/tools/list_changed');
    }
  } finally {
    child.stdin.end();
  }
  assert.equal((await stopped)[0], 0);
});

test('Markdown export preferences default off and explicit overrides keep the original format', async () => {
  addConversation('export-settings');
  conversations.get('export-settings').annotations.title = 'API token=synthetic-file-secret';
  writeTranscript('export-settings', 'transcript_full.jsonl', [user(0, 'Bearer synthetic-body-secret')]);
  const input = { conversationId: 'export-settings', locale: 'en' };
  const defaults = await call('preferences', {});
  assert.equal(defaults.exportRedactSecrets, false);
  assert.equal(defaults.exportFrontmatter, false);
  const original = await call('export', input);
  assert.match(original.markdown, /^# API token=synthetic-file-secret/u);
  await assert.rejects(call('preferences', { exportRedactSecrets: 'false' }));
  await call('preferences', { exportRedactSecrets: true, exportFrontmatter: true });
  const changed = await call('export', input);
  assert.match(changed.markdown, /^---\ntitle:/u);
  assert.doesNotMatch(changed.markdown + changed.filename, /synthetic-.*-secret/u);
  assert.deepEqual(await call('export', { ...input, redactSecrets: false, includeFrontmatter: false }), original);
  await assert.rejects(call('export', { ...input, includeFrontmatter: 1 }));
});

test('batch exports deduplicate selections, isolate failures and export only matching non-Trash tagged chats', async () => {
  const dir = join(home, 'Batch export folder');
  await call('preferences', { exportDir: dir, exportRedactSecrets: true });
  for (const id of ['first-export', 'second-export', 'trash-export']) {
    addConversation(id, { archived: id === 'trash-export', days: id === 'first-export' ? 2 : 1 });
    conversations.get(id).annotations.tags = ['Knowledge'];
  }
  writeFileSync(metaFile, JSON.stringify({ conversations: {
    'trash-export': { trash: { previousArchived: true, trashedAt: Date.now() } },
  } }));
  const first = await call('export-batch', { conversationIds: ['first-export', 'missing-export', 'first-export', 'second-export'], locale: 'en' });
  assert.equal(first.ok, true);
  assert.equal(first.totalRequested, 3);
  assert.equal(first.exportedCount, 2);
  assert.deepEqual(first.files.map(file => file.id), ['first-export', 'second-export']);
  assert.deepEqual(first.failed.map(file => file.id), ['missing-export']);
  assert.match(readFileSync(first.indexPath, 'utf8'), /\]\(\.\/001_/u);
  const second = await call('export-batch', { tag: 'Knowledge', locale: 'en' });
  assert.deepEqual(second.files.map(file => file.id), ['second-export', 'first-export']);
  const none = await call('export-batch', { tag: 'Unknown' });
  assert.equal(none.ok, false);
  assert.equal(none.batchDir, null);
  await assert.rejects(call('export-batch', { conversationIds: Array.from({ length: 101 }, (_, index) => 'safe-' + index) }));
  await assert.rejects(call('export-batch', { conversationIds: ['../invalid'] }));
});

test('single and batch Markdown exports honor the optional activity setting and explicit override', async () => {
  const id = 'optional-activity-export';
  addConversation(id);
  writeTranscript(id, 'transcript_full.jsonl', [
    user(0, 'Run the test'),
    { type: 'PLANNER_RESPONSE', step_index: 1, tool_calls: [{
      name: 'run_command', arguments: { CommandLine: 'echo token=synthetic-command-secret' },
    }] },
    reply(2, 'Done'),
  ]);
  const params = { conversationId: id, locale: 'en' };
  const defaults = await call('preferences', {});
  assert.equal(defaults.exportIncludeActivity, false);
  const original = await call('export', params);
  assert.doesNotMatch(original.markdown, /<details>/);
  await assert.rejects(call('preferences', { exportIncludeActivity: 'false', locale: 'en' }), /Boolean/);
  await assert.rejects(call('export', { ...params, includeActivity: 1 }), /Boolean/);
  await call('preferences', { exportIncludeActivity: true, exportDir: join(home, 'Activity exports') });
  const single = await call('export', params);
  assert.match(single.markdown, /<details>[\s\S]*run_command/u);
  assert.doesNotMatch(single.markdown, /synthetic-command-secret/u);
  assert.deepEqual(await call('export', { ...params, includeActivity: false }), original);
  const batch = await call('export-batch', { conversationIds: [id], locale: 'en' });
  assert.match(readFileSync(batch.files[0].savedPath, 'utf8'), /<details>/);
  assert.match(readFileSync(batch.indexPath, 'utf8'), /Assistant activity/);
  const plainBatch = await call('export-batch', { conversationIds: [id], locale: 'en', includeActivity: false });
  assert.doesNotMatch(readFileSync(plainBatch.indexPath, 'utf8'), /Assistant activity/);
  assert.equal(readFileSync(plainBatch.files[0].savedPath, 'utf8'), original.markdown);
});

test('reveal-storage prefers logs, then brain, database and annotations and never opens linked children', async t => {
  const id = 'reveal-locations';
  const brain = join(agyDir, 'brain', id);
  const logs = join(brain, '.system_generated', 'logs');
  const database = join(agyDir, 'conversations', id + '.db');
  const legacy = join(agyDir, 'conversations', id + '.pb');
  const annotations = join(agyDir, 'annotations', id + '.pbtxt');
  const outside = join(home, 'outside-storage-test');
  let linkedBrain = false;
  mkdirSync(logs, { recursive: true });
  mkdirSync(dirname(database), { recursive: true });
  mkdirSync(dirname(annotations), { recursive: true });
  mkdirSync(outside, { recursive: true });
  t.after(() => {
    if (linkedBrain) {
      rmSync(brain, { force: true });
    } else {
      for (const path of [logs, join(brain, '.system_generated'), brain]) {
        if (existsSync(path)) rmdirSync(path);
      }
    }
    for (const path of [database, legacy, annotations]) rmSync(path, { force: true });
    rmdirSync(outside);
  });
  writeFileSync(database, 'db specimen');
  writeFileSync(legacy, 'pb specimen');
  writeFileSync(annotations, 'annotation specimen');
  const params = { conversationId: id, locale: 'en' };
  for (const [fixture, isFile, remove] of [
    [logs, false, () => rmdirSync(logs)],
    [brain, false, () => { rmdirSync(join(brain, '.system_generated')); rmdirSync(brain); }],
    [database, true, () => rmSync(database)],
    [legacy, true, () => rmSync(legacy)],
    [annotations, true, () => rmSync(annotations)],
  ]) {
    const path = realpathSync(fixture);
    assert.equal((await call('reveal-storage', params)).path, path);
    assert.equal((await call('reveal-logs', params)).path, path);
    const args = explorerCalls.at(-1).args;
    if (process.platform === 'win32') assert.deepEqual(args, [isFile ? `/select,"${path}"` : `"${path}"`]);
    if (process.platform === 'darwin') assert.deepEqual(args, isFile ? ['-R', path] : [path]);
    if (process.platform !== 'win32' && process.platform !== 'darwin') assert.deepEqual(args, [isFile ? dirname(path) : path]);
    remove();
  }
  symlinkSync(outside, brain, process.platform === 'win32' ? 'junction' : 'dir');
  linkedBrain = true;
  await assert.rejects(call('reveal-storage', params), /No storage location/u);
  await assert.rejects(call('reveal-storage', { ...params, conversationId: '../outside' }), /valid conversation ID/u);
  await assert.rejects(call('reveal-logs', params));
  assert.equal(explorerCalls.length, 10);
});

test('a tag export truncates to the 100 most recently updated sessions and reports the full match count', async () => {
  await call('preferences', { exportDir: join(home, 'Tagged export cap') });
  for (let index = 0; index < 102; index++) {
    const id = 'cap-' + String(index).padStart(3, '0');
    addConversation(id, { days: 102 - index });
    conversations.get(id).annotations.tags = ['Tag cap'];
  }
  const result = await call('export-batch', { tag: 'Tag cap', locale: 'en' });
  assert.equal(result.totalRequested, 102);
  assert.equal(result.exportedCount, 100);
  assert.equal(result.files[0].id, 'cap-101');
  assert.equal(result.files.at(-1).id, 'cap-002');
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /102/u);
});

test('snapshot pages reuse native listing, deterministic ties and full filtered stale IDs', async () => {
  for (let n = 66; n >= 0; n--) {
    const id = String(n).padStart(3, '0');
    addConversation(id);
    conversations.get(id).state.updateTime = '2020-03-01T00:00:00Z';
    conversations.get(id).annotations.tags = n < 61 ? ['filter'] : ['excluded'];
  }
  const input = { tab: 'stale', locale: 'en', tag: 'filter', page: 1 };
  const first = await call('conversations', input);
  assert.equal(first.items.length, 50);
  assert.equal(first.pageSize, 50);
  assert.equal(first.total, 61);
  assert.equal(first.items[0].id, '000');
  assert.equal(first.matchingIds, undefined);
  assert.deepEqual(first.allTags, ['excluded', 'filter']);
  const second = await call('conversations', { ...input, page: 2, snapshotId: first.snapshotId, includeMatchingIds: true });
  assert.equal(second.items[0].id, '050');
  assert.equal(second.snapshotId, first.snapshotId);
  assert.equal(second.matchingIds.length, 61);
  assert.equal(second.counts.all, 67);
  assert.equal(mutationIds('ListConversations').length, 1);
  const chinese = await call('conversations', { ...input, snapshotId: first.snapshotId, locale: 'zh-CN' });
  assert.notEqual(chinese.snapshotId, first.snapshotId);
  await call('meta/update', { conversationId: '010', note: 'changed' });
  const changed = await call('conversations', { ...input, snapshotId: first.snapshotId });
  assert.notEqual(changed.snapshotId, first.snapshotId);
  const refreshed = await call('conversations', { ...input, refresh: true, snapshotId: changed.snapshotId });
  assert.notEqual(refreshed.snapshotId, changed.snapshotId);
  assert.equal((await call('conversations', { tab: 'all' })).items.length, 67);
});

test('stable project keys distinguish duplicate names and raw group IDs filter independently', async () => {
  const dir = join(home, '.gemini', 'config', 'projects');
  mkdirSync(dir, { recursive: true });
  for (const id of ['p1', 'p2']) {
    writeFileSync(join(dir, id + '.json'), JSON.stringify({ id, name: 'shared' }));
    addConversation(id);
    conversations.get(id).metadata.projectId = id;
    conversations.get(id).annotations.groupId = 'engineering';
  }
  mkdirSync(agyDir, { recursive: true });
  const db = new DatabaseSync(dbFile);
  db.exec('CREATE TABLE conversation_summaries (conversation_id, step_count, workspace_uris, preview)');
  const put = db.prepare('INSERT INTO conversation_summaries VALUES (?,0,?,?)');
  for (const path of ['file:///a/shared', 'file:///b/shared']) {
    addConversation(path);
    put.run(path, JSON.stringify([path]), '');
  }
  db.close();
  addConversation('outside');
  const data = { tab: 'all', page: 1, locale: 'en' };
  const result = await call('conversations', data);
  assert.deepEqual(new Set(result.projectOptions.map(x => x.key)), new Set(['project:p1','project:p2','workspace:file:///a/shared','workspace:file:///b/shared','unassigned']));
  assert.equal(new Set(result.projectOptions.map(x => x.label)).size, 5);
  assert.deepEqual(new Set(result.groupOptions.map(x => x.key)), new Set(['group:engineering','ungrouped']));
  const filtered = await call('conversations', { ...data, snapshotId: result.snapshotId, groupKey: 'group:engineering', projectKey: 'project:p1' });
  assert.deepEqual(filtered.items.map(x => x.groupId), ['engineering']);
  assert.deepEqual(filtered.items.map(x => x.id), ['p1']);
  assert.equal((await call('conversations', { ...data, project: 'shared' })).items.length, 4);
});

test('preview and export target one native conversation even if enumeration fails', async () => {
  addConversation('single');
  failures.add('ListConversations:');
  assert.equal((await call('preview', { conversationId: 'single' })).id, 'single');
  assert.match((await call('export', { conversationId: 'single' })).markdown, /single/);
  assert.equal(mutationIds('ListConversations').length, 0);
  assert.deepEqual(mutationIds('GetConversation'), ['single', 'single']);
});

test('literal and keyword body searches combine metadata and chunks with fixed candidates', async () => {
  mkdirSync(agyDir, { recursive: true });
  const db = new DatabaseSync(dbFile);
  db.exec('CREATE VIRTUAL TABLE conversations_fts USING fts5(conversation_id UNINDEXED, chunk_index UNINDEXED, title, user_body, agent_body)');
  const add = db.prepare('INSERT INTO conversations_fts VALUES (?, ?, ?, ?, ?)');
  for (const id of ['hit','decoy','outside']) {
    addConversation(id, { archived: id !== 'outside' });
    conversations.get(id).annotations.groupId = 'blueprint';
  }
  add.run('hit', 0, '', '结构计算std::vector<T> apple', '');
  add.run('hit', 1, '', '', 'orange');
  add.run('decoy', 0, '', 'apple', '');
  add.run('outside', 0, '', 'apple orange', '');
  db.close();
  const search = async (query, searchMode) => (await call('conversations', { tab: 'archived', query, searchMode })).items.map(x => x.id);
  assert.deepEqual(await search('构计', 'literal'), ['hit']);
  assert.deepEqual(await search('d::vector<', 'literal'), ['hit']);
  assert.deepEqual(await search('blueprint apple orange', 'keywords'), ['hit']);
  assert.deepEqual(await search('orange apple', 'literal'), []);
  assert.deepEqual(await search('" OR *', 'keywords'), []);
  assert.deepEqual(await search('blueprint', 'literal'), ['decoy','hit'].sort((a,b) => {
    const time = id => Date.parse(conversations.get(id).state.updateTime);
    return time(b)-time(a) || a.localeCompare(b);
  }));
  rmSync(dbFile);
  assert.deepEqual(new Set(await search('blueprint', 'keywords')), new Set(['decoy','hit']));
});

test('tag reconciliation preserves notes and local override until a native read verifies changes', async () => {
  addConversation('tagged');
  conversations.get('tagged').annotations.tags = ['host'];
  writeFileSync(metaFile, JSON.stringify({ conversations: { tagged: { tags: ['local'], note: 'preserved', extra: 3 } } }));
  const list = async () => (await call('conversations', { tab: 'all' })).items[0];
  assert.equal((await list()).tagConflict, true);
  assert.deepEqual((await list()).nativeTags, ['host']);
  ignoredUpdates.add('tagged');
  await assert.rejects(call('meta/update', { conversationId: 'tagged', tagResolution: 'local' }));
  assert.equal((await list()).tagConflict, true);
  ignoredUpdates.clear();
  await call('meta/update', { conversationId: 'tagged', tagResolution: 'local' });
  assert.deepEqual(conversations.get('tagged').annotations.tags, ['local']);
  assert.deepEqual(JSON.parse(readFileSync(metaFile)).conversations.tagged, { note: 'preserved', extra: 3 });
  await call('meta/update', { conversationId: 'tagged', tags: [] });
  assert.deepEqual(conversations.get('tagged').annotations.tags, []);
  writeFileSync(metaFile, JSON.stringify({ conversations: { tagged: { tags: ['old'], note: 'keep' } } }));
  const writes = mutationIds('UpdateConversation').length;
  const resolved = await call('meta/update', { conversationId: 'tagged', tagResolution: 'native' });
  assert.equal(mutationIds('UpdateConversation').length, writes);
  assert.deepEqual(resolved.meta, { tags: [], nativeTags: [], tagConflict: false, note: 'keep' });
  assert.equal((await list()).tagConflict, false);
});

test('batch deletion rechecks each archived ordinary idle ID and distinguishes uncertain replies', async () => {
  for (const id of ['a','changed','remains','ambiguous','lost-reply','child']) addConversation(id, { archived: true });
  conversations.get('child').metadata.parentConversationId = 'a';
  addConversation('active');
  const marked = Object.fromEntries([...conversations.keys(), 'missing'].map(id => [
    id, { trash: { previousArchived: true, trashedAt: Date.now() } },
  ]));
  writeFileSync(metaFile, JSON.stringify({ conversations: marked }));
  deleteReply = id => {
    if (id === 'a') conversations.get('changed').state.runState = 'RUN_STATE_RUNNING';
    if (id !== 'remains') conversations.delete(id);
    if (id === 'ambiguous') failures.add('GetConversation:ambiguous');
    return id === 'lost-reply' || id === 'remains' ? Response.json({message:'lost'}, {status:500}) : Response.json({});
  };
  const result = await call('purge-trash', {conversationIds:['a','missing','changed','active','child','remains','ambiguous','lost-reply','a']});
  assert.deepEqual(result.succeeded, ['a','missing','lost-reply']);
  assert.deepEqual(result.failed.map(x => [x.id,x.code]), [
    ['changed','running'],['active','not_archived'],['child','subagent'],['remains','delete_failed'],['ambiguous','unknown_outcome'],
  ]);
  assert.ok(result.warnings.length);
  assert.deepEqual(mutationIds('DeleteConversation'), ['a','remains','ambiguous','lost-reply']);
  await assert.rejects(call('purge-trash', { tab: 'archived' }));
});

test('a newer request can interrupt a running literal scan for just its panel', async () => {
  mkdirSync(agyDir, { recursive: true });
  const db = new DatabaseSync(dbFile);
  db.exec('CREATE TABLE conversations_fts(conversation_id, title, user_body, agent_body)');
  const insert = db.prepare('INSERT INTO conversations_fts VALUES (?,?,?,?)');
  addConversation('scan');
  db.exec('BEGIN');
  for (let i=0; i<2000; i++) insert.run('scan', '', 'a'.repeat(100), '');
  db.exec('COMMIT');
  db.close();
  const data = { tab:'all', page:1 };
  const initial = await call('conversations', data);
  const current = { ...data, snapshotId: initial.snapshotId, searchClientId:'first' };
  const old = call('conversations', {...current, query:'absent', searchSequence:1});
  await new Promise(resolve => setImmediate(resolve));
  const fresh = call('conversations', {...current, query:'scan', searchSequence:2});
  assert.equal((await old).cancelled,true);
  assert.deepEqual((await fresh).items.map(x=>x.id), ['scan']);
  const late = await call('conversations', {...current, query:'late', searchSequence:1});
  assert.equal(late.cancelled,true);
});

test('host group annotation and optional group_id index fallback survive legacy summary schemas', async () => {
  mkdirSync(agyDir, { recursive: true });
  const db = new DatabaseSync(dbFile);
  db.exec('CREATE TABLE conversation_summaries (conversation_id, step_count, workspace_uris, preview, group_id)');
  for (const id of ['annotated','indexed']) {
    addConversation(id);
    db.prepare('INSERT INTO conversation_summaries VALUES (?, 7, NULL, NULL, ?)').run(id, 'old-group');
  }
  db.close();
  conversations.get('annotated').annotations.conversationGroupId = 'new-group';
  const result = await call('conversations', { tab:'all', groupKey:'group:old-group' });
  assert.deepEqual(result.items.map(item => item.id), ['indexed']);
  const preview = await call('preview', { conversationId:'annotated' });
  assert.equal(preview.groupId,'new-group');
  assert.equal(preview.stepCount,7);
});

test('literal search preserves body snippets on metadata hits, without matching reserved filter keys', async () => {
  addConversation('searchable');
  conversations.get('searchable').annotations.title = 'A label';
  mkdirSync(agyDir, { recursive: true });
  const db = new DatabaseSync(dbFile);
  db.exec('CREATE TABLE conversations_fts(conversation_id, title, user_body, agent_body)');
  db.prepare('INSERT INTO conversations_fts VALUES(?,?,?,?)').run('searchable','','the label in the body','');
  db.close();
  const result = await call('conversations', { tab:'all', query:'label' });
  assert.match(result.items[0].matchSnippet,/in the body/);
  assert.deepEqual((await call('conversations', { tab:'all', query:'unassigned' })).items, []);
});

test('native tag display preserves both annotation and legacy metadata tags', async () => {
  addConversation('two-sources');
  conversations.get('two-sources').annotations.tags = ['annotation'];
  conversations.get('two-sources').metadata.tags = ['metadata','annotation'];
  assert.deepEqual((await call('conversations', { tab:'all' })).items[0].nativeTags, ['annotation','metadata']);
});

test('generic HTTP 404 and a malformed success response do not confirm a deletion', async () => {
  for (const id of ['route-404','malformed-reply']) addConversation(id,{archived:true});
  const seen = new Set();
  getReply = id => {
    if (seen.has(id)) {
      return id === 'route-404' ? Response.json({}, { status:404 }) : Response.json({ id });
    }
    seen.add(id);
    return Response.json(conversations.get(id));
  };
  const entry = { note:'keep', trash: { previousArchived: true, trashedAt: Date.now() } };
  writeFileSync(metaFile,JSON.stringify({ conversations:{ 'route-404':entry, 'malformed-reply':entry } }));
  const result = await call('purge-trash',{conversationIds:[...conversations.keys()]});
  assert.deepEqual(result.succeeded,[]);
  assert.deepEqual(result.failed.map(entry=>entry.code),['unknown_outcome','unknown_outcome']);
  assert.equal(Object.keys(JSON.parse(readFileSync(metaFile)).conversations).length,2);
});

test('accept host tags rejects sparse and malformed readbacks without dropping a local override', async () => {
  addConversation('unsafe-tag');
  const store = JSON.stringify({ conversations:{ 'unsafe-tag': { tags:[], note:'keep' } } });
  for (const reply of [
    {id:'unsafe-tag',annotations:{}},
    {id:'unsafe-tag',state:{},annotations:{}},
    {id:'unsafe-tag',state:{runState:'RUN_STATE_IDLE'},metadata:{tags:[42]}},
    {id:'unsafe-tag',state:{runState:'RUN_STATE_IDLE'},annotations:[],metadata:{tags:[]}},
  ]) {
    writeFileSync(metaFile,store);
    getReply = () => Response.json(reply);
    await assert.rejects(call('meta/update',{conversationId:'unsafe-tag',tagResolution:'native'}));
    assert.equal(readFileSync(metaFile,'utf8'),store);
  }
});

test('exact complete native tag echo skips readback and sparse replies fall back', async () => {
  addConversation('echo');
  await call('meta/update', { conversationId: 'echo', tags: ['one'] });
  assert.deepEqual(mutationIds('GetConversation'), []);
  sparseUpdates.add('echo');
  await call('meta/update', { conversationId: 'echo', tags: ['two'] });
  assert.deepEqual(mutationIds('GetConversation'), ['echo']);
  sparseUpdates.clear();
  conversations.get('echo').metadata.tags = ['legacy'];
  await assert.rejects(call('meta/update', { conversationId: 'echo', tags: [] }));
  assert.deepEqual(mutationIds('GetConversation'), ['echo', 'echo']);
});

test('fresh snapshots observe replaced metadata and keep saved tags consistent with their snapshot', async () => {
  addConversation('cached');
  const stamp = new Date(2026, 0, 1);
  function replace(file, data) {
    const replacement = file + '.replacement';
    writeFileSync(replacement, JSON.stringify(data));
    utimesSync(replacement, stamp, stamp);
    renameSync(replacement, file);
  }
  replace(metaFile, { conversations: { cached: { note: 'first' } }, savedTags: ['old'] });
  replace(preferencesFile, { language: 'en' });
  const first = await call('conversations', { tab: 'all', pageSize: 50 });
  assert.equal(first.items[0].note, 'first');
  assert.equal((await call('preferences', {})).language, 'en');

  replace(metaFile, { conversations: { cached: { note: 'later' } }, savedTags: ['new'] });
  replace(preferencesFile, { language: 'ko' });
  assert.deepEqual((await call('tags', { snapshotId: first.snapshotId })).tags.map(tag => tag.name), ['old']);
  const latest = await call('conversations', { tab: 'all', pageSize: 50 });
  assert.equal(latest.items[0].note, 'later');
  assert.deepEqual(latest.allTags, ['new']);
  assert.equal((await call('preferences', {})).language, 'ko');

  await call('meta/update', { conversationId: 'cached', note: 'saved' });
  assert.equal((await call('conversations', { tab: 'all', pageSize: 50 })).items[0].note, 'saved');
  assert.equal((await call('preferences', { language: 'ja' })).language, 'ja');
  assert.equal((await call('preferences', {})).language, 'ja');
});

test('a reused SQLite reader observes new rows and new summary columns', async () => {
  addConversation('index-change');
  mkdirSync(agyDir, { recursive: true });
  const writer = new DatabaseSync(dbFile);
  try {
    writer.exec(`
      CREATE TABLE conversation_summaries(conversation_id TEXT, step_count INTEGER, workspace_uris TEXT, preview TEXT);
      INSERT INTO conversation_summaries VALUES ('index-change', 1, '[]', '');
    `);
    const initial = (await call('conversations', { tab: 'all' })).items[0];
    assert.equal(initial.stepCount, 1);
    assert.equal(initial.groupId, '');
    writer.exec(`
      ALTER TABLE conversation_summaries ADD COLUMN group_id TEXT;
      UPDATE conversation_summaries SET step_count = 4, group_id = 'new-group';
    `);
    const changed = (await call('conversations', { tab: 'all' })).items[0];
    assert.equal(changed.stepCount, 4);
    assert.equal(changed.groupId, 'new-group');
  } finally {
    writer.close();
  }
});

test('top-level ID-less targeted replies still support legacy preview, export and single delete', async () => {
  addConversation('legacy-shape');
  const native = {annotations:conversations.get('legacy-shape').annotations, metadata:{}, state:{runState:'RUN_STATE_IDLE'}};
  native.annotations.title = 'Legacy title';
  getReply = id => conversations.has(id) ? Response.json(native) : Response.json({code:'not_found'},{status:404});
  const preview = await call('preview',{conversationId:'legacy-shape'});
  assert.equal(preview.id,'legacy-shape');
  assert.equal(preview.title,'Legacy title');
  assert.match((await call('export',{conversationId:'legacy-shape'})).markdown,/legacy-shape/);
  assert.equal((await call('delete',{conversationId:'legacy-shape'})).deletedId,'legacy-shape');
  assert.deepEqual(mutationIds('UpdateConversation'),['legacy-shape']);
  assert.deepEqual(mutationIds('DeleteConversation'),[]);
});

test('keyword search falls back to streamed chunks when the FTS5 index lacks column query support', async () => {
  mkdirSync(agyDir, { recursive: true });
  addConversation('reduced-index');
  const db = new DatabaseSync(dbFile);
  db.exec("CREATE VIRTUAL TABLE conversations_fts USING fts5(conversation_id UNINDEXED, title, user_body, agent_body, detail=none)");
  const add = db.prepare('INSERT INTO conversations_fts VALUES(?,?,?,?)');
  add.run('reduced-index','','apple','');
  add.run('reduced-index','','','orange');
  db.close();
  const result = await call('conversations',{tab:'all',query:'apple orange',searchMode:'keywords',locale:'en'});
  assert.deepEqual(result.items.map(item=>item.id),['reduced-index']);
  assert.ok(result.warnings.some(warning=>warning.includes('Keyword indexing')));
  assert.equal(result.items[0].matchFts, false);
});

test('a malformed edit cannot silently clear native tags', async () => {
  addConversation('typed');
  conversations.get('typed').annotations.tags = ['keep'];
  for (const tags of [[123], 'tag']) {
    await assert.rejects(call('meta/update',{conversationId:'typed',tags}));
  }
  assert.deepEqual(mutationIds('UpdateConversation'),[]);
  assert.deepEqual(conversations.get('typed').annotations.tags,['keep']);
});

test('hybrid keywords search matches CJK substrings, mixed chunks, and symbol tokens without false positives', async () => {
  mkdirSync(agyDir, { recursive: true });
  const db = new DatabaseSync(dbFile);
  db.exec("CREATE VIRTUAL TABLE conversations_fts USING fts5(conversation_id UNINDEXED, chunk_index UNINDEXED, title, user_body, agent_body, tokenize='unicode61 remove_diacritics 2')");
  const add = db.prepare('INSERT INTO conversations_fts VALUES (?, ?, ?, ?, ?)');
  for (const id of ['cjk-hit', 'mixed-hit', 'plain-c']) addConversation(id);
  add.run('cjk-hit', 0, '', '请帮我把这些历史记录归档整理一下', '');
  add.run('cjk-hit', 1, '', '', '好的，当前会话已经处理完毕');
  add.run('mixed-hit', 0, '', 'Antigravity runtime setup', '');
  add.run('mixed-hit', 1, '', '', '我的插件目录在这里');
  add.run('plain-c', 0, '', 'We measured C performance benchmarks', '');
  db.close();

  const arch = await call('conversations', { tab: 'all', query: '归档', searchMode: 'keywords' });
  assert.deepEqual(arch.items.map(x => x.id), ['cjk-hit']);
  assert.deepEqual(arch.warnings, []);

  const multiCjk = await call('conversations', { tab: 'all', query: '归档 会话', searchMode: 'keywords' });
  assert.deepEqual(multiCjk.items.map(x => x.id), ['cjk-hit']);
  assert.deepEqual(multiCjk.warnings, []);

  const mixed = await call('conversations', { tab: 'all', query: 'antigravity 插件', searchMode: 'keywords' });
  assert.deepEqual(mixed.items.map(x => x.id), ['mixed-hit']);
  assert.deepEqual(mixed.warnings, []);

  const cpp = await call('conversations', { tab: 'all', query: 'c++', searchMode: 'keywords' });
  assert.deepEqual(cpp.items, []);
  assert.deepEqual(cpp.warnings, []);
});

test('empty-string group annotations do not short-circuit sqlite group_id fallback', async () => {
  mkdirSync(agyDir, { recursive: true });
  const db = new DatabaseSync(dbFile);
  db.exec('CREATE TABLE conversation_summaries (conversation_id, step_count, workspace_uris, preview, group_id)');
  addConversation('empty-ann');
  conversations.get('empty-ann').annotations.conversationGroupId = '';
  conversations.get('empty-ann').metadata.groupId = '   ';
  db.prepare('INSERT INTO conversation_summaries VALUES (?, 4, NULL, NULL, ?)').run('empty-ann', 'fallback-group');
  db.close();

  const res = await call('conversations', { tab: 'all', groupKey: 'group:fallback-group' });
  assert.deepEqual(res.items.map(x => x.id), ['empty-ann']);
  assert.equal(res.items[0].groupId, 'fallback-group');
});

test('preferences patch themeAccent, fontScale, and pluginUpdateMode orthogonally and validate update-status', async () => {
  await call('preferences', { language: 'en' });
  assert.deepEqual(JSON.parse(readFileSync(preferencesFile, 'utf8')), { language: 'en' });

  const patched = await call('preferences', { themeAccent: 'violet', fontScale: 'lg', pluginUpdateMode: 'off' });
  assert.equal(patched.language, 'en');
  assert.equal(patched.themeAccent, 'violet');
  assert.equal(patched.fontScale, 'lg');
  assert.equal(patched.pluginUpdateMode, 'off');

  for (const invalid of [{ themeAccent: 'neon' }, { fontScale: 'xxl' }, { pluginUpdateMode: 'daily' }]) {
    await assert.rejects(call('preferences', { ...invalid, locale: 'en' }));
  }

  const stored = JSON.parse(readFileSync(preferencesFile, 'utf8'));
  assert.deepEqual(stored, { language: 'en', themeAccent: 'violet', fontScale: 'lg', pluginUpdateMode: 'off' });

  const updateStatus = await call('update-status', {});
  assert.equal(typeof updateStatus.currentVersion, 'string');
  assert.equal(updateStatus.updateMode, 'off');
  assert.ok(['git', 'archive'].includes(updateStatus.installMode));
});

test('saved tags can be created, listed with 0 sessions, renamed, and deleted cleanly', async () => {
  addConversation('c1');
  conversations.get('c1').annotations.tags = ['existing'];

  await assert.rejects(call('tags/create', { tag: '  #  ' }));
  await assert.rejects(call('tags/create', { tag: 'a'.repeat(65) }));

  const created = await call('tags/create', { tag: ' #roadmap ' });
  assert.deepEqual(created, { ok: true, tag: 'roadmap', created: true, alreadyExisted: false });

  const dup = await call('tags/create', { tag: 'roadmap' });
  assert.deepEqual(dup, { ok: true, tag: 'roadmap', created: false, alreadyExisted: true });

  const inv = await call('tags', {});
  const roadmap = inv.tags.find(t => t.name === 'roadmap');
  assert.ok(roadmap);
  assert.equal(roadmap.totalCount, 0);
  assert.equal(inv.summary.totalTags, 2);

  const list = await call('conversations', { tab: 'all' });
  assert.ok(list.allTags.includes('roadmap'));
  assert.ok(list.allTags.includes('existing'));

  const renamed = await call('tags/rename', { oldTag: 'roadmap', newTag: 'plan-v2' });
  assert.equal(renamed.ok, true);
  assert.equal(renamed.newTag, 'plan-v2');
  const afterRename = await call('tags', {});
  assert.equal(afterRename.tags.some(t => t.name === 'roadmap'), false);
  assert.equal(afterRename.tags.some(t => t.name === 'plan-v2'), true);

  const removed = await call('tags/delete', { tag: 'plan-v2' });
  assert.equal(removed.ok, true);
  const stored = JSON.parse(readFileSync(metaFile, 'utf8'));
  assert.equal(Object.hasOwn(stored, 'savedTags'), false);
});

test('direct tag update rejects unresolved tagConflict and failed rename preserves savedTags without losing outcomes', async () => {
  addConversation('conflicted');
  conversations.get('conflicted').annotations.tags = ['host-only'];
  writeFileSync(metaFile, JSON.stringify({
    savedTags: ['local-only'],
    conversations: { conflicted: { tags: ['local-only'] } },
  }));

  await assert.rejects(call('meta/update', { conversationId: 'conflicted', tags: ['local-only', 'extra'] }));
  assert.deepEqual(conversations.get('conflicted').annotations.tags, ['host-only']);

  const failedRename = await call('tags/rename', { oldTag: 'local-only', newTag: 'ghost-target' });
  assert.equal(failedRename.ok, false);
  assert.equal(failedRename.succeeded.length, 0);
  assert.equal(failedRename.skipped[0].code, 'tag_conflict');
  const afterFail = await call('tags', {});
  assert.equal(afterFail.tags.some(t => t.name === 'ghost-target'), false);
  assert.equal(afterFail.tags.some(t => t.name === 'local-only'), true);

  addConversation('clean-saved');
  conversations.get('clean-saved').annotations.tags = ['saved-one'];
  writeFileSync(metaFile, JSON.stringify({ savedTags: ['saved-one'], conversations: {} }));
  afterUpdate = () => {
    rmSync(metaFile, { force: true });
    mkdirSync(metaFile, { recursive: true });
  };
  try {
    const partial = await call('tags/rename', { oldTag: 'saved-one', newTag: 'saved-two' });
    assert.equal(partial.ok, false);
    assert.deepEqual(partial.succeeded, ['clean-saved']);
    assert.equal(partial.failed.some(item => item.code === 'meta_write_failed'), true);
  } finally {
    afterUpdate = null;
    rmSync(metaFile, { recursive: true, force: true });
  }
});

test('preview release preferences default off and survive mode changes', async () => {
  assert.equal((await call('preferences', {})).subscribePrerelease, false);
  assert.equal((await call('preferences', { subscribePrerelease: true })).subscribePrerelease, true);
  await assert.rejects(call('preferences', { subscribePrerelease: 1 }));
  assert.equal((await call('preferences', { pluginUpdateMode: 'off' })).subscribePrerelease, true);
  assert.equal((await call('update-status', {})).subscribePrerelease, true);
});

test('speaker, metadata and global searches keep the same workspace snapshot but independent scope', async () => {
  addConversation('scoped');
  conversations.get('scoped').annotations.title = 'label';
  conversations.get('scoped').annotations.tags = ['tagged'];
  conversations.get('scoped').annotations.groupId = 'private';
  mkdirSync(agyDir, { recursive: true });
  const db = new DatabaseSync(dbFile);
  db.exec('CREATE VIRTUAL TABLE conversations_fts USING fts5(conversation_id UNINDEXED, title, user_body, agent_body)');
  db.prepare('INSERT INTO conversations_fts VALUES(?,?,?,?)').run('scoped', 'label', 'apple 预发布', 'orange 路径');
  db.close();
  const { snapshotId } = await call('conversations', { tab:'all', pageSize: 50 });
  const search = async (query, searchScope, searchMode = 'keywords') =>
    (await call('conversations', { tab: 'all', pageSize: 50, snapshotId, query, searchScope, searchMode })).items;
  assert.equal((await search('apple orange', 'all')).length, 1);
  assert.equal((await search('apple orange', 'user')).length, 0);
  assert.equal((await search('apple label', 'user')).length, 0);
  assert.equal((await search('预发布', 'user', 'literal'))[0].matchSource, 'user');
  assert.equal((await search('orange', 'assistant'))[0].matchSource, 'assistant');
  assert.equal((await search('orange', 'user')).length, 0);
  assert.equal((await search('apple', 'metadata')).length, 0);
  assert.equal((await search('tagged label', 'metadata'))[0].matchSource, 'metadata');
  assert.equal((await search('private', 'metadata')).length, 0);
  await assert.rejects(search('apple', 'all OR 1'));
});

test('custom local dates include the entire last day and validate leap days and reversed bounds', async () => {
  for (const [id, date] of [['start', new Date(2024,1,29)], ['end', new Date(2024,1,29,23,59,59,999)],
      ['next', new Date(2024,2,1)], ['previous', new Date(2023,11,31,23,59,59)]]) {
    addConversation(id);
    conversations.get(id).state.updateTime = date.toISOString();
  }
  const {snapshotId} = await call('conversations', { tab: 'all', pageSize: 50 });
  const search = async (dateFrom, dateTo) => (await call('conversations', {
    tab: 'all', timePreset: 'custom', dateFrom, dateTo, pageSize: 50, snapshotId,
  })).items.map(x => x.id).sort();
  assert.deepEqual(await search('2024-02-29','2024-02-29'), ['end','start']);
  assert.deepEqual(await search('2024-03-01',''), ['next']);
  assert.deepEqual(await search('', '2023-12-31'), ['previous']);
  assert.deepEqual(await search('2023-12-31','2024-02-29'), ['end','previous','start']);
  assert.equal((await search('', '')).length, 4);
  for (const day of ['2023-02-29','2024-09-31','2024-2-8','0099-01-01',3,null]) {
    await assert.rejects(search(day, ''));
  }
  await assert.rejects(search('2024-03-01', '2024-02-29'));
});

test('expanded matches check session eligibility, preserve same-step edits and avoid FTS-only pointers', async () => {
  const conversationId = 'steps-preview';
  addConversation(conversationId);
  writeTranscript(conversationId, 'transcript_full.jsonl', [
    user(590, 'PR'), user(590, 'Pre-release'), reply(597, 'Pre-release details'),
    user(604, 'Next pre-release'), reply(606, 'Pre-release done'),
  ]);
  const view = await call('preview', { conversationId });
  assert.equal(view.forkable, false);
  const body = { conversationId, query: 'PRE-release', tab: 'active' };
  const result = await call('search-hits', body);
  assert.deepEqual(result.hits.map(x => x.role), ['user', 'assistant', 'user']);
  assert.equal(result.hasMore, true);
  assert.deepEqual(result.hits[0].locator, view.messages[1].locator);
  assert.notDeepEqual(view.messages[0].locator, view.messages[1].locator);
  assert.equal((await call('search-hits', { ...body, searchScope: 'assistant' })).hits.length, 2);
  const target = await call('search-hits', { ...body, matchSource:'assistant', matchSnippet:'Pre-release done' });
  assert.deepEqual(target.primary, view.messages.at(-1).locator);
  assert.equal((await call('search-hits', { ...body, matchSource:'assistant', matchSnippet:'Pre-release' })).primary,null);
  assert.equal((await call('search-hits', { ...body, matchSource:'user', matchSnippet:'Pre-release done' })).primary,null);
  assert.equal((await call('search-hits', { ...body, searchScope: 'metadata' })).hits.length, 0);
  addConversation('child-preview', { parentConversationId: conversationId });
  await assert.rejects(call('search-hits', { ...body, conversationId:'child-preview' }));
  await assert.rejects(call('search-hits', { ...body, conversationId:'../bad' }));
  await call('trash', { conversationIds:[conversationId] });
  await assert.rejects(call('search-hits', body));
  assert.equal((await call('search-hits', { ...body, tab:'trash' })).hits.length, 3);
  const trashView = await call('preview', { conversationId });
  assert.deepEqual(trashView.messages[1].locator, result.hits[0].locator);
  assert.deepEqual(trashView.bookmarks, []);
});

test('bookmarks live with their original conversation through edits, archive, Trash, recovery and purge', async () => {
  const conversationId = 'bookmarked';
  const ids = { conversationIds: [conversationId] };
  addConversation(conversationId);
  addConversation('other');
  writeTranscript(conversationId, 'transcript_full.jsonl', [
    user(590,'private original'), user(590,'private corrected'), reply(602,'private answer'),
  ]);
  const preview = () => call('preview',{conversationId});
  const { messages } = await preview();
  const input = { conversationId, locator: messages[1].locator, label:'decision', note:'change' };
  const [a,b] = await Promise.all([call('bookmarks/add', input), call('bookmarks/add', input)]);
  assert.equal(a.bookmark.id, b.bookmark.id);
  const id = a.bookmark.id;
  assert.equal((await preview()).messages[1].bookmark.id, id);
  assert.equal((await preview()).messages[0].bookmark, null);
  assert.equal((await call('bookmarks',{})).bookmarks.length, 1);
  await assert.rejects(call('bookmarks/update',{ conversationId:'other', id, label:'wrong' }));
  await assert.rejects(call('bookmarks/delete',{ conversationId:'other', id }));
  await call('bookmarks/update',{ conversationId, id, note:'edited' });
  await call('meta/update',{ conversationId, title:'renamed', starred:false, archived:true, note:'preserved' });
  let results = (await call('bookmarks',{})).bookmarks;
  assert.equal(results[0].title, 'renamed');
  assert.equal(results[0].note, 'edited');
  assert.doesNotMatch(readFileSync(metaFile,'utf8'), /private/);
  assert.doesNotMatch(JSON.stringify(results), /private/);
  await call('trash', ids);
  assert.deepEqual((await call('bookmarks',{})).bookmarks, []);
  assert.doesNotMatch(JSON.stringify(await preview()), /decision/);
  await assert.rejects(call('bookmarks/delete',{ conversationId,id }));
  await assert.rejects(call('bookmarks/add',input));
  await call('restore-trash',ids);
  assert.equal((await preview()).messages[1].bookmark.id, id);
  writeTranscript(conversationId, 'transcript_full.jsonl', [user(590,'different')]);
  const stale = await preview();
  assert.equal(stale.bookmarks.length, 1);
  assert.equal(stale.messages[0].bookmark, null);
  await assert.rejects(call('bookmarks/add',input));
  await call('trash',ids);
  failures.add('DeleteConversation:' + conversationId);
  assert.equal((await call('purge-trash',ids)).failed.length, 1);
  assert.match(readFileSync(metaFile,'utf8'), /decision/);
  failures.clear();
  assert.equal((await call('purge-trash',ids)).succeeded.length, 1);
  assert.doesNotMatch(readFileSync(metaFile,'utf8'), /decision/);
});

test('bookmark list and writes exclude pending, hidden and unverified conversations', async () => {
  const conversationId = 'pendingmark';
  addConversation(conversationId);
  writeTranscript(conversationId,'transcript_full.jsonl',[reply(1,'answer')]);
  const { locator } = (await call('preview',{conversationId})).messages[0];
  const { bookmark } = await call('bookmarks/add',{ conversationId,locator });
  const previous = JSON.parse(readFileSync(metaFile));
  for (const phase of ['moving','restoring']) {
    previous.conversations[conversationId].trash = { phase, trashedAt:Date.now(), previousArchived:false };
    writeFileSync(metaFile,JSON.stringify(previous));
    assert.equal((await call('bookmarks',{})).bookmarks.length, 0);
    await assert.rejects(call('bookmarks/update',{conversationId,id:bookmark.id, label:'no'}));
  }
  delete previous.conversations[conversationId].trash;
  writeFileSync(metaFile, JSON.stringify(previous));
  conversations.get(conversationId).metadata.parentConversationId = 'parent';
  assert.equal((await call('bookmarks',{})).bookmarks.length, 0);
  await assert.rejects(call('bookmarks/add',{conversationId,locator}));
  delete conversations.get(conversationId).metadata.parentConversationId;
  getReply = () => Response.json({ id: conversationId });
  await assert.rejects(call('bookmarks/delete',{conversationId,id:bookmark.id}));
  getReply = null;
  const deleted = await call('bookmarks/delete',{conversationId,id:bookmark.id});
  assert.equal(deleted.ok, true);
  assert.equal((await call('bookmarks',{conversationId})).bookmarks.length, 0);
  assert.equal(JSON.parse(readFileSync(metaFile)).conversations[conversationId],undefined);
});

test('empty explicit prompts appear only in preview, never as synthetic steps, bookmarks or merge evidence', async () => {
  const conversationId = 'empty-questions';
  addConversation(conversationId);
  const original = [user(0,'first'), reply(6,'last')];
  writeTranscript(conversationId, 'transcript_full.jsonl', original);
  const before = await call('export', { conversationId });
  writeTranscript(conversationId, 'transcript_full.jsonl', [
    user(0,'first'), user(1,'  '), user(2,'<USER_REQUEST> </USER_REQUEST><ADDITIONAL_METADATA>private</ADDITIONAL_METADATA>'),
    { ...user(3,undefined), attachments: [{ path:'do-not-leak' }] }, user(4,undefined),
    user(5,'<USER_SETTINGS_CHANGE>hidden</USER_SETTINGS_CHANGE>'), user(undefined,''),
    { ...user(5,''), source:'SYSTEM' }, reply(6,'last'),
  ]);
  const preview = await call('preview',{ conversationId });
  assert.deepEqual(preview.messages.map(m=>m.stepIndex), [0,1,2,3,6]);
  assert.equal(preview.messageCount, 5);
  assert.equal(preview.forkable, true);
  for (const prompt of preview.messages.slice(1,4)) {
    assert.equal(prompt.content, '');
    assert.equal(prompt.role, 'user');
    assert.equal(prompt.emptyPrompt, true);
    assert.equal(prompt.locator, undefined);
  }
  assert.doesNotMatch(JSON.stringify(preview), /private|do-not-leak|hidden/);
  const after = await call('export',{ conversationId });
  assert.equal(after.markdown, before.markdown);
  writeTranscript(conversationId,'transcript.jsonl',[user(0,'first'), user(1,'text available in compact'), reply(5,'extra')]);
  const merged = await call('preview',{ conversationId });
  assert.equal(merged.source, 'transcript_full+transcript');
  assert.deepEqual(merged.messages.map(m=>m.content),['first','text available in compact','','','extra','last']);
  assert.deepEqual(merged.forkCompactSteps,[1,5]);
});

test('an attachment-only transcript has a visible question even without assistant messages', async () => {
  const conversationId = 'only-attachment';
  addConversation(conversationId);
  writeTranscript(conversationId, 'transcript.jsonl', [{...user(8,''), created_at:'2026-01-01T18:35:00Z'}]);
  const preview = await call('preview', {conversationId});
  assert.equal(preview.source,'transcript');
  assert.equal(preview.messages.length,1);
  assert.equal(preview.messages[0].stepIndex, 8);
  assert.equal(preview.messages[0].timestamp,'2026-01-01T18:35:00Z');
  assert.equal(preview.forkable, false);
});

test('expanded keyword results skip substring matches before the actual indexed car token', async () => {
  const conversationId = 'whole-word';
  addConversation(conversationId);
  const words = ['sidecar', 'scar', 'cart', 'car'];
  writeTranscript(conversationId, 'transcript_full.jsonl', words.map((word, i) => user(i + 1, word)));
  mkdirSync(agyDir, { recursive: true });
  const db = new DatabaseSync(dbFile);
  db.exec('CREATE VIRTUAL TABLE conversations_fts USING fts5(conversation_id UNINDEXED, title, user_body, agent_body)');
  const add = db.prepare('INSERT INTO conversations_fts VALUES(?,?,?,?)');
  for (const word of words) add.run(conversationId, '', word, '');
  db.close();
  const body = { query:'car', tab:'active', searchScope:'user', searchMode:'keywords' };
  const [card] = (await call('conversations', body)).items;
  assert.equal(card.matchSnippet, 'car');
  assert.equal(card.matchFts, true);
  const hits = await call('search-hits', { ...body, conversationId, matchSource:card.matchSource,
    matchSnippet:card.matchSnippet, matchFts:card.matchFts });
  assert.deepEqual(hits.hits.map(hit => hit.locator.stepIndex), [4]);
  assert.deepEqual(hits.primary, hits.hits[0].locator);
  assert.equal(hits.hasMore, false);
  const literal = await call('search-hits', { ...body, conversationId, searchMode:'literal' });
  assert.deepEqual(literal.hits.map(hit => hit.locator.stepIndex), [1,2,3]);
});

test('unsubscribing via preferences revokes a manual preview download before the updater writes it', async () => {
  const previousFetch = globalThis.fetch;
  const started = Promise.withResolvers(), release = Promise.withResolvers();
  const version = '9.9.9-rc1';
  let bodyReads = 0, pending;
  globalThis.fetch = async (url, options) => {
    if (url.endsWith('/releases/latest')) return Response.json({ tag_name:'v9.9.8' });
    if (url.includes('releases?per_page=')) return Response.json([{ tag_name:'v' + version, prerelease:true }]);
    if (!url.endsWith('/v' + version + '.tar.gz')) return previousFetch(url, options);
    started.resolve();
    await release.promise;
    return { ok:true, url, arrayBuffer() { bodyReads++; return new ArrayBuffer(100); } };
  };
  try {
    await call('preferences', { subscribePrerelease:true });
    assert.equal((await call('check-update', {})).prereleaseVersion, version);
    pending = call('apply-update', { channel:'prerelease', version, confirmed:true });
    await Promise.race([started.promise, pending.then(() => assert.fail('download did not start'))]);
    const settings = await Promise.race([
      call('preferences', { subscribePrerelease:false }),
      delay(1000, null, { ref:false }),
    ]);
    assert.equal(settings?.subscribePrerelease, false, 'preferences blocked on download');
    release.resolve();
    assert.equal((await pending).ok, false);
    assert.equal(bodyReads, 0);
    assert.deepEqual(readdirSync(updateRoot), ['plugin.json']);
    assert.equal(JSON.parse(readFileSync(join(updateRoot, 'plugin.json'))).version, '2.6.0-rc1');
    assert.equal(readdirSync(dataDir).some(name => name.startsWith('.update-staging-')), false);
  } finally {
    release.resolve();
    await pending;
    globalThis.fetch = previousFetch;
  }
});

test('custom dates end at the next local midnight across 23- and 25-hour days', async () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = 'America/Los_Angeles';
    for (const [day, hours] of [['2026-03-08', 23], ['2026-11-01', 25]]) {
      const start = new Date(day + 'T00:00:00').getTime();
      const next = start + hours * 3600_000;
      for (const [label, ms] of [['first', start], ['last', next - 1], ['later', next]]) {
        const id = label + hours;
        addConversation(id);
        conversations.get(id).state.updateTime = new Date(ms).toISOString();
      }
      const { items } = await call('conversations', {
        tab: 'all', timePreset: 'custom', dateFrom: day, dateTo: day, pageSize: 50,
      });
      assert.deepEqual(items.map(item => item.id).sort(), ['first' + hours, 'last' + hours]);
    }
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

test('reading progress is independent of metadata, opt-out preserves it and clearing revokes late writes', async () => {
  const conversationId = 'reading-local';
  addConversation(conversationId);
  writeTranscript(conversationId,'transcript_full.jsonl',[user(590,'first question'),user(590,'second question')]);
  const prefs = await call('preferences',{});
  assert.equal(prefs.rememberReadingPosition,true);
  assert.equal(prefs.showConversationTimeline,true);
  await assert.rejects(call('preferences',{showConversationTimeline:0}));
  const {messages,reading} = await call('preview',{conversationId});
  const input = {conversationId, revision:reading.revision, locator:messages[1].locator,offsetRatio:0.41};
  await assert.rejects(call('reading-position/save',{...input,locator:{...input.locator,contentHash:'a'.repeat(64)}}));
  const saved = await call('reading-position/save',input);
  assert.equal(saved.position.offsetRatio,0.41);
  assert.equal(existsSync(metaFile),false);
  assert.equal((await call('reading-position',{conversationId})).revision,saved.revision);
  assert.equal((await call('reading-position/save',input)).conflict,true);
  await call('preferences',{rememberReadingPosition:false,showConversationTimeline:false});
  assert.equal((await call('preview',{conversationId})).reading,null);
  await assert.rejects(call('reading-position/save',{...input,revision:saved.revision}));
  await call('preferences',{rememberReadingPosition:true});
  assert.equal((await call('preview',{conversationId})).reading.position.locator.contentHash,input.locator.contentHash);
  await call('reading-position/clear',{all:true});
  assert.equal((await call('reading-position/save',{...input,revision:saved.revision})).conflict,true);
  assert.equal((await call('preferences',{})).readingPositionCount,0);
});
test('reading progress stays hidden through Trash, returns on restore and disappears after confirmed purge',async()=>{
  const conversationId='reading-purge', ids={conversationIds:[conversationId]};
  addConversation(conversationId);
  writeTranscript(conversationId,'transcript_full.jsonl',[user(1,'read me')]);
  const {messages,reading}=await call('preview',{conversationId});
  const input={conversationId,revision:reading.revision,locator:messages[0].locator,offsetRatio:0.3};
  await call('reading-position/save',input);
  await call('trash',ids);
  assert.equal((await call('preview',{conversationId})).reading,null);
  await assert.rejects(call('reading-position/save',input));
  await call('restore-trash',ids);
  assert.ok((await call('preview',{conversationId})).reading.position);
  await call('trash',ids);
  await call('purge-trash',ids);
  assert.equal((await call('preferences',{})).readingPositionCount,0);
});

test('selection export merges only requested bookmarks and checks the approved snapshot before writing',async()=>{
  const exportDir=join(home,'excerpt-dir');
  await call('preferences',{exportDir,exportFrontmatter:true,exportRedactSecrets:true});
  const groups=[];
  for (const id of ['snippet-2','snippet-1']) {
    addConversation(id,{archived:id==='snippet-1'});
    writeTranscript(id,'transcript_full.jsonl',[user(590,'excluded '+id),user(590,'question '+id),reply(591,'answer '+id)]);
    const {messages}=await call('preview',{conversationId:id});
    const {bookmark}=await call('bookmarks/add',{conversationId:id,locator:messages[2].locator,label:'secret label',note:'api_key=synthetic-private-test-secret'});
    groups.push({conversationId:id,bookmarkIds:[bookmark.id]});
  }
  const data={groups,title:'Collection',locale:'en'};
  const review=await call('export-selection/preview',data);
  assert.equal(review.messageCount,2);
  assert.equal(review.conversationCount,2);
  assert.doesNotMatch(JSON.stringify(review),/excluded|secret label|answer snippet/);
  assert.deepEqual(readdirSync(exportDir),[]);
  const approved={...data,token:review.token};
  const one=await call('export-selection',approved);
  const md=readFileSync(one.savedPath,'utf8');
  assert.ok(md.indexOf('answer snippet-2')<md.indexOf('answer snippet-1'));
  assert.match(md,/answer snippet-2/);
  assert.doesNotMatch(md,/secret label|excluded|question snippet|synthetic-private/);
  assert.equal(md.match(/^exported_at:/gm).length,1);
  const two=await call('export-selection',approved);
  assert.notEqual(one.savedPath,two.savedPath);
  const turns={...data,wholeTurns:true,includeNotes:true};
  const full=await call('export-selection/preview',turns);
  assert.equal(full.messageCount,4);
  const file=await call('export-selection',{...turns,token:full.token});
  const expanded=readFileSync(file.savedPath,'utf8');
  assert.match(expanded,/question snippet-1/);
  assert.match(expanded,/secret label/);
  assert.doesNotMatch(expanded,/excluded|synthetic-private-test/);
  await call('trash',{conversationIds:['snippet-2']});
  const changed=await call('export-selection',approved);
  assert.equal(changed.changed,true);
  assert.equal(changed.skipped,1);
  assert.equal(readdirSync(exportDir).length,3);
  const partial=await call('export-selection',{...data,token:changed.token});
  assert.doesNotMatch(readFileSync(partial.savedPath,'utf8'),/snippet-2/);
});
test('selection export rejects a changed or incomplete message, unsafe paths and oversized batches',async()=>{
  const conversationId='partial';
  const exportDir=join(home,'partial-output');
  await call('preferences',{exportDir});
  addConversation(conversationId);
  writeTranscript(conversationId,'transcript_full.jsonl',[user(1,'visible'),reply(2,'omitted')]);
  const {messages}=await call('preview',{conversationId});
  const data={groups:[{conversationId,locators:[messages[0].locator]}],title:'A'};
  const preview=await call('export-selection/preview',data);
  assert.equal(preview.messageCount,1);
  for(const title of ['../bad','C:\\unsafe','CON','']) await assert.rejects(call('export-selection/preview',{...data,title}));
  await assert.rejects(call('export-selection/preview',{...data,groups:Array.from({length:101},(_,i)=>({conversationId:'s'+i,bookmarkIds:['b']}))}));
  await assert.rejects(call('export-selection/preview',{...data,groups:[{conversationId,locators:[{content:'forged'}]}]}));
  writeTranscript(conversationId,'transcript_full.jsonl',[user(1,'changed')]);
  const outcome=await call('export-selection',{...data,token:preview.token});
  assert.equal(outcome.changed,true);
  assert.equal(outcome.messageCount,0);
  assert.deepEqual(readdirSync(exportDir),[]);
});

test('an older preview can save after locator cache eviction and still rejects stale messages', async () => {
  const conversationId='reading-older';
  addConversation(conversationId);
  writeTranscript(conversationId,'transcript_full.jsonl',[user(1,'older question')]);
  const {reading,messages}=await call('preview',{conversationId});
  for (let i=0;i<12;i++) {
    const id='reading-cache-'+i;
    addConversation(id);
    writeTranscript(id,'transcript_full.jsonl',[user(1,'question '+i)]);
    await call('preview',{conversationId:id});
  }
  const input={conversationId,revision:reading.revision,locator:messages[0].locator,offsetRatio:0.5};
  await assert.rejects(call('reading-position/save',{...input,locator:{...input.locator,contentHash:'b'.repeat(64)}}));
  assert.equal((await call('reading-position/save',input)).position.offsetRatio,0.5);
});

test('log reveal resolves a redirected Windows storage root without following linked children', async () => {
  const actual = join(home, 'redirected-root');
  mkdirSync(agyDir, { recursive:true });
  renameSync(agyDir, actual);
  try {
    symlinkSync(actual, agyDir, process.platform === 'win32' ? 'junction' : 'dir');
    const file = join(actual, 'conversations', 'junction-case.pb');
    mkdirSync(dirname(file), {recursive:true});
    writeFileSync(file,'sample');
    const open = id => call('reveal-logs', {conversationId:id});
    if (process.platform === 'win32') {
      assert.equal(relative(realpathSync(file), (await open('junction-case')).path), '');
    } else await assert.rejects(open('junction-case'));
    await assert.rejects(open('../junction-case'));
  } finally {
    if (existsSync(agyDir)) rmSync(agyDir);
    renameSync(actual, agyDir);
  }
});
