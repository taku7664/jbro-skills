'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {fixture,trials,evidenceFor,saveProof}=require('./project-fixture');
const base='../skills/jbro-harness/scripts/';
const {run}=require(base+'project');

function sandbox(t){
  const state=fs.mkdtempSync(path.join(os.tmpdir(),'skill-audit-'));
  const root=path.join(state,'source');
  const write=(name,body)=>{
    const p=path.join(root,name);
    fs.mkdirSync(path.dirname(p),{recursive:true});
    fs.writeFileSync(p,body);
  };
  write('docs/pr.md','# PR');
  t.after(()=>{
    assert.equal(path.dirname(state),path.resolve(os.tmpdir()));
    assert.ok(path.basename(state).startsWith('skill-audit-'));
    fs.rmSync(state,{recursive:true});
  });
  const read=name=>fs.readFileSync(path.join(root,name),'utf8');
  const call=(cmd,input={},...args)=>run([cmd,root,...args],input);
  const install=(d=fixture())=>call('apply',d,call('preview',d).digest,state);
  const change=input=>call('refactor',input,call('propose',input).digest,state);
  return {state,root,call,write,read,install,change};
}

test('기존 프로젝트의 빠진 절과 가져오기, 스킬과 단계별 분량을 설치 없이 진단한다',t=>{
  const {root,call,write}=sandbox(t);
  const lines=(header,n)=>header+'\n'+'줄\n'.repeat(n-1);
  write('CLAUDE.md','@AGENTS.md');
  write('skills/rig/SKILL.md',lines('[목적](WORKFLOW.md#없음)',41));
  write('skills/rig/WORKFLOW.md',lines('# 절차',219));
  write('skills/rig/forms/common.md',lines('# 공통',358));
  write('skills/rig/versioning.md',lines('# 버전',161));
  for(const [i,n] of [195,243,...Array(8).fill(95),97].entries())write('skills/rig/steps/'+i+'.md',lines('# 단계',n));
  const result=call('check');
  assert.equal(result.mode,'existing');
  assert.equal(result.errors.length,2);
  const p=result.diagnostics.paths[0];
  assert.equal(p.entryLines,260);assert.equal(p.uniqueLines,1555);
  assert.equal(p.peakAddedLines,243);assert.equal(p.separateLines,519);
  assert.equal(p.stages[0].freshStartLines,455);
  assert.ok(call('propose').candidates.some(c=>c.file.endsWith('SKILL.md')));
  assert.ok(!fs.existsSync(path.join(root,'.jbro-harness')));
});

test('짧은 혼합 문서, 부분 중복, 하위 충돌, 실제 재열람과 예측을 구분한다',t=>{
  const {call,write}=sandbox(t);
  const line='모든 작업이 끝나면 검수 결과를 원본과 대조하고 보고한다.';
  write('AGENTS.md','PR 게시 금지');write('sub/AGENTS.md','PR 게시 허용');
  write('skills/a/SKILL.md','# 스킬');
  write('skills/a/WORKFLOW.md','# 절차\n## 1. 준비\n## 2. 검토\n'+line);
  write('skills/a/forms/a.md','규칙 · 작업을 시작한다.\n게시한다.\n'+line);
  const a=call('propose',{readPaths:[{id:'one',initial:['AGENTS.md'],steps:['skills/a/SKILL.md'],
    observed:['AGENTS.md','AGENTS.md','sub/AGENTS.md']}]});
  assert.ok(a.diagnostics.overlap.length);
  assert.ok(a.diagnostics.findings.some(f=>f.missing.length&&f.issues.some(i=>i.includes('섞였'))));
  assert.equal(a.diagnostics.paths[0].observed.rereadLines,1);
  assert.deepEqual(a.diagnostics.paths[0].observed.unexpected,['sub/AGENTS.md']);
  assert.ok(a.conflicts.length);assert.ok(a.candidates.some(c=>c.kind==='workflow'));
});

test('독립 기대값은 승인 범위와 필수 규칙 누락을 차단하고 초안이 덮어쓰지 못한다',t=>{
  const {call,install,read}=sandbox(t);
  const d=fixture();d.expectations=trials();
  install(d);
  const before=read('.jbro-harness/expectations.json');
  d.modules.find(m=>m.id==='commit').need=['format'];
  assert.ok(call('preview',d).errors.some(e=>e.missing?.includes('security')));
  assert.throws(()=>install(d));
  d.expectations=[];
  assert.throws(()=>call('preview',d),/독립 검수/);
  assert.equal(read('.jbro-harness/expectations.json'),before);
  const wrong=fixture();
  wrong.routes[0].actions.push('commit');
  assert.ok(call('preview',wrong).errors.some(e=>e.violations?.includes('commit')));
});

test('독립 기준이 없으면 미검증으로 보고하고 경로표와 관리 구간의 불일치를 잡는다',t=>{
  const {call,read,write,install}=sandbox(t);install();
  assert.equal(call('check').verdict,'unverified');
  assert.ok(call('propose').coverage.unverified);
  const old=read('AGENTS.md');
  write('AGENTS.md',old+old);assert.ok(call('check').errors.length);
  write('AGENTS.md',old);
  const name='.jbro-harness/routes.json',config=JSON.parse(read(name));
  config.routes[0].actions.push('commit');write(name,JSON.stringify(config));
  assert.ok(call('check').errors.some(e=>e.reason.includes('불일치')));
});

test('조건부 단계, 명시적 선행 실행, 실패 복귀와 근거 파일 변경을 판정한다',t=>{
  const {call,write,install}=sandbox(t);
  const d=fixture(),m=id=>d.modules.find(m=>m.id===id);
  m('repair').body='기존 후보가 있으면 제작을 건너뛴다.';
  assert.ok(call('preview',d).errors.some(e=>e.reason.includes('분기')));
  m('code').need.push('repair');assert.throws(()=>call('preview',d),/run/);
  m('code').need.pop();m('code').run=['repair'];
  m('candidate').unless='existing';m('review').recoverTo='baseline';
  const q={request:'해당 화면의 코드 수정',revision:'v1',conditions:['existing']};
  const sequence=['repair','baseline','review','code'];
  d.expectations=[{request:q.request,conditions:q.conditions,expect:{sequence,stop:'화면 대조',
    include:['review'],exclude:['candidate'],evidence:evidenceFor(sequence)}}];
  install(d);
  const a=call('simulate',q);
  assert.deepEqual(a.stages.map(s=>s.id),['repair','baseline','review','code']);
  assert.equal(a.skipped[0].id,'candidate');
  assert.ok(call('simulate',{...q,conditions:[]}).stages.some(s=>s.id==='candidate'));
  const completed={};
  for(let i=0;i<a.stages.length;i++){
    const s=call('simulate',{...q,completed}).stages[i];
    completed[s.id]=saveProof(write,s,a.route,q.revision);
  }
  assert.equal(call('simulate',{...q,completed}).next,null);
  assert.equal(call('simulate',{...q,completed,failed:'review'}).next,'baseline');
  write('review.json','수정');
  assert.equal(call('simulate',{...q,completed}).next,'review');
  assert.ok(call('simulate',{...q,expect:{maxStageLines:1}}).over);
});

test('문서를 분리해도 검수 근거가 남고 Claude 사본의 절 링크를 갱신한다',t=>{
  const {call,write,read,install,change}=sandbox(t);
  const manual='# 안내\n## 규정\n읽기';
  write('AGENTS.md',manual);write('CLAUDE.md',manual);write('refs.md','[참조](CLAUDE.md#규정)');
  change({operations:[{kind:'split',from:'AGENTS.md',parts:[{heading:'규정',to:'docs/rules.md'}]}]});
  assert.equal(read('refs.md'),'[참조](docs/rules.md#규정)');
  install();
  const input={operations:[{kind:'split',from:'.jbro-harness/commit.md',parts:[
    {heading:'완료 조건과 검수',to:'docs/check.md'}]}]};
  const p=call('propose',input);
  assert.ok(p.comparison.routesAfter.length);
  change(input);
  assert.ok(call('simulate',trials()[1]).stages[0].documents.some(d=>d.file==='docs/check.md'));
  assert.deepEqual(call('check').errors,[]);
});

test('승인 지문은 새 코드 참조에 반응하고 무관한 Markdown 편집은 허용한다',t=>{
  const {call,write,read,change}=sandbox(t);
  const input={operations:[{kind:'move',from:'docs/pr.md',to:'other/guide.md'}]};
  const p=call('propose',input);write('README.md','안내');
  assert.equal(p.digest,call('propose',input).digest);
  write('src/read.js','const source="docs/pr.md"');
  const after=call('propose',input);
  assert.notEqual(after.digest,p.digest);assert.ok(after.consumers.length);
  write('CLAUDE.md','@docs/pr.md');
  assert.ok(call('propose',input).errors.some(e=>e.file==='CLAUDE.md'));
  assert.throws(()=>change(input));assert.equal(read('docs/pr.md'),'# PR');
});

test('테스트 자료와 스킬 사본은 삭제하지 않고 중복 스킬과 대안을 표시한다',t=>{
  const {call,write}=sandbox(t);
  for(const name of ['a','b'])write('extensions/git/testWorkspace/docs/'+name+'.md','# 동일');
  write('.agents/skills/inspect/SKILL.md','[작업](../../../docs/pr.md)');
  const p=call('propose',{activities:[{source:'docs/pr.md',evidence:'두 번 요청',signals:{
    repeated:true,independent:true,hasInput:true,hasStop:true}}]});
  assert.ok(!p.candidates.some(c=>c.kind==='dedupe'));
  assert.equal(p.actions[0].kind,'keep');
  const op={kind:'skill',clients:['claude'],source:'docs/pr.md',name:'inspect',description:'검사할 때'};
  assert.equal(call('propose',{operations:[op]}).skillReview[0].overlap.length,1);
});

test('프로젝트 교체 뒤에는 같은 경로라도 이전 동의를 사용하지 않는다',t=>{
  const {call,root,state}=sandbox(t);
  call('consent',{},state,'enable');
  fs.renameSync(root,path.join(state,'old'));fs.mkdirSync(root);
  assert.equal(call('consent',{},state,'status').enabled,false);
  assert.ok(!fs.existsSync(path.join(root,'MISTAKES.md')));
});

test('개선 근거, 해결 조건과 재발을 보존하고 일반 제안에는 요약만 포함한다',t=>{
  const {call,state,read}=sandbox(t);
  const incident={task:'one',type:'reading',incident:'rig',stage:'검수',fact:'재열람',impact:'열람 증가',evidence:'first.md'};
  call('consent',{},state,'enable');
  const save=params=>call('observe',{...incident,...params},state);
  save({});assert.throws(()=>save({status:'resolved'}),/사례/);
  save({status:'resolved',before:'두 번',after:'한 번',counter:'수리 경로',followup:'확인'});
  save({task:'two',evidence:'second.md'});
  const record=call('improve',{incident:'rig'}).items[0];
  assert.equal(record.count,2);assert.ok(record.recurred);assert.equal(record.status,'open');
  assert.ok(read('MISTAKES.md').includes('first.md'));
  const p=call('propose');assert.equal(p.history.recurring[0].count,2);
  assert.doesNotMatch(JSON.stringify(p),/first\.md|second\.md/);
  assert.deepEqual(p.change,[]);
});
