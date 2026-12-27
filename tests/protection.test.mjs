import test from 'node:test';
import assert from 'node:assert/strict';
import {recommend,validate,scopeOptions} from '../extension/protection.mjs';
const basic={name:'Contact policy',purpose:'',destination:'',enabled:true,treatments:{email:'mask'}};
const strict={...basic,name:'Outside',purpose:'Audit',destination:'Partner',treatments:{email:'remove'}};
test('rules only strengthen the matching Composer default, regardless of input order',()=>{
  for(const list of [[basic,strict],[strict,basic]]) {
    assert.equal(recommend('email','audit',' Partner ',validate(list)).action,'remove');
    assert.equal(recommend('email','Engineering','Partner',list).action,'mask');
    assert.equal(recommend('email','Audit','',list).action,'mask');
    assert.equal(recommend('credential','Audit','Partner',list).action,'remove');
    assert.equal(recommend('organisation','Engineering','',list).action,'keep');
    assert.equal(recommend('organisation','Audit','',list).action,'label');
  }
  const off=[{...strict,enabled:false}];
  assert.equal(recommend('email','Audit','Partner',off).action,'label');
  assert.deepEqual(scopeOptions(off).destinations,[]);
});
test('reject unknown fields, ambiguous names, weak actions, URLs and empty rules',()=>{
  for(const change of [{name:''},{destination:'https://private.example'},{enabled:'true'},{history:[]},
    {purpose:42},{treatments:{}},{treatments:{email:'keep'}},{treatments:{email:['mask']}},{treatments:{credential:'mask'}},{treatments:{bogus:'remove'}}])
    assert.throws(()=>validate([{...basic,...change}]));
  assert.throws(()=>validate([basic,{...basic,name:'Contact   POLICY'}]));
  assert.throws(()=>validate(Array.from({length:33},(_,i)=>({...basic,name:'R'+i}))));
});
