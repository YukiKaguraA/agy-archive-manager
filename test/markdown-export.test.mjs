import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtemp, mkdir, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import {
  buildMarkdownExport, buildYamlFrontmatter, formatYamlScalar, saveBatchMarkdownExport,
} from '../sidecars/archive_manager/markdown-export.mjs';
import { createTranslator } from '../sidecars/archive_manager/server-locale.mjs';

const en = createTranslator('en');
const now = new Date('2026-12-02T04:05:06.000Z');

const preview = {
  id: '11111111-2222-3333-4444-555555555555',
  title: 'Export sample',
  projectLabel: 'Project Alpha',
  archived: true,
  pinned: true,
  starred: true,
  lastModified: '2026-12-02T01:00:00Z',
  tags: ['one', 'two'],
  note: 'Memo',
  source: 'transcript_full',
  warnings: ['A warning'],
  messages: [
    { role: 'user', timestamp: '2026-12-02T01:01:00Z', content: 'Hello **world**.' },
    { role: 'assistant', content: 'Answer\n\nSecond paragraph.' },
  ],
};

function entry(previewData, t = en) {
  return { previewData, markdown: buildMarkdownExport(previewData, { t }) };
}

async function exportRoot(t) {
  const path = await mkdtemp(join(await realpath(tmpdir()), 'archive-manager-export-'));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}

test('preserves the v2.4.2 Markdown bytes when both features are off', () => {
  const result = buildMarkdownExport(preview, { preferences: { userDisplayName: ' Doc *Owner* ' }, t: en });
  assert.equal(result, [
    '# Export sample',
    '',
    '- **Conversation ID**: `11111111-2222-3333-4444-555555555555`',
    '- **Project**: Project Alpha',
    '- **Archive status**: Archived',
    '- **Pin status**: Pinned',
    '- **Star status**: Starred',
    '- **Last updated**: 2026-12-02T01:00:00Z',
    '- **Tags**: #one #two',
    '- **Note**: Memo',
    '- **Transcript source**: `transcript_full`',
    '- **Warning**: A warning',
    '',
    '---',
    '',
    '## Doc \\*Owner\\* _(2026-12-02T01:01:00Z)_',
    '',
    'Hello **world**.',
    '',
    '---',
    '',
    '## 🤖 Assistant',
    '',
    'Answer\n\nSecond paragraph.',
    '',
    '---',
    '',
  ].join('\n'));
});

test('escapes YAML syntax, line separators, and control characters in quoted scalars', () => {
  const input = '# Title: "a"\\b\r\n\t\0\x1f\x7f\u0085\u2028\u2029 😀';
  const scalar = formatYamlScalar(input);
  assert.equal(scalar, '"# Title: \\"a\\"\\\\b\\r\\n\\t\\u0000\\u001f\\u007f\\u0085\\u2028\\u2029 😀"');
  assert.equal(JSON.parse(scalar), input);
});

test('makes folded assistant activity opt-in and keeps embedded markup and credentials inert', () => {
  const activity = {
    toolCount: 3, tools: [{ name: 'read_file', count: 2 }, { name: 'edit_file', count: 1 }],
    files: [{ name: 'sample.mjs', path: '/tmp/sample.mjs' }, { name: '\x60tag>doc', path: '/tmp/token=synthetic-path-secret' }],
    commands: ['echo token=synthetic-command-secret\n</details> \x60next\x60'],
  };
  const input = { ...preview, messages: preview.messages.map(message => ({ ...message, activity })) };
  assert.equal(buildMarkdownExport(input, { t: en }), buildMarkdownExport(preview, { t: en }));
  assert.equal(buildMarkdownExport(input, { t: en, includeActivity: false }), buildMarkdownExport(preview, { t: en }));
  const result = buildMarkdownExport(input, { t: en, includeActivity: true, redactSecrets: true });
  assert.equal(result.match(/<details>/gu)?.length, 1);
  assert.match(result, /<summary>.*3.*2.*<\/summary>/u);
  assert.match(result, /\x60read_file\x60 × 2/);
  assert.match(result, /\x60\/tmp\/sample\.mjs\x60/);
  assert.doesNotMatch(result, /synthetic-(?:command|path)-secret/);
  assert.match(result, /\x60\x60 .*<\/details> \x60next\x60 \x60\x60/u);
  assert.doesNotMatch(buildMarkdownExport(input, { t: en, includeActivity: true }), /synthetic-command-secret/u);
});

test('adds YAML frontmatter with structured tags and only applicable optional fields', () => {
  const data = { ...preview, title: 'Heading: "quoted"', note: 'a\nb', archived: false, pinned: false };
  const header = buildYamlFrontmatter(data, { redactSecrets: false });
  assert.equal(header, [
    '---',
    'title: "Heading: \\"quoted\\""',
    'conversation_id: "11111111-2222-3333-4444-555555555555"',
    'workspace: "Project Alpha"',
    'status: "active"',
    'starred: true',
    'updated: "2026-12-02T01:00:00Z"',
    'source: "transcript_full"',
    'tags:',
    '  - "one"',
    '  - "two"',
    'note: "a\\nb"',
    '---',
  ].join('\n'));
  const result = buildMarkdownExport(data, { includeFrontmatter: true, t: en });
  assert.ok(result.startsWith(`${header}\n\n# Heading: "quoted"`));
  assert.match(buildYamlFrontmatter({ ...data, tags: [], note: '' }), /^tags: \[\]$/m);
});

test('redacts credentials in all rendered conversation metadata, headings, and messages', () => {
  const values = [
    'ghp_synthetic123456', 'sk-projectsynth12345', 'AIzaSynthetic123456',
    'opaque-bearer-value', 'test-url-password', 'query-credential', 'ghp_display123456',
  ];
  const data = {
    ...preview,
    title: values[0],
    note: `Use ${values[1]}`,
    projectLabel: values[2],
    tags: [values[0]],
    warnings: [`https://example.invalid?token=${values[5]}`],
    messages: [
      { role: 'user', timestamp: 'now', content: `Bearer ${values[3]}` },
      { role: 'assistant', content: `https://name:${values[4]}@example.invalid/path` },
    ],
  };
  const markdown = buildMarkdownExport(data, {
    redactSecrets: true, includeFrontmatter: true, t: en, preferences: { userDisplayName: values[6] },
  });
  for (const value of values) assert.ok(!markdown.includes(value));
  assert.match(markdown, /^redacted: true$/m);
  assert.match(markdown, /Bearer \[REDACTED\]/u);
  assert.match(markdown, /https:\/\/\[REDACTED\]@example\.invalid\/path/u);
  assert.equal(data.title, values[0]);
});

test('creates exclusive batch directories with correctly escaped links in input order', async (t) => {
  const exportDir = await exportRoot(t);
  const title = '[Close] (plan) | 100% #1\nnext';
  const entries = [entry({ ...preview, title }), entry({ ...preview, title, id: 'bbbbbbbb-second' })];
  const args = { exportDir, label: 'topic.', entries, failed: [{ id: 'broken', error: 'Reading | failed\nagain' }], t: en, now };
  const first = saveBatchMarkdownExport(args);
  const second = saveBatchMarkdownExport(args);
  assert.equal(basename(first.batchDir), '2026-12-02_tag-topic');
  assert.equal(basename(second.batchDir), '2026-12-02_tag-topic-2');
  assert.equal(first.exportedCount, 2);
  assert.deepEqual(first.files.map(file => file.id), [preview.id, 'bbbbbbbb-second']);
  assert.deepEqual(first.files.map(file => file.filename.slice(0, 4)), ['001_', '002_']);
  const index = await readFile(first.indexPath, 'utf8');
  assert.ok(index.includes('Reading \\| failed again'));
  assert.ok(index.includes('\\[Close\\] (plan) \\| 100% \\#1 next'));
  const paths = [...index.matchAll(/\]\(\.\/([^\s)]+)\)/gu)].map(([, path]) => decodeURIComponent(path));
  assert.deepEqual(paths, first.files.map(file => file.filename));
  assert.equal(await readFile(first.files[0].savedPath, 'utf8'), entries[0].markdown);
});

test('fits long Unicode filenames and collision suffixes within filesystem component limits', async (t) => {
  const exportDir = await exportRoot(t);
  const label = '长'.repeat(80);
  const entries = [entry({ ...preview, title: '文'.repeat(80) })];
  const args = { exportDir, label, entries, t: en, now };
  const first = saveBatchMarkdownExport(args);
  const second = saveBatchMarkdownExport(args);
  assert.equal(first.exportedCount, 1);
  assert.equal(second.exportedCount, 1);
  assert.ok(Buffer.byteLength(basename(second.batchDir)) <= 255);
  assert.ok(Buffer.byteLength(first.files[0].filename) <= 255);
  assert.ok(!first.files[0].filename.includes('\uFFFD'));
});

test('localizes the batch index in all five supported languages', async (t) => {
  const exportDir = await exportRoot(t);
  const titles = new Set();
  for (const locale of ['zh-CN', 'en', 'zh-TW', 'ja', 'ko']) {
    const translate = createTranslator(locale);
    const { indexPath } = saveBatchMarkdownExport({
      exportDir, entries: [entry(preview, translate)], t: translate, now,
    });
    const index = await readFile(indexPath, 'utf8');
    const title = translate('exportBatchIndexTitle');
    assert.ok(title && index.startsWith(`# ${title}\n`));
    assert.ok(!index.includes('undefined'));
    titles.add(title);
  }
  assert.equal(titles.size, 5);
});

test('redacts batch filenames, labels, records, and index before writing them', async (t) => {
  const exportDir = await exportRoot(t);
  const label = 'ghp_syntheticlabel123';
  const title = 'sk-synthetictitle123';
  const id = 'ghp_syntheticid123';
  const error = 'Bearer synthetic-failure-value';
  const previewData = { ...preview, id, title };
  const result = saveBatchMarkdownExport({
    exportDir, label, entries: [{ previewData, markdown: buildMarkdownExport(previewData, { t: en, redactSecrets: true }) }],
    failed: [{ id, title, error }], redactSecrets: true, t: en, now,
  });
  const output = [JSON.stringify(result), await readFile(result.indexPath, 'utf8'), await readFile(result.files[0].savedPath, 'utf8')].join('\n');
  for (const secret of [label, title, id, 'ghp_synt', 'synthetic-failure-value']) assert.ok(!output.includes(secret));
});

test('rejects linked export roots and skips a linked batch name without touching its target', async (t) => {
  const root = await exportRoot(t);
  const outside = join(root, 'outside');
  const exportDir = join(root, 'exports');
  const linkedRoot = join(root, 'linked');
  await mkdir(outside);
  await mkdir(exportDir);
  const type = process.platform === 'win32' ? 'junction' : 'dir';
  await symlink(outside, linkedRoot, type);
  await symlink(outside, join(exportDir, '2026-12-02_export-batch'), type);
  const args = { entries: [entry(preview)], t: en, now };
  assert.throws(() => saveBatchMarkdownExport({ ...args, exportDir: linkedRoot }));
  assert.throws(() => saveBatchMarkdownExport({ ...args, exportDir: join(linkedRoot, 'nested') }));
  const result = saveBatchMarkdownExport({ ...args, exportDir });
  assert.equal(basename(result.batchDir), '2026-12-02_export-batch-2');
  assert.deepEqual(await readdir(outside), []);
});

test('continues after a per-file disk failure and cleans up the failed partial file', async (t) => {
  const exportDir = await exportRoot(t);
  const originalWrite = fs.writeFileSync;
  const stub = t.mock.method(fs, 'writeFileSync', (fd, content, encoding) => {
    if (!content.startsWith('# Partial failure')) return originalWrite(fd, content, encoding);
    originalWrite(fd, 'partial', encoding);
    throw Object.assign(new Error('disk is full'), { code: 'ENOSPC' });
  });
  syncBuiltinESMExports();
  let result;
  try {
    result = saveBatchMarkdownExport({
      exportDir, entries: [entry({ ...preview, title: 'Partial failure' }), entry(preview)], t: en, now,
    });
  } finally {
    stub.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(result.exportedCount, 1);
  assert.equal(result.failed[0].title, 'Partial failure');
  assert.equal(result.failed[0].error, en('exportBatchWriteFailed'));
  assert.deepEqual((await readdir(result.batchDir)).sort(), [result.files[0].filename, 'index.md'].sort());
});

test('returns no batch directory when every conversation failed to load', async (t) => {
  const exportDir = await exportRoot(t);
  await writeFile(join(exportDir, 'unrelated.md'), 'preserve it');
  const result = saveBatchMarkdownExport({ exportDir, entries: [], failed: [{ id: 'failed', error: 'unavailable' }], t: en, now });
  assert.deepEqual(result, {
    ok: false, batchDir: null, indexPath: null, exportedCount: 0, failed: [{ id: 'failed', error: 'unavailable' }], files: [],
  });
  assert.deepEqual(await readdir(exportDir), ['unrelated.md']);
});

test('rolls back files owned by the batch if writing the index fails', async (t) => {
  const exportDir = await exportRoot(t);
  const originalWrite = fs.writeFileSync;
  const stub = t.mock.method(fs, 'writeFileSync', (fd, content, encoding) => {
    if (!content.startsWith(`# ${en('exportBatchIndexTitle')}\n`)) return originalWrite(fd, content, encoding);
    originalWrite(fd, 'partial index', encoding);
    throw Object.assign(new Error('disk is full'), { code: 'ENOSPC' });
  });
  syncBuiltinESMExports();
  try {
    assert.throws(() => saveBatchMarkdownExport({
      exportDir, entries: [entry(preview)], t: en, now,
    }), { code: 'ENOSPC' });
  } finally {
    stub.mock.restore();
    syncBuiltinESMExports();
  }
  assert.deepEqual(await readdir(exportDir), []);
});
