import test from 'node:test';
import assert from 'node:assert/strict';
import { indexMessages } from '../sidecars/archive_manager/message-locator.mjs';
import { resolveSelection } from '../sidecars/archive_manager/selection-export.mjs';

const messages = ['first','reply','second','other','end'].map((content,i) => ({
  role:i===0 || i===3 ? 'user':'assistant', stepIndex:i===3?0:i, content, timestamp:'T'
}));
const locators = indexMessages(messages).locators;
const marks = locators.map((loc,i)=>({...loc,id:'b'+i,label:'label'+i,note:'note'+i}));
test('excerpt order follows the source and whole turns deduplicate overlaps without disclosing unselected notes',()=>{
  const selection={bookmarkIds:['b2','b1','b1','missing']};
  const result=resolveSelection(messages,marks,selection,true);
  assert.deepEqual(result.messages.map(m=>m.content),['first','reply','second']);
  assert.equal(result.messages[0].annotations,undefined);
  assert.equal(result.messages[1].annotations[0].note,'note1');
  assert.equal(result.skipped,1);
  assert.equal(result.bookmarkCount,2);
  assert.deepEqual(resolveSelection(messages,marks,selection,false).messages.map(m=>m.content),['reply','second']);
});
test('stale and ambiguous anchors are skipped, an empty prompt is still a turn boundary',()=>{
  const changed = [...messages, {...messages[4]}];
  assert.equal(resolveSelection(changed,marks,{locators:[locators[4]]},false).skipped,1);
  const empty = messages.map((m,i)=>i===3?{...m,content:'',emptyPrompt:true}:m);
  const result=resolveSelection(empty,marks,{bookmarkIds:['b4']},true);
  assert.equal(result.skipped,1);
  assert.deepEqual(result.messages.map(m=>m.content),['end']);
});
