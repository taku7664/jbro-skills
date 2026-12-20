'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {run}=require('../skills/jbro-harness/scripts/project');
const {hash}=require('../skills/jbro-harness/scripts/files');
const {fixture,trials,evidenceFor,saveProof}=require('./project-fixture');

function setup(t,managed=true){
  const tmp=fs.realpathSync(os.tmpdir()),dir=fs.mkdtempSync(path.join(tmp,'co-review-'));
  t.after(()=>{
    assert.equal(path.dirname(dir),tmp);
    assert.ok(path.basename(dir).startsWith('co-review-'));
    fs.rmSync(dir,{recursive:true});
  });
  const root=path.join(dir,'root'),state=path.join(dir,'proof'),base=path.join(dir,'before');
  fs.mkdirSync(state);
  const put=folder=>(file,text)=>{
    const target=path.join(folder,file);
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.writeFileSync(target,text);
  };
  const write=put(root),save=put(state);
  const call=(cmd,q,...args)=>run([cmd,root,...args],q);
  const draft=fixture(),rt=trials().find(t=>t.expect.sequence.join(',')==='code');
  const rule=evidenceFor(['code']).code;
  if(managed)rule.changeReview=[{when:'raw/',also:['external:partner','docs/operator.md']}];
  rt.expect.evidence={code:rule};
  draft.expectations=[rt];
  write('docs/pr.md','# PR');write('AGENTS.md','# info');
  write('raw/catalog.json','{"price":1}');
  write('feeds/registry.json','{"target":"raw/catalog.json"}');
  write('docs/exchange.md','[registry](../feeds/registry.json)');
  write('docs/overview.md','[overview](exchange.md)');
  write('docs/operator.md','operator');
  write('docs/format.md','`catalog.json`');
  write('docs/details.md','`raw/catalog.json`');
  call('apply',draft,call('preview',draft).digest,state);
  fs.cpSync(root,base,{recursive:true});
  write('raw/catalog.json','{"price":2}');
  const q={request:rt.request,revision:'rev-one'};
  function submit(result,rows){
    const stage=result.stages[0];
    const saved=saveProof(save,stage,result.route,q.revision);
    const payload=JSON.parse(fs.readFileSync(path.join(state,saved.proof.file),'utf8'));
    if(rows!==undefined)payload.changes=rows;
    const text=JSON.stringify(payload);
    save(saved.proof.file,text);
    saved.proof.hash=hash(text);
    q.completed={code:saved};
  }
  const review=targets=>targets.map(({target,kind},i)=>{
    const file='evidence/'+i+'.txt',body='verified '+target;
    save(file,body);
    return {target,decision:kind==='changed'?'changed':'reviewed',reason:'comparison recorded',file,hash:hash(body)};
  });
  return {root,base,state,q,call,write,save,rule,review,submit,verify:()=>call('verify',q,state,base)};
}

test('설정 파일의 사용 지침과 고유한 짧은 이름을 변경 전에 찾고 모호한 이름과 탐색 링크는 확장하지 않는다',t=>{
  const {call,write}=setup(t);
  const changed=['raw/catalog.json'];
  const preview=()=>call('changes',{changed,limit:1,focus:'ignore/'}).targets.map(x=>x.target);
  assert.deepEqual(preview(),['docs/details.md','docs/exchange.md','docs/format.md','feeds/registry.json','raw/catalog.json']);
  write('other/catalog.json','{}');
  assert.ok(!preview().includes('docs/format.md'));
  assert.ok(preview().includes('docs/details.md'));
  assert.ok(call('relations',{focus:'docs/format.md'}).notes.some(n=>n.kind==='ambiguous'));
  assert.throws(()=>call('changes',{changed:['../elsewhere']}));
  assert.throws(()=>call('changes',{changed,changeReview:[{when:'raw/',also:['../elsewhere']}]}));
});

test('독립 검토 기준이 없으면 변경 목록을 무시하고 검증 완료로 판정하지 않는다',t=>{
  const {call,q,state,submit}=setup(t,false);
  submit(call('simulate',q));
  assert.equal(call('verify',q,state).status,'verified');
  q.changed=['raw/catalog.json'];
  assert.equal(call('verify',q,state).status,'failed');
  const {request,revision,completed}=q;
  assert.equal(call('verify',{changed:q.changed,cases:[{request,revision,completed},q]},state).errors.length,2);
});

test('실제 변경을 독립적으로 찾아 누락·중복·보류·임의 제외·근거 교체를 거부하고 전체 검토 후만 통과한다',t=>{
  const {verify,call,q,root,state,base,review,submit,write,save}=setup(t);
  const result=verify(),scope=result.stages[0].changes;
  assert.deepEqual(scope.changed,['raw/catalog.json']);
  assert.ok(scope.targets.some(x=>x.target==='docs/exchange.md'));
  assert.ok(scope.targets.some(x=>x.target==='docs/operator.md'));
  const rows=review(scope.targets),ext=rows.find(r=>r.target==='external:partner');
  assert.ok(ext);
  for(const invalid of [undefined,rows.filter(r=>r!==ext),rows.filter(r=>r.target!=='docs/exchange.md'),
    rows.map(r=>r.target==='docs/operator.md'?{...r,decision:'unrelated'}:r),
    [...rows.slice(1),rows[1]],...['blocked','unrelated','changed'].map(decision=>rows.map(r=>r===ext?{...r,decision}:r))]){
    submit(result,invalid);
    assert.equal(verify().status,'failed');
  }
  submit(result,rows);
  assert.equal(verify().status,'verified');
  assert.equal(call('verify',q,state).status,'failed');
  assert.throws(()=>call('verify',q,state,root));
  assert.throws(()=>call('verify',q,root,base));
  assert.equal(call('verify',{...q,changed:[]},state,base).status,'failed');
  save(ext.file,'replaced');assert.equal(verify().status,'failed');
  save(ext.file,'verified '+ext.target);assert.equal(verify().status,'verified');
  write('raw/catalog.json','{"price":3}');
  assert.deepEqual(verify().reopened,['code']);
  write('new.txt','unreported');
  assert.ok(call('verify',{...q,changed:scope.changed},state,base).stages[0].changes.issues.length);
});

test('삭제 전 관계를 남기고 새 파일과 삭제 파일을 함께 검토한다',t=>{
  const {root,base,call,write}=setup(t);
  fs.unlinkSync(path.join(root,'raw/catalog.json'));
  write('raw/replacement.json','{}');
  const scope=call('changes',{},base);
  assert.deepEqual(scope.changed,['raw/catalog.json','raw/replacement.json']);
  assert.ok(scope.targets.some(x=>x.target==='docs/exchange.md'));
  assert.ok(scope.targets.some(x=>x.target==='docs/format.md'));
});

test('PLAN 검증도 같은 검토 범위를 사용하고 근거를 빼면 완료를 철회한다',t=>{
  const {state,base,save,rule,review,call,q,submit}=setup(t);
  save('checks.json',JSON.stringify({version:1,id:'release',phases:[{id:'code',dependsOn:[],evidence:rule}]}));
  const verify=()=>call('verify-plan',q,state,state,base);
  const result=verify(),rows=review(result.stages[0].changes.targets);
  submit(result,rows);
  assert.equal(verify().verified,true);
  submit(result,rows.slice(1));
  assert.deepEqual(verify().reopened,['code']);
});
