import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { buildTransferPrompt, inspectHandoffSnapshot, redactSensitiveText } from '../sidecars/archive_manager/session-handoff.mjs';

test('redacts all URL userinfo when a password contains a raw at sign', () => {
  assert.equal(redactSensitiveText('https://synthetic-user:head@remaining-secret@example.test/path'),
    'https://[REDACTED]@example.test/path');
});

async function rootFor(t) {
  const root = await mkdtemp(join(tmpdir(), 'archive-manager-handoff-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

async function transcript(root, id, rows, filename = 'transcript_full.jsonl') {
  const logs = join(root, 'brain', id, '.system_generated', 'logs');
  await mkdir(logs, { recursive: true });
  const path = join(logs, filename);
  await writeFile(path, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
  return path;
}

const request = (content, source = 'USER_EXPLICIT') => ({ type: 'USER_INPUT', source, content });
const planner = fields => ({ type: 'PLANNER_RESPONSE', ...fields });

test('reads the full log, extracts explicit requests, edit paths and post-checkpoint metrics', async t => {
  const root = await rootFor(t);
  await transcript(root, 'session', [request('compact variant')], 'transcript.jsonl');
  await transcript(root, 'session', [
    request('older request'),
    planner({ input_tokens: 10000, cache_read_tokens: 10000 }),
    { type: 'CHECKPOINT' },
    request('assistant-generated request', 'SYSTEM'),
    request('<USER_REQUEST>keep this</USER_REQUEST><ADDITIONAL_METADATA>discard me</ADDITIONAL_METADATA>'),
    request('<USER_REQUEST>/compact</USER_REQUEST>'),
    request({ parts: [{ text: 'check the result' }] }),
    planner({ model: 'pro', input_tokens: 30, cache_read_tokens: 70, content: 'Verified build', tool_calls: [
      { name: 'write_file', args: { TargetFile: 'D:\\Repo\\src\\index.mjs' } },
      { name: 'edit_file', arguments: JSON.stringify({ file_path: 'D:/Repo/src/index.mjs' }) },
      { name: 'view_file', args: { Path: 'read-only.mjs' } },
      { name: 'apply_patch', args: { patch: '*** Begin Patch\n*** Update File: src/build.mjs\n@@\n*** End Patch' } },
      { name: 'run_command', args: { toolSummary: 'node --test' } },
      { name: 'run_command', args: { CommandLine: `tool --password=${'p'.repeat(140)}` } },
    ], step_index: 27 }),
  ]);
  const snapshot = await inspectHandoffSnapshot(root, 'session');
  assert.equal(snapshot.found, true);
  assert.equal(snapshot.totalSteps, 28);
  assert.equal(snapshot.actualTokens, 100);
  assert.equal(snapshot.cacheHitRate, 70);
  assert.equal(snapshot.lastModel, 'pro');
  assert.equal(snapshot.lastReply, 'Verified build');
  assert.equal(snapshot.compacted, true);
  assert.equal(snapshot.userTurns, 3);
  assert.deepEqual(snapshot.recentUsers, ['older request', 'keep this', 'check the result']);
  assert.deepEqual(snapshot.modifiedFiles, ['src/build.mjs', 'D:/Repo/src/index.mjs']);
  assert.deepEqual(snapshot.recentCommands, ['tool --password=[REDACTED]', 'node --test']);
});

test('ignores old measurements when the latest checkpoint has no subsequent planner metric', async t => {
  const root = await rootFor(t);
  await transcript(root, 'compact-only', [planner({ input_tokens: 300000 }), { type: 'CHECKPOINT' }, request('next task')], 'transcript.jsonl');
  const snapshot = await inspectHandoffSnapshot(root, 'compact-only');
  assert.equal(snapshot.compacted, true);
  assert.equal(snapshot.actualTokens, null);
  assert.equal(snapshot.cacheHitRate, null);
});

test('bounded tail discards a truncated first line and refuses linked files or directories', async t => {
  const root = await rootFor(t);
  const path = await transcript(root, 'valid', [request('old'), request('x'.repeat(2 * 1024 * 1024)), request('safe recent message')]);
  await transcript(root, 'file-link', [request('fallback')], 'transcript.jsonl');
  const linkedFile = join(root, 'brain', 'file-link', '.system_generated', 'logs', 'transcript_full.jsonl');
  try {
    await symlink(path, linkedFile, 'file');
  } catch (error) {
    if (process.platform !== 'win32' || error.code !== 'EPERM') throw error;
    await symlink(dirname(path), linkedFile, 'junction');
  }
  await symlink(join(root, 'brain', 'valid'), join(root, 'brain', 'directory-link'), 'junction');
  const snapshot = await inspectHandoffSnapshot(root, 'valid');
  assert.equal(snapshot.truncated, true);
  assert.deepEqual(snapshot.recentUsers, ['safe recent message']);
  for (const id of ['../valid', 'file-link', 'directory-link']) {
    assert.equal((await inspectHandoffSnapshot(root, id)).found, false, id);
  }
});

test('redacts token families, headers, URL credentials and quoted assignments before truncation', () => {
  const values = [
    'ghp_SyntheticToken123456789', 'github_pat_SyntheticToken123456789',
    'sk-SyntheticToken123456789', 'rk-SyntheticToken123456789', 'pk-SyntheticToken123456789', 'ak-SyntheticToken123456789',
    'AIzaSyntheticToken123456789', 'AKIASyntheticToken123456789',
    'Bearer bare-test-credential', 'Authorization: Basic synthetic-base64',
    '"authorization": "Token auth-test-value"', '"api_key": "multi word secret"',
    'password=short', 'tool --password "quoted argument"',
    'https://url-user:url-pass@example.test/?token=synthetic-query&keep=yes&signature=synthetic-signature',
  ];
  const output = redactSensitiveText(values.join('\n'));
  assert.doesNotMatch(output, /SyntheticToken|bare-test-credential|synthetic-base64|auth-test-value|multi word secret|short|quoted argument|url-user|url-pass|synthetic-query|synthetic-signature/u);
  assert.match(output, /example\.test\/\?token=\[REDACTED\]&keep=yes&signature=\[REDACTED\]/u);
  assert.equal(redactSensitiveText(output), output);
});

test('builds bounded localized same- and cross-workspace prompts with redacted metadata', () => {
  const base = {
    snapshot: {
      recentUsers: ['old request '.repeat(130), 'new ask'],
      modifiedFiles: ['src/main.mjs', ...Array(7).fill('path '.repeat(100))],
      recentCommands: ['node --test', 'output '.repeat(150)],
      lastReply: 'details '.repeat(500),
    },
    source: { id: 'source-1', title: 'Title password=secret-title', summary: 'Summary token=secret-summary', note: 'Local note secret=secret-note' },
    sourceProjectName: 'Source key=secret-project', targetProjectName: 'Target', note: 'Extra password=secret-extra',
  };
  const sameHeaders = new Set();
  const crossHeaders = new Set();
  for (const locale of ['zh-CN', 'en', 'zh-TW', 'ja', 'ko']) {
    const same = buildTransferPrompt({ ...base, locale, sameWorkspace: true });
    const cross = buildTransferPrompt({ ...base, locale, sameWorkspace: false });
    for (const prompt of [same, cross]) {
      assert.ok(prompt.length <= 1500, locale);
      assert.match(prompt, /source-1\/\.system_generated\/logs\/transcript\.jsonl/u);
      assert.match(prompt, /src\/main\.mjs/u);
      assert.match(prompt, /node --test/u);
      assert.match(prompt, /new ask/u);
      assert.doesNotMatch(prompt, /secret-(?:title|summary|note|project|extra)/u);
    }
    const sameHeader = same.split('\n')[0];
    const crossHeader = cross.split('\n')[0];
    assert.doesNotMatch(sameHeader, /Target/u);
    assert.match(crossHeader, /Source.*Target/u);
    sameHeaders.add(sameHeader);
    crossHeaders.add(crossHeader);
  }
  assert.equal(sameHeaders.size, 5);
  assert.equal(crossHeaders.size, 5);
});

test('keeps source and verification clues at the maximum length in every locale', () => {
  const text = 'x'.repeat(2000);
  const id = 'i'.repeat(128);
  const base = {
    source: { id, title: text, summary: text, note: text },
    sourceProjectName: text, targetProjectName: text, note: text,
    snapshot: { recentUsers: [text, text, `latest request ${text}`],
      modifiedFiles: [`src/main.mjs${text}`, ...Array(7).fill(text)],
      recentCommands: [`node --test ${text}`, text, text], lastReply: text },
  };
  for (const locale of ['zh-CN', 'en', 'zh-TW', 'ja', 'ko']) {
    const prompt = buildTransferPrompt({ ...base, locale, sameWorkspace: false });
    assert.ok(prompt.length <= 1500, `${locale}: ${prompt.length}`);
    assert.ok(prompt.endsWith(`/brain/${id}/.system_generated/logs/transcript.jsonl`));
    assert.match(prompt, /latest request/u);
    assert.match(prompt, /src\/main\.mjs/u);
    assert.match(prompt, /node --test/u);
  }
});
