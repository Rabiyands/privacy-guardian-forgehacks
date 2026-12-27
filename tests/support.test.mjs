import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {detect, mergeFindings, scoreFindings} from '../extension/shared/structured_engine.mjs';
import '../extension/shared/review_actions.js';

const actions = globalThis.PrivacyGuardianReview;
const read = name => JSON.parse(readFileSync(new URL('../extension/shared/'+name+'.json',import.meta.url)));
const config = {rules:read('structured_rules'),risk:read('risk_config'),explanations:read('explanations')};

test('fallback recognises labelled references and honours the term switch', () => {
  for (const label of ['Customer ref','Client ID','ID pelanggan','Rujukan pelanggan','No. akaun']) {
    const text = '📎 '+label+': MY-7539.';
    const [item] = detect(text,config);
    assert.equal(item.rule_id,'support.customer_reference');
    assert.equal(item.explanation_key,'customer_reference_disclosure');
    assert.equal(Array.from(text).slice(item.start,item.end).join(''),'MY-7539');
    assert.deepEqual(detect(text,config,{enabled_categories:['person','email']}),[]);
    assert.equal(scoreFindings(mergeFindings(text,[item],config),config).score,41);
  }
  for (const text of ['Customer ref: ERR-5001','GET /customer_id=AC-1234','Ref: AC-22001',
    'Customer ID: TKT-8765','Customer ID: AC-1234/log','Account ID: 502','Trace ID: CX-9954'])
    assert.deepEqual(detect(text,config),[]);
  for (const phrase of ['Customer ID is','Nombor akaun ialah','ID pelanggan adalah']) {
    const text = phrase+' VN-11992.';
    const [item] = detect(text,config);
    assert.equal(text.slice(item.start,item.end),'VN-11992');
  }
});

test('worker reference evidence joins the group and configured terms stay separate', () => {
  for (const rule_id of ['support.matter_reference','support.sample_reference']) {
    const text='JTX-88745 project';
    const findings=mergeFindings(text,[{category:'custom_term',start:0,end:9,source_detector:'regex',
      rule_id,confidence:0.9,explanation_key:'customer_reference_disclosure'},
      ...detect(text,config,{custom_terms:['project']})],config);
    assert.deepEqual(actions.customerItems(findings),['f1']);
    assert.equal(actions.isReference(findings[0]),true);
    assert.equal(actions.isReference(findings[1]),false);
    assert.equal(scoreFindings(findings,config).strong_confirmation,true);
  }
});

test('customer group leaves unrelated terms and debug lines unchanged', () => {
  const text = '📎 Customer: Ada Lim\r\nCustomer ID: CX-90813\nGET /v2/checkout → 502\nTerm: private';
  const findings = mergeFindings(text,[
    {category:'person',start:12,end:19,source_detector:'ner',rule_id:'ner.support_name',
     explanation_key:'person_context',confidence:0.6},
    ...detect(text,config,{custom_terms:['private']})
  ],config);
  const ids = actions.customerItems(findings);
  assert.deepEqual(ids,['f1','f2']);
  const plan = actions.prepareEdits(text,findings,ids,'mask');
  assert.equal(plan.text,'📎 Customer: •••••••\r\nCustomer ID: ••••••••\nGET /v2/checkout → 502\nTerm: private');
  assert.ok(!plan.preview.includes('private'));
  const partial = actions.prepareEdits(text,findings,[ids[1]],'mask');
  assert.equal(partial.text,text.replace('CX-90813','••••••••'));
  assert.ok(!partial.preview.includes('Ada Lim'));
});
