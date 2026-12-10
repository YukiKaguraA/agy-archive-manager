import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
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
  assert.ok(result.topConsumers.every(item => item.canReveal === true));
  assert.equal(result.topConsumers[0].canPreview, true);
  assert.equal(result.topConsumers[1].canPreview, false);
  assert.doesNotMatch(result.topConsumers[0].title, /synthetic-secret/);
  assert.deepEqual(result.warnReasons, ['memory']);
});

test('offers reveal only for stored paths the opener supports, including empty files', async t => {
  const { dir, file } = fixture(t);
  file('conversations/wal-only.db-wal', 8);
  file('conversations/shm-only.db-shm', 16);
  file('conversations/empty-db.db', 0);
  file('conversations/empty-pb.pb', 0);
  file('annotations/empty-annotation.pbtxt', 0);
  mkdirSync(join(dir, 'brain', 'empty-brain'), { recursive: true });
  const scanner = createStorageHealthScanner({ agyDir: dir, getProcessMemory: async () => 0 });
  const result = await scanner.scan({ nativeConversations: [] });
  assert.deepEqual(Object.fromEntries(result.topConsumers.map(({ id, canReveal }) => [id, canReveal])), {
    'shm-only': false, 'wal-only': false, 'empty-annotation': true,
    'empty-brain': true, 'empty-db': true, 'empty-pb': true,
  });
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

test('OS available memory uses platform readings and falls back safely', async () => {
  const {
    parseDarwinVmStatAvailableMb, parseLinuxMeminfoAvailableMb, readOsMemoryInfo,
  } = await import('../sidecars/archive_manager/storage-health.mjs');
  const vmStat = 'Mach Virtual Memory Statistics: (page size of 16384 bytes)\n' +
    'Pages free: 32.\nPages inactive: 64.\nPages speculative: 48.\nPages purgeable: 16.\nPages active: 999.';
  assert.equal(parseDarwinVmStatAvailableMb(vmStat), 2.5);
  assert.equal(parseDarwinVmStatAvailableMb(vmStat, 2), 2);
  assert.equal(parseDarwinVmStatAvailableMb('Pages free: 32.'), null);
  assert.equal(parseLinuxMeminfoAvailableMb('MemFree: 1024 kB\nMemAvailable:   20480 kB\n'), 20);
  assert.equal(parseLinuxMeminfoAvailableMb('MemFree: 1024 kB'), null);

  const sample = { freemem: () => 3 * 1024 ** 2, totalmem: () => 32 * 1024 ** 2 };
  const withoutIO = () => assert.fail('Windows memory probe must use Node OS calls');
  assert.deepEqual(await readOsMemoryInfo({
    ...sample, platform: 'win32', exec: withoutIO, readFile: withoutIO,
  }), { osFreeMb: 3, osTotalMb: 32 });
  assert.deepEqual(await readOsMemoryInfo({
    ...sample, platform: 'darwin', exec: async (command, args, options) => {
      assert.equal(command, 'vm_stat');
      assert.deepEqual(args, []);
      assert.equal(options.timeout, 1500);
      return { stdout: vmStat };
    },
  }), { osFreeMb: 2.5, osTotalMb: 32 });
  assert.deepEqual(await readOsMemoryInfo({
    ...sample, platform: 'linux', readFile: async path => {
      assert.equal(path, '/proc/meminfo');
      return 'MemAvailable: 10240 kB';
    },
  }), { osFreeMb: 10, osTotalMb: 32 });
  assert.deepEqual(await readOsMemoryInfo({
    ...sample, platform: 'linux', readFile: async () => { throw new Error('unavailable'); },
  }), { osFreeMb: 3, osTotalMb: 32 });
  assert.deepEqual(await readOsMemoryInfo({
    platform: 'win32', freemem: () => null, totalmem: () => '33554432',
  }), { osFreeMb: null, osTotalMb: null });
});

test('storage counts native forks as main and hides side questions and subagents', async t => {
  const { dir, file } = fixture(t);
  const parent = 'e47d20d7-235c-4fe9-a9c3-0c4db6239e2f';
  const lineage = Buffer.concat([Buffer.from([194, 1, 36]), Buffer.from(parent)]);
  const sideQuestion = Buffer.concat([Buffer.from([176, 1, 22]), lineage]);
  const index = join(dir, 'conversation_summaries.db');
  const db = new DatabaseSync(index);
  try {
    db.exec('PRAGMA journal_mode=WAL; CREATE TABLE conversation_summaries (conversation_id TEXT, raw_summary BLOB, source TEXT, nesting_depth INT)');
    const insert = db.prepare('INSERT INTO conversation_summaries VALUES (?, ?, ?, ?)');
    insert.run('fork', lineage, '', 0);
    insert.run('btw', sideQuestion, '', 0);
    insert.run('nested', null, 'CORTEX_TRAJECTORY_SOURCE_SUBAGENT', 1);
  } finally {
    db.close();
  }
  file('conversations/fork.db', 2);
  file('conversations/btw.db', 3);
  file('conversations/nested.db', 5);
  const scanner = createStorageHealthScanner({ agyDir: dir, getProcessMemory: async () => 0 });
  const before = readdirSync(dir).sort();
  const result = await scanner.scan({ nativeConversations: [{ id: 'fork' }, { id: 'btw' }, { id: 'nested' }] });
  assert.deepEqual(result.categories.main, { count: 1, bytes: 2 });
  assert.deepEqual(result.categories.subagent, { count: 2, bytes: 8 });
  assert.deepEqual(result.topConsumers.map(({ id, canPreview }) => [id, canPreview]),
    [['nested', false], ['btw', false], ['fork', true]]);
  assert.deepEqual(readdirSync(dir).sort(), before);
  renameSync(index, index + '.after-scan');
});

test('reads cold archive sizes and marker freshness without following links or changing files', async t => {
  const { dir, file } = fixture(t);
  file('conversations/main.db', 5);
  file('conversations_archive/batch-20261209T000000-01234567/nested/conversation.pb', 17);
  file('conversations_archive/batch-20261207T000000/conversation.db', 4);
  file('conversations_archive/malformed-20261207T000000/not-a-batch.db', 900);
  file('elsewhere/ignore.db', 512);
  const cold = join(dir, 'conversations_archive');
  symlinkSync(join(dir, 'elsewhere'), join(cold, 'batch-20261206T000000'), 'junction');
  symlinkSync(join(dir, 'elsewhere'), join(cold, 'batch-20261207T000000', 'skip-me'), 'junction');
  const marker = join(cold, '.archive-task-active.json');
  const scanner = createStorageHealthScanner({
    agyDir: dir, getProcessMemory: async () => 0,
    getOsMemory: async () => ({ osFreeMb: 256, osTotalMb: 4096 }),
  });
  const before = readdirSync(cold).sort();
  for (const [age, activeTask] of [[10_000, true], [21 * 60_000, false], [-65_000, false]]) {
    const payload = JSON.stringify({ startedAt: new Date(Date.now() - age).toISOString() });
    writeFileSync(marker, payload);
    const result = await scanner.scan({ force: true, nativeConversations: [{ id: 'main' }] });
    assert.deepEqual(result.coldArchive, { present: true, batchCount: 2, totalBytes: 21, activeTask });
    assert.equal(result.osFreeMb, 256);
    assert.equal(result.osTotalMb, 4096);
    assert.equal(result.totalBytes, 5);
    assert.equal(readFileSync(marker, 'utf8'), payload);
    assert.deepEqual(readdirSync(cold).sort(), [...before, '.archive-task-active.json'].sort());
  }
  for (const malformed of ['not json', JSON.stringify([]), JSON.stringify({ extra: 'x'.repeat(65_536) })]) {
    writeFileSync(marker, malformed);
    assert.equal((await scanner.scan({ force: true })).coldArchive.activeTask, false);
    assert.equal(readFileSync(marker, 'utf8'), malformed);
  }
  writeFileSync(marker, JSON.stringify({ action: 'restore' }));
  assert.equal((await scanner.scan({ force: true })).coldArchive.activeTask, true);
  const old = new Date(Date.now() - 25 * 60_000);
  utimesSync(marker, old, old);
  assert.equal((await scanner.scan({ force: true })).coldArchive.activeTask, false);
  rmSync(marker);
  const externalMarker = join(dir, 'elsewhere', 'outside.json');
  writeFileSync(externalMarker, JSON.stringify({ startedAt: new Date().toISOString() }));
  if (process.platform !== 'win32') {
    symlinkSync(externalMarker, marker, 'file');
    assert.equal((await scanner.scan({ force: true })).coldArchive.activeTask, false);
  }
  if (process.platform === 'win32') {
    // Windows junctions do not require symbolic-link privileges.
    symlinkSync(join(dir, 'elsewhere'), marker, 'junction');
    assert.equal((await scanner.scan({ force: true })).coldArchive.activeTask, false);
  }
});

test('allows a Windows root junction but still rejects a junction at the cold archive root', async t => {
  const { dir, file } = fixture(t);
  file('trusted/conversations/main.pb', 5);
  file('outside/batch-20261209T000000/conversation.pb', 17);
  const root = join(dir, 'agy-root');
  symlinkSync(join(dir, 'trusted'), root, 'junction');
  symlinkSync(join(dir, 'outside'), join(dir, 'trusted', 'conversations_archive'), 'junction');
  const result = await createStorageHealthScanner({ agyDir: root, getProcessMemory: async () => 0 }).scan({
    nativeConversations: [{ id: 'main' }],
  });
  assert.equal(result.totalBytes, process.platform === 'win32' ? 5 : 0);
  assert.deepEqual(result.coldArchive, { present: false, batchCount: 0, totalBytes: 0, activeTask: false });
});
