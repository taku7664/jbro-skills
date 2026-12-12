'use strict';

const path = require('node:path').posix;
const {execFileSync} = require('node:child_process');

const planning = ['jbro-plan','jbro-goal','jbro-reference'];
const routes = {
  'jbro-plan': ['plan.md','handoff.md'],
  'jbro-goal': ['workflow.md','templates/GOAL.md','templates/phase.md','templates/RESEARCH.md'],
  'jbro-reference': ['research.md','compare.md','templates/compare.html'],
  'jbro-harness-issue': ['publish.md', 'scripts/verify-issue.js'],
  setup: ['manage.md', 'migrate.md', 'modules.md', 'doctor.md', 'scripts/manage.js', 'scripts/doctor.js']
};
const detail = /--(?:body-file|apply|title|required|title-prefix|checklist)\b|(?:비밀값|민감정보|토큰|권한|방화벽|인증서)[^\n]*(?:한다|하라|말라|하세요|금지)[.。]?\s*$/im;
const policy = /매개변수 바인딩|서버에서 요청별|키 폐기|무단 접근|인증서 검증|권한 확대|프롬프트 인젝션|HTML에 도달/;
const headings = ['# jbro-harness','## 설치','## 사용 예시','## 선택 설정','## 업데이트와 제거','## 기여'];
const internal = /(?:SKILL\.md|(?:references|templates|scripts)\/|(?<!Node)\.js\b|jbro-harness:(?:start|end)|^---$|^description:)/m;
const links = s => [...s.matchAll(/\[[^\]\n]+\]\(([^)\s]+)\)/g)].map(m => m[1]);

function twinPath(p) {
  const name = p.split('/')[1];
  if (p.startsWith('skills/') && planning.includes(name)) return p.replace('skills/jbro-', 'jbro/skills/');
  return 'claude/'+(p === 'templates/AGENTS.md' ? 'templates/CLAUDE.md' : p);
}

const distribution = p => p.match(/^(claude|jbro)\//)?.[1] || 'codex';

function claudeVersion(p, source) {
  if (planning.includes(p.split('/')[1]) && p.endsWith('/SKILL.md'))
    return source.replace(/^name: jbro-/m,'name: ');
  if (p === 'skills/setup/SKILL.md')
    return source.replace('name: jbro-harness-setup','name: setup')
      .replace(/^(description: .+)$/m,'$1\ndisable-model-invocation: true');
  if (p === 'skills/setup/references/modules.md')
    return source.replace('templates/AGENTS.md','templates/CLAUDE.md');
  if (p === 'templates/AGENTS.md')
    return source.replace(/`(jbro-harness-issue)` 스킬/g,'`$1` 스킬(`/jbro-harness:$1`)');
  if (p === 'templates/mistakes.md') return source.replace('승인 질문창으로','AskUserQuestion으로');
  return source;
}

function check(files, warnings = []) {
  const errors = [];
  function expect(ok, p, msg) { if (!ok) errors.push(p + ' — ' + msg); }
  for (const p of ['README.md', 'CONTRIBUTING.md', 'docs/install.md', 'docs/troubleshooting.md',
    'templates/AGENTS.md', '.github/pull_request_template.md', ...Object.keys(routes).flatMap(name =>
    ['skills/'+name+'/SKILL.md', twinPath('skills/'+name+'/SKILL.md')])])
    expect(files.has(p),p,'필수 문서 누락');
  const securityRules = ['templates/security.md']
    .flatMap(p => (files.get(p) || '').split(/\r?\n/).filter(line => line.startsWith('- ')).map(line => line.slice(2)));
  for (const [p, raw] of files) {
    if (!p.endsWith('.md')) continue;
    const s = raw.replace(/\r\n/g, '\n').trim();
    const skill = p.endsWith('/SKILL.md');
    const readme = path.basename(p).toLowerCase() === 'readme.md';
    if (!p.endsWith('/security.md'))
      expect(!(readme ? securityRules.some(rule => s.includes(rule)) : policy.test(s)),p,'보안 세칙은 전용 문서로 이동');
    if (readme || skill) {
      expect(!detail.test(s),p,'세부 지침은 전용 문서로 이동');
      expect(!/<(?:!--|script|details)|^\s{4}\S/im.test(s),p,'숨은 지침이나 들여쓴 코드 금지');
    }
    if (readme) {
      expect(!internal.test(s),p,'내부 경로·실행 절차·메타데이터 금지');
      const actual = s.match(/^#+ .+$/gm) || [];
      expect(actual[0] === headings[0] && actual.filter(h => h.startsWith('# ')).length === 1 &&
        actual.filter(h => headings.includes(h)).join('|') === headings.join('|'),p,'사용자 안내 목차 확인');
      const body = s.replace(/\x60{3}text\n(?:\/plugin (?:marketplace add|install) [\w/@.-]+\n)+\x60{3}/g, '');
      expect(!/\x60{3}|~~~|^[-*] .*한다[.]$|^.*(?:에이전트는|에이전트가|AI는|검증 스크립트)/m.test(body),p,'설치 명령 외 코드·AI 지시 금지');
      expect(links(s).every(l => /^(?:docs\/|CONTRIBUTING\.md$|https:\/\/)/.test(l)),p,'사람용 안내만 연결');
    }
    if (skill) {
      const name = path.basename(path.dirname(p));
      const parts = s.split(/^---$/m);
      expect(/^\nname: [a-z0-9-]+\ndescription: [^\n]{1,200}\n(?:disable-model-invocation: true\n)?$/.test(parts[1]),p,'메타데이터에 절차 추가 금지');
      const id = name === 'setup' && !p.startsWith('claude/') ? 'jbro-harness-setup' : name;
      expect(parts.length === 3 && !parts[0] && parts[1].includes('\nname: '+id+'\n') &&
        /^description: .+/m.test(parts[1]),p,'스킬 이름·설명 확인');
      const body = (parts[2] || '').trim();
      expect(/^# [^\n]+\n\n## 공통 원칙\n\n[^\n]+\n\n## 작업 선택\n\n(?:- [^\n]+(?:\n|$))+$/.test(body),
        p,'제목·공통 원칙 한 문단·작업 선택 목록만 허용');
      expect(!/\x60|~~~|^ *\d+[.)]|(?:node|npm|git|gh) |README\.md|^\|/mi.test(s),p,'명령·표·번호 절차 금지');
      const choices = body.split('\n').filter(l => l.startsWith('- '));
      expect(choices.every(l => links(l).length),p,'각 선택에 설명과 참조 필요');
      const principle = body.split('\n')[4] || '';
      for (const [field, line, limit] of [['공통 원칙',principle,230], ...choices.map(l => ['작업 선택',l,175])]) {
        if (line.length > limit * 2) errors.push(p+' — '+field+' 분량 초과 ('+limit*2+'자 상한)');
        else if (line.length > limit) warnings.push(p+' — '+field+' 권장 길이는 '+limit+'자입니다.');
      }
      const refs = links(body);
      expect(refs.every(l => /^(references|templates|scripts)\/[\w.-]+$/.test(l)),p,'스킬 내부 자료만 연결');
      for (const f of routes[p.startsWith('jbro/') ? 'jbro-'+name : name] || [])
        expect(refs.includes(f.includes('/') ? f : 'references/'+f),p,'작업 경로 누락 '+f);
    }
    if (!skill && !readme && p !== 'CONTRIBUTING.md' && !p.startsWith('skills/') && !p.startsWith('claude/skills/') && !p.startsWith('jbro/skills/') && !p.startsWith('docs/')) continue;
    for (const l of links(s)) {
      if (/^https:\/\//.test(l)) continue;
      const resolved = path.normalize(path.join(path.dirname(p),l.split('#')[0]));
      expect(files.has(resolved) && distribution(p) === distribution(resolved),p,'깨진 참조 또는 배포 경계 이탈 '+l);
    }
  }
  for (const [p,s] of files) {
    if (distribution(p) !== 'codex') {
      const original = p.startsWith('jbro/') ? p.replace('jbro/skills/', 'skills/jbro-')
        : p.slice('claude/'.length).replace(/^templates\/CLAUDE\.md$/, 'templates/AGENTS.md');
      expect(files.has(original) && twinPath(original) === p,p,'공통 원본 누락');
    } else if (p.startsWith('skills/') || p.startsWith('templates/')) {
      const twin = twinPath(p);
      expect(files.has(twin),p,'Claude 사본 누락');
      if (files.has(twin)) expect(claudeVersion(p,s) === files.get(twin),p,'두 배포본 내용 불일치');
    }
  }
  return errors;
}

// 인덱스의 파일만 읽는다. 부분 스테이징에서 작업 트리의 수정본으로 통과시키지 않는다.
function staged() {
  const git = (args, input) => execFileSync('git', args, {input, maxBuffer: 16*1024*1024});
  const paths = git(['ls-files','-z','--','.github/pull_request_template.md','README.md','CONTRIBUTING.md','docs','skills','claude/skills','jbro/skills','templates','claude/templates'])
    .toString().split('\0').filter(p => /\.(md|js|html)$/.test(p));
  if (paths.some(p => /[\n\r]/.test(p))) throw Error('잘못된 경로');
  const data = git(['cat-file','--batch'], paths.map(p => ':'+p+'\n').join(''));
  let pos = 0;
  return new Map(paths.map(p => {
    const eol = data.indexOf(10,pos);
    const header = data.toString('ascii',pos,eol).match(/^[a-f0-9]+ blob (\d+)$/);
    if (!header) throw Error('스테이징 파일을 읽지 못했습니다. '+p);
    const end = eol+1+Number(header[1]);
    pos = end+1;
    return [p,data.toString('utf8',eol+1,end)];
  }));
}
if (require.main === module) {
  const warnings = [];
  const errors = check(staged(), warnings);
  for (const message of warnings) console.warn('권장: '+message);
  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
  else console.log('문서 역할·스킬 경로·배포 사본 검사 통과');
}
module.exports = {check, staged};
