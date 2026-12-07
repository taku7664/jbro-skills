'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {plan} = require('./manage');

test('미선택·단일·혼합 조합 모두 독립적이고 반복 적용해도 원본을 보존한다', () => {
  const keys = ['workflow','security','briefing','mistakes'];
  const headings = ['## 기본 지침','## 보안 원칙','### 위젯 사용','## 오류 기록과 지침 개선'];
  for (const source of ['', '\uFEFF개인\r\n말투', '# test\n', '<!-- another -->\n개인']) {
    assert.deepEqual(plan(source,'status',[]).active, []);
    for (let mask = 1; mask < 16; mask++) {
      const items = keys.filter((_,i) => mask & (1 << i));
      const {output} = plan(source,'set',items);
      headings.forEach((h,i) => assert.equal(output.includes(h), items.includes(keys[i])));
      assert.equal(plan(output,'update',[]).output, output);
      assert.equal(plan(output,'enable',items).output, output);
      assert.equal(plan(output,'remove',[]).output, source);
      assert.equal(plan(output+'\n후속 사용자 문구','remove',[]).output, source+'\n후속 사용자 문구');
    }
  }
});

test('부분 해제는 다른 선택을 보존하고 손상·중복·수동 편집은 차단한다', () => {
  const {output} = plan('개인','enable',['briefing','security']);
  assert.deepEqual(plan(output,'disable',['briefing']).next,['security']);
  for (const bad of [output+output,output.slice(0,-3),output.replace('보안 원칙','수동 수정')])
    assert.throws(() => plan(bad,'remove',[]), /관리/);
  assert.throws(() => plan(output,'set',[]));
  assert.throws(() => plan(output,'enable',['other']));
});

test('실제 CLI는 승인 전 쓰지 않고 변경 감지·백업·해제를 수행한다', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'jbro-test-'));
  t.after(() => {
    for (const name of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir,name));
    fs.rmdirSync(dir);
  });
  function cli(...args) {
    return spawnSync(process.execPath,[require.resolve('./manage'), ...args],{
      encoding:'utf8',env:{...process.env,CODEX_HOME:dir,CLAUDE_CONFIG_DIR:dir}
    });
  }
  function ok(...args) {
    const r=cli(...args);
    assert.equal(r.status,0,r.stderr);
    return JSON.parse(r.stdout);
  }
  const {target} = ok('status');
  assert.equal(path.dirname(target),dir);
  const plugin = path.resolve(__dirname, '../../..');
  assert.equal(path.basename(target), fs.existsSync(path.join(plugin,'.claude-plugin','plugin.json')) ? 'CLAUDE.md' : 'AGENTS.md');
  const first = ok('enable','security');
  assert.deepEqual(fs.readdirSync(dir),[]);
  ok('enable','security','--apply',first.digest);
  assert.deepEqual(ok('status').active,['security']);
  const stale = ok('remove');
  fs.appendFileSync(target,'\r\n개인 변경');
  assert.equal(cli('remove','--apply',stale.digest).status,1);
  const prior = fs.readFileSync(target,'utf8');
  const fresh = ok('remove');
  assert.equal(JSON.stringify(fresh).includes('개인 변경'),false);
  const result = ok('remove','--apply',fresh.digest);
  assert.equal(fs.readFileSync(result.backup,'utf8'),prior);
  assert.equal(fs.readFileSync(target,'utf8'),'\r\n개인 변경');
  assert.equal(ok('remove').changed,false);
});

test('이전 형식의 관리 구간도 선택 변경과 항목별 갱신을 구분한다', () => {
  const {createHash} = require('node:crypto');
  for (const nl of ['\n', '\r\n']) {
    const body = ['## 기본 지침','','이전 작업 원칙','','## 보안 원칙','','이전 보안 원칙',''].join(nl);
    const hash = createHash('sha256').update('workflow,security0'+body).digest('hex');
    const old = '<!-- jbro-harness:start workflow,security 0 '+hash+' -->'+nl+body+'<!-- jbro-harness:end -->';
    const prior = '개인\n'+old+'\n후속 문구';
    assert.equal(plan(prior,'enable',['security']).output,prior);
    for (const action of ['enable','set']) {
      const added = plan(prior,action,['workflow','security','briefing']).output;
      assert.ok(added.includes(body));
      assert.equal(plan(added,'disable',['briefing']).output,prior);
    }
    const one = plan(prior,'update',['workflow']).output;
    assert.ok(!one.includes('이전 작업 원칙') && one.includes('이전 보안 원칙'));
    assert.ok(!plan(prior,'update',[]).output.includes('이전 보안 원칙'));
    assert.equal(plan(one,'remove',[]).output,'개인\n\n후속 문구');
    assert.throws(() => plan(prior,'update',['briefing']));
    assert.throws(() => plan(prior,'remove',['security']));
  }
});
