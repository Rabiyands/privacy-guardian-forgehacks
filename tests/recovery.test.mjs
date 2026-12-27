import assert from 'node:assert/strict';
import test from 'node:test';
import {sealPlan,recoveryItems,restorePlan} from '../extension/recovery-plan.mjs';
const a='1'.repeat(32), b='2'.repeat(32);
const label='[PERSON_1]', value='Mira';
const map=new Map([[label,{value}],['[EMAIL_1]',{value:'demo@example.test'}]]);
const text='🔧 [PERSON_1] sent [EMAIL_1] to [PERSON_1]';
test('save explicit labels only, restore individual occurrences, preserve Unicode',()=>{
  const {entries,output}=sealPlan(text,map,new Set([label]),a);
  assert.deepEqual(entries,[{label,value}]);
  assert.ok(output.includes('[EMAIL_1]'));
  const items=recoveryItems(output,a,entries);
  assert.equal(items.length,2);
  assert.equal(restorePlan(output,items,new Set([items[1].start])),output.slice(0,items[1].start)+'Mira');
  assert.throws(()=>restorePlan('X'+output,items,new Set([items[0].start])));
  assert.throws(()=>sealPlan(text,map,new Set(),a));
});
test('foreign, unscoped, nested, unknown and conflicting labels remain untouched',()=>{
  const {entries,output}=sealPlan(label,map,new Set([label]),a);
  assert.deepEqual(recoveryItems(output,b,entries),[]);
  for(const s of [label,'['+output+']',output+']',output.replace('PERSON','PHONE')])
    assert.deepEqual(recoveryItems(s,a,entries),[]);
  assert.deepEqual(recoveryItems(output,a,[...entries,{label,value:'other'}]),[]);
  assert.throws(()=>sealPlan(label.repeat(800),map,new Set([label]),a));
});
