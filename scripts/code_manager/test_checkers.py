# @file test_checkers.py: 언어별 검사기가 빠뜨린 헤더를 찾는지 본다
# 실행 예시: python -m unittest discover -s 이 폴더
import json
import os
import unittest

from fixture import TOOL, ShopTest, no_checker, run, swap
from shops import CPP_SHOP, CSHARP, CSHARP_SHOP, GODOT, GODOT_SHOP, MIXED, PYTHON_SHOP, SCRIPT_SHOP

import headers
from check import check, coverage
from checkers import checker_of
from languages import language_of
from project import load, portable
from wiki import render


def _found(file, *text):
    """검사기가 찾은 선언. 헤더가 꼭 있어야 하는 것은 앞에 !를 붙인다"""
    lang = language_of(file)
    items, _ = checker_of(lang.id)(headers.read(file, "\n".join(text) + "\n", lang))
    return [f"{'!' if one.needs else ''}{one.kinds[0]} {one.owner + '.' if one.owner else ''}{one.name}" for one in items]


# @class CheckerTest: 검사기 시험
class CheckerTest(ShopTest):
    def _breaks(self, file, *texts):
        """문법이 깨진 글마다 못 읽었다고 알리는지 본다"""
        for text in texts:
            with self.subTest(text), self.assertRaises(ValueError):
                _found(file, text)

    def test_wiki_does_not_depend_on_checkers(self):
        for files in (GODOT, CSHARP, MIXED):
            project = load(self.shop(files))
            before, off = json.dumps(portable(project)), render(project, check(project, no_checker))
            self.assertEqual(render(project, check(project)), off)
            self.assertEqual(json.dumps(portable(project)), before)

    # 파이썬
    def test_python_catches_each_missing_header(self):
        self.assertEqual(self.drop_each(PYTHON_SHOP, ".py"), 9)
        self.drop_each(MIXED, ".py")

    def test_python_leaves_inner_names_alone(self):
        self.assertEqual(
            _found("a.py", "WIDE = 1; INTO = 2", "def f(a): b = a; c = b", "while x: i = 1; n.append(i)", "a, *b = c", "(d, [e]) = c = 3", "g: int", "h: int = 3",
                   "n += 1", "n[0] = 1", "n.x = 2"),
            ["!var WIDE", "!var INTO", "!func f", "!var i", "!var a", "!var b", "!var d", "!var e", "!var c", "!var g", "!var h"])
        self.assertEqual(_found("a.py", '__all__ = ["a", "B"]', "a = 1", "c = 2", "class B:", "    x = 1", "class C: pass"),
                         ["var __all__", "!var a", "var c", "!class B", "!var B.x", "class C"])
        self.assertEqual(
            _found("a.py", "sw = lambda x, f=2: x", "match = 1", "match x:", "    case [y, z]:", "        k = 1", 'x = """', "def fake(): pass", '""".strip()',
                   "def test_a(): pass", 'def g() -> "X": pass'),
            ["!var sw", "!var match", "!var k", "!var x", "func test_a", "!func g"])
        self.assertEqual(
            _found("a.py", "class A(B):", "    @override", "    def run(self): pass", "    def __len__(self): return 1", "    def on(self):",
                   "        self.a, self.b = 1, 2", "        self.a.c = 3", "        self.d[0] = 3", "        self.e += 1", "        self._f = 1"),
            ["!class A", "func A.run", "func A.__len__", "!func A.on", "!var A.a", "!var A.b", "var A._f"])

    def test_python_reports_broken_files(self):
        for text, why in [("def f(:\n    pass", "닫히지"), ("x = (1,", "닫히지"), ("class A\n    pass", "콜론"), ("def f():\npass", "들여 쓴 내용이 없다"),
                          ("def f():\n        a\n    b", "들여쓰기"), ("  a = 1", "들여쓰기"), ('a = "글', "문자열"), ('a = """글', "문자열"), ("x = [1)", "괄호")]:
            with self.subTest(text), self.assertRaisesRegex(ValueError, why):
                _found("a.py", text)
        self.assertEqual(self.codes(self.shop(PYTHON_SHOP, {"src/till.py": swap("def change(self):", "def change(self:")})), ["unread src/till.py"])

    # 자바스크립트와 타입스크립트
    def test_script_catches_each_missing_header(self):
        self.assertEqual(self.drop_each(SCRIPT_SHOP, ".ts", ".tsx", ".js"), 20)
        self.drop_each(MIXED, ".js")

    def test_script_leaves_inner_names_alone(self):
        self.assertEqual(
            _found("a.ts", "function a() {}", "export class B { private c = 1; #d = 2; override e() {} constructor() {} _f = 1; protected g = 1; static h() {} }",
                   "const i = 1;", 'export { b as c } from "./b";', 'export * from "./c";'),
            ["func a", "!class B", "var B.c", "var B.#d", "func B.e", "var B._f", "!var B.g", "!func B.h", "var i"])
        self.assertEqual(
            _found("a.js", "export class A {", "  constructor() {", "    this.a = 1;", "    this._b = 2;", "    this.a.c = 3;", "    if (this.d === 4) {}",
                   "    [].map(function () { this.e = 5; });", "  }", "  f = () => 1", "  static { this.g = 1; }", "}"),
            ["!class A", "!var A.a", "var A._b", "!func A.f", "!var A.g"])
        self.assertEqual(_found("a.js", "(function () { function a() {} })();", "if (x) { var b = 1; }", "foo(function c() {});", "x = function d() {};"), [])

    def test_typescript_private_wins_over_filled_members(self):
        self.assertEqual(
            _found("a.ts", "export class A {", "  private a: number;", "  constructor(private b: number) { this.a = 1; this.b = 2; this.c = 3; }", "}"),
            ["!class A", "var A.a", "var A.b", "!var A.c"])
        self.assertEqual(_found("b.ts", "export class A {", "  fill() { this.a = 1; this.b = 2; }", "  private a: number;", "  b: number;", "}"),
                         ["!class A", "!func A.fill", "var A.a", "!var A.b"])

    def test_script_reads_confusing_text(self):
        self.assertEqual(
            _found("a.ts", "export const {a, b: {c}, ...d} = e, [f, , g = 1] = h;", "const i = /[\"'`/]/, j = `${k ? `}` : '{'}`", "export { i as l }",
                   "export const m = n < 1 || o > 2, p = 3", "export let q: Map<string, number>, r", "export const s = (", "  t", ") => {}", "export const u = v",
                   "  ? 1", "  : 2", "const w = x === 'y'", "export const z = 1"),
            ["!var a", "!var c", "!var d", "!var f", "!var g", "!var i", "var j", "!var m", "!var p", "!var q", "!var r", "!func s", "!var u", "var w", "!var z"])
        self.assertEqual(
            _found("a.ts", "export function a(b: string): void", "export function a(b: number): void", "export function a(b: any) { return class C {} }",
                   'export abstract class D { abstract e(): void; f?: string; "g": 1; [h]: 2; get i() { return 1 } set i(j) {} }', "export enum K { L = 1 }",
                   "export declare const M: { n: 1 }", "export namespace O { export const p = 1; const q = 2 }",
                   "export interface R { new (a: 1): R; (b: 2): R; readonly s: 1, t(): void }"),
            ["!func a", "!class D", "!func D.e", "!var D.f", "!var D.i", "!class K", "!var M", "!class O", "!var O.p", "var O.q", "!class R", "!var R.s", "!func R.t"])
        self.assertEqual(
            _found("a.js", "const a = 1, b = 2", "exports.c = exports.d = void 0", "exports.c = a", "module.exports.e = class { f() {} }",
                   "exports.g = exports.h = /x/i", "module.exports = Object.assign(x, {y: 1})"),
            ["!var a", "var b", "!class e", "!func e.f", "!var g", "!var h"])
        self.assertEqual(
            _found("a.tsx", "export const A = () => <><B c={<d>e's</d>} /> f's {/* { */} </>", "export const g = <T extends object>(h: T) => h",
                   "interface I { j: <T>(k: T) => void }", "export const l = 1 < 2 ? 3 : 4"),
            ["!func A", "!func g", "class I", "var I.j", "!var l"])

    def test_script_does_not_mistake_a_call_for_a_class(self):
        self.assertEqual(_found("a.js", "exports.kind = classify(1)", "exports.run = functions.first"), ["!var kind", "!var run"])

    def test_script_reports_broken_files(self):
        for text in ("export const a = {", "export function a( {}", "const a = 'b", "const a = `b", "const a = `b${c", "/* a", "const a = [1)", "export const A = <p>{</p>"):
            with self.subTest(text), self.assertRaisesRegex(ValueError, "닫히지 않았다|짝이 맞는"):
                _found("a.jsx", text)

    # 고도
    def test_godot_catches_each_missing_header(self):
        self.assertEqual(self.drop_each(GODOT_SHOP, ".gd"), 11)
        self.drop_each(GODOT, ".gd")

    def test_godot_leaves_inner_names_alone(self):
        self.assertEqual(
            _found("a.gd", *GODOT_SHOP["game/till.gd"].split("\n")),
            ["!class Till", "!event paid", "!var State", "var LEFT", "var RIGHT", "!var WIDE", "var _DEEP", "!var room", "!var bag", "var _count", "func _ready",
             "!func pay", "!func shut", "!class Row", "!var Row.id", "func Row._init", "!func Row.show"])
        self.assertEqual(
            _found("a.gd", "extends Node", '"""', "var fake", '"""', "class _A: var b = 1; var c = 2", "class D:", "    class E:", "        var f", "    var g",
                   "@abstract func h()", 'var i = """', "func j(): pass", '"""', "var k = 1 + \\", "  2", "func test_l(): pass"),
            ["class _A", "var _A.b", "var _A.c", "!class D", "!class D.E", "!var D.E.f", "!var D.g", "!func h", "!var i", "!var k", "func test_l"])

    def test_godot_reports_broken_files(self):
        self._breaks("a.gd", "func a(:\n\tpass", 'var a = "b', "class A\n\tvar b", "total = 1", "\tvar a", "func a\n\tpass", "var", "class A:\n\tvar b\n\t\tvar c = 1\n  var d")

    # C#
    def test_csharp_catches_each_missing_header(self):
        self.assertEqual(self.drop_each(CSHARP_SHOP, ".cs"), 16)
        self.drop_each(CSHARP, ".cs")
        file = "Shop/Till.More.cs"
        self.assertEqual(self.codes(self.shop(CSHARP_SHOP, {file: swap("// @param Title: 제목\n", "")})), [f"absent {file}:Book.Title"])
        self.assertIn(f"absent {file}:Till", self.codes(self.shop(CSHARP_SHOP, {file: swap("// @class Till\n", "")})), "나눠 적은 파일에도 이름은 적는다")

    def test_csharp_leaves_inner_names_alone(self):
        self.assertEqual([one for one in _found("a.cs", *CSHARP_SHOP["Shop/Till.cs"].split("\n")) if one[0] != "!"],
                         ["var Till._count", "var Till._left", "func Till.ToString", "func Till.Show", "class Till.Hidden", "var Till.Hidden.Shown"])
        self.assertEqual(
            _found("a.cs", "using UnityEngine;", "var x = 1;", "if (x > 1) { Run(); }",
                   "public class A : MonoBehaviour { protected virtual void Awake() {} public void Run() {} }", "file class B { public int C; }"),
            ["!class A", "func A.Awake", "!func A.Run", "class B", "var B.C"])

    def test_csharp_reads_the_first_branch(self):
        self.assertEqual(coverage(load(self.shop(CSHARP)))["skipped"], [{"file": "Shop/Pay/Till.cs", "line": 15, "why": "#else 갈래"}])
        self.assertEqual(
            _found("a.cs", "#if false // 끔", "class A {", "#else", "class B {", "#endif", "}", "#if X", "class C {}", "#elif Y", "class D {}", "#if Z", "class E {}",
                   "#else", "class F {}", "#endif", "#endif"),
            ["!class B", "!class C"])

    def test_csharp_reports_broken_files(self):
        self._breaks("a.cs", "class A {", "class A { void B( { } }", 'class A { string b = "c; }', 'class A { string b = @"c; }', "class A { int }", "/* a",
                     'class A { string b = """\n c')

    # C++
    def test_cpp_catches_each_missing_header(self):
        self.assertEqual(self.drop_each(CPP_SHOP, ".h", ".cpp"), 16)

    def test_cpp_leaves_inner_names_alone(self):
        self.assertEqual(
            _found("a.h", *CPP_SHOP["src/till.h"].split("\n")),
            ["!class Way", "!class Point", "!var Point.x", "class PointPtr", "!class Row", "!var Row.size", "!func Row.at", "var Row.all_", "!class Till",
             "var Till.count_", "func Till.add", "func Till.operator=", "func Till.operator==", "func Till.operator bool", "func Till.draw", "!var Till.room",
             "!var Till.done", "!var Till.left", "!var Till.right", "!func Till.pay", "!func Till.shut", "!func Till.open", "!var limit", "!func sell",
             "func inner", "var secret"])
        self.assertEqual(_found("a.cpp", *CPP_SHOP["src/till.cpp"].split("\n")), ["func helper", "func Till.add", "var limit"])
        self.assertEqual(
            _found("a.h", "SHOP_BEGIN", "", "", "typedef enum { A = X(1), B } way_t;",
                   "struct Q { Q_OBJECT public: UPROPERTY(Edit) int a; union { int b; float c; }; struct { int d; } e; signals: void f(); };", "UCLASS(Blueprint)",
                   "class SHOP_API AShop : public AActor { GENERATED_BODY() void g(); };", "using h = int;", "typedef int (*i)(int);", 'extern "C" { int j(void); }'),
            ["!class way_t", "!class Q", "!var Q.a", "!var Q.b", "!var Q.c", "!var Q.d", "!var Q.e", "!event Q.f", "!class AShop", "func AShop.g", "class h",
             "class i", "!func j"])

    def test_cpp_reads_names_beside_macros(self):
        self.assertEqual(
            _found("a.h", "typedef struct a { int b; } __attr_packed __attr_aligned(4) c_t;", "struct { int d; } e, *f;", "typedef c_t row, *row_ptr;",
                   "struct G { int h; } PACKED g;", "struct { int i; } const j = {1};", "API_EXTERN own engine_t* engine_new(void);", "DECLARE(store)",
                   "API_EXTERN own store_t* store_new(engine_t*);", "struct W { BOOL (*cb)(int); HRESULT (STD_CALL *go)(int a); void (*x)(void); BOOL ok; };",
                   "typedef bool (Filter)(int*);", "typedef MY_BOOL (*Cmp)(int);", "struct Weak MY_FINAL : Base { int k; };", "struct Slot MY_ALIGNED { int m; };",
                   "class API_X Till final : Base { public: int n; };", "struct API_X ROW { int o; };", "struct POINT Q_DECL_FINAL { int p; };",
                   "struct __packed RAW { int q; };", "_START_SHOP_NAMESPACE_", "struct Box { ptr_t(char) r; Box(int) noexcept; ptr_t(int) s[2], t; void u(int) NOTHROW; };",
                   "__pragma(warning(push))", "__pragma(warning(disable: 4201))", "typedef union _E { int v; } E;", "__pragma(warning(pop))",
                   "extern API_THREAD row_t *w THREAD_FAST;", "extern API_THREAD row_t MAX_ROW;", "struct Slot MAIN;", "unsigned long BIG_ONE;",
                   "int z2 ALIGNED = 3;", "__SHOP_END_NAMESPACE"),
            ["!class c_t", "!var c_t.b", "class a", "var d", "!var e", "!var f", "class row", "class row_ptr", "!class G", "!var G.h", "!var g", "var i", "!var j",
             "!func engine_new", "!func store_new", "!class W", "!var W.cb", "!var W.go", "!var W.x", "!var W.ok", "class Filter", "class Cmp", "!class Weak",
             "!var Weak.k", "!class Slot", "!var Slot.m", "!class Till", "!var Till.n", "!class ROW", "!var ROW.o", "!class POINT", "!var POINT.p", "!class RAW",
             "!var RAW.q", "!class Box", "!var Box.r", "!var Box.s", "!var Box.t", "!func Box.u", "!class E", "!var E.v", "class _E", "!var w", "!var MAX_ROW",
             "!var MAIN", "!var BIG_ONE", "!var z2"])

    def test_cpp_short_namespace_name_is_not_a_variable(self):
        self.assertEqual(_found("a.h", "namespace S = shop::small;", "int a;"), ["!var a"])

    def test_cpp_reads_the_first_branch(self):
        way = "\n".join(["// @file way.h: 갈래", "#if defined(A) && \\", "    defined(B)", "// @func a: 하나", "void a(int x) {", "#else", "void b() {", "#endif", "}",
                         "#if 0", "void c() {", "#elif X", "// @func d: 둘", "void d() {}", "#endif", ""])
        root = self.shop(CPP_SHOP, {"src/way.h": way})
        self.assertEqual(self.codes(root), [])
        self.assertEqual(coverage(load(root))["skipped"], [{"file": "src/way.h", "line": 6, "why": "#else 갈래"}])
        self.assertIn("읽지 않은 곳: src/way.h:6 #else 갈래", run("check", root, "--all").stdout)

    def test_cpp_reports_broken_files(self):
        self._breaks("a.h", "class A {", "void a( { }", 'const char* a = "b;', "/* a", 'const char* a = R"x(b)";', "template <class T class A {};", "int a")

    def test_tool_passes_its_own_check(self):
        files = {"code-manager.json": json.dumps({"title": "code-manager", "roots": ["scripts"]})}
        for folder, _, names in os.walk(TOOL):
            for name in names:
                if name.endswith((".py", ".md")):
                    file = os.path.join(folder, name)
                    with open(file, encoding="utf-8") as opened:
                        files["scripts/" + os.path.relpath(file, TOOL).replace(os.sep, "/")] = opened.read()
        root = self.shop(files)
        self.assertEqual(self.codes(root), [])
        self.assertGreater(len(load(root).units), 15)


if __name__ == "__main__":
    unittest.main()
