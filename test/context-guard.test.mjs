import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  CONTEXT_GUARD_DEFAULTS,
  detectCompetingContextGuards,
  evaluateContextGuard,
  getContextGuardStatus,
  recordStopTelemetry,
  resolveDataDir,
  validContextGuardComfortCap,
  validContextGuardCriticalPct,
  validContextGuardDelivery,
  validContextGuardMode,
  validContextGuardWarnPct,
} from '../sidecars/archive_manager/context-guard.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const stateName = 'context-guard-state.json';
const session = 'Synthetic';
const require = createRequire(import.meta.url);
const user = index => ({ type: 'USER_INPUT', source: 'USER_EXPLICIT', step_index: index, content: 'private user input' });
const planner = (index, tokens, model = 'gemini-4-neon-high') => ({
  type: 'PLANNER_RESPONSE', step_index: index, model, input_tokens: 500,
  cache_read_tokens: tokens - 500, output_tokens: 99999,
});

async function writeJson(path, value) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(value));
}

async function fixture(t) {
  const base = await mkdtemp(join(tmpdir(), 'archive-context-guard-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const agyDir = join(base, '.gemini', 'antigravity');
  const configPath = join(base, '.gemini', 'config', 'config.json');
  const pluginsDir = join(dirname(configPath), 'plugins');
  const dataDir = join(agyDir, 'sidecar_data', 'archive-manager', 'archive_manager', 'data');
  const transcriptPath = join(agyDir, 'brain', session, '.system_generated', 'logs', 'transcript.jsonl');
  const workspace = join(base, 'workspace');
  const options = { dataDir, agyDir, pluginsDir, configPath, workspacePaths: [workspace] };
  const payload = {
    conversationId: session, transcriptPath, workspacePaths: [workspace],
    modelName: 'auto', invocationNum: 1, initialNumSteps: 10,
  };
  await mkdir(dirname(transcriptPath), { recursive: true });
  await mkdir(pluginsDir, { recursive: true });
  await mkdir(dataDir, { recursive: true });
  return {
    base, options, payload, workspace,
    preferences: value => writeJson(join(dataDir, 'preferences.json'), value),
    transcript: (...rows) => writeFile(transcriptPath, rows.map(row => JSON.stringify(row)).join('\n') + '\n'),
    evaluate: overrides => evaluateContextGuard({ ...options, payload: { ...payload, ...overrides } }),
    stop: () => recordStopTelemetry({ ...options, payload }),
    state: async () => JSON.parse(await readFile(join(dataDir, stateName), 'utf8')),
  };
}

test('normalizes the documented preferences and the sidecar data directory fallback', () => {
  assert.deepEqual(CONTEXT_GUARD_DEFAULTS, {
    contextGuardMode: 'off', contextGuardDelivery: 'banner', contextGuardWarnPct: 75,
    contextGuardCriticalPct: 90, contextGuardComfortCap: 400000,
  });
  assert.ok(validContextGuardMode('off') && validContextGuardDelivery('hybrid'));
  assert.ok(validContextGuardWarnPct(50) && validContextGuardWarnPct(95));
  assert.ok(validContextGuardCriticalPct(60) && validContextGuardCriticalPct(98));
  assert.ok(validContextGuardComfortCap(0) && validContextGuardComfortCap(50000) && validContextGuardComfortCap(2000000));
  assert.ok(!validContextGuardMode('enabled') && !validContextGuardDelivery('alert'));
  assert.ok(!validContextGuardWarnPct('75') && !validContextGuardCriticalPct(99) && !validContextGuardComfortCap(1));
  const home = join(tmpdir(), 'home');
  assert.equal(resolveDataDir({}, home), join(home, '.gemini', 'antigravity', 'sidecar_data', 'archive-manager', 'archive_manager', 'data'));
  assert.equal(resolveDataDir({ ARCHIVE_MANAGER_DATA_DIR: 'explicit', ANTIGRAVITY_EXECUTABLE_DATA_DIR: 'host' }, home), 'explicit');
  assert.equal(resolveDataDir({ ANTIGRAVITY_EXECUTABLE_DATA_DIR: 'host' }, home), 'host');
});

test('defaults to not reminding until auto or on is enabled and yields in auto mode', async t => {
  const { options, workspace, preferences, transcript, evaluate } = await fixture(t);
  await transcript(user(1), planner(2, 400000));
  assert.deepEqual(getContextGuardStatus({}, options), { effectiveState: 'disabled', competitors: [] });
  assert.deepEqual(await evaluate(), { emit: false, disabled: true });
  await preferences({ contextGuardMode: 'auto' });
  const known = join(options.pluginsDir, 'agy-ctx-guard');
  const arbitrary = join(options.pluginsDir, 'local-addon');
  await mkdir(known, { recursive: true });
  await writeJson(join(arbitrary, 'hooks.json'), { guard: { PreInvocation: [{ command: 'node context_guard.mjs' }] } });
  await writeJson(join(options.pluginsDir, 'archive-manager', 'hooks.json'), { 'self-ctx-guard': { PreInvocation: [{ command: 'node self.mjs' }] } });
  await writeJson(join(workspace, '.agents', 'hooks.json'), {
    'workspace-ctx-guard': { PreInvocation: [{ command: './guard' }] },
    'disabled-context-guard': { enabled: false, PreInvocation: [{ command: './guard' }] },
  });
  assert.deepEqual(detectCompetingContextGuards(options), {
    yielded: true, competitors: ['agy-ctx-guard', 'local-addon', 'workspace-ctx-guard'],
  });
  assert.equal((await evaluate()).yielded, true);
  await writeJson(options.configPath, { plugins: { 'agy-ctx-guard': { enabled: false } } });
  await writeJson(join(arbitrary, 'plugin.json'), { disabled: true });
  await writeJson(join(workspace, '.agents', 'hooks.json'), {
    'disabled-context-guard': { enabled: false, PreInvocation: [{ command: './guard' }] },
  });
  assert.deepEqual(getContextGuardStatus({ contextGuardMode: 'auto' }, options), { effectiveState: 'active', competitors: [] });
  assert.equal((await evaluate()).emit, true);
  await writeJson(options.configPath, { plugins: { 'local-addon': { enabled: true } } });
  assert.equal(getContextGuardStatus({ contextGuardMode: 'auto' }, options).effectiveState, 'yielded');
  await preferences({ contextGuardMode: 'on' });
  await transcript(user(1), planner(2, 400000), user(3), user(4), planner(5, 420000));
  assert.equal((await evaluate()).emit, true);
  await preferences({ contextGuardMode: 'off' });
  assert.deepEqual(await evaluate(), { emit: false, disabled: true });
  assert.equal(getContextGuardStatus({ contextGuardMode: 'off' }, options).effectiveState, 'disabled');
});

test('uses input plus cached tokens, the comfort ceiling and the physical model window', async t => {
  const { transcript, evaluate, preferences } = await fixture(t);
  await preferences({ contextGuardMode: 'auto' });
  await transcript(user(1), planner(2, 299999));
  assert.equal((await evaluate()).emit, false);
  await transcript(user(1), planner(2, 300000));
  const warn = await evaluate();
  assert.equal(warn.level, 'warn');
  assert.equal(warn.metrics.currentTokens, 300000);
  assert.equal(warn.metrics.effectiveBudget, 400000);
  assert.match(warn.userMarkdown, /75%/);
  assert.match(warn.userMarkdown, /\]\(sidecar:\/\/archive-manager\/archive_manager\/\)/);
  assert.equal(warn.systemMessage, '');
  await transcript(user(1), planner(2, 300000), planner(3, 360000));
  assert.equal((await evaluate()).level, 'critical');
  await preferences({ contextGuardMode: 'auto', contextGuardComfortCap: 0 });
  await transcript(user(1), planner(4, 384000));
  assert.equal((await evaluate()).metrics.effectiveBudget, 512000);
  await transcript(user(1), planner(4, 384000), planner(5, 180000, 'claude-sonnet'));
  assert.equal((await evaluate()).metrics.effectiveBudget, 200000);
});

test('yields to Prism Ch24 only when its own config and the host enable it', async t => {
  const { options, base } = await fixture(t);
  const prism = join(options.pluginsDir, 'obsidian-prism');
  const plugin = join(prism, 'plugin.json');
  const config = join(prism, 'config.json');
  const status = () => getContextGuardStatus({ contextGuardMode: 'auto' }, options);
  const active = { effectiveState: 'active', competitors: [] };
  const yielded = { effectiveState: 'yielded', competitors: ['obsidian-prism'] };
  await writeJson(join(prism, 'hooks.json'), {
    'context-guard': { PreInvocation: [{ command: 'node ctx_guard.mjs' }] },
  });
  assert.deepEqual(status(), active);
  for (const value of ['off', false, 'true', 'auto']) {
    await writeJson(config, { contextGuard: value });
    assert.deepEqual(status(), active);
  }
  for (const value of ['on', true]) {
    await writeJson(config, { contextGuard: value });
    assert.deepEqual(status(), yielded);
  }
  await writeJson(plugin, { disabled: true });
  assert.deepEqual(status(), active);
  await writeJson(plugin, { enabled: true });
  await writeJson(options.configPath, { plugins: { 'obsidian-prism': { enabled: false } } });
  assert.deepEqual(status(), active);
  await writeJson(options.configPath, { plugins: { 'obsidian-prism': true } });
  assert.deepEqual(status(), yielded);
  const linkedPrism = join(base, 'linked-prism');
  const linkedPlugins = join(base, 'linked-plugins');
  await mkdir(linkedPlugins);
  await writeJson(join(linkedPrism, 'config.json'), { contextGuard: 'on' });
  await symlink(linkedPrism, join(linkedPlugins, 'obsidian-prism'), 'junction');
  assert.deepEqual(getContextGuardStatus({ contextGuardMode: 'auto' }, { ...options, pluginsDir: linkedPlugins }), active);
});

test('deduplicates tool invocations while allowing escalation and spaced critical reminders', async t => {
  const { transcript, evaluate, preferences } = await fixture(t);
  await preferences({ contextGuardMode: 'auto' });
  const rows = [user(1), planner(2, 300000)];
  await transcript(...rows);
  assert.equal((await evaluate()).emit, true);
  rows.push(planner(3, 345000));
  await transcript(...rows);
  assert.equal((await evaluate({ invocationNum: 5, initialNumSteps: 50 })).emit, false);
  rows.push(planner(4, 360000));
  await transcript(...rows);
  assert.equal((await evaluate()).level, 'critical');
  rows.push(user(5), planner(6, 365000));
  await transcript(...rows);
  assert.equal((await evaluate()).emit, false);
  rows.push(user(7), planner(8, 365000));
  await transcript(...rows);
  assert.equal((await evaluate()).emit, true);
  assert.equal((await evaluate()).emit, false);
});

test('Stop records measured usage and queues one relief notice after compression', async t => {
  const { transcript, evaluate, preferences, state, stop } = await fixture(t);
  await preferences({ contextGuardMode: 'auto' });
  const high = [user(1), planner(2, 360000)];
  await transcript(...high);
  assert.equal((await evaluate()).level, 'critical');
  const checkpoint = { ...planner(3, 515000), type: 'CHECKPOINT' };
  await transcript(...high, checkpoint);
  assert.equal((await evaluate()).emit, false);
  await transcript(...high, checkpoint, planner(4, 234000));
  await stop();
  assert.equal((await state()).conversations[session].lastTokens, 234000);
  const relief = await evaluate();
  assert.equal(relief.level, 'relief');
  assert.match(relief.userMarkdown, /234[^\d]000/);
  assert.equal((await evaluate()).emit, false);
  await transcript(...high, checkpoint, planner(4, 234000), user(5), planner(6, 305000));
  assert.equal((await evaluate()).level, 'warn');
});

test('checks a larger tail when no recent sample fits in 256 KiB and rejects unsafe paths', async t => {
  const { transcript, evaluate, preferences, options, payload } = await fixture(t);
  await preferences({ contextGuardMode: 'auto' });
  await transcript(user(1), planner(2, 320000), { type: 'GENERIC', content: 'x'.repeat(300 * 1024) });
  assert.equal((await evaluate()).level, 'warn');
  assert.equal((await evaluate({ transcriptPath: join(options.dataDir, 'transcript.jsonl') })).emit, false);
  assert.equal((await evaluate({ transcriptPath: '\\\\.\\pipe\\test' })).emit, false);
  const external = join(options.dataDir, 'outside-logs');
  await mkdir(external);
  await writeFile(join(external, 'transcript.jsonl'), JSON.stringify(planner(3, 390000)) + '\n');
  const logsDir = dirname(payload.transcriptPath);
  await rm(logsDir, { recursive: true });
  await symlink(external, logsDir, process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal((await evaluate()).emit, false);
});

test('localizes delivery in five languages, and hybrid sends AI handoff only at critical', async t => {
  const { transcript, evaluate, preferences, options } = await fixture(t);
  const versions = new Set();
  for (const language of ['zh-CN', 'en', 'zh-TW', 'ja', 'ko']) {
    await preferences({ contextGuardMode: 'auto', contextGuardDelivery: 'hybrid', language });
    await rm(join(options.dataDir, stateName), { force: true });
    await transcript(user(1), planner(2, 300000));
    const warn = await evaluate();
    assert.ok(warn.userMarkdown);
    assert.equal(warn.systemMessage, '');
    versions.add(warn.userMarkdown);
    await transcript(user(1), planner(2, 300000), planner(3, 360000));
    const critical = await evaluate();
    assert.ok(critical.userMarkdown && critical.systemMessage);
  }
  assert.equal(versions.size, 5);
  await preferences({ contextGuardMode: 'auto', contextGuardDelivery: 'ai' });
  await rm(join(options.dataDir, stateName));
  const ai = await evaluate();
  assert.equal(ai.userMarkdown, '');
  assert.ok(ai.systemMessage);
  await transcript(user(1), planner(2, 300000), planner(3, 360000), planner(4, 100000));
  const relief = await evaluate();
  assert.equal(relief.userMarkdown, '');
  assert.ok(relief.systemMessage);
});

test('serializes simultaneous hooks and keeps 50 state entries without touching preferences', async t => {
  const { transcript, evaluate, preferences, options, state } = await fixture(t);
  await preferences({ contextGuardMode: 'auto', language: 'en' });
  const original = await readFile(join(options.dataDir, 'preferences.json'), 'utf8');
  await writeJson(join(options.dataDir, stateName), { conversations: Object.fromEntries(
    Array.from({ length: 50 }, (_, i) => [`Other_${i}`, { updatedAt: i }]),
  ) });
  await transcript(user(1), planner(2, 320000));
  const result = await Promise.all(Array.from({ length: 8 }, () => evaluate()));
  assert.equal(result.filter(item => item.emit).length, 1);
  const saved = await state();
  assert.equal(Object.keys(saved.conversations).length, 50);
  assert.equal(Object.hasOwn(saved.conversations, 'Other_0'), false);
  assert.equal(saved.conversations[session].lastTokens, 320000);
  assert.equal(await readFile(join(options.dataDir, 'preferences.json'), 'utf8'), original);
  assert.deepEqual((await readdir(options.dataDir)).sort(), [stateName, 'preferences.json']);
  await mkdir(join(options.dataDir, `${stateName}.lock`));
  await writeFile(join(options.dataDir, `${stateName}.lock`, `${process.pid}-00000000-0000-0000-0000-000000000000`), '');
  await transcript(user(1), planner(2, 380000));
  assert.equal((await evaluate()).emit, false);
  assert.equal((await state()).conversations[session].lastTokens, 320000);
});

function runEntry(event, base, payload, { keepOpen = false } = {}) {
  const hook = require('../hooks.json')['archive-manager-context-guard'][event][0];
  const script = hook.command.split(' ')[1];
  const child = spawn(process.execPath, [script], {
    cwd: root,
    env: { ...process.env, USERPROFILE: base, HOME: base, ARCHIVE_MANAGER_DATA_DIR: '', ANTIGRAVITY_EXECUTABLE_DATA_DIR: '' },
  });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', data => { stdout += data; });
  child.stderr.setEncoding('utf8').on('data', data => { stderr += data; });
  if (keepOpen) child.stdin.write(payload);
  else child.stdin.end(payload);
  return once(child, 'close').then(([code]) => ({ code, stdout, stderr }));
}

test('registered entries accept documented JSON, omit metadata to prevent host panic, fail open for bad or stalled stdin, and Stop stays silent', { timeout: 7000 }, async t => {
  const { base, payload, preferences, transcript } = await fixture(t);
  await preferences({ contextGuardMode: 'auto' });
  await transcript(user(1), planner(2, 300000));
  const pre = await runEntry('PreInvocation', base, JSON.stringify(payload));
  assert.equal(pre.code, 0, pre.stderr);
  const systemMessage = JSON.parse(pre.stdout).injectSteps[0].systemMessage;
  assert.equal(systemMessage.metadata, undefined);
  assert.match(systemMessage.systemMessage, /sidecar:\/\//);
  const stop = await runEntry('Stop', base, JSON.stringify(payload));
  assert.equal(stop.code, 0, stop.stderr);
  assert.deepEqual(JSON.parse(stop.stdout), {});
  const invalid = await runEntry('PreInvocation', base, '{private malformed input');
  assert.equal(invalid.code, 0);
  assert.deepEqual(JSON.parse(invalid.stdout), {});
  assert.ok(invalid.stderr);
  assert.doesNotMatch(invalid.stderr, /private/);
  const stalled = await runEntry('PreInvocation', base, '{', { keepOpen: true });
  assert.equal(stalled.code, 0);
  assert.deepEqual(JSON.parse(stalled.stdout), {});
  assert.match(stalled.stderr, /timed out/i);
});

test('concurrent hook processes emit a single reminder and recover a dead-owner lock', async t => {
  const { base, payload, preferences, options, transcript, state, evaluate } = await fixture(t);
  await preferences({ contextGuardMode: 'auto' });
  const departed = spawn(process.execPath, ['-e', '']);
  await once(departed, 'exit');
  const lockPath = join(options.dataDir, `${stateName}.lock`);
  await mkdir(lockPath);
  await writeFile(join(lockPath, `${departed.pid}-00000000-0000-0000-0000-000000000000`), '');
  await transcript(user(1), planner(2, 320000));
  const output = await Promise.all(Array.from({ length: 4 }, () => runEntry('PreInvocation', base, JSON.stringify(payload))));
  for (const entry of output) assert.equal(entry.code, 0, entry.stderr);
  assert.equal(output.filter(entry => JSON.parse(entry.stdout).injectSteps).length, 1);
  assert.equal((await state()).conversations[session].lastTokens, 320000);
  assert.deepEqual(await readdir(options.dataDir), [stateName, 'preferences.json']);
  await mkdir(lockPath);
  await transcript(user(1), planner(2, 320000), planner(3, 360000));
  assert.equal((await evaluate()).level, 'critical');
  assert.deepEqual(await readdir(options.dataDir), [stateName, 'preferences.json']);
});
