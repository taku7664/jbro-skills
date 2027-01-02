'use strict';

const path = require('node:path').posix;
const {execFileSync} = require('node:child_process');

const routes = {
  'jbro-idea': ['principles.md','questions.md','routing.md','exploration.md','development.md',
    'evaluation.md','feedback.md','handoff.md'],
  'jbro-code-manager': ['design.md','adopt.md','comments.md','check.md','enforce.md','languages.md','scripts/code_manager.py'],
  'jbro-blog': ['principles.md','workflow.md','topics.md','research.md','article-types.md','writing-style.md',
    'visuals.md','html.md','tistory.md','seo.md','review.md','delivery.md','scripts/blog.js'],
  'jbro-plan': ['principles.md','decide.md','split.md','run.md','templates/plan.md','templates/phase.md'],
  'jbro-reference': ['research.md','compare.md','video.md','templates/compare.html'],
  'jbro-youtube': ['setup.md','transcript.md','frames.md','media.md','scripts/extract.js'],
  'jbro-harness': ['discover.md','structure.md','quality.md','propose.md','refactor.md','compose.md','simulate.md','requirements.md','coverage.md','blind-spots.md','evidence.md','plan.md','maintain.md','observe.md','scripts/project.js'],
};
const detail = /--(?:body-file|apply|title|required|title-prefix|checklist)\b|(?:비밀값|민감정보|토큰|권한|방화벽|인증서)[^\n]*(?:한다|하라|말라|하세요|금지)[.。]?\s*$/im;
const policy = /매개변수 바인딩|서버에서 요청별|키 폐기|무단 접근|인증서 검증|권한 확대|프롬프트 인젝션|HTML에 도달/;
const headings = ['# jbro-skills','## 설치','## 사용 예시','## 업데이트와 제거','## 기여'];
const internal = /(?:SKILL\.md|(?:references|templates|scripts)\/|(?<!Node)\.js\b|\.py\b|jbro-harness:(?:start|end)|^---$|^description:)/m;
const links = s => [...s.matchAll(/\[[^\]\n]+\]\(([^)\s]+)\)/g)].map(m => m[1]);

const {twinPath,claudeVersion,renderPlan,planSource}=require('./sync-skills');
const distribution = p => p.startsWith('jbro/') ? 'jbro' : 'codex';

function check(files, warnings = []) {
  const errors = [];
  const principles=require('../skills/jbro-harness/scripts/principles');
  const readme=files.get('README.md');
  try {
    const generated=principles.render(readme,files.get('skills/jbro-harness/'+principles.source));
    if(readme!==generated)errors.push('README.md — 설계 철학 원문 불일치');
  } catch {errors.push('설계 철학 원문 또는 README 절 확인 필요');}
  try{
    if(readme!==renderPlan(readme,files.get(planSource)))errors.push('README.md — PLAN 설계 철학 원문 불일치');
  }catch{errors.push('PLAN 설계 철학 원문 또는 README 절 확인 필요');}
  function expect(ok, p, msg) { if (!ok) errors.push(p + ' — ' + msg); }
  for (const p of ['README.md', 'CONTRIBUTING.md', 'docs/install.md', 'docs/troubleshooting.md',
    'docs/project.md', 'AGENTS.md', 'CLAUDE.md', '.github/pull_request_template.md', ...Object.keys(routes).flatMap(name =>
    ['skills/'+name+'/SKILL.md', twinPath('skills/'+name+'/SKILL.md')])])
    expect(files.has(p),p,'필수 문서 누락');
  expect(files.get('CLAUDE.md')?.trim() === '@AGENTS.md','CLAUDE.md','공통 본문 참조 한 줄만 허용');
  const securityRules = (files.get('.jbro-harness/security.md') || '').split(/\r?\n/)
    .filter(line => line.startsWith('- ')).map(line => line.slice(2));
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
      expect(parts.length === 3 && !parts[0] && parts[1].includes('\nname: '+name+'\n') &&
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
      if(['harness','jbro-harness'].includes(name))
        for(const ref of [principles.source,'references/audit.md','references/enforcement.md','references/test-scope.md'])
          expect(refs.includes(ref),p,'작업 경로 누락 '+ref);
      expect(refs.every(l => /^(references|templates|scripts)\/[\w.-]+$/.test(l)),p,'스킬 내부 자료만 연결');
      for (const f of routes[p.startsWith('jbro/') ? 'jbro-'+name : name] || [])
        expect(refs.includes(f.includes('/') ? f : 'references/'+f),p,'작업 경로 누락 '+f);
    }
    if (/^(?:skills\/jbro-plan|jbro\/skills\/plan)\/references\/(?:split|run)\.md$/.test(p))
      expect(links(s).some(l=>l.split('#')[0]==='decide.md'),p,'질문 판단 경로 누락');
    if (/^(?:skills\/jbro-reference|jbro\/skills\/reference)\/references\/video\.md$/.test(p))
      expect(['jbro-youtube','video-understanding','구간 시작 + 파일 안의 시점'].every(t => s.includes(t)),p,'영상 저장·분석·원본 시점 환산 경로 확인');
    for (const l of links(s)) {
      if (/^https:\/\//.test(l)) continue;
      const resolved = path.normalize(path.join(path.dirname(p),l.split('#')[0]));
      expect(files.has(resolved) && distribution(p) === distribution(resolved),p,'깨진 참조 또는 배포 경계 이탈 '+l);
    }
  }
  for (const [p,s] of files) {
    if (distribution(p) !== 'codex') {
      const original = p.replace('jbro/skills/', 'skills/jbro-');
      expect(files.has(original) && twinPath(original) === p,p,'공통 원본 누락');
    } else if (p.startsWith('skills/')) {
      expect(Object.hasOwn(routes,p.split('/')[1]),p,'등록되지 않은 배포 스킬');
      const twin = twinPath(p);
      expect(files.has(twin),p,'Claude 사본 누락');
      if (files.has(twin)) expect(claudeVersion(p,s) === files.get(twin),p,'두 배포본 내용 불일치');
    }
  }
  return errors;
}

const pathsToCheck = ['.github/pull_request_template.md','.github/ISSUE_TEMPLATE','README.md','CONTRIBUTING.md',
  'AGENTS.md','CLAUDE.md','.jbro-harness','docs','skills','jbro/skills'];
const relevant = p => /\.(md|js|py|html|css|json|yml)$/.test(p);

function workspace() {
  const fs = require('node:fs');
  const list = execFileSync('git',['ls-files','--cached','--others','--exclude-standard','-z','--',...pathsToCheck],{encoding:'utf8'});
  return new Map(list.split('\0').filter(p => relevant(p) && fs.lstatSync(p,{throwIfNoEntry:false})?.isFile())
    .map(p=>[p,fs.readFileSync(p,'utf8')]));
}

// 기본 검사는 부분 스테이징까지 반영하도록 인덱스만 읽는다.
function staged() {
  const git = (args, input) => execFileSync('git', args, {input, maxBuffer: 16*1024*1024});
  const paths = git(['ls-files','-z','--',...pathsToCheck]).toString().split('\0').filter(relevant);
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
  const errors = check(process.argv.includes('--worktree') ? workspace() : staged(), warnings);
  for (const message of warnings) console.warn('권장: '+message);
  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
  else console.log('문서 역할·스킬 경로·배포 사본 검사 통과');
}
module.exports = {check, staged, workspace};
