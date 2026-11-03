const fs = require('node:fs');
const path = require('node:path');

const FILE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);

function normalize(value) {
  return value.replace(/\\/g, '/').toLowerCase();
}

function pathApi(value) {
  return /^[a-z]:[\\/]/i.test(value) ? path.win32 : path;
}

// Git Bash writes C:\Users as /c/Users, so both spellings are compared.
function spellings(file) {
  const match = file.match(/^([a-z]):(\/.*)$/);
  return match ? [file, `/${match[1]}${match[2]}`] : [file];
}

function protectedPaths(env = process.env) {
  const home = env.USERPROFILE || env.HOME;
  const root = env.CLAUDE_CONFIG_DIR || (home && pathApi(home).join(home, '.claude'));
  return root ? spellings(normalize(pathApi(root).join(root, 'CLAUDE.md'))) : [];
}

function strings(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((item) => strings(item, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((item) => strings(item, out));
  return out;
}

// File tools are judged by their target only, so writing a file that merely mentions the path is not blocked.
function targetText(tool, input) {
  if (FILE_TOOLS.has(tool)) return [input?.file_path, input?.notebook_path].filter((v) => typeof v === 'string').join('\n');
  if (SHELL_TOOLS.has(tool)) return typeof input?.command === 'string' ? input.command : '';
  return strings(input).join('\n');
}

function mentionsProtectedFile(body, cwd, paths) {
  const normalized = normalize(body);
  if (paths.some((file) => normalized.includes(file))) return true;
  if (!/claude\.md/i.test(body)) return false;
  if (/(?:~|\$HOME|\$\{HOME\}|\$env:USERPROFILE|%USERPROFILE%)[\\/]\.claude[\\/]claude\.md/i.test(body)) return true;
  if (/\$\{?(?:env:)?CLAUDE_CONFIG_DIR\}?%?[\\/]claude\.md/i.test(body)) return true;
  if (!cwd) return false;
  const local = normalize(pathApi(cwd).resolve(cwd, 'CLAUDE.md'));
  return paths.includes(local) && /(?:^|[\s'"=>])(?:\.[\\/])?claude\.md\b/i.test(body);
}

function isPlainRead(command) {
  if (/[;\r\n|&><`]|\$\(/.test(command)) return false;
  return /^\s*(?:Get-Content|Get-Item|Test-Path|Select-String|rg|grep|cat|head|tail|type|less)\b/i.test(command);
}

function decide(event, env = process.env) {
  const paths = protectedPaths(env);
  const tool = event.tool_name;
  const body = targetText(tool, event.tool_input);
  if (!paths.length || !body || !mentionsProtectedFile(body, event.cwd, paths)) return null;
  if (SHELL_TOOLS.has(tool) && isPlainRead(body)) return null;
  if (/^mcp__.*(?:read_file|get_file_info)$/.test(tool)) return null;
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: '전역 CLAUDE.md는 에이전트 도구에서 직접 수정할 수 없습니다. 변경안을 보여 준 뒤 사용자가 직접 적용하거나 이 보호 훅의 활성 상태를 명시적으로 변경해야 합니다.'
    }
  };
}

if (require.main === module) {
  try {
    const event = JSON.parse(fs.readFileSync(0, 'utf8'));
    const result = decide(event);
    if (result) process.stdout.write(JSON.stringify(result));
  } catch (error) {
    process.stderr.write(`Instruction guard could not inspect the tool call: ${error.message}\n`);
    process.exitCode = 2;
  }
}

module.exports = { decide };
