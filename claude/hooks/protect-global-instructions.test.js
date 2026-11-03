const assert = require('node:assert/strict');
const test = require('node:test');
const { decide } = require('./protect-global-instructions');

const env = { USERPROFILE: 'C:\\Users\\Example' };
const globalFile = 'C:\\Users\\Example\\.claude\\CLAUDE.md';
const base = { cwd: 'C:\\work\\project' };
const denied = (event, e = env) => decide(event, e)?.hookSpecificOutput.permissionDecision === 'deny';

test('blocks file tools that target the global instructions', () => {
  for (const tool_name of ['Edit', 'Write', 'MultiEdit']) {
    assert.ok(denied({ ...base, tool_name, tool_input: { file_path: globalFile } }), tool_name);
  }
  assert.ok(denied({ ...base, tool_name: 'Edit', tool_input: { file_path: 'c:/users/example/.claude/claude.md' } }));
});

test('blocks shell writes and compound read-then-write commands', () => {
  for (const [tool_name, command] of [
    ['PowerShell', `Set-Content '${globalFile}' -Value changed`],
    ['PowerShell', `Get-Content '${globalFile}'; Set-Content '${globalFile}' -Value changed`],
    ['PowerShell', 'Set-Content "$env:USERPROFILE\\.claude\\CLAUDE.md" -Value changed'],
    ['Bash', 'echo rule >> ~/.claude/CLAUDE.md'],
    ['Bash', 'sed -i s/a/b/ "$HOME/.claude/CLAUDE.md"'],
    ['Bash', 'cp draft.md /c/Users/Example/.claude/CLAUDE.md'],
    ['Bash', 'cat ~/.claude/CLAUDE.md | tee ~/.claude/CLAUDE.md']
  ]) {
    assert.ok(denied({ ...base, tool_name, tool_input: { command } }), command);
  }
});

test('allows simple reads, project instructions, and files that only mention the path', () => {
  assert.equal(decide({ ...base, tool_name: 'Bash', tool_input: { command: 'cat ~/.claude/CLAUDE.md' } }, env), null);
  assert.equal(decide({ ...base, tool_name: 'PowerShell', tool_input: { command: `Get-Content '${globalFile}'` } }, env), null);
  assert.equal(decide({ ...base, tool_name: 'Edit', tool_input: { file_path: 'C:\\work\\project\\CLAUDE.md' } }, env), null);
  assert.equal(decide({ ...base, tool_name: 'Edit', tool_input: { file_path: 'C:\\work\\project\\.claude\\CLAUDE.md' } }, env), null);
  assert.equal(decide({ ...base, tool_name: 'Write', tool_input: { file_path: 'C:\\work\\project\\README.md', content: `Protects ${globalFile} and ~/.claude/CLAUDE.md` } }, env), null);
  assert.equal(decide({ ...base, tool_name: 'Bash', tool_input: { command: 'git add CLAUDE.md .claude/settings.json' } }, env), null);
});

test('blocks relative edits from the global config directory', () => {
  const event = { cwd: 'C:\\Users\\Example\\.claude', tool_name: 'Bash', tool_input: { command: 'echo rule >> CLAUDE.md' } };
  assert.ok(denied(event));
});

test('follows CLAUDE_CONFIG_DIR', () => {
  const custom = { USERPROFILE: 'C:\\Users\\Example', CLAUDE_CONFIG_DIR: 'D:\\claude-config' };
  assert.ok(denied({ ...base, tool_name: 'Write', tool_input: { file_path: 'D:\\claude-config\\CLAUDE.md' } }, custom));
  assert.equal(decide({ ...base, tool_name: 'Write', tool_input: { file_path: globalFile } }, custom), null);
});

test('checks MCP inputs and lets MCP reads through', () => {
  assert.ok(denied({ ...base, tool_name: 'mcp__fs__write_file', tool_input: { path: globalFile, content: 'x' } }));
  assert.equal(decide({ ...base, tool_name: 'mcp__fs__read_file', tool_input: { path: globalFile } }, env), null);
});
