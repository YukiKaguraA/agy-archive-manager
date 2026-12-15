import { createHash } from 'node:crypto';

// A synthetic preview position is useful for rendering but must never become a durable locator.
export const SYNTHETIC_STEP = Symbol('syntheticStep');

export function validLocator(value) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Number.isSafeInteger(value.stepIndex) && value.stepIndex >= 0 &&
    (value.role === 'user' || value.role === 'assistant') &&
    typeof value.timestamp === 'string' && value.timestamp.length <= 128 &&
    typeof value.contentHash === 'string' && /^[a-f0-9]{64}$/.test(value.contentHash);
}

function fingerprint({ role, timestamp, contentHash }) {
  return JSON.stringify([role, timestamp, contentHash]);
}

function addUnique(map, key, position) {
  map.set(key, map.has(key) ? -1 : position);
}

// Never take the first occurrence of an ambiguous step. Exact and renumbered
// lookups are both O(1) per bookmark once the current preview has been indexed.
export function indexMessages(messages) {
  const exact = new Map(), byContent = new Map();
  const keys = messages.map((message, position) => {
    if (message[SYNTHETIC_STEP]) return null;
    const { stepIndex, role, timestamp, content } = message;
    const contentHash = createHash('sha256').update(content).digest('hex');
    const locator = { stepIndex, role, timestamp, contentHash };
    if (!validLocator(locator)) return null;
    const key = fingerprint(locator);
    addUnique(exact, stepIndex + key, position);
    addUnique(byContent, key, position);
    return locator;
  });
  function resolve(locator) {
    if (!validLocator(locator)) return -1;
    const key = fingerprint(locator);
    return exact.get(locator.stepIndex + key) ?? byContent.get(key) ?? -1;
  }
  const locators = keys.map((key, i) => resolve(key) === i ? key : null);
  return { locators, resolve };
}

function excerpt(content, offset, length) {
  let start = Math.max(0, offset - 36);
  let end = Math.min(content.length, offset + Math.min(length, 120) + 72);
  if (/[\uDC00-\uDFFF]/.test(content[start])) start--;
  if (/[\uD800-\uDBFF]/.test(content[end - 1])) end++;
  return (start ? '…' : '') + content.slice(start, end).replace(/\s+/gu, ' ').trim() +
    (end < content.length ? '…' : '');
}

export function matchingMessages(messages, index, query, mode, scope) {
  const words = mode === 'keywords' ? [...new Set(query.split(/\s+/u))] : [query];
  const hits = [];
  if (!query || scope === 'metadata') return { hits, hasMore: false };
  // The library already applied AND across the whole conversation. A single
  // message may contribute just one of those terms, including across chunks.
  for (const [i, message] of messages.entries()) {
    const { role, content, timestamp } = message;
    const locator = index.locators[i];
    if (!locator || (scope !== 'all' && scope !== role)) continue;
    const lower = content.toLowerCase();
    const word = words.find(term => lower.includes(term));
    if (!word) continue;
    if (hits.length === 3) return { hits, hasMore: true };
    hits.push({ role, timestamp, snippet: excerpt(content, lower.indexOf(word), word.length), locator });
  }
  return { hits, hasMore: false };
}
