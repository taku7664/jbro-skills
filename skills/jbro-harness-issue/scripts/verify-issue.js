#!/usr/bin/env node
'use strict';

const fs = require('node:fs');

const REQUIRED = {
  bug: ['실제 동작', '기대한 동작', '재현 방법'],
  feat: ['해결할 문제', '원하는 결과', '완료 기준'],
};

function sections(body) {
  const found = new Map();
  let current = null;
  for (const line of body.replace(/\r\n/g, '\n').split('\n')) {
    const heading = line.match(/^#{2,3} (.+?)\s*$/);
    if (heading) {
      current = heading[1];
      if (!found.has(current)) found.set(current, []);
      else found.get(current).duplicate = true;
    } else if (current) {
      found.get(current).push(line);
    }
  }
  return found;
}

function meaningful(value) {
  return Boolean(value && !/^(?:-|…|\.\.\.|TODO|미작성|없음)$/i.test(value.trim()));
}

function validateIssue({title, body}) {
  const errors = [];
  const match = typeof title === 'string' && title.match(/^(bug|feat): (\S.+|\S)$/);
  if (!match || /[\r\n]/.test(title) || title.endsWith('.')) {
    errors.push('제목은 bug: 현상 또는 feat: 원하는 동작 형식으로, 마침표 없이 적으세요.');
  }
  const type = match?.[1];
  const parts = sections(typeof body === 'string' ? body : '');
  for (const label of REQUIRED[type] || []) {
    const lines = parts.get(label);
    if (!lines || lines.duplicate) errors.push(`'${label}' 칸이 없거나 중복됐습니다.`);
    else if (!meaningful(lines.join('\n').trim())) errors.push(`'${label}' 칸에 실제 내용을 적으세요.`);
  }
  if (type === 'feat' && !/^\s*- \[[ xX]\] \S/m.test(parts.get('완료 기준')?.join('\n') || '')) {
    errors.push('완료 기준에 확인 가능한 체크 항목을 한 개 이상 적으세요.');
  }
  return {ok: errors.length === 0, errors, type};
}

function readArgs(argv) {
  const result = {};
  for (let index = 0; index < argv.length; index += 2) {
    if (!['--title', '--body-file'].includes(argv[index]) || !argv[index + 1]) return null;
    result[argv[index]] = argv[index + 1];
  }
  return result['--title'] && result['--body-file'] ? result : null;
}

if (require.main === module) {
  const args = readArgs(process.argv.slice(2));
  if (!args) {
    console.error('사용법: node verify-issue.js --title "bug: 현상" --body-file <본문 파일>');
    process.exitCode = 2;
  } else {
    try {
      const result = validateIssue({title: args['--title'], body: fs.readFileSync(args['--body-file'], 'utf8')});
      if (result.ok) console.log(`${result.type} 이슈 제목과 필수 본문 칸 확인 완료`);
      else {
        result.errors.forEach((error) => console.error(`- ${error}`));
        process.exitCode = 1;
      }
    } catch (error) {
      console.error(`본문을 읽지 못했습니다: ${error.message}`);
      process.exitCode = 2;
    }
  }
}

module.exports = {validateIssue};
