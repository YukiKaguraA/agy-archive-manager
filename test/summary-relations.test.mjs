import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  classifyConversationSummary, isHiddenAuxiliarySession, readRawSummaryFields,
} from '../sidecars/archive_manager/summary-relations.mjs';

const root = '01234567-89ab-cdef-0123-456789abcdef';
const child = 'abcdef01-2345-6789-0123-456789abcdef';
const bytes = (tag, value) => {
  const body = Buffer.from(value);
  return Buffer.concat([Buffer.from(tag < 16 ? [tag * 8 + 2, body.length] : [tag * 8 + 2, 1, body.length]), body]);
};

test('reads a standalone fork and an auxiliary side question from native wire fields', () => {
  const fork = bytes(24, root.toUpperCase());
  assert.deepEqual(classifyConversationSummary({ raw_summary: fork, nesting_depth: 0 }, child), {
    isSubagent: false, isSideQuestion: false, forkParentId: root, isStandaloneFork: true, nestingDepth: 0,
  });
  const sideQuestion = classifyConversationSummary({ raw_summary: Buffer.concat([fork, Buffer.from([176, 1, 22])]) }, child);
  assert.equal(sideQuestion.isSideQuestion, true);
  assert.equal(isHiddenAuxiliarySession(sideQuestion), true);
  assert.equal(sideQuestion.isStandaloneFork, false);
});

test('matching fork provenance can be repeated in the parent field without making a subagent', () => {
  const raw_summary = bytes(24, root);
  const metadata = { parentConversationId: root.toUpperCase(), nestingDepth: 0 };
  assert.equal(classifyConversationSummary({ raw_summary, parent_conversation_id: root, metadata }, child).isStandaloneFork, true);
  assert.equal(classifyConversationSummary({ raw_summary, parent_conversation_id: root, nesting_depth: 1 }, child).isSubagent, true);
  assert.equal(classifyConversationSummary({ raw_summary, parent_conversation_id: 'different-parent' }, child).isSubagent, true);
});

test('combines optional indexed and live relationship evidence, without exposing self references', () => {
  const metadata = bytes(17, Buffer.concat([bytes(6, root), bytes(5, root), Buffer.from([136, 1, 2])]));
  assert.equal(readRawSummaryFields(metadata).metaRootId, root);
  for (const row of [
    { raw_summary: metadata }, { raw_summary: Buffer.from([160, 1, 16]) },
    { nesting_depth: 1 }, { source: 'CORTEX_TRAJECTORY_SOURCE_SUBAGENT' },
    { metadata: { parentConversationId: 'old-parent', nestingDepth: 1 } },
  ]) assert.equal(classifyConversationSummary(row, child).isSubagent, true);
  assert.equal(classifyConversationSummary({ source: 'CORTEX_TRAJECTORY_SOURCE_SUBAGENT', raw_summary: bytes(24, root) }, child).isStandaloneFork, false);
  const self = classifyConversationSummary({ raw_summary: bytes(24, child), metadata: { parentConversationId: child.toUpperCase() } }, child);
  assert.equal(self.forkParentId, '');
  assert.equal(isHiddenAuxiliarySession(self), false);
});

test('skips unrelated wire fields and safely stops on invalid or clipped summaries', () => {
  const unrelated = Buffer.from([9, 1, 2, 3, 4, 5, 6, 7, 8, 21, 1, 2, 3, 4]);
  assert.equal(readRawSummaryFields(Buffer.concat([unrelated, bytes(24, root)])).forkParentId, root);
  for (const value of ['invalid', Buffer.from([194, 1, 36, 1]), Buffer.from([11]), Buffer.alloc(4 * 1024 * 1024 + 1)]) {
    assert.equal(classifyConversationSummary({ raw_summary: value }, child).forkParentId, '');
  }
});
