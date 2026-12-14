'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {run}=require('../skills/jbro-harness/scripts/project');
const {fixture,trials,evidenceFor,saveProof}=require('./project-fixture');
const {hash}=require('../skills/jbro-harness/scripts/files');

function project(t) {
  const tmp=fs.realpathSync(os.tmpdir()),parent=fs.mkdtempSync(path.join(tmp,'structure-'));
  const root=path.join(parent,'root'),state=path.join(parent,'state');
  fs.mkdirSync(state);
  t.after(()=>{
    assert.equal(path.dirname(parent),tmp);
    assert.ok(path.basename(parent).startsWith('structure-'));
    fs.rmSync(parent,{recursive:true});
  });
  const write=(file,body)=>{
    const to=path.join(root,file);
    fs.mkdirSync(path.dirname(to),{recursive:true});fs.writeFileSync(to,body);
  };
  const read=file=>fs.readFileSync(path.join(root,file),'utf8');
  const call=(cmd,q={},...args)=>run([cmd,root,...args],q);
  write('AGENTS.md','# Guide\n[Policy](docs/main.md)\n');write('docs/main.md','# Policy\n');
  return {write,read,call,state,root};
}

test('새 파일 형식을 발견하고 진입점과 비공개·생성물·바이너리·조사 불가를 구분한다',t=>{
  const {write,call}=project(t);
  write('host/map.newformat','load("res://host/ui.part")');
  write('host/ui.part','custom');write('old/a.cmake','add_subdirectory(mod)');
  write('old/mod/CMakeLists.txt','project(APP)');
  write('assets/a.png',Buffer.from([0,1]));write('src/test.opaque','\0');
  write('.npmrc','hidden');write('.env.local','hidden');write('vendor/z.js','hidden');
  write('build/cache.bin','hidden');write('other/.git/HEAD','ignored');write('other/private.md','hidden');
  const all=call('analyze',{},'--all');
  assert.doesNotMatch(JSON.stringify(all),/hidden|\.npmrc|other\/private|vendor\/z/);
  const {extensions,edges,excluded}=all.structure;
  assert.equal(extensions.find(x=>x.extension==='.newformat').inspected,1);
  assert.equal(extensions.find(x=>x.extension==='.opaque').inspected,0);
  assert.ok(edges.some(x=>x.to==='host/ui.part'&&x.status==='linked'));
  assert.ok(edges.some(x=>x.to==='old/mod/CMakeLists.txt'&&x.status==='linked'));
  for(const key of ['private','generated','dependencies','nested','media','unreadable'])assert.ok(excluded[key],key);
  assert.equal(call('structure',{focus:'host/',limit:1}).counts.edges,1);
  assert.equal(call('structure',{focus:'host/',limit:1,offset:1}).edges.length,0);
  assert.throws(()=>call('structure',{offset:-1}));
});

test('CI·명령·검사·구현 경로를 정적으로 연결하고 끊긴 항목과 해석하지 못한 명령을 구분한다',t=>{
  const {write,call,root}=project(t);
  write('.github/workflows/ci.yml','steps:\n  - run: |\n      npm run validate\n');
  const script=target=>write('package.json',JSON.stringify({scripts:{validate:'node '+target,
    prepare:'node -e "require(\'fs\').writeFileSync(\'executed\',\'NEVER_SHOW\')"'}}));
  script('qa/run.js');write('qa/run.js','const m=require("../lib/model")');
  write('lib/model.js','exports.go=true');
  const snapshot=call('structure');
  assert.equal(snapshot.workflows[0].status,'linked');
  assert.ok(snapshot.dependencies.some(edge=>edge.from==='qa'&&edge.to==='lib'));
  assert.deepEqual(snapshot.workflows[0].steps.map(x=>x.to),['package.json#validate','qa/run.js','lib/model.js']);
  assert.ok(snapshot.unresolved.some(x=>x.script==='prepare'));
  assert.doesNotMatch(JSON.stringify(snapshot),/NEVER_SHOW/);
  const advice=call('propose',{activities:[{source:'qa/run.js',signals:{regression:true,testable:true},evidence:'Repeated faults'}]});
  assert.equal(advice.actions[0].kind,'test');
  assert.equal(advice.actions[0].needsDocument,true);
  script('qa/missing.js');
  assert.equal(call('check').verdict,'failed');
  for(const cmd of ['analyze','check','propose','structure']) {
    const result=call(cmd);
    assert.equal((result.structure||result).problems[0].to,'qa/missing.js');
  }
  assert.ok(!fs.existsSync(path.join(root,'executed')));
  write('package.json','{"scripts":{}}');
  assert.equal(call('check').verdict,'failed');
  write('plugins/empty/unused.xyz','unrelated');
  assert.notEqual(call('propose').layout.recommended,'hybrid');
});

test('각주·중첩 목록의 실제 링크를 고치고 코드 예시를 보존한다',t=>{
  const {call,write,read,state}=project(t);
  const sample='[^1]: [Guide](docs/main.md)\n\n- Top\n  - Middle\n    - [Guide](docs/main.md)\n\n~~~md\n[Guide](docs/main.md)\n~~~\n';
  write('more.md',sample);
  assert.equal(call('check').errors.length,0);
  const q={operations:[{kind:'move',from:'docs/main.md',to:'docs/guide.md'}]};
  const p=call('propose',q);call('refactor',q,p.digest,state);
  assert.equal(read('more.md'),sample.replace('docs/main.md','docs/guide.md').replace('docs/main.md','docs/guide.md'));
});

test('새로운 소스 형식에서 이동·복원 예정 문서를 참조하면 사용자 파일을 보존한다',t=>{
  for(const ext of ['gd','lua','customscript']){
    const {write,read,call,state}=project(t);
    const q={operations:[{kind:'move',from:'docs/main.md',to:'docs/new.md'}]};
    const original=call('propose',q);
    write('use.'+ext,'const ref="res://docs/main.md"');
    assert.ok(call('propose',q).errors.length);
    assert.throws(()=>call('refactor',q,original.digest,state));
    assert.equal(read('docs/main.md'),'# Policy\n');
    write('use.'+ext,'');
    const result=call('refactor',q,call('propose',q).digest,state);
    const args=[state,path.basename(result.backup),result.backupHash];
    const undo=call('restore',{},...args);
    write('use.'+ext,'path="docs/new.md"');
    assert.throws(()=>call('restore',{},...args,undo.digest),/후속 변경/);
    write('use.'+ext,'');write('later.md','[Review](docs/new.md)');
    assert.throws(()=>call('restore',{},...args,undo.digest),/후속 변경/);
    assert.equal(read('docs/new.md'),'# Policy\n');
  }
});

test('판정값이 같아도 선행 단계의 원본이 교체되면 후속 근거를 다시 요구한다',t=>{
  const {write,read,call,state}=project(t);
  const draft=fixture(),rt=trials()[8];write('docs/pr.md','# PR\n');
  rt.expect.evidence=evidenceFor(rt.expect.sequence);
  rt.expect.evidence.code.artifacts=['build.bin'];draft.expectations=[rt];
  call('apply',draft,call('preview',draft).digest,state);
  const q={request:rt.request,revision:'r1',completed:{}};
  const sim=()=>call('simulate',q);
  const first=sim();
  function build(value){
    const s=first.stages[0];
    const proof=saveProof(write,s,first.route,q.revision);
    const data=JSON.parse(read(proof.proof.file));
    data.artifacts={'build.bin':hash(value)};write('build.bin',value);
    const text=JSON.stringify(data);write(proof.proof.file,text);
    proof.proof.hash=hash(text);q.completed.code=proof;
  }
  build('one');
  q.completed.commit=saveProof(write,sim().stages[1],first.route,q.revision);
  assert.equal(sim().verified,true);
  build('two');
  assert.deepEqual(sim().reopened,['commit']);
  q.completed.commit=saveProof(write,sim().stages[1],first.route,q.revision);
  assert.equal(sim().verified,true);
});

test('메타데이터와 경로 자체를 표기한 문서는 이동 전 확인한다',t=>{
  const {call,write}=project(t);
  const q={operations:[{kind:'move',from:'docs/main.md',to:'docs/guide.md'}]};
  for(const text of ['---\nreference: docs/main.md\n---','Read \x60docs/main.md\x60 first']){
    write('more.md',text);
    assert.ok(call('propose',q).errors.some(e=>e.file==='more.md'));
  }
});

test('작업 폴더와 파일 패턴, 중첩 빌드 규칙을 실제 대상과 대조한다',t=>{
  const {write,call}=project(t);
  write('.github/workflows/build.yml','steps:\n  - run: npm run -s verify\n    working-directory: ./client\n  - run: node --test checks/*.spec.js\n');
  write('client/package.json','{"scripts":{"verify":"node verify.js"}}');
  write('client/verify.js','export default true');
  write('checks/a.spec.js','');write('checks/b.spec.js','');
  write('CMakeLists.txt','include(cmake/base.cmake)\nadd_executable(app src/main.cpp)');
  write('cmake/base.cmake','');write('src/main.cpp','int main(){}');
  const result=call('structure');
  const links=result.edges.filter(e=>e.status==='linked').map(e=>e.to);
  for(const expected of ['client/package.json#verify','client/verify.js','checks/a.spec.js','checks/b.spec.js','cmake/base.cmake','src/main.cpp'])
    assert.ok(links.includes(expected),expected);
  assert.deepEqual(result.problems,[]);
});

test('첫 명령이 성공해도 뒤 명령이 누락되거나 동적이면 전체 경로를 연결로 표시하지 않는다',t=>{
  const {write,call}=project(t);
  write('.github/workflows/test.yml','- run: npm run validate');
  write('qa/test.js','');
  for(const second of ['node --enable-source-maps qa/missing.js','node "$MISSING_PATH"','npm run next']){
    write('package.json',JSON.stringify({scripts:{validate:'node qa/test.js && '+second,next:'node "$UNKNOWN"'}}));
    const report=call('check');
    assert.equal(report.structure.workflows[0].status,'review');
    if(second.includes('missing'))assert.equal(report.errors[0].to,'qa/missing.js');
    else assert.ok(report.structure.unresolved.some(x=>x.part===2||x.script==='next'));
  }
});
