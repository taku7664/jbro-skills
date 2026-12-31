'use strict';

// jbro-code-manager의 도구와 시험은 Python이다. 여기서는 그 시험을 실행하고, 자동 검사에 연결한 모습만 직접 본다.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFile, execFileSync} = require('node:child_process');
const {workspace, input, decision} = require('./guard-lab');
const tool = path.join(__dirname, '../skills/jbro-code-manager/scripts');
const tests = path.join(__dirname, 'code_manager');
const python = process.platform === 'win32' ? 'python' : 'python3';

for (const name of ['test_code_manager.py', 'test_checkers.py'])
  test('Python 시험 ' + name, {concurrency:true}, (t, done) => {
    execFile(python, ['-m', 'unittest', 'discover', '-s', tests, '-p', name], {encoding:'utf8',windowsHide:true}, (error, out, err) => {
      try { assert.ok(!error, err); assert.match(err, /Ran [1-9]\d* tests/); done(); } catch (wrong) { done(wrong); }
    });
  });

test('문서대로 연결하면 AI가 검사를 부르지 않아도 어긋난 채로 작업을 끝내지 못한다', t => {
  const shop = JSON.parse(execFileSync(python, ['-B', '-c', 'import json, shops; print(json.dumps(shops.GODOT))'], {cwd:tests,encoding:'utf8',windowsHide:true}));
  const words = fs.readFileSync(path.join(tool, '../references/enforce.md'), 'utf8'), probe = words.match(/```js\n([\s\S]*?)```/)[1];
  const files = {...shop, 'tools/code-manager.probe.cjs':probe};
  for (const dir of ['scripts', 'scripts/checkers', 'templates']) for (const one of fs.readdirSync(path.join(tool, '..', dir), {withFileTypes:true}).filter(one => one.isFile()))
    files[`tools/code-manager/${dir}/${one.name}`] = fs.readFileSync(path.join(tool, '..', dir, one.name), 'utf8');
  const box = workspace(t, files), settings = {codex:'.codex/hooks.json',claude:'.claude/settings.json'};
  const checks = [{id:'code-manager',environment:'pc',runner:'probe',file:'tools/code-manager.probe.cjs',inputs:['game','code-manager.json','GUIDE.md','tools/code-manager']}];
  const app = box.install(input(...Object.keys(settings).map(host => ({id:host,kind:'agent',host,source:decision,automation:{checks}}))));
  for (const [host, file] of Object.entries(settings)) {
    const hooks = JSON.parse(fs.readFileSync(path.join(box.root, file), 'utf8')).hooks, book = path.join(box.root, 'game/stock/book.gd');
    const fire = (event, more = {}) => {
      const ran = box.spawn(hooks[event].flatMap(one => one.hooks)[0].command, [], {shell:true,input:JSON.stringify({hook_event_name:event,cwd:box.root,session_id:host,...more})});
      assert.equal(ran.status, 0, ran.stderr);
      return JSON.parse(ran.stdout);
    };
    const edit = text => {
      const call = {tool_name:'Edit',tool_input:{file_path:'game/stock/book.gd'}};
      fire('PreToolUse', call);
      fs.writeFileSync(book, text);
      fire('PostToolUse', call);
    };
    edit(shop['game/stock/book.gd'] + `\n## @var diary: ${host}의 기록\nvar diary: Diary\n`);
    assert.equal(fire('Stop').decision, 'block', host + '에서 적지 않은 연결');
    edit(shop['game/stock/book.gd'] + `\n## @var pages: ${host}가 매긴 쪽수\nvar pages := 0\n`);
    const ended = fire('Stop');
    assert.notEqual(ended.decision, 'block');
    assert.match(ended.systemMessage, /passed/);
  }
  box.restore(app);
  assert.deepEqual(Object.values(settings).filter(file => fs.existsSync(path.join(box.root, file))), []);
});
