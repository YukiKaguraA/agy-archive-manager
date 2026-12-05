import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readSync, watch } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER_NAME = 'archive-manager-history';
const { version: serverVersion } = JSON.parse(readFileSync(new URL('../../plugin.json', import.meta.url), 'utf8'));
const DEFAULT_PROTOCOL = '2025-03-26';
const SUPPORTED_PROTOCOLS = new Set(['2024-11-05', DEFAULT_PROTOCOL, '2025-06-18', '2025-11-25']);
const MAX_FRAME_BYTES = 4 * 1024 * 1024;
const MAX_HEADER_BYTES = 8 * 1024;
const MAX_PREFERENCES_BYTES = 1024 * 1024;
const PREFERENCES_FILE = 'preferences.json';
const READ_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
const DISABLED_TEXT = 'archive-manager AI history MCP is disabled in settings (v2.4.3 compatibility mode).';

const annotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};
const boolean = { type: 'boolean' };
const integer = { type: 'integer' };
const queryString = { type: 'string' };
const conversationId = { type: 'string', minLength: 1 };

const TOOLS = [
  {
    tool: {
      name: 'archive_list_tags',
      description: 'List tags and workspaces in visible Antigravity chat history with session counts.',
      inputSchema: {
        type: 'object',
        properties: { includeEmpty: boolean },
        additionalProperties: false,
      },
    },
    handler: 'listHistoryTagsAndWorkspaces',
  },
  {
    tool: {
      name: 'archive_search_history',
      description: 'Search visible Antigravity chats by keyword, tag, workspace or recency. Returns metadata and short matching snippets.',
      inputSchema: {
        type: 'object',
        properties: {
          query: queryString, tag: queryString, workspace: queryString, includeArchived: boolean, days: integer, limit: integer,
        },
        additionalProperties: false,
      },
    },
    handler: 'searchHistory',
  },
  {
    tool: {
      name: 'archive_get_brief',
      description: 'Get a redacted summary of a visible Antigravity chat, optionally ending at a specified step index.',
      inputSchema: {
        type: 'object',
        properties: { conversationId, upToStepIndex: integer },
        required: ['conversationId'],
        additionalProperties: false,
      },
    },
    handler: 'getSessionBrief',
  },
  {
    tool: {
      name: 'archive_read_excerpt',
      description: 'Read a bounded redacted excerpt from a visible Antigravity chat by keyword or one-based turn range.',
      inputSchema: {
        type: 'object',
        properties: { conversationId, query: queryString, fromTurn: integer, toTurn: integer, maxChars: integer },
        required: ['conversationId'],
        additionalProperties: false,
      },
    },
    handler: 'readSessionExcerpt',
  },
];
const definitions = new Map(TOOLS.map(entry => [entry.tool.name, entry]));
const toolList = TOOLS.map(({ tool }) => ({ ...tool, annotations }));

function usablePath(value) {
  return typeof value === 'string' && !value.includes('${') ? value : '';
}

function resolveHostDir(env, home) {
  const pluginData = usablePath(env.ARCHIVE_MANAGER_PLUGIN_DATA) || usablePath(env.PLUGIN_DATA);
  const pluginDataParent = dirname(pluginData);
  // PLUGIN_DATA is separate from the panel's executable data. Only use its host root.
  return isAbsolute(pluginData) && basename(pluginData) === 'archive-manager' &&
    basename(pluginDataParent) === 'plugin_data'
    ? dirname(pluginDataParent)
    : join(home, '.gemini', 'antigravity');
}

function resolvePreferencesDir(env, agyDir) {
  return usablePath(env.ARCHIVE_MANAGER_DATA_DIR) || usablePath(env.ANTIGRAVITY_EXECUTABLE_DATA_DIR) ||
    join(agyDir, 'sidecar_data', 'archive-manager', 'archive_manager', 'data');
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function fileRevision(stat) {
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
}

function createPolicyReader(file) {
  let seenPreferences = false;

  function revision() {
    try {
      return fileRevision(lstatSync(file, { bigint: true }));
    } catch (error) {
      return error.code === 'ENOENT' ? null : 'unavailable';
    }
  }

  function read() {
    let stamp = null;
    let fd;
    let enabled = false;
    let includeArchived = false;
    try {
      const stat = lstatSync(file, { bigint: true });
      seenPreferences = true;
      stamp = fileRevision(stat);
      if (!stat.isFile() || stat.size > MAX_PREFERENCES_BYTES) return { enabled, includeArchived, stamp };
      fd = openSync(file, READ_FLAGS);
      const opened = fstatSync(fd, { bigint: true });
      if (!opened.isFile() || fileRevision(opened) !== stamp) return { enabled, includeArchived, stamp };

      const bytes = Buffer.alloc(Number(opened.size) + 1);
      const length = readSync(fd, bytes, 0, bytes.length, 0);
      if (length !== Number(opened.size) || fileRevision(fstatSync(fd, { bigint: true })) !== stamp || revision() !== stamp) {
        return { enabled, includeArchived, stamp };
      }
      const prefs = JSON.parse(bytes.subarray(0, length).toString('utf8'));
      if (isRecord(prefs) && ['aiHistoryMcpEnabled', 'aiHistoryIncludeArchived'].every(field =>
        !Object.hasOwn(prefs, field) || typeof prefs[field] === 'boolean')) {
        enabled = prefs.aiHistoryMcpEnabled !== false;
        includeArchived = prefs.aiHistoryIncludeArchived !== false;
      }
    } catch (error) {
      if (error.code === 'ENOENT') {
        enabled = !seenPreferences;
        includeArchived = !seenPreferences;
      } else if (stamp === null) {
        stamp = 'unavailable';
      }
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
    return { enabled, includeArchived, stamp };
  }

  return { read, revision };
}

function createFrameReader(dispatch, parseError, close) {
  let buffer = Buffer.alloc(0);
  let used = 0;
  let lineOverflow = false;
  let headerBytes = 0;
  let bodySize = null;
  let remainingBody = null;
  let discardBody = false;
  const utf8 = new TextDecoder('utf-8', { fatal: true });

  function append(bytes) {
    const needed = used + bytes.length;
    if (needed > buffer.length) {
      const next = Buffer.alloc(Math.min(MAX_FRAME_BYTES, Math.max(needed, buffer.length * 2, 1024)));
      buffer.copy(next, 0, 0, used);
      buffer = next;
    }
    bytes.copy(buffer, used);
    used = needed;
  }

  function parse(mode, length) {
    let message;
    try {
      const text = utf8.decode(buffer.subarray(0, length));
      if (mode === 'line' && !text.trim()) return;
      message = JSON.parse(text);
    } catch {
      parseError(mode);
      return;
    }
    dispatch(message, mode);
  }

  function finishBody() {
    if (!discardBody) parse('lsp', used);
    used = 0;
    remainingBody = null;
    bodySize = null;
    headerBytes = 0;
    discardBody = false;
  }

  function finishLine() {
    const length = used - Number(buffer[used - 1] === 0x0d);
    const startsHeader = buffer.subarray(0, Math.min(length, 15)).toString('latin1').toLowerCase() === 'content-length:';
    if (bodySize !== null) {
      headerBytes += used + 1;
      discardBody ||= lineOverflow || headerBytes > MAX_HEADER_BYTES || startsHeader;
      if (!lineOverflow && length === 0) {
        remainingBody = bodySize;
        used = 0;
        if (remainingBody === 0) finishBody();
      }
    } else if (startsHeader) {
      const size = !lineOverflow && used <= MAX_HEADER_BYTES &&
        /^Content-Length:[ \t]*(\d+)[ \t]*$/i.exec(buffer.subarray(0, length).toString('latin1'));
      const value = size ? Number(size[1]) : 0;
      if (!Number.isSafeInteger(value)) {
        parseError('lsp');
        close();
        return false;
      }
      bodySize = value;
      discardBody = !size || bodySize > MAX_FRAME_BYTES;
      headerBytes = used + 1;
    } else if (!lineOverflow) {
      parse('line', length);
    }
    used = 0;
    lineOverflow = false;
  }

  return function read(chunk) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    let offset = 0;
    while (offset < bytes.length) {
      if (remainingBody !== null) {
        const count = Math.min(remainingBody, bytes.length - offset);
        if (!discardBody) append(bytes.subarray(offset, offset + count));
        remainingBody -= count;
        offset += count;
        if (remainingBody === 0) finishBody();
        continue;
      }

      const newline = bytes.indexOf(0x0a, offset);
      const end = newline === -1 ? bytes.length : newline;
      const limit = bodySize === null ? MAX_FRAME_BYTES : MAX_HEADER_BYTES;
      if (!lineOverflow) {
        const count = Math.min(limit - used, end - offset);
        append(bytes.subarray(offset, offset + count));
        lineOverflow = count !== end - offset;
      }
      offset = end + Number(newline !== -1);
      if (newline !== -1 && finishLine() === false) return;
    }
  };
}

function rpcResult(id, result) {
  return { jsonrpc: '2.0', id, result };
}

function rpcError(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

function toolError(text) {
  return { isError: true, content: [{ type: 'text', text }] };
}

function validArgs(args, schema) {
  if (!isRecord(args) || schema.required?.some(key => !Object.hasOwn(args, key))) return false;
  return Object.entries(args).every(([key, value]) => {
    if (!Object.hasOwn(schema.properties, key)) return false;
    const property = schema.properties[key];
    if (property.type === 'integer') return Number.isSafeInteger(value);
    if (typeof value !== property.type) return false;
    return !property.minLength || value.trim().length >= property.minLength;
  });
}

export function createHistoryMcpServer({
  input,
  output,
  env = process.env,
  home = homedir(),
  agyDir = resolveHostDir(env, home),
  dataDir = resolvePreferencesDir(env, agyDir),
  loadQueries = () => import('./history-query.mjs'),
  queryDeps = {},
  pollIntervalMs = 1000,
  watchDebounceMs = 200,
  onClose,
} = {}) {
  const policy = createPolicyReader(join(dataDir, PREFERENCES_FILE));
  let latestPolicy = policy.read();
  let closed = false;
  let mode = 'line';
  let clientReady = false;
  let watcher;
  let queuedRefresh;
  let queryModule;

  function send(message, replyMode = mode) {
    if (closed) return;
    const body = JSON.stringify(message);
    output.write(replyMode === 'lsp' ? `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}` : `${body}\n`);
  }

  function refreshPolicy() {
    const previous = latestPolicy;
    latestPolicy = policy.read();
    if (clientReady && previous.enabled !== latestPolicy.enabled) {
      send({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' });
    }
  }

  function watchPreferencesDir() {
    if (watcher) return;
    try {
      watcher = watch(dataDir, { persistent: false }, (_event, filename) => {
        if (filename && filename !== PREFERENCES_FILE) return;
        clearTimeout(queuedRefresh);
        queuedRefresh = setTimeout(refreshPolicy, watchDebounceMs).unref();
      });
      watcher.on('error', () => {
        watcher?.close();
        watcher = undefined;
      });
    } catch {
      // The sidecar creates its data directory lazily. The stat poll retries.
    }
  }

  function restriction(started) {
    const current = policy.read();
    if (!current.enabled) return toolError(DISABLED_TEXT);
    if (current.stamp !== started.stamp || current.includeArchived !== started.includeArchived) {
      return toolError('Archive Manager history settings changed during this request. Retry with the updated settings.');
    }
    return null;
  }

  async function runQuery(id, handler, args, started) {
    let result;
    try {
      queryModule ??= loadQueries();
      const queries = await queryModule;
      if (closed) return null;
      const denied = restriction(started);
      if (denied) return rpcResult(id, denied);
      const value = await queries[handler](args, { env, home, agyDir, ...queryDeps, dataDir, includeArchived: started.includeArchived });
      if (closed) return null;
      result = { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] };
    } catch {
      result = toolError('Unable to query visible Archive Manager history.');
    }
    // Batch replies can wait for other calls. Recheck again immediately before output.
    return () => rpcResult(id, restriction(started) || result);
  }

  function dispatch(message) {
    if (!isRecord(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      return rpcError(null, -32600, 'Invalid Request');
    }
    const { id, method, params } = message;
    if (!Object.hasOwn(message, 'id')) {
      if (method === 'notifications/initialized') {
        clientReady = true;
        refreshPolicy();
      }
      return null;
    }
    if (id !== null && typeof id !== 'string' && !Number.isFinite(id)) return rpcError(null, -32600, 'Invalid Request');

    switch (method) {
      case 'initialize':
        return rpcResult(id, {
          protocolVersion: SUPPORTED_PROTOCOLS.has(params?.protocolVersion) ? params.protocolVersion : DEFAULT_PROTOCOL,
          capabilities: { tools: { listChanged: true } },
          serverInfo: { name: SERVER_NAME, version: serverVersion },
        });
      case 'ping':
        return rpcResult(id, {});
      case 'tools/list':
        clientReady = true;
        return () => rpcResult(id, { tools: policy.read().enabled ? toolList : [] });
      case 'tools/call': {
        clientReady = true;
        const started = policy.read();
        if (!started.enabled) return rpcResult(id, toolError(DISABLED_TEXT));
        const definition = definitions.get(params?.name);
        if (!definition) return rpcResult(id, toolError('Unknown Archive Manager history tool.'));
        const args = params.arguments === undefined ? {} : params.arguments;
        if (!validArgs(args, definition.tool.inputSchema)) return rpcResult(id, toolError('Invalid tool arguments.'));
        return runQuery(id, definition.handler, args, started);
      }
      default:
        return rpcError(id, -32601, 'Method not found');
    }
  }

  function dispatchFrame(message, frameMode) {
    if (closed) return;
    mode = frameMode;
    const batch = Array.isArray(message);
    if (batch && !message.length) return send(rpcError(null, -32600, 'Invalid Request'), frameMode);
    const responses = batch ? message.map(dispatch) : [dispatch(message)];

    function sendResponses(results) {
      if (closed) return;
      const replies = results.filter(Boolean).map(response => typeof response === 'function' ? response() : response);
      if (replies.length) send(batch ? replies : replies[0], frameMode);
    }

    if (responses.some(response => response instanceof Promise)) {
      void Promise.all(responses).then(sendResponses);
    } else {
      sendResponses(responses);
    }
  }

  const frameReader = createFrameReader(dispatchFrame, frameMode => send(rpcError(null, -32700, 'Parse error'), frameMode), close);

  function close() {
    if (closed) return;
    closed = true;
    clearInterval(poll);
    clearTimeout(queuedRefresh);
    watcher?.close();
    input.off('data', frameReader);
    input.off('end', close);
    input.off('close', close);
    input.off('error', close);
    output.off('error', close);
    onClose?.();
  }

  watchPreferencesDir();
  const poll = setInterval(() => {
    watchPreferencesDir();
    if (policy.revision() !== latestPolicy.stamp) refreshPolicy();
  }, pollIntervalMs).unref();
  input.once('end', close);
  input.once('close', close);
  input.once('error', close);
  output.once('error', close);
  input.on('data', frameReader);

  return { close };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.once('error', () => process.exit(0));
  const server = createHistoryMcpServer({
    input: process.stdin,
    output: process.stdout,
    onClose: () => process.stdout.write('', () => process.exit(0)),
  });
  process.once('SIGINT', server.close);
  process.once('SIGTERM', server.close);
}
