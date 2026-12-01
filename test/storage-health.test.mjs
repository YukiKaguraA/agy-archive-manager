import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createStorageHealthScanner, parsePosixPsRss, parseWindowsTasklistMemoryCsv } from '../sidecars/archive_manager/storage-health.mjs';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'archive-storage-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const old = new Date('2025-04-05T06:00:00Z');
  const fresh = new Date('2026-01-01T00:00:00Z');
  function file(path, bytes, at = old) {
    const name = join(dir, path);
    mkdirSync(dirname(name), { recursive: true });
    writeFileSync(name, Buffer.alloc(bytes));
    utimesSync(name, at, at);
  }
  return { dir, old, fresh, file };
}

test('storage health accounts for four kinds and ignores non-activity SHM and empty WAL times', async t => {
  const { dir, old, fresh, file } = fixture(t);
  file('conversations/main.db', 10);
  file('conversations/main.db-shm', 2, fresh);
  file('conversations/main.db-wal', 0, fresh);
  file('conversations/trash.pb', 5);
  file('conversations/child.db', 4);
  file('conversations/child.db-wal', 3, fresh);
  file('brain/main/.system_generated/logs/transcript.jsonl', 7);
  file('brain/main/.user_uploaded/upload.txt', 3);
  file('brain/orphan/scratch/draft.txt', 1);
  file('annotations/main.pbtxt', 6);
  const db = new DatabaseSync(join(dir, 'conversation_summaries.db'));
  db.exec("CREATE TABLE conversation_summaries (conversation_id TEXT, parent_conversation_id TEXT); INSERT INTO conversation_summaries VALUES ('child', 'main')");
  db.close();
  const scanner = createStorageHealthScanner({ agyDir: dir, getProcessMemory: async () => 4096 });
  const data = { nativeConversations: [{ id: 'main', title: 'token=synthetic-secret' }, { id: 'trash', trashedAt: 1 }] };
  const result = await scanner.scan(data);
  assert.equal(result.totalBytes, 41);
  assert.equal(result.conversationsBytes, 24);
  assert.equal(result.walBytes, 5);
  assert.equal(result.brainBytes, 11);
  assert.equal(result.annotationsBytes, 6);
  assert.deepEqual(result.categories, {
    main: { count: 1, bytes: 28 }, trashed: { count: 1, bytes: 5 },
    subagent: { count: 1, bytes: 7 }, orphan: { count: 1, bytes: 1 },
  });
  assert.deepEqual(result.topConsumers.map(({ id }) => id), ['main', 'child', 'trash', 'orphan']);
  assert.equal(result.topConsumers[0].lastFileActivityMs, old.getTime());
  assert.equal(result.topConsumers[1].lastFileActivityMs, fresh.getTime());
  assert.equal(result.topConsumers[0].hasLogsDir, true);
  assert.equal(result.topConsumers[0].canPreview, true);
  assert.equal(result.topConsumers[1].canPreview, false);
  assert.doesNotMatch(result.topConsumers[0].title, /synthetic-secret/);
  assert.deepEqual(result.warnReasons, ['memory']);
});

test('storage scan bounds Top 10, skips linked paths and reuses only a current non-forced scan', async t => {
  const { dir, file } = fixture(t);
  for (let i = 0; i < 14; i++) file(`conversations/id-${i}.pb`, i + 1);
  file('extra/large', 1000);
  mkdirSync(join(dir, 'brain'));
  symlinkSync(join(dir, 'extra'), join(dir, 'brain', 'linked'), 'junction');
  const scanner = createStorageHealthScanner({ agyDir: dir, getProcessMemory: async () => { throw new Error('unavailable'); } });
  let loads = 0;
  const input = { loadConversations: async () => { loads++; return []; } };
  const [first, second] = await Promise.all([scanner.scan(input), scanner.scan(input)]);
  assert.equal(first, second);
  assert.equal(first.categories.orphan.count, 14);
  assert.equal(first.topConsumers.length, 10);
  assert.equal(first.topConsumers[0].id, 'id-13');
  assert.equal(first.lsMemoryMb, null);
  file('conversations/large.db', 101);
  assert.equal(await scanner.scan(input), first);
  assert.equal(loads, 1);
  assert.equal((await scanner.scan({ ...input, force: true })).topConsumers[0].id, 'large');
  assert.equal(loads, 2);
});

test('process-list parsers sum only language_server image memory', () => {
  assert.equal(parseWindowsTasklistMemoryCsv('"language_server_win.exe","100","Console","1","1,024 K"\r\n"language_server2.exe","101","Console","1","2,048 K"\n"other.exe","9","Console","1","99,000 K"'), 3);
  assert.equal(parsePosixPsRss('10 1024 language_server /app/language_server\n11 2048 language_server_linux /app/language_server_linux\n12 5120 node node /tmp/language_server'), 3);
  assert.equal(parsePosixPsRss('1 205 other other'), 0);
});
