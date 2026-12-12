'use strict';

const {execFileSync, spawnSync} = require('node:child_process');
const manifests = ['plugin.json', 'claude/.claude-plugin/plugin.json', '.claude-plugin/marketplace.json'];
const git = (...args) => execFileSync('git', args, {encoding: 'utf8', stdio: ['ignore','pipe','pipe']}).trim();

function versions(ref) {
  const read = file => JSON.parse(git('show', ref + ':' + file));
  const [codex, claude, market] = manifests.map(read);
  const version = (plugin, name) => {
    if (plugin?.name !== name || typeof plugin.version !== 'string' ||
        !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(plugin.version))
      throw Error(name + ' 버전은 숫자 세 자리 형식이어야 합니다.');
    return plugin.version;
  };
  const harness = market.plugins.find(p => p.name === 'jbro-harness');
  const result = [codex, claude, harness].map(p => version(p,'jbro-harness'));
  const planning = market.plugins.find(p => p.name === 'jbro');
  // 이전 배포에는 계획 플러그인이 없다.
  if (!ref || planning) {
    if (planning?.source !== './jbro') throw Error('jbro 마켓플레이스 경로를 확인하세요.');
    result.push(version(planning,'jbro'), version(read('jbro/.claude-plugin/plugin.json'),'jbro'));
  }
  return result;
}

function check(current, previous, changed) {
  if (new Set(current).size !== 1) throw Error('배포 버전 불일치: ' + current.join(', '));
  if (!changed) return;
  const next = current[0].split('.').map(BigInt);
  for (const old of previous) {
    const parts = old.split('.').map(BigInt);
    const i = parts.findIndex((n, i) => n !== next[i]);
    if (i === -1 || next[i] < parts[i]) throw Error('배포 내용이 변경됐습니다. ' + old + '보다 높은 버전을 지정하세요.');
  }
}

function run(args) {
  if (args.length && (args.length !== 2 || args[0] !== '--base' || !/^[a-f0-9]{7,64}$/.test(args[1])))
    throw Error('사용법: node scripts/check-release.js [--base <커밋 SHA>]');
  const current = versions('');
  let base = args[1] || 'HEAD';
  if (/^0+$/.test(base)) base = 'HEAD^';
  if (base === 'HEAD' || base === 'HEAD^') {
    if (!git('rev-list', '--all', '--max-count=1') || (base === 'HEAD^' && !git('rev-list','--parents','-1','HEAD').includes(' ')))
      return check(current, [], false);
  }
  base = git('rev-parse','--verify',base + '^{commit}');
  const diff = spawnSync('git', ['diff','--cached','--quiet','--no-ext-diff',base,'--','skills','templates','claude','jbro',...manifests]);
  if (![0,1].includes(diff.status)) throw Error('배포 변경을 비교할 수 없습니다.');
  const files = git('ls-tree','--name-only','-r',base,'--',...manifests).split('\n');
  check(current, files.length === 1 && !files[0] ? [] : versions(base), diff.status === 1);
}

if (require.main === module) {
  try { run(process.argv.slice(2)); console.log('배포 버전 검사 통과'); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = {check};
