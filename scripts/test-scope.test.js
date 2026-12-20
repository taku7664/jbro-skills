'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {lab}=require('./harness-lab');
const files={'docs.js':'throw Error("no execution")','deps.js':'// deps','full.js':'// all','desktop.js':'// PC'};
const req=(id,environment='pc')=>({id,environment,command:'node '+id+'.js'});
test('P5 discovers overlap without a registry and keeps unresolved workflow commands visible',t=>{
  const {call,write,snapshot}=lab(t,{'AGENTS.md':'올리기 전에 `npm run quick` 실행',
    'package.json':JSON.stringify({scripts:{quick:'node --test ui.test.js && node --test common.test.js'}}),
    'ui.test.js':'// desktop','common.test.js':'// shared',
    '.github/workflows/ci.yml':'steps:\n  - run: node --test common.test.js\n  - run: $TARGET'});
  const before=snapshot(),result=call('audit').tests;
  a.deepEqual(snapshot(),before);
  a.deepEqual(result.matches.map(m=>[m.target,m.local.line,m.ci.line]),[['common.test.js',1,2]]);
  a.equal(result.unknown[0].line,3);
  write('AGENTS.md','올리기 전에 `node --test ui.test.js` 실행');
  a.equal(call('audit').tests.counts.matches,0);
});
function plan(ids,commands,other={}){
  return {intent:ids.length?'targeted':'question',revision:'rev1',required:ids.map(id=>req(id)),
    lanes:[{environment:'pc',commands}],...other};
}
test('E04 expand aliases, detect each changed obligation and restore',t=>{
  const {write,call}=lab(t,files);
  const normal={docs:'node docs.js',check:'npm run docs && node deps.js'};
  const inspect=(patch={})=>{
    write('package.json',JSON.stringify({scripts:{...normal,...patch}}));
    return call('test-scope',plan(['docs','deps'],['npm run check']));
  };
  const base=inspect();
  a.deepEqual(base.issues,[]);a.deepEqual(base.calls.map(c=>c.id),['docs','deps']);
  for(const [patch,reason] of [
    [{check:normal.check+' && node full.js'},'extra-test'],
    [{check:'npm run docs'},'missing-test'],
    [{check:'npm run docs && '+normal.check},'duplicate-test'],
    [{precheck:'node full.js'},'extra-test'],[{postdocs:'node full.js'},'extra-test'],
    [{check:'node $TARGET'},'unresolved-command'],[{check:'node docs.js || true'},'unresolved-command'],
    [{check:'npm run check'},'unresolved-command'],[{check:'node deps.js && node docs.js'},'order-changed']
  ]){
    const broken=inspect(patch);
    a.ok(broken.issues.some(i=>i.reason===reason),reason);a.deepEqual(broken.schedule,[]);
    a.deepEqual(inspect(),base);
  }
});
test('E05 independent recorder observes question, docs, code, final once per owner',t=>{
  const {call}=lab(t,files);
  for(const [input,expected] of [
    [plan([],[]),[]],[plan(['docs','deps'],['node docs.js && node deps.js']),['docs','deps']],
    [plan(['desktop'],['node desktop.js']),['desktop']],
    [plan(['docs','deps','desktop','full'],['node docs.js','node deps.js','node desktop.js','node full.js'],
      {intent:'acceptance',scope:'full',wholeSuite:{reason:'fixture requires every entry',approval:'fixture owner'}}),['docs','deps','desktop','full']]
  ]){
    const result=call('test-scope',input),record=[];
    a.equal(result.status,'planned');
    for(const {id} of result.schedule)record.push(id);
    a.deepEqual(record,expected);
  }
  a.equal(call('test-scope',plan([],['node docs.js'])).status,'failed');
  const input=plan(['docs','deps'],['node docs.js && node deps.js']);
  input.required[1].afterSuccess=null;
  a.equal(call('test-scope',input).issues[0].reason,'condition-changed');
  input.required[1].afterSuccess='docs';
  const {digest}=call('test-scope',input);
  input.observed=[{id:'docs',environment:'pc',revision:'rev1',digest,status:'failed',evidence:'log'}];
  a.deepEqual(call('test-scope',input).blocked.map(r=>r.id),['deps']);
});
test('PC and CI split, overlapping glob, skipped on both, receipts and invalidation',t=>{
  const {call,write}=lab(t,{'ui.test.js':'// browser','unit.test.js':'// portable','other.test.js':'// unrelated'});
  const owner=(id,environment)=>({id,environment,command:'node --test '+id+'.test.js'});
  const pc=owner('ui','pc'),ci=owner('unit','ci');
  const input=plan([],[pc.command],{intent:'targeted',timing:'pr-now',required:[pc,ci]});
  input.lanes.push({environment:'ci',commands:[ci.command]});
  const normal=call('test-scope',input);
  a.equal(normal.status,'planned');
  input.lanes[0].commands=['node --test *.test.js'];
  a.ok(call('test-scope',input).issues.some(i=>i.reason==='duplicate-across-environments'));
  input.lanes[0].commands=[];
  a.equal(call('test-scope',input).issues[0].reason,'missing-test');
  input.lanes[0].commands=[pc.command];
  a.deepEqual(call('test-scope',input),normal);
  const receipt={status:'passed',evidence:'report',revision:'rev1',digest:normal.digest};
  input.observed=[{...pc,...receipt,environment:'ci',status:'skipped'},{...ci,...receipt}];
  a.deepEqual(call('test-scope',input).pending,[{id:'ui',environment:'pc'}]);
  input.observed.push({...pc,...receipt,status:'skipped'});
  a.equal(call('test-scope',input).issues[0].reason,'unproven-test');
  input.observed[2].status='passed';
  a.equal(call('test-scope',input).status,'accounted');
  a.deepEqual(call('test-scope',input).schedule,[]);
  write('unit.test.js','// new version');
  a.equal(call('test-scope',input).issues[0].reason,'stale-result');
  input.required.push(owner('unit','pc'));
  a.throws(()=>call('test-scope',input),/환경 중복/);
});
