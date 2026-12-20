'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {lab}=require('./harness-lab');
const pc={id:'office',environment:'pc',command:'node office.js'};
const portable={id:'unit',environment:'portable',command:'node --test unit.test.js'};
const fixtures={'office.js':'// desktop','unit.test.js':'// portable','spare.test.js':'// unrelated'};
const ids=rows=>rows.map(r=>r.id);
function plan(timing,remote){
  const lanes=[{environment:'pc',commands:[pc.command]}];
  if(remote)lanes.push({environment:'ci',commands:[portable.command]});
  else lanes[0].commands.push(portable.command);
  return {intent:'targeted',revision:'same-input',timing,required:[pc,portable],lanes};
}
test('T01 use one owner per test, immediate PR, opened PR and cancelled hand-off',t=>{
  const {call}=lab(t,fixtures);
  const check=x=>call('test-scope',x);
  const local=check(plan(undefined,false));
  a.deepEqual(ids(local.schedule),['office','unit']);a.deepEqual(local.deferred,[]);
  const now=check(plan('pr-now',true));
  a.deepEqual(ids(now.schedule),['office']);a.deepEqual(ids(now.deferred),['unit']);
  a.equal(check(plan('pr-now',false)).status,'failed');
  const open=check(plan('pr-open',true));
  a.deepEqual(open.schedule,[]);a.deepEqual(ids(open.followUp),['office']);a.deepEqual(ids(open.deferred),['unit']);
  const receipt={id:'office',environment:'pc',revision:'same-input',unitDigest:now.schedule[0].unitDigest,status:'passed',evidence:'office result'};
  const cancel={...plan('finish',false),observed:[receipt]};
  a.deepEqual(ids(check(cancel).schedule),['unit']);
  a.deepEqual(check({...plan('pr-open',true),observed:[receipt]}).followUp,[]);
  a.equal(check({...cancel,revision:'changed'}).status,'failed');
  const missing=plan('finish',true);missing.required[1]={...portable,environment:'ci'};
  a.ok(check(missing).issues.some(i=>i.reason==='ci-without-pr'));
  for(const timing of ['commit','question']){
    const r=check(plan(timing,false));a.equal(r.status,'failed');a.deepEqual(r.schedule,[]);
  }
  const dup=plan('pr-now',true);
  dup.required.push({...portable,environment:'pc',repeatReason:'just because'});
  a.throws(()=>check(dup),/환경 중복/);
});
test('T02 accepting a stage cannot authorize the whole suite or a hidden wildcard',t=>{
  const {call}=lab(t,{...fixtures,'package.json':JSON.stringify({scripts:{check:'node --test *.test.js'}})});
  const both=['spare','unit'].map(id=>({id,environment:'pc',command:'node --test '+id+'.test.js'}));
  const x={intent:'acceptance',revision:'v1',required:both,lanes:[{environment:'pc',commands:['npm run check']}]};
  const check=()=>call('test-scope',x);
  for(const commands of [['npm run check'],both.map(r=>r.command)]){
    x.lanes[0].commands=commands;
    a.equal(check().issues[0].reason,'whole-suite-review-required');a.deepEqual(check().schedule,[]);
  }
  x.wholeSuite={reason:'paired fixture needs both'};
  a.deepEqual(check().schedule,[]);
  x.wholeSuite.approval='specific fixture authorization';
  a.deepEqual(ids(check().schedule),['spare','unit']);
  x.intent='targeted';a.deepEqual(check().schedule,[]);
  x.required=[pc];x.lanes[0].commands=[pc.command];x.scope='full';
  a.deepEqual(check().schedule,[]);
});
