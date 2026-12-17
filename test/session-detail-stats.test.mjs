import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createSessionDetailStats } from '../sidecars/archive_manager/session-detail-stats.mjs';

const id = 'Synthetic';
const logsDir = `brain/${id}/.system_generated/logs`;
const full = `${logsDir}/transcript_full.jsonl`;
const compact = `${logsDir}/transcript.jsonl`;
const user = (step_index, content, created_at) => ({ type: 'USER_INPUT', source: 'USER_EXPLICIT', step_index, content, created_at });
const planner = (fields = {}) => ({ type: 'PLANNER_RESPONSE', ...fields });
const jsonl = (...rows) => rows.map(row => JSON.stringify(row)).join('\n') + '\n';
const call = (name, args = {}) => ({ name, args });
const storage = { fileCount: 17, sizeBytes: 4096, storageStatus: 'complete' };

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'session-detail-test-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const agy = join(root, 'agy');
  const ledger = join(agy, 'fixture.sqlite');
  const usageMonitorDataDir = join(agy, 'sidecar_data', 'usage-monitor', 'panel', 'data');
  const usageMonitorPluginDir = join(agy, 'usage-monitor');
  await mkdir(agy);
  async function write(path, data = 'exists') {
    const target = join(agy, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, data);
    return target;
  }
  const stats = createSessionDetailStats(agy, {
    usageMonitorDbPath: ledger,
    usageMonitorDataDir,
    usageMonitorPluginDir,
    agyContextCatalogPath: join(agy, 'pricing_catalog_cache.json'),
    inspectConversation: async () => storage,
  });
  return { agy, root, stats, ledger, write, usageMonitorDataDir, usageMonitorPluginDir };
}

test('streams detail metrics, seven-category tool counts and native transcript token fallback', async t => {
  const { stats, write } = await fixture(t);
  await write(full, jsonl(
    user(0, '<USER_REQUEST>你好😀</USER_REQUEST><ADDITIONAL_METADATA>noise</ADDITIONAL_METADATA>', '2026-06-02T06:00:00Z'),
    user(0, 'duplicate'),
    user(-1, '<USER_SETTINGS_CHANGE>x</USER_SETTINGS_CHANGE>second'),
    { ...user(2, 'not explicit'), source: 'SYSTEM' },
    planner({
      content: 'answer',
      created_at: '2026-06-02T07:15:00Z',
      input_tokens: 40, cache_read_tokens: 60, output_tokens: 20, model: 'Model A',
      tool_calls: [
        call('view_file'), call('edit_file'), call('run_command'), call('search_web'),
        call('invoke_subagent'), call('call_mcp_tool', { ServerName: 'docs', ToolName: 'find' }),
        call('mcp_source_query'), call('generate_image'),
      ],
    }),
    planner({ input_tokens: 10, model: 'Model B' }),
    { type: 'ERROR_MESSAGE', created_at: '2026-06-02T07:30:00Z' },
  ));
  const result = await stats(id);
  assert.equal(result.status, 'complete');
  assert.equal(result.source, 'transcript_full');
  assert.deepEqual(result.overview, {
    userTurns: 2, assistantReplies: 1, plannerSteps: 2, errorSteps: 1,
    userChars: 9, assistantChars: 6,
    firstTimestamp: '2026-06-02T06:00:00.000Z', lastTimestamp: '2026-06-02T07:30:00.000Z',
    activeSpanMs: 5400000, ...storage,
  });
  assert.equal(result.tools.totalCalls, 8);
  assert.deepEqual(Object.fromEntries(result.tools.categories.map(({ key, count }) => [key, count])),
    { read: 1, write: 1, terminal: 1, search: 1, subagent: 1, mcp: 2, other: 1 });
  assert.ok(result.tools.byName.some(tool => tool.name === 'mcp:docs/find' && tool.category === 'mcp'));
  assert.equal(result.telemetry.source, 'transcript');
  assert.equal(result.telemetry.totalTokens, 130);
  assert.ok(Math.abs(result.telemetry.cacheHitRate - 60 / 110) < 1e-9);
  assert.equal(result.telemetry.avgTokPerSec, null);
  assert.equal(result.telemetry.thinkingTokens, null);
  assert.deepEqual(result.telemetry.models.map(model => model.name), ['Model A', 'Model B']);
});

test('prioritizes full logs and falls back to compact with partial markers for damage and oversized lines', async t => {
  const { stats, write } = await fixture(t);
  await write(full, 'invalid\n');
  await write(compact, jsonl(planner({})) + '"'.padEnd(1024 * 1024 + 1, 'x') + '\n' + jsonl(user(3, 'usable')));
  const result = await stats(id);
  assert.equal(result.status, 'partial');
  assert.equal(result.source, 'transcript');
  assert.equal(result.overview.userTurns, 1);
  assert.equal(result.telemetry.source, 'none');
  assert.ok(result.warnings.includes('detailTranscriptCompact'));
  assert.ok(result.warnings.includes('detailTranscriptLimited'));
  const damaged = jsonl(user(0, 'full')) + '{broken\n';
  await write(full, damaged);
  const recovered = await stats(id);
  assert.equal(recovered.status, 'partial');
  assert.equal(recovered.source, 'transcript_full');
  assert.equal(recovered.malformedLines, 1);
  assert.ok(recovered.warnings.includes('detailTranscriptMalformed'));
});

test('normalizes planned write paths, classifies artifacts and scratch, and checks only local files', async t => {
  const { agy, stats, write } = await fixture(t);
  const workspace = await write('workspace/file.js');
  const artifact = await write(`brain/${id}/artifact.md`);
  const scratch = join(agy, 'brain', id, 'scratch', 'script.js');
  const disposable = await write('workspace/metadata.txt');
  const editPath = process.platform === 'win32' ? workspace.replace(/file\.js$/u, 'FILE.JS') : workspace;
  await write(compact, jsonl(planner({
    tool_calls: [
      call('write_file', { Path: JSON.stringify(JSON.stringify(workspace)) }),
      call('edit_file', { file_path: editPath }),
      call('replace_file_content', { TargetFile: artifact }),
      call('apply_patch', { path: scratch }),
      call('write_to_file', { AbsolutePath: disposable, ArtifactMetadata: {} }),
      call('write_file', { path: 'relative.md' }),
      call('edit_file', { path: '\\\\network.example.invalid\\share\\file.txt' }),
    ],
  })));
  const { files } = await stats(id);
  assert.deepEqual([files.totalUnique, files.workspaceCount, files.artifactCount, files.scratchCount], [6, 3, 2, 1]);
  assert.deepEqual(files.items[0], {
    path: workspace, name: 'file.js', kind: 'workspace', writes: 1, edits: 1, totalOps: 2, exists: true,
  });
  assert.equal(files.items.find(item => item.path === artifact).kind, 'artifact');
  assert.equal(files.items.find(item => item.path === scratch).exists, false);
  assert.equal(files.items.find(item => item.path === 'relative.md').exists, null);
  assert.equal(files.items.find(item => item.name === 'file.txt').exists, null);
});

test('rejects invalid IDs and never follows linked log ancestors or output parents', async t => {
  const { agy, root, stats, write } = await fixture(t);
  const outside = join(root, 'outside');
  await mkdir(join(outside, 'logs'), { recursive: true });
  await writeFile(join(outside, 'logs', 'transcript_full.jsonl'), jsonl(user(0, 'outside')));
  await writeFile(join(outside, 'file.txt'), 'outside');
  const session = join(agy, 'brain', id);
  await mkdir(session, { recursive: true });
  await symlink(outside, join(session, '.system_generated'), 'junction');
  const result = await stats(id);
  assert.equal(result.status, 'unavailable');
  assert.equal(result.overview.userTurns, null);
  for (const bad of ['../outside', 'nul', 'session:alternate', '']) assert.equal(await stats(bad), null);
  await rm(join(session, '.system_generated'));
  const outputLink = join(agy, 'output-link');
  await symlink(outside, outputLink, 'junction');
  await write(full, jsonl(planner({ tool_calls: [call('edit_file', { Path: join(outputLink, 'file.txt') })] })));
  assert.equal((await stats(id)).files.items[0].exists, null);
});

test('limits existence checks to the first hundred sorted paths', async t => {
  const { agy, stats, write } = await fixture(t);
  const tool_calls = Array.from({ length: 101 }, (_, i) =>
    call('write_file', { path: join(agy, String(i).padStart(3, '0') + '.txt') }));
  await write(full, jsonl(planner({ tool_calls })));
  const { files } = await stats(id);
  assert.equal(files.totalUnique, 101);
  assert.equal(files.items.filter(item => item.exists === false).length, 100);
  assert.equal(files.items[100].exists, null);
});

function writeLedger(path, { version = '1', rows = [], missingSteps = false, alter } = {}) {
  const db = new DatabaseSync(path);
  try {
    db.exec(`
      CREATE TABLE ledger_meta (key TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE conversations (cascade_id TEXT PRIMARY KEY, lower_id TEXT, step_count INTEGER);
    `);
    db.prepare('INSERT INTO ledger_meta VALUES (?, ?)').run('schema_version', version);
    db.prepare('INSERT INTO conversations VALUES (?, ?, ?)').run(id, id.toLowerCase(), rows.length);
    if (!missingSteps) {
      db.exec('CREATE TABLE steps(cascade_id TEXT, pos INTEGER, accounting_json TEXT, detail_json TEXT)');
      const insert = db.prepare('INSERT INTO steps VALUES (?, ?, ?, ?)');
      rows.forEach(([accounting, detail], i) => insert.run(id, i, JSON.stringify(accounting), JSON.stringify(detail ?? {})));
    }
    alter?.(db);
  } finally {
    db.close();
  }
}

function accounting(flags, model, input, cache, output, thinking, duration, ttft) {
  return [1, 0, flags, '', '', '', model, '', '', input, cache, output, thinking, output - thinking,
    duration, 0, ttft, 0, 0, 0, 0];
}

test('transcript-only telemetry reports measured context peaks and checkpoints', async t => {
  const { stats, write } = await fixture(t);
  await write(full, jsonl(
    planner({ input_tokens: 20, cache_read_tokens: 400, output_tokens: 900 }),
    { type: 'CHECKPOINT' },
    planner({ input_tokens: 50, cache_read_tokens: 500, output_tokens: 10 }),
    { type: 'CHECKPOINT' },
  ));
  const { telemetry } = await stats(id);
  assert.equal(telemetry.source, 'transcript');
  assert.equal(telemetry.ledgerStatus, 'missing');
  assert.equal(telemetry.compactionCount, 2);
  assert.equal(telemetry.peakContextTokens, 550);
});

test('selects the more complete ledger per session and preserves the Usage Monitor tiebreaker', async t => {
  const { stats, write, ledger } = await fixture(t);
  await write(full, jsonl({ type: 'CHECKPOINT' }, planner({ input_tokens: 3, cache_read_tokens: 6 })));
  const makeCall = i => ({ cascadeId: id, modelKey: 'example', inputTokens: 20, cacheReadTokens: 5, outputTokens: 10,
    outcomeStatus: 'success', costUSD: 0.25, isPriced: true, callId: String(i) });
  const writeContext = n => write('pricing_ledger_v1.json', JSON.stringify({
    calls: Object.fromEntries(Array.from({ length: n }, (_, i) => [String(i), makeCall(i)])),
  }));
  await writeContext(2);
  const onlyContext = (await stats(id, { locale: 'zh-CN' })).telemetry;
  assert.equal(onlyContext.source, 'agy-context');
  assert.equal(onlyContext.compactionCount, 1);
  assert.equal(onlyContext.costUsd, 0.5);
  assert.equal(onlyContext.costCurrency, null);
  const usage = [accounting(8, 'Sample', 40, 60, 30, 20, 3, 2)];
  writeLedger(ledger, { rows: [usage] });
  assert.equal((await stats(id)).telemetry.source, 'agy-context');
  await write('sidecar_data/usage-monitor/panel/data/fx_rates_cache.json', JSON.stringify({
    base: 'USD', date: '2026-12-09', rates: { CNY: 7 },
  }));
  const converted = (await stats(id, { locale: 'zh-CN' })).telemetry;
  assert.deepEqual(converted.costCurrency, { code: 'CNY', rate: 7, date: '2026-12-09', cost: 3.5, savedCost: null });
  await rm(ledger);
  writeLedger(ledger, { rows: [usage, usage] });
  assert.equal((await stats(id)).telemetry.source, 'usage-monitor');
  await writeContext(1);
  assert.equal((await stats(id)).telemetry.source, 'usage-monitor');
});

test('uses matching SQLite ledger records and aggregates weighted rates, context and models', async t => {
  const { stats, write, ledger } = await fixture(t);
  await write(full, jsonl(planner({ content: 'complete', input_tokens: 20000 })));
  writeLedger(ledger, { rows: [
    [accounting(8, 'Model A', 40, 60, 30, 20, 3, 2), { estimatedContextTokens: 120, reportedContextLimitTokens: 500 }],
    [accounting(0, 'Model B', 10, 20, 60, 0, 1, null), { contextBreakdown: { totalTokens: 200 }, reportedContextLimitTokens: 400, ttftSec: 4 }],
    [accounting(1 | 8, 'Model A', 20, 10, 10, 5, 1, null), { estimatedContextTokens: 10000 }],
    [accounting(64 | 8, 'Model A', 2, 0, 1000, 0, 1, 100), { estimatedContextTokens: 20000 }],
    [accounting(2, 'Model B', 1, 0, 2, 0, 1, null), { estimatedContextTokens: 7000, reportedContextLimitTokens: 100 }],
  ] });
  const result = await stats(id);
  const telemetry = result.telemetry;
  assert.equal(result.status, 'complete');
  assert.equal(telemetry.source, 'usage-monitor');
  assert.equal(telemetry.ledgerStatus, 'ok');
  assert.equal(telemetry.totalTokens, 263);
  assert.equal(telemetry.thinkingTokens, 25);
  assert.equal(telemetry.avgTokPerSec, 10);
  assert.equal(telemetry.avgTtftSec, 3);
  assert.equal(telemetry.peakContextTokens, 200);
  assert.equal(telemetry.contextLimitTokens, 400);
  assert.equal(telemetry.peakContextRatio, 0.5);
  assert.equal(telemetry.compactionCount, 1);
  assert.equal(telemetry.revertedStepCount, 1);
  assert.deepEqual(telemetry.models.map(model => [model.name, model.steps]), [['Model A', 2], ['Model B', 2]]);
  assert.deepEqual((await stats('different')).telemetry, { source: 'none', ledgerStatus: 'unrecorded' });
});

test('prefers the remote catalog, applies time-bound phases and models, and converts the requested currency', async t => {
  const { stats, ledger, usageMonitorDataDir, usageMonitorPluginDir } = await fixture(t);
  await mkdir(usageMonitorDataDir, { recursive: true });
  await mkdir(usageMonitorPluginDir);
  const boundary = Date.parse('2026-12-01T00:00:00Z');
  const rates = { input: 2, cache: 1, output: 5 };
  const catalog = {
    pricing: {
      'model-a': {
        ...rates,
        phases: [
          { until: new Date(boundary).toISOString(), ...rates },
          { fromMs: boundary, input: 8, cache: 4, output: 16 },
        ],
      },
    },
    placeholders: { MODEL_PLACEHOLDER_M123: { modelId: 'models/MODEL_A' } },
  };
  const remote = join(usageMonitorDataDir, 'remote_pricing_cache.json');
  const settings = join(usageMonitorDataDir, 'settings.json');
  await writeFile(remote, JSON.stringify(catalog));
  await writeFile(join(usageMonitorPluginDir, 'pricing-catalog.json'), JSON.stringify({
    pricing: { 'model-a': { input: 50, cache: 40, output: 60 } },
    placeholders: catalog.placeholders,
  }));
  await writeFile(join(usageMonitorDataDir, 'fx_rates_cache.json'), JSON.stringify({
    base: 'USD', date: '2026-12-09', rates: { CNY: 7, JPY: 150, EUR: 0.9 },
  }));
  await writeFile(settings, JSON.stringify({ displayCurrency: 'auto' }));
  const before = accounting(8, 'Model A', 1e6, 1e6, 1e6, 0, 1, 2);
  before[1] = boundary - 1;
  before[3] = 'MODEL_PLACEHOLDER_M123';
  before[4] = 'not-in-catalog';
  const after = accounting(8, 'Model A', 1e6, 1e6, 1e6, 0, 1, 2);
  after[1] = boundary;
  after[4] = 'models/MODEL_A-xhigh';
  const unknown = accounting(0, 'Unpriced experimental model', 1e6, 0, 1e6, 0, null, null);
  const failed = accounting(128 | 8, 'Model A', 5e6, 5e6, 5e6, 5e6, 10, 99);
  const reverted = accounting(64 | 8, 'Model A', 5e6, 5e6, 5e6, 5e6, 10, 99);
  writeLedger(ledger, { rows: [before, after, unknown, failed, reverted].map(row => [row]) });

  const [{ telemetry }, { telemetry: japanese }] = await Promise.all([
    stats(id, { locale: 'zh-CN' }), stats(id, { locale: 'ja' }),
  ]);
  assert.equal(telemetry.costUsd, 36);
  assert.equal(telemetry.savedCostUsd, 5);
  assert.equal(telemetry.pricedSteps, 2);
  assert.equal(telemetry.unpricedSteps, 1);
  assert.equal(telemetry.totalTokens, 8e6);
  assert.equal(telemetry.avgTokPerSec, 1e6);
  assert.equal(telemetry.avgTtftSec, 2);
  assert.deepEqual(telemetry.costCurrency, { code: 'CNY', rate: 7, date: '2026-12-09', cost: 252, savedCost: 35 });
  assert.equal(japanese.costCurrency.code, 'JPY');
  assert.deepEqual(telemetry.models.map(({ name, costUsd, hasUnpricedSteps }) => [name, costUsd, hasUnpricedSteps]), [
    ['Model A', 36, false], ['Unpriced experimental model', null, true],
  ]);
  assert.deepEqual(telemetry.models[0].costCurrency, { code: 'CNY', rate: 7, date: '2026-12-09', cost: 252 });
  assert.equal(telemetry.models[1].costCurrency, null);

  await writeFile(settings, JSON.stringify({ displayCurrency: 'EUR' }));
  // The EUR and USD fixtures have equal byte lengths. Keep their file generations
  // distinct even when Windows coalesces consecutive timestamps.
  await utimes(settings, boundary / 1000, boundary / 1000);
  assert.equal((await stats(id, { locale: 'ja' })).telemetry.costCurrency.code, 'EUR');
  await writeFile(settings, JSON.stringify({ displayCurrency: 'USD' }));
  assert.equal((await stats(id, { locale: 'zh-CN' })).telemetry.costCurrency.code, 'USD');
  await writeFile(remote, '{malformed');
  assert.equal((await stats(id)).telemetry.costUsd, 300);
});

test('missing or redirected prices and FX degrade independently without writing to plugin data', async t => {
  const { agy, root, ledger, usageMonitorDataDir, usageMonitorPluginDir } = await fixture(t);
  const targets = join(root, 'foreign-plugin');
  await mkdir(targets);
  const pricingFile = 'pricing-catalog.json';
  const fixturePricing = JSON.stringify({ pricing: { 'model-a': { input: 1, cache: 0.5, output: 2 } } });
  await writeFile(join(targets, pricingFile), fixturePricing);
  await symlink(targets, usageMonitorPluginDir, 'junction');
  await mkdir(usageMonitorDataDir, { recursive: true });
  const stats = createSessionDetailStats(agy, {
    usageMonitorDbPath: ledger, usageMonitorDataDir, usageMonitorPluginDir,
  });
  writeLedger(ledger, { rows: [[accounting(0, 'Model A', 1000000, 0, 0, 0, null, null)]] });
  const missing = (await stats(id)).telemetry;
  assert.equal(missing.costUsd, null);
  assert.equal(missing.unpricedSteps, 1);
  assert.equal(missing.totalTokens, 1e6);
  assert.equal(missing.costCurrency, null);

  await writeFile(join(usageMonitorDataDir, 'remote_pricing_cache.json'), fixturePricing);
  const settings = join(usageMonitorDataDir, 'settings.json');
  const fx = join(usageMonitorDataDir, 'fx_rates_cache.json');
  await writeFile(settings, JSON.stringify({ displayCurrency: 'CNY' }));
  await symlink(targets, fx, 'junction');
  const absentFx = (await stats(id, { locale: 'zh-CN' })).telemetry;
  assert.equal(absentFx.costUsd, 1);
  assert.equal(absentFx.costCurrency.code, 'USD');
  assert.deepEqual(await readdir(usageMonitorDataDir), ['fx_rates_cache.json', 'remote_pricing_cache.json', 'settings.json']);
  assert.equal(await readFile(join(targets, pricingFile), 'utf8'), fixturePricing);
});

test('reads a checkpointed WAL ledger without creating SQLite auxiliary files', async t => {
  const { agy, stats, ledger } = await fixture(t);
  writeLedger(ledger, {
    rows: [[accounting(0, 'Model A', 3, 2, 1, 0, null, null)]],
    alter: db => db.exec('PRAGMA journal_mode = WAL;'),
  });
  const before = await readFile(ledger);
  assert.deepEqual(await readdir(agy), ['fixture.sqlite']);
  const { telemetry } = await stats(id);
  assert.equal(telemetry.ledgerStatus, 'ok');
  assert.equal(telemetry.totalTokens, 6);
  assert.deepEqual(await readdir(agy), ['fixture.sqlite']);
  assert.deepEqual(await readFile(ledger), before);
});

test('falls back during an active WAL without changing the ledger, journal, or shared memory', async t => {
  const { agy, stats, ledger, write } = await fixture(t);
  writeLedger(ledger, { rows: [[accounting(0, 'Model A', 3, 2, 1, 0, null, null)]] });
  await write(full, jsonl(planner({ output_tokens: 42 })));
  const writer = new DatabaseSync(ledger);
  try {
    writer.exec('PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0;');
    writer.prepare('UPDATE steps SET accounting_json = ?')
      .run(JSON.stringify(accounting(0, 'Model A', 6, 5, 4, 0, null, null)));
    const files = [ledger, ledger + '-wal', ledger + '-shm'];
    const snapshots = await Promise.all(files.map(path => readFile(path)));
    const { telemetry } = await stats(id);
    assert.equal(telemetry.ledgerStatus, 'unreadable');
    assert.equal(telemetry.source, 'transcript');
    assert.equal(telemetry.outputTokens, 42);
    assert.deepEqual(await Promise.all(files.map(path => readFile(path))), snapshots);
    assert.deepEqual((await readdir(agy)).sort(), ['brain', 'fixture.sqlite', 'fixture.sqlite-shm', 'fixture.sqlite-wal']);
  } finally {
    writer.close();
  }
  assert.equal((await stats(id)).telemetry.totalTokens, 15);
});

test('missing and unrecorded ledgers use transcript telemetry with distinct statuses', async t => {
  const { stats, write, ledger } = await fixture(t);
  await write(full, jsonl(planner({ output_tokens: 12 })));
  const missing = await stats(id);
  assert.equal(missing.telemetry.source, 'transcript');
  assert.equal(missing.telemetry.ledgerStatus, 'missing');
  assert.equal(missing.telemetry.totalTokens, 12);

  for (const alter of [undefined, db => db.exec('DELETE FROM conversations')]) {
    writeLedger(ledger, { alter });
    const result = await stats(id);
    assert.equal(result.telemetry.source, 'transcript');
    assert.equal(result.telemetry.ledgerStatus, 'unrecorded');
    assert.equal(result.telemetry.totalTokens, 12);
    await rm(ledger);
  }
});

test('invalid schemas, conversation matches, and ledger row data are incompatible', async t => {
  const { stats, write, ledger } = await fixture(t);
  await write(full, jsonl(planner({ output_tokens: 12 })));
  const rows = [[accounting(0, 'Synthetic', 1, 2, 3, 0, 1, null)]];
  for (const options of [
    { version: '8' },
    { alter: db => db.prepare('INSERT INTO conversations VALUES (?, ?, 1)').run('duplicate', id.toLowerCase()) },
    { alter: db => db.prepare('UPDATE conversations SET cascade_id = ?').run('wrong-conversation') },
    { rows: [[[1, 2]]] },
    { rows: [[accounting('bad flags', 'Synthetic', 1, 2, 3, 0, 1, null)]] },
    { rows, alter: db => db.prepare('UPDATE steps SET detail_json = ?').run('{broken') },
    { rows, alter: db => db.prepare('UPDATE steps SET detail_json = ?').run('[]') },
    { rows, alter: db => db.prepare('UPDATE steps SET accounting_json = ?').run('x'.repeat(1024 * 1024 + 1)) },
  ]) {
    writeLedger(ledger, options);
    const result = await stats(id);
    assert.equal(result.status, 'complete');
    assert.equal(result.telemetry.source, 'transcript');
    assert.equal(result.telemetry.ledgerStatus, 'incompatible');
    assert.equal(result.telemetry.totalTokens, 12);
    await rm(ledger);
  }
});

test('database corruption, query failure and unsafe local paths are unreadable', async t => {
  const { agy, root, stats, write, ledger } = await fixture(t);
  await write(full, jsonl(planner({ output_tokens: 12 })));
  async function assertUnreadable(inspect = stats) {
    const { telemetry } = await inspect(id);
    assert.equal(telemetry.source, 'transcript');
    assert.equal(telemetry.ledgerStatus, 'unreadable');
    assert.equal(telemetry.totalTokens, 12);
  }
  writeLedger(ledger, { missingSteps: true });
  await assertUnreadable();
  await rm(ledger);
  await write('fixture.sqlite', 'not sqlite');
  await assertUnreadable();
  const linked = join(root, 'linked-ledger');
  await symlink(agy, linked, 'junction');
  await assertUnreadable(createSessionDetailStats(agy, { usageMonitorDbPath: join(linked, 'fixture.sqlite') }));
  writeLedger(join(root, 'fixture.sqlite'), { rows: [[accounting(0, 'Synthetic', 1, 2, 3, 0, 1, null)]] });
  await assertUnreadable(createSessionDetailStats(agy, { usageMonitorDbPath: linked.replaceAll('\\', '/') + '/../fixture.sqlite' }));
  await rm(ledger);
  await mkdir(ledger);
  await assertUnreadable();
});
