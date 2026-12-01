import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { isSafeConversationId } from './conversation-stats.mjs';

export { isSafeConversationId };
export const FULL_TRANSCRIPT = 'transcript_full.jsonl';
export const COMPACT_TRANSCRIPT = 'transcript.jsonl';
const MAX_TAIL_BYTES = 2 * 1024 * 1024;
const STAT_OPTIONS = { bigint: true };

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

export async function readTranscriptTail(agyDir, conversationId, {
  filenames = [FULL_TRANSCRIPT, COMPACT_TRANSCRIPT], maxBytes = MAX_TAIL_BYTES,
} = {}) {
  if (!Array.isArray(filenames) || !Number.isSafeInteger(maxBytes) || maxBytes < 1) return null;
  let handle;
  try {
    const candidate = await transcriptCandidate(agyDir, conversationId, filenames);
    if (!candidate) return null;
    const { path, stat, parents, filename } = candidate;
    if (!await sameDirectories(parents)) return null;
    handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    const opened = await handle.stat(STAT_OPTIONS);
    if (!opened.isFile() || !sameFile(stat, opened) || opened.size > BigInt(Number.MAX_SAFE_INTEGER)) return null;

    const size = Number(opened.size);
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

    const current = await lstat(path, STAT_OPTIONS);
    if (!current.isFile() || !sameFile(opened, current) || current.size < opened.size || !await sameDirectories(parents)) return null;
    if (current.size === opened.size && current.mtimeNs !== opened.mtimeNs) return null;
    return { rows: parseRows(buffer.subarray(start)), filename, path, truncated: offset > 0 };
  } catch {
    return null;
  } finally {
    await handle?.close().catch(() => {});
  }
}
