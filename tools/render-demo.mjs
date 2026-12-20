#!/usr/bin/env node
// Records a lightweight animated WebP product tour from the real panel source via
// headless Chrome CDP + Node's built-in WebSocket + pure-Node Animated WebP muxing.
//
// Usage: node tools/render-demo.mjs [--browser <path-to-chrome-or-edge>]
// Output: docs/screenshots/demo.webp

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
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

const MAX_BYTES = 2 * 1024 * 1024;
const OUT_FILE = join(OUT_DIR, 'demo.webp');

function writeUInt24LE(buf, offset, value) {
  buf[offset] = value & 0xff;
  buf[offset + 1] = (value >> 8) & 0xff;
  buf[offset + 2] = (value >> 16) & 0xff;
}

function makeRiffChunk(fourcc, payload) {
  const pad = payload.length & 1;
  const out = Buffer.allocUnsafe(8 + payload.length + pad);
  out.write(fourcc, 0, 4, 'ascii');
  out.writeUInt32LE(payload.length, 4);
  payload.copy(out, 8);
  if (pad) out[8 + payload.length] = 0;
  return out;
}

function parseWebpChunks(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') {
    throw new Error('Captured frame is not a valid RIFF/WEBP container');
  }
  const chunks = [];
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const fourcc = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const start = offset + 8;
    const end = start + size;
    if (end > buf.length) throw new Error(`Truncated WebP chunk ${fourcc}`);
    chunks.push({ fourcc, data: buf.subarray(start, end) });
    offset = end + (size & 1);
  }
  return chunks;
}

function readWebpDimensions(chunks) {
  for (const c of chunks) {
    if (c.fourcc === 'VP8X' && c.data.length >= 10) {
      const w = 1 + (c.data[4] | (c.data[5] << 8) | (c.data[6] << 16));
      const h = 1 + (c.data[7] | (c.data[8] << 8) | (c.data[9] << 16));
      return { w, h };
    }
    if (c.fourcc === 'VP8 ' && c.data.length >= 10 && c.data[3] === 0x9d && c.data[4] === 0x01 && c.data[5] === 0x2a) {
      const w = c.data.readUInt16LE(6) & 0x3fff;
      const h = c.data.readUInt16LE(8) & 0x3fff;
      return { w, h };
    }
    if (c.fourcc === 'VP8L' && c.data.length >= 5 && c.data[0] === 0x2f) {
      const bits = c.data.readUInt32LE(1);
      const w = (bits & 0x3fff) + 1;
      const h = ((bits >> 14) & 0x3fff) + 1;
      return { w, h };
    }
  }
  throw new Error('Could not determine frame dimensions from WebP bitstream');
}

function muxAnimatedWebp(frames) {
  const parsed = frames.map((f) => {
    const chunks = parseWebpChunks(f.webp);
    const { w, h } = readWebpDimensions(chunks);
    const frameChunks = chunks.filter((c) => c.fourcc === 'ALPH' || c.fourcc === 'VP8 ' || c.fourcc === 'VP8L');
    if (!frameChunks.some((c) => c.fourcc === 'VP8 ' || c.fourcc === 'VP8L')) {
      throw new Error('Frame missing VP8/VP8L bitstream chunk');
    }
    return { w, h, durationMs: f.durationMs, frameChunks };
  });

  const canvasW = parsed[0].w;
  const canvasH = parsed[0].h;
  const hasAlpha = parsed.some((f) => f.frameChunks.some((c) => c.fourcc === 'ALPH'));

  const vp8xPayload = Buffer.alloc(10);
  vp8xPayload[0] = 0x02 | (hasAlpha ? 0x10 : 0x00); // Animation flag (+ optional Alpha)
  writeUInt24LE(vp8xPayload, 4, canvasW - 1);
  writeUInt24LE(vp8xPayload, 7, canvasH - 1);

  const animPayload = Buffer.from([0xff, 0xfa, 0xf8, 0xff, 0x00, 0x00]); // BGRA #f8faff-ish + infinite loop

  const body = [
    makeRiffChunk('VP8X', vp8xPayload),
    makeRiffChunk('ANIM', animPayload),
  ];

  for (const frame of parsed) {
    const head = Buffer.alloc(16);
    writeUInt24LE(head, 0, 0);
    writeUInt24LE(head, 3, 0);
    writeUInt24LE(head, 6, frame.w - 1);
    writeUInt24LE(head, 9, frame.h - 1);
    writeUInt24LE(head, 12, frame.durationMs);
    head[15] = 0x02; // do not blend + no disposal
    const subChunks = frame.frameChunks.map((c) => makeRiffChunk(c.fourcc, c.data));
    body.push(makeRiffChunk('ANMF', Buffer.concat([head, ...subChunks])));
  }

  const inner = Buffer.concat([Buffer.from('WEBP', 'ascii'), ...body]);
  const riffHead = Buffer.allocUnsafe(8);
  riffHead.write('RIFF', 0, 4, 'ascii');
  riffHead.writeUInt32LE(inner.length, 4);
  return {
    webp: Buffer.concat([riffHead, inner]),
    canvasW,
    canvasH,
  };
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.opened = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', (err) => reject(err?.error || new Error('WebSocket error')), { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (!msg.id) return;
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.error) p.reject(new Error(`${msg.error.message} (${msg.error.code})`));
      else p.resolve(msg.result);
    });
  }

  async connect() {
    await this.opened;
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Page eval error: ${res.exceptionDetails.text || res.exceptionDetails.exception?.description}`);
    }
    return res.result?.value;
  }

  async waitFor(predicateJs, timeoutMs = 6000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const ok = await this.eval(`Boolean(${predicateJs})`);
      if (ok) return;
      await delay(40);
    }
    throw new Error(`Timed out waiting for: ${predicateJs}`);
  }

  close() {
    try { this.ws.close(); } catch {}
  }
}

async function waitForDevToolsPort(userDataDir, stderrLines, timeoutMs = 10000) {
  const portFile = join(userDataDir, 'DevToolsActivePort');
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (const line of stderrLines) {
      const m = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(line);
      if (m) return Number(m[1]);
    }
    if (existsSync(portFile)) {
      const raw = readFileSync(portFile, 'utf8').trim().split(/\r?\n/)[0];
      const port = Number(raw);
      if (Number.isInteger(port) && port > 0) return port;
    }
    await delay(50);
  }
  throw new Error('Timed out waiting for Chrome DevTools port');
}

async function recordStoryboard({ browser, pagePath, scale, quality }) {
  const profileDir = mkdtempSync(join(tmpdir(), 'am-demo-prof-'));
  const stderrLines = [];
  const proc = spawn(browser, [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`,
    `--window-size=${WIDTH},${HEIGHT}`,
    `--force-device-scale-factor=${scale}`,
    pathToFileURL(pagePath).href,
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  proc.stderr.on('data', (chunk) => {
    stderrLines.push(...String(chunk).split(/\r?\n/));
  });

  let client = null;
  try {
    const port = await waitForDevToolsPort(profileDir, stderrLines);
    let pageTarget = null;
    for (let i = 0; i < 40; i++) {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (pageTarget) break;
      await delay(50);
    }
    if (!pageTarget) throw new Error('No page target exposed by Chrome CDP');

    client = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await client.connect();
    await client.send('Page.enable');
    await client.send('Runtime.enable');
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: WIDTH,
      height: HEIGHT,
      deviceScaleFactor: scale,
      mobile: false,
    });

    await client.waitFor(`document.querySelectorAll('#listPane .conv-card').length > 0 && document.querySelectorAll('#pvMessages .msg-block').length > 0`);
    await delay(150);

    const frames = [];
    const snap = async (label, durationMs) => {
      await delay(90);
      const { data } = await client.send('Page.captureScreenshot', {
        format: 'webp',
        quality,
      });
      frames.push({ label, durationMs, webp: Buffer.from(data, 'base64') });
    };

    // Scene 1: Active workspaces view with c1 preview and unfolded assistant activity (1200ms)
    await client.eval(`document.querySelector('#pvMessages .msg-activity')?.setAttribute('open', '')`);
    await delay(120);
    await snap('scene-1-active', 1200);

    // Scene 2: Combined search input typing "Side" -> "Sidecar" with highlights (1600ms)
    await client.eval(`(() => {
      const input = document.querySelector('#searchInput');
      input.focus();
      input.value = 'Side';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await delay(260);
    await snap('scene-2-type-side', 400);

    await client.eval(`(() => {
      const input = document.querySelector('#searchInput');
      input.value = 'Sidecar';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await client.waitFor(`document.querySelectorAll('#listPane mark').length > 0`);
    await delay(120);
    await snap('scene-2-search-hit', 1200);

    // Scene 3: Preview F3 jump + auto-expand search match (1600ms)
    await client.eval(`(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F3', bubbles: true, cancelable: true }));
    })()`);
    await client.waitFor(`document.querySelector('#pvMessages mark') !== null`);
    await delay(150);
    await snap('scene-3-f3-jump', 1600);

    // Clear search cleanly before stats & archive so all items stay visible
    await client.eval(`(() => {
      const input = document.querySelector('#searchInput');
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await client.waitFor(`document.querySelectorAll('#listPane .conv-card').length >= 2`);

    // Scene 4: Statistics tab showing Usage Monitor ledger linkage (2000ms)
    await client.eval(`document.querySelector('#pvStatsTabBtn').click()`);
    await client.waitFor(`document.querySelector('#pvStatsView .telemetry-pill.is-enhanced') !== null`);
    await client.eval(`(() => {
      const viewEl = document.querySelector('#pvStatsView');
      if (viewEl) viewEl.scrollTop = 265;
    })()`);
    await delay(120);
    await snap('scene-4-stats-ledger', 2000);

    // Switch back to Messages tab before Transfer + Archive
    await client.eval(`document.querySelector('#pvContentTabBtn').click()`);
    await client.waitFor(`document.querySelector('#pvStatsView').hidden === true`);

    // Scene 4b: Transfer / continue dialog with an editable redacted handoff (1800ms)
    await client.eval(`document.querySelector('#pvMoreBtn').click()`);
    await client.waitFor(`document.querySelector('#pvMoreMenu [data-action=transfer]:enabled') !== null`);
    await client.eval(`document.querySelector('#pvMoreMenu [data-action=transfer]').click()`);
    await client.waitFor(`document.querySelector('#transferSessionDialog').open && document.querySelector('#transferPromptInput').value.length > 0`);
    await delay(200);
    await snap('scene-4b-transfer-dialog', 1800);
    await client.eval(`document.querySelector('#transferSessionCancel').click()`);
    await client.waitFor(`!document.querySelector('#transferSessionDialog').open`);
    await delay(120);

    // Scene 5: Click Archive -> Undo toast -> click Undo (1800ms)
    await client.eval(`document.querySelector('#pvMoreBtn').click(); document.querySelector('#pvMoreMenu [data-action=archive]').click()`);
    await client.waitFor(`document.querySelector('#toast.show') !== null && getComputedStyle(document.querySelector('#toastAction')).display !== 'none'`);
    await delay(120);
    await snap('scene-5-archive-toast', 950);

    await client.eval(`document.querySelector('#toastAction').click()`);
    await client.waitFor(`document.querySelector('#cnt-active').textContent === '5'`);
    await delay(150);
    await snap('scene-5-undo-restored', 850);

    // Scene 6: Tags page -> Settings + switch language to English (1800ms)
    await client.eval(`document.querySelector('#toast')?.classList.remove('show')`);
    await client.eval(`document.querySelector('#tagsBtn').click()`);
    await client.waitFor(`!document.querySelector('#tagsPane').hidden && document.querySelectorAll('#tagsGrid > *').length > 0`);
    await delay(120);
    await snap('scene-6-tags', 750);

    await client.eval(`document.querySelector('#settingsBtn').click()`);
    await client.waitFor(`!document.querySelector('#settingsPane').hidden && !document.querySelector('#languageSelect').disabled`);
    // Bring the context reminder and AI history (MCP) cards into view.
    await client.eval(`(() => {
      const pane = document.querySelector('#settingsPane');
      const card = document.querySelector('#ctxGuardHeading')?.closest('.settings-card');
      if (pane && card) pane.scrollTop = Math.max(0, card.offsetTop - pane.offsetTop - 12);
    })()`);
    await client.waitFor(`!document.querySelector('#aiHistoryStateBadge').hidden`);
    await delay(150);
    await snap('scene-6-settings-mcp', 1500);

    await client.eval(`(() => {
      const sel = document.querySelector('#languageSelect');
      sel.value = 'en';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await client.waitFor(`document.querySelector('#libraryPrefix [data-i18n=library]')?.textContent === 'Library'`);
    await client.eval(`document.querySelector('#toast')?.classList.remove('show')`);
    await delay(150);
    await snap('scene-6-settings-en', 1050);

    const { webp, canvasW, canvasH } = muxAnimatedWebp(frames);
    return { webp, frames, canvasW, canvasH };
  } finally {
    client?.close();
    try { proc.kill(); } catch {}
    await delay(120);
    rmSync(profileDir, { recursive: true, force: true });
  }
}

const browser = findBrowser();
const panelHtml = loadPanelHtml();
const version = loadPluginVersion();
const work = mkdtempSync(join(tmpdir(), 'am-demo-html-'));

try {
  const pagePath = join(work, 'demo.html');
  const html = buildHarnessHtml({
    panelHtml,
    theme: 'light',
    version,
    disableTransitions: true,
    extraBodyScript: `<script>setTimeout(() => openPreview('c1'), 350);</script>`,
  });
  writeFileSync(pagePath, html);

  const attempts = [
    { scale: 1.5, quality: 80 },
    { scale: 1.25, quality: 76 },
    { scale: 1, quality: 74 },
  ];

  let result = null;
  for (const cfg of attempts) {
    result = await recordStoryboard({ browser, pagePath, ...cfg });
    console.log(`Attempt scale=${cfg.scale} quality=${cfg.quality}: ${result.frames.length} frames, ${result.canvasW}x${result.canvasH}, ${(result.webp.length / 1024).toFixed(1)} KiB`);
    if (result.webp.length <= MAX_BYTES) break;
  }

  if (result.webp.length > MAX_BYTES) {
    throw new Error(`demo.webp exceeded 2 MiB budget (${result.webp.length} bytes)`);
  }

  writeFileSync(OUT_FILE, result.webp);
  const totalMs = result.frames.reduce((s, f) => s + f.durationMs, 0);
  console.log(`[OK] ${OUT_FILE} (${result.frames.length} frames, ${totalMs} ms loop, ${result.canvasW}x${result.canvasH}, ${statSync(OUT_FILE).size} bytes)`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
