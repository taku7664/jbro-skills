'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {validateReport} = require('./verify-status');

function report(surface = 'CLI', capture = '-') {
  return `## 변경 지도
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

test('지도 ID 누락과 미확인을 통과시키지 않는다', () => {
  const missing = report().replace('| M1 | 통과 | 빈 입력의 오류 결과 확인 | test/cli.test.js:20 | - |', '');
  assert.match(validateReport(missing).errors.join(' '), /판정이 없습니다/);
  const pending = report().replace('| M1 | 통과 | 공개 명령의 실제 출력 확인', '| M1 | 미확인 | 공개 명령의 실제 출력 확인');
  assert.match(validateReport(pending).errors.join(' '), /통과 또는 이유/);
});

test('미해결 필수 지적을 통과시키지 않는다', () => {
  const unresolved = report().replace('| - | 없음 | - | - | - |', '| src/cli.js:10 | 오류를 삼킴 | src/cli.js:10 | 필수 | 미해결 |');
  assert.match(validateReport(unresolved).errors.join(' '), /해결 근거/);
  const resolved = unresolved.replace('| 미해결 |', '| 해결: src/cli.js:12에서 수정하고 test/cli.test.js:20 재검증 |');
  assert.equal(validateReport(resolved).ok, true);
});
