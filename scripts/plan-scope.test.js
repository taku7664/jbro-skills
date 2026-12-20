'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {run}=require('../skills/jbro-harness/scripts/project');
const {hash}=require('../skills/jbro-harness/scripts/files');

function fixture(t,withDocument=true){
  const tmp=fs.realpathSync(os.tmpdir()),dir=fs.mkdtempSync(path.join(tmp,'plan-scope-'));
  const root=path.join(dir,'root'),plan=path.join(dir,'plan');
  fs.mkdirSync(root);fs.mkdirSync(plan);
  t.after(()=>{
    assert.equal(path.dirname(dir),tmp);
    assert.ok(path.basename(dir).startsWith('plan-scope-'));
    fs.rmSync(dir,{recursive:true});
  });
  const write=(file,body)=>fs.writeFileSync(path.join(plan,file),body);
  fs.writeFileSync(path.join(root,'export.json'),'["a","b"]');
  const phase=(id,expected)=>({id,dependsOn:[],evidence:{risk:'standard',oracle:'approved sample',
    inputs:['export.json'],targets:['output'],checks:[{id,target:'output',kind:'normal',expected}]}});
  const spec={version:1,id:'export',phases:[phase('count',2),phase('order','ab')]};
  const save=()=>write('checks.json',JSON.stringify(spec));save();
  const body='# Export\n## 인수 범위\n| 단계 ID · 문서 | 기준 |\n| --- | --- |\n'+
    '| [count](01.md) | two rows |\n| [order](02.md) | a then b |\n## 진행 순서\n0/2';
  const task='# Order\n- [ ] Compare rows\n## 검수\nExpect a then b.\n## 실제 결과와 발견\nPending';
  if(withDocument){write('PLAN.md',body);write('01.md','# Count\nTwo rows.');write('02.md',task);}
  const revision='test';
  const verify=(completed={},scopeDigest)=>run(['verify-plan',root,plan],{revision,completed,scopeDigest});
  const first=verify(),pin=first.scope.digest,completed={};
  assert.equal(first.scope.mode,withDocument?'plan':'checklist');
  assert.equal(first.route,'plan/export');
  const rows=JSON.parse(fs.readFileSync(path.join(root,'export.json'),'utf8'));
  for(const {id,fingerprint} of first.stages) {
    const file=id+'.json';
    const raw=JSON.stringify({version:1,revision,fingerprint,route:first.route,stage:id,
      results:[{id,kind:'normal',target:'output',status:'PASS',actual:id==='count'?rows.length:rows.join('')}]});
    write(file,raw);completed[id]={fingerprint,proof:{file,hash:hash(raw)}};
  }
  return {spec,save,write,verify,pin,completed,body,task};
}

test('미완료 단계를 검수표에서 빼도 PLAN의 분모는 유지된다',t=>{
  const {spec,save,verify,pin,completed}=fixture(t);
  delete completed.order;
  assert.equal(verify(completed,pin).verified,false);
  spec.phases.pop();save();
  const r=verify(completed,pin);
  assert.equal(r.verified,false);
  assert.equal(r.planVerified,false);
  assert.deepEqual(r.progress,{verified:1,required:2});
  assert.match(r.scope.issues.join(),/누락.*order/);
  assert.equal(verify(completed,r.scope.digest).verified,false);
});

test('진행 상태와 체크 표시만 바꾸면 보존하고 단계 기준은 해당 근거만 다시 연다',t=>{
  const {verify,completed,pin,body,write,task}=fixture(t);
  assert.equal(verify(completed).planVerified,false);
  assert.equal(verify(completed,pin).planVerified,true);
  write('PLAN.md',body.replace('0/2','2/2'));
  write('02.md',task.replace('[ ]','[x]').replace('Pending','Done'));
  assert.equal(verify(completed,pin).planVerified,true);
  write('02.md',task.replace('a then b','b then a'));
  const changed=verify(completed,pin);
  assert.equal(changed.planVerified,false);
  assert.notEqual(changed.scope.digest,pin);
  assert.deepEqual(changed.reopened,['order']);
  assert.equal(verify(completed,changed.scope.digest).planVerified,false);
});

test('계획 원문과 검수표를 함께 축소하거나 필수 문서가 사라지면 기존 승인은 무효다',t=>{
  const {spec,save,verify,pin,completed,body,write}=fixture(t);
  write('02.md','');
  assert.equal(verify(completed,pin).planVerified,false);
  spec.phases.pop();save();delete completed.order;
  write('PLAN.md',body.replace('| [order](02.md) | a then b |\n',''));
  const reduced=verify(completed,pin);
  assert.equal(reduced.verified,false);
  assert.match(reduced.scope.issues.join(),/지문 불일치/);
  write('PLAN.md','# No scope');
  const unknown=verify(completed);
  assert.equal(unknown.planVerified,false);
  assert.match(unknown.scope.issues.join(),/필수 단계 목록/);
});

test('검수표만 있으면 전체 계획 판정을 유보하고 분모 변경 후 기존 근거는 재사용하지 않는다',t=>{
  const {spec,save,verify,completed}=fixture(t,false);
  const before=verify(completed);
  assert.equal(before.scope.mode,'checklist');
  assert.equal(before.verified,true);
  assert.equal(before.planVerified,false);
  delete completed.order;spec.phases.pop();save();
  assert.equal(verify(completed).verified,false);
});
