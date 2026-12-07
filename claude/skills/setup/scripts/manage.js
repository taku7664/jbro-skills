'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {createHash, randomUUID} = require('node:crypto');
const templates = path.resolve(__dirname, '../../../templates');
const claude = fs.existsSync(path.join(templates, 'CLAUDE.md'));
if (claude === fs.existsSync(path.join(templates, 'AGENTS.md')))
  throw Error('배포본의 전역 지침 대상이 불명확합니다.');
const file = claude ? 'CLAUDE.md' : 'AGENTS.md';
const keys = ['workflow', 'security', 'briefing', 'mistakes'];
const hash = value => createHash('sha256').update(value).digest('hex');
const end = '<!-- jbro-harness:end -->';
function moduleText(key, dir = templates, target = file) {
  const read = name => fs.readFileSync(path.join(dir, name), 'utf8').trim().replace(/\r\n/g, '\n');
  if (key === 'workflow') return read(target);
  if (key === 'mistakes') return read('mistakes.md') + '\n\n~~~markdown\n' + read('MISTAKES.template.md') + '\n~~~';
  return read(key + '.md');
}

function split(source) {
  const count = (source.match(/<!--\s*jbro-harness:/gi) || []).length;
  if (!count) return {before: source, after: '', active: [], old: ''};
  const match = /<!-- jbro-harness:start ([a-z,]+) ([01]) ([a-f0-9]{64}) -->\r?\n([\s\S]*?)<!-- jbro-harness:end -->/.exec(source);
  if (count !== 2 || !match) throw Error('관리 표시가 손상되었거나 중복됐습니다.');
  const [raw, names, pad, digest, body] = match;
  const active = names.split(',');
  if (active.some(key => !keys.includes(key)) || hash(names + pad + body) !== digest)
    throw Error('관리 구간이 수정됐습니다. 원문을 보존하고 차이를 검토하세요.');
  const prefix = source.slice(0, match.index);
  const before = pad === '1' ? prefix.replace(/\r?\n$/, '') : prefix;
  const after = source.slice(match.index + raw.length);
  return {before, after, active, body, old: prefix.slice(before.length) + raw};
}

// 기존 관리 구간은 항목별 표식 없이 제목과 빈 줄로 구분돼 있다.
function existingModules(body, active) {
  const headings = ['기본 지침', '보안 원칙', 'W2HOR 결과 브리핑', '오류 기록과 지침 개선'];
  const sections = body.replace(/\r?\n$/, '').split(/\r?\n\r?\n(?=## (?:기본 지침|보안 원칙|W2HOR 결과 브리핑|오류 기록과 지침 개선)\r?\n)/);
  if (sections.length !== active.length || new Set(active).size !== active.length ||
      sections.some((part, i) => part.split(/\r?\n/, 1)[0] !== '## ' + headings[keys.indexOf(active[i])]))
    throw Error('기존 항목의 경계를 확인할 수 없습니다. 원문과 백업을 비교하세요.');
  return new Map(active.map((key, i) => [key, sections[i]]));
}

function plan(source, action, args) {
  const {before, after, active, body: previous, old} = split(source);
  if (action === 'status' && !args.length) return {active};
  if (!['set', 'enable', 'disable', 'update', 'remove'].includes(action)) throw Error('알 수 없는 작업입니다.');
  const selecting = ['set', 'enable', 'disable'].includes(action);
  if ((selecting && !args.length) || (action === 'remove' && args.length) ||
      args.some(key => !keys.includes(key) || (action === 'update' && !active.includes(key))))
    throw Error('항목을 확인하세요. ' + keys.join(', '));
  const selected = new Set(action === 'set' || action === 'remove' ? [] : active);
  for (const key of args) action === 'disable' ? selected.delete(key) : selected.add(key);
  const next = keys.filter(key => selected.has(key));
  const nl = (previous || source).includes('\r\n') ? '\r\n' : '\n';
  const pad = before && before !== '\uFEFF' && !before.endsWith('\n') ? '1' : '0';
  const names = next.join(',');
  const retained = active.length && next.length && !(action === 'update' && !args.length)
    ? existingModules(previous, active) : new Map();
  const body = next.map(key => {
    if (retained.has(key) && !(action === 'update' && args.includes(key))) return retained.get(key);
    return moduleText(key).replaceAll('\n', nl);
  }).join(nl + nl) + nl;
  const block = next.length ? (pad === '1' ? nl : '') + '<!-- jbro-harness:start ' +
    names + ' ' + pad + ' ' + hash(names + pad + body) + ' -->' + nl + body + end : '';
  return {active, next, old, block, output: before + block + after};
}

function current(target) {
  const stat = fs.lstatSync(target, {throwIfNoEntry: false});
  if (!stat) return null;
  if (!stat.isFile() || stat.nlink !== 1) throw Error('연결 파일이나 일반 파일이 아닌 대상은 수정하지 않습니다.');
  const data = fs.readFileSync(target);
  const text = data.toString('utf8');
  if (text.includes('\0') || !Buffer.from(text).equals(data)) throw Error('UTF-8 파일만 지원합니다.');
  return text;
}

function run(argv) {
  const dir = claude ? process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')
    : process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  if (!path.isAbsolute(dir)) throw Error('전역 경로는 절대 경로여야 합니다.');
  const target = path.join(dir, file);
  const [action = 'status', ...args] = argv;
  const apply = args.indexOf('--apply');
  if (apply >= 0 && (apply !== args.length - 2 || action === 'status')) throw Error('적용 인자가 잘못됐습니다.');
  const source = current(target);
  const result = plan(source ?? '', action, apply < 0 ? args : args.slice(0, apply));
  const {active, next, old, block, output} = result;
  if (!next) return {target, active, exists: source !== null};
  const digest = hash(JSON.stringify([target, source, output]));
  if (apply >= 0 && digest !== args.at(-1)) throw Error('미리보기와 대상이 달라졌습니다. 다시 확인하세요.');
  if (old === block) return {target, active, changed: false};
  if (apply < 0) return {target, active, next, old, block, digest};
  const tmp = target + '.' + randomUUID() + '.tmp';
  const backup = source === null ? null : target + '.' + randomUUID() + '.bak';
  if (current(target) !== source) throw Error('대상이 변경됐습니다.');
  if (backup) fs.writeFileSync(backup, source, {flag: 'wx', mode: 0o600});
  fs.writeFileSync(tmp, output, {flag: 'wx', mode: 0o600});
  try {
    if (current(target) !== source) throw Error('대상이 변경됐습니다.');
    if (source === null) fs.linkSync(tmp, target);
    else fs.renameSync(tmp, target);
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
  if (current(target) !== output) throw Error('적용 후 원문 대조에 실패했습니다.');
  return {target, active: next, changed: true, backup};
}

if (require.main === module) {
  try { console.log(JSON.stringify(run(process.argv.slice(2)), null, 2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = {plan, moduleText, split, existingModules};
