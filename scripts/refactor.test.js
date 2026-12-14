'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawnSync}=require('node:child_process');
const base='../skills/jbro-harness/scripts/';
const {run}=require(base+'project');
const {refactor}=require(base+'refactor');
const {fixture}=require('./project-fixture');

function sample(t) {
  const parent=fs.realpathSync(os.tmpdir());
  const state=fs.mkdtempSync(path.join(parent,'refactor-test-'));
  const root=path.join(state,'source');
  fs.mkdirSync(root);
  t.after(()=>{
    assert.equal(path.dirname(fs.realpathSync(state)),parent);
    assert.ok(path.basename(state).startsWith('refactor-test-'));
    fs.rmSync(state,{recursive:true});
  });
  function write(name,body) {
    const dest=path.join(root,name);
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.writeFileSync(dest,body);
  }
  const read=file=>fs.readFileSync(path.join(root,file),'utf8');
  const snapshot=()=>fs.readdirSync(root,{recursive:true}).sort().map(f=>[f,fs.lstatSync(path.join(root,f)).isFile()?read(f):null]);
  const cmd=(name,input,...params)=>run([name,root,...params],input);
  const propose=(input,file)=>cmd('propose',input,file);
  const apply=input=>cmd('refactor',input,propose(input).digest,state);
  const restore=b=>{
    const args=[state,path.basename(b.backup),b.backupHash];
    return cmd('restore',{},...args,cmd('restore',{},...args).digest);
  };
  return {root,state,write,read,snapshot,cmd,propose,apply,restore};
}

test('배포 사본과 독립 관리 모듈을 통합 대상으로 보지 않는다',t=>{
  const {write,apply,propose}=sample(t);
  for(const dir of ['skills','jbro/skills']) {
    write(dir+'/one/SKILL.md','# one');
    write(dir+'/one/references/run.md','동일한 배포 사본');
  }
  write('docs/pr.md','# PR');
  write('docs/work.md','## 입력\n리그\n## 완료 조건\n판정');
  apply({draft:fixture()});
  const review=propose({});
  assert.deepEqual(review.candidates.filter(c=>['merge','dedupe'].includes(c.kind)),[]);
  assert.ok(review.review.some(h=>h.source==='docs/work.md'&&h.kind==='skill'));
});

test('배포 예시대로 분리하고 두 프로젝트 스킬과 링크를 만들고 복원한다',t=>{
  const {write,read,snapshot,apply,restore,propose}=sample(t);
  const input=require('../skills/jbro-harness/templates/refactor.json');
  write('docs/rig.md','# 리깅\n## 독립 검수\n입력 후보를 검수함\n');
  write('README.md','[보기](docs/rig.md#독립-검수)');
  const before=snapshot(),report=propose(input);
  assert.equal(report.actions[0].kind,'skill');
  assert.deepEqual(report.errors,[]);
  assert.deepEqual(report.warnings,[]);
  assert.deepEqual(snapshot(),before);
  const backup=apply(input);
  assert.match(read('README.md'),/features\/rig\/docs\/inspect.md#독립-검수/);
  for(const dir of ['.agents','.claude'])
    assert.match(read(dir+'/skills/rig-inspect/SKILL.md'),/features\/rig\/docs\/inspect.md/);
  restore(backup);assert.deepEqual(snapshot(),before);
});

test('본문 분리만 해도 같은 Claude 사본은 참조로 바꾸며 고유 지침은 유지한다',t=>{
  const {write,read,apply,restore}=sample(t);
  write('AGENTS.md','# 안내\n## 검수\n내용\n');
  const plan={operations:[{kind:'split',from:'AGENTS.md',parts:[{heading:'검수',to:'docs/check.md'}]}]};
  for(const before of [read('AGENTS.md'),'별도 사용자 지침']) {
    write('CLAUDE.md',before);
    const backup=apply(plan);
    assert.equal(read('CLAUDE.md'),before==='별도 사용자 지침'?before:'@AGENTS.md\n');
    restore(backup);
    assert.equal(read('CLAUDE.md'),before);
  }
});

test('동일한 진입 문서의 수동 절을 분리하고 생성 모듈을 스킬 원본으로 연결한다',t=>{
  const {write,read,snapshot,apply,restore,propose}=sample(t);
  write('docs/pr.md','# PR');
  write('AGENTS.md','# 안내\n## 리깅\n내용\n');
  write('CLAUDE.md','고유 지침');
  const data={draft:fixture(),operations:[
    {kind:'split',from:'AGENTS.md',parts:[{heading:'리깅',to:'문서/작업 안내.md'}]},
    {kind:'skill',source:'.jbro-harness/inspect.md',clients:['codex'],name:'check-rig',description:'검사 요청에 사용'}
  ]};
  assert.throws(()=>propose(data),/고유한/);
  write('CLAUDE.md',read('AGENTS.md'));
  const before=snapshot(),backup=apply(data);
  assert.equal(read('CLAUDE.md'),'@AGENTS.md\n');
  assert.match(read('AGENTS.md'),/작업%20안내.md/);
  assert.match(read('.agents/skills/check-rig/SKILL.md'),/\.jbro-harness\/inspect.md/);
  restore(backup);assert.deepEqual(snapshot(),before);
});

test('설계만 요청하면 실제 구조 근거와 개선 유형을 제시하고 아무것도 쓰지 않는다',t=>{
  const {write,snapshot,propose}=sample(t);
  write('plugins/rig/README.md','[보기](../../docs/run.md)');
  write('docs/run.md','# 지침\n## 단계 1\n## 단계 2\n'+'가'.repeat(4100));
  write('docs/copy.md','# 지침\n## 단계 1\n## 단계 2\n'+'가'.repeat(4100));
  const before=snapshot();
  const signals=[{sharedRule:true},{independent:true},{staged:true},
    {repeated:true,independent:true,hasInput:true,hasStop:true,staged:true},
    {repeated:true,deterministic:true},{testable:true,regression:true},{}];
  const r=propose({activities:signals.map(s=>({source:'docs/run.md',signals:s,evidence:'작업 표본'}))});
  assert.equal(r.digest,null);
  assert.deepEqual(r.change,[]);
  assert.equal(r.layout.recommended,'hybrid');
  assert.equal(r.layout.alternatives.length,3);
  for(const kind of ['split','move','dedupe','workflow'])assert.ok(r.candidates.some(item=>item.kind===kind));
  assert.deepEqual(r.actions.map(item=>item.kind),['rule','action','workflow','skill','tool','test','keep']);
  assert.ok(r.actions[3].retainWorkflow);
  assert.deepEqual(snapshot(),before);
});

test('하위 절 분리와 이동 시 들어오는 링크와 나가는 이미지·절 링크를 바꾸고 코드 예시는 보존한다',t=>{
  const {write,read,snapshot,propose,apply,restore}=sample(t);
  write('guide.md','# 안내\n\n## 검사\n[자세](#팔) [자료](docs/read.md)\n### 팔\n![그림](img/a.png)\n## 수리\n[검사](#검사)\n');
  write('docs/read.md','# 자료\n[검사](../guide.md#팔)\n');
  write('README.md','[팔](guide.md#팔)\n[원문](guide.md)\n`[보기](docs/read.md)`\n```md\n[보기](docs/read.md)\n```\n');
  const before=snapshot();
  const plan={operations:[
    {kind:'split',from:'guide.md',parts:[{heading:'검사',to:'features/rig/check.md'}]},
    {kind:'move',from:'docs/read.md',to:'guides/source.md'}
  ]};
  const p=propose(plan,'features/rig/check.md');
  assert.deepEqual(p.errors,[]);
  assert.equal(p.change.find(c=>c.file==='guide.md').proposed,undefined);
  assert.ok(p.links.length>=4);
  assert.deepEqual(snapshot(),before);
  const b=apply(plan);
  assert.match(read('guide.md'),/\[검사\]\(features\/rig\/check.md#검사\)/);
  assert.match(read('guides/source.md'),/\.\.\/features\/rig\/check.md#팔/);
  assert.match(read('features/rig/check.md'),/\.\.\/\.\.\/guides\/source.md/);
  assert.match(read('features/rig/check.md'),/\.\.\/\.\.\/img\/a.png/);
  assert.match(read('features/rig/check.md'),/\[자세\]\(#팔\)/);
  assert.match(read('README.md'),/features\/rig\/check.md#팔/);
  assert.equal(read('README.md').split('docs/read.md').length,3);
  restore(b);
  assert.deepEqual(snapshot(),before);
});

test('통합과 같은 내용의 중복 제거를 명시한 경우만 원본을 정리한다',t=>{
  const {write,read,snapshot,apply,restore,propose}=sample(t);
  write('a.md','# 첫째\n[다음](b.md#둘째)');
  write('b.md','# 둘째\n문서');
  write('u.md','공통'); write('v.md','공통');
  write('README.md','[첫째](a.md#첫째)\n[공통](u.md)');
  const before=snapshot();
  const plan={operations:[{kind:'merge',from:['a.md','b.md'],to:'docs/all.md'},{kind:'dedupe',from:'u.md',to:'v.md'}]};
  const backup=apply(plan);
  assert.match(read('docs/all.md'),/# 첫째[\s\S]+# 둘째/);
  assert.match(read('README.md'),/docs\/all.md#첫째/);
  assert.match(read('README.md'),/\(v.md\)/);
  restore(backup);
  assert.deepEqual(snapshot(),before);
  write('v.md','수동 수정');
  assert.throws(()=>propose(plan),/동일한/);
});

test('새 배치와 스킬은 명시한 두 프로젝트 폴더에만 만들고 원문 복사 없이 복구한다',t=>{
  const {write,read,snapshot,apply,restore,cmd}=sample(t);
  write('docs/pr.md','# PR\n\n## Opinion\n\n의견\n');
  write('AGENTS.md','# 안내\n## 작업\n내용 보존\n');
  const before=snapshot();
  const draft=fixture();
  draft.modules[0].location='.jbro-harness/rules/format.md';
  draft.modules.find(m=>m.id==='inspect').location='features/rig/.jbro-harness/checks/inspect.md';
  const data={draft,operations:[
    {kind:'split',from:'AGENTS.md',parts:[{heading:'작업',to:'docs/do.md'}]},
    {kind:'skill',source:'docs/do.md',clients:['codex','claude'],name:'rig-check',description:'리깅 검수 요청에 사용합니다.'}
  ]};
  const b=apply(data);
  for(const folder of ['.agents','.claude']) {
    const body=read(folder+'/skills/rig-check/SKILL.md');
    assert.match(body,/\.\.\/\.\.\/\.\.\/docs\/do.md/);
    assert.doesNotMatch(body,/내용 보존/);
  }
  assert.match(read('docs/do.md'),/내용 보존/);
  assert.equal(read('CLAUDE.md'),'@AGENTS.md\n');
  assert.match(read('AGENTS.md'),/features\/rig\/\.jbro-harness\/checks\/inspect.md/);
  assert.deepEqual(cmd('check',{}).errors,[]);
  assert.equal(cmd('preview',draft).change.length,0);
  restore(b);assert.deepEqual(snapshot(),before);
});

test('기존 관리 경로를 옮긴 후에도 인덱스와 진입점이 일치한다',t=>{
  const {write,cmd,read,snapshot,apply,restore}=sample(t);
  write('docs/pr.md','# PR');
  const draft=fixture();
  const initial=apply({draft});
  const before=snapshot();
  const operations=[
    {kind:'move',from:'.jbro-harness/commit.md',to:'.jbro-harness/actions/commit.md'},
    {kind:'move',from:'docs/pr.md',to:'docs/publish/pr.md'}
  ];
  const b=apply({operations});
  assert.deepEqual(cmd('check',{}).errors,[]);
  assert.match(read('AGENTS.md'),/actions\/commit.md/);
  assert.match(read('.jbro-harness/draft.md'),/docs\/publish\/pr.md/);
  assert.equal(cmd('simulate',{request:'지금 스테이징한 것만 커밋'}).status,'predicted');
  restore(b);assert.deepEqual(snapshot(),before);restore(initial);
});

test('계획 변경·후속 편집·원본 충돌·경계 이탈을 차단한다',t=>{
  const {state,write,snapshot,cmd,propose,apply,restore}=sample(t);
  write('a.md','원문');write('b.md','기존');write('MISTAKES.md','기록');
  const move=(to,from='a.md')=>({operations:[{kind:'move',from,to}]});
  const plan=move('docs/new.md'),p=propose(plan);
  const before=snapshot();
  for(const invalid of [move('../out.md'),move('b.md'),move('B.md'),move('CLAUDE.md'),move('docs/log.md','MISTAKES.md'),move('a.key')])
    assert.throws(()=>propose(invalid));
  assert.throws(()=>cmd('refactor',plan),/지문/);
  assert.throws(()=>cmd('refactor',move('other.md'),p.digest,state),/제안 이후/);
  assert.deepEqual(snapshot(),before);
  write('README.md','[새 링크](a.md)');
  assert.throws(()=>cmd('refactor',plan,p.digest,state),/제안 이후/);
  const b=apply(plan);
  write('docs/new.md','후속 편집');
  assert.throws(()=>restore(b),/후속 변경/);
});

test('적용 도중 실패하면 새 폴더까지 복구하고 원본을 보존한다',t=>{
  const {root,state,write,propose,snapshot}=sample(t);
  write('a.md','# 문서');
  const input={operations:[{kind:'move',from:'a.md',to:'nested/docs/doc.md'}]};
  const p=propose(input),before=snapshot();
  assert.throws(()=>refactor(root,input,p.digest,state,(_,i)=>{if(i===1)throw Error('실패 주입');}),/실패 주입/);
  assert.deepEqual(snapshot(),before);
});

test('CLI 제안은 기본적으로 읽기 전용이며 상세 출력은 선택한 파일만 포함한다',t=>{
  const {root,write,snapshot}=sample(t);
  write('guide.md','# 비공개 본문');
  const before=snapshot();
  const cli=spawnSync(process.execPath,[require.resolve(base+'project'),'propose',root],{
    input:JSON.stringify({operations:[{kind:'move',from:'guide.md',to:'docs/guide.md'}]}),encoding:'utf8'});
  assert.equal(cli.status,0,cli.stderr);
  assert.ok(JSON.parse(cli.stdout).digest);
  assert.doesNotMatch(cli.stdout,/비공개 본문/);
  assert.deepEqual(snapshot(),before);
});
