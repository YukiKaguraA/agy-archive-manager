import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createReadingPositions } from '../sidecars/archive_manager/reading-positions.mjs';

const locator = {stepIndex:1, role:'user', timestamp:'t', contentHash:'f'.repeat(64)};
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'am-position-'));
  t.after(() => rmSync(dir, {recursive:true,force:true}));
  const file = join(dir, 'reading-positions.json');
  return {file, store:createReadingPositions(file, (p,data) => writeFileSync(p,JSON.stringify(data)), 2)};
}
test('progress is bounded, persists only the locator and rejects stale revisions', t => {
  const {file, store} = fixture(t);
  const a = store.get('a');
  const saved = store.save('a', {...a, locator:{...locator,content:'SECRET'}, offsetRatio:0.25});
  assert.equal(store.get('a').position.offsetRatio,0.25);
  assert.doesNotMatch(readFileSync(file,'utf8'),/SECRET/);
  assert.equal(store.save('a',{...a,locator,offsetRatio:0}).conflict,true);
  assert.equal(store.save('a',{...saved,locator,offsetRatio:0.25}).revision,saved.revision);
  for(const id of ['b','c']) store.save(id,{...store.get(id),locator,offsetRatio:0});
  assert.equal(store.get('a').position,null);
  assert.equal(store.count(),2);
  const old = store.get('d');
  store.clear();
  assert.equal(store.save('d',{...old,locator,offsetRatio:0}).conflict,true);
  assert.equal(store.count(),0);
});
test('invalid offsets and damaged progress files cannot overwrite data', t => {
  const {file,store} = fixture(t);
  assert.throws(()=>store.save('a',{...store.get('a'),locator,offsetRatio:1.2}));
  writeFileSync(file,'{broken');
  assert.throws(()=>store.get('a'));
  assert.throws(()=>store.save('a',{locator,offsetRatio:0}));
  assert.equal(readFileSync(file,'utf8'),'{broken');
  store.clear();
  assert.equal(store.count(),0);
});
