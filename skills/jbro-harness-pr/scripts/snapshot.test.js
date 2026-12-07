'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {execFileSync,spawnSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {format,checkSnapshot} = require('./snapshot');

test('전체 검증은 시작 시점의 대상과 보고서가 일치할 때만 성공한다', t => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(),'harness-pr-'));
  t.after(() => fs.rmSync(cwd,{recursive:true,force:true}));
  const env = {...process.env,GIT_CONFIG_GLOBAL:path.join(cwd,'empty.gitconfig'),GIT_CONFIG_NOSYSTEM:'1'};
  for (const k of ['GIT_DIR','GIT_INDEX_FILE','GIT_WORK_TREE','GIT_COMMON_DIR']) delete env[k];
  const opts = {cwd,env,encoding:'utf8'};
  const git = (...args) => execFileSync('git',['-c','user.name=Test','-c','user.email=test@example.org',...args],opts);
  const run = (...args) => spawnSync(process.execPath,[require.resolve('./verify-status'),...args],opts);
  const save = text => fs.writeFileSync(path.join(cwd,'file'),text);
  git('init','-q','-b','main');
  save('base');
  git('add','file');
  git('commit','-qm','base');
  git('switch','-qc','feature');
  save('change');
  git('commit','-qam','change');
  const snap = run('--snapshot','--base','main');
  assert.equal(snap.status,0,snap.stderr);
  const sample = fs.readFileSync(path.join(__dirname,'../templates/example.md'),'utf8');
  const report = sample.replace(/## 검증 대상[\s\S]*?## 변경 목록/,'## 검증 대상\n\n'+snap.stdout+'\n## 변경 목록');
  const write = s => fs.writeFileSync(path.join(cwd,'report.md'),s);
  const verify = () => run('report.md','--base','main');
  write(report);
  const ok = verify();
  assert.equal(ok.status,0,ok.stderr);
  assert.equal(run('report.md').status,2);
  assert.equal(run('--structure','report.md').status,0);
  assert.notEqual(run('--snapshot','--base','--help').status,0);
  write(sample);
  assert.equal(verify().status,1);
  write(report);
  save('dirty');
  assert.notEqual(verify().status,0);
  git('commit','-qam','next');
  assert.match(verify().stderr,/HEAD SHA 불일치/);
  git('branch','-f','main','HEAD^');
  assert.match(verify().stderr,/기준 SHA 불일치/);
});

test('누락·중복·내용 변경과 잘못된 검증 시각을 거부한다', () => {
  const expected = {'기준 브랜치':'refs/heads/main','하네스 버전':'1.2.3','변경 SHA256':'abc','검증 시각':'2026-01-01T00:00:00.000Z'};
  const text = format(expected);
  assert.deepEqual(checkSnapshot(text,expected),[]);
  for (const s of ['',text+'\n'+text,text.replace('main','other'),text.replace('abc','xyz'),
    text.replace('1.2.3','1.2.2'),text.replace('2026','2099'),text.replace('2026','xxxx')])
    assert.ok(checkSnapshot(s,expected).length);
});
