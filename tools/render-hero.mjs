#!/usr/bin/env node
// Renders the README hero and preview screenshots (light + dark) from the real panel source.
// The panel runs against a mock `window.sidecar.fetch` with fictional demo data,
// and Antigravity host theme variables are emulated per theme.
//
// Usage: node tools/render-hero.mjs [--browser <path-to-chrome-or-edge>]
// Output: hero and panel screenshots in docs/screenshots.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  HEIGHT,
  OUT_DIR,
  WIDTH,
  buildHarnessHtml,
  findBrowser,
  loadPanelHtml,
  loadPluginVersion,
} from './lib/panel-harness.mjs';

const SCALE = 2;

const panelHtml = loadPanelHtml();
const version = loadPluginVersion();

function buildViewScript(view) {
  if (view === 'archived') {
    return `<script>
      setTimeout(() => {
        document.querySelector('#libraryBtn').click();
        document.querySelector('#libraryViewMenu [data-tab=archived]').click();
      }, 250);
      setTimeout(() => {
        const search = document.querySelector('#searchInput');
        search.value = 'Sidecar';
        search.dispatchEvent(new Event('input'));
      }, 550);
      setTimeout(() => openPreview('c6'), 1150);
    </script>`;
  }
  if (view === 'stats') {
    return `<script>
      setTimeout(() => openPreview('c1'), 350);
      setTimeout(() => document.querySelector('#pvStatsTabBtn')?.click(), 700);
      setTimeout(() => {
        const viewEl = document.querySelector('#pvStatsView');
        if (viewEl) viewEl.scrollTop = 265;
      }, 1150);
    </script>`;
  }
  if (view === 'settings') {
    // Settings page focused on the context reminder and AI history (MCP) cards.
    return `<script>
      setTimeout(() => document.querySelector('#settingsBtn').click(), 300);
      setTimeout(() => {
        const pane = document.querySelector('#settingsPane');
        const card = document.querySelector('#ctxGuardHeading')?.closest('.settings-card');
        if (pane && card) pane.scrollTop = Math.max(0, card.offsetTop - pane.offsetTop - 12);
      }, 1000);
    </script>`;
  }
  return `<script>
    if (${view === 'workspaces'}) {
      setTimeout(() => document.querySelector('.workspace-toggle[aria-expanded=false]')?.click(), 250);
    }
    setTimeout(() => openPreview('c1'), 450);
    if (${view === 'workspaces'}) {
      // Unfold the assistant activity summary (tool calls, changed files, commands).
      setTimeout(() => document.querySelector('#pvMessages .msg-activity')?.setAttribute('open', ''), 900);
    }
  </script>`;
}

const browser = findBrowser();
const work = mkdtempSync(join(tmpdir(), 'am-hero-'));
try {
  const screenshots = [
    ['hero-light', 'light', 'active'],
    ['hero-dark', 'dark', 'active'],
    ['preview-main', 'light', 'workspaces'],
    ['preview-archived', 'light', 'archived'],
    ['preview-stats', 'light', 'stats'],
    ['preview-settings', 'light', 'settings'],
  ];
  for (const [name, theme, view] of screenshots) {
    const page = join(work, `${name}.html`);
    const html = buildHarnessHtml({
      panelHtml,
      theme,
      version,
      disableTransitions: true,
      extraBodyScript: buildViewScript(view),
    });
    writeFileSync(page, html);
    const out = join(OUT_DIR, `${name}.png`);
    execFileSync(browser, [
      '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
      `--user-data-dir=${join(work, 'profile')}`,
      `--window-size=${WIDTH},${HEIGHT}`, `--force-device-scale-factor=${SCALE}`,
      '--virtual-time-budget=4000', `--screenshot=${out}`, pathToFileURL(page).href,
    ], { stdio: 'inherit' });
    console.log(`[OK] ${out}`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
