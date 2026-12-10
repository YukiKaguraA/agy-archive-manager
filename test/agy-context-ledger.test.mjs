import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readAgyContextLedger } from '../sidecars/archive_manager/agy-context-ledger.mjs';

const id = 'Synthetic';
const keys = {
  agyContextLedgerPath: 'pricing_ledger_v1.json',
  agyContextIndexPath: 'pricing_ledger_v1.cascade-index.json',
  agyContextCatalogPath: 'pricing_catalog_cache.json',
};

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'am-agy-context-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const paths = Object.fromEntries(Object.entries(keys).map(([key, name]) => [key, join(root, name)]));
  const { agyContextLedgerPath: ledger, agyContextIndexPath: index, agyContextCatalogPath: catalog } = paths;
  function writeIndex(fingerprint, byCascadeId) {
    return writeFile(index, JSON.stringify({ version: 1, fingerprint, byCascadeId }));
  }
  async function writeLedger(calls) {
    const { fingerprint, ranges } = await writeFixtureLedger(ledger, calls);
    await writeIndex(fingerprint, ranges);
    return { fingerprint, ranges };
  }
  return { root, paths, ledger, index, catalog, writeLedger, writeIndex };
}

async function writeFixtureLedger(path, calls) {
  let text = '{"preamble":"排序与偏移","calls":{';
  const ranges = Object.create(null);
  for (const [position, call] of calls.entries()) {
    if (position) text += ',';
    text += JSON.stringify('test-' + position) + ':';
    const start = Buffer.byteLength(text);
    text += JSON.stringify(call);
    (ranges[call.cascadeId.toLowerCase()] ??= []).push([start, Buffer.byteLength(text)]);
  }
  const bytes = Buffer.from(text + '}}');
  await writeFile(path, bytes);
  const hash = buffer => createHash('sha256').update(buffer).digest('hex').slice(0, 16);
  const fingerprint = {
    size: bytes.length,
    mtimeMs: Math.trunc((await stat(path)).mtimeMs),
    headHash: hash(bytes.subarray(0, 32768)),
    tailHash: hash(bytes.subarray(Math.max(0, bytes.length - 32768))),
  };
  return { fingerprint, ranges };
}

const call = (fields = {}) => ({
  cascadeId: id, modelKey: 'models/example', modelLabel: 'Example',
  inputTokens: 100000, cacheReadTokens: 20000, outputTokens: 40, thinkingTokens: 10, responseTokens: 30,
  costUSD: 0.25, isPriced: true, durationSec: 2, ttftSec: 0.2, outcomeStatus: 'success', ...fields,
});

test('reads exact matching byte slices, computes tiered savings and ignores failed or network outcomes', async t => {
  const { paths, root, ledger, index, catalog, writeLedger } = await fixture(t);
  await writeLedger([
    call(),
    call({ outcomeStatus: 'network', costUSD: 2345, inputTokens: 9000000 }),
    call({ cascadeId: 'Other' }),
    call({ cacheReadTokens: null, cacheTokens: 100000, outputTokens: 60, durationSec: 3,
      ttftSec: 0.4, costUSD: 0.75 }),
    call({ outcomeStatus: 'failed', costUSD: 5678 }),
    call({ modelKey: 'unknown', modelLabel: 'Unpriced', cacheReadTokens: 0, isPriced: false, costUSD: 0 }),
  ]);
  await writeFile(catalog, JSON.stringify({ models: { example: [
    { inputPerMillion: 3, cacheReadPerMillion: 1, outputPerMillion: 6, maxPromptTokens: 120000 },
    { inputPerMillion: 7, cacheReadPerMillion: 2, outputPerMillion: 10, minPromptTokens: 120001 },
  ] } }));
  const before = await Promise.all([ledger, index, catalog].map(path => readFile(path)));
  const result = await readAgyContextLedger(id, paths);
  assert.equal(result.ledgerStatus, 'ok');
  const stats = result.telemetry;
  assert.equal(stats.source, 'agy-context');
  assert.equal(stats.stepCount, 3);
  assert.equal(stats.peakContextTokens, 200000);
  assert.equal(stats.inputTokens, 300000);
  assert.equal(stats.cacheReadTokens, 120000);
  assert.equal(stats.outputTokens, 140);
  assert.equal(stats.thinkingTokens, 30);
  assert.equal(stats.responseTokens, 90);
  assert.equal(stats.avgTokPerSec, 20);
  assert.ok(Math.abs(stats.avgTtftSec - 0.8 / 3) < 1e-12);
  assert.equal(stats.costUsd, 1);
  assert.equal(stats.savedCostUsd, 0.54);
  assert.equal(stats.pricedSteps, 2);
  assert.equal(stats.unpricedSteps, 1);
  assert.deepEqual(stats.models.map(model => [model.name, model.steps, model.costUsd, model.hasUnpricedSteps]),
    [['Example', 2, 1, false], ['Unpriced', 1, null, true]]);
  assert.deepEqual(await readAgyContextLedger('Absent', paths), { telemetry: null, ledgerStatus: 'unrecorded' });
  assert.deepEqual((await readdir(root)).sort(), Object.values(keys).sort());
  assert.deepEqual(await Promise.all([ledger, index, catalog].map(path => readFile(path))), before);
});

test('reads indexed calls with a large ledger and falls back only within the unindexed size bound', async t => {
  const { paths, ledger, writeIndex } = await fixture(t);
  const { fingerprint, ranges } = await writeFixtureLedger(ledger, [
    call({ durationSec: null, tps: 10, padding: 'x'.repeat(32768) }),
    call({ durationSec: null, tps: 20 }),
  ]);
  await writeIndex({ ...fingerprint, mtimeMs: 0 }, ranges);
  const fallback = await readAgyContextLedger(id, paths);
  assert.equal(fallback.telemetry?.avgTokPerSec, 15);
  assert.equal(fallback.telemetry?.savedCostUsd, null);
  const largeSize = 33 * 1024 * 1024;
  await truncate(ledger, largeSize);
  const hash = createHash('sha256').update(Buffer.alloc(32768)).digest('hex').slice(0, 16);
  const large = {
    ...fingerprint, size: largeSize, mtimeMs: Math.trunc((await stat(ledger)).mtimeMs), tailHash: hash,
  };
  await writeIndex(large, ranges);
  const indexed = await readAgyContextLedger(id, paths);
  assert.equal(indexed.ledgerStatus, 'ok');
  assert.equal(indexed.telemetry?.stepCount, 2);
  await writeIndex(fingerprint, ranges);
  assert.equal((await readAgyContextLedger(id, paths)).ledgerStatus, 'unreadable');
});

test('rejects malformed ranges, scope mismatches and linked ledger ancestors without repair writes', async t => {
  const { root, paths, index, ledger, writeLedger, writeIndex } = await fixture(t);
  const { fingerprint, ranges } = await writeLedger([call(), call({ cascadeId: 'Other' })]);
  for (const suspect of [[[0, fingerprint.size + 1]], ranges.other, [ranges.synthetic[0], ranges.synthetic[0]]]) {
    await writeIndex(fingerprint, { synthetic: suspect });
    const before = await readFile(index);
    assert.equal((await readAgyContextLedger(id, paths)).ledgerStatus, 'unreadable');
    assert.deepEqual(await readFile(index), before);
  }
  await mkdir(join(root, 'linked-target'));
  const redirected = join(root, 'redirected');
  await symlink(join(root, 'linked-target'), redirected, 'junction');
  const linkedLedger = join(redirected, keys.agyContextLedgerPath);
  await writeFile(join(root, 'linked-target', keys.agyContextLedgerPath), await readFile(ledger));
  assert.equal((await readAgyContextLedger(id, { ...paths, agyContextLedgerPath: linkedLedger })).ledgerStatus, 'unreadable');
});
