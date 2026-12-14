'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {check} = require('./check-release');
const all = v => Array(3).fill(v);

test('배포 변경에만 배포 버전의 상승을 요구한다', () => {
  check(all('0.2.9'), all('0.2.9'), false);
  check(all('0.2.10'), all('0.2.9'), true);
  check(all('1.0.0'), all('0.9.9'), true);
  assert.throws(() => check(all('0.2.9'), all('0.2.9'), true), /높은/);
  assert.throws(() => check(all('0.2.9'), ['0.2.8','0.3.0'], true), /높은/);
  assert.throws(() => check(['0.2.9','0.2.8','0.2.9'], [], false), /불일치/);
});

test('실제 Git 인덱스에서 배포 파일과 배포 버전의 부분 스테이징을 검사한다', t => {
  const fs = require('node:fs');
  const path = require('node:path');
  const os = require('node:os');
  const {spawnSync,execFileSync} = require('node:child_process');
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(),'harness-release-'));
  t.after(() => fs.rmSync(cwd,{recursive:true,force:true}));
  const env = {...process.env,GIT_CONFIG_GLOBAL:path.join(cwd,'empty.gitconfig'),GIT_CONFIG_NOSYSTEM:'1'};
  for (const k of ['GIT_DIR','GIT_INDEX_FILE','GIT_WORK_TREE','GIT_COMMON_DIR']) delete env[k];
  const opts = {cwd,env,encoding:'utf8'};
  const git = (...args) => execFileSync('git',['-c','user.name=Test','-c','user.email=test@example.org',...args],opts);
  const run = (...args) => spawnSync(process.execPath,[require.resolve('./check-release'),...args],opts);
  const save = (file,value) => {
    fs.mkdirSync(path.dirname(path.join(cwd,file)),{recursive:true});
    fs.writeFileSync(path.join(cwd,file),value);
  };
  function release(version) {
    save('plugin.json',JSON.stringify({name:'jbro-skills',version}));
    const plugin = {name:'jbro',version};
    save('jbro/.claude-plugin/plugin.json',JSON.stringify(plugin));
    save('.claude-plugin/marketplace.json',JSON.stringify({name:'jbro-skills',plugins:[{...plugin,source:'./jbro'}]}));
  }
  git('init','-q','-b','main');
  release('0.2.0');
  git('add','.');
  assert.equal(run().status,0);
  const market='.claude-plugin/marketplace.json';
  const manifest=JSON.parse(fs.readFileSync(path.join(cwd,market),'utf8'));
  save(market,JSON.stringify({...manifest,plugins:[...manifest.plugins,...manifest.plugins]}));
  git('add',market);
  assert.match(run().stderr,/마켓플레이스/);
  release('0.2.0');
  git('add','.');
  git('commit','-qm','base');
  const base = git('rev-parse','HEAD').trim();
  save('README.md','docs');
  git('add','README.md');
  assert.equal(run().status,0);
  save('skills/jbro-harness/SKILL.md','new');
  git('add','skills');
  release('0.3.0');
  assert.match(run().stderr,/높은 버전/);
  git('add','plugin.json');
  assert.match(run().stderr,/불일치/);
  git('add','.');
  git('commit','-qm','release');
  assert.equal(run('--base',base).status,0);
  assert.equal(run('--base','0'.repeat(40)).status,0);
  assert.notEqual(run('--base','--help').status,0);
  save('jbro/skills/plan/SKILL.md','new');
  git('add','jbro');
  assert.match(run().stderr,/높은 버전/);
  save('jbro/.claude-plugin/plugin.json',JSON.stringify({name:'jbro',version:'0.4.0'}));
  git('add','jbro');
  assert.match(run().stderr,/불일치/);
});
