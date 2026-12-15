import { randomUUID } from 'node:crypto';
import { validLocator } from './message-locator.mjs';

// history-query.mjs reads meta.json with the same byte ceiling.
const META_MAX_BYTES = 16 * 1024 * 1024;
const ID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

function validText(value, limit) {
  return typeof value === 'string' && value.length <= limit * 2 && Array.from(value).length <= limit &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value);
}

function validBookmark(record) {
  return validLocator(record) && typeof record.id === 'string' && ID.test(record.id) &&
    validText(record.label, 80) && validText(record.note, 1000) &&
    Number.isSafeInteger(record.createdAt) && Number.isSafeInteger(record.updatedAt);
}

function validCollection(records) {
  return Array.isArray(records) && records.every(validBookmark) &&
    new Set(records.map(record => record.id)).size === records.length;
}

export function bookmarkList(entry) {
  const records = entry?.bookmarks;
  if (!validCollection(records)) return [];
  // Do not forward arbitrary local metadata through the catalog or preview.
  return records.map(({ id, role, timestamp, stepIndex, contentHash, label, note, createdAt, updatedAt }) =>
    ({ id, role, timestamp, stepIndex, contentHash, label, note, createdAt, updatedAt }));
}

function fields(data, previous, t) {
  const label = data.label === undefined ? previous?.label ?? '' : data.label;
  const note = data.note === undefined ? previous?.note ?? '' : data.note;
  if (!validText(label, 80) || !validText(note, 1000)) throw new Error(t('bookmarkInvalid'));
  return { label: label.trim(), note: note.trim() };
}

export function bookmarkMutation(records, operation, data, index, t) {
  if (!validCollection(records)) throw new Error(t('metaInvalidEntry'));
  const now = Date.now();
  if (operation === 'add') {
    const position = index?.resolve(data.locator) ?? -1;
    const locator = index?.locators[position];
    if (!locator) throw new Error(t('bookmarkUnavailable'));
    const existing = records.find(record => index.resolve(record) === position);
    if (existing) return { records, bookmark: existing };
    const bookmark = { id: randomUUID(), ...locator, ...fields(data, null, t), createdAt: now, updatedAt: now };
    return { records: [...records, bookmark], bookmark };
  }
  const previous = records.find(record => record.id === data.id);
  if (!previous) throw new Error(t('bookmarkUnavailable'));
  if (operation === 'delete') return { records: records.filter(record => record !== previous) };
  if (operation !== 'update') throw new Error(t('bookmarkInvalid'));
  const bookmark = { ...previous, ...fields(data, previous, t), updatedAt: now };
  return { records: records.map(record => record === previous ? bookmark : record), bookmark };
}

export function replaceBookmarks(store, id, records, t) {
  const conversations = Object.assign(Object.create(null), store.conversations);
  const entry = { ...conversations[id] };
  if (records.length) entry.bookmarks = records;
  else delete entry.bookmarks;
  if (Object.keys(entry).length) conversations[id] = entry;
  else delete conversations[id];
  const next = { ...store, conversations };
  if (Buffer.byteLength(JSON.stringify(next, null, 2), 'utf8') > META_MAX_BYTES) {
    throw new Error(t('bookmarkTooLarge'));
  }
  return next;
}
