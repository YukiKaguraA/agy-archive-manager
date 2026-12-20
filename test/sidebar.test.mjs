import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import { basename } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { startSidebarInjector } from '../sidecars/archive_manager/sidebar_injector.mjs';

const MAIN_PAGE = {
  type: 'page',
  url: 'file:///app/index.html',
  webSocketDebuggerUrl: 'ws://127.0.0.1:9333/devtools/page/main',
};

function mockSidebarEnvironment(t, {
  hasPort = true,
  pages = [MAIN_PAGE],
  waitForMount = async () => {},
  ownerTimestamp,
  onMount = () => {},
  onReadOrder = () => [],
} = {}) {
  t.mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'] });
  const originalExistsSync = fs.existsSync;
  const originalReadFileSync = fs.readFileSync;
  const existsMock = t.mock.method(fs, 'existsSync', (path) => {
    if (typeof path === 'string' && basename(path) === 'DevToolsActivePort') return hasPort;
    return originalExistsSync(path);
  });
  const readMock = t.mock.method(fs, 'readFileSync', (path, ...args) => {
    if (typeof path === 'string' && basename(path) === 'DevToolsActivePort') return '9333\n';
    return originalReadFileSync(path, ...args);
  });
  syncBuiltinESMExports();
  t.after(() => {
    existsMock.mock.restore();
    readMock.mock.restore();
    syncBuiltinESMExports();
  });

  t.mock.method(http, 'get', (_options, onResponse) => {
    const request = new EventEmitter();
    queueMicrotask(() => {
      const response = new EventEmitter();
      onResponse(response);
      response.emit('data', JSON.stringify(pages));
      response.emit('end');
    });
    return request;
  });

  const badgeCounts = [];
  const operations = [];
  const window = { __agArchiveNavOwnerTs: ownerTimestamp };
  const document = {
    getElementById(id) {
      if (id !== 'ag-archive-nav-btn') return null;
      return { remove: () => operations.push('remove') };
    },
  };
  const originalWebSocket = globalThis.WebSocket;
  globalThis.WebSocket = class {
    constructor() {
      queueMicrotask(() => this.onopen());
    }

    async send(message) {
      const { id, params } = JSON.parse(message);
      let value = 'ok';
      const count = params.expression.match(/"archivedCount":(\d+)\}\)$/);
      if (count) {
        operations.push('mount');
        badgeCounts.push(Number(count[1]));
        await waitForMount();
        onMount(params.expression);
      } else if (params.expression.includes('readNativeProjectOrder')) {
        operations.push('read-order');
        value = await onReadOrder(params.expression);
      } else {
        runInNewContext(params.expression, { window, document });
      }
      this.onmessage({ data: JSON.stringify({ id, result: { result: { value } } }) });
    }

    close() {}
  };
  t.after(() => { globalThis.WebSocket = originalWebSocket; });

  async function advance(ms) {
    t.mock.timers.tick(ms);
    await setImmediate();
  }

  return { advance, badgeCounts, operations };
}

test('reports visible native project labels once in DOM order and keeps mounting the badge', async (t) => {
  const makeHeader = (label, visibility = 'visible', rendered = true, textContent = '') => ({
    getAttribute: (name) => name === 'data-project-label' ? label : null,
    getClientRects: () => rendered ? [{}] : [],
    visibility,
    textContent,
  });
  const headers = [
    makeHeader(' Project B '), makeHeader('Hidden', 'hidden'),
    makeHeader('Project A'), makeHeader('Unrendered', 'visible', false),
    makeHeader(''), makeHeader('Project A'), makeHeader(null, 'visible', true, '  Project\n   C  '),
  ];
  let readList = () => ({
    querySelectorAll(selector) {
      assert.equal(selector, '[data-testid="project-header"]');
      return headers;
    },
  });
  const document = {
    querySelector(selector) {
      if (selector === '[data-testid="sidebar-split"]') return null;
      assert.equal(selector, '[data-testid="conversation-list-sidebar"]');
      return readList();
    },
  };
  const { advance, badgeCounts, operations } = mockSidebarEnvironment(t, {
    onReadOrder: (expression) => runInNewContext(expression, {
      document,
      getComputedStyle: (element) => ({ visibility: element.visibility }),
    }),
  });
  const received = [];
  startSidebarInjector(async () => 3, undefined, (order) => {
    received.push(order);
    if (order.length) throw new Error('consumer failure');
  });
  await advance(500);
  assert.deepEqual(received, [['Project B', 'Project A', 'Project C']]);

  readList = () => { throw new Error('sidebar DOM changed'); };
  await advance(2000);
  assert.deepEqual(received, [['Project B', 'Project A', 'Project C'], []]);
  assert.deepEqual(badgeCounts, [3, 3]);
  assert.deepEqual(operations, ['mount', 'read-order', 'mount', 'read-order']);
});

test('a pending project scan does not delay a requested badge refresh', async (t) => {
  const pendingScan = Promise.withResolvers();
  const { advance, badgeCounts } = mockSidebarEnvironment(t, {
    onReadOrder: () => pendingScan.promise,
  });
  let count = 3;
  const { invalidateCount } = startSidebarInjector(async () => count, undefined, () => {});
  await advance(500);

  count = 4;
  invalidateCount();
  await setImmediate();
  const countsBeforeScanCompletes = [...badgeCounts];
  pendingScan.resolve([]);
  await setImmediate();

  assert.deepEqual(countsBeforeScanCompletes, [3, 4]);
});

test('skips archive counting when there is no debugging port', async (t) => {
  const { advance } = mockSidebarEnvironment(t, { hasPort: false });
  const getCount = t.mock.fn(async () => 3);
  const { invalidateCount } = startSidebarInjector(getCount);

  await advance(500);
  await advance(2500);
  invalidateCount();
  await setImmediate();
  assert.equal(getCount.mock.callCount(), 0);
});

test('waits for a usable CDP page before archive counting', async (t) => {
  const pages = [
    { ...MAIN_PAGE, type: 'iframe' },
    { ...MAIN_PAGE, url: 'devtools://devtools/bundled/inspector.html' },
  ];
  const { advance, badgeCounts } = mockSidebarEnvironment(t, { pages });
  const getCount = t.mock.fn(async () => 3);
  startSidebarInjector(getCount);

  await advance(500);
  assert.equal(getCount.mock.callCount(), 0);

  pages.push(MAIN_PAGE);
  await advance(2000);
  assert.equal(getCount.mock.callCount(), 1);
  assert.deepEqual(badgeCounts, [3]);
});

test('reuses the archive count until its TTL expires', async (t) => {
  const { advance, badgeCounts } = mockSidebarEnvironment(t);
  let count = 4;
  const getCount = t.mock.fn(async () => count);
  startSidebarInjector(getCount);

  await advance(500);
  count = 5;
  await advance(2000);
  assert.equal(getCount.mock.callCount(), 1);
  assert.deepEqual(badgeCounts, [4, 4]);

  await advance(10_000);
  assert.equal(getCount.mock.callCount(), 2);
  assert.equal(badgeCounts.at(-1), 5);
});

test('retains the last good badge count after a temporary failure', async (t) => {
  const { advance, badgeCounts } = mockSidebarEnvironment(t);
  let getCount = () => 4;
  startSidebarInjector(async () => getCount());

  await advance(500);
  getCount = () => { throw new Error('temporary failure'); };
  await advance(12_000);
  assert.equal(badgeCounts.at(-1), 4);
  assert.equal(badgeCounts.length, 2);

  getCount = () => 0;
  await advance(10_000);
  assert.equal(badgeCounts.at(-1), 0);
});

test('invalidating the count refreshes the mounted badge without waiting for a poll', async (t) => {
  const { advance, badgeCounts } = mockSidebarEnvironment(t);
  let count = 4;
  const { invalidateCount } = startSidebarInjector(async () => count);
  await advance(500);

  count = 5;
  invalidateCount();
  await setImmediate();
  assert.deepEqual(badgeCounts, [4, 5]);
});

test('invalidations during a read coalesce into a fresh read', async (t) => {
  const { advance, badgeCounts } = mockSidebarEnvironment(t);
  const pendingCount = Promise.withResolvers();
  let read = () => pendingCount.promise;
  const getCount = t.mock.fn(async () => read());
  const { invalidateCount } = startSidebarInjector(getCount);
  await advance(500);

  read = () => 5;
  invalidateCount();
  invalidateCount();
  pendingCount.resolve(4);
  await setImmediate();

  assert.equal(getCount.mock.callCount(), 2);
  assert.deepEqual(badgeCounts, [5]);
});

test('a count read that finishes after cleanup cannot mount a badge', async (t) => {
  const { advance, operations } = mockSidebarEnvironment(t);
  const pendingCount = Promise.withResolvers();
  const getCount = t.mock.fn(() => pendingCount.promise);
  const { cleanup, invalidateCount } = startSidebarInjector(getCount);
  await advance(500);

  await cleanup();
  pendingCount.resolve(4);
  invalidateCount();
  await setImmediate();
  await advance(2500);

  assert.equal(getCount.mock.callCount(), 1);
  assert.deepEqual(operations, ['remove']);
});

test('cleanup removes the badge after an in-flight mount settles', async (t) => {
  const pendingMount = Promise.withResolvers();
  const { advance, operations } = mockSidebarEnvironment(t, {
    waitForMount: () => pendingMount.promise,
  });
  const { cleanup } = startSidebarInjector(async () => 4);
  await advance(500);
  assert.deepEqual(operations, ['mount']);

  const cleaned = cleanup();
  await setImmediate();
  const operationsDuringMount = [...operations];
  pendingMount.resolve();
  await cleaned;

  assert.deepEqual(operationsDuringMount, ['mount']);
  assert.deepEqual(operations, ['mount', 'remove']);
});

test('cleanup leaves the button owned by a newer sidecar instance', async (t) => {
  const { operations } = mockSidebarEnvironment(t, {
    ownerTimestamp: Number.MAX_SAFE_INTEGER,
  });
  const { cleanup } = startSidebarInjector(async () => 4);

  await cleanup();

  assert.deepEqual(operations, []);
});

function mockMountedSidebar(t) {
  const makeElement = () => ({
    attributes: {},
    children: [],
    style: {},
    handlers: {},
    setAttribute(key, value) { this.attributes[key] = value; },
    getAttribute(key) { return this.attributes[key] ?? null; },
    appendChild(child) { this.children.push(child); child.parentElement = this; },
    addEventListener(event, handler) { this.handlers[event] = handler; },
  });
  const nav = makeElement();
  nav.contains = (element) => nav.children.includes(element);
  const labelNode = makeElement();
  labelNode.id = 'ag-archive-nav-label';
  const makeButton = (label, { role, testId, x = 0, y = 115 } = {}) => {
    const button = makeElement();
    button.innerText = label;
    button.className = 'native-nav';
    button.getBoundingClientRect = () => ({ x, y, width: 180, height: 30 });
    button.getClientRects = () => [button.getBoundingClientRect()];
    button.click = t.mock.fn();
    if (role) button.setAttribute('role', role);
    if (testId) button.setAttribute('data-testid', testId);
    return button;
  };
  const elements = new Map();
  const matches = (selector) => elements.get(selector) ?? [];
  const pageDocument = {
    getElementById(id) {
      if (id === 'ag-archive-nav-label') return nav.children.length ? labelNode : null;
      return nav.children.find((element) => element.id === id) ??
        nav.children.flatMap((element) => element.children).find((element) => element.id === id) ?? null;
    },
    querySelector: (selector) => matches(selector)[0] ?? null,
    querySelectorAll: matches,
    createElement: makeElement,
  };
  const { advance } = mockSidebarEnvironment(t, {
    onMount: (expression) => runInNewContext(expression, {
      window: {},
      document: pageDocument,
      setTimeout: fn => fn(),
      getComputedStyle: () => ({ visibility: 'visible' }),
    }),
  });
  return { advance, elements, labelNode, makeButton, nav, pageDocument };
}

test('mounts a concise locale-aware sidebar entry and updates it on language switch', async (t) => {
  const { advance, elements, labelNode, makeButton, nav } = mockMountedSidebar(t);
  const anchor = makeButton('Automations', { testId: 'automations-button' });
  anchor.parentElement = nav;
  const existingTab = makeButton('会话管理 (Session Manager)', { role: 'tab', x: 240 });
  elements.set('[data-testid="automations-button"]', [anchor]);
  elements.set('button, [role="tab"]', [existingTab]);
  elements.set('[data-testid="sidebar-split"]', [{ contains: () => true, querySelectorAll: () => [] }]);
  let currentLang = 'zh-CN';
  const { invalidateCount } = startSidebarInjector(async () => 4, () => currentLang);
  await advance(500);
  const [button] = nav.children;
  assert.equal(button.attributes['aria-label'], '会话管理');
  assert.equal(labelNode.textContent, '会话管理');
  assert.equal(button.children[1].title, '当前有 4 条已归档会话');

  for (const [language, title, badgeTitle] of [
    ['en', 'Session Manager', '4 archived sessions'],
    ['zh-TW', '會話管理', '目前有 4 個已封存會話'],
    ['ja', '会話管理', 'アーカイブ済みの会話は 4 件です'],
    ['ko', '세션 관리', '보관된 세션 4개'],
    ['unsupported', '会话管理', '当前有 4 条已归档会话'],
  ]) {
    currentLang = language;
    invalidateCount();
    await setImmediate();
    assert.equal(button.attributes['aria-label'], title);
    assert.equal(button.title, title);
    assert.equal(labelNode.textContent, title);
    assert.equal(button.children[1].title, badgeTitle);
    assert.equal(button.children[1].textContent, '4');
  }

  await button.handlers.click();
  assert.equal(existingTab.click.mock.callCount(), 1);
});

test('falls back to Customizations or Skills when the Automations anchor is missing', async (t) => {
  const { advance, elements, makeButton, nav } = mockMountedSidebar(t);
  const anchor = makeButton('Skills', { testId: 'skills-button' });
  anchor.parentElement = nav;
  elements.set('[data-testid="customizations-button"], [data-testid="skills-button"]', [anchor]);
  startSidebarInjector(async () => 4);
  await advance(500);
  assert.equal(nav.children[0]?.id, 'ag-archive-nav-btn');
  assert.equal(nav.children[0]?.getAttribute('data-ver'), '7');
  assert.equal(nav.children[0]?.className, anchor.className);
});

test('uses the expanded native Plugins entry before the side panel menu', async (t) => {
  const { advance, elements, makeButton, nav } = mockMountedSidebar(t);
  const anchor = makeButton('Customizations', { testId: 'customizations-button' });
  anchor.parentElement = nav;
  const plugin = makeButton('会话管理 (Session Manager)');
  const plus = makeButton('New tab');
  elements.set('[data-testid="customizations-button"], [data-testid="skills-button"]', [anchor]);
  elements.set('[data-testid="sidebar-split"]', [{
    querySelectorAll(selector) {
      return selector.includes('plugins-section') ? [{ querySelectorAll: () => [plugin] }] : [];
    },
  }]);
  elements.set('[data-testid="side-panel-new-tab-button"]', [plus]);
  startSidebarInjector(async () => 4);
  await advance(500);
  const click = nav.children[0]?.handlers.click;
  assert.equal(typeof click, 'function');
  await click();
  assert.equal(plugin.click.mock.callCount(), 1);
  assert.equal(plus.click.mock.callCount(), 0);
});

test('recognizes a labeled native Plugins region exposed through open details', async (t) => {
  const { advance, elements, makeButton, nav } = mockMountedSidebar(t);
  const anchor = makeButton('Automations', { testId: 'automations-button' });
  anchor.parentElement = nav;
  const plugin = makeButton('會話管理');
  const details = {
    querySelector: () => ({ innerText: '外掛' }),
    querySelectorAll: () => [plugin],
  };
  elements.set('[data-testid="automations-button"]', [anchor]);
  elements.set('[data-testid="sidebar-split"]', [{
    querySelectorAll: (selector) => selector === 'details[open]' ? [details] : [],
  }]);
  startSidebarInjector(async () => 4);
  await advance(500);
  await nav.children[0].handlers.click();
  assert.equal(plugin.click.mock.callCount(), 1);
});

test('uses a navigation peer as a last resort and skips conversation entries', async (t) => {
  const { advance, elements, makeButton, nav } = mockMountedSidebar(t);
  const conversation = makeButton('A conversation', { testId: 'conversation-item' });
  conversation.closest = () => ({});
  const anchor = makeButton('New conversation');
  anchor.parentElement = nav;
  elements.set('[data-testid="sidebar-navigation-items"] > button, [data-testid="sidebar-split"] nav button', [conversation, anchor]);
  startSidebarInjector(async () => 4);
  await advance(500);
  assert.equal(nav.children[0]?.id, 'ag-archive-nav-btn');
});

test('a collapsed Plugins group is never expanded and its hidden rows are not activated', async (t) => {
  const { advance, elements, makeButton, nav } = mockMountedSidebar(t);
  const anchor = makeButton('Plugins', { testId: 'plugins-button' });
  anchor.parentElement = nav;
  anchor.setAttribute('aria-expanded', 'false');
  const row = makeButton('会话管理');
  const section = { closest: selector => selector.includes('closed') ? {} : null, querySelectorAll: () => [row] };
  elements.set('[data-testid="sidebar-navigation-items"] > [data-testid="plugins-button"]', [anchor]);
  elements.set('[data-testid="sidebar-split"]', [{
    querySelectorAll: selector => selector.includes('plugins-section') ? [section] : [],
  }]);
  const { invalidateCount } = startSidebarInjector(async () => 3);
  await advance(500);
  invalidateCount();
  await setImmediate();
  assert.equal(nav.children.length, 1);
  await nav.children[0].handlers.click();
  assert.equal(row.click.mock.callCount(), 0);
  assert.equal(anchor.click.mock.callCount(), 0);
  assert.equal(anchor.getAttribute('aria-expanded'), 'false');
});

test('inline Plugins rows accept normalized first lines and ignore similarly named conversations', async t => {
  const { advance, elements, makeButton, nav } = mockMountedSidebar(t);
  const anchor = makeButton('Automations');
  anchor.parentElement = nav;
  const row = makeButton('  Session   Manager  \n 12 archived');
  const conversation = makeButton('会话管理', { x: 230 });
  conversation.closest = selector => selector.includes('data-cascade-id') ? {} : null;
  const hidden = makeButton('会话管理');
  hidden.getClientRects = () => [];
  const other = makeButton('A discussion about Session Manager');
  const rows = [conversation, hidden, other, row];
  elements.set('[data-testid="automations-button"]', [anchor]);
  elements.set('button, [role="tab"]', [conversation]);
  elements.set('[data-testid="sidebar-split"]', [{
    querySelectorAll: selector => selector.startsWith('button,') ? rows : [],
  }]);
  startSidebarInjector(async () => 1);
  await advance(500);
  await nav.children[0].handlers.click();
  assert.deepEqual(rows.map(r=>r.click.mock.callCount()),[0,0,0,1]);
});

test('Overview fallback skips collapsed sidebar toggles and only activates the matching sidecar link', async t => {
  const { advance, elements, makeButton, nav } = mockMountedSidebar(t);
  const anchor = makeButton('Plugins', {testId:'plugins-button'});
  anchor.parentElement = nav;
  anchor.setAttribute('aria-expanded','false');
  const plus = makeButton('New tab');
  const row = makeButton('会话管理');
  const link = makeButton('Overview link');
  link.setAttribute('href','sidecar://archive-manager/home');
  link.closest = selector => /sidebar-split|aux-pane-split/.test(selector) ? {} : null;
  elements.set('[data-testid="sidebar-navigation-items"] > [data-testid="plugins-button"]',[anchor]);
  elements.set('[data-testid="sidebar-split"]',[{
    querySelectorAll: selector => selector.startsWith('button,') ? [anchor,row] : selector.includes('plugins-button') ? [anchor] : [],
  }]);
  elements.set('[data-testid="side-panel-new-tab-button"]',[plus]);
  plus.click = t.mock.fn(() => elements.set('a[href^="sidecar://archive-manager/"]',[link]));
  startSidebarInjector(async () => 1);
  await advance(500);
  await nav.children[0].handlers.click();
  assert.deepEqual([anchor,row,plus,link].map(b=>b.click.mock.callCount()),[0,0,1,1]);
});

test('the side-panel strip inside sidebar-split wins over an inline plugin, ignoring the tab close button', async t => {
  const { advance, elements, makeButton, nav } = mockMountedSidebar(t);
  const anchor = makeButton('Automations');
  anchor.parentElement = nav;
  const close = makeButton('', { x:1114, y:15 });
  close.setAttribute('aria-label','Close 会话管理 (Session Manager)');
  const tab = makeButton('会话管理 (Session Manager)', { x:926, y:10 });
  const row = makeButton('会话管理');
  for (const btn of [tab,close]) btn.closest = selector =>
    /sidebar-split|aux-pane-split|side-panel-tab-strip-scroller/.test(selector) ? {} : null;
  elements.set('[data-testid="automations-button"]',[anchor]);
  elements.set('button, [role="tab"]',[close,tab]);
  elements.set('[data-testid="sidebar-split"]',[{
    querySelectorAll: selector => selector.startsWith('button,') ? [row,tab,close] : [],
  }]);
  startSidebarInjector(async () => 1);
  await advance(500);
  await nav.children[0].handlers.click();
  assert.deepEqual([tab,close,row].map(b=>b.click.mock.callCount()),[1,0,0]);
});
