import { closeSync, fstatSync, lstatSync, mkdirSync, openSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { t as translate } from './server-locale.mjs';
import { redactSensitiveText } from './session-handoff.mjs';

const MAX_ROLE_NAME_LENGTH = 32;
const MAX_FILENAME_BYTES = 255;
const STAT_OPTIONS = { bigint: true };

export function normalizeRoleDisplayName(value) {
  if (value == null) return '';
  if (typeof value !== 'string' || /[\p{Cc}\u2028\u2029]/u.test(value)) return null;
  const name = value.replace(/\s+/gu, ' ').trim();
  return [...name].length <= MAX_ROLE_NAME_LENGTH ? name : null;
}

export function formatYamlScalar(value) {
  return JSON.stringify(String(value ?? '').toWellFormed())
    .replace(/[\u007f-\u009f\u2028\u2029\uFFFE\uFFFF]/gu, character =>
      '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0'));
}

function exportText(value, redactSecrets) {
  return redactSecrets === true && typeof value === 'string' ? redactSensitiveText(value) : value;
}

export function buildYamlFrontmatter(meta, { redactSecrets = false } = {}) {
  const scalar = value => formatYamlScalar(exportText(value, redactSecrets));
  const lines = [
    '---',
    `title: ${scalar(meta.title)}`,
    `conversation_id: ${scalar(meta.id)}`,
    `workspace: ${scalar(meta.projectLabel)}`,
    `status: ${formatYamlScalar(meta.archived ? 'archived' : 'active')}`,
  ];
  if (meta.pinned === true) lines.push('pinned: true');
  if (meta.starred === true) lines.push('starred: true');
  if (meta.lastModified) lines.push(`updated: ${scalar(meta.lastModified)}`);
  lines.push(`source: ${scalar(meta.source)}`);
  if (redactSecrets === true) lines.push('redacted: true');
  if (meta.tags?.length) {
    lines.push('tags:', ...meta.tags.map(tag => `  - ${scalar(tag)}`));
  } else {
    lines.push('tags: []');
  }
  if (meta.note) lines.push(`note: ${scalar(meta.note)}`);
  lines.push('---');
  return lines.join('\n');
}

function exportRoleName(value, fallback, redactSecrets) {
  const name = exportText(normalizeRoleDisplayName(value), redactSecrets);
  // Preserve the card label as literal text when Markdown renders the heading.
  return name ? name.replace(/[\\`*_{}\[\]<>#~&]/gu, '\\$&') : fallback;
}

function activityCode(value, redactSecrets) {
  const text = exportText(String(value ?? ''), redactSecrets).replace(/[\p{Cc}\u2028\u2029]+/gu, ' ').trim();
  if (!text) return '';
  const longest = Math.max(0, ...Array.from(text.matchAll(/`+/gu), match => match[0].length));
  const delimiter = '`'.repeat(longest + 1);
  return longest > 0 ? delimiter + ' ' + text + ' ' + delimiter : delimiter + text + delimiter;
}

function exportActivity(activity, { redactSecrets, t }) {
  if (!activity) return [];
  const tools = (activity.tools ?? []).flatMap(({ name, count }) => {
    const label = activityCode(name, redactSecrets);
    return label ? [label + (Number.isSafeInteger(count) && count > 1 ? ' × ' + count : '')] : [];
  });
  const files = (activity.files ?? []).map(({ path, name }) => activityCode(path || name, redactSecrets)).filter(Boolean);
  const commands = (activity.commands ?? []).map(value => activityCode(value, true)).filter(Boolean);
  const count = Number.isSafeInteger(activity.toolCount) && activity.toolCount > 0 ? activity.toolCount : 0;
  if (!count && !tools.length && !files.length && !commands.length) return [];
  const rows = [
    ['exportActivityTools', tools], ['exportActivityFiles', files], ['exportActivityCommands', commands],
  ].filter(([, values]) => values.length);
  return [
    '', '<details>', '<summary>' + t('exportActivitySummary', count, files.length) + '</summary>', '',
    ...rows.map(([key, values]) => '- **' + t(key) + '**: ' + values.join(', ')),
    '', '</details>',
  ];
}

export function buildMarkdownExport(previewData, {
  redactSecrets = false, includeFrontmatter = false, includeActivity = false, preferences = {}, t = translate,
} = {}) {
  const display = value => exportText(value, redactSecrets);
  const lines = [];
  if (includeFrontmatter === true) lines.push(buildYamlFrontmatter(previewData, { redactSecrets }), '');
  lines.push(`# ${display(previewData.title)}`);
  lines.push('');
  lines.push(`- **${t('exportConversationId')}**: \`${display(previewData.id)}\``);
  lines.push(`- **${t('exportProject')}**: ${display(previewData.projectLabel)}`);
  lines.push(`- **${t('exportArchiveStatus')}**: ${t(previewData.archived ? 'exportArchived' : 'exportUnarchived')}`);
  if (previewData.pinned) lines.push(`- **${t('exportPinStatus')}**: ${t('exportPinned')}`);
  if (previewData.starred) lines.push(`- **${t('exportStarStatus')}**: ${t('exportStarred')}`);
  if (previewData.lastModified) lines.push(`- **${t('exportUpdated')}**: ${display(previewData.lastModified)}`);
  if (previewData.tags?.length) lines.push(`- **${t('exportTags')}**: ${previewData.tags.map(tag => `#${display(tag)}`).join(' ')}`);
  if (previewData.note) lines.push(`- **${t('exportNote')}**: ${display(previewData.note)}`);
  lines.push(`- **${t('exportSource')}**: \`${display(previewData.source)}\``);
  for (const warning of previewData.warnings) lines.push(`- **${t('exportWarning')}**: ${display(warning)}`);
  lines.push('', '---', '');

  const userName = exportRoleName(preferences.userDisplayName, `👤 ${t('exportUser')}`, redactSecrets);
  const assistantName = exportRoleName(preferences.assistantDisplayName, `🤖 ${t('exportAssistant')}`, redactSecrets);
  for (const message of previewData.messages) {
    const label = message.role === 'user' ? userName : assistantName;
    const timestamp = message.timestamp ? ` _(${display(message.timestamp)})_` : '';
    lines.push(`## ${label}${timestamp}`, '', display(message.content));
    if (includeActivity === true && message.role === 'assistant') {
      lines.push(...exportActivity(message.activity, { redactSecrets, t }));
    }
    lines.push('', '---', '');
  }
  return lines.join('\n');
}

export function sanitizeFilename(name) {
  const cleaned = String(name || 'conversation')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned || 'conversation';
}

function fitFilename(stem, prefix, suffix) {
  let capacity = MAX_FILENAME_BYTES - Buffer.byteLength(prefix + suffix);
  let shortened = '';
  for (const character of stem.replace(/[\uD800-\uDBFF]$/u, '').toWellFormed()) {
    const bytes = Buffer.byteLength(character);
    if (bytes > capacity) break;
    shortened += character;
    capacity -= bytes;
  }
  return prefix + shortened + suffix;
}

function sameEntry(left, right) {
  return left.dev === right.dev && left.ino === right.ino;
}

function directoryRecord(path) {
  const stat = lstatSync(path, STAT_OPTIONS);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Unsafe Markdown export directory');
  return { path, stat };
}

function checkDirectories(directories) {
  for (const { path, stat } of directories) {
    if (!sameEntry(stat, directoryRecord(path).stat)) throw new Error('Markdown export directory changed');
  }
}

function createExportRoot(exportDir) {
  if (typeof exportDir !== 'string' || !isAbsolute(exportDir) || exportDir.includes('\0')) {
    throw new TypeError('Invalid Markdown export directory');
  }
  const chain = [];
  for (let path = resolve(exportDir); ; path = dirname(path)) {
    chain.unshift(path);
    if (path === dirname(path)) break;
  }
  const directories = [];
  for (const path of chain) {
    if (directories.length) {
      checkDirectories(directories);
      try {
        mkdirSync(path);
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
    }
    directories.push(directoryRecord(path));
  }
  return directories;
}

function createBatchDirectory(root, stem) {
  for (let attempt = 1; ; attempt++) {
    const suffix = attempt > 1 ? `-${attempt}` : '';
    const name = fitFilename(stem, '', suffix).replace(/[. ]+$/u, '');
    const path = join(root.at(-1).path, name);
    checkDirectories(root);
    try {
      mkdirSync(path);
    } catch (error) {
      if (error.code === 'EEXIST') continue;
      throw error;
    }
    return [...root, directoryRecord(path)];
  }
}

function removeOwnedFile(directories, path, stat) {
  try {
    checkDirectories(directories);
    const current = lstatSync(path, STAT_OPTIONS);
    if (current.isFile() && sameEntry(stat, current)) unlinkSync(path);
  } catch {
    // The path may already have been removed or replaced.
  }
}

function writeExclusive(directories, path, markdown) {
  checkDirectories(directories);
  const handle = openSync(path, 'wx');
  let stat;
  try {
    try {
      stat = fstatSync(handle, STAT_OPTIONS);
      checkDirectories(directories);
      const current = lstatSync(path, STAT_OPTIONS);
      if (!current.isFile() || !sameEntry(stat, current)) throw new Error('Markdown export file changed');
      writeFileSync(handle, markdown, 'utf8');
    } finally {
      closeSync(handle);
    }
  } catch (error) {
    if (stat) removeOwnedFile(directories, path, stat);
    throw error;
  }
  return stat;
}

function removeEmptyBatch(directories) {
  checkDirectories(directories);
  rmdirSync(directories.at(-1).path);
}

function inlineMarkdown(value) {
  return String(value ?? '').replace(/[\p{Cc}\u2028\u2029]+/gu, ' ')
    .replace(/[\\`*_{}\[\]<>#~&|]/gu, '\\$&');
}

function relativeLink(filename) {
  return './' + encodeURIComponent(filename).replace(/[!'()*]/gu, character =>
    '%' + character.charCodeAt(0).toString(16).toUpperCase());
}

function buildBatchIndex({ label, files, failed, redactSecrets, includeFrontmatter, includeActivity, exportedAt, t }) {
  const state = enabled => t(enabled === true ? 'exportBatchEnabled' : 'exportBatchDisabled');
  const row = values => `| ${values.join(' | ')} |`;
  const lines = [
    `# ${t('exportBatchIndexTitle')}`, '',
    `- **${t('exportBatchTime')}**: ${exportedAt}`,
    `- **${t('exportBatchScope')}**: ${inlineMarkdown(label || t('exportBatchAllSelected'))}`,
    `- **${t('exportBatchSucceeded')}**: ${files.length}`,
    `- **${t('exportBatchFailed')}**: ${failed.length}`,
    `- **${t('exportBatchRedaction')}**: ${state(redactSecrets)}`,
    `- **${t('exportBatchFrontmatter')}**: ${state(includeFrontmatter)}`,
    ...(includeActivity === true ? [`- **${t('exportBatchActivity')}**: ${state(includeActivity)}`] : []),
    '',
    row([t('exportBatchTitle'), t('exportConversationId'), t('exportProject'), t('exportUpdated')]),
    row(['---', '---', '---', '---']),
  ];
  for (const { filename, id, title, project, updated } of files) {
    lines.push(row([`[${inlineMarkdown(title || id)}](${relativeLink(filename)})`, ...[id, project, updated].map(inlineMarkdown)]));
  }
  if (failed.length) {
    lines.push(
      '', `## ${t('exportBatchFailed')}`, '',
      row([t('exportBatchTitle'), t('exportConversationId'), t('exportBatchError')]),
      row(['---', '---', '---']),
    );
    for (const { id, title, error } of failed) lines.push(row([title, id, error].map(inlineMarkdown)));
  }
  return lines.concat('').join('\n');
}

export function saveBatchMarkdownExport({
  exportDir, label = '', entries, failed = [], redactSecrets = false, includeFrontmatter = false, includeActivity = false,
  preferences = {}, t = translate, now = new Date(),
}) {
  const display = value => exportText(String(value ?? ''), redactSecrets);
  const failures = failed.map(({ id, title, error }) => ({
    id: display(id), ...(title ? { title: display(title) } : {}), error: display(error),
  }));
  const emptyResult = { ok: false, batchDir: null, indexPath: null, exportedCount: 0, failed: failures, files: [] };
  if (!entries.length) return emptyResult;

  const exportedAt = now.toISOString();
  const safeLabel = display(label);
  const tag = sanitizeFilename(safeLabel).replace(/[. ]+$/u, '') || 'conversation';
  const stem = `${exportedAt.slice(0, 10)}_${safeLabel ? `tag-${tag}` : 'export-batch'}`;
  const directories = createBatchDirectory(createExportRoot(exportDir), stem);
  const batchDir = directories.at(-1).path;
  const files = [];
  for (const [index, { previewData, markdown }] of entries.entries()) {
    const id = display(previewData.id);
    const title = display(previewData.title);
    const ordinal = String(index + 1).padStart(3, '0');
    const suffix = `_${sanitizeFilename(id.slice(0, 8))}.md`.toWellFormed();
    const filename = fitFilename(sanitizeFilename(title), `${ordinal}_`, suffix);
    const savedPath = join(batchDir, filename);
    try {
      const stat = writeExclusive(directories, savedPath, markdown ?? buildMarkdownExport(previewData, {
        redactSecrets, includeFrontmatter, includeActivity, preferences, t,
      }));
      files.push({
        id, title, filename, savedPath, stat,
        project: display(previewData.projectLabel),
        updated: display(previewData.lastModified),
      });
    } catch {
      failures.push({ id, title, error: t('exportBatchWriteFailed') });
    }
  }
  if (!files.length) {
    removeEmptyBatch(directories);
    return emptyResult;
  }

  const indexPath = join(batchDir, 'index.md');
  try {
    const indexMarkdown = buildBatchIndex({
      label: safeLabel, files, failed: failures, redactSecrets, includeFrontmatter, includeActivity, exportedAt, t,
    });
    writeExclusive(directories, indexPath, indexMarkdown);
  } catch (error) {
    for (const { savedPath, stat } of files) removeOwnedFile(directories, savedPath, stat);
    try { removeEmptyBatch(directories); } catch {}
    throw error;
  }
  return {
    ok: true, batchDir, indexPath, exportedCount: files.length, failed: failures,
    files: files.map(({ id, title, filename, savedPath }) => ({ id, title, filename, savedPath })),
  };
}

export function buildSelectionMarkdown(entries, title, {
  redactSecrets, includeFrontmatter, includeActivity, includeNotes, preferences, t, exportedAt = new Date().toISOString(),
}) {
  const display = value => exportText(String(value ?? ''),redactSecrets);
  const text = value => inlineMarkdown(display(value));
  const count = entries.reduce((sum,e) => sum+e.messages.length,0);
  const marks = entries.reduce((sum,e) => sum+e.bookmarkCount,0);
  const lines = [];
  if (includeFrontmatter) lines.push('---','title: ' + formatYamlScalar(display(title)),
    'type: conversation-excerpts','exported_at: ' + formatYamlScalar(exportedAt),
    'conversation_count: ' + entries.length,'message_count: ' + count,'---','');
  lines.push('# ' + text(title),'','- ' + t('excerptTime') + ': ' + exportedAt,
    '- ' + t('excerptSessions') + ': ' + entries.length,
    ...(marks ? ['- ' + t('excerptMarks') + ': ' + marks] : []),
    '- ' + t('excerptCount') + ': ' + count,'','---','');
  const roles = {
    user: exportRoleName(preferences.userDisplayName,t('exportUser'),redactSecrets),
    assistant: exportRoleName(preferences.assistantDisplayName,t('exportAssistant'),redactSecrets),
  };
  for (const [i,entry] of entries.entries()) {
    lines.push('## ' + (i+1) + '. ' + text(entry.title),'',
      '- ' + t('exportProject') + ': ' + text(entry.projectLabel),
      '- ' + t('exportConversationId') + ': ' + text(entry.id),
      '- ' + t('exportArchiveStatus') + ': ' + t(entry.archived ? 'exportArchived':'exportUnarchived'),'');
    for (const [j,msg] of entry.messages.entries()) {
      const annotations = includeNotes ? msg.annotations || [] : [];
      const labels = annotations.map(a => a.label).filter(Boolean).map(text);
      lines.push('### ' + (i+1) + '.' + (j+1) + (labels.length ? ' ' + labels.join(' · ') : ''),'');
      for (const a of annotations) if (a.note) lines.push('> ' + t('excerptNote') + ': ' + text(a.note),'');
      lines.push('**' + roles[msg.role] + (msg.timestamp ? ' · ' + text(msg.timestamp) : '') + '**','',display(msg.content));
      if (includeActivity && msg.role === 'assistant') lines.push(...exportActivity(msg.activity,{redactSecrets,t}));
      lines.push('','---','');
    }
  }
  return lines.join('\n');
}

export function saveSelectionMarkdown(exportDir, title, markdown, redactSecrets) {
  const directories = createExportRoot(exportDir);
  const stem = sanitizeFilename(exportText(title,redactSecrets)).replace(/[. ]+$/u,'') || 'excerpts';
  for (let attempt=1; ; attempt++) {
    const filename = fitFilename(stem,'', (attempt > 1 ? '-' + attempt : '') + '.md');
    const savedPath = join(exportDir,filename);
    try { writeExclusive(directories,savedPath,markdown); }
    catch (err) { if (err.code === 'EEXIST') continue; throw err; }
    return {filename,savedPath};
  }
}
