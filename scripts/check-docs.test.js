'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {check, staged} = require('./check-docs');
const base = staged();
const skill = 'skills/jbro-harness-pr/SKILL.md';

test('스테이징된 문서와 두 패키지의 참조가 유효하다', () => assert.deepEqual(check(base), []));
for (const [name, file, change, expected] of [
  ['README에 내부 실행법', 'README.md', s => s+'\nnode scripts/run.js', /내부 경로/],
  ['README에 보안 세칙', 'README.md', s => s+'\n비밀값을 마스킹한다.', /세부 지침/],
  ['SKILL에 보안 세칙',skill,s => s.replace('공통 원칙','공통 원칙\n\n방화벽 검증'),/세부 지침/],
  ['SKILL에 번호 절차',skill,s => s+'\n1. 먼저 실행',/번호 절차/],
  ['SKILL에 링크 없는 항목',skill,s => s+'\n- 여기에서 모두 처리합니다.',/참조 필요/],
  ['일반 지침에 보안 세칙','skills/jbro-harness-pr/references/code-review.md',s => s+'\n인증서 검증',/보안 세칙/],
  ['필수 도구 연결 삭제',skill,s => s.replace('verify-status.js','other.js'),/작업 경로 누락/],
  ['상세 문서의 잘못된 경로','skills/setup/references/modules.md',s => s.replace('briefing.md','missing.md'),/깨진 참조/],
  ['Claude 배포본 경계 이탈','claude/skills/setup/references/manage.md',s => s+'\n[외부](../../../../README.md)',/배포 경계/]
]) {
  test(name+' 거부', () => {
    const files = new Map(base);
    files.set(file, change(files.get(file)));
    assert.match(check(files).join('\n'),expected);
  });
}
