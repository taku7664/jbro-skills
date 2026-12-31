# @file check.py: 헤더와 구조가 규격에 맞는지 본다
# 하지 않는 일: 파일을 쓰지 않는다. 설명이 맞는 말인지는 모른다.
import json
import os
import posixpath
import re
from collections import Counter, defaultdict
from typing import Any, NamedTuple

from checkers import checker_of
from graph import arrows_of, backwards, circles
from modules import MODULE_FILE
from project import SETTINGS, hash_of
from words import bare, last, name_of, plain, tight

# @var BASELINE: 처음부터 있던 문제를 적어 두는 파일 이름
BASELINE = "code-manager-baseline.json"
_SPEAKS = {"ko": re.compile("[가-힣]"), "any": re.compile(r"[^\W\d_]")}
_KIND = {"file": "파일", "class": "클래스", "func": "함수", "var": "변수", "event": "이벤트"}
# 심한 것부터 보여 준다.
_ORDER = {code: i for i, code in enumerate("unread module header renamed uses circle bare absent comment".split())}


def _same(a, b):
    return re.sub(r"[_\-\s]", "", a).lower() == re.sub(r"[_\-\s]", "", b).lower()


def _mentions(name, code):
    """그 이름이 코드에 낱말로 나오는지"""
    return bool(re.search(r"(?<!\w)" + re.escape(name) + r"(?!\w)", code))


def _declared(read, checkers):
    """검사기가 찾은 (선언, 안 읽은 곳, 오류). 검사기가 없는 언어면 모두 비어 있다"""
    find = checkers(read.lang.id)
    if not read.found or read.found[0] is not find:
        items, skipped, error = [], [], ""
        try:
            if find:
                items, skipped = find(read)
        except (ValueError, LookupError, RecursionError) as failed:
            error = str(failed)
        read.found = find, items, skipped, error
    return read.found[1:]


class _Head(NamedTuple):
    """어느 클래스의 어느 코드에 달린 헤더인지"""
    unit: Any
    span: Any
    kind: str
    name: str


class _Checker:
    def __init__(self, project, checkers):
        self.project, self.checkers, self.config = project, checkers, project.config
        self.found, self.units, self.reads = list(project.problems), project.units, project.reads
        self.by_name = {}
        for unit in self.units:
            for name in (last(unit.name), bare(unit.name), unit.name, unit.id):
                self.by_name[name] = unit
        # 처음 물어볼 때 채우는, 코드에 나온 이름 전부
        self.words = None

    def add(self, code, name, where, message, fix, source=""):
        """where는 (파일, 줄)이다. source의 지문이 바뀌면 전부터 있던 문제로 보지 않는다"""
        file, line = where
        self.found.append({"code": code, "key": f"{code}:{name}", "file": file, "line": line or 1, "message": message, "fix": fix,
                           "hash": hash_of(tight(source))[:12] if source else ""})

    def told(self, text):
        return bool(self.speaks.search(text)) and "TODO" not in text

    def lacks(self, text):
        if not text.strip():
            return "설명이 없다"
        return "설명이 한국어가 아니거나 TODO다" if self.config["commentsIn"] == "ko" else "설명에 글이 없거나 TODO다"

    def run(self):
        if self.config["commentsIn"] not in _SPEAKS:
            raise ValueError(f"{SETTINGS}의 commentsIn은 {', '.join(_SPEAKS)} 중 하나입니다.")
        self.speaks = _SPEAKS[self.config["commentsIn"]]
        if not self.project.modules and not any(one["code"] == "module" for one in self.found):
            self.add("module", "없음", (SETTINGS, 1), "모듈이 하나도 없다", f"폴더마다 {MODULE_FILE}을 만든다")
        for unit in self.units:
            self.check_unit(unit)
            for one in unit.members:
                self.check_member(unit, one)
        self.check_absent()
        self.check_references()
        for module in self.project.modules:
            self.check_module(module)
        self.check_arrows()
        self.check_flows()
        if self.config["keepOutput"]:
            self.check_output()
        seen = {}
        for one in self.found:
            seen.setdefault((one["key"], one["file"], one["line"]), one)
        return sorted(seen.values(), key=lambda one: (_ORDER.get(one["code"], len(_ORDER)), one["file"], one["line"]))

    # 1. 빠졌거나 코드와 어긋난 설명
    def check_unit(self, unit):
        source, where = "\n".join(one.code for one in unit.spans) or unit.id, (unit.file, unit.line)
        purpose, avoids = plain(unit.purpose), plain(unit.avoids)
        if not unit.is_name_only and not self.told(purpose):
            self.add("comment", unit.id, where, f"{unit.id}에 {self.lacks(purpose)}", f"@{unit.kind} {unit.name}: 뒤에 하는 일을 적는다", source)
        # 큰 클래스는 일이 더 붙기 쉬워서 하지 않는 일까지 적는다.
        if (0 < self.config["bigClass"] <= unit.lines or unit.avoids) and not self.told(avoids):
            self.add("comment", unit.id + ":하지 않는 일", where,
                     f"{unit.id}의 하지 않는 일에 {self.lacks(avoids)}" if avoids.strip() else f"{unit.id}에 하지 않는 일이 없다 (코드 {unit.lines}줄)",
                     '설명 아래에 "하지 않는 일: "로 시작하는 줄을 적는다', source)
        if unit.kind == "file":
            name = posixpath.basename(unit.file)
            if unit.name not in (name, name_of(name)):
                self.add("renamed", f"{unit.file}:{unit.name}", where, f"파일 이름과 다르다: @file {unit.name}", f"@file {name}으로 고친다")
        elif not unit.is_there and not unit.is_name_only and not self.is_script_class(unit):
            self.add("renamed", unit.id, where, f"바로 아래 코드에 {last(unit.name)}이 없다: @class {unit.name}",
                     "클래스 이름이 바뀌었으면 헤더를 고치고, 헤더가 멀리 있으면 클래스 바로 위로 옮긴다")

    def is_script_class(self, unit):
        """고도처럼 클래스 이름이 코드에 안 나오는 파일은 파일 이름과 같아도 된다"""
        name, read = last(unit.name), self.reads[unit.file]
        return _same(name, name_of(unit.file)) or read.lang.scope == "script" and bool(re.search(rf"^class_name\s+{re.escape(name)}\b", read.text, re.M))

    def check_member(self, unit, one):
        name, where, comment = f"{unit.id}.{one.name}", (one.file, one.line), plain(one.comment)
        if not self.told(comment):
            self.add("comment", name, where, f"{name}에 {self.lacks(comment)}", f"@{one.kind} {one.name}: 뒤에 설명을 적는다", one.code)
        if not one.is_there:
            self.add("renamed", name, where, f"바로 아래 코드에 {last(one.name)}이 없다: @{one.kind} {one.name}",
                     "이름이 바뀌었으면 헤더를 고치고, 없어졌으면 지운다. 헤더는 선언 바로 위에 둔다")
        for param in one.params:
            key, where = f"{name}>{param.name}", (one.file, param.line)
            if not self.told(param.comment):
                self.add("comment", key, where, f"{name}의 @param {param.name}에 설명이 없다", "콜론 뒤에 설명을 적거나 줄을 지운다", one.code)
            if one.is_there and not _mentions(param.name, one.head.code):
                self.add("reference", key, where, f"{name}에 없는 매개변수를 설명한다: {param.name}", "이름을 고치거나 지운다")

    def check_absent(self):
        """헤더가 아예 없는 파일과, 검사기가 있는 언어에서 헤더가 빠진 선언"""
        heads = defaultdict(list)
        for unit in self.units:
            for span in unit.spans:
                member = span.member
                if member or unit.kind != "file":
                    heads[span.file].append(_Head(unit, span, member.kind if member else unit.kind, last(member.name if member else unit.name)))
        for file, read in self.reads.items():
            items, _, error = _declared(read, self.checkers)
            if error:
                self.add("unread", file, (file, 1), f"코드를 해석하지 못했다: {error}", "문법 오류인지 보고, 도구가 모르는 문법이면 알린다")
            faulty = {one["name"].split(":")[-1] for one in read.problems}
            for i, item in enumerate(items):
                self.check_declared(file, read, items, i, item, heads[file], faulty)
            if not read.has_code or read.units or read.stray or read.problems or any(one.needs and one.kinds[0] == "class" for one in items):
                continue
            self.add("bare", file, (file, 1), f"헤더가 하나도 없는 파일: {file}",
                     f'맨 위에 "{read.lang.line[0]} @file {posixpath.basename(file)}: 하는 일"을 적거나 클래스에 @class를 단다', read.code)

    def check_declared(self, file, read, items, i, item, heads, faulty):
        def is_home(unit):
            if item.owner:
                return last(unit.name) == last(item.owner)
            return unit.kind == "file" or read.lang.scope == "flat" or read.lang.scope == "script" and "." not in bare(unit.name)

        def is_near(span):
            """헤더는 바로 아래 선언 하나의 것이다. 이름이 같은 다음 선언은 자기 헤더가 따로 있어야 한다"""
            return span.start <= item.line <= span.stop and next(one for one in items if last(one.name) == name and one.line >= span.start).owner == item.owner

        name, full, is_unit = last(item.name), f"{item.owner}.{item.name}" if item.owner else item.name, item.kinds[0] == "class"
        mine = [one for one in heads if one.name == name]
        near = next((one for one in mine if is_near(one.span)), None)
        head = near or next((one for one in mine if (one.kind == "class" if is_unit else one.span.member and is_home(one.unit))), None)
        kind, where, sign = item.kinds[0], (file, item.line), read.lang.line[0]
        if not head:
            if item.needs and item.name not in faulty and not (item.is_param and self.has_param(item)):
                self.add_absent(file, read, item, full, items[i + 1].line - 1 if i + 1 < len(items) else None)
        elif head.kind not in item.kinds:
            self.add("header", f"{file}:{full}:종류", where, f"{_KIND[kind]}인데 @{head.kind}로 적었다: {full}", f"@{kind} {item.name}: 설명으로 고친다")
        elif near and near.span.member and not is_home(near.unit):
            self.add("header", f"{file}:{full}:주인", where, f"{full}이 {near.unit.id}에 속한 것으로 적혔다",
                     f'{item.owner}에 @class를 달거나 "@{near.kind} {full}: 설명"으로 적는다' if item.owner
                     else f'앞에 "@file {posixpath.basename(file)}"을 적어 클래스 밖이라고 알린다')

    def has_param(self, item):
        """클래스 헤더에 `@param`으로 적었는지"""
        return any(last(unit.name) == last(item.owner) and any(one.name == item.name for one in unit.params) for unit in self.units)

    def add_absent(self, file, read, item, full, stop):
        kind, sign = item.kinds[0], read.lang.line[0]
        twin = kind == "class" and read.lang.id == "csharp" and next((one for one in self.units if one.name == item.name and one.file != file), None)
        if twin:
            fix = f'나눠 적은 클래스면 바로 위에 "{sign} @class {item.name}"만 적는다. 설명은 {twin.file}에 있다'
        elif item.is_param:
            fix = f'{item.owner}의 @class 아래에 "{sign} @param {item.name}: 설명"을 적는다'
        else:
            fix = f'바로 위에 "{sign} @{kind} {item.name}: 설명"을 적는다'
        self.add("absent", f"{file}:{full}", (file, item.line), f"헤더가 없는 {_KIND[kind]}: {full}", fix, "\n".join(read.code.split("\n")[item.line - 1:stop]) or full)

    # 2. 없는 이름을 가리키는 설명. 엔진이나 라이브러리의 이름은 코드에 나오면 있는 것으로 본다.
    def is_known(self, name):
        if self.words is None:
            self.words = {word for read in self.reads.values() for word in re.findall(r"[^\W\d]\w*", read.code)}
            # 다른 클래스의 멤버면 어느 클래스 것인지 적어야 맞는지 볼 수 있다.
            self.words -= {last(one.name) for unit in self.units for one in unit.members}
        return name in self.words

    def exists(self, ref, unit):
        name = bare(ref)
        if ref in self.by_name or name in self.by_name or any(one.id == ref for one in self.project.modules):
            return True
        outer, dot, inner = name.rpartition(".")
        owner = self.by_name.get(outer) if dot else unit
        if owner:
            return any(one.name == inner or last(one.name) == last(inner) for one in owner.members) \
                or any(_mentions(last(inner), one.code) for one in owner.spans) or not dot and self.is_known(name)
        # 한글만 적은 [이름]은 그냥 글로 본다.
        return self.is_known(last(outer if dot else name)) or not re.search("[A-Za-z]", ref)

    def check_references(self):
        def look(pieces, where, name, unit=None):
            for one in pieces:
                if "ref" in one and not self.exists(one["ref"], unit):
                    self.add("reference", f"{name}>{one['ref']}", where, f"{name}의 설명이 없는 이름을 가리킨다: {one['as']}",
                             "이름을 고치거나 지운다. 다른 클래스의 것이면 [클래스.이름]으로, 이름이 아니면 백틱으로 적는다")

        for module in self.project.modules:
            look(module.about, (module.file, 1), module.id)
        for unit in self.units:
            look([*unit.purpose, *unit.avoids, *unit.about], (unit.file, unit.line), unit.id, unit)
            for one in unit.members:
                look(one.comment, (one.file, one.line), f"{unit.id}.{one.name}", unit)

    # 3. 구조
    def check_module(self, module):
        where, ids = (module.file, 1), [one.id for one in self.project.modules]
        for other in module.uses:
            if other not in ids:
                self.add("uses", f"{module.id}>{other}", where, f"{module.id}의 @uses에 없는 모듈이 있다: {other}", f"있는 모듈: {', '.join(ids)}")
        mine, listed = [one for one in self.units if one.module == module.id], Counter(name for one in module.groups for name in one["units"])
        if not mine and not module.planned and not any(one.module == module.id for one in self.reads.values()):
            self.add("missing", module.id, where, f"{module.id}에 코드가 없다", "아직 만들지 않았으면 @planned를 적는다")
        for name, count in listed.items():
            if count > 1:
                self.add("group", f"{module.id}:{name}", where, f"{module.id}의 @group에 두 번 적은 클래스: {name}", "한 묶음에만 적는다")
            unit = self.by_name.get(name)
            if unit and unit.module != module.id:
                self.add("missing", f"{module.id}:{name}", where, f"{module.id}의 @group에 적은 다른 모듈의 클래스: {name}", f"{unit.module}의 폴더 설명으로 옮긴다")
            elif not unit and not module.planned:
                self.add("missing", f"{module.id}:{name}", where, f"{module.id}의 @group에 적었지만 헤더가 없는 클래스: {name}",
                         "이름을 고치거나 지운다. 아직 만들지 않았으면 @planned를 적는다")
        # 안쪽 클래스는 바깥 클래스와 같은 묶음으로 본다.
        names = {bare(one.name) for one in mine}
        for unit in mine if listed else ():
            outer, dot, _ = bare(unit.name).partition(".")
            if not {unit.id, unit.name, bare(unit.name)} & listed.keys() and not (dot and unit.kind == "class" and outer in names):
                self.add("group", f"{module.id}>{unit.id}", (unit.file, unit.line), f"어느 묶음에도 없는 클래스: {unit.id}", f"{module.file}의 @group에 넣는다")

    def check_arrows(self):
        modules, units, arrows = {one.id: one for one in self.project.modules}, {one.id: one for one in self.units}, arrows_of(self.project)
        for arrow in arrows:
            file = modules[arrow.source].file
            if arrow.state == "idle":
                self.add("idle", f"{arrow.source}>{arrow.target}", (file, 1), f"{arrow.source}의 @uses에 적었지만 아무도 안 쓰는 모듈: {arrow.target}",
                         "헤더를 안 단 클래스로 가는 연결은 안 보이니 헤더부터 단다. 그래도 안 쓰면 지운다. 아직 만드는 중이면 @planned를 적는다")
            for pair in arrow.pairs if arrow.state == "wrong" else ():
                source, target = pair["from"], pair["to"]
                at = next((one for one in units[source].members if one.name in pair["at"]), units[source])
                self.add("uses", f"{source}>{target}", (at.file, at.line), f"적지 않은 연결: {source} → {target} ({arrow.source}의 @uses에 없는 모듈: {arrow.target})",
                         f"연결을 없앤다. 구조를 바꾸기로 사용자와 정했을 때만 {file}의 @uses에 적는다")
        for group in circles(list(modules), arrows):
            cuts = [f"{one.source} → {one.target}" + (f" (클래스 연결 {len(one.pairs)}개)" if one.pairs else "") for one in backwards(group, arrows)]
            self.add("circle", ">".join(sorted(group)), (modules[group[0]].file, 1), f"모듈이 서로 물고 돈다: {', '.join(group)}", f"가장 적게 끊으려면: {', '.join(cuts)}")

    def check_flows(self):
        planned = {name for one in self.project.modules if one.planned for group in one.groups for name in group["units"]}
        for flow in self.project.flows:
            for step in flow["steps"]:
                for name in step["units"]:
                    if name not in self.by_name and name not in planned:
                        self.add("flow", f"{flow['title']}>{name}", (step["file"], step["line"]), f'흐름 "{flow["title"]}"에 없는 클래스가 있다: {name}', "이름을 고친다")

    def check_output(self):
        """저장소에 넣어 둔 위키가 지금 코드로 만든 것인지"""
        file, made = os.path.join(self.project.root, self.config["output"]), None
        if os.path.exists(file):
            with open(file, encoding="utf-8", errors="replace") as opened:
                made = re.search(r'<meta name="made-from" content="(\w+)">', opened.read())
        if not made or made[1] != self.project.stamp:
            self.add("stale", "output", (self.config["output"], 1), "위키가 코드보다 오래됐다" if made else "위키가 없다", "build로 다시 만든다")


# @func check: 어긋난 곳을 모두 찾아 목록으로 돌려준다. 심한 것부터 나온다
# @param checkers: 언어의 검사기를 주는 함수. 시험에서 끄고 켤 때만 바꾼다
def check(project, checkers=checker_of):
    return _Checker(project, checkers).run()


# @func coverage: 언어마다 파일 수와 검사기가 있는지, 읽지 않은 파일 수를 돌려준다
def coverage(project, checkers=checker_of):
    found, skipped = {}, []
    for file, read in project.reads.items():
        one = found.setdefault(read.lang.id, {"title": read.lang.title, "files": 0, "hasChecker": checkers(read.lang.id) is not None})
        one["files"] += 1
        skipped.extend({"file": file, **part} for part in _declared(read, checkers)[1])
    return {"languages": sorted(found.values(), key=lambda one: -one["files"]), "others": project.others, "skipped": skipped}


# @func read_baseline: 처음부터 있던 문제 목록을 읽는다. 파일이 없으면 None이다
def read_baseline(root):
    file = os.path.join(root, BASELINE)
    if not os.path.exists(file):
        return None
    try:
        with open(file, encoding="utf-8-sig") as opened:
            given = json.load(opened)
    except ValueError as error:
        raise ValueError(f"{BASELINE}을 읽지 못했습니다. {error}") from error
    if not isinstance(given, dict) or not isinstance(given.get("items"), dict):
        raise ValueError(f"{BASELINE}의 형식이 다릅니다.")
    return given["items"]


# @func split: 문제를 (새로 생긴 것, 처음부터 있던 것, 해결된 것)으로 나눈다. 설명이 빠진 코드를 고치면 새로 생긴 것으로 본다
def split(problems, baseline):
    if baseline is None:
        return problems, [], []
    fresh, old = [], []
    for one in problems:
        (old if baseline.get(one["key"]) == one.get("hash", "") else fresh).append(one)
    keys = {one["key"] for one in problems}
    return fresh, old, [key for key in baseline if key not in keys]
