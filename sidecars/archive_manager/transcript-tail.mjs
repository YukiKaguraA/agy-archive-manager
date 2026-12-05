import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { isSafeConversationId } from './conversation-stats.mjs';

export { isSafeConversationId };
export const FULL_TRANSCRIPT = 'transcript_full.jsonl';
export const COMPACT_TRANSCRIPT = 'transcript.jsonl';
const MAX_TAIL_BYTES = 2 * 1024 * 1024;
const MAX_FORK_SCAN_BYTES = 16 * 1024 * 1024;
const MAX_FORK_LINE_BYTES = 1024 * 1024;
const MAX_FORK_ROWS = 4096;
const READ_CHUNK_BYTES = 64 * 1024;
const STAT_OPTIONS = { bigint: true };
const OPEN_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

function sameFile(first, second) {
  return first.dev === second.dev && first.ino === second.ino;
}

async function directoryChain(agyDir, parts) {
  if (typeof agyDir !== 'string' || !agyDir) return null;
  let path = resolve(agyDir);
  const parents = [];
  for (const part of ['', ...parts]) {
    path = join(path, part);
    const stat = await lstat(path, STAT_OPTIONS);
    if (!stat.isDirectory()) return null;
    parents.push({ path, stat });
  }
  return parents;
}

async function sameDirectories(parents) {
  for (const { path, stat } of parents) {
    const current = await lstat(path, STAT_OPTIONS);
    if (!current.isDirectory() || !sameFile(stat, current)) return false;
  }
  return true;
}

export async function inspectBrainDirectory(agyDir) {
  try {
    return (await directoryChain(agyDir, ['brain']))?.at(-1) ?? null;
  } catch {
    return null;
  }
}

async function transcriptCandidate(agyDir, conversationId, filenames) {
  if (!isSafeConversationId(conversationId)) return null;
  const parents = await directoryChain(agyDir, ['brain', conversationId, '.system_generated', 'logs']);
  if (!parents) return null;
  for (const filename of filenames) {
    if (filename !== COMPACT_TRANSCRIPT && filename !== FULL_TRANSCRIPT) return null;
    const path = join(parents.at(-1).path, filename);
    try {
      const stat = await lstat(path, STAT_OPTIONS);
      return stat.isFile() ? { path, stat, parents, filename } : null;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  return null;
}

export async function inspectTranscriptLogs(agyDir, conversationId, filenames = [COMPACT_TRANSCRIPT, FULL_TRANSCRIPT]) {
  try {
    const candidate = await transcriptCandidate(agyDir, conversationId, filenames);
    return candidate?.stat.size > 0n ? { path: candidate.path, mtimeMs: Number(candidate.stat.mtimeMs) } : null;
  } catch {
    return null;
  }
}

function parseRows(buffer) {
  const rows = [];
  for (const line of buffer.toString('utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line);
      if (row && typeof row === 'object' && !Array.isArray(row)) rows.push(row);
    } catch {
      // The live writer may be between records or compact a row with a marker.
    }
  }
  return rows;
}

export function stripUserPromptWrappers(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const wrapped = raw.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/i);
  if (wrapped) return wrapped[1].trim();
  return raw
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, '')
    .replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/gi, '')
    .replace(/<SYSTEM_MESSAGE>[\s\S]*?<\/SYSTEM_MESSAGE>/gi, '')
    .trim();
}

export function getVisibleTranscriptMessage(row) {
  const user = row.type === 'USER_INPUT' && row.source === 'USER_EXPLICIT';
  if ((!user && row.type !== 'PLANNER_RESPONSE') || typeof row.content !== 'string') return null;
  const content = user ? stripUserPromptWrappers(row.content) : row.content.trim();
  return content ? {
    role: user ? 'user' : 'assistant', content,
    timestamp: typeof row.created_at === 'string' ? row.created_at : '',
  } : null;
}

async function readVerifiedTranscript(candidate, read) {
  let handle;
  try {
    const { path, stat, parents, filename } = candidate;
    if (!await sameDirectories(parents)) return null;
    handle = await open(path, OPEN_FLAGS);
    const opened = await handle.stat(STAT_OPTIONS);
    if (!opened.isFile() || !sameFile(stat, opened) || opened.size > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    const result = await read(handle, Number(opened.size));
    if (!result) return null;
    const current = await lstat(path, STAT_OPTIONS);
    if (!current.isFile() || !sameFile(opened, current) || current.size < opened.size || !await sameDirectories(parents)) return null;
    if (current.size === opened.size && current.mtimeNs !== opened.mtimeNs) return null;
    return { ...result, filename, path };
  } catch {
    return null;
  } finally {
    await handle?.close().catch(() => {});
  }
}

export async function readTranscriptTail(agyDir, conversationId, {
  filenames = [FULL_TRANSCRIPT, COMPACT_TRANSCRIPT], maxBytes = MAX_TAIL_BYTES,
} = {}) {
  if (!Array.isArray(filenames) || !Number.isSafeInteger(maxBytes) || maxBytes < 1) return null;
  try {
    const candidate = await transcriptCandidate(agyDir, conversationId, filenames);
    if (!candidate) return null;
    return await readVerifiedTranscript(candidate, async (handle, size) => {
      const length = Math.min(size, maxBytes, MAX_TAIL_BYTES);
      const offset = size - length;
      const buffer = Buffer.allocUnsafe(length);
      let bytes = 0;
      while (bytes < length) {
        const { bytesRead } = await handle.read(buffer, bytes, length - bytes, offset + bytes);
        if (!bytesRead) return null;
        bytes += bytesRead;
      }

      let start = 0;
      if (offset) {
        const previous = Buffer.alloc(1);
        await handle.read(previous, 0, 1, offset - 1);
        if (previous[0] !== 10) {
          const newline = buffer.indexOf(10);
          start = newline < 0 ? length : newline + 1;
        }
      }

      return { rows: parseRows(buffer.subarray(start)), truncated: offset > 0 };
    });
  } catch {
    return null;
  }
}

export async function readTranscriptPrefix(agyDir, conversationId, selectRow, {
  filenames = [FULL_TRANSCRIPT, COMPACT_TRANSCRIPT],
} = {}) {
  try {
    const candidate = await transcriptCandidate(agyDir, conversationId, filenames);
    if (!candidate) return null;
    return await readVerifiedTranscript(candidate, async (handle, size) => {
      const length = Math.min(size, MAX_FORK_SCAN_BYTES);
      const buffer = Buffer.allocUnsafe(length);
      for (let offset = 0; offset < length;) {
        const { bytesRead } = await handle.read(buffer, offset, length - offset, offset);
        if (!bytesRead) return null;
        offset += bytesRead;
      }
      const rows = [];
      const truncated = length < size;
      for (let start = 0; start < length;) {
        const newline = buffer.indexOf(10, start);
        if (newline < 0 && truncated) break;
        const end = newline < 0 ? length : newline;
        const text = buffer.toString('utf8', start, end);
        start = end + 1;
        if (!text.trim()) continue;
        try {
          const row = JSON.parse(text);
          if (!row || typeof row.type !== 'string') return { rows, truncated: true };
          if (selectRow(row)) rows.push(row);
        } catch {
          // A compact log can omit an unknown number of turns at a truncation marker.
          // Do not report absolute turn numbers after the gap.
          return { rows, truncated: true };
        }
      }
      return { rows, truncated };
    });
  } catch {
    return null;
  }
}

async function scanTranscriptPrefix(handle, size, upToStepIndex, maxScanBytes, expectedBoundary) {
  const length = Math.min(size, maxScanBytes);
  const chunk = Buffer.allocUnsafe(Math.min(length, READ_CHUNK_BYTES));
  const line = Buffer.allocUnsafe(Math.min(length, MAX_FORK_LINE_BYTES));
  const recent = [];
  let retainedFrom = 0;
  let retainedBytes = 0;
  let truncated = false;
  let latestIndex = -1;

  function addLine(lineBytes) {
    const text = line.toString('utf8', 0, lineBytes);
    if (!text.trim()) return;
    let row;
    try { row = JSON.parse(text); } catch { return; }
    if (!row || typeof row !== 'object' || Array.isArray(row)) return;
    const index = row.step_index ?? null;
    if (index !== null) {
      if (!Number.isSafeInteger(index) || index < 0 || index < latestIndex || index > upToStepIndex) return 'invalid';
      latestIndex = index;
    }
    recent.push({ row, bytes: lineBytes });
    retainedBytes += lineBytes;
    while (recent.length - retainedFrom > MAX_FORK_ROWS || retainedBytes > MAX_TAIL_BYTES) {
      retainedBytes -= recent[retainedFrom].bytes;
      recent[retainedFrom++] = undefined;
      truncated = true;
    }
    if (retainedFrom >= MAX_FORK_ROWS) {
      recent.splice(0, retainedFrom);
      retainedFrom = 0;
    }

    if (index !== upToStepIndex) return;
    const message = getVisibleTranscriptMessage(row);
    if (!message) return;
    if (expectedBoundary && (expectedBoundary.role !== message.role || expectedBoundary.content !== message.content ||
        (expectedBoundary.timestamp !== undefined && expectedBoundary.timestamp !== message.timestamp))) return 'invalid';
    return 'found';
  }

  let offset = 0;
  let lineBytes = 0;
  let boundary;
  while (offset < length && !boundary) {
    const { bytesRead } = await handle.read(chunk, 0, Math.min(chunk.length, length - offset), offset);
    if (!bytesRead) return null;
    offset += bytesRead;
    for (let start = 0; start < bytesRead && !boundary;) {
      const newline = chunk.indexOf(10, start);
      const end = newline >= 0 && newline < bytesRead ? newline : bytesRead;
      if (lineBytes + end - start > line.length) {
        truncated = true;
        boundary = 'invalid';
        break;
      }
      chunk.copy(line, lineBytes, start, end);
      lineBytes += end - start;
      if (end < bytesRead) {
        boundary = addLine(lineBytes);
        lineBytes = 0;
      }
      start = end + 1;
    }
  }
  if (!boundary && offset === size && lineBytes) boundary = addLine(lineBytes);
  const boundaryFound = boundary === 'found';
  return {
    rows: boundaryFound ? recent.slice(retainedFrom).map(({ row }) => row) : [],
    boundaryFound, bytesScanned: offset, truncated: truncated || (!boundary && offset < size),
  };
}

export async function readTranscriptUpToStep(agyDir, conversationId, upToStepIndex, {
  filenames = [FULL_TRANSCRIPT, COMPACT_TRANSCRIPT], maxScanBytes = MAX_FORK_SCAN_BYTES, expectedBoundary,
} = {}) {
  if (!Number.isSafeInteger(upToStepIndex) || upToStepIndex < 0 ||
      !Array.isArray(filenames) || filenames.some(name => name !== FULL_TRANSCRIPT && name !== COMPACT_TRANSCRIPT) ||
      !Number.isSafeInteger(maxScanBytes) || maxScanBytes < 1) return null;
  let remaining = [...new Set(filenames)];
  let budget = Math.min(maxScanBytes, MAX_FORK_SCAN_BYTES);
  let truncatedResult = null;
  try {
    while (remaining.length && budget > 0) {
      const candidate = await transcriptCandidate(agyDir, conversationId, remaining);
      if (!candidate) break;
      const scanned = await readVerifiedTranscript(candidate,
        (handle, size) => scanTranscriptPrefix(handle, size, upToStepIndex, budget, expectedBoundary));
      if (!scanned) return null;
      const { bytesScanned, ...result } = scanned;
      if (result.boundaryFound) return { ...result, upToStepIndex };
      if (result.truncated) truncatedResult = { ...result, upToStepIndex };
      budget -= bytesScanned;
      remaining = remaining.slice(remaining.indexOf(candidate.filename) + 1);
    }
    return truncatedResult;
  } catch {
    return null;
  }
}
