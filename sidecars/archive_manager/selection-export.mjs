import { indexMessages, validLocator } from './message-locator.mjs';
import { isSafeConversationId } from './conversation-stats.mjs';

export function validateSelection(data, limit, t) {
  const { groups, title } = data;
  const invalid = () => { throw new Error(t('invalidBatchExportSelection')); };
  if (!Array.isArray(groups) || !groups.length) invalid();
  if (groups.length > limit) throw new Error(t('exportBatchLimit',limit));
  if (typeof title !== 'string' || !title.trim() || title.length > 240 ||
      /[<>:"/\\|?*\p{Cc}]|[. ]$/u.test(title) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(title.trim())) {
    throw new Error(t('excerptFilename'));
  }
  if (['wholeTurns','includeNotes'].some(k => data[k] !== undefined && typeof data[k] !== 'boolean')) invalid();
  const ids = new Set();
  for (const group of groups) {
    if (!group || !isSafeConversationId(group.conversationId) || ids.has(group.conversationId)) invalid();
    ids.add(group.conversationId);
    if (Array.isArray(group.locators)) {
      if (groups.length !== 1 || group.bookmarkIds !== undefined || !group.locators.length ||
          data.wholeTurns || data.includeNotes || !group.locators.every(validLocator)) invalid();
    } else if (group.locators !== undefined || !Array.isArray(group.bookmarkIds) || !group.bookmarkIds.length ||
        !group.bookmarkIds.every(id => typeof id === 'string' && id.length && id.length <= 128)) invalid();
  }
}

// Resolve by identity before expanding turns. Only explicitly selected bookmarks
// contribute annotations, even when other bookmarks occur in the same turn.
export function resolveSelection(messages, records, group, wholeTurns) {
  const index = indexMessages(messages);
  const marks = new Map(records.map(b => [b.id,b]));
  const selected = new Set(), annotations = new Map();
  let skipped = 0, bookmarkCount = 0;
  for (const target of group.locators || new Set(group.bookmarkIds)) {
    const record = group.locators ? target : marks.get(target);
    const i = index.resolve(record);
    if (i < 0) { skipped++; continue; }
    selected.add(i);
    if (!group.locators) {
      bookmarkCount++;
      if (!annotations.has(i)) annotations.set(i, []);
      annotations.get(i).push({ label:record.label, note:record.note });
    }
  }
  const result = [];
  for (let start = 0; start < messages.length;) {
    let end = start + 1, include = selected.has(start);
    while (end < messages.length && messages[end].role === 'assistant') {
      if (selected.has(end)) include = true;
      end++;
    }
    if (include) for (let i=start; i<end; i++) {
      if (!wholeTurns && !selected.has(i)) continue;
      const msg = messages[i];
      if (!index.locators[i] || !msg.content.trim()) { skipped++; continue; }
      result.push({ role:msg.role, timestamp:msg.timestamp, content:msg.content,
        activity:msg.activity, annotations:annotations.get(i), locator:index.locators[i] });
    }
    start = end;
  }
  return { messages:result, skipped, bookmarkCount };
}
