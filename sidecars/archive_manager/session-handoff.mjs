import { createTranslator } from './server-locale.mjs';
import { isSafeConversationId, readTranscriptTail, readTranscriptUpToStep } from './transcript-tail.mjs';

const MAX_PROMPT_LENGTH = 1500;
const WRITE_TOOLS = new Set(['edit_file', 'write_file', 'write_to_file', 'replace_file_content', 'multi_replace_file_content', 'apply_patch']);
const PATH_KEYS = ['Path', 'path', 'TargetFile', 'targetFile', 'filePath', 'file_path', 'AbsolutePath', 'absolutePath'];
const QUERY_SECRET = /^(?:[a-z][a-z0-9_-]{0,72}[_-])?(?:api[_-]?key|token|auth|signature|sig|key|secret|password)$/iu;
const SENSITIVE_VALUE = /\[REDACTED(?:_[A-Z]+)*\]|"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|[^\s'"`&,;<>\])}]+/u;
const NAMED_SECRET = new RegExp(String.raw`\b((?:[a-z][a-z0-9_-]{0,72}[_-])?(?:api[_-]?key|token|secret|password|passwd|key)["']?[ \t]*[:=][ \t]*)(?:${SENSITIVE_VALUE.source})`, 'giu');
const SECRET_FLAG = new RegExp(String.raw`(--(?:api[-_]?key|(?:access[-_]?)?token|secret|password|passwd)\s+)(?:${SENSITIVE_VALUE.source})`, 'giu');

export function redactSensitiveText(text) {
  if (typeof text !== 'string') return '';
  return text
    .replace(/(\bhttps?:\/\/)([^\s/?#<>\\]+)/giu, (match, scheme, authority) => {
      const separator = authority.lastIndexOf('@');
      return separator < 0 ? match : scheme + '[REDACTED]@' + authority.slice(separator + 1);
    })
    .replace(/([?&])([^=?&#\s'"`]+)=([^&#\s'"`<>]+)/gu, (match, separator, field) => {
      let key = field;
      try { key = decodeURIComponent(field); } catch {}
      return QUERY_SECRET.test(key) ? `${separator}${field}=[REDACTED]` : match;
    })
    .replace(/(\bauthorization["']?\s*[:=]\s*)(?:"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|[^'"`\r\n]+)/giu, '$1[REDACTED]')
    .replace(/(\bBearer\s+)(?:\[REDACTED\]|"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|[^\s'"`&,;<>\])}]+)/giu, '$1[REDACTED]')
    .replace(SECRET_FLAG, '$1[REDACTED]')
    .replace(NAMED_SECRET, '$1[REDACTED]')
    .replace(/\b(?:ghp_|github_pat_)[A-Za-z0-9_]{8,}/g, '[REDACTED_GH_TOKEN]')
    .replace(/\b(?:sk|rk|pk|ak)-[A-Za-z0-9_-]{8,}/g, '[REDACTED_API_KEY]')
    .replace(/\b(?:AIza|AKIA)[A-Za-z0-9_-]{12,}/g, '[REDACTED_KEY]');
}

function clip(text, maxLength) {
  if (text.length <= maxLength) return text;
  return text.slice(0, maxLength - 1).replace(/[\uD800-\uDBFF]$/u, '').trimEnd() + '…';
}

function cleanText(text, maxLength) {
  return clip(redactSensitiveText(text).replace(/\s+/gu, ' ').trim(), maxLength);
}

function messageText(content, maxLength) {
  const raw = typeof content === 'string' ? content : content?.text ??
    (Array.isArray(content?.parts) ? content.parts.map(part => typeof part?.text === 'string' ? part.text : '').join('\n') : '');
  if (typeof raw !== 'string') return '';
  const unwrapped = raw
    .replace(/<(ADDITIONAL_METADATA|USER_SETTINGS_CHANGE|SYSTEM_MESSAGE|CONTEXT_SUMMARY)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/giu, '')
    .replace(/<\/?USER_REQUEST\b[^>]*>/giu, '');
  return cleanText(unwrapped, maxLength);
}

export function normalizeToolName(call) {
  return typeof call?.name === 'string' ? call.name.toLowerCase() : '';
}

export function isWriteTool(name) {
  return WRITE_TOOLS.has(name);
}

export function toolArgs(call) {
  const raw = call?.args ?? call?.arguments;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {}
  }
  return {};
}

export function* filePaths(args, tool) {
  for (const key of PATH_KEYS) {
    if (typeof args[key] === 'string') yield args[key];
  }
  if (Array.isArray(args.edits)) {
    for (const edit of args.edits) {
      if (typeof edit?.path === 'string') yield edit.path;
    }
  }
  if (tool !== 'apply_patch') return;
  const patch = args.patch ?? args.Patch ?? args.input ?? args.Input ?? args.patchText;
  if (typeof patch !== 'string') return;
  for (const match of patch.matchAll(/^\*\*\* (?:(?:Add|Update|Delete) File|Move to):[ \t]*([^\r\n]+)/gmu)) {
    yield match[1];
  }
}

export function normalizedPath(path) {
  let value = path.trim();
  if (value.startsWith('"') && value.endsWith('"')) {
    try {
      const unquoted = JSON.parse(value);
      if (typeof unquoted === 'string') value = unquoted;
    } catch {}
  }
  if (/[\x00-\x1F\x7F]/u.test(value)) return '';
  return value.replace(/\\/g, '/');
}

function addRecentTools(calls, snapshot, seenFiles) {
  if (!Array.isArray(calls)) return;
  const { modifiedFiles, recentCommands } = snapshot;
  for (let index = calls.length - 1; index >= 0; index--) {
    const call = calls[index];
    const name = normalizeToolName(call);
    if (name === 'run_command' && recentCommands.length < 3) {
      const args = toolArgs(call);
      const summary = cleanText(args.toolSummary ?? call.toolSummary, 100);
      const command = summary || cleanText(args.CommandLine ?? args.command ?? args.commandLine, 100);
      if (command && !recentCommands.includes(command)) recentCommands.push(command);
    } else if (isWriteTool(name) && modifiedFiles.length < 8) {
      for (const rawPath of filePaths(toolArgs(call), name)) {
        const path = normalizedPath(rawPath);
        const identity = process.platform === 'win32' || /^(?:[a-z]:\/|\/\/)/iu.test(path) ? path.toLowerCase() : path;
        if (!path || seenFiles.has(identity)) continue;
        seenFiles.add(identity);
        const displayedPath = cleanText(path, 160);
        if (displayedPath && !modifiedFiles.includes(displayedPath)) modifiedFiles.push(displayedPath);
        if (modifiedFiles.length === 8) break;
      }
    }
    if (modifiedFiles.length === 8 && recentCommands.length === 3) break;
  }
}

function count(value) {
  if (typeof value === 'string' && /^\d+$/u.test(value)) value = Number(value);
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export async function inspectHandoffSnapshot(agyDir, conversationId, { upToStepIndex = null, filenames, expectedBoundary } = {}) {
  const fork = upToStepIndex !== null;
  const log = fork ? await readTranscriptUpToStep(agyDir, conversationId, upToStepIndex, { filenames, expectedBoundary })
    : await readTranscriptTail(agyDir, conversationId);
  const found = fork ? log?.boundaryFound === true : Boolean(log);
  const snapshot = {
    found, truncated: log?.truncated ?? false, forkedUpToStep: found ? upToStepIndex : null,
    recentUsers: [], modifiedFiles: [], recentCommands: [], lastReply: '', lastModel: '',
    actualTokens: null, cacheHitRate: null, totalSteps: 0, userTurns: 0, compacted: false,
  };
  if (!found) return snapshot;

  const { rows } = log;
  const lastCheckpoint = rows.findLastIndex(row => row.type === 'CHECKPOINT');
  snapshot.compacted = lastCheckpoint >= 0;
  let latestStep = null;
  const seenFiles = new Set();
  const seenTurns = new Set();
  for (let index = rows.length - 1; index >= 0; index--) {
    const row = rows[index];
    latestStep ??= count(row.step_index);
    if (row.type === 'PLANNER_RESPONSE') {
      snapshot.lastModel ||= cleanText(row.model, 128);
      snapshot.lastReply ||= messageText(row.content ?? row.text, 220);
      if (snapshot.actualTokens === null && index > lastCheckpoint) {
        const input = count(row.input_tokens);
        const cache = count(row.cache_read_tokens);
        if (input !== null || cache !== null) {
          const total = (input ?? 0) + (cache ?? 0);
          if (Number.isSafeInteger(total)) {
            snapshot.actualTokens = total;
            snapshot.cacheHitRate = total > 0 ? Math.round((cache ?? 0) / total * 100) : 0;
          }
        }
      }
      addRecentTools(row.tool_calls, snapshot, seenFiles);
    } else if (row.type === 'USER_INPUT' && row.source === 'USER_EXPLICIT') {
      const user = messageText(row.content ?? row.text, 180);
      const step = count(row.step_index);
      if (user === '/compact' || (step !== null && seenTurns.has(step))) continue;
      if (step !== null) seenTurns.add(step);
      snapshot.userTurns++;
      if (user && snapshot.recentUsers.length < 3) snapshot.recentUsers.push(user);
    }
  }
  snapshot.totalSteps = latestStep === null ? rows.length : latestStep + 1;
  snapshot.recentUsers.reverse();
  return snapshot;
}

function excerptList(values, entries, maxLength) {
  return (Array.isArray(values) ? values.slice(0, entries) : []).map(value => cleanText(value, maxLength)).filter(Boolean);
}

export function buildTransferPrompt({
  snapshot = {}, source = {}, sourceProjectName, targetProjectName, sameWorkspace, note, locale,
  upToStepIndex = snapshot.forkedUpToStep ?? null, forkTurnLabel = '',
}) {
  const t = createTranslator(locale);
  const from = cleanText(sourceProjectName, 80) || t('unassignedProject');
  const to = cleanText(targetProjectName, 80) || t('unassignedProject');
  const fork = Number.isSafeInteger(upToStepIndex) && upToStepIndex >= 0;
  const turnLabel = fork && (cleanText(forkTurnLabel, 40) || (snapshot.userTurns > 0 && !snapshot.truncated
    ? t('handoffTurnLabel', snapshot.userTurns) : t('handoffStepLabel', upToStepIndex)));
  const header = fork
    ? (sameWorkspace ? t('handoffHeaderForkSame', from, turnLabel) : t('handoffHeaderForkCross', from, to, turnLabel))
    : (sameWorkspace ? t('handoffHeaderSame', from) : t('handoffHeaderCross', from, to));
  const id = isSafeConversationId(source.id) ? redactSensitiveText(source.id) : '';
  const footer = id && !fork ? t('handoffFooterHint', `~/.gemini/antigravity/brain/${id}/.system_generated/logs/transcript.jsonl`) : '';
  let title = fork ? '' : cleanText(source.title, 150) || t('untitled');
  let summary = fork ? '' : cleanText(source.summary, 195);
  let localNote = fork ? '' : cleanText(source.note ?? source.localNote, 150);
  let extra = cleanText(note, 165);
  let reply = cleanText(snapshot.lastReply, 220);
  const requests = excerptList(Array.isArray(snapshot.recentUsers) ? snapshot.recentUsers.slice(-3) : [], 3, 180);
  const files = excerptList(snapshot.modifiedFiles, 8, 160);
  const commands = excerptList(snapshot.recentCommands, 3, 100);
  const render = () => [
    header,
    title && t('handoffTitleLine', title),
    id && t('handoffIdLine', id),
    summary && t('handoffSummaryLine', summary),
    localNote && t('handoffNoteLine', localNote),
    requests.length && t('handoffRecentRequests', requests),
    files.length && t('handoffModifiedFiles', files),
    commands.length && t('handoffRecentCommands', commands),
    reply && t('handoffLastProgress', reply),
    extra && t('handoffExtraNote', extra),
    footer,
  ].filter(Boolean).join('\n');
  const overflow = () => render().length > MAX_PROMPT_LENGTH;
  while (requests.length > 1 && overflow()) requests.shift();
  if (overflow()) reply = clip(reply, 90);
  while (files.length > 1 && overflow()) files.pop();
  while (commands.length > 1 && overflow()) commands.pop();
  if (overflow()) {
    title = clip(title, 80);
    summary = clip(summary, 90);
    localNote = clip(localNote, 80);
    extra = clip(extra, 100);
  }
  if (overflow()) {
    reply = '';
    summary = clip(summary, 65);
    localNote = clip(localNote, 65);
    extra = clip(extra, 75);
  }
  const prompt = render();
  if (prompt.length <= MAX_PROMPT_LENGTH) return prompt;
  const suffix = footer ? '\n' + footer : '';
  const body = suffix ? prompt.slice(0, -suffix.length) : prompt;
  return clip(body, MAX_PROMPT_LENGTH - suffix.length) + suffix;
}
