import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { createModelsService } from '../sidecars/archive_manager/models-service.mjs';

function model(modelId, label, modelOrAlias, tagTitle) {
  return { modelId, label, modelOrAlias, tagTitle };
}

function status() {
  return { userStatus: { cascadeModelConfigData: {
    defaultOverrideModelConfig: { modelOrAlias: { alias: 'ALIAS_FLASH' } },
    clientModelConfigs: [
      model('flash', 'Flash', { alias: 'ALIAS_FLASH' }, 'Fast'),
      model('pro', 'Pro', { model: 'MODEL_PRO' }),
      model('flash', 'Duplicate', { alias: 'ALIAS_FLASH' }),
      model('custom-test', 'Custom', { model: 'CUSTOM' }),
      model('without-label', ' '),
      model('', 'Without ID'),
    ],
  } } };
}

async function rootFor(t) {
  const root = await mkdtemp(join(tmpdir(), 'archive-manager-models-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

async function transcript(root, id, rows, filename = 'transcript.jsonl') {
  const logs = join(root, 'brain', id, '.system_generated', 'logs');
  await mkdir(logs, { recursive: true });
  const path = join(logs, filename);
  await writeFile(path, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
  return path;
}

function service(agyDir, fetchImpl = async () => Response.json(status())) {
  return createModelsService({ agyDir, lsAddress: '127.0.0.1:41310', csrfToken: 'test-csrf', fetchImpl });
}

test('uses GetUserStatus and parses the official model list and alias default', async t => {
  const models = service(await rootFor(t), async (url, options) => {
    assert.equal(url, 'http://127.0.0.1:41310/exa.language_server_pb.LanguageServerService/GetUserStatus');
    assert.equal(options.method, 'POST');
    const headers = new Headers(options.headers);
    assert.equal(headers.get('connect-protocol-version'), '1');
    assert.equal(headers.get('x-codeium-csrf-token'), 'test-csrf');
    assert.equal(headers.get('x-antigravity-csrf-token'), 'test-csrf');
    assert.deepEqual(JSON.parse(options.body), {});
    assert.equal(options.signal.aborted, false);
    return Response.json(status());
  });
  assert.deepEqual(await models.listOfficialModels(), { ok: true, defaultModelId: 'flash', models: [
    { modelId: 'flash', label: 'Flash', tag: 'Fast', enumValue: 'ALIAS_FLASH', isDefault: true },
    { modelId: 'pro', label: 'Pro', tag: '', enumValue: 'MODEL_PRO', isDefault: false },
  ] });
});

test('shares an in-flight request and keeps the 60-second cache and stale fallback', async t => {
  t.mock.method(Date, 'now', () => timestamp);
  let timestamp = 1000;
  let calls = 0;
  const models = service(await rootFor(t), async () => {
    calls++;
    if (calls !== 1) throw new Error('internal details');
    return Response.json(status());
  });
  const [first, concurrent] = await Promise.all([models.listOfficialModels(), models.listOfficialModels()]);
  assert.deepEqual(first, concurrent);
  timestamp += 59_999;
  assert.deepEqual(await models.listOfficialModels(), first);
  assert.equal(calls, 1);
  timestamp++;
  const stale = await models.listOfficialModels();
  assert.equal(calls, 2);
  assert.equal(stale.ok, false);
  assert.equal(stale.stale, true);
  assert.deepEqual(stale.models, first.models);
  assert.equal(stale.defaultModelId, 'flash');
  assert.doesNotMatch(stale.error, /internal details/u);
  await models.listOfficialModels({ force: true });
  assert.equal(calls, 3);
});

test('tail model detection ignores custom models, an oversized partial row and symlinks', async t => {
  const root = await rootFor(t);
  const real = await transcript(root, 'real', [{ model: 'pro' }, { model: 'custom-remote' }]);
  await transcript(root, 'full-only', [{ model: 'flash' }], 'transcript_full.jsonl');
  await transcript(root, 'oversized', [{ model: 'pro' }, { model: 'flash', content: 'x'.repeat(70_000) }]);
  await transcript(root, 'linked-file', [{ model: 'flash' }], 'transcript_full.jsonl');
  const linkedFile = join(root, 'brain', 'linked-file', '.system_generated', 'logs', 'transcript.jsonl');
  try {
    await symlink(real, linkedFile, 'file');
  } catch (error) {
    if (process.platform !== 'win32' || error.code !== 'EPERM') throw error;
    await symlink(dirname(real), linkedFile, 'junction');
  }
  await symlink(join(root, 'brain', 'real'), join(root, 'brain', 'linked-dir'), 'junction');
  const models = service(root);
  assert.equal(await models.detectSessionLastModel('real'), 'pro');
  assert.equal(await models.detectSessionLastModel('full-only'), 'flash');
  for (const id of ['oversized', 'linked-file', 'linked-dir', '../real', 'NUL']) {
    assert.equal(await models.detectSessionLastModel(id), '', id);
  }
});

test('resolves configured, source, recent active, official default and host models in order', async t => {
  const root = await rootFor(t);
  const models = service(root);
  assert.deepEqual(await models.resolveEffectiveModel(), { modelId: 'flash', label: 'Flash', source: 'default' });
  const source = await transcript(root, 'source', [{ model: 'pro' }]);
  const recent = await transcript(root, 'recent', [{ model: 'flash' }]);
  const removed = await transcript(root, 'removed', [{ model: 'old' }]);
  await utimes(source, 10, 10);
  await utimes(recent, 20, 20);
  await utimes(removed, 30, 30);
  assert.deepEqual(await models.resolveEffectiveModel({ sourceConversationId: 'source' }), { modelId: 'pro', label: 'Pro', source: 'session' });
  assert.deepEqual(await models.resolveEffectiveModel({ sourceConversationId: 'removed' }), { modelId: 'flash', label: 'Flash', source: 'active' });
  assert.deepEqual(await models.resolveEffectiveModel({ preferredModel: 'pro' }), { modelId: 'pro', label: 'Pro', source: 'configured' });
  assert.deepEqual(await models.resolveEffectiveModel({ preferredModel: 'retired' }), { modelId: 'flash', label: 'Flash', source: 'active', fallbackFrom: 'retired' });
  const offline = service(await rootFor(t), async () => new Response(null, { status: 503 }));
  assert.deepEqual(await offline.resolveEffectiveModel({ preferredModel: 'offline-model' }), { modelId: 'offline-model', label: 'offline-model', source: 'configured' });
  assert.deepEqual(await offline.resolveEffectiveModel(), { modelId: '', label: '', source: 'host' });
});
