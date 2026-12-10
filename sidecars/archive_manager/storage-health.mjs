import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { lstat, open, opendir, readFile, readdir, realpath, stat as followStat } from 'node:fs/promises';
import { freemem, totalmem } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { isSafeConversationId } from './conversation-stats.mjs';
import { redactSensitiveText } from './session-handoff.mjs';
import { classifyConversationSummary, isHiddenAuxiliarySession } from './summary-relations.mjs';

const MIB = 1024 ** 2;
const WARN_TOTAL_MB = 1536;
const WARN_SUBAGENT_MB = 512;
const WARN_LS_MEMORY_MB = 4096;
const CONCURRENCY = 16;
const runCommand = promisify(execFile);
const SQLITE_NAME = 'conversation_summaries.db';
const COLD_ARCHIVE_BATCH = /^batch-[0-9T-]+(?:-[a-f0-9]{8})?$/u;
const COLD_ARCHIVE_ENTRY_LIMIT = 50_000;
const ARCHIVE_TASK_TTL_MS = 20 * 60 * 1000;
const ARCHIVE_MARKER_MAX_BYTES = 64 * 1024;
const READ_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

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

function boundMemoryMb(value, totalMb) {
  if (!Number.isFinite(value) || value < 0) return null;
  return Number.isFinite(totalMb) && totalMb >= 0 ? Math.min(value, totalMb) : value;
}

function bytesToMemoryMb(bytes) {
  return Number.isFinite(bytes) ? bytes / MIB : null;
}

export function parseDarwinVmStatAvailableMb(stdout, totalMb) {
  if (typeof stdout !== 'string') return null;
  const pageSize = Number(stdout.match(/page size of (\d+) bytes/iu)?.[1]);
  if (!Number.isInteger(pageSize) || pageSize < 512 || pageSize > MIB) return null;
  const pages = [...stdout.matchAll(/^Pages (free|inactive|speculative|purgeable):\s*(\d+)\.?\s*$/gimu)];
  if (!pages.some(([, name]) => ['free', 'inactive'].includes(name.toLowerCase()))) return null;
  return boundMemoryMb(pages.reduce((sum, [, , count]) => sum + Number(count), 0) * pageSize / MIB, totalMb);
}

export function parseLinuxMeminfoAvailableMb(content, totalMb) {
  if (typeof content !== 'string') return null;
  const kb = Number(content.match(/^MemAvailable:[ \t]*(\d+)[ \t]+kB[ \t]*\r?$/imu)?.[1]);
  return boundMemoryMb(kb / 1024, totalMb);
}

export async function readOsMemoryInfo({
  platform = process.platform, exec = runCommand, readFile: read = readFile,
  freemem: getFree = freemem, totalmem: getTotal = totalmem,
} = {}) {
  let osFreeMb = null;
  let osTotalMb = null;
  try {
    const measured = bytesToMemoryMb(getTotal());
    if (measured > 0) osTotalMb = measured;
  } catch {}
  try {
    if (platform === 'darwin') {
      const result = await exec('vm_stat', [], { timeout: 1500, encoding: 'utf8', maxBuffer: 64 * 1024 });
      osFreeMb = parseDarwinVmStatAvailableMb((result?.stdout ?? result)?.toString(), osTotalMb);
    } else if (platform === 'linux') {
      osFreeMb = parseLinuxMeminfoAvailableMb((await read('/proc/meminfo', 'utf8'))?.toString(), osTotalMb);
    }
  } catch {}
  if (osFreeMb === null) {
    try { osFreeMb = boundMemoryMb(bytesToMemoryMb(getFree()), osTotalMb); } catch {}
  }
  return { osFreeMb, osTotalMb };
}

async function forBatch(items, processItem) {
  for (let index = 0; index < items.length; index += CONCURRENCY) {
    await Promise.all(items.slice(index, index + CONCURRENCY).map(processItem));
  }
}

export async function resolveStorageRoot(agyDir, noteError = () => {}) {
  try {
    const info = await lstat(agyDir);
    if (info.isDirectory()) return agyDir;
    // Only the configured Antigravity root may be redirected by a Windows junction.
    if (process.platform === 'win32' && info.isSymbolicLink() &&
        (await followStat(agyDir)).isDirectory()) return await realpath(agyDir);
  } catch (err) {
    noteError(err);
  }
  return null;
}

async function readActiveArchiveMarker(archiveDir) {
  const path = join(archiveDir, '.archive-task-active.json');
  let file;
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.size > ARCHIVE_MARKER_MAX_BYTES) return false;
    file = await open(path, READ_FLAGS);
    const opened = await file.stat();
    if (!opened.isFile() || opened.dev !== info.dev || opened.ino !== info.ino ||
        opened.size !== info.size || opened.mtimeMs !== info.mtimeMs) return false;
    const buffer = Buffer.alloc(opened.size);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, offset);
      if (bytesRead === 0) return false;
      offset += bytesRead;
    }
    const marker = JSON.parse(buffer.toString('utf8').replace(/^\uFEFF/u, ''));
    if (!marker || typeof marker !== 'object' || Array.isArray(marker)) return false;
    const startedAt = typeof marker.startedAt === 'string' ? Date.parse(marker.startedAt) : NaN;
    const ageMs = Date.now() - (Number.isFinite(startedAt) ? startedAt : opened.mtimeMs);
    return ageMs > -60_000 && ageMs < ARCHIVE_TASK_TTL_MS;
  } catch {
    return false;
  } finally {
    await file?.close().catch(() => {});
  }
}

async function scanColdArchive(root, statEntry, noteError) {
  const status = { present: false, batchCount: 0, totalBytes: 0, activeTask: false };
  if (!root) return status;
  const path = join(root, 'conversations_archive');
  if (!(await statEntry(path))?.isDirectory()) return status;
  status.present = true;
  status.activeTask = await readActiveArchiveMarker(path);
  const directories = [path];
  let entriesScanned = 0;
  while (directories.length) {
    const directory = directories.pop();
    if (!(await statEntry(directory))?.isDirectory()) continue;
    try {
      for await (const entry of await opendir(directory)) {
        if (++entriesScanned > COLD_ARCHIVE_ENTRY_LIMIT) {
          noteError();
          return status;
        }
        const atRoot = directory === path;
        if (entry.isSymbolicLink() || (atRoot && !COLD_ARCHIVE_BATCH.test(entry.name))) continue;
        const entryPath = join(directory, entry.name);
        const info = await statEntry(entryPath);
        if (info?.isDirectory()) {
          if (atRoot) status.batchCount++;
          directories.push(entryPath);
        } else if (!atRoot && info?.isFile()) {
          status.totalBytes += info.size;
        }
      }
    } catch (err) {
      noteError(err);
    }
  }
  return status;
}

export function createStorageHealthScanner({
  agyDir, getProcessMemory = readLanguageServerMemory, getOsMemory = readOsMemoryInfo,
}) {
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
        fileCount: 0, lastFileActivityMs: 0, hasLogsDir: false, canReveal: false,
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
      entry.canReveal = true;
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
    async function findIndexedSubagents(root) {
      const path = join(root, SQLITE_NAME);
      if (!(await stat(path))?.isFile()) return new Set();
      let db;
      try {
        const [wal, shm, journal] = await Promise.all(
          ['-wal', '-shm', '-journal'].map(async suffix => {
            try { return await lstat(path + suffix); }
            catch (err) { if (err?.code === 'ENOENT') return null; throw err; }
          }),
        );
        const unsafeJournal = journal && (!journal.isFile() || journal.size > 0);
        if (unsafeJournal || (wal && !wal.isFile()) || (shm && !shm.isFile()) || (wal?.size && !shm?.size)) {
          incomplete = true;
          return new Set();
        }
        // A dormant WAL database must be opened without creating journal auxiliaries.
        const uri = pathToFileURL(path);
        uri.search = 'immutable=1&mode=ro';
        db = new DatabaseSync(wal?.size ? path : uri.href, { readOnly: true });
        const columns = new Set(db.prepare('PRAGMA table_info(conversation_summaries)').all().map(column => column.name));
        const relationColumns = ['parent_conversation_id', 'nesting_depth', 'source'].filter(column => columns.has(column));
        if (columns.has('raw_summary')) {
          relationColumns.push('CASE WHEN length(raw_summary) <= 4194304 THEN raw_summary END AS raw_summary');
        }
        const ids = new Set();
        if (!columns.has('conversation_id') || !relationColumns.length) return ids;
        const fields = ['conversation_id', ...relationColumns].join(', ');
        for (const record of db.prepare('SELECT ' + fields + ' FROM conversation_summaries').iterate()) {
          if (isHiddenAuxiliarySession(classifyConversationSummary(record, record.conversation_id))) {
            ids.add(record.conversation_id);
          }
        }
        return ids;
      } catch {
        incomplete = true;
        return new Set();
      } finally {
        db?.close();
      }
    }

    let subagents = new Set();
    const root = await resolveStorageRoot(agyDir, noteError);
    const coldArchiveScan = scanColdArchive(root, stat, noteError);
    if (root) {
      const conversations = join(root, 'conversations');
      await forBatch(await safeNames(conversations), async name => {
        const match = name.match(/^([A-Za-z0-9_-]{1,128})\.(db|db-wal|db-shm|pb)$/u);
        if (!match || !isSafeConversationId(match[1])) return;
        const info = await stat(join(conversations, name));
        if (!info?.isFile()) return;
        const [, id, suffix] = match;
        const wal = suffix === 'db-shm' || suffix === 'db-wal';
        const entry = row(id);
        if (!wal) entry.canReveal = true;
        add(entry, wal ? 'walBytes' : 'dbBytes', info, suffix !== 'db-shm' && !(wal && info.size === 0));
      });
      const brain = join(root, 'brain');
      await forBatch(await safeNames(brain), id => scanBrain(brain, id));
      const annotations = join(root, 'annotations');
      await forBatch(await safeNames(annotations), async name => {
        const id = name.slice(0, -6);
        if (!name.endsWith('.pbtxt') || !isSafeConversationId(id)) return;
        const info = await stat(join(annotations, name));
        if (!info?.isFile()) return;
        const entry = row(id);
        entry.canReveal = true;
        add(entry, 'annotationsBytes', info);
      });
      subagents = await findIndexedSubagents(root);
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
    const coldArchive = await coldArchiveScan;
    return {
      totalBytes: conversationsBytes + brainBytes + annotationsBytes,
      conversationsBytes, walBytes, brainBytes, annotationsBytes, categories, coldArchive,
      topConsumers: totals.slice(0, 10), incomplete,
    };
  }

  async function scan({ force = false, locale = '', nativeConversations = [], loadConversations } = {}) {
    const previous = cache.get(locale);
    if (!force && previous && Date.now() - previous.scannedAt < 30_000) return previous;
    if (pending.has(locale)) return pending.get(locale);
    const scanPromise = (async () => {
      const memory = Promise.resolve().then(getProcessMemory).catch(() => null);
      const osMemory = Promise.resolve().then(getOsMemory).catch(() => null);
      const storage = await collect(loadConversations ? await loadConversations() : nativeConversations);
      const [measured, systemMemory] = await Promise.all([memory, osMemory]);
      const lsMemoryMb = Number.isFinite(measured) && measured >= 0 ? measured : null;
      const osTotalMb = boundMemoryMb(systemMemory?.osTotalMb);
      const osFreeMb = boundMemoryMb(systemMemory?.osFreeMb, osTotalMb);
      const warnReasons = [];
      if (storage.totalBytes >= WARN_TOTAL_MB * MIB) warnReasons.push('total');
      if (storage.categories.subagent.bytes >= WARN_SUBAGENT_MB * MIB) warnReasons.push('subagent');
      if (lsMemoryMb !== null && lsMemoryMb >= WARN_LS_MEMORY_MB) warnReasons.push('memory');
      if (storage.incomplete) warnReasons.push('incomplete');
      const result = { ...storage, scannedAt: Date.now(), lsMemoryMb, osFreeMb, osTotalMb, warn: warnReasons.length > 0, warnReasons };
      cache.set(locale, result);
      return result;
    })();
    pending.set(locale, scanPromise);
    try { return await scanPromise; }
    finally { pending.delete(locale); }
  }

  return { scan };
}
