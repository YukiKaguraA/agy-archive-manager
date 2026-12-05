import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { createHistoryMcpServer } from '../sidecars/archive_manager/history-mcp.mjs';

const manifest = new URL('../plugin.json', import.meta.url);
const serverEntry = new URL('../sidecars/archive_manager/history-mcp.mjs', import.meta.url);
const configuration = new URL('../mcp_config.json', import.meta.url);
const toolNames = ['list_tags', 'search', 'get_brief', 'read_excerpt'];

function tempHome(t) {
  const home = mkdtempSync(join(tmpdir(), 'archive-manager-history-mcp-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  return home;
}

function writePreferences(dataDir, prefs) {
  mkdirSync(dataDir, { recursive: true });
  const next = join(dataDir, 'preferences-next.tmp');
  writeFileSync(next, typeof prefs === 'string' ? prefs : JSON.stringify(prefs));
  renameSync(next, join(dataDir, 'preferences.json'));
}

function request(id, method, params) {
  return { jsonrpc: '2.0', id, method, params };
}

function lsp(message, separator = '\r\n') {
  const body = Buffer.from(JSON.stringify(message));
  return Buffer.concat([Buffer.from(`Content-Length: ${body.length}${separator}${separator}`), body]);
}

function harness(t, options = {}) {
  const input = new PassThrough();
  const output = new PassThrough();
  const messages = [];
  let pending = Buffer.alloc(0);
  output.on('data', chunk => {
    pending = Buffer.concat([pending, chunk]);
    while (pending.length) {
      const isLsp = pending.subarray(0, 15).toString() === 'Content-Length:';
      const separator = isLsp ? '\r\n\r\n' : '\n';
      const end = pending.indexOf(separator);
      if (end < 0) return;
      let bodyStart = 0;
      let bodyEnd = end;
      let frameEnd = end + 1;
      if (isLsp) {
        const length = Number(pending.subarray(15, end).toString());
        bodyStart = end + separator.length;
        bodyEnd = bodyStart + length;
        frameEnd = bodyEnd;
        if (pending.length < frameEnd) return;
      }
      messages.push({ mode: isLsp ? 'lsp' : 'line', body: JSON.parse(pending.subarray(bodyStart, bodyEnd).toString()) });
      pending = pending.subarray(frameEnd);
    }
  });
  const server = createHistoryMcpServer({
    input, output, dataDir: tempHome(t), env: {}, pollIntervalMs: 50, watchDebounceMs: 15, ...options,
  });
  t.after(() => server.close());
  return {
    input, messages, server,
    send(body) {
      input.write(`${JSON.stringify(body)}\n`);
    },
    async take(predicate, timeoutMs = 2000) {
      const deadline = Date.now() + timeoutMs;
      do {
        const index = messages.findIndex(predicate);
        if (index >= 0) return messages.splice(index, 1)[0];
        await delay(10);
      } while (Date.now() < deadline);
      assert.fail('MCP response did not arrive');
    },
  };
}

test('official plugin MCP config loads the stdio sidecar with the plugin data env', () => {
  const { mcpServers } = JSON.parse(readFileSync(configuration, 'utf8'));
  assert.equal(Object.hasOwn(mcpServers, 'archive-manager-history'), false);
  assert.deepEqual(mcpServers.history, {
    command: 'node',
    args: ['${PLUGIN_ROOT}/sidecars/archive_manager/history-mcp.mjs'],
    env: { ARCHIVE_MANAGER_PLUGIN_DATA: '${PLUGIN_DATA}' },
  });
});

test('initialize, ping and notifications support NDJSON and fragmented UTF-8 LSP with LF separators', async t => {
  const client = harness(t);
  client.send(request(1, 'initialize', { protocolVersion: '2024-11-05' }));
  const hello = await client.take(frame => frame.body.id === 1);
  assert.deepEqual(hello, {
    mode: 'line',
    body: {
      jsonrpc: '2.0',
      id: 1,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: { listChanged: true } },
        serverInfo: { name: 'history', version: JSON.parse(readFileSync(manifest, 'utf8')).version },
      },
    },
  });
  client.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  const frame = lsp(request('字节', 'ping'), '\n');
  client.input.write(frame.subarray(0, 5));
  client.input.write(frame.subarray(5, frame.length - 4));
  client.input.write(frame.subarray(frame.length - 4));
  assert.deepEqual(await client.take(item => item.body.id === '字节'), {
    mode: 'lsp', body: { jsonrpc: '2.0', id: '字节', result: {} },
  });
  client.send(request(3, 'ping'));
  assert.equal((await client.take(item => item.body.id === 3)).mode, 'line');
  assert.deepEqual(client.messages, []);
});

test('throws away oversized bodies and lines before parsing valid subsequent frames', async t => {
  const client = harness(t);
  const oversized = 4 * 1024 * 1024 + 1;
  client.input.write(`Content-Length: ${oversized}\r\n\r\n`);
  client.input.write(Buffer.alloc(oversized - 1, 'x'));
  client.input.write(Buffer.concat([Buffer.from('x'), lsp(request(1, 'ping'))]));
  assert.deepEqual((await client.take(item => item.body.id === 1)).body.result, {});

  client.input.write(Buffer.alloc(oversized, 'x'));
  client.input.write(`\n${JSON.stringify(request(2, 'ping'))}\n`);
  assert.deepEqual((await client.take(item => item.body.id === 2)).body.result, {});
});

test('rejects an unsafe Content-Length and closes the input', async t => {
  const client = harness(t);
  client.input.write('Content-Length: 9007199254740992\r\n\r\n');
  const { body } = await client.take(item => item.body.error?.code === -32700);
  assert.equal(body.id, null);
  assert.equal(client.input.listenerCount('data'), 0);
});

test('tools/list publishes four read-only tools and tool calls use the latest archived policy', async t => {
  const dataDir = tempHome(t);
  const calls = [];
  const client = harness(t, {
    dataDir,
    loadQueries: async () => ({
      searchHistory(args, deps) {
        calls.push([args, deps.dataDir, deps.includeArchived]);
        return { items: [], metadataSource: 'fixture' };
      },
    }),
  });
  writePreferences(dataDir, { aiHistoryIncludeArchived: false });
  client.send(request(1, 'tools/list'));
  const { tools } = (await client.take(item => item.body.id === 1)).body.result;
  assert.deepEqual(tools.map(tool => tool.name), toolNames);
  for (const tool of tools) {
    assert.match(`mcp_-1870732469773246571_history_${tool.name}`, /^[a-zA-Z0-9_-]{1,64}$/);
    assert.deepEqual(tool.annotations, {
      readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false,
    });
    assert.equal(tool.inputSchema.type, 'object');
  }
  assert.deepEqual(tools[2].inputSchema.required, ['conversationId']);

  const args = { query: '历史搜索', includeArchived: true };
  client.send(request(2, 'tools/call', { name: 'search', arguments: args }));
  const { content } = (await client.take(item => item.body.id === 2)).body.result;
  assert.deepEqual(JSON.parse(content[0].text), { items: [], metadataSource: 'fixture' });
  assert.deepEqual(calls, [[args, dataDir, false]]);

  client.send(request(3, 'tools/call', { name: 'get_brief', arguments: {} }));
  assert.equal((await client.take(item => item.body.id === 3)).body.result.isError, true);
  assert.equal(calls.length, 1);
});

test('atomic preferences replacement notifies the client and rejects stale calls before query import', async t => {
  const dataDir = tempHome(t);
  let loads = 0;
  const client = harness(t, {
    dataDir,
    loadQueries() {
      loads++;
      throw new Error('query module accessed while disabled');
    },
  });
  client.input.write(lsp(request(1, 'initialize', { protocolVersion: '2025-03-26' })));
  await client.take(item => item.body.id === 1);
  client.input.write(lsp({ jsonrpc: '2.0', method: 'notifications/initialized' }));
  writePreferences(dataDir, { aiHistoryMcpEnabled: false });

  const change = await client.take(item => item.body.method === 'notifications/tools/list_changed');
  assert.equal(change.mode, 'lsp');
  client.send(request(2, 'tools/list'));
  assert.deepEqual((await client.take(item => item.body.id === 2)).body.result, { tools: [] });
  client.send(request(3, 'tools/call', { name: 'list_tags' }));
  const stale = (await client.take(item => item.body.id === 3)).body.result;
  assert.equal(stale.isError, true);
  assert.match(stale.content[0].text, /disabled/i);

  writePreferences(dataDir, { aiHistoryMcpEnabled: true });
  assert.equal((await client.take(item => item.body.method === 'notifications/tools/list_changed')).mode, 'line');
  assert.equal(loads, 0);
});

test('fallback notices preferences created after startup and fails closed if they then disappear', async t => {
  const dataDir = join(tempHome(t), 'sidecar-data');
  const client = harness(t, { dataDir });
  client.send(request(1, 'tools/list'));
  assert.equal((await client.take(item => item.body.id === 1)).body.result.tools.length, 4);

  writePreferences(dataDir, { aiHistoryMcpEnabled: false });
  await client.take(item => item.body.method === 'notifications/tools/list_changed');
  rmSync(join(dataDir, 'preferences.json'));
  client.send(request(2, 'tools/list'));
  assert.deepEqual((await client.take(item => item.body.id === 2)).body.result, { tools: [] });
});

test('malformed prefs and invalid policy values fail closed', async t => {
  const dataDir = tempHome(t);
  const client = harness(t, { dataDir });
  writePreferences(dataDir, '{');
  client.send(request(1, 'tools/list'));
  assert.deepEqual((await client.take(item => item.body.id === 1)).body.result, { tools: [] });
  writePreferences(dataDir, { aiHistoryMcpEnabled: 'false' });
  client.send(request(2, 'tools/list'));
  assert.deepEqual((await client.take(item => item.body.id === 2)).body.result, { tools: [] });
  writePreferences(dataDir, { aiHistoryIncludeArchived: 'false' });
  client.send(request(3, 'tools/list'));
  assert.deepEqual((await client.take(item => item.body.id === 3)).body.result, { tools: [] });
});

for (const [name, settings] of [
  ['disabled', { aiHistoryMcpEnabled: false }],
  ['archive access disabled', { aiHistoryIncludeArchived: false }],
]) {
  test(`withholds in-flight result when ${name}`, async t => {
    const dataDir = tempHome(t);
    const started = Promise.withResolvers();
    const finished = Promise.withResolvers();
    const client = harness(t, {
      dataDir,
      loadQueries: async () => ({
        listHistoryTagsAndWorkspaces() {
          started.resolve();
          return finished.promise;
        },
      }),
    });
    client.send(request(1, 'tools/call', { name: 'list_tags' }));
    await started.promise;
    writePreferences(dataDir, settings);
    finished.resolve({ secret: 'private fixture' });
    const response = (await client.take(item => item.body.id === 1)).body.result;
    assert.equal(response.isError, true);
    assert.doesNotMatch(JSON.stringify(response), /private fixture/);
  });
}

test('closing the transport drops a pending result and detaches input', async t => {
  const started = Promise.withResolvers();
  const finished = Promise.withResolvers();
  const client = harness(t, {
    loadQueries: async () => ({
      listHistoryTagsAndWorkspaces() {
        started.resolve();
        return finished.promise;
      },
    }),
  });
  client.send(request(1, 'tools/call', { name: 'list_tags' }));
  await started.promise;
  client.server.close();
  finished.resolve({ secret: 'private fixture' });
  await delay(60);
  assert.deepEqual(client.messages, []);
  assert.equal(client.input.listenerCount('data'), 0);
});

test('real stdio child uses sidecar preferences instead of separate plugin data and exits cleanly on EOF', async t => {
  const home = tempHome(t);
  const agyDir = join(home, '.gemini', 'antigravity');
  const pluginData = join(agyDir, 'plugin_data', 'archive-manager');
  const sidecarData = join(agyDir, 'sidecar_data', 'archive-manager', 'archive_manager', 'data');
  writePreferences(pluginData, { aiHistoryMcpEnabled: true });
  writePreferences(sidecarData, { aiHistoryMcpEnabled: false });
  const child = spawn(process.execPath, [fileURLToPath(serverEntry)], {
    cwd: dirname(fileURLToPath(manifest)),
    env: {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      ARCHIVE_MANAGER_DATA_DIR: '',
      ANTIGRAVITY_EXECUTABLE_DATA_DIR: '',
      ARCHIVE_MANAGER_PLUGIN_DATA: '${PLUGIN_DATA}',
      PLUGIN_DATA: pluginData,
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  t.after(() => { if (child.exitCode === null) child.kill(); });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  const exited = once(child, 'close', { signal: AbortSignal.timeout(4000) });
  child.stdin.end([
    request(1, 'initialize', { protocolVersion: '2025-03-26' }),
    request(2, 'tools/list'),
    request(3, 'tools/call', { name: 'list_tags' }),
  ].map(message => JSON.stringify(message)).join('\n') + '\n');
  assert.deepEqual(await exited, [0, null]);
  const responses = stdout.trimEnd().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(responses.map(response => response.id), [1, 2, 3]);
  assert.deepEqual(responses[1].result, { tools: [] });
  assert.equal(responses[2].result.isError, true);
  assert.equal(stderr, '');
});

test('a queued query is never invoked after settings change while the module is loading', { timeout: 3000 }, async t => {
  const dataDir = tempHome(t);
  const loading = Promise.withResolvers();
  const loaded = Promise.withResolvers();
  let calls = 0;
  const client = harness(t, {
    dataDir,
    loadQueries() {
      loading.resolve();
      return loaded.promise;
    },
  });
  client.send(request(1, 'tools/call', { name: 'list_tags' }));
  await loading.promise;
  writePreferences(dataDir, { aiHistoryMcpEnabled: false });
  loaded.resolve({ listHistoryTagsAndWorkspaces() { calls++; return {}; } });
  const response = (await client.take(item => item.body.id === 1)).body.result;
  assert.equal(response.isError, true);
  assert.equal(calls, 0);
});

test('a batch delayed by a query refreshes its tool list before emitting the disabled response', { timeout: 3000 }, async t => {
  const dataDir = tempHome(t);
  const started = Promise.withResolvers();
  const finished = Promise.withResolvers();
  const client = harness(t, {
    dataDir,
    loadQueries: async () => ({
      listHistoryTagsAndWorkspaces() {
        started.resolve();
        return finished.promise;
      },
    }),
  });
  client.send([
    request(1, 'tools/list'),
    request(2, 'tools/call', { name: 'list_tags' }),
  ]);
  await started.promise;
  writePreferences(dataDir, { aiHistoryMcpEnabled: false });
  finished.resolve({ sensitive: 'private fixture' });
  const { body: batch } = await client.take(item => Array.isArray(item.body));
  assert.deepEqual(batch[0].result, { tools: [] });
  assert.equal(batch[1].result.isError, true);
  assert.doesNotMatch(JSON.stringify(batch), /private fixture/);
});

test('real stdio tools/call searches an isolated SQLite catalog and honors a live disable', { timeout: 5000 }, async t => {
  const home = tempHome(t);
  const agyDir = join(home, '.gemini', 'antigravity-ide');
  const pluginData = join(agyDir, 'plugin_data', 'archive-manager');
  mkdirSync(pluginData, { recursive: true });
  const dataDir = join(agyDir, 'sidecar_data', 'archive-manager', 'archive_manager', 'data');
  writePreferences(dataDir, {});
  const dbPath = join(agyDir, 'conversation_summaries.db');
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(`CREATE TABLE conversation_summaries (
      conversation_id TEXT PRIMARY KEY, title TEXT, parent_conversation_id TEXT, nesting_depth INTEGER
    );
    INSERT INTO conversation_summaries VALUES ('fixture-chat', '历史侧车验收', '', 0);`);
  } finally {
    db.close();
  }
  const child = spawn(process.execPath, [fileURLToPath(serverEntry)], {
    env: {
      ...process.env, HOME: home, USERPROFILE: home, ANTIGRAVITY_LS_ADDRESS: '', ANTIGRAVITY_CSRF_TOKEN: '',
      ARCHIVE_MANAGER_DATA_DIR: '${PLUGIN_DATA}', ANTIGRAVITY_EXECUTABLE_DATA_DIR: '',
      ARCHIVE_MANAGER_PLUGIN_DATA: pluginData, PLUGIN_DATA: '',
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  t.after(() => { if (child.exitCode === null) child.kill(); });
  const exited = once(child, 'close');
  child.stderr.resume();
  const replies = new Map();
  let pending = '';
  child.stdout.setEncoding('utf8').on('data', chunk => {
    pending += chunk;
    const lines = pending.split('\n');
    pending = lines.pop();
    for (const line of lines) {
      const reply = JSON.parse(line);
      replies.set(reply.id ?? reply.method, reply);
    }
  });
  async function waitForReply(key) {
    for (let attempts = 0; attempts < 300 && !replies.has(key); attempts++) await delay(10);
    assert.ok(replies.has(key), 'isolated stdio child did not reply');
    return replies.get(key);
  }
  function send(message) {
    child.stdin.write(`${JSON.stringify(message)}\n`);
  }
  send(request(1, 'initialize', { protocolVersion: '2025-03-26' }));
  await waitForReply(1);
  send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  const call = { name: 'search', arguments: { query: '历史侧车验收' } };
  send(request(2, 'tools/call', call));
  const { result } = await waitForReply(2);
  const search = JSON.parse(result.content[0].text);
  assert.equal(search.metadataSource, 'sqlite-fallback');
  assert.deepEqual(search.items.map(item => item.id), ['fixture-chat']);
  renameSync(dbPath, `${dbPath}.moved`);

  writePreferences(dataDir, { aiHistoryMcpEnabled: false });
  send(request(3, 'tools/call', call));
  send(request(4, 'tools/list'));
  assert.equal((await waitForReply(3)).result.isError, true);
  assert.deepEqual((await waitForReply(4)).result, { tools: [] });
  await waitForReply('notifications/tools/list_changed');
  child.stdin.end();
  assert.deepEqual(await exited, [0, null]);
  assert.equal(pending, '');
});
