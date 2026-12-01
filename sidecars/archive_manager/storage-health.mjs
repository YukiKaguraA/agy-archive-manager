import { execFile } from 'node:child_process';
import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { isSafeConversationId } from './conversation-stats.mjs';
import { redactSensitiveText } from './session-handoff.mjs';

const MIB = 1024 ** 2;
const WARN_TOTAL_MB = 1536;
const WARN_SUBAGENT_MB = 512;
const WARN_LS_MEMORY_MB = 4096;
const CONCURRENCY = 16;
const runCommand = promisify(execFile);
const SQLITE_NAME = 'conversation_summaries.db';

export function parseWindowsTasklistMemoryCsv(csvText) {
  let sum = 0;
  for (const line of String(csvText).split(/\r?\n/)) {
    const columns = [...line.matchAll(/"((?:[^"]|"")*)"/g)].map(match => match[1]);
    if (!/^language_server[^"\\/]*\.exe$/i.test(columns[0] ?? '')) continue;
    const amount = (columns[4] ?? '').match(/^\s*([\d, .\u00a0\u202f]+)\s*[kK]/u);
    if (amount) sum += Number(amount[1].replace(/\D/g, ''));
  }
  return sum / 1024;
}

export function parsePosixPsRss(psText) {
  let sum = 0;
  for (const line of String(psText).split(/\r?\n/)) {
    const parsed = line.match(/^\s*\d+\s+(\d+)\s+(\S+)/u);
    if (parsed && /(?:^|\/)language_server[^/\s]*$/i.test(parsed[2])) sum += Number(parsed[1]);
  }
  return sum / 1024;
}

export async function readLanguageServerMemory(exec = runCommand) {
  const windows = process.platform === 'win32';
  const { stdout } = await exec(windows ? 'tasklist' : 'ps',
    windows ? ['/FO', 'CSV', '/NH'] : ['-eo', 'pid=,rss=,comm=,args='],
    { timeout: 3500, windowsHide: true, maxBuffer: 4 * MIB });
  return windows ? parseWindowsTasklistMemoryCsv(stdout) : parsePosixPsRss(stdout);
}

async function forBatch(items, processItem) {
  for (let index = 0; index < items.length; index += CONCURRENCY) {
    await Promise.all(items.slice(index, index + CONCURRENCY).map(processItem));
  }
}

export function createStorageHealthScanner({ agyDir, getProcessMemory = readLanguageServerMemory }) {
  const cache = new Map();
  const pending = new Map();

  async function collect(nativeConversations) {
    const rows = new Map();
    let incomplete = false;
    function noteError(err) {
      if (err?.code !== 'ENOENT') incomplete = true;
    }
    function row(id) {
      if (!rows.has(id)) rows.set(id, {
        id, dbBytes: 0, walBytes: 0, brainBytes: 0, annotationsBytes: 0,
        fileCount: 0, lastFileActivityMs: 0, hasLogsDir: false,
      });
      return rows.get(id);
    }
    async function stat(path) {
      try {
        const info = await lstat(path);
        return info.isSymbolicLink() ? null : info;
      } catch (err) {
        noteError(err);
        return null;
      }
    }
    async function names(dir) {
      try { return await readdir(dir); }
      catch (err) { noteError(err); return []; }
    }
    async function safeNames(dir) {
      return (await stat(dir))?.isDirectory() ? names(dir) : [];
    }
    function add(entry, field, info, activity = true) {
      entry[field] += info.size;
      entry.fileCount++;
      if (activity) entry.lastFileActivityMs = Math.max(entry.lastFileActivityMs, info.mtimeMs);
    }
    async function scanTree(dir, entry) {
      const folders = [dir];
      while (folders.length) {
        const folder = folders.pop();
        for (const name of await safeNames(folder)) {
          const path = join(folder, name);
          const info = await stat(path);
          if (info?.isDirectory()) folders.push(path);
          if (info?.isFile()) add(entry, 'brainBytes', info);
        }
      }
    }
    async function scanBrain(dir, id) {
      const brain = join(dir, id);
      if (!isSafeConversationId(id) || !(await stat(brain))?.isDirectory()) return;
      const entry = row(id);
      for (const name of await names(brain)) {
        const path = join(brain, name);
        const info = await stat(path);
        if (info?.isFile()) add(entry, 'brainBytes', info);
        if (!info?.isDirectory()) continue;
        if (name === 'scratch' || name === '.user_uploaded') await scanTree(path, entry);
        if (name === '.system_generated') {
          const logs = join(path, 'logs');
          entry.hasLogsDir = Boolean((await stat(logs))?.isDirectory());
          if (entry.hasLogsDir) await scanTree(logs, entry);
        }
      }
    }
    async function findIndexedSubagents() {
      const path = join(agyDir, SQLITE_NAME);
      if (!(await stat(path))?.isFile()) return new Set();
      let db;
      try {
        db = new DatabaseSync(path, { readOnly: true });
        const columns = new Set(db.prepare('PRAGMA table_info(conversation_summaries)').all().map(column => column.name));
        const predicates = [];
        if (columns.has('parent_conversation_id')) predicates.push("trim(parent_conversation_id) <> ''");
        if (columns.has('nesting_depth')) predicates.push('nesting_depth > 0');
        if (!columns.has('conversation_id') || !predicates.length) return new Set();
        return new Set(db.prepare('SELECT conversation_id FROM conversation_summaries WHERE ' + predicates.join(' OR '))
          .all().map(record => record.conversation_id));
      } catch {
        incomplete = true;
        return new Set();
      } finally {
        db?.close();
      }
    }

    let subagents = new Set();
    if ((await stat(agyDir))?.isDirectory()) {
      const conversations = join(agyDir, 'conversations');
      await forBatch(await safeNames(conversations), async name => {
        const match = name.match(/^([A-Za-z0-9_-]{1,128})\.(db|db-wal|db-shm|pb)$/u);
        if (!match || !isSafeConversationId(match[1])) return;
        const info = await stat(join(conversations, name));
        if (!info?.isFile()) return;
        const [, id, suffix] = match;
        const wal = suffix === 'db-shm' || suffix === 'db-wal';
        add(row(id), wal ? 'walBytes' : 'dbBytes', info, suffix !== 'db-shm' && !(wal && info.size === 0));
      });
      const brain = join(agyDir, 'brain');
      await forBatch(await safeNames(brain), id => scanBrain(brain, id));
      const annotations = join(agyDir, 'annotations');
      await forBatch(await safeNames(annotations), async name => {
        const id = name.slice(0, -6);
        if (!name.endsWith('.pbtxt') || !isSafeConversationId(id)) return;
        const info = await stat(join(annotations, name));
        if (info?.isFile()) add(row(id), 'annotationsBytes', info);
      });
      subagents = await findIndexedSubagents();
    }

    const native = new Map(nativeConversations.map(item => [item.id, item]));
    const categories = Object.fromEntries(['main', 'trashed', 'subagent', 'orphan'].map(kind => [kind, { count: 0, bytes: 0 }]));
    let conversationsBytes = 0;
    let walBytes = 0;
    let brainBytes = 0;
    let annotationsBytes = 0;
    const totals = [];
    for (const entry of rows.values()) {
      const item = native.get(entry.id);
      const trashed = Boolean(item?.trashed || item?.trashedAt != null);
      const kind = item?.isSubagent || subagents.has(entry.id) ? 'subagent'
        : trashed ? 'trashed' : item ? 'main' : 'orphan';
      const totalBytes = entry.dbBytes + entry.walBytes + entry.brainBytes + entry.annotationsBytes;
      conversationsBytes += entry.dbBytes + entry.walBytes;
      walBytes += entry.walBytes;
      brainBytes += entry.brainBytes;
      annotationsBytes += entry.annotationsBytes;
      categories[kind].count++;
      categories[kind].bytes += totalBytes;
      totals.push({
        ...entry, kind, totalBytes, trashed,
        title: redactSensitiveText(item?.title || entry.id).slice(0, 160),
        projectLabel: redactSensitiveText(item?.projectLabel ?? '').slice(0, 160),
        archived: item?.archived === true,
        canPreview: Boolean(item) && kind !== 'subagent',
        lastModifiedMs: Math.max(entry.lastFileActivityMs, item?.lastModifiedMs || 0),
      });
    }
    totals.sort((a, b) => b.totalBytes - a.totalBytes || a.id.localeCompare(b.id));
    return {
      totalBytes: conversationsBytes + brainBytes + annotationsBytes,
      conversationsBytes, walBytes, brainBytes, annotationsBytes, categories,
      topConsumers: totals.slice(0, 10), incomplete,
    };
  }

  async function scan({ force = false, locale = '', nativeConversations = [], loadConversations } = {}) {
    const previous = cache.get(locale);
    if (!force && previous && Date.now() - previous.scannedAt < 30_000) return previous;
    if (pending.has(locale)) return pending.get(locale);
    const scanPromise = (async () => {
      const memory = Promise.resolve().then(getProcessMemory).catch(() => null);
      const storage = await collect(loadConversations ? await loadConversations() : nativeConversations);
      const measured = await memory;
      const lsMemoryMb = Number.isFinite(measured) && measured >= 0 ? measured : null;
      const warnReasons = [];
      if (storage.totalBytes >= WARN_TOTAL_MB * MIB) warnReasons.push('total');
      if (storage.categories.subagent.bytes >= WARN_SUBAGENT_MB * MIB) warnReasons.push('subagent');
      if (lsMemoryMb !== null && lsMemoryMb >= WARN_LS_MEMORY_MB) warnReasons.push('memory');
      if (storage.incomplete) warnReasons.push('incomplete');
      const result = { ...storage, scannedAt: Date.now(), lsMemoryMb, warn: warnReasons.length > 0, warnReasons };
      cache.set(locale, result);
      return result;
    })();
    pending.set(locale, scanPromise);
    try { return await scanPromise; }
    finally { pending.delete(locale); }
  }

  return { scan };
}
