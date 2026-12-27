import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.document = {};
await import('../extension/ui-theme.js');
const {reviewGuidance} = globalThis.PrivacyGuardianUI;
test('explain the decision actually returned, including contextual exceptions',()=>{
  const risk={score:42,review_threshold:40,review_recommended:false,review_reason:null};
  assert.match(reviewGuidance(risk,true,false,true),/Manual check.*does not request/);
  assert.match(reviewGuidance(risk,false,true,true),/stays paused/);
  assert.match(reviewGuidance(risk,false,false,false),/unsupported/);
  risk.review_reason='threshold';
  assert.match(reviewGuidance(risk,false,false,true),/42.*40/);
  for (const review_reason of ['name_alias','third_party_contact','affiliation','private_matter'])
    assert.match(reviewGuidance({...risk,review_reason},false,false,true),/Context rule/);
});
