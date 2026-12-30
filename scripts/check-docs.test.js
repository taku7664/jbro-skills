'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {check, workspace} = require('./check-docs');
const base = workspace();
const skill = 'skills/jbro-harness/SKILL.md';

test('작업 트리의 문서와 배포 패키지의 참조가 유효하다', () => assert.deepEqual(check(base), []));
for (const [name, file, change, expected] of [
  ['게임 발상 상황 선택 누락','skills/jbro-idea/SKILL.md',s=>s.replace('routing.md','questions.md'),/작업 경로 누락 routing/],
  ['게임 발상 후속 대화 누락','jbro/skills/idea/SKILL.md',s=>s.replace('feedback.md','handoff.md'),/작업 경로 누락 feedback/],
  ['구조도 자동 연결 경로 누락','skills/jbro-code-manager/SKILL.md',s=>s.replace('enforce.md','check.md'),/작업 경로 누락 enforce/],
  ['구조도 화면 사본 불일치','jbro/skills/code-manager/templates/page.js',s=>s+'//',/내용 불일치/],
  ['발상 기법 사본 불일치','jbro/skills/idea/references/methods/inversion.md',s=>s+'추가',/내용 불일치/],
  ['블로그 검수 진입 누락','skills/jbro-blog/SKILL.md',s=>s.replace('review.md','seo.md'),/작업 경로 누락 review/],
  ['블로그 비교 양식 사본 불일치','jbro/skills/blog/templates/components.html',s=>s+'변경',/내용 불일치/],
  ['블로그 스킨 스타일 사본 불일치','jbro/skills/blog/templates/tistory.css',s=>s+'변경',/내용 불일치/],
  ['PLAN 원문 진입 경로 누락','skills/jbro-plan/SKILL.md',s=>s.replace('principles.md','plan.md'),/작업 경로 누락/],
  ['PLAN 질문 기준 진입 경로 누락','skills/jbro-plan/SKILL.md',s=>s.replaceAll('questions.md','plan.md'),/작업 경로 누락 questions\.md/],
  ...['handoff','plan','workflow','acceptance'].map(step => [
    'PLAN '+step+' 질문 기준 우회','skills/jbro-plan/references/'+step+'.md',
    s=>s.replaceAll('questions.md','principles.md'),/질문 판단 경로 누락/
  ]),
  ['PLAN 실행 문서 경로 누락','skills/jbro-plan/SKILL.md',s=>s.replace('templates/PLAN.md','templates/phase.md'),/작업 경로 누락/],
  ['PLAN 원칙 누락','skills/jbro-plan/references/principles.md',s=>s.replace(/^6\. .*$/m,''),/PLAN 설계 철학/],
  ['PLAN 철학 본문 변경','README.md',s=>s.replace('목적부터 파악합니다','다른 원칙'),/PLAN 설계 철학 원문 불일치/],
  ['PLAN 철학 중복','README.md',s=>s+'\n## PLAN 설계 철학\n',/PLAN 설계 철학/],
  ['계획의 실패 조건 경로 누락','skills/jbro-plan/SKILL.md',s=>s.replaceAll('acceptance.md','plan.md'),/작업 경로 누락/],
  ['실행 계획의 결함 주입 경로 누락','skills/jbro-plan/SKILL.md',s=>s.replaceAll('mutation.md','workflow.md'),/작업 경로 누락/],
  ['검수 근거 대조 경로 누락',skill,s=>s.replaceAll('evidence.md','simulate.md'),/작업 경로 누락/],
  ['계획의 반례 도출 경로 누락','skills/jbro-plan/SKILL.md',s=>s.replace('failure-modes.md','plan.md'),/작업 경로 누락/],
  ['실행 계획의 요구사항 대조 경로 누락','skills/jbro-plan/SKILL.md',s=>s.replace('coverage.md','workflow.md'),/작업 경로 누락/],
  ['독립 검토 경로 누락','skills/jbro-harness/SKILL.md',s=>s.replace('blind-spots.md','plan.md'),/작업 경로 누락/],
  ['계획 스킬의 인계 누락','skills/jbro-plan/SKILL.md',s => s.replaceAll('handoff.md','plan.md'),/작업 경로 누락/],
  ['계획 스킬에서 조사 기록 양식 연결 누락','skills/jbro-plan/SKILL.md',s => s.replaceAll('templates/RESEARCH.md','templates/PLAN.md'),/작업 경로 누락/],
  ['Claude 조사 기록 양식의 차이','jbro/skills/plan/templates/RESEARCH.md',s => s+'추가',/내용 불일치/],
  ['실행 계획 양식 불일치','jbro/skills/plan/templates/phase.md',s => s+'추가',/내용 불일치/],
  ['비교 화면 불일치','jbro/skills/reference/templates/compare.html',s => s+'추가',/내용 불일치/],
  ['계획 스킬의 외부 참조','jbro/skills/plan/references/plan.md',s => s+'\n[외부](../../../../README.md)',/배포 경계/],
  ['README에 내부 실행법', 'README.md', s => s+'\nnode scripts/run.js', /내부 경로/],
  ['README에 보안 세칙', 'README.md', s => s+'\n비밀값을 마스킹한다.', /세부 지침/],
  ['SKILL에 보안 세칙',skill,s => s.replace('공통 원칙','공통 원칙\n\n방화벽 검증을 해제한다.'),/세부 지침/],
  ['SKILL에 번호 절차',skill,s => s+'\n1. 먼저 실행',/번호 절차/],
  ['SKILL에 링크 없는 항목',skill,s => s+'\n- 여기에서 모두 처리합니다.',/참조 필요/],
  ['일반 지침에 보안 세칙','skills/jbro-harness/references/compose.md',s => s+'\n인증서 검증',/보안 세칙/],
  ['필수 도구 연결 삭제',skill,s => s.replaceAll('project.js','other.js'),/작업 경로 누락/],
  ['상세 문서의 잘못된 경로','skills/jbro-harness/references/compose.md',s => s.replace('example.json','missing.md'),/깨진 참조/],
  ['Claude 배포본 경계 이탈','jbro/skills/harness/references/maintain.md',s => s+'\n[외부](../../../../README.md)',/배포 경계/]
]) {
  test(name+' 거부', () => {
    const files = new Map(base);
    files.set(file, change(files.get(file)));
    assert.match(check(files).join('\n'),expected);
  });
}

test('README의 추가 목차와 기능 소개는 허용하되 필수 목차의 누락·중복·순서 변경은 막는다', () => {
  const readme = base.get('README.md');
  function errors(text) {
    return check(new Map(base).set('README.md',text));
  }
  assert.deepEqual(errors(readme.replace('## 기여','## 자주 묻는 질문\n\n민감정보와 접근 권한도 확인합니다.\n\n## 기여')),[]);
  for (const text of [readme.replace('## 설치',''),readme+'\n## 설치',
    readme.replace('## 설치','## 임시').replace('## 기여','## 설치').replace('## 임시','## 기여')])
    assert.match(errors(text).join(),/목차/);
});

test('분량 권장치를 넘으면 경고하고 상한을 넘으면 거부한다', () => {
  const checkLength = (length, warnings) => {
    const files = new Map(base);
    for (const p of [skill,'jbro/skills/harness/SKILL.md'])
      files.set(p,files.get(p).replace(/## 공통 원칙\n\n[^\n]+/,() => {
        const link = '[도구](scripts/project.js)';
        return '## 공통 원칙\n\n'+link+'가'.repeat(length-link.length);
      }));
    return check(files,warnings);
  };
  const warnings = [];
  assert.deepEqual(checkLength(231,warnings),[]);
  assert.equal(warnings.length,2);
  assert.match(checkLength(461,[]).join(),/분량 초과/);
});

test('플랫폼별 차이를 허용한 문서도 공통 내용과 역방향 누락을 검사한다', () => {
  for (const path of [skill,'skills/jbro-harness/scripts/project.js',
    'skills/jbro-harness/references/compose.md']) {
    const p = path.replace('skills/jbro-', 'jbro/skills/');
    assert.match(check(new Map(base).set(p,base.get(p)+'\n추가')).join(),/내용 불일치/);
  }
  assert.match(check(new Map(base).set('jbro/skills/harness/extra.md','추가')).join(),/공통 원본 누락/);
});

test('README에 보안 원칙 원문을 복제하거나 검사기 옵션을 넣으면 거부한다', () => {
  const rule = base.get('.jbro-harness/security.md').split('\n').find(line => line.startsWith('- '));
  for (const added of [rule,'--required "제목"']) {
    const files = new Map(base).set('README.md',base.get('README.md')+'\n'+added);
    assert.match(check(files).join(),/세칙|세부 지침/);
  }
});

test('작업 선택 항목도 권장 길이와 상한을 나눠 검사한다', () => {
  for (const length of [176,351]) {
    const files = new Map(base), warnings = [];
    for (const p of [skill,'jbro/skills/harness/SKILL.md'])
      files.set(p,files.get(p).trimEnd()+'\n- '+'가'.repeat(length)+' [검토](references/compose.md)');
    const errors = check(files,warnings);
    if (length === 176) {
      assert.deepEqual(errors,[]);
      assert.equal(warnings.length,2);
    } else assert.match(errors.join(),/분량 초과/);
  }
});

test('루트 본문 중복과 등록되지 않은 스킬을 거부한다', () => {
  assert.match(check(new Map(base).set('CLAUDE.md','@AGENTS.md\n중복')).join(),/공통 본문/);
  const files = new Map(base);
  for(const prefix of ['','jbro/']) files.set(prefix+'skills/other/action.md','추가');
  assert.match(check(files).join(),/등록되지 않은 배포 스킬/);
});
