'use strict';

const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');

function snapshot(base) {
  const git = (...args) => execFileSync('git',args,{stdio:'pipe',maxBuffer:64*1024*1024});
  const text = (...args) => git(...args).toString().trim();
  if (!base || base.startsWith('-') || base.startsWith('refs/')) throw Error('기준 브랜치 이름을 확인하세요.');
  git('check-ref-format','refs/heads/' + base);
  const refs = ['refs/remotes/'+base,'refs/heads/'+base].filter(ref =>
    text('for-each-ref','--format=%(refname)',ref).split('\n').includes(ref));
  if (refs.length !== 1) throw Error('기준 브랜치가 없거나 이름이 모호합니다.');
  const commit = ref => text('rev-parse','--verify','--end-of-options',ref+'^{commit}');
  const baseSha = commit(refs[0]);
  const head = commit('HEAD');
  if (git('--no-optional-locks','status','--porcelain','--untracked-files=no','--ignore-submodules=none').length)
    throw Error('추적 파일의 미커밋 변경을 확인하세요.');
  const diff = git('diff','--raw','-z','--no-abbrev','--no-renames','--no-ext-diff','--no-textconv',
    '--ignore-submodules=none',baseSha+'...'+head,'--');
  if (!diff.length) throw Error('검증할 PR 변경이 없습니다.');
  const root = path.resolve(__dirname,'../../..');
  const manifest = fs.existsSync(path.join(root,'plugin.json')) ? 'plugin.json' : '.claude-plugin/plugin.json';
  const {name,version} = JSON.parse(fs.readFileSync(path.join(root,manifest),'utf8'));
  if (name !== 'jbro-harness' || !version) throw Error('하네스 버전을 확인하세요.');
  return {'기준 브랜치':refs[0], '기준 SHA':baseSha, 'HEAD SHA':head,
    '변경 SHA256':createHash('sha256').update(diff).digest('hex'),
    '하네스 버전':version,'검증 시각':new Date().toISOString()};
}

function format(fields) {
  return Object.entries(fields).map(([key,value]) => '- '+key+': '+value).join('\n');
}

function checkSnapshot(source, expected) {
  const errors = [];
  const lines = source.split(/\r?\n/);
  for (const [key,value] of Object.entries(expected)) {
    const prefix = '- '+key+': ';
    const rows = lines.filter(line => line.startsWith(prefix));
    const actual = rows[0]?.slice(prefix.length);
    if (rows.length !== 1) errors.push(key+' 항목이 없거나 중복됐습니다.');
    else if (key === '검증 시각') {
      const date = new Date(actual);
      if (!Number.isFinite(date.getTime()) || date.toISOString() !== actual || date > new Date(value))
        errors.push('검증 시각을 확인하세요.');
    } else if (actual !== value) errors.push(key+' 불일치. 검증 대상을 다시 확인하세요.');
  }
  return errors;
}

module.exports = {snapshot, format, checkSnapshot};
