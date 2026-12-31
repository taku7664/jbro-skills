# @file test_code_manager.py: 헤더 읽기, 구조 검사, 구조도, 명령이 정한 대로 움직이는지 본다
# 실행 예시: python -m unittest discover -s 이 폴더
import html
import json
import os
import posixpath
import re
import subprocess
import unittest
from urllib.parse import unquote

from fixture import ShopTest, config, more, no_checker, run, state, swap, text_of, write
from samples import MARKS, SAMPLES
from shops import CSHARP, GODOT, MIXED

from check import check
from graph import arrows_of, reduce
from headers import read
from languages import LANGUAGES, language_of, split
from layout import layout
from project import load
from wiki import render


def _headers_of(file, text):
    found = []
    for unit in read(file, text, language_of(file)).units:
        found.append((unit.line, f"{unit.kind}||{unit.name}|{unit.purpose}"))
        found.extend((one.line, f"{one.kind}|{unit.name}|{one.name}|{one.comment}") for one in unit.members)
    return [words for _, words in sorted(found, key=lambda one: one[0])]


def _data_of(page):
    return json.loads(re.search(r'id="data">([\s\S]*?)</script>', page)[1])


def _lines(*all_lines):
    return "\n".join(all_lines) + "\n"


# @class ReadTest: 헤더 읽기 시험
class ReadTest(ShopTest):
    def test_samples_match_the_answers(self):
        for file, (text, wanted) in SAMPLES.items():
            with self.subTest(file):
                self.assertEqual(_headers_of(file, text), wanted)
                self.assertEqual(_headers_of(file, text.replace("fake: 가짜", "fake2: 가짜")), wanted, "문자열 속 헤더")
                told = read(file, text, language_of(file))
                self.assertEqual(told.problems, [])
                for unit in told.units:
                    for one in [unit, *unit.members]:
                        self.assertTrue(one.kind == "file" or one.is_there, one.name)

    def test_every_mark_reads_every_header(self):
        heads = [("", "@file x: 파일"), ("", "@class Cart: 클래스"), ("  ", "@event paid: 이벤트"), ("  ", "@var total: 변수"), ("", "@func Cart.pay: 함수")]
        for file, opened, closed in MARKS:
            self.assertEqual(_headers_of(file, "\n".join(f"{space}{opened}{one}{closed}\nx\n" for space, one in heads)),
                             ["file||x|파일", "class||Cart|클래스", "event|Cart|paid|이벤트", "var|Cart|total|변수", "func|Cart|pay|함수"], file)

    def test_split_text_keeps_every_place(self):
        for lang in LANGUAGES:
            file, mark = "x" + lang.files[0], lang.line[0]
            text = f'{mark} @func add: 더한다\nadd "{mark} @func fake: 가짜" \n\n{mark} 끝'
            told = split(text, language_of(file))
            for one in (told.code, told.plain):
                self.assertEqual((len(one), one.count("\n")), (len(text), 3), lang.id)
            self.assertEqual(_headers_of(file, f"{mark} @file x: 파일\n" + text), ["file||x|파일", "func|x|add|더한다"], lang.id)

    def test_descriptions_go_on_over_lines(self):
        text = _lines("# @class Till: 값 받기,", "# 거스름돈 세기", "# 하지 않는 일: 재고를 모른다.", "#", "# 책을 받는다.", "class_name Till", "",
                      "# @func pay: 받는다.", "# 두 번째 줄", "# @param given: 낸 돈.", "# 원 단위", "func pay(given):", "\tpass")
        unit, = read("till.gd", text, language_of("till.gd")).units
        self.assertEqual((unit.purpose, unit.avoids, unit.about), ("값 받기, 거스름돈 세기", "재고를 모른다.", "책을 받는다."))
        self.assertEqual(unit.members[0].comment, "받는다. 두 번째 줄")
        self.assertEqual([(one.name, one.comment) for one in unit.members[0].params], [("given", "낸 돈. 원 단위")])

    def test_classes_in_several_files_become_one(self):
        root = self.shop({
            "code-manager.json": '{"roots": ["src"]}',
            "src/_module.md": _lines("@module 가게: 판다", "하지 않는 일: 만들지 않는다"),
            "src/cart.h": _lines("// @class Cart: 담은 물건", "class Cart {", "  // @func add: 더한다", "  void add();", "  int pay();", "};", "",
                                 "// @class Cart.Item: 한 칸", "struct Item { int count; };"),
            "src/cart.cpp": _lines('#include "cart.h"', "", "// @func Cart::pay: 치른다", "int Cart::pay() { return 0; }", "// @var Cart::Item::count: 개수", "int count = 0;"),
            "src/total.cpp": _lines("// @file total.cpp: 더한다", "", "// @func shop::total: 모두 더한다", "int shop::total() { return Cart().pay(); }"),
        })
        project = load(root)
        units = {one.name: one for one in project.units}
        self.assertEqual(self.codes(root, checkers=no_checker), [])
        self.assertEqual({name: [one.name for one in unit.members] for name, unit in units.items()}, {"Cart": ["add", "pay"], "Cart.Item": ["count"], "total.cpp": ["shop::total"]})
        self.assertEqual([(one["from"], one["to"]) for one in project.links], [("total.cpp", "Cart")])
        self.assertEqual(units["Cart"].files, ["src/cart.h", "src/cart.cpp"])

    def test_wrong_shapes_are_reported_and_other_tools_are_ignored(self):
        till, view = "src/pay/till.py", "src/screen/shelf_view.js"
        self.catches(MIXED, [
            ("header src/pay/till.py:func:pay 책값을 받는다", till, swap("# @func pay: 책값", "# @func pay 책값")),
            ("header src/pay/till.py:function:pay", till, swap("# @func pay: 책값", "# @function pay: 책값")),
            ("header src/pay/till.py:module:till", till, swap("# @file till.py: 값 받기", "# @file till.py: 값 받기\n# @module till: 값")),
            ("header src/stock/book.py:var:price", "src/stock/book.py", swap("# @class Book: 책 한 권\n", "")),
            ("header src/stock/book.py:class:Book", "src/stock/book.py", swap("# @class Book: 책 한 권", "# @class Book")),
            ("header src/pay/till.py:param:x", till, swap("# @file till.py", "# @param x: 값\n# @file till.py")),
            ("header src/pay/till.py:func:Shelf.pay", till, lambda text: "# @func Shelf.pay: 판다\npay()\n\n" + text),
        ])
        quiet = "/**\n * @func draw: 책을 늘어놓는다\n * @deprecated 쓰지 않는다\n * @param {string} row - 줄\n * @returns {void}\n * @type {x}\n */"
        for change in (swap("// @func draw: 책을 늘어놓는다", quiet), more("\n/** @class */\nfunction Old() {}\n/** @var {number} */\nlet x;\n")):
            self.assertEqual(self.codes(self.shop(MIXED, {view: change}), checkers=no_checker), [])

    def test_empty_or_foreign_descriptions_are_reported(self):
        till = "src/pay/till.py"
        self.catches(MIXED, [
            ("comment Till", till, swap("계산대\n", "\n")),
            ("comment Till.total", till, swap("지금까지 받은 돈", "")),
            ("comment Till.total", till, swap("지금까지 받은 돈", "Money so far")),
            ("comment Till.total", till, swap("지금까지 받은 돈", "TODO 적기")),
            ("comment till.py", till, swap("값 받기", "TODO")),
        ])
        english = {till: swap("지금까지 받은 돈", "Money so far"), **config(commentsIn="any")}
        self.assertEqual(self.codes(self.shop(MIXED, english), checkers=no_checker), [])


# @class StructureTest: 구조와 공통 검사 시험
class StructureTest(ShopTest):
    def _links(self, files, changes, to):
        return sorted(one["from"] for one in load(self.shop(files, changes)).links if one["to"] == to)

    def test_good_shops_pass_and_nothing_changes(self):
        for files, count in ((GODOT, 4), (CSHARP, 5), (MIXED, 6)):
            root = self.shop(files)
            before, ran = state(root), run("check", root)
            self.assertEqual(ran.returncode, 0, ran.stderr)
            self.assertIn(f"규격에 맞음 (모듈 4개, 클래스와 파일 {count}개", ran.stdout)
            self.assertEqual(state(root), before)

    def test_unread_files_and_unchecked_languages_are_told(self):
        root = self.shop(MIXED, {"src/log/a.weird": "?", "src/log/b.txt": "글", "src/log/c.lua": "-- @file c.lua: 옛 기록\n"})
        ran = run("check", root)
        self.assertEqual(ran.returncode, 0, ran.stderr)
        for wanted in ("읽은 파일: Python 3개, .*JavaScript 1개", "Lua 1개", "안 읽은 파일 2개", "검사기가 없는 언어: .*Lua"):
            self.assertRegex(ran.stdout, wanted)
        self.assertIn("안 읽은 파일: .weird 1개, .txt 1개", run("check", root, "--all").stdout)
        weird = self.shop(MIXED, {"src/log/a.weird": "# @file a.weird: 새 언어\n", **config(extensions={".weird": ".py"})})
        self.assertIn("Python 4개", run("check", weird).stdout)

    def test_same_folder_names_get_longer_ids(self):
        def book(name, *words):
            return {f"src/{name}/_module.md": _lines("@module 책: 책을 안다", "하지 않는 일: 나머지를 모른다", "", *words)}

        root = self.shop({"code-manager.json": MIXED["code-manager.json"], **book("old/data", "@planned"), **book("new/data", "@uses old/data, my shelf", "@planned"),
                          **book("my shelf", "@planned")})
        self.assertEqual(sorted(one.id for one in load(root).modules), ["my shelf", "new/data", "old/data"])
        self.assertEqual(run("check", root).returncode, 0)

    def test_links_are_the_same_in_every_shop(self):
        def names(arrows):
            return sorted(f"{one.source}>{one.target}".lower() for one in arrows)

        for files in (GODOT, CSHARP, MIXED):
            arrows = arrows_of(load(self.shop(files)))
            self.assertEqual(names(arrows), ["pay>log", "pay>stock", "screen>pay", "screen>stock"])
            self.assertEqual({one.state for one in arrows}, {"ok"})
            self.assertEqual(names(reduce(arrows)), ["pay>log", "pay>stock", "screen>pay"])

    def test_every_break_is_pointed_at(self):
        till, pay, stock, book = "game/pay/till.gd", "game/pay/_module.md", "game/stock/_module.md", "game/stock/book.gd"
        self.catches(GODOT, [
            ("renamed Till.total", till, swap("\nvar total", "\nvar sum")),
            ("renamed Till2", till, swap("@class Till", "@class Till2")),
            ("renamed Till.pay", till, swap("\nfunc pay", "\nfunc sell")),
            ("reference Till.total>gone", till, swap("지금까지 받은", "[gone]까지 받은")),
            ("reference Till.pay>gone", till, swap("@param given", "@param gone")),
            ("reference screen>Tilll", "game/screen/_module.md", swap("[Till]", "[Tilll]")),
            ("bare game/stock/shelf.gd", "game/stock/shelf.gd", "extends Node\n"),
            ("module game/pay:없음", pay, None),
            ("module game/pay:하지 않는 일이 없다", pay, swap("하지 않는 일: 화면을 모른다\n", "")),
            ("module game/pay:이름과 하는 일이 없다", pay, swap("@module 결제: 값을 받는다", "결제")),
            ("module game/pay:알 수 없는 표시가 있다: @aera", pay, swap("@area", "@aera")),
            ("uses Book>Diary", book, swap("var price := 0", "var price := 0\n\n# @var diary: 기록\nvar diary: Diary")),
            ("uses pay>stok", pay, swap("stock, log", "stock, log, stok")),
            ("idle stock>log", stock, swap("@area 창고", "@area 창고\n@uses log")),
            ("group pay>Till", pay, swap("계산대: Till", "계산대: Book")),
            ("missing pay:Tiller", pay, swap("계산대: Till", "계산대: Till, Tiller")),
            ("flow 책을 사면>Tiller", "GUIDE.md", swap("`Till`", "`Tiller`")),
            ("unread game/pay/till.gd", till, b"\xff\xff\n"),
        ])
        circle = self.shop(GODOT, {"game/log/diary.gd": swap("\tprint", "\tTill.new()\n\tprint"), "game/log/_module.md": more("\n@uses pay\n")})
        self.assertIn("circle log>pay", self.codes(circle, checkers=no_checker))

    def test_empty_and_generated_files_need_no_header(self):
        for files, changes in ((MIXED, {"src/log/__init__.py": "", "src/log/only.py": "# 주석뿐이다\n", "src/log/x.min.js": "a()"}),
                               (CSHARP, {"Shop/Log/Made.cs": "// <auto-generated/>\nclass X {}\n", "Shop/Log/Form.Designer.cs": "class Y {}\n"})):
            self.assertEqual(self.codes(self.shop(files, changes), checkers=no_checker), [])

    def test_names_in_text_and_scenes_are_not_links(self):
        def links(line):
            return self._links(GODOT, {"game/stock/book.gd": more(f"\n\n# @func row: 줄\nfunc row() -> void:\n\t{line}\n")}, "Diary").count("Book")

        for line in ("%Diary.show()", "$Diary.show()", "$Rows/Diary.show()", "show(%Rows/Diary)", 'show("Diary")', "pass # Diary"):
            self.assertEqual(links(line), 0, line)
        self.assertEqual(links("Diary.new()"), 1)

    def test_files_are_linked_only_by_path(self):
        till, book, view = "src/pay/till.py", "src/stock/book.py", "src/screen/shelf_view.js"
        self.assertEqual(self._links(MIXED, {}, "diary.py"), ["Till"])
        self.assertEqual(self._links(MIXED, {till: swap("from log import diary", "")}, "diary.py"), [])
        for line in ("import log.diary", "from log.diary import write", "from ..log import diary", "from log import (\n    diary,\n)", "import os, log.diary as d"):
            self.assertEqual(self._links(MIXED, {book: swap("\nclass Book:", f"\n{line}\nclass Book:")}, "diary.py"), ["Book", "Till"], line)
        self.assertEqual(self._links(MIXED, {book: more("\n    def show(self):\n        import sys; from log.diary import write\n")}, "diary.py"), ["Book", "Till"])
        for line, wanted in (("import d from '../log/diary.py';", ["Till", "shelf_view.js"]), ("const d = '../log/diary.py';", ["Till"])):
            self.assertEqual(self._links(MIXED, {view: swap("const Book", line + "\nconst Book")}, "diary.py"), wanted, "불러오는 문장만 본다")
        cpp = {"src/log/pen.h": "// @file pen.h: 펜\nint ink();\n", "src/log/a.cpp": '// @file a.cpp: 쓴다\n#include "pen.h"\n', "src/pay/b.cpp": "// @file b.cpp: 쓴다\n#include <log/pen.h>\n"}
        self.assertEqual(self._links(MIXED, cpp, "pen.h"), ["a.cpp", "b.cpp"])
        auto = {"project.godot": '[autoload]\n\nDiaryLog="*res://game/log/row.gd"\n', "game/log/row.gd": "# @file row.gd: 줄\nextends Node\n",
                "game/pay/till.gd": swap("Diary.write", "DiaryLog.write")}
        self.assertEqual(self._links(GODOT, auto, "row.gd"), ["Till"])

    def test_same_names_go_to_the_nearest_or_stay_open(self):
        files = {f"Shop/{name}/_module.md": f"@module {name}: 책을 둔다\n하지 않는 일: 나머지를 모른다\n" for name in ("Notes", "Desk")}
        root = self.shop(CSHARP, {
            **files, "Shop/Notes/Book.cs": "// @class Book: 공책\npublic class Book { }\n",
            "Shop/Notes/Bag.cs": _lines("// @class Bag: 가방", "public class Bag", "{", "    private Book _one;", "}"),
            "Shop/Desk/Lamp.cs": _lines("using Shop.Stock;", "// @class Lamp: 등", "public class Lamp", "{", "    private Book _one;", "}")})
        project = load(root)
        self.assertEqual([one["to"] for one in project.links if one["from"] == "Bag"], ["Notes/Book"])
        self.assertEqual([one["to"] for one in project.links if one["from"] == "Shelf<T>"], [])
        self.assertTrue(any(one["from"] == "Lamp" and one["name"] == "Book" for one in project.unresolved))
        ran = run("check", root, "--all")
        self.assertRegex(ran.stdout + ran.stderr, r"못 가린 연결: Lamp\.선언의 Book\. 이 중 하나다: \w+/Book, \w+/Book")

    def test_package_names_are_not_paths(self):
        web, ide = "src/web/page.ts", "src/editors/diagram.ts"

        def links(line, **changes):
            files = {"code-manager.json": '{"roots": ["src", "packages"]}', ide: "// @file diagram.ts: 편집기\n// @func open: 연다\nexport function open() {}\n",
                     "packages/diagram/src/index.ts": "// @file index.ts: 그림\n// @func draw: 그린다\nexport function draw() {}\n",
                     web: f"// @file page.ts: 화면\n{line}\n// @func go: 연다\nexport const go = () => 1;\n"}
            files.update({name.replace("__", "/") + ".json": text for name, text in changes.items()})
            return [one["to"] for one in load(self.shop(files)).links]

        name = {"packages__diagram__package": '{"name": "@shop/diagram"}'}
        self.assertEqual(links("import '@shop/diagram';"), [], "설치한 패키지다")
        self.assertEqual(links("import '@shop/diagram';", **name), ["index.ts"], "이 프로젝트의 패키지다")
        self.assertEqual(links("import '@shop/diagram/src/index';", **name), ["index.ts"])
        self.assertEqual(links("import '@shop/diagram/editors/diagram';", **name), [], "그 패키지에 없는 파일이다")
        self.assertEqual(links("import '@/editors/diagram';"), ["diagram.ts"])
        self.assertEqual(links("import '@editors/diagram';"), ["diagram.ts"], "이름이 같은 폴더가 있다")
        self.assertEqual(links("import '@ide/diagram';", tsconfig='{\n  // 줄인 이름\n  "compilerOptions": {"baseUrl": "./src", "paths": {"@ide/*": ["editors/*"],}}\n}'), ["diagram.ts"])
        self.assertEqual(links("import '@shop/diagram';", packages__diagram__package="{"), [], "깨진 설정은 넘어간다")

    def test_package_exports_and_exact_aliases(self):
        far = "packages/element/src/dom/render.ts"

        def links(line, told, **changes):
            files = {"code-manager.json": '{"roots": ["apps", "packages"]}', far: "// @file render.ts: 그린다\n// @func view: 그린다\nexport function view() {}\n",
                     "apps/web/page.ts": f"// @file page.ts: 화면\nimport '{line}';\n// @func go: 연다\nexport const go = () => 1;\n",
                     "apps/ide/view.ts": "// @file view.ts: 편집기\n// @func open: 연다\nexport function open() {}\n",
                     "packages/element/package.json": json.dumps({"name": "@shop/element", **told}), **changes}
            return [one["to"] for one in load(self.shop(files)).links]

        for given in ("./src/dom/render.ts", {"types": "./dist/dom/render.d.ts", "import": "./dist/dom/render.js"}, {"import": {"types": "./src/dom/render.ts"}},
                      [{"node": "./build/dom/render.js"}]):
            self.assertEqual(links("@shop/element/view", {"exports": {".": "./src/index.ts", "./view": given}}), ["render.ts"], given)
        self.assertEqual(links("@shop/element/render", {"exports": {"./*": "./src/dom/*.ts"}}), ["render.ts"])
        self.assertEqual(links("@shop/element/parts/render", {"exports": {"./parts/*": "./src/dom/*.ts"}}), ["render.ts"])
        self.assertEqual(links("@shop/element", {"exports": {"import": "./src/dom/render.ts"}}), ["render.ts"])
        self.assertEqual(links("@shop/element/src/dom/render", {"exports": {"./view": "./src/none.ts"}}), ["render.ts"], "적지 않은 경로는 폴더에서 찾는다")
        self.assertEqual(links("@shop/element/view", {"exports": {"./view": None, ".": 1}}), [], "없으면 다른 폴더에서 고르지 않는다")
        for name in ("tsconfig.json", "tsconfig.base.json"):
            paths = '{"compilerOptions": {"lib": ["dom"], "paths": {"dom": ["packages/element/src/dom/render.ts"], "@draw/*": ["packages/element/src/dom/*.ts"]}}}'
            for line in ("dom", "@draw/render"):
                self.assertEqual(links(line, {}, **{name: paths}), ["render.ts"], (name, line))

    def test_own_names_hide_far_classes(self):
        node = {"code-manager.json": '{"roots": ["src"]}', "src/a/node.ts": "// @class Node: 그림 조각\nexport interface Node { id: string }\n"}
        native = {"code-manager.json": node["code-manager.json"], "src/a/node.h": "// @class Node: 그림 조각\nstruct Node { int id; };\n"}

        def links(*rows, name="src/b/use.ts", mark="//"):
            files = native if name.endswith(".h") else node
            return [one["to"] for one in load(self.shop({**files, name: _lines(f"{mark} @file {name[6:]}: 쓴다", *rows)})).links]

        for row in ("interface Node { x: number }", "type Node = { x: number };", "type Node<T> = T[];", "class Node extends Base {}", "enum Node { A }"):
            self.assertEqual(links(row, "let one: Node;"), [], row)
        for row in ("import { Node } from './far';", "import type { Node } from './far';", "import {\n  type Node,\n} from './far';", "let node = 1;", "export const { Node } = await load(1);", "export const { Node } = await import(`${root}/node.ts`);"):
            self.assertEqual(links(row, "let one: Node;"), ["Node"], row)
        self.assertEqual(links("import { Node } from '../a/node';", "function f() { type Node = 1; }", "let one: Node;"), ["Node"], "이름을 불러왔다")
        self.assertEqual(links("struct Node;", "Node* one;", name="src/b/use.h"), ["Node"], "이름만 알리는 선언이다")
        self.assertEqual(links("template <> struct Node<int> { int x; };", name="src/b/use.h"), ["Node"], "있던 틀에 경우를 더한 것이다")
        self.assertEqual(links("struct Node { int x; };", "Node one;", name="src/b/use.h"), [])
        self.assertEqual(links("class Node:", "    pass", "one = Node()", name="src/b/use.py", mark="#"), [])

    def test_only_imported_names_are_visible(self):
        def links(files, name, *rows):
            mark = "#" if name.endswith(".py") else "//"
            made = {"code-manager.json": '{"roots": ["src"]}', **files, name: _lines(f"{mark} @file {posixpath.basename(name)}: 쓴다", *rows)}
            return [one["to"] for one in load(self.shop(made)).links]

        node = {"src/a/node.ts": "// @class Node: 그림 조각\nexport class Node {}\n"}
        for wanted, row, why in (([], "export let one: Node;", "브라우저에 있는 이름이다"), ([], "import { Node } from 'graph';\nlet one: Node;", "설치한 패키지에서 불러왔다"),
                                 ([], "import { Node } from '@shop/node';\nlet one: Node;", "설치한 패키지에서 불러왔다"), (["Node"], "import { Node } from '../a';\nlet one: Node;", "폴더에서 불러왔다"),
                                 (["Node"], "export { Node } from '../a/index';", "다시 내보냈다")):
            self.assertEqual(links(node, "src/b/use.ts", row), wanted, why)
        self.assertEqual(links({"src/vendor/graph/build/core.js": "// @class Node: 점\nexport class Node {}\n"}, "src/use.js", "import { Node } from 'graph';", "new Node();"), ["Node"], "프로젝트에 넣어 둔 패키지다")
        self.assertEqual(links({"src/a/node.js": "// @class Node: 점\nclass Node {}\n"}, "src/use.js", "new Node();"), ["Node"], "불러오는 문장이 없는 옛 방식이다")
        self.assertEqual(links({"src/chart.js": "// @file chart.js: 그린다\n// @func draw: 그린다\nexport function draw() {}\n"}, "src/use.js", "import { draw } from 'chart.js';", "draw();"), [], "패키지 이름이다")
        path = {"src/a/path.js": "// @class Path: 길\nexport class Path {}\n", "src/a/road.py": "# @class Road: 길\nclass Road:\n    pass\n"}
        self.assertEqual(links(path, "src/use.py", "from pathlib import Path", "one = Path()"), [], "다른 언어의 이름이다")
        self.assertEqual(links(path, "src/use.py", "one = Road()"), [], "불러오지 않았다")
        for row in ("from a import Road", "from src.a.road import *", "from .a import Road"):
            self.assertEqual(links(path, "src/use.py", row, "one = Road()"), ["Road"], row)

    def test_name_only_header_does_not_join_different_classes(self):
        files = {"code-manager.json": '{"roots": ["src"]}', "src/a/_module.md": _lines("@module 그림: 그린다", "하지 않는 일: 저장하지 않는다"),
                 "src/b/_module.md": _lines("@module 목록: 센다", "하지 않는 일: 그리지 않는다"),
                 "src/a/node.ts": "// @class Node: 그림 조각\nexport interface Node {}\n", "src/b/node.ts": "// @class Node\ninterface Node {}\n"}
        self.assertEqual(self.codes(self.shop(files), checkers=no_checker), ["header src/b/node.ts:class:Node"])

    def test_csharp_links_only_visible_classes(self):
        def links(line, using="using Shop.Log;\n"):
            return self._links(CSHARP, {"Shop/Stock/Shelf.cs": lambda text: using + text.replace("public Shelf() { }", line)}, "Diary").count("Shelf<T>")

        for wanted, why, args in (
                (1, "불러왔다", ['void A() { Diary.Write(""); }']), (0, "안 불러온 이름공간", ['void A() { Diary.Write(""); }', ""]),
                (1, "이름공간까지 적었다", ['void A() { Shop.Log.Diary.Write(""); }', ""]), (0, "속성 이름이다", ["string Diary { get; } void A() { Diary.Trim(); }"]),
                (1, "속성과 이름이 같아도 클래스 자리다", ["string Diary { get; } List<Diary> _all;"]), (0, "값을 넣는 속성이다", ["object A() => new Pen { Diary = 1 };"])):
            self.assertEqual(links(*args), wanted, why)
        money = {"Shop/Log/Money.cs": _lines("namespace Shop.Log;", "// @class Money: 돈 계산", "public static class Money", "{", "    // @func Rounded: 십 원 자리에서 자른다",
                                             "    public static int Rounded(this int money) => money / 10 * 10;", "}"),
                 "Shop/Pay/Till.cs": swap("book.Price;", "book.Price.Rounded();")}
        self.assertEqual(self._links(CSHARP, money, "Money"), ["Till"])

    def test_old_korean_files_are_read(self):
        root = self.shop(GODOT, {"game/log/old.gd": "# @class Old: 책방\nclass_name Old\nextends RefCounted\n".encode("cp949")})
        self.assertEqual(run("check", root).returncode, 0)
        self.assertEqual(next(one for one in load(root).units if one.id == "Old").purpose, [{"text": "책방"}])

    def test_one_folder_needs_no_description(self):
        one = {"code-manager.json": '{"title": "동네 책방", "roots": ["src"]}', "src/cart.py": "# @class Cart: 책을 담는다\nclass Cart:\n    pass\n", "src/__init__.py": ""}
        root = self.shop(one)
        self.assertEqual(self.codes(root), [])
        self.assertEqual(run("build", root).returncode, 0)
        self.assertIn('<h1>동네 책방<code>src</code></h1><p class="lead">하는 일이 적혀 있지 않다.', text_of(root, "build/code-manager.html"))
        self.assertEqual(sorted(found["file"] for found in load(self.shop(one, {"src/log/diary.py": "# @file diary.py: 적는다\n"})).problems), ["src", "src/log"])


# @class WikiTest: 구조도와 위키 시험
class WikiTest(ShopTest):
    def _page(self, root):
        ran = run("build", root)
        self.assertEqual(ran.returncode, 0, ran.stderr)
        return text_of(root, "build/code-manager.html")

    def test_big_classes_say_what_they_do_not_do(self):
        def add(note):
            return {"game/pay/till.gd": swap("# 책 한 권씩 받는다.", "# 책 한 권씩 받는다.\n# " + note)}

        wanted, note = "comment Till:하지 않는 일", "하지 않는 일: 재고를 줄이지 않는다.\n# [Book]이 한다."
        self.assertIn(wanted, self.codes(self.shop(GODOT, config(bigClass=9)), checkers=no_checker))
        self.assertEqual(self.codes(self.shop(GODOT, config(bigClass=0)), checkers=no_checker), [])
        self.assertNotIn(wanted, self.codes(self.shop(GODOT, {**config(bigClass=9), **add(note)}), checkers=no_checker))
        self.assertEqual(self.codes(self.shop(GODOT, add("하지 않는 일: TODO")), checkers=no_checker), [wanted], "작아도 적었으면 본다")
        self.assertEqual(self.codes(self.shop(GODOT, add(note.replace("Book", "Boook"))), checkers=no_checker), ["reference Till>Boook"])
        page = self._page(self.shop(GODOT, add(note)))
        self.assertRegex(page, r'<p class="avoids"><b>하지 않는 일</b>재고를 줄이지 않는다\. <a [^>]*><code>Book</code></a>이 한다\.</p>')
        self.assertEqual(page.count('class="avoids"'), 1, "적지 않은 클래스에는 없다")
        self.assertEqual(run("check", self.shop(GODOT, config(bigClass=-1))).returncode, 2)

    def test_circles_and_big_projects(self):
        cart = _lines("# @class Cart: 담은 책", "class_name Cart", "extends RefCounted", "# @var one: 첫 책", "var one: Book")
        root = self.shop(GODOT, {"game/pay/cart.gd": cart, "game/stock/book.gd": more("\n# @var cart: 담은 곳\nvar cart: Cart\n"),
                                 "game/stock/_module.md": more("@uses pay\n"), "game/pay/_module.md": swap("계산대: Till", "계산대: Till, Cart")})
        self.assertEqual([(one["from"], one["to"]) for one in layout(load(root)).arrows if one["state"] == "back"], [("stock", "pay")])
        self.assertIn("가장 적게 끊으려면: stock → pay (클래스 연결 1개)", run("check", root).stderr)
        many = {f"game/log/extra_{i}.gd": f"# @class Extra{i}: 남는 것\nclass_name Extra{i}\nextends RefCounted\n" for i in range(160)}
        page = self._page(self.shop(GODOT, many))
        drawn = page[:page.index('data-key="m/')]
        self.assertRegex(drawn, r">외 \d+개<")
        self.assertLess(drawn.count('data-unit="Extra'), 8)
        self.assertIn('data-key="c/Extra159"', page, "줄인 클래스도 위키에는 있다")

    def test_planned_folders_draw_without_code(self):
        words = {name: text.replace("[Till]", "계산대") + "@planned\n" for name, text in MIXED.items() if name.endswith("_module.md")}
        root = self.shop({"code-manager.json": '{"roots": ["src"]}', **words})
        self.assertEqual(run("check", root).returncode, 0)
        page = self._page(root)
        self.assertIn("점선은 아직 만들지 않은 것", page)
        self.assertEqual({one["state"] for one in _data_of(page)["arrows"]}, {"planned"})

    def test_every_link_goes_somewhere(self):
        for files, changes in ((GODOT, {"game/pay/till.gd": swap("지금까지 받은 돈", "지금까지 받은 돈 </script><b>")}), (CSHARP, {}), (MIXED, {})):
            project = load(self.shop(files, changes))
            page = render(project, check(project, no_checker))
            keys = {html.unescape(one) for one in re.findall(r'(?:data-key|id)="([^"]+)"', page)}
            wanted = [unquote(html.unescape(one)) for one in re.findall(r'href="#([^"]+)"', page)]
            self.assertGreater(len(wanted), 20)
            self.assertEqual(set(wanted) - keys, set())
            self.assertEqual(page.count("</script"), 2)
            self.assertEqual({one[1] for one in _data_of(page)["index"]} - keys, set())
            self.assertIn('<div class="wide"><div class="map ', page, "좁은 창에서는 밀어 본다")
            self.assertNotRegex(page, r"\.arrows \{[^}]*display:|undefined|>None<")

    def test_unwritten_links_stay_red(self):
        root = self.shop(GODOT, {"game/stock/book.gd": more("\n# @var diary: 기록\nvar diary: Diary\n")})
        ran = run("build", root)
        self.assertEqual(ran.returncode, 1)
        self.assertIn("game/stock/book.gd:8 적지 않은 연결: Book → Diary", ran.stderr)
        page = text_of(root, "build/code-manager.html")
        self.assertTrue(any(one["state"] == "wrong" and one["shown"] for one in _data_of(page)["arrows"]))
        self.assertIn("고칠 것 1개", page)

    def test_kept_wiki_must_be_fresh(self):
        root = self.shop(GODOT, config(keepOutput=True, output="docs/code-manager.html"))
        self.assertIn("위키가 없다", run("check", root).stderr)
        self.assertEqual(run("build", root).returncode, 0)
        self.assertEqual(run("check", root).returncode, 0)
        book, text = "game/stock/book.gd", GODOT["game/stock/book.gd"]
        write(root, book, text.replace("\n", "\r\n"))
        self.assertEqual(run("check", root).returncode, 0, "줄바꿈 방식만 다른 것은 같은 코드다")
        write(root, book, text.replace("값(원)", "값(달러)"))
        self.assertIn("위키가 코드보다 오래됐다", run("check", root).stderr)


# @class CommandTest: 명령과 종료 코드 시험
class CommandTest(ShopTest):
    def test_nothing_is_written_outside_or_over_other_files(self):
        self.assertEqual(run("build", self.shop(GODOT, config(output="../out.html"))).returncode, 2)
        mine = self.shop(GODOT, {**config(output="page.html"), "page.html": "<p>내 글</p>"})
        kept = run("build", mine)
        self.assertEqual(kept.returncode, 2)
        self.assertIn("덮어쓰지 않았습니다", kept.stderr)
        self.assertEqual(text_of(mine, "page.html"), "<p>내 글</p>")
        root = self.shop(GODOT)
        outside, link = os.path.join(os.path.dirname(root), "바깥"), os.path.join(root, "build")
        os.mkdir(outside)
        if os.name == "nt":
            # 윈도우의 정션. 관리자 권한 없이 만들 수 있다.
            subprocess.run(["cmd", "/c", "mklink", "/J", link, outside], check=True, capture_output=True)
        else:
            os.symlink(outside, link)
        self.assertEqual(run("build", root).returncode, 2)
        self.assertEqual(os.listdir(outside), [])

    def test_exit_code_two_means_not_checked(self):
        wrong = [{"colour": "red"}, {"language": "gdscript"}, {"roots": ["nowhere"]}, {"roots": "game"}, {"roots": [1]}, {"roots": [".."]}, {"commentsIn": "kr"},
                 {"extensions": {".x": ".y"}}]
        broken = [self.shop(GODOT, config(**one)) for one in wrong]
        for root in [self.shop({"a.gd": ""}), self.shop(GODOT, {"code-manager.json": "{"}), "없는 폴더", *broken]:
            ran = run("check", root)
            self.assertEqual(ran.returncode, 2)
            self.assertNotIn("Traceback", ran.stderr)
        self.assertIn("모르는 항목이 있습니다. colour", run("check", broken[0]).stderr)
        self.assertRegex(run("check", broken[1]).stderr, r"예전 형식입니다[\s\S]*지울 항목: language")
        self.assertEqual(run("check", self.shop(GODOT), "--fast").returncode, 2)
        self.assertEqual(run("paint", self.shop(GODOT)).returncode, 2)
        self.assertEqual(run().returncode, 2)

    def test_checking_leaves_no_python_cache(self):
        run("check", self.shop(GODOT))
        from fixture import TOOL
        self.assertEqual([folder for folder, _, _ in os.walk(TOOL) if folder.endswith("__pycache__")], [])

    def test_baseline_only_shrinks(self):
        till = "src/pay/till.py"
        root = self.shop(MIXED, {till: lambda text: text.replace("지금까지 받은 돈", "").replace("@func pay: 책값을 받는다", "@func pay:")})

        def edit(change):
            text = text_of(root, till)
            self.assertNotEqual(change(text), text)
            write(root, till, change(text))

        self.assertEqual(run("check", root).returncode, 1)
        self.assertIn("2개를 적어 둔다", run("baseline", root).stdout)
        self.assertEqual(run("check", root).returncode, 1, "보여 주기만 할 때는 저장하지 않는다")
        run("baseline", root, "--write")
        self.assertIn("전부터 있던 문제 2개", run("check", root).stdout)
        edit(more("\n\n# @func close:\ndef close():\n    pass\n"))
        self.assertRegex(run("check", root).stderr, r"till\.py\.close에 설명이 없다[\s\S]*고칠 것 1개")
        run("baseline", root, "--write")
        self.assertEqual(run("check", root).returncode, 1, "목록에 새 문제를 더하지 않는다")
        edit(lambda text: re.sub(r"\n\n# @func close[\s\S]*\Z", "\n", text).replace("given - book.price", "given"))
        self.assertRegex(run("check", root).stderr, r"Till\.pay에 설명이 없다[\s\S]*고칠 것 1개")
        edit(swap("@func pay:\n", "@func pay: 값을 받는다\n"))
        self.assertEqual(run("check", root).returncode, 0)
        run("baseline", root, "--write")
        self.assertEqual(len(json.loads(text_of(root, "code-manager-baseline.json"))["items"]), 1)

    def test_review_lists_changed_code_with_old_words(self):
        root, till = self.shop(GODOT), "game/pay/till.gd"
        for args in (["init"], ["add", "-A"], ["commit", "-m", "first"]):
            subprocess.run(["git", "-C", root, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", *args], check=True, capture_output=True)
        self.assertIn("없다", run("review", root, "HEAD").stdout)
        write(root, till, GODOT[till].replace("total += book.price", "total +=  book.price   # 더한다"))
        self.assertIn("없다", run("review", root, "HEAD").stdout, "빈칸과 주석만 바뀐 것은 넘어간다")
        write(root, till, GODOT[till].replace("total += book.price", "total += given"))
        ran = run("review", root, "HEAD")
        self.assertEqual(ran.returncode, 0)
        self.assertRegex(ran.stdout, r"1개[\s\S]*Till\.pay: 책값을 받고")
        for base in ("nowhere", "-x"):
            self.assertEqual(run("review", root, base).returncode, 2)

    def test_small_folders_need_no_settings(self):
        good = {"tools/cart.py": "# @file cart.py: 담은 책을 센다\n# @func add: 한 권 더한다\ndef add():\n    pass\n"}
        root, bad = self.shop(good), self.shop(good, {"tools/cart.py": swap("# @func add: 한 권 더한다\n", "")})
        self.assertEqual(run("check", root).returncode, 2)
        self.assertEqual(run("check", root, "--roots", "tools").returncode, 0)
        self.assertIn("cart.py:2 헤더가 없는 함수: add", run("check", bad, "--roots", "tools").stderr)
        self.assertEqual(run("check", os.path.join(root, "tools"), "--roots", ".").returncode, 0)
        self.assertEqual(run("check", os.path.join(bad, "tools"), "--roots", ".").returncode, 1)
        self.assertEqual(run("build", root, "--roots", "tools").returncode, 0)
        self.assertEqual(run("check", root, "--roots", "../").returncode, 2)
        self.assertEqual(run("check", self.shop({**good, "code-manager.json": '{"roots": ["tools"]}'}), "--roots", "tools").returncode, 2)

    def test_init_shows_first_and_writes_on_request(self):
        def bare_of(files):
            """헤더가 아직 하나도 없는 프로젝트"""
            return {name: "\n".join(line for line in text.split("\n") if not re.match(r"\s*(?:#|///?) @", line))
                    for name, text in files.items() if not re.search("_module|code-manager|GUIDE", name)}

        for files, module, uses in ((MIXED, "src/pay/_module.md", "@uses log, stock"), (GODOT, "game/pay/_module.md", "@uses log, stock"), (CSHARP, "Shop/Pay/_module.md", "@uses Log, Stock")):
            root = self.shop(bare_of(files))
            before = state(root)
            self.assertIn("파일 5개. 만들려면 --write", run("init", root).stdout)
            self.assertEqual(state(root), before)
            self.assertEqual(run("init", root, "--write").returncode, 0)
            self.assertIn(uses, text_of(root, module).split("\n"))
            self.assertEqual(sum(bool(re.match("module .*TODO", one)) for one in self.codes(root, checkers=no_checker)), 4)
            after = state(root)
            self.assertIn("만들 것이 없다", run("init", root, "--write").stdout)
            self.assertEqual(state(root), after)

    def test_init_skips_empty_folders_and_plans_new_ones(self):
        blank = self.shop({"src/__init__.py": "\n", "src/pay/__init__.py": "", "src/pay/cart.py": "class Cart:\n    pass\n"})
        self.assertEqual(run("init", blank, "--write").returncode, 0)
        self.assertEqual([os.path.exists(os.path.join(blank, one)) for one in ("src/_module.md", "src/pay/_module.md")], [False, True], "빈 파일만 있는 폴더에는 틀을 만들지 않는다")
        os.remove(os.path.join(blank, "src/pay/_module.md"))
        self.assertEqual([one["file"] for one in load(blank).problems if one["code"] == "module"], ["src/pay"], "빈 파일만 있는 폴더에는 설명도 요구하지 않는다")
        self.assertEqual(run("--help").returncode, 0)
        empty = self.shop({"README.md": "책방"})
        self.assertEqual(run("init", empty, "--write", "--modules", "Shop/Pay,Shop/Stock").returncode, 0)
        self.assertIn("@planned", text_of(empty, "Shop/Pay/_module.md"))
        self.assertEqual(run("init", empty, "--write", "--modules", "../밖").returncode, 2)


if __name__ == "__main__":
    unittest.main()
