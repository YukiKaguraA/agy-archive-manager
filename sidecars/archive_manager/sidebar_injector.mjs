// Mounts a native-styled "会话管理" quick-entry button in Antigravity's left sidebar
// right below "个性化定制" (Customizations), with a live archived-count badge.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';
import { DEFAULT_LANGUAGE, translateForLocale } from './server-locale.mjs';

const INSTANCE_TS = Date.now();
const INTERVAL_MS = 2500;
const COUNT_TTL_MS = 10_000;

function getCandidatePortFiles() {
  const home = homedir();
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || join(home, 'AppData', 'Roaming');
    return [
      join(appData, 'Antigravity', 'DevToolsActivePort'),
      join(appData, 'Antigravity IDE', 'DevToolsActivePort'),
    ];
  }
  if (process.platform === 'darwin') {
    const base = join(home, 'Library', 'Application Support');
    return [
      join(base, 'Antigravity', 'DevToolsActivePort'),
      join(base, 'Antigravity IDE', 'DevToolsActivePort'),
    ];
  }
  const xdg = process.env.XDG_CONFIG_HOME || join(home, '.config');
  return [
    join(xdg, 'Antigravity', 'DevToolsActivePort'),
    join(xdg, 'Antigravity IDE', 'DevToolsActivePort'),
  ];
}

function fetchJson(port, resourcePath, timeoutMs = 3000) {
  return new Promise((resolvePromise, rejectPromise) => {
    const req = http.get(
      { hostname: '127.0.0.1', port, path: resourcePath, timeout: timeoutMs },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => { raw += chunk; });
        res.on('end', () => {
          try {
            resolvePromise(JSON.parse(raw));
          } catch (err) {
            rejectPromise(err);
          }
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', rejectPromise);
  });
}

function evalCdp(wsUrl, expression, timeoutMs = 5000) {
  return new Promise((resolvePromise, rejectPromise) => {
    const ws = new WebSocket(wsUrl);
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { ws.close(); } catch {}
      rejectPromise(new Error('timeout'));
    }, timeoutMs);

    ws.onopen = () => {
      ws.send(JSON.stringify({
        id: 1,
        method: 'Runtime.evaluate',
        params: { expression, returnByValue: true, awaitPromise: false },
      }));
    };
    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data));
        if (msg.id !== 1 || settled) return;
        settled = true;
        clearTimeout(timer);
        try { ws.close(); } catch {}
        resolvePromise(msg?.result?.result?.value);
      } catch (err) {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          rejectPromise(err);
        }
      }
    };
    ws.onerror = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      rejectPromise(err);
    };
  });
}

async function discoverMainPages() {
  for (const file of getCandidatePortFiles()) {
    if (!existsSync(file)) continue;
    try {
      const port = Number(readFileSync(file, 'utf8').trim().split(/\r?\n/)[0]);
      if (!Number.isInteger(port) || port < 1 || port > 65535) continue;
      const list = await fetchJson(port, '/json/list', 3000);
      if (!Array.isArray(list)) continue;
      const pages = list.filter(
        (t) =>
          t &&
          t.type === 'page' &&
          typeof t.webSocketDebuggerUrl === 'string' &&
          /^ws:\/\/(127\.0\.0\.1|localhost):\d+\//.test(t.webSocketDebuggerUrl) &&
          !/^(devtools|data):/i.test(t.url || '')
      );
      if (pages.length > 0) return pages;
    } catch {}
  }
  return [];
}

function readNativeProjectOrder() {
  try {
    const list = document.querySelector('[data-testid="sidebar-split"]') ??
      document.querySelector('[data-testid="conversation-list-sidebar"]');
    const names = new Set();
    for (const header of list?.querySelectorAll('[data-testid="project-header"]') ?? []) {
      if (!header.getClientRects().length || getComputedStyle(header).visibility !== 'visible') continue;
      const label = header.getAttribute('data-project-label')?.trim() ||
        header.textContent?.replace(/\s+/gu, ' ').trim();
      if (label) names.add(label);
    }
    return [...names];
  } catch {
    return [];
  }
}

function mountLeftSidebarButton(payload) {
  if (window.__agArchiveNavOwnerTs && payload.instanceTs < window.__agArchiveNavOwnerTs) {
    return 'superseded';
  }
  window.__agArchiveNavOwnerTs = payload.instanceTs;

  const buttonId = 'ag-archive-nav-btn';
  const rightPane = '[data-testid="aux-pane-split"]';
  const pluginSection = '[data-testid="sidebar-plugins-section"], [data-testid="plugins-section"], [data-testid="sidebar-plugins-list"]';
  const anchor = document.querySelector('[data-testid="automations-button"]') ??
    document.querySelector('[data-testid="customizations-button"], [data-testid="skills-button"]') ??
    document.querySelector('[data-testid="sidebar-navigation-items"] > [data-testid="plugins-button"]') ??
    [...document.querySelectorAll('[data-testid="sidebar-navigation-items"] > button, [data-testid="sidebar-split"] nav button')]
      .find(el => el.id !== buttonId && el.parentElement &&
        !el.closest?.(rightPane + ', [data-testid="conversation-list-sidebar"], [data-cascade-id], [role="listitem"]'));
  const navContainer = anchor?.parentElement;
  if (!navContainer) return 'no-nav';

  const { buttonLabel, badgeTitle } = payload;
  let btn = document.getElementById(buttonId);
  if (btn && (btn.getAttribute('data-ver') !== '7' || btn.parentElement !== navContainer)) {
    btn.remove();
    btn = null;
  }

  if (!btn) {
    btn = document.createElement('button');
    btn.id = buttonId;
    btn.type = 'button';
    btn.setAttribute('data-ver', '7');
    btn.setAttribute('aria-label', buttonLabel);
    btn.title = buttonLabel;
    btn.setAttribute('data-testid', 'archive-manager-nav-button');
    btn.setAttribute('translate', 'no');
    btn.className = anchor.className || 'agy-button agy-button-custom inline-flex items-center font-medium';
    btn.style.cssText = 'width:100%;justify-content:space-between;cursor:pointer;';

    const leftWrap = document.createElement('span');
    leftWrap.style.cssText = 'display:inline-flex;align-items:center;gap:8px;min-width:0;';
    leftWrap.innerHTML =
      '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;opacity:0.85;">' +
      '<rect x="2" y="3" width="20" height="5" rx="1.5"/>' +
      '<path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/>' +
      '<line x1="10" y1="13" x2="14" y2="13"/>' +
      '</svg>' +
      '<span id="ag-archive-nav-label" class="truncate"></span>';

    const badge = document.createElement('span');
    badge.id = 'ag-archive-nav-badge';
    badge.style.cssText =
      'font-size:11px;line-height:1;padding:2px 6px;border-radius:999px;' +
      'background:var(--secondary, rgba(128,128,128,0.16));color:var(--muted-foreground, inherit);' +
      'font-variant-numeric:tabular-nums;margin-left:auto;opacity:0.85;';

    btn.appendChild(leftWrap);
    btn.appendChild(badge);

    const PANEL_LABELS = ['会话管理 (Session Manager)', '会话管理', '归档会话', '會話管理', '세션 관리',
      'Session Manager', 'Archive Manager', 'archive-manager'];

    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    const sidebarNav = '[data-testid="sidebar-navigation-items"]';
    const tabStrip = '[data-testid="side-panel-tab-strip-scroller"]';
    const hidden = '[hidden], [inert], [aria-hidden="true"], [data-state="closed"], details:not([open])';
    const conversations = '[data-testid="conversation-list-sidebar"], [data-cascade-id], [role="listitem"], [data-testid="conversation-view"]';
    const pluginLabels = ['Plugins', '插件', '外掛', 'プラグイン', '플러그인'];
    const link = 'a[href^="sidecar://archive-manager/"]';
    const actions = 'button, [role="button"], [role="menuitem"], a';
    const normalize = text => text?.trim().replace(/\s+/gu, ' ');
    function matches(el, labels) {
      return [el.innerText, el.getAttribute('aria-label'), el.getAttribute('title')].some(text =>
        text && (labels.includes(normalize(text)) || labels.includes(normalize(text.trim().split(/\r?\n/u)[0]))));
    }
    function visible(el) {
      if (!el || el.disabled || el.id === buttonId || el.getAttribute('aria-disabled') === 'true' ||
          el.closest?.('#ag-archive-nav-btn, ' + hidden) || !el.getClientRects().length) return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && getComputedStyle(el).visibility === 'visible';
    }
    function panelEntry(el) {
      if (!visible(el) || el.hasAttribute?.('aria-expanded') || el.getAttribute('data-testid') === 'plugins-button') return false;
      const href = el.getAttribute('href') || '';
      const id = el.getAttribute('data-plugin-id');
      if ((id && id !== 'archive-manager') || (href.startsWith('sidecar:') && !href.startsWith('sidecar://archive-manager/'))) return false;
      const explicit = href.startsWith('sidecar://archive-manager/') || id === 'archive-manager' ||
        el.getAttribute('data-testid')?.includes('archive-manager');
      return explicit || (!el.closest?.(conversations) && matches(el, PANEL_LABELS));
    }
    function findExistingPanelTab() {
      for (const el of document.querySelectorAll('button, [role="tab"]')) {
        if (!outsideNav(el) || !panelEntry(el)) continue;
        if (el.closest?.(tabStrip)) return el;
        const r = el.getBoundingClientRect();
        const isTab = el.getAttribute('role') === 'tab' || el.closest?.('[role="tablist"]');
        if (r.y >= 0 && (isTab ? r.y <= 180 : r.y <= 160 && r.x >= 180)) return el;
      }
    }
    function findNativePluginEntry() {
      const sidebar = document.querySelector('[data-testid="sidebar-split"]') ??
        document.querySelector('[data-testid="sidebar-navigation-items"]');
      if (!sidebar) return;
      const sections = new Set(sidebar.querySelectorAll(pluginSection));
      for (const details of sidebar.querySelectorAll('details[open]')) {
        const summary = details.querySelector(':scope > summary');
        if (summary && pluginLabels.includes(normalize(summary.innerText))) sections.add(details);
      }
      for (const toggle of sidebar.querySelectorAll('[aria-expanded], [data-testid="plugins-button"], [data-state="closed"]')) {
        if (toggle.closest?.(rightPane + ', ' + conversations)) continue;
        if (toggle.getAttribute('data-testid') !== 'plugins-button' && !matches(toggle, pluginLabels)) continue;
        if (toggle.getAttribute('aria-expanded') === 'false' || toggle.getAttribute('data-state') === 'closed') return;
        const controls = toggle.getAttribute('aria-controls');
        const section = controls && document.getElementById(controls);
        if (section && sidebar.contains?.(section)) sections.add(section);
      }
      sections.add(sidebar);
      for (const section of sections) {
        if (section.closest?.(rightPane + ', ' + hidden)) continue;
        for (const entry of section.querySelectorAll(actions)) {
          if (!entry.closest?.(rightPane + ', [aria-expanded="false"]') && panelEntry(entry)) return entry;
        }
      }
    }
    // A fallback must never click the sidebar's Plugins disclosure or a conversation.
    function outsideNav(el) {
      // In newer hosts sidebar-split wraps both panes, including the tab strip.
      if (!el || navContainer.contains?.(el) || el.closest?.(sidebarNav + ', ' + pluginSection)) return false;
      return !el.closest?.('[data-testid="sidebar-split"]') ||
        Boolean(el.closest?.(rightPane + ', ' + tabStrip + ', [role="menu"], [role="tablist"]'));
    }
    function findOverviewEntry() {
      const items = document.querySelectorAll(link);
      const candidates = document.querySelectorAll('[role="menuitem"], [role="option"], [data-radix-collection-item], [cmdk-item], ' + actions);
      return [...items, ...candidates].find(el => outsideNav(el) && panelEntry(el));
    }
    async function tryMenu(trigger) {
      if (!visible(trigger)) return false;
      trigger.click();
      await sleep(160);
      let item = findOverviewEntry();
      if (!item) {
        const sub = document.querySelector('[data-testid="plugins-submenu-trigger"]') ??
          [...document.querySelectorAll('[role="menuitem"], [role="option"], [cmdk-item], [role="menu"] button')]
            .find(el => visible(el) && matches(el, [...pluginLabels, '扩展', 'Extensions']));
        if (outsideNav(sub) && visible(sub) && !sub.closest?.(conversations)) {
          sub.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }));
          sub.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
          sub.click();
          await sleep(180);
          item = findOverviewEntry();
        }
      }
      item?.click();
      return Boolean(item);
    }
    let opening = false;
    btn.addEventListener('click', async () => {
      if (opening) return;
      opening = true;
      try {
        const entry = findExistingPanelTab() || findNativePluginEntry() || findOverviewEntry();
        if (entry) return entry.click();
        const plus = () => document.querySelector('[data-testid="side-panel-new-tab-button"]');
        if (!visible(plus())) {
          const toggle = document.querySelector('[data-testid="toggle-aux-sidebar"]');
          if (visible(toggle) && toggle.getAttribute('aria-expanded') !== 'true') {
            toggle.click();
            await sleep(180);
            const tab = findExistingPanelTab() || findOverviewEntry();
            if (tab) return tab.click();
          }
        }
        if (await tryMenu(plus())) return;
        await tryMenu(document.querySelector('[data-testid="titlebar-more-actions"]'));
      } finally {
        opening = false;
      }
    });

    navContainer.appendChild(btn);
  }

  btn.setAttribute('aria-label', buttonLabel);
  btn.title = buttonLabel;
  const labelEl = document.getElementById('ag-archive-nav-label');
  if (labelEl) labelEl.textContent = buttonLabel;

  const badge = document.getElementById('ag-archive-nav-badge');
  if (badge) {
    const cnt = Number(payload.archivedCount || 0);
    badge.textContent = String(cnt);
    badge.title = badgeTitle;
    badge.style.display = cnt > 0 ? 'inline-block' : 'none';
  }
  return 'ok';
}

export function startSidebarInjector(
  getArchivedCountAsync, getLanguage = () => DEFAULT_LANGUAGE, onNativeProjectOrder,
) {
  let busy = false;
  let stopped = false;
  let refreshRequested = false;
  let archivedCount = 0;
  let nextCountReadAt = 0;
  let pendingMount;
  let pendingOrder;

  function reportOrder(order) {
    try { onNativeProjectOrder?.(order); } catch {}
  }

  function scanNativeProjectOrder(pages) {
    if (!onNativeProjectOrder || pendingOrder) return;
    const expression = `(${readNativeProjectOrder.toString()})()`;
    const scan = Promise.all(pages.map((page) =>
      evalCdp(page.webSocketDebuggerUrl, expression).catch(() => []),
    ));
    pendingOrder = scan;
    void scan.then((orders) => {
      if (pendingOrder !== scan) return;
      pendingOrder = undefined;
      if (!stopped) {
        reportOrder(orders.find((order) => Array.isArray(order) && order.length) ?? []);
      }
    });
  }

  async function tick() {
    if (busy || stopped) return;
    busy = true;
    refreshRequested = false;
    try {
      const pages = await discoverMainPages();
      if (stopped) return;
      if (pages.length === 0) {
        pendingOrder = undefined;
        reportOrder([]);
        return;
      }

      const language = (() => {
        try { return getLanguage(); } catch { return DEFAULT_LANGUAGE; }
      })();

      if (Date.now() >= nextCountReadAt) {
        refreshRequested = false;
        try {
          archivedCount = await getArchivedCountAsync();
        } catch {
          // Keep the last successful count on a transient failure.
        }
        if (!refreshRequested) nextCountReadAt = Date.now() + COUNT_TTL_MS;
      }

      const nativePages = [];
      for (const page of pages) {
        if (stopped || refreshRequested) break;
        const expr = `(${mountLeftSidebarButton.toString()})(${JSON.stringify({
          instanceTs: INSTANCE_TS,
          buttonLabel: translateForLocale(language, 'sidebarLabel'),
          badgeTitle: translateForLocale(language, 'sidebarArchivedCount', archivedCount),
          archivedCount,
        })})`;
        pendingMount = evalCdp(page.webSocketDebuggerUrl, expr).catch(() => {});
        const mountResult = await pendingMount;
        pendingMount = undefined;
        if (mountResult === 'ok') nativePages.push(page);
      }

      if (!stopped && !refreshRequested) scanNativeProjectOrder(nativePages);
    } catch {
      // The optional sidebar can retry on the next poll.
    } finally {
      busy = false;
      if (refreshRequested) void tick();
    }
  }

  const timer = setInterval(tick, INTERVAL_MS);
  const startupTimer = setTimeout(tick, 500);

  function invalidateCount() {
    if (stopped) return;
    nextCountReadAt = 0;
    refreshRequested = true;
    void tick();
  }

  async function cleanup() {
    stopped = true;
    clearInterval(timer);
    clearTimeout(startupTimer);
    // Wait only for an evaluation that could still mount the button.
    if (pendingMount) await pendingMount;
    const pages = await discoverMainPages().catch(() => []);
    const expr = `
      if (!(window.__agArchiveNavOwnerTs > ${INSTANCE_TS})) {
        document.getElementById('ag-archive-nav-btn')?.remove();
      }
    `;
    for (const page of pages) {
      await evalCdp(page.webSocketDebuggerUrl, expr).catch(() => {});
    }
  }

  return { cleanup, invalidateCount };
}
