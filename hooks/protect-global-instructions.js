const fs = require('node:fs');
const path = require('node:path');

function normalize(value) {
  return value.replace(/\\/g, '/').toLowerCase();
}

function pathApi(value) {
  return /^[a-z]:[\\/]/i.test(value) ? path.win32 : path;
}

function protectedPaths(env = process.env) {
  const home = env.USERPROFILE || env.HOME;
  const root = env.CODEX_HOME || (home && pathApi(home).join(home, '.codex'));
  return root ? [normalize(pathApi(root).join(root, 'AGENTS.md'))] : [];
}

function mentionsProtectedFile(input, cwd, paths) {
  const strings = [];
  function collect(value) {
    if (typeof value === 'string') strings.push(value);
    else if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === 'object') Object.values(value).forEach(collect);
  }
  collect(input);
  const body = strings.join('\n');
  const normalized = normalize(body);
  if (paths.some((file) => normalized.includes(file))) return true;
  if (!/agents\.md/i.test(body)) return false;
  if (/(?:\.codex|CODEX_HOME|USERPROFILE|\$HOME|~)[\\/]?[^\r\n]*agents\.md/i.test(body)) return true;
  return paths.some((file) => normalize(pathApi(cwd || '').resolve(cwd || '.', 'AGENTS.md')) === file);
}

function isPlainRead(command) {
  if (/[;\r\n|&><`]|\$\(/.test(command)) return false;
  return /^\s*(?:Get-Content|Get-Item|Test-Path|Select-String|rg|cat|type)\b/i.test(command);
}

function decide(event, env = process.env) {
  const paths = protectedPaths(env);
  if (!paths.length || !mentionsProtectedFile(event.tool_input, event.cwd, paths)) return null;
  const tool = event.tool_name;
  const command = event.tool_input?.command;
  if (tool === 'Bash' && typeof command === 'string' && isPlainRead(command)) return null;
  if (/^mcp__.*(?:read_file|get_file_info)$/.test(tool)) return null;
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: '전역 AGENTS.md는 에이전트 도구에서 직접 수정할 수 없습니다. 변경안을 보여 준 뒤 사용자가 직접 적용하거나 이 보호 훅의 활성 상태를 명시적으로 변경해야 합니다.'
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
