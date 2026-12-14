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
  let fence;
  for (const line of body.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (fence) {
      if (marker && marker[1].startsWith(fence) && !line.trim().slice(marker[1].length)) fence = null;
      else if (current) found.get(current).lines.push(line);
      continue;
    }
    if (marker) fence = marker[1];
    const heading = line.match(/^ {0,3}#{1,6}\s+(.+?)\s*$/);
    if (heading) {
      current = heading[1];
      if (!found.has(current)) found.set(current, {lines: [], checkedItem: false});
      else found.get(current).duplicate = true;
    } else if (current && !marker) {
      const section = found.get(current);
      section.lines.push(line);
      const item = line.match(/^\s*[-*+] \[[ xX]\][ \t]+(\S.*)$/);
      if (item && meaningful(item[1])) section.checkedItem = true;
    }
  }
  return found;
}

function meaningful(value) {
  return Boolean(value && !/^(?:-|…|\.\.\.|TODO|미작성|없음|_No response_|- \[[ xX]\])$/i.test(value.trim()));
}

function validateIssue({title, body, required, prefix, checklist}) {
  const errors = [];
  const custom = required !== undefined;
  const invalid = list => !Array.isArray(list) || !list.length || new Set(list).size !== list.length ||
    list.some(label => typeof label !== 'string' || !label.trim() || /[\r\n]/.test(label));
  if (custom && invalid(required)) return {ok:false, errors:['저장소의 필수 제목을 중복 없이 지정하세요.']};
  if ((prefix !== undefined && (!custom || typeof prefix !== 'string' || !prefix.trim() || /[\r\n]/.test(prefix))) ||
      (checklist !== undefined && (!custom || !required.includes(checklist))))
    return {ok:false, errors:['저장소의 제목 접두어와 체크리스트 항목을 확인하세요.']};
  const text = typeof title === 'string' ? title : '';
  const type = custom ? 'custom' : text.match(/^(bug|feat): \S/)?.[1];
  if (!text.trim() || /[\r\n]/.test(text) || (!custom && (!type || text.trimEnd().endsWith('.'))))
    errors.push(custom ? '제목을 한 줄로 적으세요.' : '제목은 bug: 현상 또는 feat: 원하는 동작 형식으로, 마침표 없이 적으세요.');
  if (prefix && (!text.startsWith(prefix) || !text.slice(prefix.length).trim()))
    errors.push('저장소가 지정한 접두어 뒤에 제목을 적으세요.');
  const parts = sections(typeof body === 'string' ? body : '');
  for (const label of required ?? REQUIRED[type] ?? []) {
    const section = parts.get(label);
    if (!section || section.duplicate) errors.push(`'${label}' 칸이 없거나 중복됐습니다.`);
    else if (!section.lines.some(line => meaningful(line.trim()))) errors.push(`'${label}' 칸에 실제 내용을 적으세요.`);
  }
  const list = custom ? checklist : type === 'feat' && '완료 기준';
  if (list && !parts.get(list)?.checkedItem) errors.push(`'${list}'에 확인 가능한 체크 항목을 한 개 이상 적으세요.`);
  return {ok: errors.length === 0, errors, type};
}

function readArgs(argv) {
  const result = {};
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index], value = argv[index + 1];
    if (!value || value.startsWith('--')) return null;
    if (flag === '--required') {
      (result.required ??= []).push(value);
      continue;
    }
    if (!['--title', '--body-file', '--title-prefix', '--checklist'].includes(flag) || Object.hasOwn(result, flag)) return null;
    result[argv[index]] = argv[index + 1];
  }
  return result['--title'] && result['--body-file'] ? result : null;
}

if (require.main === module) {
  const args = readArgs(process.argv.slice(2));
  if (!args) {
    console.error('사용법: node verify-issue.js --title "bug: 현상" --body-file <본문 파일> [--required <필수 제목> ...] [--title-prefix <접두어>] [--checklist <필수 제목>]');
    process.exitCode = 2;
  } else {
    try {
      const result = validateIssue({required: args.required, prefix: args['--title-prefix'],
        checklist: args['--checklist'], title: args['--title'], body: fs.readFileSync(args['--body-file'], 'utf8')});
      if (result.ok) console.log('이슈 제목과 필수 항목을 확인했습니다.');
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
