import test from 'node:test';
import assert from 'node:assert/strict';
import {samples,reportCSV,insights} from '../extension/activity-data.mjs';
test('insights count distinct decisions and reject impossible denominators',()=>{
  const empty=Object.fromEntries(Object.keys(samples).map(k=>[k,0]));
  const record={count:3,actions:{cancel:2,continue:1},categories:{...empty,email:7,person:1},
    with_category:{...empty,email:2,person:1},continued_with_category:{...empty,person:1}};
  assert.deepEqual(insights(record),[{category:'person',reviews:1,continued:1,occurrences:1},
    {category:'email',reviews:2,continued:0,occurrences:7}]);
  record.continued_with_category.email=2;
  assert.throws(()=>insights(record));
});
test('CSV exports only fixed aggregate fields and validated counts',()=>{
  const data={count:1,enabled:true,start:null,end:'2026-12-26',at_limit:false,
    actions:{cancel:1,continue:0},risk_levels:{low:1,moderate:0,high:0,critical:0},
    categories:Object.fromEntries(Object.keys(samples).map(k=>[k,0]))};
  data.categories.secret='private';
  data.categories.email=2;
  assert.match(reportCSV(data),/final_occurrences,email,2/);
  assert.doesNotMatch(reportCSV(data),/private|secret|domain|event_id|@/);
  assert.throws(()=>reportCSV({...data,start:'=1'}));
  assert.throws(()=>reportCSV({...data,count:3}));
  data.categories.email='=1';
  assert.throws(()=>reportCSV(data));
});
