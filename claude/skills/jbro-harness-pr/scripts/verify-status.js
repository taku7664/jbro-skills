#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const SECTIONS = ['변경 목록', '코드 리뷰', '엣지 테스트', '실사용 테스트'];
const MAP_HEADER = ['ID', '종류', '대상', '방식', '근거'];
const STAGE_HEADER = ['ID', '판정', '확인 내용', '근거', '캡처'];
const FINDING_HEADER = ['위치', '문제', '근거', '필수/권장', '조치·판단'];
const SURFACES = new Set(['UI', 'CLI', 'API', '라이브러리', '문서', '기타']);
const KINDS = new Set(['사용', 'API', '오류', '기타']);

const FULL_SCOPE = new Set([
  'large', 'architecture', 'security', 'economy', 'storage', 'destructive',
  'shared', 'operations', 'unknown', 'full'
]);

// 입력은 diff를 읽은 검토자가 고른 영향 범위다. 분류만으로 검증을 통과시키지 않는다.
function requiredLevel(scopes) {
  if (!scopes.length) throw new Error('변경 범위를 하나 이상 지정하세요.');
  let level = '간소';
  for (const scope of scopes) {
    if (FULL_SCOPE.has(scope)) level = '전체';
    else if (scope === 'local') {
      if (level !== '전체') level = '일반';
    } else if (scope !== 'text') {
      throw new Error(`알 수 없는 변경 범위: ${scope}`);
    }
  }
  return level;
}

function cells(line) {
  if (!line.startsWith('|') || !line.endsWith('|')) return null;
  return line.slice(1, -1).split('|').map((cell) => cell.trim());
}

function table(source, section, header, errors) {
  const heading = `## ${section}`;
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  if (lines.filter(line => line.trim() === heading).length > 1)
    errors.push(heading + ' 항목이 중복됐습니다.');
  const start = lines.findIndex((line) => line.trim() === heading);
  if (start < 0) {
    errors.push(`${heading} 칸이 없습니다.`);
    return [];
  }
  const end = lines.findIndex((line, index) => index > start && line.startsWith('## '));
  const body = lines.slice(start + 1, end < 0 ? undefined : end);
  const rows = body.filter((line) => line.trim().startsWith('|')).map((line) => cells(line.trim()));
  if (rows.length < 3 || rows[0]?.join('|') !== header.join('|')) {
    errors.push(`${heading} 표의 머리글이나 내용이 양식과 다릅니다.`);
    return [];
  }
  if (!rows[1] || rows[1].length !== header.length || !rows[1].every((cell) => /^:?-{3,}:?$/.test(cell))) {
    errors.push(`${heading} 표의 구분선이 잘못됐습니다.`);
    return [];
  }
  const data = rows.slice(2);
  data.forEach((row, index) => {
    if (!row || row.length !== header.length) errors.push(`${heading}의 ${index + 1}번째 행 열 개수가 다릅니다.`);
  });
  return data.filter((row) => row && row.length === header.length).map((row) => Object.fromEntries(header.map((key, index) => [key, row[index]])));
}

// 구버전 보고서의 예시도 실제 검증 결과로 인정하지 않는다.
const examples = new Set([
  '컨벤션·규칙·API 재사용 검토 결과', '파일:줄 또는 검사 결과',
  '입력·상태·실패 뒤 결과 또는 해당 없음의 이유', '명령·테스트 결과·파일:줄',
  '공개 경로에서 한 행동과 실제 결과', '실행 기록·파일:줄', 'UI라면 캡처 경로, 아니면 -',
  '수정 위치와 재검증 근거'
]);

function meaningful(value) {
  return Boolean(value && value !== '-' && !/^(?:미작성|TODO|파일:줄|변경된 공개 사용 경로)$/.test(value));
}

function validateReport(source, options = {}) {
  const errors = [];
  const reportPath = options.reportPath || process.cwd();
  const fileExists = options.fileExists || (file => fs.statSync(file, {throwIfNoEntry:false})?.isFile());
  const map = table(source, SECTIONS[0], MAP_HEADER, errors);
  const stages = SECTIONS.slice(1).map((name) => ({name, rows: table(source, name, STAGE_HEADER, errors)}));
  const findings = table(source, '지적과 검토 의견', FINDING_HEADER, errors);
  for (const row of [...map, ...stages.flatMap(stage => stage.rows), ...findings]) {
    for (const value of Object.values(row)) {
      if (/<[^<>\n]*입력>/.test(value) || examples.has(value.replace(/^해결:\s*/, '')))
        errors.push('양식의 입력 표시나 예시 문구를 실제 내용으로 바꾸세요.');
    }
  }
  const ids = new Map();

  for (const row of map) {
    const id = row.ID;
    if (!/^[A-Z][1-9][0-9]*$/.test(id)) errors.push(`변경 항목 ID '${id}'는 M1처럼 적으세요.`);
    if (ids.has(id)) errors.push(`변경 항목 ID '${id}'가 중복됐습니다.`);
    ids.set(id, row);
    if (!KINDS.has(row['종류'])) errors.push(`${id}: 종류를 사용·API·오류·기타 중에서 고르세요.`);
    if (!SURFACES.has(row['방식'])) errors.push(`${id}: 방식을 UI·CLI·API·라이브러리·문서·기타 중에서 고르세요.`);
    if (!meaningful(row['대상']) || !meaningful(row['근거'])) errors.push(`${id}: 대상과 변경 근거를 실제 값으로 적으세요.`);
  }

  for (const {name, rows} of stages) {
    const seen = new Set();
    for (const row of rows) {
      const id = row.ID;
      if (!ids.has(id)) errors.push(`${name}: 변경 목록에 없는 ID '${id}'가 있습니다.`);
      if (seen.has(id) && name !== '실사용 테스트') errors.push(`${name}: ID '${id}'가 중복됐습니다.`);
      seen.add(id);
      if (!['통과', '해당 없음'].includes(row['판정'])) errors.push(`${name} ${id}: 통과 또는 이유를 적은 해당 없음이어야 다음 단계로 갈 수 있습니다.`);
      if (!meaningful(row['확인 내용'])) errors.push(`${name} ${id}: 확인 내용이나 해당 없음의 이유를 적으세요.`);
      if (row['판정'] === '통과' && !meaningful(row['근거'])) errors.push(`${name} ${id}: 검증 근거를 적으세요.`);
      if (row['판정'] === '해당 없음' && row['확인 내용'].length < 8) errors.push(`${name} ${id}: 해당 없음의 이유를 구체적으로 적으세요.`);

      const capture = row['캡처'];
      if (name === '실사용 테스트' && row['판정'] === '통과' && ids.get(id)?.['방식'] === 'UI' && !meaningful(capture)) {
        errors.push(`${name} ${id}: UI 사용 경로의 캡처가 없습니다.`);
      }
      if (meaningful(capture)) {
        const artifact = path.isAbsolute(capture) ? capture : path.resolve(path.dirname(reportPath), capture);
        if (!fileExists(artifact)) errors.push(`${name} ${id}: 캡처 파일을 찾을 수 없습니다: ${capture}`);
      }
    }
    for (const id of ids.keys()) {
      if (!seen.has(id)) errors.push(`${name}: 변경 항목 ID '${id}'의 판정이 없습니다.`);
    }
  }

  for (const finding of findings) {
    if (Object.values(finding).join('|') === '-|없음|-|-|-') continue;
    if (!['필수','권장'].includes(finding['필수/권장']) || !Object.values(finding).every(meaningful))
      errors.push('검토 의견의 위치, 문제, 근거, 필수/권장 구분과 조치·판단을 모두 적으세요.');
    if (finding['필수/권장'] === '필수' && !/^해결:\s*\S/.test(finding['조치·판단'])) {
      errors.push(`필수 수정 사항 '${finding['문제']}'의 해결 근거를 '해결: ...'로 기록하세요.`);
    }
  }

  return {ok: errors.length === 0, errors, counts: {map: map.length, stages: stages.map(({name, rows}) => [name, rows.length])}};
}

if (require.main === module) {
  const reportPath = process.argv[2];
  if (reportPath === '--classify') {
    try {
      console.log(`필요한 검증 수준: ${requiredLevel(process.argv.slice(3))} (분류 전용, 검증 미실시)`);
    } catch (error) {
      console.error(error.message);
      process.exitCode = 2;
    }
  } else {
    const {snapshot,format,checkSnapshot} = require('./snapshot');
    const [, , first, second, base] = process.argv;
    const structure = first === '--structure' && second && process.argv.length === 4;
    try {
      if (first && second === '--base' && base && process.argv.length === 5 && first === '--snapshot') {
        console.log(format(snapshot(base)));
      } else if (structure || (first && !first.startsWith('--') && second === '--base' && base && process.argv.length === 5)) {
        const file = structure ? second : first;
        const source = fs.readFileSync(file,'utf8');
        const result = validateReport(source,{reportPath:path.resolve(file)});
        if (!structure) result.errors.push(...checkSnapshot(source,snapshot(base)));
        if (result.errors.length) {
          result.errors.forEach(error => console.error('- ' + error));
          process.exitCode = 1;
        } else console.log((structure ? '구조만 확인됨, 게시 판정 불가' : '보고서 구조와 검증 대상 일치') +
          ' (변경 목록 ' + result.counts.map + '건)');
      } else throw Error('사용법: node verify-status.js <보고서 또는 --snapshot> --base <브랜치> | --structure <보고서> | --classify <범위...>');
    } catch (error) {
      console.error(error.message);
      process.exitCode = 2;
    }
  }
}

module.exports = {validateReport, requiredLevel};
