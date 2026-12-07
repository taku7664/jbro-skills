'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {validateReport, requiredLevel} = require('./verify-status');

function report(surface = 'CLI', capture = '-') {
  return `## 변경 목록
| ID | 종류 | 대상 | 방식 | 근거 |
| --- | --- | --- | --- | --- |
| M1 | 사용 | 공개 명령 실행 | ${surface} | src/cli.js:10 |

## 코드 리뷰
| ID | 판정 | 확인 내용 | 근거 | 캡처 |
| --- | --- | --- | --- | --- |
| M1 | 통과 | 기존 호출부와 규칙 확인 | src/cli.js:10 | - |

## 엣지 테스트
| ID | 판정 | 확인 내용 | 근거 | 캡처 |
| --- | --- | --- | --- | --- |
| M1 | 통과 | 빈 입력의 오류 결과 확인 | test/cli.test.js:20 | - |

## 실사용 테스트
| ID | 판정 | 확인 내용 | 근거 | 캡처 |
| --- | --- | --- | --- | --- |
| M1 | 통과 | 공개 명령의 실제 출력 확인 | evidence/run.txt | ${capture} |

## 지적과 검토 의견
| 위치 | 문제 | 근거 | 필수/권장 | 조치·판단 |
| --- | --- | --- | --- | --- |
| - | 없음 | - | - | - |
`;
}

test('화면이 없는 사용 경로는 캡처 없이 세 단계를 판정한다', () => {
  assert.equal(validateReport(report()).ok, true);
});

test('화면 사용 경로에는 존재하는 캡처를 요구한다', () => {
  assert.match(validateReport(report('UI')).errors.join(' '), /캡처가 없습니다/);
  assert.match(validateReport(report('UI', 'capture.png'), {fileExists: () => false}).errors.join(' '), /캡처 파일을 찾을 수 없습니다/);
  assert.equal(validateReport(report('UI', 'capture.png'), {fileExists: () => true}).ok, true);
  const secondStep = report('UI', 'capture.png').replace(
    '| M1 | 통과 | 공개 명령의 실제 출력 확인 | evidence/run.txt | capture.png |',
    '| M1 | 통과 | 첫 조작 확인 | evidence/step1.txt | capture.png |\n| M1 | 통과 | 다음 조작 확인 | evidence/step2.txt | capture2.png |'
  );
  assert.equal(validateReport(secondStep, {fileExists: () => true}).ok, true);
});

test('변경 항목 ID 누락과 미확인을 통과시키지 않는다', () => {
  const missing = report().replace('| M1 | 통과 | 빈 입력의 오류 결과 확인 | test/cli.test.js:20 | - |', '');
  assert.match(validateReport(missing).errors.join(' '), /판정이 없습니다/);
  const pending = report().replace('| M1 | 통과 | 공개 명령의 실제 출력 확인', '| M1 | 미확인 | 공개 명령의 실제 출력 확인');
  assert.match(validateReport(pending).errors.join(' '), /통과 또는 이유/);
});

test('미해결 필수 수정 사항을 통과시키지 않는다', () => {
  const unresolved = report().replace('| - | 없음 | - | - | - |', '| src/cli.js:10 | 오류를 삼킴 | src/cli.js:10 | 필수 | 미해결 |');
  assert.match(validateReport(unresolved).errors.join(' '), /해결 근거/);
  const resolved = unresolved.replace('| 미해결 |', '| 해결: src/cli.js:12에서 수정하고 test/cli.test.js:20 재검증 |');
  assert.equal(validateReport(resolved).ok, true);
});

test('문구만 바꾸면 간소, 국소 동작 변경을 포함하면 일반 검증이다', () => {
  assert.equal(requiredLevel(['text']), '간소');
  assert.equal(requiredLevel(['local']), '일반');
  assert.equal(requiredLevel(['local', 'text']), '일반');
  assert.equal(requiredLevel(['text', 'local']), '일반');
});

test('고위험·대규모·불명확한 변경과 전체 검증 요청은 혼합 순서와 무관하게 전체 검증이다', () => {
  for (const scope of ['large', 'architecture', 'security', 'economy', 'storage',
    'destructive', 'shared', 'operations', 'unknown', 'full']) {
    assert.equal(requiredLevel([scope, 'local', 'text']), '전체', scope);
    assert.equal(requiredLevel(['text', 'local', scope]), '전체', scope);
  }
});

test('빈 분류와 잘못된 분류는 거부한다', () => {
  assert.throws(() => requiredLevel([]), /하나 이상/);
  assert.throws(() => requiredLevel(['security', 'typo']), /알 수 없는/);
});

test('분류 CLI는 검증 통과와 구별하며 잘못된 입력을 거부한다', () => {
  const {spawnSync} = require('node:child_process');
  const run = (...args) => spawnSync(process.execPath,
    [require.resolve('./verify-status'), ...args], {encoding: 'utf8'});
  const mixed = run('--classify', 'text', 'security');
  assert.equal(mixed.status, 0);
  assert.match(mixed.stdout, /전체/);
  assert.doesNotMatch(mixed.stdout, /통과/);
  assert.equal(run('--classify').status, 2);
  assert.equal(run('--classify', 'typo').status, 2);
  assert.equal(run('--classify', 'text', '--report').status, 2);
  assert.equal(run('report.md', 'text').status, 2);
});

test('배포 양식의 입력 표시와 이전 예시 문구는 거부하고 완성 예시는 허용한다', () => {
  const read = file => require('node:fs').readFileSync(require('node:path').join(__dirname,'../templates',file),'utf8');
  const example = read('example.md');
  assert.deepEqual(validateReport(example).errors,[]);
  const template = read('report.md').replaceAll('미확인','통과');
  assert.match(validateReport(template).errors.join(' '),/입력 표시/);
  for (const marker of ['<검증 근거 입력>', '컨벤션·규칙·API 재사용 검토 결과',
    '파일:줄 또는 검사 결과','명령·테스트 결과·파일:줄','공개 경로에서 한 행동과 실제 결과','실행 기록·파일:줄'])
    assert.match(validateReport(report().replace('evidence/run.txt',marker)).errors.join(' '),/예시 문구/);
  assert.ok(!validateReport(example+example).ok);
  assert.ok(!validateReport(report().replace('| - | 없음 | - | - | - |','| a | b | c | 필수 | 해결: |')).ok);
});
