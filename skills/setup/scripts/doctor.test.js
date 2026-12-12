'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {diagnose} = require('./doctor');
const {plan} = require('./manage');
const root = path.resolve(__dirname,'../../..');
const claude = fs.existsSync(path.join(root,'templates','CLAUDE.md'));
const repo = claude ? path.dirname(root) : root;

test('진단은 같은 버전의 파일 변경과 전역 구간 손상을 구별하고 쓰지 않는다', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(),'harness-home-'));
  t.after(() => fs.rmSync(home,{recursive:true,force:true}));
  const target = claude ? 'claude' : 'codex';
  const dir = claude ? path.join(home,'cache') : home;
  function copy(folder) {
    fs.mkdirSync(path.join(dir,folder),{recursive:true});
    for (const item of fs.readdirSync(path.join(root,folder),{withFileTypes:true})) {
      const name = path.join(folder,item.name);
      if (item.isDirectory()) copy(name);
      else fs.writeFileSync(path.join(dir,name),fs.readFileSync(path.join(root,name)));
    }
  }
  for (const key of ['templates','skills']) copy(key);
  if (claude) {
    const key = 'jbro-harness@jbro-harness';
    copy('.claude-plugin');
    fs.mkdirSync(path.join(home,'plugins'));
    const {version} = require('../../../.claude-plugin/plugin.json');
    fs.writeFileSync(path.join(home,'plugins','installed_plugins.json'),JSON.stringify({
      plugins:{[key]:[{scope:'user',version,installPath:dir}]}
    }));
    fs.writeFileSync(path.join(home,'settings.json'),JSON.stringify({enabledPlugins:{[key]:true}}));
  } else {
    fs.writeFileSync(path.join(dir,'plugin.json'),fs.readFileSync(path.join(root,'plugin.json')));
    fs.renameSync(path.join(dir,'skills','setup'),path.join(dir,'skills','jbro-harness-setup'));
  }
  const file = path.join(home,claude ? 'CLAUDE.md' : 'AGENTS.md');
  const contents = plan('private text','set',['workflow']).output;
  fs.writeFileSync(file,contents);
  const run = () => diagnose(repo,target,home);
  assert.deepEqual(run().warnings,[]);
  const skill = path.join(dir,'skills','jbro-harness-issue','SKILL.md');
  fs.appendFileSync(skill,'\n[missing](references/unknown.md)');
  const changed = run();
  assert.deepEqual(changed.skills['skills/jbro-harness-issue'].changed,['SKILL.md']);
  assert.deepEqual(changed.skills['skills/jbro-harness-issue'].broken,['SKILL.md']);
  assert.equal(fs.readFileSync(file,'utf8'),contents);
  fs.writeFileSync(file,contents.replace('기본 지침','다른 내용'));
  const broken = run();
  assert.match(broken.warnings.join(' '),/관리 구간/);
  assert.doesNotMatch(JSON.stringify(broken),/private text/);
  assert.equal(fs.readFileSync(file,'utf8'),contents.replace('기본 지침','다른 내용'));
});
