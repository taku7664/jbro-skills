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

test('저장소 양식을 선택하면 실제 게시할 제목과 본문을 그대로 검사한다', () => {
  const required = ['증상','기대 결과','재현 순서'];
  const body = '### 증상\n열리지 않음\n### 기대 결과\n열림\n### 재현 순서\n파일 선택';
  const input = {required, title:'[Bug] 파일 열기', body, prefix:'[Bug]'};
  assert.ok(validateIssue(input).ok);
  assert.ok(!validateIssue({...input, title:'[Bug]'}).ok);
  assert.ok(!validateIssue({...input, required:[]}).ok);
  for (const bad of [body+'\n## 증상\n중복',body.replace('열림','<!-- 안내 -->'),
    body.replace('파일 선택','_No response_'),body.replace('### 증상','### 실제 동작'),
    '```\n'+body+'\n```']) assert.ok(!validateIssue({...input,body:bad}).ok);
  const feature = {title:'Keep settings',required:['Acceptance'],body:'## Acceptance\nKeep settings.'};
  assert.ok(validateIssue(feature).ok);
  assert.ok(!validateIssue({...feature,checklist:'Acceptance'}).ok);
  assert.ok(validateIssue({...feature,checklist:'Acceptance',body:'## Acceptance\n- [ ] Keep settings.'}).ok);
  assert.ok(!validateIssue({...feature,checklist:'Other'}).ok);
});

test('CLI는 게시용 본문 파일에서 지정된 필수 제목을 모두 확인한다', t => {
  const fs = require('node:fs');
  const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'jbro-issue-'));
  const file = path.join(dir,'issue.md');
  t.after(() => { fs.unlinkSync(file); fs.rmdirSync(dir); });
  fs.writeFileSync(file,'## 증상\n열리지 않음\n## 기대 결과\n열림\n## 재현 순서\n파일 선택');
  const run = (...args) => require('node:child_process').spawnSync(process.execPath,
    [require.resolve('./verify-issue'),'--title','[Bug] 파일이 열리지 않음','--body-file',file,...args],{encoding:'utf8'});
  assert.equal(run('--required','증상','--required','기대 결과','--required','재현 순서','--title-prefix','[Bug]').status,0);
  assert.equal(run('--required','증상','--required','없는 항목').status,1);
  assert.equal(run('--required').status,2);
});

test('설명용 코드 블록이나 빈 항목은 실제 완료 체크리스트로 세지 않는다', () => {
  for (const value of ['```md\n- [ ] 예시\n```','- [ ] TODO','- [ ]\n- [ ]','<!-- - [ ] 예시 -->']) {
    const body = featureBody.split('## 완료 기준')[0]+'## 완료 기준\n'+value;
    assert.ok(!validateIssue({title:'feat: 설정 유지', body}).ok);
  }
});
