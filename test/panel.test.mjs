import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createContext, runInContext } from 'node:vm';

const html = readFileSync(new URL('../sidecars/archive_manager/index.html', import.meta.url), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

function createPanel(fetch, language, { renderCards = false, renderMessages = false, IntersectionObserver, toggleConversation } = {}) {
  const elements = new Map();
  const windowHandlers = {};
  function makeElement() {
    return {
      style: { setProperty() {} }, dataset: {}, handlers: {}, children: [], textContent: '',
      set innerHTML(value) { this.children = []; this.markup = value; },
      get innerHTML() { return this.markup; },
      focus() { context.document.activeElement = this; },
      showModal() { this.open = true; },
      close() { this.open = false; this.handlers.close?.(); },
      getBoundingClientRect() { return { top: 10, bottom: 12, height: 2 }; },
      scrollBy() { this.scrolled = (this.scrolled ?? 0) + 1; },
      removeAttribute(name) { delete this[name]; },
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      setAttribute(name, value) { this[name] = value; },
      addEventListener(event, handler) { this.handlers[event] = handler; },
      querySelectorAll() { return []; },
      querySelector(selector) {
        if (!this.namedChildren) this.namedChildren = new Map();
        if (!this.namedChildren.has(selector)) this.namedChildren.set(selector, makeElement());
        return this.namedChildren.get(selector);
      },
      appendChild(child) { this.children.push(child); },
      insertBefore(child, before) { const i = this.children.indexOf(before); this.children.splice(i < 0 ? this.children.length : i, 0, child); },
    };
  }
  function element(id) {
    if (!elements.has(id)) elements.set(id, makeElement());
    return elements.get(id);
  }

  const context = createContext({
    navigator: { language }, queueMicrotask, IntersectionObserver,
    setTimeout() {}, clearTimeout() {},
    document: {
      body: { contains: () => true },
      documentElement: {
        attrs: {},
        setAttribute(k, v) { this.attrs[k] = v; },
        removeAttribute(k) { delete this.attrs[k]; },
      },
      getElementById: element,
      createElement: makeElement, querySelectorAll: () => [],
    },
    window: {
      addEventListener(event, handler) { windowHandlers[event] = handler; },
      sidecar: { ui: { toggleConversation }, fetch: async (path, req) => ({
        ok: true, json: async () => fetch(path, JSON.parse(req.body)),
      }) },
    },
  });
  const run = (code) => runInContext(code, context);
  run(script.replace(/    (?:loadList|initializePanel)\(\);\r?\n    window.addEventListener/, '    window.addEventListener'));
  if (!renderCards) run("renderList = () => {};");
  if (!renderMessages) run("renderPreview = () => { updatePreviewHeaderState(); };");
  run(`const originalShowToast = showToast;
    showToast = (...args) => {
      originalShowToast(...args);
      globalThis.toast = {
        message: $('toastText').textContent,
        label: $('toastAction').textContent,
        action: $('toastAction').onclick,
      };
    };`);
  return { element, run, windowHandlers };
}

function previewAction(element, action) {
  const menu = element('pvMoreMenu');
  if (menu.hidden !== false) element('pvMoreBtn').handlers.click();
  return menu.children.find(child => child.dataset.action === action);
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const sessionWorkspaces = [
  { projectId: 'p1', projectKey: 'project:p1', name: 'First project', folders: [] },
  { projectId: 'p2', projectKey: 'project:p2', name: 'Second project', folders: [] },
  { projectId: 'outside-of-project', projectKey: 'unassigned', name: 'No workspace', folders: [] },
];
const sessionModels = {
  models: [{ modelId: 'first-model', label: 'First Model' }, { modelId: 'second-model', label: 'Second Model' }],
  effectiveModelId: 'first-model', effectiveModelLabel: 'First Model', modelSource: 'active',
};

test('workspace create opens the dialog without folding the list and sends the chosen model and tags', async () => {
  const opened = [];
  const requests = [];
  const { element, run } = createPanel((path, body) => {
    requests.push([path, body]);
    if (path === '/api/workspaces') return { workspaces: sessionWorkspaces, unassignedLabel: 'No workspace' };
    if (path === '/api/models') return sessionModels;
    if (path === '/api/create-conversation') return { ok: true, conversation: { id: 'new' } };
    return { groups: [], items: [] };
  }, 'en', { renderCards: true, toggleConversation: id => opened.push(id) });
  run("applyLocale('en'); state.listReady = true; state.groups = [{ key: 'project:p1', label: 'First project', total: 1 }]; renderList()");
  const workspace = element('listPane').children[0].children[0];
  assert.equal(workspace.className, 'workspace-head');
  let stopped = false;
  await workspace.children[1].handlers.click({ stopPropagation() { stopped = true; } });
  assert.equal(stopped, true);
  assert.equal(element('createSessionDialog').open, true);
  assert.equal(element('createWorkspaceSelect').value, 'p1');
  assert.deepEqual(element('createWorkspaceSelect').children.map(option => option.value), ['p1', 'p2', 'outside-of-project']);
  assert.match(element('createModelSelect').children[0].textContent, /First Model/);
  element('createTitleInput').value = 'New title';
  element('createPromptInput').value = 'Initial request';
  element('createTagsInput').value = '#new, #new, second';
  element('createModelSelect').value = 'second-model';
  await element('createSessionDialog').handlers.submit({ preventDefault() {} });
  assert.deepEqual(requests.find(([path]) => path === '/api/create-conversation')[1], {
    projectId: 'p1', title: 'New title', prompt: 'Initial request', tags: ['new', 'second'],
    model: 'second-model', locale: 'en',
  });
  assert.equal(element('createSessionDialog').open, false);
  assert.deepEqual(opened, ['new']);
});

test('handoff starts in the source workspace, updates its heading while preserving edits and submits inheritance choices', async () => {
  const requests = [];
  const { element, run } = createPanel((path, body) => {
    requests.push([path, body]);
    if (path === '/api/workspaces') return { workspaces: sessionWorkspaces, unassignedLabel: 'No workspace' };
    if (path === '/api/models') return sessionModels;
    if (path === '/api/session-handoff-preview') return {
      ok: true, sourceId: 'source', sourceTitle: 'Source session', sourceProjectId: 'p1', sourceProjectName: 'First project',
      defaultPrompt: (body.targetProjectId === 'p2' ? 'Cross-workspace' : 'Same workspace') + '\nOriginal detail',
      stats: { actualTokens: 12345, totalSteps: 12 },
    };
    if (path === '/api/transfer-conversation') return { ok: true, conversation: { id: 'new' }, warnings: ['The source is still running'] };
    return { groups: [], items: [] };
  }, 'en');
  run("applyLocale('en'); state.previewData = { id: 'source' }; updatePreviewHeaderState()");
  await previewAction(element,'transfer').handlers.click();
  assert.equal(element('transferSessionDialog').open, true);
  assert.equal(element('transferWorkspaceSelect').value, 'p1');
  assert.match(element('transferWorkspaceSelect').children[0].textContent, /First project.*current workspace/i);
  assert.equal(element('transferTitleInput').value, 'Source session');
  assert.match(element('transferSourceStats').textContent, /12,345.*12/);
  assert.equal(requests.find(([path]) => path === '/api/models')[1].sessionId, 'source');
  element('transferPromptInput').value = 'Same workspace\nEdited detail';
  element('transferWorkspaceSelect').value = 'p2';
  await element('transferWorkspaceSelect').handlers.change();
  assert.equal(element('transferPromptInput').value, 'Cross-workspace\nEdited detail');
  element('transferModelSelect').value = 'second-model';
  element('transferInheritGroup').checked = false;
  element('transferOpenAfter').checked = false;
  await element('transferSessionDialog').handlers.submit({ preventDefault() {} });
  assert.deepEqual(requests.find(([path]) => path === '/api/transfer-conversation')[1], {
    sourceId: 'source', targetProjectId: 'p2', title: 'Source session', prompt: 'Cross-workspace\nEdited detail',
    model: 'second-model', inheritTags: true, inheritPinStar: true, inheritGroup: false, inheritLocalNote: true,
    archiveSource: true, locale: 'en',
  });
  assert.match(run('toast.message'), /still running/);
  run("closeFloatingMenu();state.previewData = { id: 'source', isSubagent: true }; updatePreviewHeaderState()");
  assert.equal(previewAction(element,'transfer'), undefined);
  run("closeFloatingMenu();state.tab = 'trash'; state.previewData = { id: 'source' }; updatePreviewHeaderState()");
  assert.equal(previewAction(element,'transfer'), undefined);
});

test('handoff requires a destination choice when the original workspace is no longer available', async () => {
  const requested = [];
  const { element, run } = createPanel((path, body) => {
    if (path === '/api/workspaces') return { workspaces: sessionWorkspaces };
    if (path === '/api/models') return sessionModels;
    if (path === '/api/session-handoff-preview') {
      requested.push(body.targetProjectId);
      return { ok: true, sourceId: 'source', sourceProjectId: 'removed', defaultPrompt: 'Review this' };
    }
    return {};
  }, 'en');
  run("applyLocale('en'); state.previewData = { id: 'source' }; updatePreviewHeaderState()");
  await previewAction(element,'transfer').handlers.click();
  assert.equal(element('transferWorkspaceSelect').value, '');
  assert.equal(element('transferSessionSubmit').disabled, true);
  assert.deepEqual(requested, [undefined]);
  element('transferWorkspaceSelect').value = 'p2';
  await element('transferWorkspaceSelect').handlers.change();
  assert.equal(element('transferSessionSubmit').disabled, false);
  assert.deepEqual(requested, [undefined, 'p2']);
});

test('session settings save model and reminder choices and scan storage only on request', async () => {
  const requests = [];
  const { element, run } = createPanel((path, body) => {
    requests.push([path, body]);
    if (path === '/api/preferences') return {
      defaultNewSessionModel: '__current__', contextGuardMode: 'auto', contextGuardDelivery: 'banner',
      contextGuardWarnPct: 75, contextGuardCriticalPct: 90, contextGuardComfortCap: 400000,
      contextGuardStatus: { effectiveState: 'yielded', competitors: ['agy-ctx-guard'] }, ...body,
    };
    if (path === '/api/models') return sessionModels;
    if (path === '/api/storage-health') return {
      scannedAt: 1700000000000, totalBytes: 2097152, conversationsBytes: 1048576, brainBytes: 1048576, lsMemoryMb: 128,
      categories: { main: { count: 1, bytes: 2097152 } }, topConsumers: [{
        id: 'source', title: '<Safe & redacted>', kind: 'main', totalBytes: 2097152, dbBytes: 1048576, brainBytes: 1048576,
        canPreview: true, hasLogsDir: true,
      }],
    };
    return {};
  }, 'en');
  run("applyLocale('en')");
  await element('settingsBtn').handlers.click();
  assert.equal(element('defaultModelSelect').value, '__current__');
  assert.match(element('ctxGuardStateBadge').textContent, /agy-ctx-guard/);
  assert.equal(element('ctxGuardWarnInput').value, '75');
  assert.equal(requests.some(([path]) => path === '/api/storage-health'), false);
  element('defaultModelSelect').value = 'second-model';
  await element('defaultModelSelect').handlers.change();
  assert.deepEqual(requests.find(([, body]) => body.defaultNewSessionModel === 'second-model')[1], {
    defaultNewSessionModel: 'second-model', locale: 'en',
  });
  element('ctxGuardModeSelect').value = 'on';
  element('ctxGuardWarnInput').value = '80';
  await element('ctxGuardForm').handlers.submit({ preventDefault() {} });
  assert.equal(requests.find(([, body]) => body.contextGuardWarnPct === 80)[1].contextGuardMode, 'on');
  await element('storageScanBtn').handlers.click();
  assert.match(element('storageKpis').innerHTML, /2 MiB.*128 MiB/s);
  assert.match(element('storageConsumers').innerHTML, /&lt;Safe &amp; redacted&gt;/);
  await element('storageScanBtn').handlers.click();
  assert.deepEqual(requests.filter(([path]) => path === '/api/storage-health').map(([, body]) => body.force), [false, true]);
});

test('focus checks a fresh snapshot at most once per five seconds and keeps equivalent cards and stats', async () => {
  const requests = [];
  let token = 0;
  let note = 'Original note';
  const { run, element, windowHandlers } = createPanel((path, body) => {
    requests.push([path, body]);
    if (body.projectKey) return { snapshotId: body.snapshotId, items: [{ id: 'chat', title: 'Chat', note }] };
    return { snapshotId: String(++token), groups: [{ key: 'p', label: 'Project', total: 1 }] };
  }, 'en', { renderCards: true });
  await run('loadList()');
  const card = element('listPane').children[0].children[1].children[0];
  run("Date.now = () => 10000; cardStats.set('chat', { turnCount: 2 });");
  await windowHandlers.focus();
  await windowHandlers.focus();
  assert.equal(requests.length, 4);
  assert.equal(requests[2][1].snapshotId, null);
  assert.equal(requests[2][1].refresh, undefined);
  assert.equal(element('listPane').children[0].children[1].children[0], card);
  assert.equal(run("cardStats.get('chat').turnCount"), 2);
  note = 'Changed in host';
  run('Date.now = () => 15000');
  await windowHandlers.focus();
  assert.equal(run('state.items[0].note'), note);
});

test('note, tags and star edit a rendered card in place and remove unused filters', async () => {
  const requests = [];
  const { run, element } = createPanel((path, body) => {
    requests.push(path);
    if (path === '/api/meta/update') return { meta: { note: body.note, tags: body.tags } };
    if (path === '/api/tags') return { tags: [{ name: 'remain' }] };
    if (body.projectKey) return { items: [{ id: 'chat', title: 'Chat', tags: ['old', 'remain'] }] };
    return { groups: [{ key: 'p', label: 'Project', total: 1 }], counts: { starred: 0 }, allTags: ['old', 'remain'] };
  }, 'en', { renderCards: true });
  await run('loadList()');
  const card = element('listPane').children[0].children[1].children[0];
  run("cardStats.set('chat', { turnCount: 2 });");
  await run("saveNote('chat', 'Revised')");
  await run("saveTags('chat', ['remain'])");
  await run("updateNativeAnnotation('chat', { starred: true }, 'starred')");
  assert.equal(element('listPane').children[0].children[1].children[0], card);
  assert.match(card.querySelector('.card-note').innerHTML, /Revised/);
  assert.doesNotMatch(card.querySelector('.card-tags').innerHTML, /#old/);
  assert.equal(card.querySelector('.js-star').textContent, '★');
  assert.equal(element('cnt-starred').textContent, '1');
  assert.equal(run("cardStats.get('chat').turnCount"), 2);
  assert.equal(run("state.groupPages.get('p').items[0].note"), 'Revised');
  assert.equal(run('state.allTags.join()'), 'remain');
  assert.equal(requests.filter(path => path === '/api/conversations').length, 2);
});

test('preview metadata owns explicit empty values and supplies fallback only for missing fields', async () => {
  const { run, element } = createPanel(() => ({ id: 'chat', title: 'Current', tags: [], starred: false, nativeTags: null }));
  run("state.items = [{ id: 'chat', title: 'Old', note: 'Fallback', starred: true, tags: ['old'], nativeTags: ['old'] }];");
  await run("openPreview('chat')");
  assert.equal(run('state.previewData.title'), 'Current');
  assert.equal(run('state.previewData.starred'), false);
  assert.equal(run('state.previewData.tags.length'), 0);
  assert.equal(run('state.previewData.nativeTags'), null);
  assert.equal(element('noteInput').value, 'Fallback');
});

test('hidden glider does not measure its active tab', () => {
  const { run } = createPanel(() => ({}));
  assert.doesNotThrow(() => run(`syncGlider({ offsetParent: null, classList: {} }, {},
    { get offsetWidth() { throw new Error('hidden tab measured'); } })`));
});

test('opening another preview clears previous data and disables the delete button', async () => {
  const response = deferred();
  const { element, run } = createPanel(() => response.promise);
  run("state.previewData = { id: 'old', title: 'old' };");
  previewAction(element,'delete')?.handlers.click();
  const request = run("openPreview('new')");
  assert.equal(run('state.previewData'), null);
  assert.equal(run('state.pendingDeleteId'), null);
  assert.equal(element('pvMoreBtn').disabled, true);
  response.resolve({ id: 'new', title: 'new' });
  await request;
  assert.equal(element('pvMoreBtn').disabled, false);
});

test('a late preview response cannot replace the most recently selected session', async () => {
  const replies = { A: deferred(), B: deferred() };
  const { run } = createPanel((_, { conversationId }) => replies[conversationId].promise);
  const first = run("openPreview('A')");
  const second = run("openPreview('B')");
  replies.B.resolve({ id: 'B' });
  await second;
  replies.A.resolve({ id: 'A' });
  await first;
  assert.equal(run('state.previewData.id'), 'B');
});

test('failed preview stays disabled and cannot target the previous session', async () => {
  const { run, element } = createPanel(async () => { throw new Error('offline'); });
  run("state.previewData = { id: 'old', title: 'old' };");
  await run("openPreview('new')");
  assert.equal(run('state.previewData'), null);
  assert.equal(element('pvMoreBtn').disabled, true);
  previewAction(element,'delete')?.handlers.click();
  assert.equal(run('state.pendingDeleteId'), null);
});

test('a late list response cannot become the input to stale cleanup', async () => {
  const replies = { active: deferred(), stale: deferred() };
  const requests = [];
  const { element, run } = createPanel((url, payload) => {
    if (url === '/api/conversations') return replies[payload.tab].promise;
    requests.push(payload);
    return { succeeded: [], failed: [], unchanged: [], changes: [] };
  });
  const old = run("state.tab = 'active'; loadList()");
  const latest = run("state.tab = 'stale'; state.staleDays = 14; loadList()");
  assert.equal(element('archiveAllStaleBtn').disabled, true);
  replies.stale.resolve({ items: [{ id: 'stale' }] });
  await latest;
  replies.active.resolve({ items: [{ id: 'recent' }] });
  await old;
  assert.equal(run('state.items[0].id'), 'stale');
  assert.equal(element('archiveAllStaleBtn').disabled, false);
  await element('archiveAllStaleBtn').handlers.click({ currentTarget: element('archiveAllStaleBtn') });
  assert.deepEqual(requests[0], { conversationIds: ['stale'], archived: true, staleDays: 14, locale: 'zh-CN' });
});

test('a failed list refresh disables stale cleanup and bulk actions', async () => {
  const { element, run } = createPanel(async () => { throw new Error('offline'); });
  run("state.tab = 'stale'; state.items = [{ id:'old' }]; state.checkedIds.add('old'); updateBatchBar();");
  await run('loadList()');
  assert.equal(run('state.items.length'), 0);
  assert.equal(element('archiveAllStaleBtn').disabled, true);
  assert.equal(element('batchArchiveBtn').disabled, true);
  assert.equal(element('batchRestoreBtn').disabled, true);
});

test('partial batch failure is visible and undo sends only the recorded changes', async () => {
  const requests = [];
  const changes = [{ id: 'active', previousArchived: false, archived: true }];
  const { run } = createPanel((path, body) => {
    if (path === '/api/conversations') return { items: [] };
    requests.push(body);
    if (body.undo) return { succeeded: ['active'], unchanged: [], failed: [], changes: [] };
    return {
      succeeded: ['active'],
      unchanged: ['archived'],
      failed: [{ id: 'blocked', error: '会话正在运行' }],
      changes,
    };
  });
  await run("setConversationsArchived(['active','archived','blocked'], true)");
  assert.match(run('toast.message'), /成功 1 条.*失败 1 条.*会话正在运行/);
  assert.equal(run('toast.label'), '撤回');
  await run('toast.action()');
  assert.deepEqual(requests[1], { undo: changes, locale: 'zh-CN' });
});

test('preview displays its transcript source and any warning', async () => {
  const { element, run } = createPanel(async () => ({
    id: 'A', title: 'A', source: 'fts', warnings: ['正文仅来自索引片段'],
  }));
  await run("openPreview('A')");
  assert.match(element('pvSource').textContent, /索引.*正文仅来自索引片段/);
  assert.equal(element('pvSource').hidden, false);
});

test('preview hides source status bar for healthy full transcripts', async () => {
  const { element, run } = createPanel(async () => ({
    id: 'A', title: 'A', source: 'transcript_full', warnings: [],
  }));
  await run("openPreview('A')");
  assert.equal(element('pvSource').hidden, true);
  assert.equal(element('pvSource').textContent, '');
});


test('undo is offered while the post-mutation list refresh is pending', async () => {
  const refresh = deferred();
  const { run } = createPanel((path) => {
    if (path === '/api/conversations') return refresh.promise;
    return { succeeded: ['A'], unchanged: [], failed: [],
      changes: [{ id: 'A', previousArchived: false, archived: true }] };
  });
  const archive = run("setConversationsArchived(['A'], true)");
  try {
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(run('globalThis.toast?.label'), '撤回');
    assert.equal(run('state.archivePending'), false);
  } finally {
    refresh.resolve({ items: [] });
    await archive;
  }
});

test('an archive result supersedes a preview that was requested before the archive', async () => {
  const oldPreview = deferred();
  const native = deferred();
  let previews = 0;
  const { run } = createPanel((path) => {
    if (path === '/api/set-archived') return native.promise;
    if (path === '/api/conversations') return { items: [] };
    if (++previews === 1) return oldPreview.promise;
    return { id: 'A', archived: true };
  });
  const preview = run("openPreview('A')");
  const archive = run("setConversationsArchived(['A'], true)");
  native.resolve({ succeeded: ['A'], unchanged: [], failed: [],
    changes: [{ id: 'A', previousArchived: false, archived: true }] });
  await archive;
  oldPreview.resolve({ id: 'A', archived: false });
  await preview;
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(run('state.previewData.archived'), true);
});

test('an unchanged archive result corrects an out-of-date preview state', async () => {
  const { run } = createPanel((path) => path === '/api/set-archived'
    ? { succeeded: [], unchanged: ['A'], failed: [], changes: [] }
    : { items: [] });
  run("state.selectedId = 'A'; state.previewData = { id: 'A', archived: false };");
  await run("setConversationsArchived(['A'], true)");
  assert.equal(run('state.previewData.archived'), true);
});


test('the previous undo button is disabled during a second archive request', async () => {
  const reply = deferred();
  const { run, element } = createPanel((path) => path === '/api/conversations'
    ? { items: [] }
    : reply.promise);
  const undoButton = element('toastAction');
  run("showToast(() => '已归档', 'undo', () => {})");
  const archive = run("setConversationsArchived(['B'], true)");
  try {
    assert.equal(undoButton.disabled, true);
  } finally {
    reply.resolve({ succeeded: [], unchanged: ['B'], failed: [], changes: [] });
    await archive;
  }
});

test('the first list request uses the saved language or the WebView default', async () => {
  for (const [webViewLanguage, saved, initialLocale, expected] of [
    ['zh-TW', 'en', 'zh-TW', 'en'],
    ['zh-TW', null, 'zh-TW', 'zh-TW'],
    ['zh-Hant', null, 'zh-TW', 'zh-TW'],
    ['zh-HK', null, 'zh-TW', 'zh-TW'],
    ['zh-MO', null, 'zh-TW', 'zh-TW'],
    ['zh-Hans-TW', null, 'zh-CN', 'zh-CN'],
    ['zh-Hant-CN', null, 'zh-TW', 'zh-TW'],
    ['ja-JP', null, 'ja', 'ja'],
    ['ja', 'zh-CN', 'ja', 'zh-CN'],
    ['en-US', 'ja', 'en', 'ja'],
    ['en-US', 'zh-TW', 'en', 'zh-TW'],
    ['ko-KR', null, 'ko', 'ko'],
    ['ko', null, 'ko', 'ko'],
    ['en-US', 'ko', 'en', 'ko'],
    ['en-US', null, 'en', 'en'],
    [undefined, null, 'zh-CN', 'zh-CN'],
  ]) {
    const requests = [];
    const { element, run } = createPanel((path, body) => {
      requests.push([path, body.locale]);
      if (path === '/api/preferences') return { language: saved };
      return { items: [] };
    }, webViewLanguage);
    await run('initializePanel()');
    assert.equal(element('languageSelect').value, expected);
    assert.equal(run('document.documentElement.lang'), expected);
    assert.deepEqual(requests, [['/api/preferences', initialLocale], ['/api/conversations', expected]]);
  }
});

test('switching language reloads the current filters and preview without accepting earlier responses', async () => {
  const oldList = deferred();
  const oldPreview = deferred();
  const requests = [];
  const { element, run } = createPanel((path, body) => {
    requests.push([path, body]);
    if (path === '/api/preferences') return { language: body.language };
    if (path === '/api/conversations') return body.locale === 'en'
      ? { items: [{ id: 'A' }], warnings: ['List warning.'], groupOptions: [{ key: 'group:old', label: 'Native group' }] }
      : oldList.promise;
    return body.locale === 'en'
      ? { id: 'A', title: '项目原名', source: 'fts', warnings: ['Index fallback.'] }
      : oldPreview.promise;
  });
  run("state.tab = 'all'; state.query = '术语'; state.tag = '标签'; state.forkOnly = true;");
  const listRequest = run('loadList()');
  const previewRequest = run("openPreview('A')");
  element('languageSelect').value = 'en';
  await element('languageSelect').handlers.change();
  oldList.resolve({ items: [], warnings: ['旧警告'] });
  oldPreview.resolve({ id: 'A', title: '旧标题', warnings: ['旧正文警告'] });
  await Promise.all([listRequest, previewRequest]);
  assert.deepEqual(requests[2], ['/api/preferences', { language: 'en', locale: 'en' }]);
  const preview = requests.find(([path, body]) => path === '/api/preview' && body.locale === 'en');
  assert.deepEqual(preview?.[1], { conversationId: 'A', locale: 'en' });
  const list = requests.find(([path, body]) => path === '/api/conversations' && body.locale === 'en');
  assert.deepEqual(list?.[1], {
    grouped: true, tab: 'all', query: '术语', groupKey: '', tag: '标签',
    sort: 'updated', forkOnly: true, staleDays: 7, searchMode: 'literal', timePreset: '', page: 1, pageSize: 50,
    includeMatchingIds: false, snapshotId: null, searchClientId: run('searchClientId'), searchSequence: 2, locale: 'en',
  });
  const option = element('groupSelect').children[0];
  assert.equal(option.value, 'group:old');
  assert.equal(option.textContent, 'Native group');
  assert.equal(element('groupSelect').hidden, false);
  assert.equal(element('listWarning').textContent, 'List warning.');
  assert.equal(element('pvTitle').textContent, '项目原名');
  assert.match(element('pvSource').textContent, /Index.*Index fallback\./);
});

test('language change keeps Undo available in the selected language', async () => {
  const requests = [];
  const changes = [{ id: 'A', previousArchived: false, archived: true }];
  const { element, run } = createPanel((path, body) => {
    if (path === '/api/preferences') return { language: body.language };
    if (path === '/api/conversations') return { items: [] };
    requests.push(body);
    return { succeeded: ['A'], unchanged: [], failed: [], changes };
  });
  await run("setConversationsArchived(['A'], true)");
  assert.equal(element('toastAction').textContent, '撤回');
  element('languageSelect').value = 'en';
  await element('languageSelect').handlers.change();
  assert.equal(element('toastAction').textContent, 'Undo');
  assert.equal(element('toastAction').disabled, false);
  await element('toastAction').onclick();
  assert.deepEqual(requests[1], { undo: changes, locale: 'en' });
});

test('a failed language save leaves the previous language and Undo available', async () => {
  const requests = [];
  const changes = [{ id: 'A', previousArchived: false, archived: true }];
  const { element, run } = createPanel((path, body) => {
    requests.push([path, body]);
    if (path === '/api/preferences') throw new Error('offline');
    if (path === '/api/conversations') return { items: [] };
    return { succeeded: ['A'], unchanged: [], failed: [], changes };
  });
  await run("setConversationsArchived(['A'], true)");
  element('languageSelect').value = 'en';
  await element('languageSelect').handlers.change();
  assert.equal(element('languageSelect').value, 'zh-CN');
  assert.equal(element('languageSelect').disabled, false);
  assert.match(element('languageStatus').textContent, /未能保存界面语言/);
  assert.equal(element('toastAction').textContent, '撤回');
  await element('toastAction').onclick();
  assert.deepEqual(requests.find(([, body]) => body.undo), ['/api/set-archived', { undo: changes, locale: 'zh-CN' }]);
});

test('a rename completed during a language refresh supersedes the preview snapshot', async () => {
  const rename = deferred();
  const englishPreview = deferred();
  const { element, run } = createPanel((path, body) => {
    if (path === '/api/preferences') return { language: body.language };
    if (path === '/api/conversations') return { items: [] };
    if (path === '/api/meta/update') return rename.promise;
    if (body.locale === 'en') return englishPreview.promise;
    return { id: 'A', title: '原来的标题' };
  });
  await run("openPreview('A')");
  const updating = run("updateNativeAnnotation('A', { title: '新标题' }, 'renamed')");
  element('languageSelect').value = 'en';
  const switching = element('languageSelect').handlers.change();
  await new Promise((resolve) => setImmediate(resolve));
  rename.resolve({});
  await updating;
  englishPreview.resolve({ id: 'A', title: '原来的标题' });
  await switching;
  assert.equal(element('pvTitle').textContent, '新标题');
});


test('switching language keeps a pending deletion locked until the request finishes', async () => {
  const deletion = deferred();
  const requests = [];
  const { element, run } = createPanel((path, body) => {
    requests.push([path, body]);
    if (path === '/api/preferences') return { language: body.language };
    if (path === '/api/conversations') return { items: [] };
    if (path === '/api/trash') return deletion.promise;
    return { id: 'A', title: 'Session A', source: 'fts', warnings: [body.locale === 'en' ? 'Index only.' : '仅索引'] };
  });

  await run("openPreview('A')");
  previewAction(element,'delete')?.handlers.click();
  const pending = element('deleteConfirmBtn').handlers.click();
  try {
    element('languageSelect').value = 'en';
    await element('languageSelect').handlers.change();
    assert.equal(requests.some(([path, body]) => path === '/api/preview' && body.locale === 'en'), false);
    assert.equal(element('pvMoreBtn').disabled, true);
    assert.equal(run('state.previewData'), null);
  } finally {
    deletion.reject(new Error('Delete request failed'));
    await pending;
  }
  assert.equal(element('pvMoreBtn').disabled, false);
  assert.match(element('pvSource').textContent, /Index only\./);
  assert.equal(requests.filter(([path]) => path === '/api/trash').length, 1);
});

test('English brand uses Session Manager and timestamps format in local timezone', () => {
  const { run } = createPanel(() => ({ items: [] }), 'en-US');
  run("applyLocale('en')");
  assert.equal(run('document.title'), 'Session Manager');
  const formatted = run("formatTimestamp('2026-11-26T10:30:00Z')");
  assert.ok(formatted.length > 0);
  assert.equal(formatted.includes('UTC'), false);
});

test('paging counts conversations and retains cross-page checked chats until filters change', async () => {
  const calls = [];
  const { element, run } = createPanel((path, body) => {
    calls.push(body);
    if (!body.projectKey) return { groups: [{ key: 'one', label: 'One', total: 51 }], snapshotId: 'first' };
    return { page: body.page, total: 51, items: [{ id: body.page === 2 ? 'B' : 'A', title: 'sample', archived: true }] };
  }, 'en', { renderCards: true });
  await run('loadList()');
  assert.equal(calls[0].pageSize, 50);
  run('state.batchMode = true');
  element('selectAllBtn').handlers.click();
  const pager = element('listPane').children[0].children[1].children.at(-1);
  await pager.children.at(-1).handlers.click();
  assert.equal(calls[2].snapshotId, 'first');
  assert.equal(calls[2].page, 2);
  element('selectAllBtn').handlers.click();
  assert.deepEqual(Array.from(run('state.checkedIds')), ['A','B']);
  await element('groupSelect').handlers.change({target:{value:'ungrouped'}});
  assert.equal(calls.at(-1).page, 1);
  assert.equal(calls.at(-1).groupKey, 'ungrouped');
  assert.equal(run('state.checkedIds.size'), 0);
});

test('bulk deletion freezes confirmed IDs and cancellation sends no mutation', async () => {
  const submitted = [];
  const { element, run } = createPanel((path, body) => {
    if (path === '/api/trash') { submitted.push(body.conversationIds); return {succeeded:['A'], failed:[], warnings:[]}; }
    return {items:[{id:'A', title:'First', archived:true}],page:1,total:1};
  });
  run("state.tab = 'archived'; state.batchMode = true");
  await run('loadList()');
  element('selectAllBtn').handlers.click();
  element('batchDeleteBtn').handlers.click();
  element('deleteCancelBtn').handlers.click();
  assert.equal(submitted.length, 0);
  element('batchDeleteBtn').handlers.click();
  run("state.checkedIds.add('late')");
  await Promise.all([element('deleteConfirmBtn').handlers.click(), element('deleteConfirmBtn').handlers.click()]);
  assert.deepEqual(submitted, [['A']]);
});

test('idle cleanup includes all matching chats beyond the current page', async () => {
  const archived = [];
  const { element, run } = createPanel((path, body) => {
    if (path.endsWith('/set-archived')) {archived.push(...body.conversationIds); return {succeeded:[],unchanged:[],failed:[],changes:[]};}
    return {items:[{id:'A'}], page:1,total:51,matchingIds:['A','B']};
  });
  run("state.tab = 'stale'");
  await run('loadList()');
  await element('archiveAllStaleBtn').handlers.click({currentTarget:element('archiveAllStaleBtn')});
  assert.deepEqual(archived, ['A','B']);
});

test('keywords highlight matches multiple non-adjacent terms without corrupting HTML tags and updates preview on mode switch', async () => {
  let renderPreviewCalls = 0;
  const { element, run } = createPanel(() => ({ items: [] }));
  run('renderPreview = () => { globalThis.__renderPreviewCalls = (globalThis.__renderPreviewCalls || 0) + 1; };');
  run("state.searchMode = 'keywords';");
  const highlighted = run(`highlightText('<span>alpha middle beta</span> <a href="https://example.com">beta link</a> <code>alpha</code>', 'alpha beta')`);
  assert.equal(highlighted, '<span><mark>alpha</mark> middle <mark>beta</mark></span> <a href="https://example.com"><mark>beta</mark> link</a> <code><mark>alpha</mark></code>');
  const tagSafe = run(`highlightText('<a href="https://example.com">href text</a>', 'href a')`);
  assert.equal(tagSafe, '<a href="https://example.com"><mark>href</mark> text</a>');
  run("state.previewData = { id: 'p1', messages: [] };");
  await element('searchModeSelect').handlers.change({ target: { value: 'literal' } });
  renderPreviewCalls = run('globalThis.__renderPreviewCalls');
  assert.equal(renderPreviewCalls, 1);
  assert.equal(run('state.searchMode'), 'literal');
});

test('groupSelect hides without native groups and vanished active filters keep fallback selections', async () => {
  let payload = {
    items: [],
    groupOptions: [{ key: 'ungrouped', label: 'Ungrouped' }],
    allTags: ['t1'],
  };
  const { element, run } = createPanel(() => payload);
  await run('loadList()');
  assert.equal(element('groupSelect').hidden, true);

  payload = {
    items: [],
    groupOptions: [{ key: 'group:eng', label: 'eng' }, { key: 'ungrouped', label: 'Ungrouped' }],
    allTags: [],
  };
  run("state.tag = 'goneTag'; state.groupKey = 'group:gone';");
  await run('loadList()');
  assert.equal(element('groupSelect').hidden, false);
  assert.equal(element('groupSelect').value, 'group:gone');
  assert.equal(element('groupSelect').children.at(-1).value, 'group:gone');
  assert.equal(element('tagSelect').value, 'goneTag');
  assert.equal(element('tagSelect').children.at(-1).value, 'goneTag');
});

test('Active is the first tab and the default list query keeps unarchived chats', async () => {
  const tabs = [...html.matchAll(/class="(tab-btn[^"]*)" data-tab="([^"]+)"/g)].map(([, style, tab]) => [style, tab]);
  assert.deepEqual(tabs.map(([, tab]) => tab), ['active', 'archived', 'starred', 'all', 'stale', 'trash']);
  assert.deepEqual(tabs.filter(([style]) => style.split(' ').includes('active')).map(([, tab]) => tab), ['active']);
  const chats = [{ id: 'idle', archived: false }, { id: 'running', archived: false, isRunning: true }, { id: 'old', archived: true }];
  const { run } = createPanel((path, body) => {
    if (path === '/api/preferences') return { language: null };
    assert.equal(body.tab, 'active');
    assert.equal(body.page, 1);
    if (!body.projectKey) return { groups: [{ key: 'one', label: 'One', total: 2 }], snapshotId: 'snapshot' };
    return { items: chats.filter(chat => !chat.archived) };
  });
  await run('initializePanel()');
  assert.equal(run("state.items.map(chat => chat.id).join(',')"), 'idle,running');
  assert.match(run("t('activeTab')"), /活跃/);
});

test('the five panel dictionaries share keys, value types, and function arities', () => {
  const { run } = createPanel(() => ({}));
  assert.deepEqual(Array.from(run('Object.keys(messages)')), ['zh-CN', 'en', 'zh-TW', 'ja', 'ko']);
  for (const locale of ['en', 'zh-TW', 'ja', 'ko']) {
    assert.equal(run("Object.keys(messages['zh-CN']).sort().join()"), run("Object.keys(messages['" + locale + "']).sort().join()"));
    assert.equal(run("Object.entries(messages['" + locale + "']).every(([key,value]) => typeof value === typeof messages['zh-CN'][key] && !!value)"), true);
    assert.equal(run("Object.entries(messages['" + locale + "']).every(([key,value]) => typeof value !== 'function' || value.length === messages['zh-CN'][key].length)"), true);
  }
});

test('time presets open a matching workspace and travel with its grouped request', async () => {
  const calls = [];
  const groups = [
    { key: 'new', label: 'Recent', total: 1, lastModifiedMs: 200 },
    { key: 'old', label: 'Old', total: 1, lastModifiedMs: 100 },
  ];
  const { run, element } = createPanel((path, body) => {
    if (path !== '/api/conversations') return {};
    calls.push(body);
    return body.projectKey ? { items: [] } : { groups: body.timePreset ? [groups[1]] : groups };
  }, 'en', { renderCards: true });
  const filter = element('timePresetSelect');
  let filtered = false;
  filter.classList.toggle = (name, enabled) => { if (name === 'is-filtered') filtered = enabled; };
  await run('loadList()');
  assert.equal(calls.at(-1).projectKey, 'new');
  assert.equal(calls.at(-1).timePreset, '');
  filter.value = 'older';
  await filter.handlers.change({ target: filter });
  assert.equal(calls.at(-1).projectKey, 'old');
  assert.equal(calls.at(-1).timePreset, 'older');
  assert.equal(filtered, true);
  assert.equal(element('listPane').children[0].children[0].children[0]['aria-expanded'], true);
  filter.value = '';
  await filter.handlers.change({ target: filter });
  assert.equal(calls.at(-1).timePreset, '');
  assert.equal(filtered, false);
});

test('a scoped time preset response from the next day reloads workspace headers before rendering', async () => {
  const calls = [];
  const group = { key: 'recent', label: 'Recent', total: 1, lastModifiedMs: 200 };
  const { run } = createPanel((path, body) => {
    if (path !== '/api/conversations') return {};
    calls.push(body);
    const base = { snapshotId: 'same-snapshot' };
    if (body.projectKey) return { ...base, timePresetDay: '2026-12-01', items: [] };
    return { ...base, timePresetDay: calls.length === 1 ? '2026-11-30' : '2026-12-01', groups: [group] };
  }, 'en', { renderCards: true });
  await run("state.timePreset='today'; loadList()");
  assert.deepEqual(calls.map(({ projectKey }) => projectKey), [undefined, 'recent', undefined, 'recent']);
  assert.equal(calls[2].snapshotId, null);
});

test('switching to a new locale keeps the selected archive view on refresh', async () => {
  const calls = [];
  const { element, run } = createPanel((path, body) => {
    calls.push([path, body]);
    if (path === '/api/preferences') return { language: body.language };
    return { items: [] };
  });
  run("state.tab = 'archived'");
  for (const [locale, label] of [['zh-TW', '使用者'], ['ja', 'ユーザー']]) {
    element('languageSelect').value = locale;
    await element('languageSelect').handlers.change();
    assert.equal(run('document.documentElement.lang'), locale);
    assert.match(run("t('userRole')"), new RegExp(label));
    assert.equal(calls.at(-1)[1].tab, 'archived');
    assert.equal(calls.at(-1)[1].locale, locale);
  }
});

test('grouped list requests only the newest workspace until another is expanded and resets after search', async () => {
  const calls = [];
  const { run, element } = createPanel((path, body) => {
    if (path === '/api/conversation-stats') return { stats: {} };
    calls.push(body);
    if (!body.projectKey) return { groups: [
      { key: 'old', label: 'Same', total: 51, lastModified: '2026-11-01' },
      { key: 'new', label: 'Same', total: 1, lastModified: '2026-11-02' },
    ], snapshotId: 'root' };
    return { items: [{ id: body.projectKey }], total: body.projectKey === 'old' ? 51 : 1, page: body.page };
  }, 'en', { renderCards: true });
  await run('loadList()');
  assert.equal(calls[0].grouped, true);
  assert.deepEqual(calls.map(call => call.projectKey), [undefined, 'new']);
  assert.equal(calls[1].snapshotId, 'root');
  const firstGroup = element('listPane').children[0].children[0].children[0];
  assert.equal(firstGroup.type, 'button');
  assert.equal(firstGroup['aria-expanded'], false);
  await firstGroup.handlers.click();
  assert.equal(firstGroup['aria-expanded'], true);
  assert.equal(calls[2].projectKey, 'old');
  assert.equal(calls[2].snapshotId, 'root');
  firstGroup.handlers.click();
  await run("state.query = 'needle'; loadList()");
  assert.deepEqual(calls.slice(-2).map(call => call.projectKey).sort(), ['new', 'old']);
  await run("state.query = ''; loadList()");
  assert.equal(run('state.items.map(i => i.id).join()'), 'new');
});

test('settings hides the session surfaces and preserves the search and tab', async () => {
  const { element, run } = createPanel(() => ({ groups: [] }));
  run("state.query = 'needle'; state.tab = 'trash'");
  element('settingsBtn').handlers.click();
  assert.equal(element('libraryTools').hidden, true);
  assert.equal(element('mainSplit').hidden, true);
  element('libraryBtn').handlers.click();
  assert.equal(element('libraryTools').hidden, false);
  assert.equal(run('state.query'), 'needle');
  assert.equal(run('state.tab'), 'trash');
});

test('statistics describe partial counts and retain precise byte totals', () => {
  const { run } = createPanel(() => ({}), 'en');
  assert.match(run("formatTurns({turnCount: 2, turnStatus: 'partial'})"), /at least 2/i);
  assert.match(run("formatStorage({fileCount: 3, sizeBytes: 1048576, storageStatus: 'partial'}).label"), /3.*1 MiB.*partial/i);
  assert.match(run("formatStorage({fileCount: 3, sizeBytes: 1048576, storageStatus: 'partial'}).title"), /1,048,576/);
});

test('statistics are requested for intersecting cards only and discard work after switching surfaces', async () => {
  let observer;
  const old = deferred();
  const calls = [];
  class Observer {
    constructor(callback) { this.callback = callback; observer = this; }
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  const { run, element } = createPanel((path, body) => {
    if (path === '/api/conversation-stats') {
      calls.push(body);
      return calls.length === 1 ? old.promise : {
        stats: { a: { turnCount: 3, turnStatus: 'complete' } },
      };
    }
    if (!body.projectKey) return { snapshotId: 'current', groups: [{ key: 'one', label: 'One', total: 2 }] };
    return { items: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }], total: 2 };
  }, 'en', { IntersectionObserver: Observer, renderCards: true });
  await run('loadList()');
  const firstCard = () => element('listPane').children[0].children[1].children[0];
  assert.equal(calls.length, 0);
  observer.callback([{ target: firstCard(), isIntersecting: true }]);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls[0], { conversationIds: ['a'], snapshotId: 'current', locale: 'en' });
  element('settingsBtn').handlers.click();
  element('libraryBtn').handlers.click();
  observer.callback([{ target: firstCard(), isIntersecting: true }]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(firstCard().querySelector('.card-turns').textContent, '3 turns');
  old.resolve({ stats: { a: { turnCount: 9, turnStatus: 'complete' } } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(firstCard().querySelector('.card-turns').textContent, '3 turns');
});

test('trash only exposes restore and permanent delete and displays a failing item by name', async () => {
  const actions = [];
  const { run, element } = createPanel((path, body) => {
    if (path === '/api/preview') return { id: 'A', title: 'A', archived: true, trashedAt: 1400000000000, purgeAt: 1400604800000 };
    if (path === '/api/conversations') return { groups: [] };
    actions.push([path, body.conversationIds]);
    return { succeeded: [], failed: [{ id: 'A', error: 'Still running' }] };
  }, 'zh-CN');
  run("state.tab = 'trash'");
  await run("openPreview('A')");
  assert.equal(previewAction(element,'open'), undefined);
  assert.equal(previewAction(element,'rename'), undefined);
  assert.match(element('pvTrashInfo').textContent, /自动清理时间/);
  previewAction(element,'delete')?.handlers.click();
  assert.match(element('deleteModalDesc').textContent, /彻底删除.*1.*条/);
  await element('deleteConfirmBtn').handlers.click();
  assert.deepEqual(actions[0], ['/api/purge-trash', ['A']]);
  assert.match(element('batchDetails').textContent, /A.*Still running/);
  await previewAction(element,'archive').handlers.click();
  assert.deepEqual(actions[1], ['/api/restore-trash', ['A']]);
});

test('a page from a different snapshot refreshes workspace headers before showing any cards', async () => {
  let snapshot = 'old';
  const calls = [];
  const { run } = createPanel((path, body) => {
    calls.push(body);
    if (!body.projectKey) return { snapshotId: snapshot, groups: [{ key: 'one', label: snapshot, total: 1 }] };
    if (snapshot === 'old') {
      snapshot = 'new';
      return { snapshotId: snapshot, items: [{ id: 'out-of-date' }], total: 1 };
    }
    return { snapshotId: snapshot, items: [{ id: 'current' }], total: 1 };
  });
  await run('loadList()');
  assert.equal(run('state.groups[0].label'), 'new');
  assert.equal(run('state.items[0].id'), 'current');
  assert.equal(calls[2].snapshotId, null);
});

test('clearSearchBtn precedes searchModeSelect, stale button shows total count, and settings skips focus refresh', async () => {
  assert.ok(html.indexOf('id="clearSearchBtn"') < html.indexOf('id="searchModeSelect"'));
  let convCalls = 0;
  let focusHandler = null;
  const elements = new Map();
  function makeEl() {
    return {
      style: {}, dataset: {}, handlers: {}, children: [], textContent: '',
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      setAttribute(n, v) { this[n] = v; },
      removeAttribute(n) { delete this[n]; },
      addEventListener(ev, fn) { this.handlers[ev] = fn; },
      querySelectorAll() { return []; },
      appendChild(c) { this.children.push(c); },
      focus() {},
    };
  }
  const el = id => {
    if (!elements.has(id)) elements.set(id, makeEl());
    return elements.get(id);
  };
  const { createContext, runInContext } = await import('node:vm');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const ctx = createContext({
    navigator: { language: 'en' },
    setTimeout() {}, clearTimeout() {},
    document: {
      body: { contains: () => true }, documentElement: {}, getElementById: el,
      createElement: makeEl, querySelectorAll: () => [],
    },
    window: {
      addEventListener(ev, fn) { if (ev === 'focus') focusHandler = fn; },
      sidecar: { fetch: async (path) => {
        if (path === '/api/conversations') {
          convCalls++;
          return { ok: true, json: async () => ({ groups: [], items: [{ id: 's1' }], matchingIds: ['s1', 's2', 's3'] }) };
        }
        return { ok: true, json: async () => ({ language: 'en' }) };
      } },
    },
  });
  runInContext(script.replace(/    initializePanel\(\);\r?\n    window\.addEventListener/, '    window.addEventListener'), ctx);
  runInContext("state.tab = 'stale'; state.locale = 'en';", ctx);
  await runInContext('loadList()', ctx);
  assert.match(el('archiveAllStaleBtn').textContent, /\(3\)$/);

  const beforeFocus = convCalls;
  el('languageSelect').disabled = false;
  el('settingsBtn').handlers.click();
  focusHandler();
  assert.equal(convCalls, beforeFocus);
});

test('settings reads and writes export and retention preferences independently', async () => {
  const requests = [];
  const preferences = {
    language: 'en', exportDir: 'D:\\Exports', defaultExportDir: 'D:\\Default',
    trashRetentionDays: 7, trashSummary: { totalCount: 4, expiredCount: 1 },
  };
  const { element, run } = createPanel((path, body) => {
    if (path === '/api/conversations') return { groups: [] };
    requests.push([path, body]);
    return { ...preferences, ...body, ...(body.trashRetentionDays ? { dueCount: 3 } : {}) };
  }, 'en');
  await run('initializePanel()');
  assert.equal(element('exportDirInput').value, preferences.exportDir);
  assert.match(element('trashSummary').textContent, /4.*1/);
  element('exportDirInput').value = 'relative';
  await element('exportDirForm').handlers.submit({ preventDefault() {} });
  assert.equal(requests.length, 1);
  element('exportDirInput').value = 'D:\\Another';
  await element('exportDirForm').handlers.submit({ preventDefault() {} });
  assert.deepEqual(requests.at(-1), ['/api/preferences', { exportDir: 'D:\\Another', locale: 'en' }]);
  element('trashRetentionInput').value = '3';
  await element('trashRetentionForm').handlers.submit({ preventDefault() {} });
  assert.deepEqual(requests.at(-1), ['/api/preferences', { trashRetentionDays: 3, locale: 'en' }]);
  assert.match(element('trashSettingsStatus').textContent, /3.*next/i);
});

test('export option checkboxes immediately save their own preference and roll back on failure', async () => {
  const requests = [];
  const save = deferred();
  const { element, run } = createPanel((path, body) => {
    requests.push([path, body]);
    if (body.exportRedactSecrets) return save.promise;
    return { error: 'Could not save' };
  }, 'en');
  assert.match(html, /<input id="exportRedactToggle" type="checkbox"/);
  assert.match(html, /<input id="exportFrontmatterToggle" type="checkbox"/);
  run("applyLocale('en'); updatePreferences({ exportFrontmatter: true });");
  const redact = element('exportRedactToggle');
  const frontmatter = element('exportFrontmatterToggle');
  assert.equal(redact.checked, false);
  assert.equal(frontmatter.checked, true);
  redact.checked = true;
  const saved = redact.handlers.change();
  assert.equal(redact.disabled, true);
  assert.equal(redact.checked, true);
  assert.equal(frontmatter.disabled, true);
  save.resolve({ exportRedactSecrets: true, exportFrontmatter: true });
  await saved;
  assert.equal(redact.disabled, false);
  assert.match(element('exportDirStatus').textContent, /saved/i);
  frontmatter.checked = false;
  await frontmatter.handlers.change();
  assert.equal(frontmatter.checked, true);
  assert.equal(element('exportDirStatus').textContent, 'Could not save');
  assert.deepEqual(requests, [
    ['/api/preferences', { exportRedactSecrets: true, locale: 'en' }],
    ['/api/preferences', { exportFrontmatter: false, locale: 'en' }],
  ]);
});

test('AI history settings display the tool status and preserve the archived option when switched off', async () => {
  const requests = [];
  let enabled = true;
  let includeArchived = false;
  const { element, run } = createPanel((path, body) => {
    if (path !== '/api/preferences') return { items: [] };
    requests.push(body);
    enabled = body.aiHistoryMcpEnabled ?? enabled;
    includeArchived = body.aiHistoryIncludeArchived ?? includeArchived;
    return {
      aiHistoryMcpEnabled: enabled, aiHistoryIncludeArchived: includeArchived,
      aiHistoryStatus: { enabled, includeArchived, toolCount: enabled ? 4 : 0 },
    };
  }, 'en');
  assert.match(html, /id="aiHistoryCard"[^>]+aria-labelledby="aiHistoryHeading"/);
  assert.match(html, /id="aiHistoryStateBadge"[^>]+role="status"/);
  assert.match(html, /id="aiHistoryStatus"[^>]+role="status"/);
  assert.match(html, /id="ctxGuardForm"[\s\S]*?id="aiHistoryCard"[\s\S]*?id="exportDirHeading"/);
  await run('initializePanel()');
  const mcp = element('aiHistoryMcpToggle');
  const archive = element('aiHistoryArchivedToggle');
  const badge = element('aiHistoryStateBadge');
  assert.equal(mcp.checked, true);
  assert.equal(archive.checked, false);
  assert.equal(archive.disabled, false);
  assert.match(badge.textContent, /4 read-only tools/i);
  assert.match(run("t('aiHistoryHint')"), /new conversation/i);

  mcp.checked = false;
  await mcp.handlers.change();
  assert.equal(mcp.checked, false);
  assert.equal(archive.checked, false);
  assert.equal(archive.disabled, true);
  assert.match(badge.textContent, /no tools.*v2\.4\.3/i);
  assert.match(element('aiHistoryStatus').textContent, /new conversation/i);

  await archive.handlers.change();
  mcp.checked = true;
  await mcp.handlers.change();
  assert.equal(archive.disabled, false);
  assert.equal(archive.checked, false);
  assert.match(badge.textContent, /4 read-only tools/i);

  archive.checked = true;
  await archive.handlers.change();
  assert.equal(archive.checked, true);
  assert.deepEqual(requests, [
    { locale: 'en' },
    { aiHistoryMcpEnabled: false, locale: 'en' },
    { aiHistoryMcpEnabled: true, locale: 'en' },
    { aiHistoryIncludeArchived: true, locale: 'en' },
  ]);
});

test('AI history settings restore the saved switches and tool status after a failed write', async () => {
  const pending = deferred();
  const { element, run } = createPanel(() => pending.promise, 'en');
  run("updatePreferences({ aiHistoryMcpEnabled: true, aiHistoryIncludeArchived: true, aiHistoryStatus: { enabled: true, includeArchived: true, toolCount: 4 } });");
  const mcp = element('aiHistoryMcpToggle');
  const archive = element('aiHistoryArchivedToggle');
  const badge = element('aiHistoryStateBadge');
  mcp.checked = false;
  const saving = mcp.handlers.change();
  assert.equal(mcp.checked, false);
  assert.equal(mcp.disabled, true);
  assert.equal(archive.disabled, true);
  assert.match(badge.textContent, /4 read-only tools/i);

  pending.resolve({ error: 'Could not save' });
  await saving;
  assert.equal(mcp.checked, true);
  assert.equal(mcp.disabled, false);
  assert.equal(archive.checked, true);
  assert.equal(archive.disabled, false);
  assert.match(badge.textContent, /4 read-only tools/i);
  assert.equal(element('aiHistoryStatus').textContent, 'Could not save');

  archive.checked = false;
  await archive.handlers.change();
  assert.equal(archive.checked, true);
  assert.equal(element('aiHistoryStatus').textContent, 'Could not save');
});

test('selected sessions export to a folder and expose a reveal action alongside warnings', async () => {
  const requests = [];
  const result = deferred();
  const { element, run } = createPanel((path, body) => {
    requests.push([path, body]);
    return path === '/api/export-batch' ? result.promise : { ok: true };
  }, 'en');
  const button = element('batchExportBtn');
  run("applyLocale('en'); state.batchMode = true; state.listReady = true; updateBatchBar()");
  assert.equal(button.hidden, false);
  assert.equal(button.disabled, true);
  run("state.checkedIds.add('first').add('second'); updateBatchBar()");
  assert.equal(button.disabled, false);
  const saved = button.handlers.click();
  assert.equal(button.disabled, true);
  result.resolve({ ok: true, exportedCount: 1, failed: [{ id: 'second', error: 'Read failed' }], warnings: ['Warning text'], batchDir: 'D:\\Exports\\batch' });
  await saved;
  assert.equal(button.disabled, false);
  assert.match(run('toast.message'), /Exported 1.*1 failed.*Warning text/i);
  assert.match(run('toast.label'), /Open folder/i);
  await run('toast.action()');
  assert.deepEqual(requests, [
    ['/api/export-batch', { conversationIds: ['first', 'second'], locale: 'en' }],
    ['/api/reveal-file', { path: 'D:\\Exports\\batch', isFile: false, locale: 'en' }],
  ]);
  run("state.tab = 'trash'; updateBatchBar()");
  assert.equal(button.hidden, true);
  await button.handlers.click();
  assert.equal(requests.length, 2);
});

test('a tag card exports its tag and an all-failed batch shows the reason without a reveal action', async () => {
  const requests = [];
  const { element, run } = createPanel((path, body) => {
    requests.push([path, body]);
    return { ok: false, exportedCount: 0, failed: [{ id: 'first', error: 'Cannot open transcript' }], warnings: [] };
  }, 'en');
  run("applyLocale('en'); state.tagInventory = { tags: [{ name: 'sample', totalCount: 1 }, { name: 'empty', totalCount: 0 }] }; renderTagsInventory()");
  const grid = element('tagsGrid');
  assert.equal([...grid.innerHTML.matchAll(/js-tag-export/g)].length, 1);
  const button = { dataset: { tagAction: 'export' }, closest: () => ({ dataset: { tag: 'sample' } }) };
  await grid.handlers.click({ target: { closest: () => button }, stopPropagation() {} });
  assert.deepEqual(requests, [['/api/export-batch', { tag: 'sample', locale: 'en' }]]);
  assert.match(run('toast.message'), /Cannot open transcript/);
  assert.equal(run('toast.action'), null);
});

test('an assistant timeline starts closed, escapes content and reveals only available file paths', async () => {
  const requests = [];
  const { element, run } = createPanel((path, body) => {
    requests.push([path, body]);
    return { error: 'File moved' };
  }, 'en', { renderMessages: true });
  run("applyLocale('en'); state.previewData = { messages: [{ role: 'assistant', content: 'answer', activity: { toolCount: 3, tools: [{ name: '<edit>', count: 2 }], files: [{ name: 'source.js', path: 'D:/source.js' }, { name: 'unknown.js', path: null }], commands: ['<script>'] } }] }; renderPreview()");
  const messages = element('pvMessages');
  const block = messages.children[0];
  assert.match(block.innerHTML, /<div class="msg-head">[\s\S]*<details class="msg-activity">[\s\S]*<div class="msg-body-wrap">/);
  assert.match(block.innerHTML, /3 tool calls.*2 files changed/i);
  assert.match(block.innerHTML, /&lt;edit&gt;/);
  assert.match(block.innerHTML, /&lt;script&gt;/);
  assert.match(block.innerHTML, /<button[^>]*data-activity-file="0"[^>]*>source\.js<\/button>/);
  assert.match(block.innerHTML, /<span[^>]*>unknown\.js<\/span>/);
  const target = { closest: selector => selector === '.msg-block' ? block : { dataset: { activityFile: '0' } } };
  await messages.handlers.click({ target });
  assert.deepEqual(requests, [['/api/reveal-file', { path: 'D:/source.js', isFile: true, locale: 'en' }]]);
  assert.match(run('toast.message'), /File moved/);
  target.closest = selector => selector === '.msg-block' ? block : { dataset: { activityFile: '1' } };
  await messages.handlers.click({ target });
  assert.equal(requests.length, 1);
  let prevented = false;
  messages.handlers.contextmenu({
    target: { closest: selector => selector === '.msg-block' ? block : selector.includes('summary') ? {} : null },
    preventDefault() { prevented = true; },
  });
  assert.equal(prevented, false);
});

test('native fork and handoff fork stay in the default context menu and follow the saved preference', async () => {
  const opened = [];
  let enabled = true;
  const { element, run } = createPanel((path, body) => {
    if (path === '/api/preferences' && Object.hasOwn(body, 'handoffForkEnabled')) enabled = body.handoffForkEnabled;
    return { handoffForkEnabled: enabled };
  }, 'en', { toggleConversation: id => opened.push(id) });
  run("applyLocale('en'); state.previewData = { id: 'source', forkable: true, messages: [{ role: 'assistant', stepIndex: 1, content: 'Reply' }] }");
  const labels = () => {
    element('pvMessages').handlers.contextmenu({
      target: { closest: selector => selector === '.msg-block' ? { dataset: { msgIndex: '0' } } : null },
      preventDefault() {},
    });
    return element('msgContextMenu').children;
  };
  assert.equal(labels().some(button => /Handoff fork from/.test(button.innerHTML)), true);
  await labels().find(button => /Fork in Antigravity/.test(button.innerHTML)).handlers.click();
  assert.deepEqual(opened, ['source']);
  assert.match(run('toast.message'), /Git Worktree/i);
  const toggle = element('handoffForkToggle');
  toggle.checked = false;
  await toggle.handlers.change();
  assert.equal(labels().some(button => /Handoff fork from/.test(button.innerHTML)), false);
  assert.equal(labels().some(button => /Fork in Antigravity/.test(button.innerHTML)), true);
  toggle.checked = true;
  await toggle.handlers.change();
  assert.equal(labels().some(button => /Handoff fork from/.test(button.innerHTML)), true);
});

test('fork children navigate from both the preview and card, while the list sends fork and size filters', async () => {
  const requests = [];
  const { element, run } = createPanel((path, body) => {
    requests.push([path, body]);
    if (path === '/api/preview') return { id: body.conversationId, title: 'Branch', messages: [] };
    return { items: [], groups: [] };
  }, 'en', { renderCards: true });
  run("applyLocale('en'); state.previewData = { id: 'root', title: 'Origin', forkChildrenCount: 2, forkChildren: [{ id: 'one', title: '<Branch>' }, { id: 'two', title: 'Older', archived: true }] }; updatePreviewHeaderState();");
  assert.match(element('pvForkOrigin').innerHTML, /<details.*2 forks.*&lt;Branch&gt;.*Archived/is);
  const card = run("renderCard($('fixturePane'), { id: 'root', title: 'Origin', forkChildrenCount: 1, forkChildren: [{ id: 'two', title: 'Older' }], sizeBytes: 2048 })");
  assert.match(card.innerHTML, /<button[^>]+data-fork-target-id="two"/);
  assert.match(card.querySelector('.card-storage').textContent, /2 KiB/);
  let stopped = false;
  await element('pvForkOrigin').handlers.click({
    target: { closest: selector => selector === '[data-fork-target-id]' ? { dataset: { forkTargetId: 'one' } } : null },
    stopPropagation() { stopped = true; },
  });
  assert.equal(stopped, true);
  assert.deepEqual(requests.filter(([path]) => path === '/api/preview').map(([, { conversationId }]) => conversationId), ['one']);
  const choose = dataset => element('sortMenu').handlers.click({target:{closest:()=>({dataset})}});
  await choose({forkOnly:'true'});
  await choose({sort:'size'});
  assert.match(element('sortMenuBtn').textContent,/🌿/);
  const filters = requests.filter(([path]) => path === '/api/conversations').at(-1)[1];
  assert.equal(filters.forkOnly, true);
  assert.equal(filters.sort, 'size');
});

test('library shortcuts focus search, navigate rendered cards, switch preview and respect input and dialogs', async () => {
  const { element, run, windowHandlers } = createPanel((path, body) =>
    ({ id: body.conversationId, title: 'Fixture', messages: [] }), 'en');
  const cards = ['one', 'two'].map(conversationId => ({ dataset: { conversationId }, scrollIntoView(opts) { this.scroll = opts; } }));
  element('listPane').querySelectorAll = () => cards;
  const key = async (key, options = {}) => {
    let prevented = false;
    await windowHandlers.keydown({ key, preventDefault: () => { prevented = true; }, ...options });
    return prevented;
  };
  element('searchInput').select = () => { element('searchInput').selected = true; };
  assert.equal(await key('/'), true);
  assert.equal(run("document.activeElement === $('searchInput')"), true);
  assert.equal(element('searchInput').selected, true);
  assert.equal(await key('j', { target: { closest: () => true } }), false);
  element('createSessionDialog').open = true;
  assert.equal(await key('ArrowDown'), false);
  element('createSessionDialog').open = false;
  assert.equal(await key('j'), true);
  assert.equal(run('state.selectedId'), 'one');
  assert.equal(await key('ArrowDown'), true);
  assert.equal(run('state.selectedId'), 'two');
  assert.equal(await key('k'), true);
  assert.equal(run('state.selectedId'), 'one');
  assert.equal(await key('2'), true);
  assert.equal(run('state.previewTab'), 'stats');
  assert.equal(await key('1'), true);
  assert.equal(run('state.previewTab'), 'content');
  run("state.batchMode = true; $('pvTitleInput').style.display = 'block'; $('msgContextMenu').hidden = false");
  assert.equal(await key('Escape'), true);
  assert.equal(element('msgContextMenu').hidden, true);
  assert.equal(element('pvTitleInput').style.display, 'block');
  await key('Escape');
  assert.equal(element('pvTitleInput').style.display, 'none');
  await key('Escape');
  assert.equal(run('state.batchMode'), false);
  element('searchInput').value = 'something';
  assert.equal(await key('Escape', { target: element('searchInput') }), true);
  assert.equal(element('searchInput').value, '');
});

test('AGY-Context detail costs and copyable stats work without an exchange rate', async () => {
  const { element, run } = createPanel(() => ({}), 'en');
  run("applyLocale('en'); navigator.clipboard = { writeText(text) { globalThis.copied = text; } }; state.previewData = { id: 'c1', title: 'Sample' }; state.detailStats = { overview: { userTurns: 3, activeSpanMs: 60000 }, tools: { totalCalls: 2, byName: [{ name: 'read_file', count: 2 }] }, files: { totalUnique: 1 }, telemetry: { source: 'agy-context', stepCount: 4, totalTokens: 14, cacheHitRate: 0.5, costUsd: 0.0042, savedCostUsd: 0.001, costCurrency: null, avgTokPerSec: 10, avgTtftSec: 0.25, models: [{ name: 'model-a', steps: 4, totalTokens: 14, costUsd: 0.0042 }] } }; renderDetailStats();");
  assert.match(element('pvStatsView').innerHTML, /telemetry-pill is-enhanced.*AGY-Context.*\$0\.0042/s);
  assert.doesNotMatch(element('pvStatsView').innerHTML, /≈/);
  await element('pvStatsView').handlers.click({
    target: { closest: selector => selector === '#copyStatsSummaryBtn' ? {} : null },
  });
  const summary = run('globalThis.copied');
  for (const token of ['Sample', 'c1', 'AGY-Context', 'read_file', '$0.0042', '50%', 'model-a']) assert.ok(summary.includes(token), token);
});

test('Storage Health reveals orphans, and the export activity option changes the saved preference', async () => {
  const requests = [];
  const { element, run } = createPanel((path, body) => {
    requests.push([path, body]);
    return { exportIncludeActivity: body.exportIncludeActivity };
  }, 'en');
  run("applyLocale('en'); renderSettings(); state.storageHealth = { categories: { orphan: { count: 1 } }, topConsumers: [{ id: 'orphan-a', kind: 'orphan', canReveal: true, hasLogsDir: false }] }; renderStorageHealth();");
  assert.match(element('storageConsumers').innerHTML, /data-storage-action="reveal"/);
  assert.equal(element('storageOrphanHint').hidden, false);
  await element('storageConsumers').handlers.click({
    target: { closest: () => ({ dataset: { storageAction: 'reveal', storageId: 'orphan-a' } }) },
  });
  assert.equal(requests.at(-1)[0], '/api/reveal-storage');
  assert.equal(requests.at(-1)[1].conversationId, 'orphan-a');
  assert.equal(element('exportActivityToggle').checked, false);
  element('exportActivityToggle').checked = true;
  await element('exportActivityToggle').handlers.change();
  assert.equal(requests.at(-1)[1].exportIncludeActivity, true);
});

test('fork lineage discloses a navigable origin and escapes its title', async () => {
  const requests = [];
  const { element, run } = createPanel((path, body) => {
    if (path === '/api/preview') requests.push(body.conversationId);
    return { id: body.conversationId, title: 'Original', messages: [] };
  }, 'en', { renderCards: true });
  run("applyLocale('en'); state.selectedId = 'branch'; state.previewData = { id: 'branch', title: 'Fork', forkParentId: 'parent', forkParentExists: true, forkParentTitle: '<img>' }; updatePreviewHeaderState();");
  assert.match(element('pvForkOrigin').innerHTML, /data-fork-parent-id="parent"/);
  assert.match(element('pvForkOrigin').innerHTML, /&lt;img&gt;/);
  let stopped = false;
  await element('pvForkOrigin').handlers.click({
    target: { closest: () => ({ dataset: { forkParentId: 'parent' } }) },
    stopPropagation() { stopped = true; },
  });
  assert.equal(stopped, true);
  assert.deepEqual(requests, ['parent']);
  run("state.previewData = { id: 'branch', title: 'Fork', forkParentId: 'parent', forkParentExists: false }; updatePreviewHeaderState();");
  assert.match(element('pvForkOrigin').innerHTML, /original conversation unavailable/i);
  assert.doesNotMatch(element('pvForkOrigin').innerHTML, /<button/);
});

test('Usage Monitor estimate, partial pricing and Prism storage status use optional response fields', () => {
  const { element, run } = createPanel(() => ({}), 'en');
  run("applyLocale('en'); state.storageHealth = { osFreeMb: 1024, osTotalMb: 2048, coldArchive: { present: true, batchCount: 2, totalBytes: 5242880, activeTask: true } }; renderStorageHealth();");
  assert.match(element('storageKpis').innerHTML, /Available system memory/);
  assert.match(element('storageColdArchive').textContent, /2.*5.*active/i);
  const html = run("telemetryHtml({ source: 'usage-monitor', costUsd: 0.0042, savedCostUsd: 0.002, costCurrency: { code: 'JPY', cost: 0.61, savedCost: 0.29 }, pricedSteps: 1, unpricedSteps: 2, models: [{ name: 'Example', steps: 1, totalTokens: 4, costUsd: 0.0042 }] })");
  assert.match(html, /\$0\.0042/);
  assert.match(html, /Estimated API cost/);
  assert.match(html, /2 steps without prices/);
  assert.doesNotMatch(run("telemetryHtml({ source: 'usage-monitor', costUsd: null, unpricedSteps: 2 })"), /Estimated API cost/);
});

test('forking from a message keeps the turn boundary and compact provenance when changing workspaces', async () => {
  const requests = [];
  const { element, run } = createPanel((path, body) => {
    requests.push([path, body]);
    if (path === '/api/workspaces') return { workspaces: sessionWorkspaces };
    if (path === '/api/models') return sessionModels;
    if (path === '/api/session-handoff-preview') return {
      ok: true, sourceId: 'source', sourceTitle: 'Source', sourceProjectId: 'p1', defaultPrompt: 'Fork prompt',
    };
    if (path === '/api/transfer-conversation') return { ok: true, conversation: { id: 'new' } };
    return { groups: [], items: [] };
  }, 'en');
  run("applyLocale('en'); state.previewData = { id: 'source', forkable: true, source: 'transcript_full+transcript', forkCompactSteps: [4], messages: [{ role: 'user', stepIndex: 0, content: 'One' }, { role: 'user', stepIndex: 3, content: 'Two' }, { role: 'assistant', stepIndex: 4, content: 'Reply' }] }");
  const menu = element('msgContextMenu');
  function open(index) {
    const block = { dataset: { msgIndex: String(index) } };
    element('pvMessages').handlers.contextmenu({
      target: { closest: selector => selector === '.msg-block' ? block : null }, preventDefault() {},
    });
    return menu.children.find(button => /Handoff fork from/.test(button.innerHTML));
  }
  await open(2).handlers.click();
  assert.equal(element('transferSessionDialog').open, true);
  assert.equal(element('transferForkNotice').hidden, false);
  assert.match(element('transferForkNotice').textContent, /Turn 2/);
  assert.equal(element('transferArchiveSource').checked, false);
  element('transferWorkspaceSelect').value = 'p2';
  await element('transferWorkspaceSelect').handlers.change();
  await element('transferSessionDialog').handlers.submit({ preventDefault() {} });
  const relevant = requests.filter(([path]) => ['/api/session-handoff-preview', '/api/transfer-conversation'].includes(path));
  assert.equal(relevant.length, 3);
  for (const [, body] of relevant) {
    assert.equal(body.upToStepIndex, 4);
    assert.equal(body.forkTurnLabel, 'Turn 2');
    assert.equal(body.forkTranscriptSource, 'transcript');
    assert.deepEqual(body.forkBoundary, { role: 'assistant', content: 'Reply', timestamp: '' });
  }
  assert.equal(relevant[2][1].archiveSource, false);
  assert.equal(relevant[2][1].targetProjectId, 'p2');
  run("state.previewData.messages[1].stepIndex = -1");
  assert.equal(open(1).disabled, true);
  run("state.previewData.isSubagent = true");
  assert.equal(open(2), undefined);
  run("state.previewData.isSubagent = false; state.tab = 'trash'");
  assert.equal(open(2), undefined);
  run("state.tab = 'active'; state.previewData.forkable = false");
  assert.equal(open(2), undefined);
});

test('role settings update the example and existing card headers without rerendering the preview', async () => {
  const writes = [];
  const prefs = { language: 'en', pluginUpdateMode: 'off', userDisplayName: '', assistantDisplayName: '' };
  const { element, run } = createPanel((path, body) => {
    if (path === '/api/conversations') return { groups: [] };
    if (path !== '/api/preferences') return {};
    if (Object.hasOwn(body, 'userDisplayName')) {
      writes.push(body);
      Object.assign(prefs, body);
    }
    return prefs;
  }, 'en');
  assert.ok(html.indexOf('id="appearanceHeading"') < html.indexOf('id="defaultModelHeading"'));
  assert.ok(html.indexOf('id="trashSettingsHeading"') < html.indexOf('id="roleNamesHeading"'));
  assert.ok(html.indexOf('id="roleNamesHeading"') < html.indexOf('id="storageHealthHeading"'));
  assert.ok(html.indexOf('id="storageHealthHeading"') < html.indexOf('id="updateHeading"'));
  const name = element('userDisplayNameInput');
  const assistant = element('assistantDisplayNameInput');
  const userRole = element('qaUserRole');
  const assistantRole = element('qaAssistantRole');
  const box = element('pvMessages');
  box.scrollTop = 82;
  box.querySelectorAll = () => [
    { dataset: { msgRole: 'user' }, querySelector: () => userRole },
    { dataset: { msgRole: 'assistant' }, querySelector: () => assistantRole },
  ];
  await run('initializePanel()');
  run("state.previewData = { id: 'chat' };");
  name.value = '  Custom   person  ';
  assistant.value = '😀'.repeat(32);
  name.handlers.input();
  assert.equal(element('rolePreviewUser').textContent, 'Custom person');
  assert.equal(element('rolePreviewAssistant').textContent, '😀'.repeat(32));
  await element('roleNamesForm').handlers.submit({ preventDefault() {} });
  assert.deepEqual(writes[0], { userDisplayName: 'Custom person', assistantDisplayName: '😀'.repeat(32), locale: 'en' });
  assert.equal(userRole.textContent, 'Custom person');
  assert.equal(assistantRole.textContent, '😀'.repeat(32));
  assert.equal(box.scrollTop, 82);
  name.value = 'invalid\nname';
  await element('roleNamesForm').handlers.submit({ preventDefault() {} });
  assert.match(element('roleNamesStatus').textContent, /control characters/i);
  assert.equal(writes.length, 1);
  await element('resetRoleNamesBtn').handlers.click();
  assert.deepEqual(writes[1], { userDisplayName: '', assistantDisplayName: '', locale: 'en' });
  assert.equal(userRole.textContent, run("t('userRole')"));
  run("applyLocale('ja')");
  assert.equal(userRole.textContent, run("t('userRole')"));
  assert.equal(box.scrollTop, 82);
});

test('message menu copies untouched card content and adjacent replies using the displayed role names', async () => {
  const { element, run } = createPanel(() => ({}), 'en');
  const content = '  `code`\n\nComplete answer  ';
  run(`state.previewData = { messages: [
    { role: 'assistant', content: 'orphan' },
    { role: 'user', content: '**Question**' },
    { role: 'assistant', content: ${JSON.stringify(content)} },
    { role: 'assistant', content: 'Follow-up' },
    { role: 'user', content: 'Unanswered' },
  ] };
  state.preferences = { userDisplayName: 'Reader', assistantDisplayName: 'Guide' };
  navigator.clipboard = { async writeText(text) { globalThis.copied = text; } };
  window.innerWidth = 320;
  window.innerHeight = 240;`);
  const messages = element('pvMessages');
  const menu = element('msgContextMenu');
  menu.getBoundingClientRect = () => ({ width: 190, height: 84 });
  const focus = element('qaFocused');
  focus.focus();
  function open(index, interactive = false) {
    const card = { dataset: { msgIndex: String(index) } };
    let prevented = false;
    messages.handlers.contextmenu({
      clientX: 310, clientY: 230, preventDefault() { prevented = true; },
      target: { closest: selector => selector === '.msg-block' ? card : interactive ? {} : null },
    });
    return prevented;
  }
  assert.equal(open(2), true);
  assert.equal(menu.hidden, false);
  assert.equal(menu.style.left, '122px');
  assert.equal(menu.style.top, '148px');
  assert.equal(menu.children.length, 5);
  run("globalThis.viewCalls=[];toggleCollapseAllMessages=()=>viewCalls.push('collapse')");
  await menu.children.at(-2).handlers.click();
  assert.equal(run('state.rawMode'),true);
  open(2);
  assert.match(menu.children.at(-1).innerHTML, /class="context-menu-icon"[^>]*>⊞<\/span><span class="context-menu-label">Expand all<\/span>/);
  await menu.children.at(-1).handlers.click();
  assert.equal(run('viewCalls[0]'),'collapse');
  open(2);
  await menu.children[0].handlers.click();
  assert.equal(run('globalThis.copied'), '  `code`\n\nComplete answer  ');
  assert.equal(run('toast.message'), 'Copied message text');
  assert.equal(open(3), true);
  await menu.children[1].handlers.click();
  assert.equal(run('globalThis.copied'), 'Reader\n\n**Question**\n\n---\n\nGuide\n\n  `code`\n\nComplete answer  \n\n---\n\nGuide\n\nFollow-up');
  assert.equal(open(0), true);
  assert.equal(menu.children.length, 4);
  messages.handlers.scroll();
  assert.equal(menu.hidden, true);
  focus.focus();
  assert.equal(open(4), true);
  assert.equal(menu.children.length, 4);
  menu.handlers.keydown({ key: 'Escape', preventDefault() {} });
  assert.equal(menu.hidden, true);
  assert.equal(focus, run('document.activeElement'));
  assert.equal(open(2, true), false);
  run("window.getSelection = () => ({ toString: () => 'selected text' })");
  assert.equal(open(2), false);
  run("window.getSelection = () => ({ toString: () => '' })");
  assert.equal(open(2), true);
  run('clearPreview()');
  assert.equal(menu.hidden, true);
});

test('message copy falls back to the textarea when the browser clipboard rejects', async () => {
  const { run } = createPanel(() => ({}), 'en');
  run(`navigator.clipboard = { async writeText() { throw Error('Clipboard denied'); } };
    document.body.appendChild = element => { globalThis.fallbackNode = element; };
    document.execCommand = command => command === 'copy';`);
  assert.equal(await run("copyTextToClipboard('Unchanged\\ntext')"), true);
  assert.equal(run('fallbackNode.value'), 'Unchanged\ntext');
  run('document.execCommand = () => { throw Error("Copy unsupported"); }');
  assert.equal(await run("copyTextToClipboard('Unavailable')"), false);
});

test('a language refresh keeps rendered message cards and scroll state when their content is unchanged', async () => {
  const message = { content: 'Long conversation body', role: 'assistant', stepIndex: 4 };
  const { element, run } = createPanel((path, body) => {
    if (path === '/api/preferences') return { language: body.language };
    if (path === '/api/conversations') return { groups: [] };
    return { id: 'chat', messages: [message], source: 'transcript', warnings: [body.locale === 'ja' ? '新しい説明' : 'Original warning'] };
  }, 'en');
  await run("openPreview('chat')");
  const box = element('pvMessages');
  box.innerHTML = 'existing folded card DOM';
  box.scrollTop = 82;
  element('languageSelect').value = 'ja';
  await element('languageSelect').handlers.change();
  assert.equal(box.innerHTML, 'existing folded card DOM');
  assert.equal(box.scrollTop, 82);
  assert.deepEqual(run('state.previewData.warnings'), ['新しい説明']);
});

test('first workspace follows recency within assigned groups and scrolls once', async () => {
  const groups = [
    { key: 'old', label: 'Old', total: 1, lastModified: '2026-01-01' },
    { key: 'new', label: 'New', total: 1, lastModified: '2026-02-01' },
    { key: 'unassigned', label: 'No project', total: 1, lastModified: '2026-03-01' },
  ];
  const { element, run } = createPanel((_, body) => body.projectKey ? { items: [] } : { groups }, 'en', { renderCards: true });
  const pane = element('listPane');
  pane.getBoundingClientRect = () => ({ top: 0, bottom: 6, height: 6 });
  await run('loadList()');
  let toggles = pane.children.map(section => section.children[0].children[0]);
  assert.deepEqual(toggles.map(toggle => toggle['aria-expanded']), [false, true, false]);
  assert.match(toggles[1].children[0].innerHTML, /<svg .*workspace-folder/);
  assert.equal(pane.scrolled, 1);
  await run('loadList()');
  toggles = element('listPane').children.map(section => section.children[0].children[0]);
  assert.equal(toggles[1]['aria-expanded'], true);
  assert.equal(pane.scrolled, 1);
});

test('logs are enabled for either kind of preview and target the loaded conversation', async () => {
  const requests = [];
  const { element, run } = createPanel((path, body) => {
    requests.push([path, body]);
    return path === '/api/preview' ? { id: body.conversationId } : { ok: true };
  }, 'en');
  for (const tab of ['active', 'trash']) {
    await run(`state.tab = '${tab}'; openPreview('${tab}')`);
    assert.equal(previewAction(element,'logs').disabled, false);
    await previewAction(element,'logs').handlers.click();
    assert.deepEqual(requests.at(-1), ['/api/reveal-logs', { conversationId: tab, locale: 'en' }]);
  }
});

test('match navigation wraps, expands a folded message, and handles F3 outside inputs', () => {
  const { element, run, windowHandlers } = createPanel(() => ({}), 'en');
  const classes = new Set(['is-folded', 'is-collapsed']);
  const expand = {};
  const block = {
    classList: { contains: key => classes.has(key), remove: (...keys) => keys.forEach(key => classes.delete(key)) },
    querySelector: () => expand,
  };
  const makeMark = () => ({
    classList: new Set(),
    closest: () => block,
    getBoundingClientRect() { return { top: 20, bottom: 22, height: 2 }; },
  });
  const marks = [makeMark(), makeMark()];
  for (const mark of marks) mark.classList.remove = mark.classList.delete.bind(mark.classList);
  element('pvMessages').querySelectorAll = selector => selector === 'mark' ? marks : [];
  run("state.query = 'needle'; state.previewData = { id: 'A' }; stepPreviewMatch(1);");
  assert.equal(element('pvMatchNav').hidden, false);
  assert.equal(element('pvMatchCount').textContent, 'Match 1 / 2');
  assert.equal(classes.size, 0);
  assert.match(expand.textContent, /collapse|fold/i);
  assert.equal(element('pvMessages').scrolled, 1);
  assert.equal(marks[0].classList.has('is-current-match'), true);
  const key = { key: 'F3', shiftKey: true, target: { closest: () => null }, preventDefault() { this.handled = true; } };
  windowHandlers.keydown(key);
  assert.equal(key.handled, true);
  assert.equal(element('pvMatchCount').textContent, 'Match 2 / 2');
  assert.equal(marks[0].classList.has('is-current-match'), false);
  windowHandlers.keydown({ ...key, target: { closest: () => ({}) } });
  assert.equal(element('pvMatchCount').textContent, 'Match 2 / 2');
  element('pvNextMatchBtn').handlers.click();
  assert.equal(element('pvMatchCount').textContent, 'Match 1 / 2');
  run("state.query = ''; stepPreviewMatch(1);");
  assert.equal(element('pvMatchNav').hidden, true);
});

test('manual sweep reads a fresh count, requires confirmation, and bounds the request', async () => {
  const requests = [];
  const latest = { trashRetentionDays: 7, trashSummary: { totalCount: 5, expiredCount: 2 } };
  const { element } = createPanel((path, body) => {
    requests.push([path, body]);
    if (path === '/api/preferences') return latest;
    if (path === '/api/conversations') return { groups: [] };
    return { purged: ['A'], skipped: [{ id: 'B' }], failed: [], trashSummary: { totalCount: 4, expiredCount: 1 } };
  }, 'en');
  const dialog = element('sweepDialog');
  dialog.showModal = () => {};
  dialog.close = () => {};
  const click = () => element('sweepTrashBtn').handlers.click();
  const close = async value => {
    await new Promise(resolve => setImmediate(resolve));
    dialog.onsubmit({ preventDefault() {}, submitter: { value } });
  };
  const cancelled = click();
  await close('cancel');
  await cancelled;
  assert.match(element('sweepDescription').textContent, /delete 2/);
  assert.deepEqual(requests.map(([path]) => path), ['/api/preferences']);
  const confirmed = click();
  await close('confirm');
  await confirmed;
  assert.deepEqual(requests[2], ['/api/sweep-trash', { maxExpiredCount: 2, expectedRetentionDays: 7, locale: 'en' }]);
  assert.match(element('trashSummary').textContent, /4.*1/);
  assert.match(element('trashSettingsStatus').textContent, /Removed 1 .* Skipped 1/);
});

test('gliders, icon-only refresh button, flat dot status badges, and reveal-logs error toast work cleanly', async () => {
  assert.equal(html.includes('class="brand"'), false);
  assert.ok(html.includes('id="primaryGlider"'));
  assert.ok(!html.includes('id="tabsGlider"'));
  assert.equal(/id="refreshBtn"[^>]*data-i18n="refresh"/.test(html), false);

  const { element, run } = createPanel(async (path, body) => {
    if (path === '/api/preview') return { id: body.conversationId, title: 'Chat' };
    if (path === '/api/reveal-logs') throw new Error('Raw log directory not found');
    return {};
  }, 'en', { renderCards: true });

  await run("openPreview('c1')");
  await previewAction(element,'logs').handlers.click();
  assert.equal(run('globalThis.toast?.message'), 'Raw log directory not found');

  const pane = element('listPane');
  for (const [tab, item, cls] of [
    ['active', { id: 'a1', title: 'Active', archived: false }, 'pill-active'],
    ['active', { id: 'r1', title: 'Run', archived: false, isRunning: true }, 'pill-run'],
    ['archived', { id: 'z1', title: 'Done', archived: true }, 'pill-archived'],
    ['trash', { id: 't1', title: 'Trash', archived: true, trashedAt: 1000, purgeAt: 2000 }, 'pill-trash'],
  ]) {
    run(`state.tab = '${tab}'; renderCard($('listPane'), ${JSON.stringify(item)});`);
    const card = pane.children.at(-1);
    assert.match(card.innerHTML, new RegExp(`class="pill pill-status ${cls}"`));
  }
});

test('card tags move below actions, search input drops inner double outline, and appearance/update settings save', async () => {
  assert.match(html, /\.search-box input:focus,\s*\.search-box input:focus-visible\s*\{\s*outline:\s*none;/);

  const requests = [];
  const { element, run } = createPanel(async (path, body) => {
    requests.push([path, body]);
    if (path === '/api/conversations') return { groups: [] };
    if (path === '/api/preferences') {
      return {
        language: 'en', exportDir: 'D:\\Exports', defaultExportDir: 'D:\\Default',
        trashRetentionDays: 7, themeAccent: 'host', fontScale: 'md', pluginUpdateMode: 'manual',
        trashSummary: { totalCount: 0, expiredCount: 0 }, ...body,
      };
    }
    if (path === '/api/update-status' || path === '/api/check-update') {
      return {
        currentVersion: '2.3.3', latestVersion: '2.5.0', updateAvailable: true,
        installMode: 'archive', updateMode: 'manual',
        releaseUrl: 'https://github.com/YukiKaguraA/agy-archive-manager/releases/tag/v2.5.0',
        checkedAtMs: 1700000000000,
      };
    }
    if (path === '/api/apply-update') {
      return { ok: true, message: 'Updated to v2.5.0. Reloading sidecar…' };
    }
    return {};
  }, 'en', { renderCards: true });

  await run('initializePanel()');
  run("renderCard($('listPane'), { id: 'c1', title: 'Tagged', archived: false, tags: ['alpha', 'beta'] });");
  const card = element('listPane').children.at(-1);
  const taggedHtml = card.innerHTML;
  const metaIdx = taggedHtml.indexOf('class="card-meta"');
  const actionsIdx = taggedHtml.indexOf('class="card-actions"');
  const tagsIdx = taggedHtml.indexOf('class="card-tags"');
  assert.ok(metaIdx >= 0 && actionsIdx > metaIdx && tagsIdx > actionsIdx);
  assert.match(card.querySelector('.card-tags').innerHTML, /#alpha/);

  await element('themeAccentPicker').handlers.click({
    target: { closest: () => ({ dataset: { accent: 'emerald' }, disabled: false }) },
  });
  assert.equal(run("document.documentElement.attrs['data-theme-accent']"), 'emerald');
  assert.deepEqual(requests.at(-1), ['/api/preferences', { themeAccent: 'emerald', locale: 'en' }]);

  await element('fontScaleControl').handlers.click({
    target: { closest: () => ({ dataset: { fontScale: 'lg' }, disabled: false }) },
  });
  assert.equal(run("document.documentElement.attrs['data-font-scale']"), 'lg');
  assert.deepEqual(requests.at(-1), ['/api/preferences', { fontScale: 'lg', locale: 'en' }]);

  element('updateModeSelect').value = 'auto';
  await element('updateModeSelect').handlers.change();
  assert.deepEqual(requests.at(-2), ['/api/preferences', { pluginUpdateMode: 'auto', locale: 'en' }]);
  assert.deepEqual(requests.at(-1), ['/api/update-status', { check: true, locale: 'en' }]);

  await element('checkUpdateBtn').handlers.click();
  assert.equal(element('updateLatestVersion').textContent, 'v2.5.0');
  assert.equal(element('applyUpdateBtn').hidden, false);
  assert.equal(element('updateDot').hidden, false);

  await element('applyUpdateBtn').handlers.click();
  assert.match(element('updateStatusFeedback').textContent, /v2\.5\.0/);
});

test('statistics load lazily, discard superseded responses, remember the subview and reuse per-session results', async () => {
  const requests = [];
  const slow = deferred();
  const { run, element, windowHandlers } = createPanel((path, { conversationId: id }) => {
    requests.push([path, id]);
    if (path === '/api/preview') return { id, title: id, messages: [] };
    if (id === 'A') return slow.promise;
    return { conversationId: id, telemetry: { source: 'none' }, files: { items: [] } };
  });
  await run("openPreview('A')");
  assert.deepEqual(requests, [['/api/preview', 'A']]);
  const pending = run("selectPreviewTab('stats')");
  assert.equal(previewAction(element,'raw').disabled, true);
  assert.equal(previewAction(element,'collapse').disabled, true);
  const key = { key: 'F3', target: {}, preventDefault() { throw Error('unexpected shortcut'); } };
  element('pvMatchNav').hidden = false;
  windowHandlers.keydown(key);
  await run("openPreview('B')");
  await new Promise(resolve => setImmediate(resolve));
  slow.resolve({ conversationId: 'A' });
  await pending;
  assert.equal(run('state.detailStats.conversationId'), 'B');
  assert.equal(run('state.previewTab'), 'stats');
  await run("selectPreviewTab('content')");
  assert.equal(previewAction(element,'raw').disabled, false);
  await run("selectPreviewTab('stats')");
  assert.equal(requests.filter(([path,id]) => path.endsWith('detail-stats') && id === 'B').length, 1);
  await run("invalidateDetailCache()");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests.filter(([path,id]) => path.endsWith('detail-stats') && id === 'B').length, 2);
});

test('telemetry shows enhanced, fallback, warning, and empty ledger states without inventing counts', () => {
  const { run } = createPanel(() => ({}), 'en');
  const render = value => run('telemetryHtml(' + JSON.stringify(value) + ')');
  assert.match(render({ source: 'usage-monitor', ledgerStatus: 'ok', totalTokens: 0 }), /is-enhanced.*Usage Monitor/);
  const unrecorded = render({ source: 'transcript', ledgerStatus: 'unrecorded', totalTokens: 142 });
  assert.match(unrecorded, /not recorded.*142/);
  assert.doesNotMatch(unrecorded, /is-warn/);
  assert.doesNotMatch(render({ source: 'transcript', ledgerStatus: 'missing' }), /is-warn/);
  assert.match(render({ source: 'transcript', ledgerStatus: 'incompatible', totalTokens: 12 }), /is-warn.*incompatible.*12/);
  assert.match(render({ source: 'none', ledgerStatus: 'unreadable' }), /is-warn.*could not be read.*No Token telemetry available/);
  assert.match(render({ source: 'none', ledgerStatus: 'missing' }), /telemetry-empty.*No Token telemetry available/);
  assert.doesNotMatch(render({ source: 'none', ledgerStatus: 'missing' }), /stats-grid|is-warn/);
});

test('tag navigation uses counts, clears incompatible filters and can select an archived-only tag', async () => {
  const tag = { name: 'archive-only', activeCount: 0, archivedCount: 1, totalCount: 1, starredCount: 0 };
  const { run, element } = createPanel((path, data) => {
    if (path === '/api/tags') return { summary: {}, tags: [tag] };
    if (path === '/api/conversations') return { items: [], allTags: [tag.name] };
    throw Error(path);
  });
  await run("showSurface('tags')");
  assert.equal(element('mainSplit').hidden, true);
  assert.equal(element('tagsPane').hidden, false);
  run("state.query='unrelated'; state.groupKey='other'; state.timePreset='older';");
  await run("selectInventoryTag(state.tagInventory.tags[0])");
  assert.equal(run('state.tab'), 'all');
  assert.equal(run('state.query + state.groupKey'), '');
  assert.equal(run('state.timePreset'), '');
  assert.equal(element('timePresetSelect').value, '');
  assert.equal(run('state.surface'), 'library');
  assert.equal(element('tagSelect').value, tag.name);
  run("state.tab='archived'");
  await run("selectInventoryTag(state.tagInventory.tags[0])");
  assert.equal(run('state.tab'), 'archived');
});

test('tag mutation keeps filter and preview synchronized and reports partial failures', async () => {
  const calls = [];
  let tag = 'first';
  const { element, run } = createPanel((path, data) => {
    calls.push([path, data]);
    if (path === '/api/tags/rename' || path === '/api/tags/delete') {
      tag = data.newTag || '';
      return { succeeded: ['session'], skipped: [{ id: 'other', error: 'Conflict' }], failed: [] };
    }
    if (path === '/api/tags') return { tags: tag ? [{ name: tag, totalCount: 1 }] : [], summary: {} };
    if (path === '/api/conversations') return { items: [], allTags: tag ? [tag] : [] };
    if (path === '/api/preview') return { id: 'session', title: 'Session', tags: tag ? [tag] : [] };
    throw Error(path);
  });
  await run("openPreview('session')");
  await run("showSurface('tags')");
  run("state.tag='first'; openTagDialog(state.tagInventory.tags[0], 'rename')");
  element('tagDialogInput').value = 'second';
  run('tagDialogHint()');
  await run("submitTagAction({preventDefault(){}})");
  assert.equal(run('state.tag'), 'second');
  assert.equal(run('state.previewData.tags.join()'), 'second');
  assert.match(element('tagsReport').textContent, /other · Conflict/);
  run("openTagDialog(state.tagInventory.tags[0], 'delete')");
  await run("submitTagAction({preventDefault(){}})");
  assert.equal(run('state.tag'), '');
  assert.equal(run('state.previewData.tags.length'), 0);
  assert.equal(calls.filter(([p]) => p === '/api/preview').length, 3);
});

test('file reveal sends only confirmed file paths and renders untrusted tool and file labels as text', async () => {
  const calls = [];
  const { run, element } = createPanel((path,data) => { calls.push([path, data]); return {}; });
  run("state.detailStats = {tools:{byName:[{name:'<script>',count:1}]}, files:{items:[{name:'<img>',path:'ok',exists:true},{path:'missing',exists:false},{path:'unknown',exists:null}]}}; renderDetailStats()");
  assert.match(element('pvStatsView').innerHTML, /&lt;script&gt;/);
  assert.match(element('pvStatsView').innerHTML, /&lt;img&gt;/);
  for (const index of [0,1,2]) {
    await element('pvStatsView').handlers.click({target:{closest: selector => selector === '[data-reveal]' ? {dataset:{reveal:String(index)}} : null}});
  }
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], '/api/reveal-file');
  assert.equal(calls[0][1].path, 'ok');
  assert.equal(calls[0][1].isFile, true);
});

test('preview metadata editor starts collapsed, summarizes tags/note, persists on refreshLocale, and auto-expands on tagConflict', async () => {
  const { run, element } = createPanel((_, { conversationId: id }) => {
    if (id === 'clean') return { id: 'clean', title: 'Clean', tags: ['alpha', 'beta'], note: 'remember me', messages: [] };
    if (id === 'conflict') return { id: 'conflict', title: 'Conflict', tags: ['local'], nativeTags: ['host'], tagConflict: true, messages: [] };
    return { id, title: id, messages: [] };
  });

  await run("openPreview('clean')");
  assert.equal(run('state.metaExpanded'), false);
  assert.equal(element('pvMetaBody').hidden, true);
  assert.match(element('pvMetaSummary').textContent, /#alpha #beta.*remember me/);

  element('pvMetaToggleBtn').handlers.click();
  assert.equal(run('state.metaExpanded'), true);
  assert.equal(element('pvMetaBody').hidden, false);

  await run("openPreview('clean', { refreshLocale: true })");
  assert.equal(run('state.metaExpanded'), true);
  assert.equal(element('pvMetaBody').hidden, false);

  await run("openPreview('other')");
  assert.equal(run('state.metaExpanded'), false);
  assert.equal(element('pvMetaBody').hidden, true);

  await run("openPreview('conflict')");
  assert.equal(run('state.metaExpanded'), true);
  assert.equal(element('pvMetaBody').hidden, false);
  assert.match(element('pvMetaSummary').textContent, /⚠/);
});

test('preview navigation sits at the top of preview-header using compact tabs markup', () => {
  const headerStart = html.indexOf('<div class="preview-header">');
  const navIdx = html.indexOf('id="pvViewNav"');
  const titleIdx = html.indexOf('id="pvTitle"');
  assert.doesNotMatch(html, /id="(?:pvToolbar|sortSelect|forkOnlyBtn|pvTransferBtn|pvDeleteBtn)"/);
  const toolbarIdx = html.indexOf('id="pvMoreBtn"');
  assert.ok(headerStart >= 0 && navIdx > headerStart && titleIdx > navIdx && toolbarIdx > titleIdx);
  assert.match(html, /<nav id="pvViewNav" class="tabs pv-view-tabs"/);
  assert.match(html, /class="tab-btn active"[^>]*id="pvContentTabBtn"/);
});

test('creating a tag from the Tags page updates known tags and preview quick-pick attaches existing tags', async () => {
  const calls = [];
  let tagsCatalog = ['alpha', 'beta'];
  let sessionTags = ['alpha'];
  const { run, element } = createPanel((path, data) => {
    calls.push([path, data]);
    if (path === '/api/tags/create') {
      tagsCatalog = [...new Set([...tagsCatalog, data.tag])];
      return { ok: true, tag: data.tag, created: true, alreadyExisted: false };
    }
    if (path === '/api/tags') {
      return { summary: { totalTags: tagsCatalog.length, totalCount: 1, taggedCount: 1, untaggedCount: 0 }, tags: tagsCatalog.map(name => ({ name, totalCount: name === 'alpha' ? 1 : 0 })) };
    }
    if (path === '/api/conversations') {
      return { items: [{ id: 's1', title: 'S1', tags: sessionTags }], allTags: tagsCatalog };
    }
    if (path === '/api/preview') {
      return { id: 's1', title: 'S1', tags: sessionTags, messages: [] };
    }
    if (path === '/api/meta/update') {
      sessionTags = data.tags;
      return { ok: true, meta: { tags: sessionTags, nativeTags: sessionTags, tagConflict: false } };
    }
    return {};
  });

  await run("showSurface('tags')");
  run("openTagDialog(null, 'create')");
  element('tagDialogInput').value = '#gamma';
  run('tagDialogHint()');
  assert.equal(element('tagDialogSubmit').disabled, false);
  await run("submitTagAction({ preventDefault() {} })");
  assert.ok(calls.some(([p, d]) => p === '/api/tags/create' && d.tag === 'gamma'));
  assert.equal(run("state.allTags.includes('gamma')"), true);

  await run("showSurface('library')");
  await run("openPreview('s1')");
  assert.equal(element('pvTagSuggestions').hidden, false);
  assert.doesNotMatch(element('pvTagSuggestionList').innerHTML, /#alpha/);
  assert.match(element('pvTagSuggestionList').innerHTML, /#beta/);
  assert.match(element('pvTagSuggestionList').innerHTML, /#gamma/);

  element('tagInput').value = 'gam';
  element('tagInput').handlers.input();
  assert.doesNotMatch(element('pvTagSuggestionList').innerHTML, /#beta/);
  assert.match(element('pvTagSuggestionList').innerHTML, /#gamma/);

  await element('pvTagSuggestionList').handlers.click({
    target: { closest: selector => selector === '[data-add-tag]' ? { dataset: { addTag: 'gamma' }, disabled: false } : null },
  });
  assert.deepEqual(sessionTags, ['alpha', 'gamma']);
  assert.equal(element('tagInput').value, '');
  assert.doesNotMatch(element('pvTagSuggestionList').innerHTML, /#gamma/);
});

test('stats tab hides preview-toolbar, rapid tag picks serialize without clobbering, conflicts block tag edits, and failed rename keeps filter', async () => {
  const firstUpdate = deferred();
  const secondUpdate = deferred();
  const updates = [];
  let currentTags = ['alpha'];
  let updateCount = 0;

  const { run, element } = createPanel((path, data) => {
    if (path === '/api/conversations') {
      return { items: [{ id: 's1', title: 'S1', tags: currentTags }], allTags: ['alpha', 'beta', 'gamma'] };
    }
    if (path === '/api/preview') {
      if (data.conversationId === 'conflict') {
        return { id: 'conflict', title: 'Conflict', tags: ['local'], nativeTags: ['host'], tagConflict: true, messages: [] };
      }
      return { id: 's1', title: 'S1', tags: currentTags, messages: [] };
    }
    if (path === '/api/conversation-detail-stats') {
      return { conversationId: data.conversationId, telemetry: { source: 'none' }, files: { items: [] } };
    }
    if (path === '/api/meta/update') {
      updates.push(data.tags);
      updateCount++;
      const gate = updateCount === 1 ? firstUpdate : secondUpdate;
      return gate.promise.then(() => {
        currentTags = data.tags;
        return { ok: true, meta: { tags: currentTags, nativeTags: currentTags, tagConflict: false } };
      });
    }
    if (path === '/api/tags') {
      return { summary: { totalTags: 1, totalCount: 1, taggedCount: 1, untaggedCount: 0 }, tags: [{ name: 'old', totalCount: 1 }] };
    }
    if (path === '/api/tags/rename') {
      return { ok: false, oldTag: 'old', newTag: 'new', succeeded: [], skipped: [{ id: 's1', error: 'conflict' }], failed: [] };
    }
    return {};
  });

  await run("openPreview('s1')");
  assert.equal(element('pvContentView').hidden, false);
  await run("selectPreviewTab('stats')");
  assert.equal(element('pvContentView').hidden, true);
  await run("selectPreviewTab('content')");
  assert.equal(element('pvContentView').hidden, false);

  const click1 = element('pvTagSuggestionList').handlers.click({
    target: { closest: selector => selector === '[data-add-tag]' ? { dataset: { addTag: 'beta' }, disabled: false } : null },
  });
  const click2 = element('pvTagSuggestionList').handlers.click({
    target: { closest: selector => selector === '[data-add-tag]' ? { dataset: { addTag: 'gamma' }, disabled: false } : null },
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(updates.length, 1);
  assert.deepEqual(updates[0], ['alpha', 'beta']);

  firstUpdate.resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(updates.length, 2);
  assert.deepEqual(updates[1], ['alpha', 'beta', 'gamma']);

  secondUpdate.resolve();
  await Promise.all([click1, click2]);
  assert.deepEqual(run('state.previewData.tags'), ['alpha', 'beta', 'gamma']);

  await run("openPreview('conflict')");
  assert.equal(element('pvTagSuggestions').hidden, true);
  assert.equal(element('tagInput').disabled, true);
  await element('pvTagSuggestionList').handlers.click({
    target: { closest: selector => selector === '[data-add-tag]' ? { dataset: { addTag: 'beta' }, disabled: false } : null },
  });
  assert.equal(updates.length, 2);

  await run("showSurface('tags')");
  run("state.tag = 'old'; openTagDialog(state.tagInventory.tags[0], 'rename')");
  element('tagDialogInput').value = 'new';
  run('tagDialogHint()');
  await run("submitTagAction({ preventDefault() {} })");
  assert.equal(run('state.tag'), 'old');
});

test('prerelease subscription never applies an RC without a matching confirmation', async () => {
  const writes = [];
  const status = { currentVersion: '2.6.0-rc2', latestVersion: '2.5.1', updateAvailable: false,
    prereleaseAvailable: true, prereleaseVersion: '2.6.0-rc3', installMode: 'archive', subscribePrerelease: true };
  const { element, run } = createPanel(async (path, body) => {
    if (path === '/api/apply-update') writes.push(body);
    if (path === '/api/preferences') return body;
    return status;
  }, 'en');
  run("state.preferences = { pluginUpdateMode: 'auto', subscribePrerelease: true }");
  await run('refreshUpdateStatus()');
  assert.equal(element('applyPrerelease').hidden, false);
  element('applyPrerelease').handlers.click();
  assert.equal(element('rcDialog').open, true);
  assert.equal(writes.length, 0);
  await element('rcConfirm').handlers.click();
  assert.deepEqual(writes, [{ channel: 'prerelease', version: '2.6.0-rc3', confirmed: true, locale: 'en' }]);
  run("state.preferences.pluginUpdateMode = 'off'; renderUpdateSection()");
  assert.equal(element('subscribePrerelease').disabled, true);
  assert.equal(element('subscribePrerelease').checked, true);
  assert.equal(element('applyPrerelease').hidden, true);
  run("state.preferences.pluginUpdateMode = 'manual'; state.updateStatus.installMode = 'git'; renderUpdateSection()");
  assert.equal(element('applyPrerelease').hidden, true);
});

test('custom dates and search scope travel together, invalid dates do not change selection', async () => {
  const { run, element } = createPanel(async () => ({ groups: [], items: [] }), 'en');
  run("state.checkedIds.add('x'); state.searchScope='user'");
  element('dateFrom').value = '2026-02-28';
  element('dateTo').value = '2026-01-01';
  await run("applyDates()");
  assert.equal(run("state.checkedIds.size"), 1);
  element('dateTo').value = '2026-03-02';
  await run("applyDates()");
  const opts = run('listOptions()');
  assert.equal(opts.timePreset, 'custom');
  assert.equal(opts.dateFrom, '2026-02-28');
  assert.equal(opts.dateTo, '2026-03-02');
  assert.equal(opts.searchScope, 'user');
  assert.equal(run("state.checkedIds.size"), 0);
});

test('outline keeps separate positions for repeated steps, role filter preserves original indices', () => {
  const { run, element } = createPanel(() => ({}), 'en', { renderMessages: true });
  run(`state.previewData = { id: 'x', title: 'x', tags: [], source: 'transcript_full', messages: [
    { role:'user', stepIndex:590, content:'PR?' }, { role:'assistant', stepIndex:592, content:'Yes' },
    { role:'user', stepIndex:590, content:'Pre-release?' }
  ] }; renderPreview(); toggleReader('outline');`);
  assert.match(element('readerEntries').innerHTML, /PR\?/);
  assert.match(element('readerEntries').innerHTML, /Pre-release\?/);
  run("state.readRole = 'user'; renderPreview()");
  assert.deepEqual(element('pvMessages').children.map(el => el.dataset.msgIndex), ['0', '2']);
  assert.equal(run('state.previewData.messages.length'), 3);
  run("state.previewData.source = 'fts'; renderPreview()");
  assert.equal(element('outlineBtn').disabled, true);
});

test('message navigation rejects ambiguous locators, supports a unique reindexed match', () => {
  const { run } = createPanel(() => ({}), 'en');
  run(`const target = { stepIndex: 590, timestamp:'A', contentHash:'hash', role:'user' };
    const other = { ...target, timestamp:'B' };
    const moved = { ...target, stepIndex: 600 };`);
  assert.equal(run('locateMessage([{locator:other},{locator:target}],target)'), 1);
  assert.equal(run('locateMessage([{locator:moved}],target)'), 0);
  assert.equal(run('locateMessage([{locator:moved},{locator:moved}],target)'), -1);
  assert.equal(run('locateMessage([{locator:other}],target)'), -1);
});

test('late search hits cannot replace a new query and metadata matches never read transcripts', async () => {
  const pending = deferred();
  const requests = [];
  const { run } = createPanel(async (path, body) => { requests.push([path,body]); return pending.promise; }, 'en');
  run("state.query='old'; state.searchScope='user';");
  const task = run("getCardHits('chat')");
  run("state.query='new'; resetFilters()");
  pending.resolve({hits:[{snippet:'old'}]});
  assert.equal(await task, null);
  assert.equal(requests[0][1].searchScope, 'user');
  assert.equal(run("hitCache.size"), 0);
  assert.doesNotMatch(run("cardHitsMarkup({matchSource:'metadata',matchSnippet:'tag'})"), /data-more-hits/);
});

test('bookmark updates work independently of stars, hiding controls for trash', async () => {
  const calls = [];
  const { run } = createPanel(async (path, body) => {
    calls.push([path, body]);
    return {bookmark:{id:'b1',conversationId:'c',...body.locator, label:body.label, note:body.note}};
  }, 'en');
  run(`const msg = {role:'user',content:'hello',locator:{role:'user',stepIndex:1,timestamp:'T',contentHash:'hash'}};
    state.previewData = {id:'c',title:'Chat',tags:[],starred:false,messages:[msg]};`);
  await run('addBookmark(msg)');
  assert.equal(calls[0][0], '/api/bookmarks/add');
  assert.equal(run('msg.bookmark.id'), 'b1');
  assert.equal(run('state.previewData.starred'), false);
  assert.equal(run('state.previewData.bookmarks.length'), 1);
  assert.match(run('markRow(msg.bookmark)'), /hello/);
  assert.equal(JSON.stringify(calls).includes('hello'), false);
  run('state.previewData.trashedAt = 1234');
  assert.equal(run('canBookmark(msg)'), false);
});

test('empty user prompts are visible without becoming editable text or fork boundaries', () => {
  const { run, element } = createPanel(() => ({}), 'en', {renderMessages:true});
  run(`const empty = {role:'user',content:'',emptyPrompt:true,stepIndex:56};
    state.previewData = { id:'test', title:'chat', tags:[], source:'transcript_full', messages:[empty] };
    renderPreview(); toggleReader('outline')`);
  assert.match(element('readerEntries').innerHTML, /Attachment/);
  assert.match(element('pvMessages').children[0].innerHTML, /Attachment/);
  assert.equal(run("canForkAtMessage({message:empty})"), false);
  assert.equal(run("empty.content"), '');
});

test('switching off subscription drops a late prerelease response, leaving stable updates available', async () => {
  const old = deferred(), calls = [];
  const { run, element } = createPanel(async (path, body) => {
    calls.push(path);
    if (calls.length === 1) return old.promise;
    if (path === '/api/preferences') return { ...body, pluginUpdateMode: 'manual' };
    return {updateAvailable:true, latestVersion:'2.6.0', subscribePrerelease:false};
  }, 'en');
  run("state.preferences = {pluginUpdateMode:'manual',subscribePrerelease:true};renderUpdateSection()");
  const previous = run("refreshUpdateStatus({check:true})");
  element('subscribePrerelease').checked = false;
  await element('subscribePrerelease').handlers.change();
  old.resolve({prereleaseAvailable:true, prereleaseVersion:'2.7.0-rc1',subscribePrerelease:true});
  await previous;
  assert.equal(element('applyPrerelease').hidden, true);
  assert.equal(element('applyUpdateBtn').hidden, false);
  assert.equal(run("state.updateStatus.latestVersion"), '2.6.0');
});

test('FTS snippets and preview navigation highlight matching tokens only and preserve fallback search', async () => {
  const requests = [];
  const { run } = createPanel((path, body) => { requests.push(body); return { hits: [] }; }, 'en');
  run("state.query='car'; state.searchMode='keywords'; state.searchScope='user'");
  await run("getCardHits('chat', { matchFts: true })");
  assert.equal(requests[0].matchFts, true);
  assert.equal(run("renderMarkdown('sidecar scar cart car Cár', 'car', true)"),
    '<p>sidecar scar cart <mark>car</mark> <mark>Cár</mark></p>');
  assert.equal(run("highlightText('侧car scar car 分叉分析', 'car 分叉', true)"),
    '侧car scar <mark>car</mark> <mark>分叉</mark>分析');
  assert.equal(run("highlightText('sidecar', 'car', false)"), 'side<mark>car</mark>');
  assert.equal(run("highlightText('A &amp; B', '&', true)"), 'A <mark>&amp;</mark> B');
});

test('an open preview follows the latest index search and keeps F3 available after a jump', async () => {
  const { run, element } = createPanel(() => ({ items: [{ id: 'x', matchFts: true }] }), 'en', { renderMessages: true });
  run(`state.query = 'car'; state.previewData = { id:'x', title:'x', tags:[], source:'transcript_full',
    messages:[{ role:'user', stepIndex:1, content:'sidecar car' }] }; renderPreview()`);
  await element('searchModeSelect').handlers.change({ target: { value: 'keywords' } });
  assert.match(element('pvMessages').children[0].innerHTML, /sidecar <mark>car<\/mark>/);
  const pane = element('pvMessages');
  const mark = { classList: { add() {}, remove() {} }, closest() { return null; } };
  pane.querySelectorAll = selector => selector === 'mark' ? [mark] : [];
  run('renderPreview(false)');
  assert.equal(element('pvMatchNav').hidden, false);
  assert.equal(pane.scrolled, undefined);
});

test('returning from bookmarks restarts a pending search even when an invalidated list is in flight', async () => {
  const old = deferred();
  let count = 0;
  const { run, element } = createPanel(path => {
    if (path === '/api/bookmarks') return { bookmarks: [] };
    return ++count === 1 ? old.promise : { items: [] };
  }, 'en');
  const loading = run("state.tab = 'starred'; loadList()");
  element('searchInput').handlers.input({ target: { value: 'query' } });
  await element('showMarks').handlers.click();
  await element('showStars').handlers.click();
  old.resolve({ items: [{ id: 'old' }] });
  await loading;
  assert.equal(count, 2);
  assert.equal(run('state.listReady'), true);
  assert.equal(run('state.items.length'), 0);
});

test('reader turns preserve attachment boundaries, leading replies and every dense timeline slot', () => {
  const { run } = createPanel(() => ({}), 'en');
  run(`const chat=[{role:'assistant'}, {role:'user',emptyPrompt:true}, {role:'assistant',bookmark:{id:'b'}},
    {role:'user',stepIndex:590},{role:'user',stepIndex:590}]; const turns = indexTurns(chat)`);
  assert.deepEqual([...run('turns.byMessage')],[-1,0,0,1,2]);
  assert.deepEqual([...run('turns.rows.map(r=>r.start)')],[1,3,4]);
  assert.equal(run('turns.rows[0].marks[0]'),2);
  for(const length of [2,20,40,100,500,1000]) {
    const bins = run('timelineBins('+length+',560)');
    assert.equal(bins.length, Math.min(length,40));
    assert.deepEqual(bins.flatMap(({from,to})=>Array.from({length:to-from},(_,i)=>from+i)).join(','), Array.from({length},(_,i)=>i).join(','));
  }
});

test('reading resume yields to explicit navigation and body search, with no FTS or Trash recording', () => {
  const {run}=createPanel(()=>({}),'en');
  run(`const loc={role:'user',timestamp:'T',stepIndex:590,contentHash:'id'};
    const d={id:'x',source:'transcript_full',messages:[{locator:{...loc,contentHash:'other'}},{locator:loc}],
    reading:{revision:'r',position:{locator:loc,offsetRatio:0.4}}}; state.previewData=d`);
  assert.equal(run('resumeIndex(d,false,false)'),1);
  assert.equal(run('resumeIndex(d,true,false)'),-1);
  assert.equal(run('resumeIndex(d,false,true)'),-1);
  assert.equal(run("state.searchScope='metadata'; resumeIndex(d,false,false)"),1);
  assert.equal(run('state.preferences.rememberReadingPosition=false; resumeIndex(d,false,false)'),-1);
  assert.equal(run("state.preferences.rememberReadingPosition=true; d.source='fts'; resumeIndex(d,false,false)"),-1);
  assert.equal(run("d.source='transcript'; d.trashedAt=10; resumeIndex(d,false,false)"),-1);
});

test('reading writes are scoped to a conversation and never replay old progress after a conflict',async()=>{
  const calls=[];
  const {run}=createPanel((path,body)=>{calls.push([path,body]);return {conflict:true,revision:'other'}},'en');
  run("const d={id:'one',source:'transcript',reading:{revision:'old'},messages:[]};state.previewData=d");
  await run("persistReading(d,{locator:{contentHash:'id'},offsetRatio:0.2})");
  await run("persistReading(d,{locator:{contentHash:'id'},offsetRatio:0.7})");
  assert.equal(calls.length,1);
  assert.equal(calls[0][1].conversationId,'one');
  assert.equal(calls[0][1].revision,'old');
});

test('excerpt selection ranges respect the visible role and keep hidden selections across changes', () => {
  const {run} = createPanel(()=>({}),'en',{renderMessages:true});
  run(`const messagesForSelection = ['user','assistant','user','assistant'].map((role,i)=>({
    role,content:'text'+i,locator:{role,stepIndex:i,timestamp:'',contentHash:'hash'+i}
  }));
  state.previewData={id:'x',title:'x',tags:[],source:'transcript_full',messages:messagesForSelection};
  renderPreview(); startPieces('turn',0); state.readRole='user'; renderPreview(); togglePiece(0,true,false); togglePiece(2,true,true)`);
  assert.deepEqual([...run('[...pieceSelection.values()].map(loc=>loc.stepIndex)')],[0,1,2]);
  run("bulkPieces('invert')");
  assert.deepEqual([...run('[...pieceSelection.values()].map(loc=>loc.stepIndex)')],[1]);
  run("bulkPieces('all')");
  assert.equal(run('pieceCount().hidden'),1);
  run('clearPreview()');
  assert.equal(run('pieceSelection.size'),0);
});

test('bookmark selection groups follow catalog order, preserve a hidden choice and never submit text', () => {
  const {run,element}=createPanel(()=>({}),'en');
  run(`state.tab='starred';state.savedView='marks';
  state.bookmarks=[{id:'c',conversationId:'B',title:'B',note:'SECRET',createdAt:3},
    {id:'a',conversationId:'A',title:'A',note:'abc',createdAt:2},{id:'b',conversationId:'B',title:'B',createdAt:1}];
  toggleCatalogPick(true); chooseVisibleMarks(true)`);
  element('bookmarkSearch').value='abc';
  run("renderBookmarkList();chooseVisibleMarks(false)");
  assert.equal(run('catalogChoice.size'),2);
  assert.equal(run('JSON.stringify(bookmarkGroups(catalogChoice.values()))'),'[{"conversationId":"B","bookmarkIds":["c","b"]}]');
  assert.match(element('markPickCount').textContent,/Hidden.*2/i);
});

test('late excerpt reviews cannot replace newer counts and a changed selection needs another confirmation', async()=>{
  const first=deferred(); let count=0;
  const {run,element}=createPanel((path,body)=>{
    if (path==='/api/export-selection') return {changed:true,token:'latest',messageCount:1,skipped:1,failed:[],conversationCount:1};
    return ++count===1 ? first.promise : {token:'new',messageCount:2,skipped:0,conversationCount:1};
  },'en');
  const pending=run("openExcerpt([{conversationId:'x',bookmarkIds:['a','b']}])");
  await run('reviewExcerpt()');
  first.resolve({token:'old',messageCount:0,skipped:1});
  await pending;
  assert.equal(run('excerptReview.token'),'new');
  await run('confirmExcerpt()');
  assert.equal(run('excerptReview.token'),'latest');
  assert.equal(element('excerptDialog').open,true);
  assert.equal(element('excerptSubmit').disabled,false);
});

test('leaving a narrow preview or switching to Trash flushes before the view becomes hidden', async () => {
  for (const leave of ["$('backBtn').handlers.click()", "switchTab('trash',{reload:false})"]) {
    const calls = [];
    const {run} = createPanel((path,body) => { calls.push([path,body]); return {revision:'new'}; },'en');
    run(`const d={id:'leaving',reading:{revision:'before'},messages:[{locator:{stepIndex:42}}]};
      state.previewData=d;
      const block=document.createElement('div');
      block.dataset.msgIndex='0';
      $('pvMessages').appendChild(block);
      readingIntent=true; trackReading();`);
    run(leave);
    await run("writes.get('leaving')");
    assert.equal(calls.length,1,leave);
    assert.equal(calls[0][1].locator.stepIndex,42);
    run("$('pvMessages').getBoundingClientRect=()=>({top:0,height:0})");
    assert.equal(run('visibleAnchor()'),null);
  }
});

test('bulk selection counts unavailable messages locally without submitting placeholders', async () => {
  const calls=[];
  const {run,element}=createPanel((path,body)=>{
    calls.push(body);
    return {conversationCount:1,messageCount:1,skipped:0,token:'checked'};
  },'en',{renderMessages:true});
  await run(`state.previewData={id:'x',title:'x',tags:[],source:'transcript',messages:[
    {role:'user',emptyPrompt:true,content:'attachment only'},
    {role:'assistant',content:'valid',locator:{stepIndex:1,role:'assistant',timestamp:'',contentHash:'h'}},
    {role:'assistant',content:'unverified'}
  ]};
  renderPreview(); startPieces('tail',0)`);
  assert.match(element('excerptStats').textContent,/Skipped 2/);
  assert.match(element('excerptErrors').textContent,/attachment/i);
  assert.equal(calls[0].groups[0].locators.length,1);
  assert.doesNotMatch(JSON.stringify(calls[0]),/attachment only|unverified/);
  await run("$('excerptDialog').close(); bulkPieces('clear'); togglePiece(1,true,false); exportPieces()");
  assert.doesNotMatch(element('excerptStats').textContent,/Skipped/);
  assert.equal(element('excerptErrors').textContent,'');
});

test('library popover retains six live counts and closes on Escape or outside interaction', async () => {
  const {run,element,windowHandlers}=createPanel(()=>({}),'en');
  run("applyLocale('en'); loadList=()=>{}");
  for (const [index,tab] of ['active','archived','starred','all','stale','trash'].entries()) {
    assert.ok(html.includes('data-tab="'+tab+'"'));
    element('libraryBtn').handlers.click({});
    assert.equal(element('libraryViewMenu').hidden,false);
    await element('libraryViewMenu').handlers.click({target:{closest:()=>({dataset:{tab}})}});
    run(`state.counts['${tab}']=${index+3}; paintTabCount('${tab}')`);
    assert.equal(run('state.tab'),tab);
    assert.equal(element('libraryCount').textContent,String(index+3));
    assert.equal(element('libraryViewMenu').hidden,true);
  }
  element('libraryBtn').handlers.click({});
  windowHandlers.keydown({key:'Escape',preventDefault(){}});
  assert.equal(element('libraryViewMenu').hidden,true);
  element('libraryBtn').handlers.click({});
  run("dismissFloatingMenu({target:document.body})");
  assert.equal(element('libraryViewMenu').hidden,true);
});

test('compact preview preserves scroll actions and running or trashed menu restrictions', () => {
  const {run,element}=createPanel(()=>({}),'en');
  assert.match(html,/id="readerTools"[\s\S]*?id="pvScrollTopBtn"[\s\S]*?id="pvScrollBottomBtn"[\s\S]*?id="pieceBar"/);
  run("window.innerWidth=320; state.previewData={id:'a',isRunning:true,messages:[]}");
  assert.equal(previewAction(element,'delete').disabled,true);
  assert.equal(previewAction(element,'archive').disabled,true);
  run("closeFloatingMenu(); state.tab='trash';state.previewData.isRunning=false");
  const menu=element('pvMoreMenu');
  assert.equal(previewAction(element,'archive').disabled,false);
  assert.deepEqual(menu.children.map(b=>b.dataset.action).filter(Boolean),['archive','delete','raw','collapse','logs']);
  const box=element('pvMessages');
  box.scrollHeight=808;
  box.scrollTo=({top})=>{box.scrollTop=top};
  element('pvScrollBottomBtn').handlers.click();
  assert.equal(box.scrollTop,808);
  element('pvScrollTopBtn').handlers.click();
  assert.equal(box.scrollTop,0);
});

test('card menu targets the right conversation without replacing the preview on rename and respects text selection', async()=>{
  const {run,element}=createPanel(()=>({}),'en');
  run(`state.previewData={id:'other'}; state.items=[{id:'target',title:'Original'}];
    globalThis.calls=[];updateNativeAnnotation=(...args)=>calls.push(args);
    exportConversationToFile=id=>calls.push(id);revealConversationLogs=id=>calls.push(id);`);
  const menu=element('cardContextMenu');
  const open=()=>{
    let prevented=false;
    element('listPane').handlers.contextmenu({target:{closest:q=>q.startsWith('.conv-card')?{dataset:{conversationId:'target'}}:null},
      preventDefault(){prevented=true}});
    return prevented;
  };
  const choose=id=>menu.children.find(b=>b.dataset.action===id).handlers.click();
  assert.ok(open());
  assert.equal(menu.children.at(-1).dataset.action,'logs');
  choose('rename');
  element('renameInput').value=' Updated ';
  await element('renameForm').handlers.submit({preventDefault(){}});
  assert.equal(run('state.previewData.id'),'other');
  assert.equal(run('JSON.stringify(calls[0])'),'["target",{"title":"Updated"},"renamed"]');
  open(); await choose('export'); open(); await choose('logs');
  assert.deepEqual([...run('calls.slice(1)')],['target','target']);
  open(); choose('delete');
  assert.equal(run('state.pendingBatch[0].id'),'target');
  run("closeDeleteModal();state.tab='trash'");
  open();
  assert.deepEqual(menu.children.map(b=>b.dataset.action).filter(Boolean),['archive','delete','logs']);
  run('state.batchMode=true'); assert.equal(open(),false);
  run("state.batchMode=false;window.getSelection=()=> 'selected'");assert.equal(open(),false);
});

test('card excerpt waits for the intended preview and never starts picking in a different session', async()=>{
  const {run}=createPanel(()=>({}),'en');
  run(`globalThis.picked=[]; startPieces=mode=>picked.push([state.previewData.id,mode]);
    openPreview=async id=>{state.previewData={id,source:'transcript',messages:[{content:'text',locator:{}}]}};
    const pick=()=>conversationActions({id:'target'},false).find(a=>a?.id==='pick').run()`);
  await run('pick()');
  assert.equal(run("JSON.stringify(picked)"),'[["target","pick"]]');
  await run("state.previewData=null;openPreview=async()=>{state.previewData={id:'other'}};pick()");
  assert.equal(run('picked.length'),1);
});
