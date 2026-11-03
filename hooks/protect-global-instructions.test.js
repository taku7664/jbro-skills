const assert = require('node:assert/strict');
const test = require('node:test');
const { decide } = require('./protect-global-instructions');

const env = { USERPROFILE: 'C:\\Users\\Example' };
const globalFile = 'C:\\Users\\Example\\.codex\\AGENTS.md';
const base = { cwd: 'C:\\work\\project' };

test('blocks a direct global instruction patch', () => {
  const event = { ...base, tool_name: 'apply_patch', tool_input: { command: `*** Update File: ${globalFile}` } };
  assert.equal(decide(event, env).hookSpecificOutput.permissionDecision, 'deny');
});

test('blocks shell writes and compound read-then-write commands', () => {
  for (const command of [
    `Set-Content '${globalFile}' -Value changed`,
    `Get-Content '${globalFile}'; Set-Content '${globalFile}' -Value changed`,
    `Get-Content '${globalFile}' | Set-Content '${globalFile}'`,
    `Set-Content '$env:USERPROFILE\\.codex\\AGENTS.md' -Value changed`
  ]) {
    assert.equal(decide({ ...base, tool_name: 'Bash', tool_input: { command } }, env)?.hookSpecificOutput.permissionDecision, 'deny');
  }
});

test('allows a simple read and unrelated project edits', () => {
  assert.equal(decide({ ...base, tool_name: 'Bash', tool_input: { command: `Get-Content '${globalFile}'` } }, env), null);
  assert.equal(decide({ ...base, tool_name: 'apply_patch', tool_input: { command: '*** Update File: C:\\work\\project\\AGENTS.md' } }, env), null);
});

test('blocks relative AGENTS.md edits from the global config directory', () => {
  const event = { cwd: 'C:\\Users\\Example\\.codex', tool_name: 'apply_patch', tool_input: { command: '*** Update File: AGENTS.md' } };
  assert.equal(decide(event, env)?.hookSpecificOutput.permissionDecision, 'deny');
});
