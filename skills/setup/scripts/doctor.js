'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {split, existingModules, moduleText} = require('./manage');
const join = path.join;
const read = file => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const json = file => JSON.parse(read(file).replace(/^\uFEFF/, ''));
const registryKey = 'jbro-harness@jbro-harness';

function inventory(root) {
  const files = new Map();
  function visit(folder) {
    for (const item of fs.readdirSync(join(root, folder), {withFileTypes:true})) {
      const name = path.posix.join(folder, item.name);
      if (item.isDirectory()) visit(name);
      else if (item.isFile() && /\.(js|md|json|html)$/.test(name)) files.set(name, read(join(root,name)));
      else files.set(name, null);
    }
  }
  visit('');
  return files;
}

function compare(source, installed) {
  const a = inventory(source);
  const b = inventory(installed);
  const changed = [...new Set([...a.keys(), ...b.keys()])].filter(k => a.get(k) == null || a.get(k) !== b.get(k));
  const broken = [];
  for (const [name, text] of b) {
    if (!name.endsWith('.md') || !text) continue;
    for (const [,link] of text.matchAll(/\[[^\]\n]+\]\(([^)\s#]+)(?:#[^)]*)?\)/g)) {
      if (/^https?:/.test(link)) continue;
      const file = path.resolve(installed, path.dirname(name), link);
      if (!fs.statSync(file, {throwIfNoEntry:false})?.isFile()) broken.push(name);
    }
  }
  return {changed, broken: [...new Set(broken)]};
}

function diagnose(source, target, home) {
  const claude = target === 'claude';
  const skills = ['setup','jbro-harness-issue'];
  if (!claude) skills.push('jbro-plan','jbro-goal','jbro-reference');
  const root = claude ? join(source,'claude') : source;
  const manifest = claude ? '.claude-plugin/plugin.json' : 'plugin.json';
  const file = claude ? 'CLAUDE.md' : 'AGENTS.md';
  const expected = json(join(root, manifest));
  if (expected.name !== 'jbro-harness' || !expected.version) throw Error('원본 패키지를 확인하세요.');
  const git = (...args) => execFileSync('git',['-C',source,...args],{encoding:'utf8',stdio:'pipe'}).trim();
  if (!fs.existsSync(join(source,'.git')) || git('rev-parse','--show-prefix')) throw Error('원본 저장소 루트를 지정하세요.');
  const result = {target, node:process.version, source, version:expected.version, commit:git('rev-parse','HEAD'),
    modified:!!git('--no-optional-locks','status','--porcelain','--','skills','templates','claude','jbro','plugin.json','.claude-plugin'),
    skills:{}, warnings:[]};
  const warn = msg => result.warnings.push(msg);
  let installation;
  if (claude) {
    try {
      const entries = json(join(home,'plugins','installed_plugins.json')).plugins[registryKey];
      const users = entries.filter(x => x.scope === 'user');
      if (users.length !== 1 || !path.isAbsolute(users[0].installPath)) throw Error();
      const entry = users[0];
      installation = fs.realpathSync(entry.installPath);
      result.installed = {path:installation,version:entry.version,commit:entry.gitCommitSha || null};
      if (entry.version !== expected.version || read(join(installation,manifest)) !== read(join(root,manifest)))
        warn('설치 버전 또는 플러그인 정보 불일치');
      const settings = join(home,'settings.json');
      result.enabled = fs.existsSync(settings) ? json(settings).enabledPlugins?.[registryKey] === true : null;
      if (!result.enabled) warn('사용자 설정에서 활성화 미확인');
    } catch { warn('Claude 사용자 설치 정보 또는 설정 확인 불가'); }
  }
  function inspect(name, actual) {
    try {
      const resolved = fs.realpathSync(actual);
      const status = compare(join(root,name), resolved);
      result.skills[name] = {path:resolved,...status};
      if (status.changed.length || status.broken.length) warn(name + ' 파일 차이 또는 참조 오류');
    } catch { warn(name + ' 경로 또는 내용 확인 불가'); }
  }
  for (const name of skills) {
    const alias = name === 'setup' && !claude ? 'jbro-harness-setup' : name;
    const actual = join(installation || home, 'skills',alias);
    if (!claude && !fs.lstatSync(actual,{throwIfNoEntry:false})) {
      result.skills['skills/'+name] = {optional:'미연결'};
      continue;
    }
    if (!claude || installation) inspect('skills/'+name, actual);
  }
  if (!claude && !Object.values(result.skills).some(s => s.path)) warn('연결된 Codex 스킬 없음');
  if (!claude) {
    const setup = result.skills['skills/setup']?.path;
    if (setup) inspect('templates',path.resolve(setup,'../../templates'));
    for (const name of skills) {
      const actual = result.skills['skills/'+name]?.path;
      if (!actual) continue;
      try {
        const installed = json(path.resolve(actual,'../../plugin.json'));
        result.skills['skills/'+name].version = installed.version;
        if (installed.name !== expected.name || installed.version !== expected.version) warn(name+' 패키지 정보 불일치');
      } catch { warn(name+' 패키지 정보 확인 불가'); }
    }
  }
  if (installation) inspect('templates',join(installation,'templates'));
  try {
    const global = join(home,file);
    const {active,body} = split(fs.existsSync(global) ? readRaw(global) : '');
    const parts = active.length ? existingModules(body,active) : new Map();
    const outdated = active.filter(k => parts.get(k).replace(/\r\n/g,'\n') !== moduleText(k,join(root,'templates'),file));
    result.global = {active,outdated};
    if (outdated.length) warn('전역 관리 항목 차이');
    if (!claude && active.includes('workflow') && !result.skills['skills/jbro-harness-issue']?.path)
      warn('이슈 게시 전 검사에 필요한 스킬 미연결');
  } catch { warn('전역 관리 구간 또는 원본 확인 불가'); }
  return result;
}

function readRaw(file) {
  if (!fs.lstatSync(file).isFile()) throw Error();
  return fs.readFileSync(file,'utf8');
}

if (require.main === module) {
  const [flag,dir,option,target,...extra] = process.argv.slice(2);
  try {
    if (flag !== '--source' || !dir || option !== '--target' || !['codex','claude'].includes(target) || extra.length)
      throw Error();
    const home = target === 'claude' ? process.env.CLAUDE_CONFIG_DIR || join(os.homedir(),'.claude')
      : process.env.CODEX_HOME || join(os.homedir(),'.codex');
    if (!path.isAbsolute(home)) throw Error();
    const result = diagnose(fs.realpathSync(dir),target,home);
    console.log(JSON.stringify(result,null,2));
    if (result.warnings.length) process.exitCode = 1;
  } catch {
    console.error('원본 또는 인자를 확인하세요. node doctor.js --source <저장소 루트> --target codex|claude');
    process.exitCode = 2;
  }
}
module.exports = {diagnose, compare};
