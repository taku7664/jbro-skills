'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path'),os=require('node:os');
const {spawnSync}=require('node:child_process');
const {fixture,trials,evidenceFor,saveProof}=require('./project-fixture');
const base='../skills/jbro-harness/scripts/';
const {preview}=require(base+'design');
const {analyze}=require(base+'inventory');
const {simulate,audit}=require(base+'routes');
const {apply,restore}=require(base+'apply');
const {observe,consent}=require(base+'observations');

function sandbox(t) {
  const parent=fs.realpathSync(os.tmpdir());
  const dir=fs.mkdtempSync(path.join(parent,'project-test-'));
  t.after(()=>{
    assert.equal(path.dirname(fs.realpathSync(dir)),parent);
    assert.ok(path.basename(dir).startsWith('project-test-'));
    fs.rmSync(dir,{recursive:true});
    assert.ok(!fs.existsSync(dir));
  });
  const root=path.join(dir,'repo'),state=path.join(dir,'state');
  fs.mkdirSync(path.join(root,'docs'),{recursive:true});
  fs.mkdirSync(state);
  const write=(p,text)=>fs.writeFileSync(path.join(root,p),text);
  const read=p=>fs.readFileSync(path.join(root,p),'utf8');
  write('docs/pr.md','# PR\n\n## Opinion\n\n판단\n');
  write('AGENTS.md','기존 수동 지침\r\n');
  const design=fixture();
  const install=(draft=design)=>apply(root,draft,preview(root,draft).digest,state);
  return {dir,root,state,write,read,design,install};
}

test('프로젝트 진입점은 개선 기록을 조건부로 연결하고 개인 프로필 기록을 차단한다',t=>{
  const {root,state,read,install}=sandbox(t);
  install();
  assert.match(read('AGENTS.md'),/개선할 문제.*jbro-harness.*읽기 전용·시뮬레이션.*동의한 프로젝트/);
  assert.doesNotMatch(read('AGENTS.md'),/MISTAKES\.md/);
  assert.throws(()=>consent(os.homedir(),state,'enable'),/개인 프로필/);
  for(const key of ['CODEX_HOME','CLAUDE_CONFIG_DIR']) {
    const result=spawnSync(process.execPath,[require.resolve(base+'project'),'consent',root,state,'enable'],
      {encoding:'utf8',env:{...process.env,[key]:root}});
    assert.equal(result.status,2);
    assert.match(result.stderr,/개인 프로필/);
    assert.equal(consent(root,state).enabled,false);
  }
});

test('분석은 근거 위치만 제공하고 비밀·다른 체크아웃·실행을 제외한다',t=>{
  const {root,write}=sandbox(t);
  write('.env','DONT_SHOW');write('credentials.md','DONT_SHOW');
  write('package.json',JSON.stringify({scripts:{build:'DONT_SHOW'}}));
  write('CLAUDE.md','별도 규칙');
  fs.mkdirSync(path.join(root,'other/.git'),{recursive:true});write('other/test.md','DONT_SHOW');
  const v=analyze(root);
  assert.equal(v.conflicts.length,1);
  assert.equal(v.candidates[0].line,3);
  assert.deepEqual(v.facts.find(f=>f.path==='package.json').scripts,['build']);
  assert.doesNotMatch(JSON.stringify(v),/DONT_SHOW|credentials|other\/test/);
});

test('미리보기와 적용·재적용·원복에서 수동 본문과 외부 원본을 보존한다',t=>{
  const {root,state,write,read,design,install}=sandbox(t);
  const prev=preview(root,design);
  assert.ok(!fs.existsSync(path.join(root,'CLAUDE.md')));
  write('AGENTS.md','이후 변경');
  assert.throws(()=>apply(root,design,prev.digest,state),/미리보기/);
  write('CLAUDE.md','다른 본문');assert.throws(()=>preview(root,design),/고유/);
  write('CLAUDE.md','이후 변경');
  const applied=install();
  assert.equal(read('CLAUDE.md'),'@AGENTS.md\n');
  assert.ok(read('AGENTS.md').startsWith('이후 변경'));
  assert.deepEqual(install().changed,[]);
  const args=[root,state,path.basename(applied.backup),applied.backupHash];
  restore(...args,restore(...args).digest);
  assert.equal(read('CLAUDE.md'),'이후 변경');assert.equal(read('AGENTS.md'),'이후 변경');
  assert.equal(read('docs/pr.md'),'# PR\n\n## Opinion\n\n판단\n');
});

test('두 번째 파일에서 실패할 때 자체 변경만 복구한다',t=>{
  for(const concurrent of [false,true]){
    const {root,state,write,design,read}=sandbox(t);
    const p=preview(root,design);
    assert.throws(()=>apply(root,design,p.digest,state,(_,i)=>{
      if(i===1){if(concurrent)write(p.change[0].file,'다른 편집');throw Error('실패 주입');}
    }),/실패 주입/);
    if(concurrent) assert.equal(read(p.change[0].file),'다른 편집');
    else assert.equal(fs.existsSync(path.join(root,p.change[0].file)),false);
  }
});

test('손상·외부 링크·경로 이탈·필수 순환·고립·절 누락을 구분한다',t=>{
  const {root,state,write,install}=sandbox(t);
  for(const source of ['../outside.md','C:/outside.md','nested/x.md','credentials.md']){
    const draft=fixture();
    draft.modules[2].source=source;
    assert.throws(()=>preview(root,draft));
  }
  const loop=fixture();loop.modules[0].need=['message'];
  assert.throws(()=>preview(root,loop),/순환/);
  const orphan=fixture();orphan.routes.pop();
  assert.throws(()=>preview(root,orphan),/도달/);
  write('docs/pr.md','[test](pr.md#없는-절)');
  assert.equal(preview(root,fixture()).errors.length,1);
  write('docs/pr.md','# PR');install();
  write('.jbro-harness/security.md','수동 편집');
  assert.throws(()=>preview(root,fixture()),/수동 변경/);
  assert.ok(audit(root).errors.length);
});

test('외부 정션은 프로젝트 원본으로 읽지 않는다',t=>{
  const {root,state}=sandbox(t);
  fs.symlinkSync(state,path.join(root,'external'),'junction');
  const draft=fixture();draft.modules[2].source='external/source.md';
  assert.throws(()=>preview(root,draft),/연결/);
});

test('10개 경로를 환경별로 대조하며 선택하지 않은 절차는 읽지 않는다',t=>{
  const {root,install,write}=sandbox(t);install();
  for(const environment of ['codex','claude']) {
    const suite=trials().map(tc=>({...tc,environment}));
    const result=audit(root,suite);
    assert.deepEqual(result.errors,[]);
    for (const tc of suite) {
      const p=simulate(root,tc);
      assert.equal(p.status,'predicted');
      assert.equal(p.auto.filter(f=>f==='AGENTS.md').length,1);
    }
  }
  write('.jbro-harness/candidate.md','잘못된 본문');
  assert.equal(simulate(root,trials()[6]).status,'predicted');
  assert.throws(()=>simulate(root,trials()[7]),/근거/);
  assert.equal(simulate(root,{request:'커밋하지 말고 규격만'}).status,'unresolved');
  assert.equal(simulate(root,{...trials()[0],route:'commit'}).status,'unresolved');
});

test('조건부 참조·동일 후보 재개·입력 변경과 금지 동작을 판정한다',t=>{
  const {root,write,install,design}=sandbox(t);
  const tc={...trials()[7],revision:'v1',conditions:['bone']};
  design.expectations=[{request:tc.request,conditions:tc.conditions,
    expect:{...tc.expect,evidence:evidenceFor(tc.expect.sequence)}}];
  install();
  const report=simulate(root,tc);
  assert.ok(report.stages[2].documents.some(d=>d.id==='joint'));
  const completed={};
  for(let i=0;i<3;i++){
    const s=simulate(root,{...tc,completed}).stages[i];
    completed[s.id]=saveProof(write,s,report.route,tc.revision);
  }
  assert.equal(simulate(root,{...tc,completed}).next,'review');
  assert.equal(simulate(root,{...tc,completed,revision:'v2'}).next,'repair');
  const failure=simulate(root,{...tc,expect:{include:['missing'],exclude:['joint'],maxFiles:1}});
  assert.deepEqual(failure.extra,['joint']);assert.deepEqual(failure.missing,['missing']);assert.ok(failure.over);
});

test('프로젝트별 동의, 철회, 6유형, 재시도와 과거 이력 보존',t=>{
  const {root,state,write,read}=sandbox(t);
  const other=sandbox(t);
  const data={type:'reading',task:'t1',incident:'problem',stage:'검수',fact:'과잉 참조',impact:'비용',evidence:'검수 사례'};
  write('MISTAKES.md','이전 기록');
  assert.equal(observe(root,state,data).saved,false);
  assert.equal(read('MISTAKES.md'),'이전 기록');
  consent(root,state,'enable');
  assert.equal(observe(other.root,state,data).saved,false);
  for(const type of ['mistake','explanation','research','sequence','reading','missed-check']){
    const input={...data,type};
    assert.equal(observe(root,state,input).count,1);
    assert.equal(observe(root,state,input).count,1);
    assert.equal(observe(root,state,{...input,task:'t2'}).count,2);
  }
  assert.throws(()=>observe(root,state,{...data,fact:'password=xxx'}));
  assert.equal(read('MISTAKES.md').match(/^## /gm).length,6);
  assert.ok(read('MISTAKES.md').startsWith('이전 기록'));
  assert.equal(read('AGENTS.md'),'기존 수동 지침\r\n');
  consent(root,state,'disable');
  assert.equal(observe(root,state,data).saved,false);
});

test('하나의 규칙 갱신은 참조한 네 경로만 바꾸고 수동 영역을 보존한다',t=>{
  const {root,read,install,design}=sandbox(t);
  install();
  const unchanged=read('.jbro-harness/commit.md');
  design.modules.find(m=>m.id==='security').body='민감한 필드의 값을 제외한다.';
  const plan=preview(root,design);
  assert.deepEqual(plan.impacts,['security']);
  assert.deepEqual(plan.affectedRoutes,['message','commit','publish','both']);
  assert.deepEqual(plan.change.map(c=>c.file),['.jbro-harness/security.md','.jbro-harness/routes.json']);
  install();
  assert.equal(read('.jbro-harness/commit.md'),unchanged);
  assert.deepEqual(preview(root,design).affectedRoutes,[]);
});

test('10개 문서 일괄 참조와 보안 기준 누락, 긴 단일 행을 구별한다',t=>{
  const {root,design,install}=sandbox(t);
  const message=design.modules.find(m=>m.id==='message');
  message.need=['style','format','report','naming','joint','pr','protect','inspect','draft','brief'];
  message.body='가'.repeat(4100);
  assert.ok(preview(root,design).warnings.some(w=>w.file.endsWith('message.md')));
  install();
  const result=simulate(root,{request:'커밋 메시지만 써 줘',expect:{include:['security'],maxFiles:3}});
  assert.deepEqual(result.missing,['security']);
  assert.ok(result.over);
});

test('시뮬레이션 묶음과 단독 요청은 같은 종료점을 선택한다',t=>{
  const {root,install}=sandbox(t);install();
  const {run}=require(base+'project');
  const cases=trials().map(tc=>tc.request);
  const result=run(['simulate',root],{cases});
  assert.deepEqual(result.errors,[]);
  assert.deepEqual(result.cases.map(r=>r.stop),trials().map(t=>t.expect.stop));
});

test('일괄 요청과 검사는 실제 시작 환경·하위 경로·공통 조건을 유지한다',t=>{
  const {root,install,write}=sandbox(t);install();
  const {run}=require(base+'project');
  write('docs/CLAUDE.md','하위 Claude 기준');
  write('docs/AGENTS.md','별도 Codex 기준');
  const context={environment:'claude',cwd:'docs',conditions:['bone']};
  const request='기존 팔 동작만 수리';
  const cases=[request,{request,environment:'codex',conditions:[]}];
  const batch=run(['simulate',root],{...context,cases});
  const single=run(['simulate',root],{...context,request});
  const override=run(['simulate',root],{...context,...cases[1]});
  assert.ok(single.auto.includes('docs/CLAUDE.md'));
  assert.notEqual(single.additionalChars,override.additionalChars);
  assert.deepEqual(batch.cases.map(c=>c.chars),[single,override].map(c=>c.automaticChars+c.additionalChars));
  const tests=[{request,expect:{include:['joint']}},{request,conditions:[],expect:{exclude:['joint']}}];
  assert.deepEqual(run(['check',root],{...context,tests}).errors,[]);
  assert.throws(()=>run(['simulate',root],{environment:'unknown',cases}),/codex/);
});

test('격리 배포 사본의 CLI와 원본의 결과가 같다',t=>{
  const {root,state,install}=sandbox(t);install();
  for(const source of ['../skills','../jbro/skills']){
    const target=path.join(state,path.basename(path.dirname(path.resolve(__dirname,source))),'package');
    const origin=path.join(__dirname,source,source.includes('jbro/')?'harness':'jbro-harness');
    for(const file of fs.readdirSync(origin,{recursive:true})) {
      const from=path.join(origin,file);
      if(!fs.lstatSync(from).isFile()) continue;
      const to=path.join(target,file);
      fs.mkdirSync(path.dirname(to),{recursive:true});
      fs.writeFileSync(to,fs.readFileSync(from),{flag:'wx'});
    }
    for(const trial of trials()){
      const tc={...trial,environment:source.includes('jbro/')?'claude':'codex',cwd:'docs'};
      const result=spawnSync(process.execPath,[path.join(target,'scripts/project.js'),'simulate',root],{input:JSON.stringify(tc),encoding:'utf8'});
      assert.equal(result.status,0,result.stderr);
      assert.deepEqual(JSON.parse(result.stdout),simulate(root,tc));
    }
  }
});
