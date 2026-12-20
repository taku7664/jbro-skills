'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const base='../skills/jbro-harness/scripts/';
const {run}=require(base+'project');
const {hash}=require(base+'files');
const {fixture,trials}=require('./project-fixture');

function policy() {
  return {risk:'validator',oracle:'설계자가 승인한 부품별 색과 배경 역할표',inputs:['layout.json'],
    targets:['modal'],outside:[{id:'gamepad',reason:'실기 조작은 별도 제품 검사'}],
    coverage:{discovery:{fixed:'단일 고정 표본의 역할 교환 시험'},requirements:[
      {id:'role',source:'역할표',claim:'허용된 조합 유지',targets:['modal'],level:'execution',modes:['swap']}
    ]},
    checks:[
      {id:'visible',requirement:'role',target:'modal',kind:'normal',expected:'paper'},
      {id:'swapped',target:'modal',kind:'mutation',requirement:'role',mode:'swap',control:'visible',fault:'swap modal layers',expected:'wrong-role'},
      {id:'restored',target:'modal',kind:'recovery',requirement:'role',control:'visible',mutation:'swapped',expected:'paper'}
    ]};
}
// Outcomes come from running a small checker on two independent inputs.
function observe(checker=sample=>sample.panel==='paper'&&sample.backdrop==='dim'){
  const normal={panel:'paper',backdrop:'dim'};
  const mutation={panel:'dim',backdrop:'paper'};
  const ok=checker(normal),bad=checker(mutation),recovered=checker(normal);
  return [
    {id:'visible',target:'modal',kind:'normal',status:ok?'PASS':'FAIL',actual:normal.panel},
    {id:'swapped',target:'modal',kind:'mutation',status:bad?'PASS':'REJECT',actual:bad?'accepted':'wrong-role'},
    {id:'restored',target:'modal',kind:'recovery',status:recovered?'PASS':'FAIL',actual:normal.panel}
  ];
}

function setup(t,contract=true) {
  const dir=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'evidence-'));
  const root=path.join(dir,'source'),out=path.join(dir,'proof');
  fs.mkdirSync(root);fs.mkdirSync(out);fs.mkdirSync(path.join(root,'docs'));
  const write=(file,raw)=>fs.writeFileSync(path.join(root,file),raw);
  write('docs/pr.md','# PR');write('layout.json','{"panel":"paper"}');
  t.after(()=>{
    assert.equal(path.dirname(dir),fs.realpathSync(os.tmpdir()));
    assert.ok(path.basename(dir).startsWith('evidence-'));
    fs.rmSync(dir,{recursive:true});
  });
  const call=(cmd,input,...args)=>run([cmd,root,...args],input);
  const install=d=>call('apply',d,call('preview',d).digest,dir);
  const d=fixture(),tc=trials()[6];
  if(contract)tc.expect.evidence={inspect:policy()};
  d.expectations=[tc];install(d);
  const input={request:tc.request,revision:'build-1'};
  const sim=call('simulate',input);
  function submit(stage,rows=observe(),route=sim.route,patch={}) {
    const data={version:1,route,stage:stage.id,revision:input.revision,fingerprint:stage.fingerprint,
      results:rows.map(row=>({level:'execution',...row})),
      review:{probe:'대조 표본에서 두 값 모두 비워 보기',observed:'검사기가 두 값 누락을 거부함',outcome:'clear'},...patch};
    const raw=JSON.stringify(data),file=stage.id+'.json';
    fs.writeFileSync(path.join(out,file),raw);
    return {fingerprint:stage.fingerprint,proof:{file,hash:hash(raw)}};
  }
  const verify=(rows,patch)=>call('verify',{...input,completed:{inspect:submit(sim.stages[0],rows,sim.route,patch)}},out);
  return {root,out,call,write,input,sim,submit,verify,d};
}

test('실제 정상·결함 입력을 모두 평가하며 항상 성공 또는 실패하는 검사기를 거부한다',t=>{
  const {sim,verify}=setup(t);
  assert.equal(sim.routeVerified,true);
  assert.equal(sim.verified,false);
  assert.equal(sim.next,'inspect');
  const valid=verify();
  assert.equal(valid.status,'verified');
  assert.equal(valid.next,null);
  assert.equal(valid.stages[0].proof.covered,1);
  assert.equal(valid.stages[0].outside[0].id,'gamepad');
  for(const checker of [()=>true,()=>false,s=>!!s.panel&&!!s.backdrop]){
    const result=verify(observe(checker));
    assert.equal(result.verified,false);
    assert.equal(result.next,'inspect');
    assert.deepEqual(result.reopened,['inspect']);
  }
});

test('파일 지문이 맞아도 FAIL·빈 파일·잘못된 행·기존 텍스트 근거는 재사용하지 않는다',t=>{
  const {call,out,input,sim}=setup(t);
  for(const raw of ['FAIL','','검수 완료','PASS','null','{}','[{"id":"wrong-case","status":"PASS"},{"id":"wrong-case","status":"PASS"}]']){
    fs.writeFileSync(path.join(out,'result.json'),raw);
    const completed={inspect:{fingerprint:sim.stages[0].fingerprint,proof:{file:'result.json',hash:hash(raw)}}};
    const r=call('simulate',{...input,completed},out);
    assert.equal(r.verified,false);assert.equal(r.next,'inspect');
  }
});

test('누락·중복·추가·종류 오류·대상 오류·다른 거부 원인·다른 빌드는 모두 거부한다',t=>{
  const {verify}=setup(t);
  const [good,bad,restore]=observe();
  for(const rows of [[],[good],[good,bad],[good,restore,bad],[good,bad,restore,good],
    [good,bad,restore,{...bad,id:'extra'}],[good,{...bad,kind:'normal'},restore],
    [good,{...bad,target:'other'},restore],[good,{...bad,actual:'timeout'},restore],
    [good,{...bad,status:'SKIP'},restore],[{...good,actual:'dim'},bad,restore],
    [good,{...bad,status:'FAIL'},restore],[good,bad,{...restore,status:'FAIL'}]]){
    const r=verify(rows);
    assert.equal(r.status,'failed');assert.equal(r.next,'inspect');
  }
  for(const patch of [{stage:'repair'},{version:2},{revision:'build-2'},{route:'commit'},{fingerprint:'wrong'},{status:'FAIL'}])
    assert.equal(verify(undefined,patch).verified,false);
});

test('미등록 근거를 요청에서 주입하거나 승인된 실패 조건을 삭제할 수 없다',t=>{
  const {input,call,sim,submit,out,d}=setup(t,false);
  const r=call('verify',{...input,expect:{evidence:{inspect:policy()}},completed:{inspect:submit(sim.stages[0])}},out);
  assert.equal(r.verified,false);assert.deepEqual(r.verification.missingPolicies,['inspect']);
  const {validatePolicy}=require(base+'evidence');
  for(const mutate of [
    p=>p.checks.pop(),p=>p.checks.push(p.checks[0]),p=>p.targets.push('uncovered'),
    p=>p.checks[1].control='absent',p=>p.checks[1].expected='FAIL',p=>p.outside[0].id='modal',
    p=>p.risk='unknown',p=>p.oracle='',p=>p.inputs=['../outside'],
    p=>{p.risk='high';p.checks.pop();}
  ]){
    const p=policy();mutate(p);
    assert.throws(()=>validatePolicy({...d.expectations[0].expect,evidence:{inspect:p}}));
  }
});

test('대상과 검증 기준, 작업 위치, 실행 환경이 달라지면 이전 PASS를 무효화한다',t=>{
  const {root,out,input,sim,submit,call,write,d}=setup(t);
  const q={...input,completed:{inspect:submit(sim.stages[0])}};
  const check=extras=>call('verify',{...q,...extras},out).verified;
  assert.ok(check({}));
  for(const extras of [{invalidated:['inspect']},{environment:'claude'},{cwd:'docs'},{revision:'v2'}])
    assert.equal(check(extras),false);
  write('layout.json','other');assert.equal(check({}),false);
  fs.unlinkSync(path.join(root,'layout.json'));assert.equal(check({}),false);
  write('layout.json','{"panel":"paper"}');
  d.expectations[0].expect.evidence.inspect.oracle='다른 버전의 검수표';
  write('.jbro-harness/expectations.json',JSON.stringify(d.expectations));
  assert.equal(check({}),false);
});

test('CLI 검증은 읽기 전용이며 증거 없이 경로만 맞을 때 실패 종료한다',t=>{
  const {root,out,input,sim,submit}=setup(t);
  for(const dir of ['../skills/jbro-harness','../jbro/skills/harness']){
    const cli=q=>spawnSync(process.execPath,[require.resolve(dir+'/scripts/project.js'),'verify',root,out],
      {input:JSON.stringify(q),encoding:'utf8'});
    assert.equal(cli(input).status,1);
    const completed={inspect:submit(sim.stages[0])};
    const q={...input,completed};
    const saved=fs.readFileSync(path.join(out,'inspect.json'));
    assert.equal(cli(q).status,0);
    assert.deepEqual(fs.readFileSync(path.join(out,'inspect.json')),saved);
    assert.equal(cli({cases:[q,input]}).status,1);
  }
});

test('PLAN에서 결함 발견 시 해당 단계와 의존 결과만 다시 열고 별도 실기 검수는 분리한다',t=>{
  const {out,input,submit,call}=setup(t);
  const spec={version:1,id:'ui',phases:[
    {id:'theme',dependsOn:[],evidence:policy()},
    {id:'render',dependsOn:['theme'],evidence:policy()},
    {id:'inventory',dependsOn:[],evidence:policy()}
  ]};
  const save=()=>fs.writeFileSync(path.join(out,'checks.json'),JSON.stringify(spec));
  save();
  const completed={};
  const checkPlan=(more={})=>call('verify-plan',{revision:input.revision,completed,...more},out);
  const start=checkPlan();
  assert.deepEqual(start.ready,['theme','inventory']);
  for(const s of start.stages.filter(s=>s.status==='pending'))completed[s.id]=submit(s,observe(),start.route);
  const middle=checkPlan();
  assert.deepEqual(middle.ready,['render']);
  completed.render=submit(middle.stages[1],observe(),start.route);
  assert.ok(checkPlan().verified);
  const revoked=checkPlan({invalidated:['theme']});
  assert.deepEqual(revoked.progress,{verified:1,required:3});
  assert.deepEqual(revoked.reopened,['theme','render']);
  assert.deepEqual(revoked.ready,['theme']);
  assert.deepEqual(revoked.stages[1].blockedBy,['theme']);
  assert.equal(revoked.stages[2].status,'verified');
  fs.writeFileSync(path.join(out,'theme.json'),'FAIL');
  assert.deepEqual(checkPlan().reopened,['theme','render']);
  spec.phases[0].dependsOn=['render'];save();
  assert.throws(()=>checkPlan(),/선행 단계/);
});

test('검사 대상별 분모와 실제 원본의 지문을 대조하고 빠진 검사 수를 숨기지 않는다',t=>{
  const {out,input,submit,call}=setup(t);
  const rule=policy();
  rule.artifacts=['view.png'];
  rule.targets.push('inventory');
  rule.coverage.requirements.push({id:'count',source:'목록 표본',claim:'항목 수 일치',
    targets:['inventory'],level:'execution',modes:['remove']});
  rule.checks.push({id:'items',target:'inventory',kind:'normal',requirement:'count',expected:2},
    {id:'empty',target:'inventory',kind:'mutation',requirement:'count',mode:'remove',fault:'누락',expected:'count-mismatch',control:'items'},
    {id:'recount',target:'inventory',kind:'recovery',requirement:'count',control:'items',mutation:'empty',expected:2});
  fs.writeFileSync(path.join(out,'checks.json'),JSON.stringify({version:1,id:'ui',phases:[{id:'draw',dependsOn:[],evidence:rule}]}));
  const media=Buffer.from([0,12,240,8]);
  const file=path.join(out,'view.png');fs.writeFileSync(file,media);
  const verify=completed=>call('verify-plan',{revision:input.revision,completed},out);
  const first=verify({});
  const save=rows=>({draw:submit(first.stages[0],rows,first.route,{artifacts:{'view.png':hash(media)}})});
  const partial=verify(save(observe())).stages[0].proof;
  assert.equal(partial.covered,1);assert.equal(partial.targets,2);assert.equal(partial.required,6);
  const rows=[...observe(),{id:'items',target:'inventory',kind:'normal',status:'PASS',actual:2},
    {id:'empty',target:'inventory',kind:'mutation',status:'REJECT',actual:'count-mismatch'},
    {id:'recount',target:'inventory',kind:'recovery',status:'PASS',actual:2}];
  const full=save(rows);
  assert.ok(verify(full).verified);
  fs.writeFileSync(file,Buffer.from([2]));
  assert.equal(verify(full).verified,false);
  fs.writeFileSync(file,'');
  const empty={draw:submit(first.stages[0],rows,first.route,{artifacts:{'view.png':hash('')}})};
  assert.equal(verify(empty).verified,false);
});

test('프로젝트 경로와 check도 빠진 실패 유형과 미등록 사용처를 표시한다',t=>{
  const {input,call,write,d,verify}=setup(t);
  const rule=d.expectations[0].expect.evidence.inspect;
  rule.coverage.requirements[0].modes.push('remove');
  rule.coverage.discovery={directory:'docs',suffixes:['.md'],entries:[{key:'docs/pr.md',targets:['modal']}]};
  write('.jbro-harness/expectations.json',JSON.stringify(d.expectations));
  write('docs/extra.md','New');
  const stage=call('simulate',input).stages[0];
  assert.deepEqual(stage.coverage.requirements[0].missing,['remove']);
  const report=call('check',input);
  assert.match(JSON.stringify(report.errors),/extra.md/);
  assert.match(JSON.stringify(report.errors),/remove/);
  assert.equal(verify().verified,false);
});
