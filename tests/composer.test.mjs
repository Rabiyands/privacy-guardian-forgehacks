import test from 'node:test';
import assert from 'node:assert/strict';
import {planDraft,suggestion,reviewedFindings,retainedLabels} from '../extension/composer-plan.mjs';
test('only intact generated labels outside a verified single-range edit survive',()=>{
  const one='[EMAIL_1]',two='[PERSON_1]',known=new Set([one,two]);
  const before='🍉 '+one+' '+one+two;
  const replace=(i,j,s)=>[...retainedLabels(before,before.slice(0,i)+s+before.slice(j),i,j,known)];
  for(const i of [0,3,before.indexOf(two),before.length])
    assert.deepEqual(replace(i,i,'a@example.test'),[one,two]);
  assert.deepEqual(replace(4,4,'X'),[two]);
  assert.deepEqual(replace(3,3+one.length,one),[two]);
  assert.deepEqual(replace(0,0,two),[one]);
  assert.deepEqual(replace(0,before.length,''),[]);
  assert.deepEqual(replace(0,before.length,before+'!'),[]);
  assert.deepEqual([...retainedLabels(before,'!'+before,3,3,known)],[]);
});
const spans=[2,6,10].map((start,i)=>({start,end:start+3,category:'person',evidence:[],finding_id:'f'+i}));
test('masked Customer references protect only the proven heading on recheck',()=>{
  const prefix='🔖 Sila reset kata laluan: \n',heading='Customer: [';
  const start=Array.from(prefix).length;
  const credential={start,end:start+9,category:'credential',finding_id:'f1',evidence:[{rule_id:'credential.context'}]};
  for(const value of ['EMAIL_1','PHONE_1','PERSON_2']){
    const at=start+heading.length, mask='•'.repeat(value.length);
    const item={start:at,end:at+value.length,category:'custom_term',finding_id:'f2',
      evidence:[{rule_id:'support.customer_reference'}]};
    const text=prefix+heading+value+']';
    assert.deepEqual(reviewedFindings(text,[item],new Set()),[item]);
    const {output,generated,mapping}=planDraft(text,[item],['mask']);
    assert.equal(output,prefix+heading+mask+']');
    assert.equal(mapping.size,0);
    assert.deepEqual(reviewedFindings(output,[credential],generated),[]);
    assert.deepEqual(reviewedFindings(output,[credential],new Set()),[credential]);
    const mixed={...credential,evidence:[...credential.evidence,{rule_id:'custom.literal'}]};
    assert.deepEqual(reviewedFindings(output,[mixed],generated),[mixed]);
    const keyStart=Array.from(output).length+9;
    const next={...credential,start:keyStart,end:keyStart+12,finding_id:'f3'};
    const extra=output+'\napi_key=FreshQA78610';
    const retained=retainedLabels(output,extra,output.length,output.length,generated);
    assert.deepEqual(reviewedFindings(extra,[credential,next],retained),[next]);
    assert.equal(retainedLabels(output,output,0,output.length,generated).size,0);
    assert.equal(retainedLabels(output,output+'\n'+output,output.length,output.length,generated).size,0);
    assert.equal(planDraft(text+'\n'+output,[item],['mask']).generated.size,0);
  }
});
test('joining user text into a duplicate label never grants recovery or provenance',()=>{
  const text='Ada [PERSON_x1]';
  const result=planDraft(text,[{...spans[0],start:0,end:3},{...spans[1],start:12,end:13}],['label','remove']);
  assert.equal(result.output,'[PERSON_1] [PERSON_1]');
  assert.equal(result.generated.size,0);
  assert.equal(result.mapping.size,0);
});
test('only generated labels can absorb reference or model guesses',()=>{
  const text='🍉 [PERSON_1] Ada';
  const label={start:3,end:11,category:'custom_term',finding_id:'f1',evidence:[{rule_id:'support.customer_reference'}]};
  const person={start:13,end:16,category:'person',finding_id:'f2',evidence:[{source_detector:'ner'}]};
  const generated=new Set(['[PERSON_1]']);
  assert.deepEqual(reviewedFindings(text,[label,person],generated),[person]);
  assert.deepEqual(reviewedFindings(text,[label],new Set()),[label]);
  for(const f of [{...label,end:16},{...label,evidence:[{rule_id:'custom.literal'}]}])
    assert.deepEqual(reviewedFindings(text,[f],generated),[f]);
});
test('repeat labels preserve Unicode and exact values across an edit',()=>{
  const {output,mapping}=planDraft('🍉 Ada Eve Ada',spans,['label','keep','label']);
  assert.equal(output,'🍉 [PERSON_1] Eve [PERSON_1]');
  assert.equal(mapping.size,1);
  assert.equal(planDraft('🍉 Eve Ada Bob',spans,['label','label','remove'],mapping).output,'🍉 [PERSON_2] [PERSON_1] ');
  assert.equal(planDraft('🍉 Eve Ada Bob',spans,['label','mask','remove']).output,'🍉 [PERSON_1] ••• ');
});
test('skip occupied labels, reject invalid spans and choices',()=>{
  assert.equal(planDraft('🍉 Ada Eve Ada [PERSON_1]',spans,['label','label','label']).output,'🍉 [PERSON_2] [PERSON_3] [PERSON_2] [PERSON_1]');
  assert.throws(()=>planDraft('x',spans,[]));
  assert.throws(()=>planDraft('🍉 Ada Eve Ada',spans,[]));
  assert.equal(suggestion('organisation','engineering')[0],'keep');
  assert.equal(suggestion('organisation','ai')[0],'label');
});
