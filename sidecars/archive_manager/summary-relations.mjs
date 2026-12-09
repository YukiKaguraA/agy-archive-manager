export const MAX_SUMMARY_BYTES = 4 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const decoder = new TextDecoder();

export function normalizeUuid(raw) {
  const value = typeof raw === 'string' ? raw.trim() : '';
  return UUID.test(value) ? value.toLowerCase() : '';
}

function scanWire(bytes, visit) {
  let offset = 0;
  function readVarint() {
    let value = 0n;
    for (let i = 0; i < 10 && offset < bytes.length; i++) {
      const byte = bytes[offset++];
      if (i === 9 && byte > 1) return null;
      value |= BigInt(byte & 127) << BigInt(i * 7);
      if (!(byte & 128)) return value;
    }
    return null;
  }

  while (offset < bytes.length) {
    const key = readVarint();
    if (key === null || key < 8n || key > 0xffffffffn) break;
    const tag = Number(key >> 3n);
    const wire = Number(key & 7n);
    if (wire === 0) {
      const value = readVarint();
      if (value === null) break;
      visit(tag, wire, value);
    } else if (wire === 2) {
      const length = readVarint();
      if (length === null || length > BigInt(bytes.length - offset)) break;
      const end = offset + Number(length);
      visit(tag, wire, bytes.subarray(offset, end));
      offset = end;
    } else if (wire === 1 || wire === 5) {
      offset += wire === 1 ? 8 : 4;
    } else {
      break;
    }
  }
}

function wireId(bytes) {
  return bytes.length === 36 ? normalizeUuid(decoder.decode(bytes)) : '';
}

export function readRawSummaryFields(rawSummary) {
  const result = { sourceNum: 0, trajectoryType: 0, forkParentId: '', metaParentId: '', metaRootId: '', metaDepth: 0 };
  if (!(rawSummary instanceof Uint8Array) || rawSummary.length > MAX_SUMMARY_BYTES) return result;
  scanWire(rawSummary, (tag, wire, value) => {
    if (tag === 20 && wire === 0) result.sourceNum = Number(BigInt.asUintN(32, value));
    if (tag === 22 && wire === 0) result.trajectoryType = Number(BigInt.asUintN(32, value));
    if (tag === 24 && wire === 2) result.forkParentId = wireId(value);
    if (tag === 17 && wire === 2) {
      scanWire(value, (field, type, metadata) => {
        if (field === 5 && type === 2) result.metaParentId = wireId(metadata);
        if (field === 6 && type === 2) result.metaRootId = wireId(metadata);
        if (field === 17 && type === 0) result.metaDepth = Math.max(0, Number(BigInt.asIntN(32, metadata)));
      });
    }
  });
  return result;
}

function positiveDepth(value) {
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

export function readIndexedRelationship(row) {
  const { parent_conversation_id, nesting_depth, source, raw_summary } = row;
  return { parent_conversation_id, nesting_depth, source, fields: readRawSummaryFields(raw_summary) };
}

export function classifyConversationSummary(row, selfId = '', indexed = null) {
  const { sourceNum, trajectoryType, forkParentId: indexedForkParent, metaParentId, metaDepth } =
    indexed?.fields ?? readRawSummaryFields(row?.raw_summary);
  const metadata = row?.metadata;
  const self = String(selfId).trim().toLowerCase();
  const forkParentId = [indexedForkParent, normalizeUuid(row?.forkParentId), normalizeUuid(metadata?.forkParentId)]
    .find(id => id && id !== self) || '';
  const isSideQuestion = trajectoryType === 22 || [row?.trajectoryType, metadata?.trajectoryType]
    .some(value => value === 22 || value === 'CORTEX_TRAJECTORY_TYPE_SIDE_QUESTION');
  const explicitSubagentSource = sourceNum === 16 || [indexed?.source, row?.source, metadata?.source]
    .some(value => value === 16 || (typeof value === 'string' && value.trim() === 'CORTEX_TRAJECTORY_SOURCE_SUBAGENT'));
  const nestingDepth = Math.max(positiveDepth(indexed?.nesting_depth), positiveDepth(row?.nesting_depth), positiveDepth(row?.nestingDepth),
    positiveDepth(metadata?.nestingDepth), metaDepth);
  // The same origin can be repeated in the parent field on native forks.
  const hasParent = [indexed?.parent_conversation_id, row?.parent_conversation_id, metaParentId,
    row?.parentConversationId, metadata?.parentConversationId].some(value => {
    if (value == null) return false;
    if (typeof value !== 'string') return true;
    const parent = value.trim().toLowerCase();
    return Boolean(parent && parent !== self && parent !== forkParentId);
  });
  const isSubagent = !isSideQuestion && (nestingDepth > 0 || explicitSubagentSource || hasParent);
  return { isSubagent, isSideQuestion, forkParentId, isStandaloneFork: Boolean(!isSubagent && !isSideQuestion && forkParentId), nestingDepth };
}

export function isHiddenAuxiliarySession(relation) {
  return Boolean(relation?.isSubagent || relation?.isSideQuestion);
}
