#!/usr/bin/env node
'use strict';
// 전역 CLAUDE.md의 "**대화 언어:** 한국어" 설정이 있을 때만 동작한다. 없으면 아무것도 하지 않는다.
// stop: 이번 턴에 보낸 글에서 한국어가 아닌 문장을 찾아, 그 문장만 한국어로 다시 쓰게 한 번 막는다.
// tool: 사용자에게 보이는 도구 설명·요약 필드가 한국어가 아니면 실행을 거부한다.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HANGUL = /[ㄱ-ㆎ가-힣]/g;
const LATIN_WORD = /[A-Za-z][A-Za-z'’-]*/g;

/** 사용자 설정의 대화 언어가 한국어인지. 설정 파일이 없거나 항목이 없으면 false. */
function wantsKorean(home = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')) {
  let text;
  try { text = fs.readFileSync(path.join(home, 'CLAUDE.md'), 'utf8'); } catch { return false; }
  const m = text.match(/\*\*대화 언어:\*\*[ \t]*([^\n]*)/);
  return !!m && m[1].includes('한국어');
}

/** 코드·링크 주소·경로처럼 번역 대상이 아닌 부분을 지운다. */
function prose(text) {
  return text
    .replace(/```[\s\S]*?(```|$)/g, '\n')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/\]\([^)\s]*\)/g, ']')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/(?:[A-Za-z]:)?[\w.-]*[\\/][\w.\\/-]+/g, ' ');
}

/** 한국어가 아닌 문장인지. 영어 낱말이 4개 이상이고 한글이 영어 글자의 1/5보다 적으면 그렇다. */
function foreign(sentence, minWords = 4) {
  const words = sentence.match(LATIN_WORD) || [];
  if (words.length < minWords) return false;
  const latin = words.join('').length;
  const hangul = (sentence.match(HANGUL) || []).length;
  return hangul * 5 < latin;
}

/** 글에서 한국어가 아닌 줄을 원문 그대로 돌려준다. */
function foreignLines(text) {
  const out = [];
  for (const line of prose(text).split('\n')) {
    const clean = line.replace(/^[\s>*#|+-]*(\d+\.)?\s*/, '').trim();
    if (clean && foreign(clean)) out.push(clean);
  }
  return out;
}

/** 대화 기록에서 마지막 사용자 입력 뒤에 보낸 글을 모은다. */
function turnText(transcriptPath) {
  let lines;
  try { lines = fs.readFileSync(transcriptPath, 'utf8').split('\n'); } catch { return []; }
  const entries = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    try { entries.push(JSON.parse(line)); } catch {}
  }
  const isUserInput = e => {
    if (e.type !== 'user' || e.isMeta || e.isCompactSummary) return false;
    const c = e.message && e.message.content;
    if (typeof c === 'string') return true;
    return Array.isArray(c) && c.some(b => b.type === 'text') && !c.some(b => b.type === 'tool_result');
  };
  let start = 0;
  entries.forEach((e, i) => { if (isUserInput(e)) start = i + 1; });
  const texts = [];
  for (const e of entries.slice(start)) {
    if (e.type !== 'assistant' || !e.message || !Array.isArray(e.message.content)) continue;
    for (const b of e.message.content) if (b.type === 'text' && b.text) texts.push(b.text);
  }
  return texts;
}

function onStop(input) {
  if (input.stop_hook_active) return null;
  const texts = turnText(input.transcript_path);
  if (input.last_assistant_message && !texts.includes(input.last_assistant_message)) texts.push(input.last_assistant_message);
  const found = [...new Set(texts.flatMap(foreignLines))];
  if (!found.length) return null;
  return {
    decision: 'block',
    reason: '대화 언어는 한국어입니다. 이번 답변에 한국어가 아닌 문장이 있습니다. ' +
      '아래 문장만 한국어로 다시 써서 짧게 덧붙이세요. 나머지 답변은 반복하지 마세요.\n' +
      found.map(s => '- ' + s).join('\n')
  };
}

// 도구별로 사용자에게 보이는 필드.
const VISIBLE = {
  Bash: i => [i.description],
  PowerShell: i => [i.description],
  SendUserFile: i => [i.caption],
  mcp__ccd_turn__update_plan: i => [i.intro, ...(i.items || []).map(x => x && x.content)],
  mcp__ccd_turn__wrap_up: i => [i.recap, i.ask, ...(i.actions || []).map(x => x && x.label)],
};

function onTool(input) {
  const pick = VISIBLE[input.tool_name];
  if (!pick) return null;
  const bad = pick(input.tool_input || {}).filter(s => typeof s === 'string' && foreign(prose(s), 3));
  if (!bad.length) return null;
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: '대화 언어는 한국어입니다. 사용자에게 보이는 다음 문구를 한국어로 바꿔 다시 호출하세요: ' + bad.join(' / ')
    }
  };
}

function main() {
  const mode = process.argv[2];
  let raw = '';
  process.stdin.on('data', d => { raw += d; });
  process.stdin.on('end', () => {
    try {
      if (!wantsKorean()) return;
      const input = JSON.parse(raw || '{}');
      const out = mode === 'stop' ? onStop(input) : mode === 'tool' ? onTool(input) : null;
      if (out) process.stdout.write(JSON.stringify(out));
    } catch {
      // 검사기가 고장 나도 작업을 막지 않는다.
    }
  });
}

if (require.main === module) main();
module.exports = {wantsKorean, prose, foreign, foreignLines, turnText, onStop, onTool};
