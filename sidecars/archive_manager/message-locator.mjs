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
    if (message[SYNTHETIC_STEP] || message.emptyPrompt) return null;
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

function normalized(text) {
  return text.replace(/\s+/gu, ' ').trim().toLowerCase();
}

function findOccurrence(content, tokens, substrings) {
  // Mirror the index's unicode61 boundaries and Latin accent folding for
  // ASCII keywords. Mixed CJK/symbol terms and fallback scans use substrings.
  if (tokens.size) {
    for (const match of content.matchAll(/[\p{L}\p{N}\p{Co}][\p{L}\p{N}\p{Co}\p{M}]*/gu)) {
      const token = match[0].toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
      if (tokens.has(token)) return { offset:match.index, length:match[0].length };
    }
  }
  if (substrings.length) {
    const lower = content.toLowerCase();
    for (const term of substrings) {
      const offset = lower.indexOf(term);
      if (offset >= 0) return { offset, length:term.length };
    }
  }
}

export function matchingMessages(messages, index, query, mode, scope, hint = {}) {
  const words = mode === 'keywords' ? [...new Set(query.split(/\s+/u))] : [query];
  const tokens = new Set(mode === 'keywords' && hint.matchFts !== false
    ? words.filter(word => /^[a-z0-9]+$/i.test(word)) : []);
  const substrings = words.filter(word => !tokens.has(word));
  const hits = [];
  if (!query || scope === 'metadata') return { hits, hasMore: false };
  // The index can choose a different column or chunk from the first chronological
  // occurrence. Only jump if a single message contains the entire displayed excerpt.
  const snippet = typeof hint.matchSnippet === 'string'
    ? normalized(hint.matchSnippet).replace(/^…|…$/gu, '').trim() : '';
  let primary = null, matches = 0, hasMore = false;
  // The library already applied AND across the whole conversation. A single
  // message may contribute just one of those terms, including across chunks.
  for (const [i, message] of messages.entries()) {
    const { role, content, timestamp } = message;
    const locator = index.locators[i];
    if (scope !== 'all' && scope !== role) continue;
    const occurrence = findOccurrence(content, tokens, substrings);
    if (!occurrence) continue;
    if (snippet && (!hint.matchSource || hint.matchSource === 'body' || hint.matchSource === role) &&
        normalized(content).includes(snippet)) {
      primary = locator;
      matches++;
    }
    if (!locator) continue;
    if (hits.length === 3) {
      hasMore = true;
      if (!snippet || matches > 1) break;
      continue;
    }
    hits.push({ role, timestamp, snippet: excerpt(content, occurrence.offset, occurrence.length), locator });
  }
  return { hits, hasMore, primary: matches === 1 ? primary : null };
}
