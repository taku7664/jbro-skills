'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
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

test('타입스크립트에서 private으로 선언하고 함수 안에서 채운 것은 헤더가 없어도 된다', () => {
  assert.deepEqual(found('a.ts', 'export class A {', '  private a: number;', '  constructor(private b: number) { this.a = 1; this.b = 2; this.c = 3; }', '}').filter(one => !/constructor/.test(one)),
    ['!class A', 'var A.a', 'var A.b', '!var A.c']);
  assert.deepEqual(found('b.ts', 'export class A {', '  fill() { this.a = 1; this.b = 2; }', '  private a: number;', '  b: number;', '}'), ['!class A', '!func A.fill', 'var A.a', '!var A.b']);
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

const CPP = {
  'code-manager.json':JSON.stringify({roots:['src']}),
  'src/_module.md':lines('@module 가게: 판다','하지 않는 일: 만들지 않는다'),
  'src/till.h':lines('/// @file till.h: 계산대와 줄','#pragma once','#include "book.h"','#define SHOP_API(type) \\','  /* 내보낸다 \\','   */ type','','namespace shop {','','/// @class Way: 방향','enum class Way : int { Left, Right = 1\'000 };','','/// @class Point: 자리','typedef struct {','  /// @var x: 가로','  int /* 가로 */ x;','} Point, *PointPtr;','','/// @class Row<T>: 한 줄','template <typename T, int N = (3 > 2)>','class SHOP_EXPORT Row final : public Base<T>, private Other {',' public:','  /// @var size: 크기','  static constexpr int size = N < 2 ? 1 : 2;','  /// @func at: 하나 꺼낸다','  const T& at(int i) const noexcept { return all_[i]; }',' private:','  T all_[N];','};','','/// @class Till: 계산대','class Till abstract : public Desk {','  int count_ = 0;','  void add();','public:','  explicit Till(int room) : room{room}, count_(1) { add(); }','  ~Till() override;','  Till& operator=(const Till&) = delete;','  bool operator==(const Till& a) const { return room == a.room; }','  explicit operator bool() const;','  void draw() const override;','  friend void peek(Till&);','','  /// @var room: 칸 수','  int room;','  /// @var done: 끝나면 부른다','  void (*done)(int change) = nullptr;','  /// @var left: 왼쪽','  std::map<std::string, std::vector<int>> left,','      /// @var right: 오른쪽','      right;','  /// @func pay: 받는다','  [[nodiscard]] virtual auto pay(const Book& book, int given = 1) -> std::vector<int> = 0;','  /// @func shut: 닫는다','  template <class F> SHOP_API(void) shut(F&& f);','protected:','  /// @func open: 연다','  static void open() {}','};','','/// @var limit: 한도','extern const char* limit;','/// @func sell: 판다','inline int sell(int n) { struct Local { int no; }; return n; }','','namespace detail { void inner(); }','namespace { int secret; }','class Later;','}  // namespace shop'),
  'src/till.cpp':lines('// @file till.cpp: 계산대 구현','#include "till.h"','','namespace shop {','static int helper(int a) { return a < 3 ? 1 : 2; }','void Till::add() { count_++; }','const char* limit = R"x(class Fake { "})x";','}'),
};

test('C++ 헤더 파일에서 헤더를 하나씩 지우면 그 이름으로 걸린다', t => {
  assert.equal(dropEach(t, CPP, /\.(?:h|cpp)$/), 16);
});

test('C++의 private, 물려받은 것, .cpp 안의 것은 헤더가 없어도 된다', () => {
  assert.deepEqual(found('a.h', ...CPP['src/till.h'].split('\n')), ['!class Way','!class Point','!var Point.x','class PointPtr','!class Row','!var Row.size','!func Row.at','var Row.all_','!class Till','var Till.count_','func Till.add','func Till.operator=','func Till.operator==','func Till.operator bool','func Till.draw','!var Till.room','!var Till.done','!var Till.left','!var Till.right','!func Till.pay','!func Till.shut','!func Till.open','!var limit','!func sell','func inner','var secret']);
  assert.deepEqual(found('a.cpp', ...CPP['src/till.cpp'].split('\n')), ['func helper','func Till.add','var limit']);
  assert.deepEqual(found('a.h', 'SHOP_BEGIN', '', '', 'typedef enum { A = X(1), B } way_t;', 'struct Q { Q_OBJECT public: UPROPERTY(Edit) int a; union { int b; float c; }; struct { int d; } e; signals: void f(); };', 'UCLASS(Blueprint)', 'class SHOP_API AShop : public AActor { GENERATED_BODY() void g(); };', 'using h = int;', 'typedef int (*i)(int);', 'extern "C" { int j(void); }'),
    ['!class way_t','!class Q','!var Q.a','!var Q.b','!var Q.c','!var Q.d','!var Q.e','!event Q.f','!class AShop','func AShop.g','class h','class i','!func j']);
});

test('C++에서 이름 앞뒤에 매크로나 속성이 붙어도 이름을 맞게 읽는다', () => {
  const text = ['typedef struct a { int b; } __attr_packed __attr_aligned(4) c_t;', 'struct { int d; } e, *f;', 'typedef c_t row, *row_ptr;', 'struct G { int h; } PACKED g;', 'struct { int i; } const j = {1};', 'API_EXTERN own engine_t* engine_new(void);', 'DECLARE(store)', 'API_EXTERN own store_t* store_new(engine_t*);',
    'struct W { BOOL (*cb)(int); HRESULT (STD_CALL *go)(int a); void (*x)(void); BOOL ok; };', 'typedef bool (Filter)(int*);', 'typedef MY_BOOL (*Cmp)(int);', 'struct Weak MY_FINAL : Base { int k; };', 'struct Slot MY_ALIGNED { int m; };', 'class API_X Till final : Base { public: int n; };', 'struct API_X ROW { int o; };', 'struct POINT Q_DECL_FINAL { int p; };', 'struct __packed RAW { int q; };', '_START_SHOP_NAMESPACE_', 'struct Box { ptr_t(char) r; Box(int) noexcept; ptr_t(int) s[2], t; void u(int) NOTHROW; };', '__pragma(warning(push))', '__pragma(warning(disable: 4201))', 'typedef union _E { int v; } E;', '__pragma(warning(pop))', 'extern API_THREAD row_t *w THREAD_FAST;', 'extern API_THREAD row_t MAX_ROW;', 'struct Slot MAIN;', 'unsigned long BIG_ONE;', 'int z2 ALIGNED = 3;', '__SHOP_END_NAMESPACE'];
  assert.deepEqual(found('a.h', ...text), ['!class c_t','!var c_t.b','class a','var d','!var e','!var f','class row','class row_ptr','!class G','!var G.h','!var g','var i','!var j','!func engine_new','!func store_new',
    '!class W','!var W.cb','!var W.go','!var W.x','!var W.ok','class Filter','class Cmp','!class Weak','!var Weak.k','!class Slot','!var Slot.m','!class Till','!var Till.n','!class ROW','!var ROW.o','!class POINT','!var POINT.p','!class RAW','!var RAW.q','!class Box','!var Box.r','!var Box.s','!var Box.t','!func Box.u','!class E','!var E.v','class _E','!var w','!var MAX_ROW','!var MAIN','!var BIG_ONE','!var z2']);
});

test('C++의 #if는 첫 갈래를 읽고 안 읽은 갈래를 알린다', t => {
  const root = shop(t, {...CPP, 'src/way.h':lines('// @file way.h: 갈래','#if defined(A) && \\','    defined(B)','// @func a: 하나','void a(int x) {','#else','void b() {','#endif','}','#if 0','void c() {','#elif X','// @func d: 둘','void d() {}','#endif')}), project = load(root);
  assert.deepEqual(codes(root), []);
  assert.deepEqual(coverage(project).skipped, [{file:'src/way.h', line:6, why:'#else 갈래'}]);
  assert.match(spawnSync(process.execPath, [path.join(tool, 'code-manager.js'), 'check', root, '--all'], {encoding:'utf8'}).stdout, /읽지 않은 곳: src\/way\.h:6 #else 갈래/);
});

test('괄호나 따옴표가 안 맞는 C++ 파일은 못 읽었다고 알린다', () => {
  for (const text of ['class A {', 'void a( { }', 'const char* a = "b;', '/* a', 'const char* a = R"x(b)";', 'template <class T class A {};', 'int a'])
    assert.throws(() => found('a.h', text), undefined, text);
});

test('이 도구의 코드도 자기 검사를 통과한다', t => {
  const files = fs.readdirSync(tool, {recursive:true}).filter(one => /\.(?:js|md)$/.test(one));
  const root = shop(t, {'code-manager.json':JSON.stringify({title:'code-manager', roots:['scripts']}), ...Object.fromEntries(files.map(one => ['scripts/' + one.replace(/\\/g, '/'), fs.readFileSync(path.join(tool, one), 'utf8')]))});
  assert.deepEqual(codes(root), []);
  assert.ok(load(root).units.length > 15);
});
