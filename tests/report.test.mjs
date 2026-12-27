import test from 'node:test';
import assert from 'node:assert/strict';
import {summarize} from '../extension/report-data.mjs';

const filters={days:7,today:true,action:'all',category:'email',risk:'all'};
const day=n=>({date:'2026-01-'+String(n+1).padStart(2,'0'),recorded:1,matched:0,continued:0,
  occurrences:0,with_findings:0,ignored:'sensitive'});
function sample() {
  const previous=Array.from({length:7},(_,i)=>day(i)),current=Array.from({length:7},(_,i)=>day(i+7));
  current[0].recorded=0;
  Object.assign(current[6],{matched:1,continued:1,occurrences:3,with_findings:1});
  return {previous,current,enabled:true,at_limit:false,site:'private'};
}
test('aggregate CSV distinguishes missing coverage from filtered-out decisions',()=>{
  const report=summarize(sample(),filters);
  assert.equal(report.current.gaps,1);
  assert.equal(report.current.recorded,6);
  assert.equal(report.current.occurrences,3);
  assert.equal(report.previous.gaps,0);
  assert.match(report.csv,/no_records/);
  assert.match(report.csv,/filtered_out/);
  assert.match(report.csv,/current,2026-01-14,true,7,all,all,email,false,matched,1,1,1,1,3/);
  assert.doesNotMatch(report.csv,/sensitive|private|site|ignored/);
});
test('reject untrusted columns, date gaps and inconsistent totals',()=>{
  for(const change of [{category:'=1'},{risk:'secret'},{days:14},{action:'cancel'}])
    assert.throws(()=>summarize(sample(),{...filters,...change}));
  for(const change of [{date:'2026-02-01'},{date:'=cmd'},{matched:2},{continued:-1},{occurrences:'99'},{with_findings:0}]) {
    const data=sample();
    Object.assign(data.current[6],change);
    assert.throws(()=>summarize(data,filters));
  }
});
