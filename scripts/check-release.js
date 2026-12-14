'use strict';

const {execFileSync, spawnSync} = require('node:child_process');
const manifests = ['plugin.json', 'jbro/.claude-plugin/plugin.json', '.claude-plugin/marketplace.json'];
const git = (...args) => execFileSync('git', args, {encoding: 'utf8', stdio: ['ignore','pipe','pipe']}).trim();

function versions(ref) {
  const read = file => JSON.parse(git('show', ref + ':' + file));
  const codex = read('plugin.json');
  const market = read('.claude-plugin/marketplace.json');
  const version = (plugin, name) => {
    if (plugin?.name !== name || typeof plugin.version !== 'string' ||
        !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(plugin.version))
      throw Error(name + ' 버전은 숫자 세 자리 형식이어야 합니다.');
    return plugin.version;
  };
  // Only the comparison base may use the old two-plugin distribution.
  if (ref && codex.name === 'jbro-harness') {
    const result = [version(codex,codex.name), ...market.plugins.map(p=>version(p,p.name))];
    for (const p of market.plugins) {
      const file = p.name === 'jbro' ? manifests[1] : 'claude/.claude-plugin/plugin.json';
      result.push(version(read(file),p.name));
    }
    return result;
  }
  const [plugin] = market.plugins;
  if (market.name !== 'jbro-skills' || market.plugins.length !== 1 || plugin?.source !== './jbro')
    throw Error('jbro-skills 마켓플레이스에 jbro 플러그인 하나를 등록하세요.');
  return [version(codex,'jbro-skills'),version(read(manifests[1]),'jbro'),version(plugin,'jbro')];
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
  const diff = spawnSync('git', ['diff','--cached','--quiet','--no-ext-diff',base,'--','skills','claude','jbro',...manifests]);
  if (![0,1].includes(diff.status)) throw Error('배포 변경을 비교할 수 없습니다.');
  const files = git('ls-tree','--name-only','-r',base,'--',...manifests).split('\n');
  check(current, files.length === 1 && !files[0] ? [] : versions(base), diff.status === 1);
}

if (require.main === module) {
  try { run(process.argv.slice(2)); console.log('배포 버전 검사 통과'); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = {check};
