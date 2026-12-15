import assert from 'node:assert/strict';
import { test } from 'node:test';
import { indexMessages } from '../sidecars/archive_manager/message-locator.mjs';
import { bookmarkMutation, bookmarkList, replaceBookmarks } from '../sidecars/archive_manager/bookmarks.mjs';

const row = { role: 'user', timestamp: '2026-12-01T10:00:00Z', stepIndex: 590, content: 'secret text' };
const index = indexMessages([row]);
const locator = index.locators[0];
const t = key => key;

test('mutation validates and copies only locator fields, name and note, never user content', () => {
  const { bookmark, records } = bookmarkMutation([], 'add', {
    locator: { ...locator, content: row.content }, label: '😀'.repeat(80), note: ' hi ',
  }, index, t);
  assert.doesNotMatch(JSON.stringify(records), /secret text/);
  assert.equal(bookmark.note, 'hi');
  assert.equal(Array.from(bookmark.label).length, 80);
  assert.equal(bookmarkMutation(records, 'add', { locator }, index, t).bookmark.id, bookmark.id);
  for (const data of [{ label:'😀'.repeat(81) },{ note:'X'.repeat(1001) },{ label:false },{ note:'bad\0control' }]) {
    assert.throws(() => bookmarkMutation(records,'update',{ id: bookmark.id, ...data }, null,t));
  }
  const updated = bookmarkMutation(records,'update',{id: bookmark.id, label:'Keep', createdAt:1},null,t);
  assert.equal(updated.bookmark.createdAt, bookmark.createdAt);
  assert.equal(updated.bookmark.note, 'hi');
  assert.notEqual(records[0].label, updated.bookmark.label);
  assert.equal(bookmarkMutation(updated.records, 'delete', { id: bookmark.id }, null, t).records.length, 0);
});

test('validation blocks forged or stale pointers and oversized metadata without editing cached data', () => {
  assert.throws(() => bookmarkMutation([],'add',{locator: {...locator, contentHash: 'a'.repeat(64)}},index,t));
  assert.throws(() => bookmarkMutation([],'add',{locator},indexMessages([row,row]),t));
  const { records } = bookmarkMutation([],'add',{locator},index,t);
  const previous = { note: 'note', extra: true };
  const store = { conversations:{ x: previous } };
  const next = replaceBookmarks(store,'x',records,t);
  assert.deepEqual(bookmarkList(next.conversations.x), records);
  assert.deepEqual(store.conversations.x, previous);
  const restored = replaceBookmarks(next,'x',[],t);
  assert.equal(Object.getPrototypeOf(restored.conversations), null);
  assert.deepEqual(restored.conversations.x, previous);
  assert.throws(() => replaceBookmarks({conversations:{ x: {note: '𠀀'.repeat(4*1024*1024)} }},'x',records,t));
  assert.deepEqual(bookmarkList({ bookmarks:[null] }), []);
});
