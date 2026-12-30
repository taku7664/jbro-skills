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
  return checkerOf(lang.id).find({...split(words, lang, file), text:words, file, lang}).items.map(one => (one.needs ? '!' : '') + one.kinds[0] + ' ' + (one.owner ? one.owner + '.' : '') + one.name);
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

const SCRIPT = {
  'code-manager.json':JSON.stringify({roots:['src']}),
  'src/_module.md':lines('@module 가게: 판다','하지 않는 일: 만들지 않는다'),
  'src/till.ts':lines('// @file till.ts: 값 받기',"import {Book} from './book';",'','// @var WIDE: 너비','export const WIDE = 1,','  // @var DEEP: 깊이','  DEEP = 2;','','// @class Row: 한 줄','export interface Row {','  // @var id: 번호','  id: string','  // @func show: 보여 준다','  show(): { a: number }','}','','// @class Way: 방향',"export type Way = 'left' | 'right'",'','// @class Till: 계산대','@Shown({ a: 1 })','export class Till<T extends { a: number }> extends Desk<T> implements Row {','  // @var id: 번호',"  id = 'a'",'  // @var total: 받은 돈','  readonly total: Map<string, number> = new Map<string, number>()','  private book?: Book','  #count = 0','','  // @var name: 이름','  constructor(public name: string, private size = 1) { super(); }','','  // @func pay: 받는다','  async pay(book: Book, given = { a: 1 }): Promise<{ left: number }> {','    const inner = () => given;','    return { left: 0 };','  }','','  // @var left: 남은 돈','  get left(): number { return 0; }','','  override close() {}','}','','// @func make: 만든다','export default function make() {}','','function inner() {}','','// @func late: 나중에','const late = async () => {};','','export { late as later };'),
  'src/view.tsx':lines('// @file view.tsx: 화면','// @func View: 화면','export function View({ a }: Props) {',"  return <p title='a>b'>don't {a > 1 ? <b>it's</b> : <i/>} do {`it's ${a}`}</p>;",'}','','// @var pick: 고르기','export const pick = <T,>(one: T) => one;'),
  'src/old.js':lines('// @file old.js: 예전 방식','// @func add: 더한다','function add() {}','','module.exports = {','  add,','  // @func sub: 뺀다','  sub(a) { return a; },','  // @var ONE: 하나','  ONE: 1,','};','// @func more: 더','exports.more = function () {};'),
};

test('자바스크립트와 타입스크립트에서 헤더를 하나씩 지우면 그 이름으로 걸린다', t => {
  assert.equal(dropEach(t, SCRIPT, /\.(ts|tsx|js)$/), 20);
  dropEach(t, mixed, /\.js$/);
});

test('자바스크립트의 안 내보낸 것과 안쪽 것은 헤더가 없어도 된다', () => {
  assert.deepEqual(found('a.ts', 'function a() {}', 'export class B { private c = 1; #d = 2; override e() {} constructor() {} _f = 1; protected g = 1; static h() {} }', 'const i = 1;', 'export { b as c } from "./b";', 'export * from "./c";'),
    ['func a','!class B','var B.c','var B.#d','func B.e','var B._f','!var B.g','!func B.h','var i']);
  assert.deepEqual(found('a.js', 'export class A {', '  constructor() {', '    this.a = 1;', '    this._b = 2;', '    this.a.c = 3;', '    if (this.d === 4) {}', '    [].map(function () { this.e = 5; });', '  }', '  f = () => 1', '  static { this.g = 1; }', '}'), ['!class A','!var A.a','var A._b','!func A.f','!var A.g']);
  assert.deepEqual(found('a.js', '(function () { function a() {} })();', 'if (x) { var b = 1; }', 'foo(function c() {});', 'x = function d() {};'), []);
});

test('자바스크립트의 헷갈리는 글에서도 선언을 놓치거나 지어내지 않는다', () => {
  assert.deepEqual(found('a.ts', 'export const {a, b: {c}, ...d} = e, [f, , g = 1] = h;', "const i = /[\"'`/]/, j = `${k ? `}` : '{'}`", 'export { i as l }', 'export const m = n < 1 || o > 2, p = 3', 'export let q: Map<string, number>, r', 'export const s = (', '  t', ') => {}', 'export const u = v', '  ? 1', '  : 2', "const w = x === 'y'", 'export const z = 1'),
    ['!var a','!var c','!var d','!var f','!var g','!var i','var j','!var m','!var p','!var q','!var r','!func s','!var u','var w','!var z']);
  assert.deepEqual(found('a.ts', 'export function a(b: string): void', 'export function a(b: number): void', 'export function a(b: any) { return class C {} }', 'export abstract class D { abstract e(): void; f?: string; "g": 1; [h]: 2; get i() { return 1 } set i(j) {} }', 'export enum K { L = 1 }', 'export declare const M: { n: 1 }', 'export namespace O { export const p = 1; const q = 2 }', 'export interface R { new (a: 1): R; (b: 2): R; readonly s: 1, t(): void }'),
    ['!func a','!class D','!func D.e','!var D.f','!var D.i','!class K','!var M','!class O','!var O.p','var O.q','!class R','!var R.s','!func R.t']);
  assert.deepEqual(found('a.js', 'const a = 1, b = 2', 'exports.c = exports.d = void 0', 'exports.c = a', 'module.exports.e = class { f() {} }', 'exports.g = exports.h = /x/i', 'module.exports = Object.assign(x, {y: 1})'),
    ['!var a','var b','!class e','!func e.f','!var g','!var h']);
  assert.deepEqual(found('a.tsx', "export const A = () => <><B c={<d>e's</d>} /> f's {/* { */} </>", 'export const g = <T extends object>(h: T) => h', 'interface I { j: <T>(k: T) => void }', 'export const l = 1 < 2 ? 3 : 4'), ['!func A','!func g','class I','var I.j','!var l']);
});

test('괄호나 따옴표가 안 맞는 자바스크립트 파일은 못 읽었다고 알린다', () => {
  for (const text of ['export const a = {', 'export function a( {}', "const a = 'b", 'const a = `b', 'const a = `b${c', '/* a', 'const a = [1)', 'export const A = <p>{</p>'])
    assert.throws(() => found('a.jsx', text), /닫히지 않았다|짝이 맞는/, text);
});

const GODOT = {
  'code-manager.json':JSON.stringify({roots:['game']}),
  'game/_module.md':lines('@module 가게: 판다','하지 않는 일: 만들지 않는다'),
  'game/till.gd':lines('@tool','## @class Till: 계산대','class_name Till','extends Node','','## @event paid: 다 냈다','signal paid(change: int)','','## @var State: 상태','enum State { OPEN, CLOSED = 3 }','enum { LEFT, RIGHT }','','## @var WIDE: 너비','const WIDE := 3; const _DEEP = 2','','## @var room: 칸 수','@export_range(0, 10) var room: int = 3:','\tset(given):','\t\troom = given','','## @var bag: 가방','@export','var bag := {','\t"a": 1,','}','var _count = 0','','func _ready() -> void:','\tpass','','## @func pay: 받는다','@rpc("any_peer") static func pay(book: Book,','\t\tgiven := func(): return 1) -> int:','\tvar left = 1','\treturn left','','## @func shut: 닫는다','func shut(): room = 0; bag = {}','','## @class Row: 한 줄','class Row extends RefCounted:','\t## @var id: 번호','\tvar id = 0','','\tfunc _init(): pass','','\t## @func show: 보여 준다','\tfunc show():','\t\tpass'),
};

test('고도에서 헤더를 하나씩 지우면 그 이름으로 걸린다', t => {
  assert.equal(dropEach(t, GODOT, /\.gd$/), 11);
  dropEach(t, godot, /\.gd$/);
});

test('고도의 안쪽 것과 함수 안의 것은 헤더가 없어도 된다', () => {
  assert.deepEqual(found('a.gd', ...GODOT['game/till.gd'].split('\n')), ['!class Till','!event paid','!var State','var LEFT','var RIGHT','!var WIDE','var _DEEP','!var room','!var bag','var _count','func _ready','!func pay','!func shut','!class Row','!var Row.id','func Row._init','!func Row.show']);
  assert.deepEqual(found('a.gd', 'extends Node', '"""', 'var fake', '"""', 'class _A: var b = 1; var c = 2', 'class D:', '    class E:', '        var f', '    var g', '@abstract func h()', 'var i = """', 'func j(): pass', '"""', 'var k = 1 + \\', '  2', 'func test_l(): pass'),
    ['class _A','var _A.b','var _A.c','!class D','!class D.E','!var D.E.f','!var D.g','!func h','!var i','!var k','func test_l']);
});

test('문법이 깨진 고도 파일은 못 읽었다고 알린다', () => {
  for (const text of ['func a(:\n\tpass', 'var a = "b', 'class A\n\tvar b', 'total = 1', '\tvar a', 'func a\n\tpass', 'var', 'class A:\n\tvar b\n\t\tvar c = 1\n  var d'])
    assert.throws(() => found('a.gd', text), undefined, text);
});

const CSHARP = {
  'code-manager.json':JSON.stringify({roots:['Shop']}),
  'Shop/_module.md':lines('@module 가게: 판다','하지 않는 일: 만들지 않는다'),
  'Shop/Till.cs':lines('using System;','namespace Shop','{','    /// @class Way: 방향','    public enum Way { Left, Right }','','    /// @class Paid: 냈을 때 부르는 모양','    public delegate void Paid(int change);','','    /// @class IRow: 한 줄','    internal interface IRow','    {','        /// @var Id: 번호','        int Id { get; }','        /// @func Show: 보여 준다','        void Show();','    }','','    /// @class Till: 계산대','    [Serializable]','    public abstract class Till<T> : Desk, IRow where T : class','    {','        /// @var Room: 칸 수','        public const int Room = 1,','            /// @var Deep: 깊이','            Deep = 2;','        private int _count;','        int _left;','        /// @event Changed: 바뀌면 부른다','        public event Action<int, string> Changed;','        /// @var Id: 번호','        public int Id { get; private set; } = 3;','        /// @var Name: 이름','        protected string Name => $"{(Room > 1 ? "}" : "{")}";','','        public Till() { }','        ~Till() { }','        public override string ToString() => @"""{";','        void IRow.Show() { }','        public static bool operator ==(Till<T> a, Till<T> b) => true;','        public int this[int at] => at;','','        /// @func Pay: 받는다','        public Dictionary<string, List<int>> Pay<U>(U book, int given = 1) where U : T','        {','            int Inner() => 1;','            return null;','        }','','        /// @class Row: 안쪽 줄','        protected struct Row','        {','            /// @var Size: 크기','            public (int, int) Size;','        }','        class Hidden { public int Shown; }','    }','}'),
  'Shop/Till.More.cs':lines('namespace Shop;','// @class Till','partial class Till<T>','{','    // @func Shut: 닫는다','    public void Shut() { }','}','','// @class Book: 책','// @param Title: 제목','// @param Price: 값','public record Book(string Title, [property: Old] int Price = 1);'),
};

test('C#에서 헤더를 하나씩 지우면 그 이름으로 걸린다', t => {
  assert.equal(dropEach(t, CSHARP, /\.cs$/), 16);
  dropEach(t, csharp, /\.cs$/);
  assert.deepEqual(codes(shop(t, CSHARP, {'Shop/Till.More.cs':text => text.replace('// @param Title: 제목\n', '')})), ['absent Shop/Till.More.cs:Book.Title']);
  assert.ok(codes(shop(t, CSHARP, {'Shop/Till.More.cs':text => text.replace('// @class Till\n', '')})).includes('absent Shop/Till.More.cs:Till'), '나눠 적은 파일에도 이름은 적는다');
});

test('C#의 안쪽 것과 물려받은 것은 헤더가 없어도 된다', () => {
  assert.deepEqual(found('a.cs', ...CSHARP['Shop/Till.cs'].split('\n')).filter(one => one[0] !== '!'), ['var Till._count','var Till._left','func Till.ToString','func Till.Show','class Till.Hidden','var Till.Hidden.Shown']);
  assert.deepEqual(found('a.cs', 'using UnityEngine;', 'var x = 1;', 'if (x > 1) { Run(); }', 'public class A : MonoBehaviour { protected virtual void Awake() {} public void Run() {} }', 'file class B { public int C; }'), ['!class A','func A.Awake','!func A.Run','class B','var B.C']);
});

test('C#의 #if는 첫 갈래를 읽고 안 읽은 갈래를 알린다', t => {
  const file = 'Shop/Pay/Till.cs';
  assert.deepEqual(coverage(load(shop(t, csharp))).skipped, [{file, line:15, why:'#else 갈래'}]);
  assert.deepEqual(found('a.cs', '#if false // 끔', 'class A {', '#else', 'class B {', '#endif', '}', '#if X', 'class C {}', '#elif Y', 'class D {}', '#if Z', 'class E {}', '#else', 'class F {}', '#endif', '#endif'), ['!class B','!class C']);
});

test('괄호나 따옴표가 안 맞는 C# 파일은 못 읽었다고 알린다', () => {
  for (const text of ['class A {', 'class A { void B( { } }', 'class A { string b = "c; }', 'class A { string b = @"c; }', 'class A { int }', '/* a', 'class A { string b = """\n c'])
    assert.throws(() => found('a.cs', text), undefined, text);
});
