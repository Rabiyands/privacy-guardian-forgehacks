import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {planDraft} from '../extension/composer-plan.mjs';
import {analyse} from '../extension/shared/structured_engine.mjs';

const {prepareEdits,verifyEdits}=globalThis.PrivacyGuardianReview;
const read=file=>JSON.parse(readFileSync(new URL(file,import.meta.url),'utf8'));
const config={rules:read('../extension/shared/structured_rules.json'),
  risk:read('../extension/shared/risk_config.json'),explanations:read('../extension/shared/explanations.json')};

test('public passwords and grouped codes leave every neighboring character intact',()=>{
  for(const [text,secrets] of read('./reliability_credentials.json')) {
    if(!secrets.length)continue;
    const {findings}=analyse(text,config);
    const selected=findings.filter(f=>f.category==='credential').map(f=>f.finding_id);
    for(const edit of ['remove','mask']) {
      let expected='',cursor=0;
      for(const value of secrets) {
        const offset=text.indexOf(value,cursor);
        assert.ok(offset>=cursor);
        expected+=text.slice(cursor,offset)+(edit==='mask'?'•'.repeat(Array.from(value).length):'');
        cursor=offset+value.length;
      }
      expected+=text.slice(cursor);
      const form=prepareEdits(text,findings,selected,edit);
      const choices=findings.map(f=>selected.includes(f.finding_id)?edit:'keep');
      const composer=planDraft(text,findings,choices);
      assert.equal(form.text,expected);
      assert.equal(composer.output,expected);
      assert.equal(composer.mapping.size,0);
    }
  }
});

test('reject stale changes, leftovers and partial groups, allow explicit keeps',()=>{
  const text='🔑 Password: Bay9#91\nPassword: Bay9#91';
  const {findings}=analyse(text,config);
  const kept='🔑 Password: \nPassword: Bay9#91';
  assert.equal(planDraft(text,findings,['remove','keep']).output,kept);
  assert.equal(prepareEdits(text,findings,['f1'],'remove').text,kept);
  for(const altered of [kept+'x',kept.replace('🔑','x'),kept.replace(': ',': 91'),kept.replace('Bay9','')])
    assert.throws(()=>verifyEdits(text,findings,['remove','keep'],altered),/unverified_edit/);
  for(const source of [text,text.replace('\nPassword:','\nRepeat')]) {
    const one=findings.slice(0,1);
    assert.throws(()=>prepareEdits(source,one,['f1'],'mask'),/unverified_edit/);
    assert.throws(()=>planDraft(source,one,['remove']),/unverified_edit/);
  }
  const split='OTP: 734‑263';
  const first={...findings[0],start:5,end:8};
  const last={...findings[0],start:9,end:12};
  for(const half of [first,last])
    assert.throws(()=>prepareEdits(split,[half],['f1'],'mask'),/unverified_edit/);
  assert.throws(()=>planDraft(text,[{...findings[0],end:findings[0].end-1},findings[1]],['remove','remove']),/unverified_edit/);
});

test('a qualified version is not an unlabelled phone repeat or a credential exception',()=>{
  const value='012.555.0178';
  const text='Package version '+value+'. Contact: '+value;
  const {findings}=analyse(text,config);
  assert.equal(findings.length,1);
  assert.equal(prepareEdits(text,findings,['f1'],'mask').text,'Package version '+value+'. Contact: ••••••••••••');
  assert.throws(()=>planDraft(text,[{...findings[0],category:'credential'}],['remove']),/unverified_edit/);
  assert.throws(()=>planDraft(text+'\nRepeat '+value,findings,['mask']),/unverified_edit/);
});

test('repeated credential edits require an explicit keep or complete removal',()=>{
  const text='Password: Pike_7609\nReminder for me: Pike_7609';
  const {findings}=analyse(text,config);
  assert.equal(findings.length,2);
  assert.equal(findings[1].evidence[0].rule_id,'credential.repeat');
  for(const choices of [['keep','remove'],['remove','keep'],['remove','remove']]){
    const expected='Password: '+(choices[0]==='keep'?'Pike_7609':'')+
      '\nReminder for me: '+(choices[1]==='keep'?'Pike_7609':'');
    assert.equal(planDraft(text,findings,choices).output,expected);
    const ids=findings.filter((_,i)=>choices[i]==='remove').map(f=>f.finding_id);
    assert.equal(prepareEdits(text,findings,ids,'remove').text,expected);
    if(!choices.includes('keep'))assert.deepEqual(analyse(expected,config).findings,[]);
  }
  for(const changed of [text+'X',text.replace('me: ','me: x')]){
    const one=analyse(changed,config).findings;
    assert.equal(one.length,1);
    assert.throws(()=>planDraft(changed,one,['mask']),/unverified_edit/);
    assert.throws(()=>prepareEdits(changed,one,['f1'],'remove'),/unverified_edit/);
  }
});
