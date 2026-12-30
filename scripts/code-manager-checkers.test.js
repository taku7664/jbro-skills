'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {godot, csharp, mixed, lines, shop} = require('./code-manager-fixture');
const tool = path.join(__dirname, '../skills/jbro-code-manager/scripts');
const {load, portable} = require(tool + '/project');
const {check, coverage} = require(tool + '/check');
const {render} = require(tool + '/wiki');
const {languageOf, split} = require(tool + '/languages');
const {checkerOf} = require(tool + '/checkers');

const codes = root => check(load(root)).map(one => one.code + ' ' + one.key.slice(one.code.length + 1));
// 검사기가 찾은 선언. 헤더가 꼭 있어야 하는 것은 앞에 !를 붙인다.
const found = (file, ...text) => {
  const lang = languageOf(file), words = lines(...text);
  return checkerOf(lang.id).find({...split(words, lang), text:words, file, lang}).items.map(one => (one.needs ? '!' : '') + one.kinds[0] + ' ' + (one.owner ? one.owner + '.' : '') + one.name);
};
// 헤더를 하나씩 지우면 그 이름으로 걸리고, 되돌리면 조용한지 본다. 지울 헤더는 언어의 주석 한 줄이다.
const dropEach = (t, files, isMine) => {
  assert.deepEqual(codes(shop(t, files)), []);
  let count = 0;
  for (const [file, text] of Object.entries(files)) {
    if (!isMine.test(file)) continue;
    const rows = text.split('\n');
    rows.forEach((row, i) => {
      const head = row.match(/@(class|func|var|event) ([^:\s]+):/);
      if (!head) return;
      count++;
      const lost = codes(shop(t, files, {[file]:rows.filter((_, at) => at !== i).join('\n')})), name = head[2].replace(/<.*/, '').split(/\.|::/).at(-1);
      assert.ok(lost.some(one => one.startsWith(`absent ${file}:`) && new RegExp(`[:.]${name}$`).test(one)), `${file} ${row}\n${lost.join('\n')}`);
    });
  }
  return count;
};

test('검사기를 켜고 꺼도 구조도와 위키와 json이 같다', t => {
  for (const files of [godot, csharp, mixed]) {
    const project = load(shop(t, files)), before = JSON.stringify(portable(project)), off = render(project, check(project, {checkers:() => null}));
    assert.equal(render(project, check(project)), off);
    assert.equal(JSON.stringify(portable(project)), before);
  }
});

const PYTHON = {
  'code-manager.json':JSON.stringify({roots:['src']}),
  'src/_module.md':lines('@module 가게: 판다','하지 않는 일: 만들지 않는다'),
  'src/till.py':lines('# @file till.py: 값 받기','import enum','','','# @var WIDE: 너비','WIDE = 1','','','# @class Till: 계산대','class Till:','    # @var room: 칸 수','    room = 3','','    def __init__(self):','        # @var total: 받은 돈','        self.total = 0','        self._book = None','        book = 1','','    # @func pay: 값을 받는다','    @staticmethod','    def pay(book,','            given=(1, 2)):','        def inner():','            return book','        return inner()','','    # @func change: 거스름돈','    @property','    def change(self):','        return 0','','    @change.setter','    def change(self, given):','        self.total = given','','    # @class Row: 한 줄','    class Row:','        """설명 문자열만 있다."""','','','# @class Color: 색','class Color(enum.Enum):','    RED = 1','','','class _Hidden:','    total = 0','','    def pay(self):','        pass','','','# @func make: 만든다','async def make():','    return Till()','','','if __name__ == "__main__":','    result = make()'),
};

test('파이썬에서 헤더를 하나씩 지우면 그 이름으로 걸린다', t => {
  assert.equal(dropEach(t, PYTHON, /\.py$/), 9);
  dropEach(t, mixed, /\.py$/);
});

test('파이썬의 안쪽 것과 함수 안의 것은 헤더가 없어도 된다', () => {
  assert.deepEqual(found('a.py', 'WIDE = 1; INTO = 2', 'def f(a): b = a; c = b', 'while x: i = 1; n.append(i)', 'a, *b = c', '(d, [e]) = c = 3', 'g: int', 'h: int = 3', 'n += 1', 'n[0] = 1', 'n.x = 2'),
    ['!var WIDE','!var INTO','!func f','!var i','!var a','!var b','!var d','!var e','!var c','!var g','!var h']);
  assert.deepEqual(found('a.py', '__all__ = ["a", "B"]', 'a = 1', 'c = 2', 'class B:', '    x = 1', 'class C: pass'), ['var __all__','!var a','var c','!class B','!var B.x','class C']);
  assert.deepEqual(found('a.py', 'sw = lambda x, f=2: x', 'match = 1', 'match x:', '    case [y, z]:', '        k = 1', 'x = """', 'def fake(): pass', '""".strip()', 'def test_a(): pass', 'def g() -> "X": pass'),
    ['!var sw','!var match','!var k','!var x','func test_a','!func g']);
  assert.deepEqual(found('a.py', 'class A(B):', '    @override', '    def run(self): pass', '    def __len__(self): return 1', '    def on(self):', '        self.a, self.b = 1, 2', '        self.a.c = 3', '        self.d[0] = 3', '        self.e += 1', '        self._f = 1'),
    ['!class A','func A.run','func A.__len__','!func A.on','!var A.a','!var A.b','var A._f']);
});

test('문법이 깨진 파이썬 파일은 못 읽었다고 알린다', t => {
  for (const [text, why] of [['def f(:\n    pass', /닫히지/], ['x = (1,', /닫히지/], ['class A\n    pass', /콜론/], ['def f():\npass', /들여 쓴 내용이 없다/], ['def f():\n        a\n    b', /들여쓰기/], ['  a = 1', /들여쓰기/], ['a = "글', /문자열/], ['a = """글', /문자열/], ['x = [1)', /괄호/]])
    assert.throws(() => found('a.py', text), why, text);
  const lost = codes(shop(t, PYTHON, {'src/till.py':text => text.replace('def change(self):', 'def change(self:')}));
  assert.deepEqual(lost, ['unread src/till.py']);
});
