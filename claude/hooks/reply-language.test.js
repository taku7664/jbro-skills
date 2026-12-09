'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const h = require('./reply-language.js');

const ENGLISH = "The rule now in the guideline says to turn Auto-fix on right after opening a PR, so I'll apply it to this PR too.";

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'reply-lang-')); }
function transcript(dir, entries) {
  const p = path.join(dir, 't.jsonl');
  fs.writeFileSync(p, entries.map(e => JSON.stringify(e)).join('\n') + '\n');
  return p;
}
const user = text => ({type: 'user', message: {role: 'user', content: text}});
const say = text => ({type: 'assistant', message: {role: 'assistant', content: [{type: 'text', text}]}});
const toolResult = () => ({type: 'user', message: {role: 'user', content: [{type: 'tool_result', content: 'ok'}]}});

test('영어 문장만 골라내고 기술 용어가 섞인 한국어는 통과시킨다', () => {
  const text = [
    '지침에 추가했고 main에 병합까지 끝냈습니다.',
    '`gh pr merge --merge --match-head-commit <SHA>`로 병합하고 브랜치는 지우지 않습니다.',
    'Claude 앱에서 PR을 올리면 바로 그 PR의 CI 오토픽스(Auto-fix)를 켭니다.',
    '| studio | 125 통과 · 0 실패 · 0 건너뜀 |',
    ENGLISH,
    '```bash\ngit push origin main --force-with-lease to the remote branch\n```',
    '[How Claude responds to PR activity](https://code.claude.com/docs/en/claude-code-on-the-web)를 근거로 했습니다.',
  ].join('\n');
  assert.deepStrictEqual(h.foreignLines(text), [ENGLISH]);
});

test('Stop: 마지막 사용자 입력 뒤의 글만 보고, 영어 문장만 다시 쓰게 한다', () => {
  const dir = tmp();
  const p = transcript(dir, [
    user('이전 질문'), say('This older English answer belongs to a previous turn entirely.'),
    user('지침 추가해줘'), say(ENGLISH), toolResult(), say('지침에 추가했습니다.'),
  ]);
  const out = h.onStop({transcript_path: p, stop_hook_active: false});
  assert.strictEqual(out.decision, 'block');
  assert.match(out.reason, /Auto-fix on right after/);
  assert.doesNotMatch(out.reason, /older English/);
  assert.match(out.reason, /나머지 답변은 반복하지 마세요/);
});

test('Stop: 한국어 답변이나 두 번째 정지는 막지 않는다', () => {
  const dir = tmp();
  const ko = transcript(dir, [user('질문'), say('네, 됩니다. Stop 훅으로 만들 수 있습니다.')]);
  assert.strictEqual(h.onStop({transcript_path: ko}), null);
  const en = transcript(dir, [user('질문'), say(ENGLISH)]);
  assert.strictEqual(h.onStop({transcript_path: en, stop_hook_active: true}), null);
});

test('PreToolUse: 보이는 설명이 영어면 거부하고 한국어면 통과한다', () => {
  const deny = h.onTool({tool_name: 'Bash', tool_input: {command: 'ls', description: 'List files in the current directory'}});
  assert.strictEqual(deny.hookSpecificOutput.permissionDecision, 'deny');
  assert.strictEqual(h.onTool({tool_name: 'Bash', tool_input: {command: 'ls', description: '현재 폴더의 파일 목록 확인'}}), null);
  assert.strictEqual(h.onTool({tool_name: 'Write', tool_input: {content: ENGLISH}}), null);
  const plan = h.onTool({tool_name: 'mcp__ccd_turn__update_plan', tool_input: {intro: '훅을 만들겠습니다.', items: [{content: 'Write the hook script file'}]}});
  assert.strictEqual(plan.hookSpecificOutput.permissionDecision, 'deny');
});

test('대화 언어 설정이 한국어일 때만 켜진다', () => {
  const on = tmp(), off = tmp(), none = tmp();
  fs.writeFileSync(path.join(on, 'CLAUDE.md'), '## 사용자 설정\n\n- **대화 언어:** 한국어\n');
  fs.writeFileSync(path.join(off, 'CLAUDE.md'), '- **대화 언어:** English\n');
  assert.strictEqual(h.wantsKorean(on), true);
  assert.strictEqual(h.wantsKorean(off), false);
  assert.strictEqual(h.wantsKorean(none), false);
});

test('명령으로 실행하면 설정이 없을 때 아무것도 출력하지 않는다', () => {
  const dir = tmp();
  const p = transcript(dir, [user('질문'), say(ENGLISH)]);
  const run = home => execFileSync(process.execPath, [path.join(__dirname, 'reply-language.js'), 'stop'], {
    input: JSON.stringify({transcript_path: p}), env: {...process.env, CLAUDE_CONFIG_DIR: home}}).toString();
  assert.strictEqual(run(dir), '');
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '- **대화 언어:** 한국어\n');
  assert.strictEqual(JSON.parse(run(dir)).decision, 'block');
});
