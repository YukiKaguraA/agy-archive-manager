import assert from 'node:assert/strict';
import { test } from 'node:test';
import { indexMessages, matchingMessages } from '../sidecars/archive_manager/message-locator.mjs';

const prompt = (content, stepIndex = 590) => ({ role: 'user', stepIndex, content, timestamp: '2026-12-10T11:00:00Z' });

test('duplicate raw indices remain unique by role, timestamp and fingerprint, never by array position', () => {
  const items = [prompt('PR'), prompt('Pre-release')];
  const index = indexMessages(items);
  const locator = index.locators[1];
  assert.equal(index.resolve(locator), 1);
  assert.notEqual(locator.contentHash, index.locators[0].contentHash);
  assert.equal(indexMessages([prompt('Pre-release', 800)]).resolve(locator), 0);
  assert.equal(indexMessages([prompt('Edited')]).resolve(locator), -1);
  assert.equal(indexMessages([prompt('Pre-release', 3), prompt('Pre-release', 4)]).resolve(locator), -1);
  const duplicates = indexMessages([items[1], items[1]]);
  assert.deepEqual(duplicates.locators, [null, null]);
  assert.equal(duplicates.resolve(locator), -1);
  assert.equal(index.resolve({ ...locator, role: 'assistant' }), -1);
  assert.equal(index.resolve(null), -1);
});

test('message hits limit results, retain visible identity, and never search activity commands', () => {
  const messages = ['apple apple','apple 🍏','pear','apple','APPLE'].map((s,i) => prompt(s,i));
  messages[2].role = 'assistant';
  messages[2].activity = { commands: ['hidden'] };
  const index = indexMessages(messages);
  const result = matchingMessages(messages, index, 'apple', 'literal', 'all');
  assert.deepEqual(result.hits.map(x=>x.locator.stepIndex), [0,1,3]);
  assert.equal(result.hasMore,true);
  assert.equal(matchingMessages(messages, index, 'apple', 'literal', 'assistant').hits.length, 0);
  assert.equal(matchingMessages(messages, index, 'hidden', 'literal', 'all').hits.length, 0);
  assert.equal(matchingMessages(messages, index, 'apple pear', 'keywords', 'all').hits[2].role, 'assistant');
  assert.equal(matchingMessages(messages, index, 'pear', 'literal', 'metadata').hits.length, 0);
});
