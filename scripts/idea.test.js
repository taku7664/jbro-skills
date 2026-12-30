'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const {workspace} = require('./check-docs');
const files = workspace();

// 번호는 기법 원본의 식별자다. 순서가 맞아도 다른 기법으로 바뀐 경우를 구분한다.
const groups = {
  observation: [1, 8, '현장 몰입', '역장 분석'],
  brainstorming: [9, 17, '자유 브레인스토밍', '숙성·재방문'],
  association: [18, 23, '무작위 진입', '매시업'],
  inversion: [24, 26, '수평 사고', '최악 만들기'],
  transformation: [27, 33, '기능 분석', '형태 선행'],
  'game-design': [34, 50, 'VNA', '아이디어 기록 재사용'],
  selection: [51, 66, '역할극', '검증할 부분 정하기'],
};
const sequence = (first, last) => Array.from({length:last-first+1}, (_, i)=>first+i);
const source = 'skills/jbro-idea/';

function inspect(data, root) {
  const read = name => data.get(root+'references/'+name+'.md');
  assert.equal((read('principles').match(/^\d+\. \*\*/gm)||[]).length, 8);
  const routes = read('routing');
  assert.equal((routes.match(/^\| (?!상황 )/gm)||[]).length, 8);
  const sources = read('methods/sources');
  const ids = [...sources.matchAll(/^## R(\d+)\r?\n\r?\n\[.+?\]\(https:\/\/[^\s]+\)/gm)].map(m=>Number(m[1]));
  assert.deepEqual(ids, sequence(1,61), '출처 번호 또는 원문 누락');
  for (const name of [...Object.keys(groups),'sources'])
    assert.ok(routes.includes('(methods/'+name+'.md)'), '선택 경로 누락 '+name);
  for (const [name,[first,last,start,end]] of Object.entries(groups)) {
    const rows = read('methods/'+name).split(/\r?\n/).filter(l=>/^\| \d+ /.test(l));
    assert.deepEqual(rows.map(l=>Number(l.split(' ')[1])),sequence(first,last),'기법 번호 '+name);
    assert.ok(rows[0].includes(start) && rows.at(-1).includes(end), '기법 범위 '+name);
    for (const row of rows) {
      const cells = row.split('|').slice(1,-1);
      assert.ok(cells.length===4 && cells.every(c=>c.trim()),'기법 설명 '+row);
      const refs = [...cells[0].matchAll(/\[R(\d+)\]\(sources\.md#r(\d+)\)/g)];
      assert.ok(refs.length && refs.every(m=>m[1]===m[2] && ids.includes(Number(m[1]))),'기법 출처 '+row);
    }
  }
}

test('두 배포본의 8가지 발상 경로와 66개 기법에 원문이 연결된다',()=>{
  for (const root of [source,'jbro/skills/idea/']) inspect(files,root);
});

test('관련 파일이 남아 있어도 경로 이탈, 중복 번호, 출처 오연결을 각각 찾는다',()=>{
  for (const [name,from,to,reason] of [
    ['routing','methods/inversion.md','methods/association.md',/선택 경로 누락 inversion/],
    ['methods/game-design','| 35 ','| 34 ',/기법 번호 game-design/],
    ['methods/transformation','[R35](sources.md#r35)','[R35](sources.md#r34)',/기법 출처/],
    ['methods/sources','## R61','## R62',/출처 번호/],
  ]) {
    const p = source+'references/'+name+'.md';
    const changed = new Map(files).set(p, files.get(p).replaceAll(from,to));
    assert.throws(()=>inspect(changed,source),reason);
  }
  inspect(files,source);
});
