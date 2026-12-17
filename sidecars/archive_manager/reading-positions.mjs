import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { validLocator } from './message-locator.mjs';

const validOffset = value => Number.isFinite(value) && value >= 0 && value <= 1;
const plain = value => value && typeof value === 'object' && !Array.isArray(value);

// All writes run in the sidecar mutation queue. A revision is scoped to one
// conversation, except that an explicit clear also revokes pending first writes.
export function createReadingPositions(file, write, limit = 1000) {
  function read() {
    let raw;
    try { raw = readFileSync(file, 'utf8'); }
    catch (err) {
      if (err.code !== 'ENOENT') throw err;
      return { schemaVersion: 1, generation: 'initial', conversations: Object.create(null) };
    }
    const data = JSON.parse(raw);
    if (data?.schemaVersion !== 1 || typeof data.generation !== 'string' || !plain(data.conversations) ||
        Object.values(data.conversations).some(p => !plain(p) || !validLocator(p.locator) ||
          !validOffset(p.offsetRatio) || !Number.isSafeInteger(p.updatedAt) || typeof p.revision !== 'string')) {
      throw new Error('Invalid reading positions');
    }
    data.conversations = Object.assign(Object.create(null), data.conversations);
    return data;
  }
  function view(data, id) {
    const p = data.conversations[id];
    return { revision: p?.revision ?? data.generation, position: p ?? null };
  }
  function save(id, { revision, locator, offsetRatio }) {
    const data = read();
    if (!validLocator(locator) || !validOffset(offsetRatio)) throw new Error('Invalid reading position');
    const old = view(data, id);
    if (revision !== old.revision) return { ...old, conflict: true };
    const { stepIndex, role, timestamp, contentHash } = locator;
    const key = { stepIndex, role, timestamp, contentHash };
    if (old.position?.offsetRatio === offsetRatio && JSON.stringify(old.position.locator) === JSON.stringify(key)) return old;
    const entries = data.conversations;
    delete entries[id];
    entries[id] = { locator:key, offsetRatio, updatedAt:Date.now(), revision:randomUUID() };
    const ids = Object.keys(entries);
    if (ids.length > limit) {
      ids.sort((a,b) => entries[a].updatedAt - entries[b].updatedAt);
      for (const key of ids.slice(0, ids.length - limit)) delete entries[key];
    }
    write(file, data);
    return view(data, id);
  }
  function clear(id) {
    const data = id === undefined ? { schemaVersion:1, conversations:{} } : read();
    if (id !== undefined) delete data.conversations[id];
    data.generation = randomUUID();
    write(file, data);
  }
  return { get: id => view(read(), id), save, clear, count: () => Object.keys(read().conversations).length };
}
