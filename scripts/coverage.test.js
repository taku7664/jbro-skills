'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const {run}=require('../skills/jbro-harness/scripts/project');
const {hash}=require('../skills/jbro-harness/scripts/files');

function checker(rows) {
  if(rows.length<2)return 'too-few';
  if(rows.length>2)return 'too-many';
  if(rows.join('')!=='ab')return 'wrong-order';
  return null;
}

// Exercise the checker with independent specimens, never read expected values from the policy.
function observations(check=checker) {
  const normal=['a','b'];
  return [
    ['count',normal],['short',['a']],['restore-short',normal],
    ['long',['a','b','c']],['restore-long',normal],
    ['sequence',normal],['swap',['b','a']],['restore-swap',normal]
  ].map(([id,input],i)=>{
    const error=check(input);
    return {id,target:'report',kind:['normal','mutation','recovery','mutation','recovery','normal','mutation','recovery'][i],
      level:'execution',status:error?'REJECT':'PASS',actual:error??(i<5?input.length:input.join(''))};
  });
}

function fixture(t,dir='../skills/jbro-harness') {
  const tmp=fs.realpathSync(os.tmpdir()),base=fs.mkdtempSync(path.join(tmp,'coverage-'));
  const root=path.join(base,'source'),plan=path.join(base,'plan');
  fs.mkdirSync(path.join(root,'samples'),{recursive:true});fs.mkdirSync(plan);
  t.after(()=>{
    assert.equal(path.dirname(base),tmp);
    assert.ok(path.basename(base).startsWith('coverage-'));
    fs.rmSync(base,{recursive:true});
  });
  const write=(file,data)=>fs.writeFileSync(path.join(root,file),data);
  write('samples/report.json','["a","b"]');write('check.js',checker.toString());write('spec.md','Two rows, a then b.');
  const spec=JSON.parse(fs.readFileSync(require.resolve(dir+'/templates/checks.json'),'utf8'));
  const rule=spec.phases[0].evidence;
  const save=()=>fs.writeFileSync(path.join(plan,'checks.json'),JSON.stringify(spec));
  save();
  const revision='build-1';
  const verify=completed=>run(['verify-plan',root,plan],{revision,completed});
  function submit(rows=observations(),patch={}) {
    const first=verify(),fingerprint=first.stages[0].fingerprint;
    const review={probe:'Repeat the first row in place of the second',observed:checker(['a','a']),outcome:'clear'};
    const raw=JSON.stringify({version:1,route:first.route,stage:'records',revision,fingerprint,results:rows,review,...patch});
    fs.writeFileSync(path.join(plan,'result.json'),raw);
    return {records:{fingerprint,proof:{file:'result.json',hash:hash(raw)}}};
  }
  const cli=(completed,status)=>{
    const r=spawnSync(process.execPath,[require.resolve(dir+'/scripts/project.js'),'verify-plan',root,plan],
      {input:JSON.stringify({revision,completed}),encoding:'utf8'});
    assert.equal(r.status,status,r.stderr||r.stdout);
    return JSON.parse(r.stdout);
  };
  return {root,plan,rule,write,save,verify,submit,cli};
}

test('두 배포본에서 실제 결함별 거부 동작을 대조하고 허술한 검사기는 재검수한다',t=>{
  for(const dir of ['../skills/jbro-harness','../jbro/skills/harness']){
    const {submit,cli}=fixture(t,dir);
    assert.deepEqual(cli({},1).ready,['records']);
    assert.equal(cli(submit(),0).verified,true);
    for(const weak of [rows=>rows.length>2?null:checker(rows),rows=>rows.length===2?null:checker(rows)]) {
      assert.deepEqual(cli(submit(observations(weak)),1).reopened,['records']);
    }
  }
});

test('하나의 요구사항에 결함 하나만 남기고 기준과 결과를 함께 줄여도 누락을 찾는다',t=>{
  const {rule,save,submit,verify}=fixture(t);
  rule.checks.splice(3,2);save();
  const partial=observations();partial.splice(3,2);
  const noAppend=verify(submit(partial));
  assert.equal(noAppend.verified,false);
  assert.match(noAppend.stages[0].proof.issues.join(),/append/);
  rule.checks=rule.checks.slice(0,3);save();
  const r=verify(submit(observations().slice(0,3)));
  assert.equal(r.verified,false);
  assert.equal(r.stages[0].proof.covered,0);
  assert.deepEqual(r.stages[0].coverage.requirements.map(x=>x.missing),[['append'],['reverse']]);
  assert.match(r.stages[0].proof.issues.join(),/정상 검사 누락.*order/);
  delete rule.coverage;save();
  assert.equal(verify(submit(observations().slice(0,3),{review:undefined})).verified,false);
});

test('다른 요구사항의 대조군이나 결함을 재사용할 수 없다',t=>{
  const {rule,save,submit,verify}=fixture(t);
  rule.checks[6].control='count';rule.checks[7].control='count';
  rule.checks[7].expected=2;save();
  const rows=observations();rows[7].actual=2;
  const r=verify(submit(rows));
  assert.equal(r.verified,false);
  assert.match(r.stages[0].coverage.issues.join(),/다른 요구사항/);
  rule.checks[3].mode='drop';save();
  assert.deepEqual(verify().stages[0].coverage.requirements[0].missing,['append']);
});

test('실행의 증거를 선언으로 대체하거나 독립 검토에서 허점이 남으면 완료하지 않는다',t=>{
  const {rule,save,submit,verify}=fixture(t);
  const rows=observations();rows[1].level='declaration';
  assert.equal(verify(submit(rows)).verified,false);
  assert.deepEqual(verify(submit(rows)).stages[0].proof.requirements[0].outstanding,['short']);
  for(const review of [undefined,{}, {probe:rule.checks[1].fault,observed:'repeat',outcome:'clear'}, {probe:'counter',observed:'unexpected pass',outcome:'gap'},
    {probe:'',observed:'unknown',outcome:'clear'}])
    assert.equal(verify(submit(undefined,{review})).verified,false);
  rule.coverage.requirements[1].level='observation';save();
  assert.equal(verify(submit()).verified,false);
  const observed=observations();
  for(const row of observed.slice(5))row.level='observation';
  assert.ok(verify(submit(observed)).verified);
});

test('폴더에서 새 대상과 사라진 예외를 찾고 원본 변경 시 같은 버전의 근거도 철회한다',t=>{
  const {root,rule,save,submit,verify,write}=fixture(t);
  const old=submit();
  assert.ok(verify(old).verified);
  fs.mkdirSync(path.join(root,'samples/nested'));
  write('samples/nested/new.JSON','[]');
  const unseen=verify(submit());
  assert.equal(unseen.verified,false);
  assert.match(unseen.stages[0].coverage.issues.join(),/미등록.*new.JSON/);
  rule.coverage.discovery.entries.push({key:'samples/nested/new.JSON',reason:'별도 빈 표본'});
  save();
  const valid=submit();assert.ok(verify(valid).verified);
  write('samples/report.json','["a","c"]');
  assert.deepEqual(verify(valid).reopened,['records']);
  fs.unlinkSync(path.join(root,'samples/nested/new.JSON'));
  assert.match(verify().stages[0].coverage.issues.join(),/사라진/);
  rule.coverage.discovery.directory='../plan';save();
  assert.throws(()=>verify(),/탐색 범위/);
});

test('실행 목록은 버전·중복·신규 대상·미연결을 별도로 검수한다',t=>{
  const {rule,save,submit,verify,write}=fixture(t);
  rule.coverage.discovery={manifest:'runtime.json',entries:[{key:'primary',targets:['report']}]};
  save();
  for(const [revision,items] of [['build-1',['primary','other']],['build-1',['primary','primary']],['old',['primary']]]) {
    write('runtime.json',JSON.stringify({revision,items}));
    assert.equal(verify(submit()).verified,false);
  }
  write('runtime.json',JSON.stringify({revision:'build-1',items:['primary']}));
  assert.ok(verify(submit()).verified);
  rule.coverage.discovery.entries=[{key:'primary',reason:'unrelated'}];save();
  assert.equal(verify(submit()).verified,false);
});

test('고위험 검사의 유형별 거부와 검증기 변경의 결함 주입을 구분한다',t=>{
  const {rule,save,submit,verify}=fixture(t);
  rule.risk='high';
  rule.checks.splice(4,1);rule.checks[3].kind='negative';save();
  const rows=observations();rows.splice(4,1);rows[3].kind='negative';
  assert.ok(verify(submit(rows)).verified);
  rule.risk='validator';save();
  assert.equal(verify(submit(rows)).verified,false);
});

test('서로 다른 유형에 같은 결함을 복사해 채울 수 없다',t=>{
  const {rule,save,submit,verify}=fixture(t);
  rule.checks[3].fault=rule.checks[1].fault;save();
  const result=verify(submit());
  assert.equal(result.verified,false);
  assert.match(result.stages[0].coverage.issues.join(),/동일 결함/);
});

test('결과 문서의 예시를 배포용 검수표로 검증할 수 있다',t=>{
  const {submit,verify}=fixture(t);
  const doc=fs.readFileSync(require.resolve('../skills/jbro-harness/references/results.md'),'utf8');
  const example=JSON.parse(doc.split('\x60\x60\x60json')[1].split('\x60\x60\x60')[0]);
  delete example.fingerprint;
  assert.ok(verify(submit(example.results,example)).verified);
});
