'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {run}=require('../skills/jbro-harness/scripts/project');

function fixture(t) {
  const parent=fs.realpathSync(os.tmpdir()),root=fs.mkdtempSync(path.join(parent,'relations-'));
  t.after(()=>{
    assert.equal(path.dirname(root),parent);
    assert.ok(path.basename(root).startsWith('relations-'));
    fs.rmSync(root,{recursive:true});
  });
  function write(name,text){
    const dest=path.join(root,name);
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.writeFileSync(dest,text);
  }
  const call=(name='relations',input={})=>run([name,root],input);
  const query=input=>call('relations',input);
  return {write,call,query,root};
}

test('원본에서 변환·배포·사용처·문서까지 추적하고 검사기 연결과 실제 차단을 구분한다',t=>{
  const {write,call,query}=fixture(t);
  write('data/raw.csv','name,frequency\nalpha,9\n');
  write('data/packed.bin.json','[9]');
  write('tools/pack.js','const raw=readFileSync("data/raw.csv");\nwriteFileSync("data/packed.bin.json",convert(raw));');
  write('lib/player.js','import frames from "../data/packed.bin.json"');
  write('lib/client.js','import player from "./player"');
  write('help.md','[Player](lib/client.js)');
  write('landing.md','[Help](help.md)');
  const get=()=>query({kind:'transform'}).candidates[0];
  assert.deepEqual([get().from,get().to,get().gap],['data/raw.csv','data/packed.bin.json','check-unseen']);
  const change=query({changed:['data/raw.csv','missing.csv']});
  assert.deepEqual(change.unmapped,[1]);
  assert.deepEqual(change.affected.map(x=>x.file).sort(),['data/packed.bin.json','help.md','lib/client.js','lib/player.js','tools/pack.js']);
  assert.equal(change.affected.find(x=>x.file==='help.md').via,'lib/client.js');
  const output='readFileSync("data/packed.bin.json");',input='readFileSync("data/raw.csv");';
  write('qa/reader.js',output);
  assert.equal(get().gap,'one-sided');
  assert.deepEqual(get().evidence.to,{file:'qa/reader.js',line:1});
  write('qa/raw.js',input);
  assert.equal(get().gap,'separate-checks');
  write('qa/reader.js',input+'\n'+output);
  assert.equal(get().gap,'workflow-unseen');
  write('package.json','{"scripts":{"audit":"node qa/reader.js"}}');
  write('.github/workflows/main.yml','steps:\n  - run: npm run audit');
  assert.equal(get().gap,'enforcement-unverified');
  assert.equal(get().evidence.workflow.status,'linked');
  assert.deepEqual(get().evidence.lines,[1,2]);
  for(const cmd of ['analyze','structure','propose','check']){
    const r=call(cmd),seen=(r.structure||r).relations;
    assert.equal(seen.status,'unverified');
    assert.ok(seen.kinds.transform);
  }
  write('.github/workflows/main.yml','steps:\n  - run: npm run audit || true');
  assert.ok(query().notes.some(n=>n.kind==='failure-mask'));
  write('qa/reader.js',output);
  assert.equal(get().gap,'separate-checks');
  write('tools/pack.js','writeFileSync("data/packed.bin.json",old);');
  assert.equal(get(),undefined);
  assert.ok(!query({changed:['data/raw.csv']}).affected.length);
});

test('명시적 링크가 없는 선언·상태 차이를 찾고 한쪽 값이나 상태를 고치면 해당 후보만 사라진다',t=>{
  const {write,query}=fixture(t);
  write('protocol.md','`packet_limit` = 12\n- [ ] `reassembleFrame`');
  write('transport.py','def reassembleFrame(): pass');
  write('manual.md','packetLimit: 18');
  let r=query();
  assert.equal(r.kinds['different-values'],1);
  assert.equal(r.kinds['open-definition'],1);
  assert.equal(r.candidates.find(e=>e.kind==='open-definition').at.line,2);
  write('manual.md','packetLimit: 12');
  r=query();
  assert.equal(r.kinds['different-values'],undefined);
  assert.equal(r.kinds['same-value'],1);
  assert.equal(r.kinds['open-definition'],1);
  write('protocol.md','packet_limit: 12\n- [x] `reassembleFrame`');
  assert.equal(query().kinds['open-definition'],undefined);
  write('protocol.md','```\npacketLimit: 19\n- [ ] `reassembleFrame`\n```');
  assert.equal(query().counts.candidates,0);
});

test('공유 원본을 따로 설명하는 문서를 찾되 서로 다른 표본의 반복 키는 합치지 않는다',t=>{
  const {write,query}=fixture(t);
  write('policies/format.json','[{"sampleRate":2},{"sampleRate":8}]');
  write('profiles.json','{"sampleRate":9}');
  write('usage.md','[schema](policies/format.json)');
  write('docs/setup.md','`../policies/format.json`');
  const r=query({changed:['policies/format.json']});
  assert.equal(r.kinds['shared-source'],1);
  assert.equal(r.candidates[0].source,'policies/format.json');
  assert.ok(!r.kinds['different-values']);
  assert.ok(r.limits.common>0);
  assert.ok(r.truncated);
  write('docs/setup.md','`../profiles.json`');
  assert.equal(query().kinds['shared-source'],undefined);
});

test('외부 입력과 동적 경로, 검사 범위 밖 파일을 남기고 원문·인증값을 출력하거나 코드를 실행하지 않는다',t=>{
  const {write,query,root}=fixture(t);
  write('remote.js','fetch("https://host.invalid/NEVER_OUTPUT");\nwriteFileSync(dest,data);\nreadFileSync(src);');
  write('untouched.py','print("NEVER_OUTPUT")');
  write('qa/review.js','require("node:fs").writeFileSync("created.txt","NEVER_OUTPUT")');
  write('guide.md','[Review](qa/review.js)');
  write('.env.private','NEVER_OUTPUT');
  write('vendor/hidden.js','fetch("https://host.invalid/NEVER_OUTPUT")');
  write('more.md','`../outside.json`\n`.env.private`');
  const r=query({changed:['remote.js','../NEVER_OUTPUT']});
  assert.deepEqual(r.notes.map(n=>n.kind),['external','dynamic-write','dynamic-read']);
  assert.deepEqual(r.unmapped,[0,1]);
  const all=query();
  assert.ok(all.isolated.some(x=>x.file==='untouched.py'));
  assert.ok(all.notes.some(n=>n.kind==='detached-check'));
  assert.doesNotMatch(JSON.stringify([r,all]),/NEVER_OUTPUT|\.env\.private|vendor\/hidden|outside\.json/);
  assert.ok(!fs.existsSync(path.join(root,'created.txt')));
  assert.equal(fs.readFileSync(path.join(root,'untouched.py'),'utf8'),'print("NEVER_OUTPUT")');
});

test('순환 참조와 우연히 겹치는 이름이 변경 범위를 늘리지 않으며 페이지·필터를 검증한다',t=>{
  const {write,query}=fixture(t);
  write('a.js','import x from "./b";\nfunction parseEvent(){}');
  write('b.js','import x from "./a";');
  write('readme.md','`parseEvent`');
  write('guide.md','[readme](readme.md)');
  const r=query({changed:['a.js']});
  assert.deepEqual(r.affected.map(x=>x.file),['b.js','readme.md']);
  assert.equal(query({kind:'import',limit:1,offset:1}).candidates.length,1);
  assert.equal(query({focus:'a.js',kind:'import',gap:'check-unseen'}).counts.candidates,2);
  assert.throws(()=>query({limit:101}));
  assert.throws(()=>query({changed:'a.js'}));
  assert.throws(()=>query({kind:'unknown'}));
  assert.throws(()=>query({gap:'passed'}));
  assert.equal(query({changed:['new.js']}).status,'unverified');
});

test('검사와 두 번째 실행 경로에서도 대상과 함께 검토할 원본을 역추적한다',t=>{
  const {write,query}=fixture(t);
  write('lib/codec.js','export default 1');
  write('format.md','[format](lib/codec.js)');
  write('checks/codec.js','import codec from "../lib/codec.js";');
  const flows=['.github/workflows/first.yml','.github/workflows/second.yml'];
  for(const name of flows)write(name,'steps:\n  - run: node checks/codec.js');
  for(const file of [...flows,'checks/codec.js','lib/codec.js']){
    const r=query({changed:[file]});
    assert.deepEqual(r.unmapped,[]);
    assert.equal(r.inspections[0].subject,'lib/codec.js');
    assert.equal(r.inspections[0].checker,'checks/codec.js');
    assert.equal(r.candidates[0].to,'format.md');
    assert.equal(r.candidates[0].gap,'one-sided');
  }
  assert.deepEqual(query({changed:['checks/codec.js']}).inspections.map(i=>i.workflow.file).sort(),flows);
  write('checks/codec.js','readFileSync("../NEVER_OUTPUT.json");');
  const removed=query({changed:['checks/codec.js']});
  assert.equal(removed.inspections.length,0);
  assert.equal(removed.notes[0].kind,'unresolved-read');
  assert.doesNotMatch(JSON.stringify(removed),/NEVER_OUTPUT/);
  assert.equal(query().candidates[0].gap,'check-unseen');
});
