'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {validateIssue} = require('./verify-issue');

const bugBody = `## 실제 동작
잘못된 접두어가 통과했습니다.

## 기대한 동작
커밋이 중단돼야 합니다.

## 재현 방법
1. 잘못된 접두어로 커밋합니다.
2. 결과를 확인합니다.
`;

const featureBody = `## 해결할 문제
이전 내용을 확인하기 어렵습니다.

## 원하는 결과
적용 전에 차이를 확인합니다.

## 완료 기준
- [ ] 최종 지침과 원본의 차이를 볼 수 있습니다.
`;

test('버그와 기능 요청의 실제 본문을 받아들인다', () => {
  assert.equal(validateIssue({title: 'bug: 잘못된 접두어가 통과함', body: bugBody}).ok, true);
  assert.equal(validateIssue({title: 'feat: 이전 결과를 미리 보여 줌', body: featureBody}).ok, true);
});

test('제목과 필수 칸이 비어 있으면 게시 전 검사를 막는다', () => {
  assert.equal(validateIssue({title: 'bug: ', body: bugBody}).ok, false);
  assert.match(validateIssue({title: 'bug: 오류', body: bugBody.replace('잘못된 접두어가 통과했습니다.', '미작성')}).errors.join(' '), /실제 동작/);
});

test('기능 요청의 완료 기준에는 확인 항목이 필요하다', () => {
  const result = validateIssue({title: 'feat: 이전 결과를 미리 보여 줌', body: featureBody.replace('- [ ] ', '')});
  assert.match(result.errors.join(' '), /체크 항목/);
});
