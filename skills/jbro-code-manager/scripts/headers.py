# @file headers.py: 파일 하나의 주석에서 헤더를 읽고, 누구의 것인지와 어느 코드를 가리키는지 정한다
# 하지 않는 일: 다른 파일은 보지 않는다. 여러 파일에 나눠 적은 클래스는 [project.py]가 합친다.
import re
from bisect import bisect_right
from dataclasses import dataclass, field
from functools import lru_cache
from typing import Any, NamedTuple, Optional

from languages import split
from words import avoids_of, bare, last, squeeze, tight

# @var KINDS: 코드 파일에 적을 수 있는 헤더. @module은 폴더 설명에만 적어서 없다
KINDS = ("file", "class", "func", "var", "event")
# 비슷하게 잘못 적기 쉬운 말
_ALIKE = {word: kind for kind, words in {
    "func": "function fn method api def",
    "var": "const constant variable property prop field member attribute",
    "event": "signal",
    "class": "struct interface enum type record trait",
    "param": "arg argument parameter",
}.items() for word in words.split()}
_TAG = re.compile(r"@([^\W\d_][\w-]*)(?:\s+(.*))?\Z")
_SHAPE = re.compile(r"(.+?):(?:\s+(.*))?\Z")
_GOES_ON = re.compile(r"[,=(|&+]\s*\Z")
_SPACE, _MARK, _TEMPLATE = re.compile(r"\s*"), re.compile(r"@[^\W\d][\w.:]*"), re.compile(r"template\s*<")


# @class Head: 헤더 바로 아래에 있는 선언 한 문장
class Head(NamedTuple):
    code: str  # @var code: 문자열을 지운 선언
    plain: str  # @var plain: 화면에 보여 줄 선언


# @class Param: `@param` 하나
class Param(NamedTuple):
    name: str  # @var name: 매개변수 이름
    line: int  # @var line: 적힌 줄
    comment: str  # @var comment: 설명


# @class Span: 헤더 하나가 맡는 코드
@dataclass(eq=False)
class Span:
    file: str  # @var file: 파일 경로
    start: int  # @var start: 첫 줄
    stop: int  # @var stop: 마지막 줄
    code: str  # @var code: 주석과 문자열을 지운 코드
    member: Optional["Member"] = None  # @var member: 멤버의 헤더면 그 멤버. 클래스나 파일의 헤더면 비어 있다


# @class Member: 함수, 변수, 이벤트의 헤더 하나
@dataclass(eq=False)
class Member:
    kind: str  # @var kind: func, var, event 중 하나
    name: str  # @var name: 헤더에 적힌 이름
    file: str  # @var file: 파일 경로
    line: int  # @var line: 헤더가 있는 줄
    comment: Any  # @var comment: 설명. 읽을 때는 글이고, 합친 뒤에는 나눈 조각이다
    params: list  # @var params: [Param] 목록
    is_there: bool  # @var is_there: 바로 아래 코드에 이 이름이 있는지
    head: Head  # @var head: 바로 아래 선언
    code: str  # @var code: 이 멤버의 코드
    wants: str = ""  # @var wants: 이름 앞에 적었지만 이 파일에서 못 찾은 주인
    short: str = ""  # @var short: 주인을 뗀 이름
    key: str = ""  # @var key: 위키 안의 자리 이름


# @class Unit: 구조도에 나오는 `@class`나 `@file` 하나
@dataclass(eq=False)
class Unit:
    kind: str  # @var kind: class나 file
    name: str  # @var name: 이름. 안쪽 클래스는 바깥 이름이 앞에 붙는다
    file: str  # @var file: 설명을 적은 파일
    line: int  # @var line: 헤더가 있는 줄
    is_name_only: bool = False  # @var is_name_only: 설명 없이 이름만 적었는지. 나눠 적은 클래스가 그렇다
    purpose: Any = ""  # @var purpose: 하는 일. 읽을 때는 글이고, 합친 뒤에는 나눈 조각이다
    avoids: Any = ""  # @var avoids: 하지 않는 일
    about: Any = ""  # @var about: 더 적은 설명
    params: list = field(default_factory=list)  # @var params: [Param] 목록
    members: list = field(default_factory=list)  # @var members: [Member] 목록
    spans: list = field(default_factory=list)  # @var spans: 이 클래스의 코드인 [Span] 목록
    is_there: bool = True  # @var is_there: 바로 아래 코드에 이 이름이 있는지
    head: Head = Head("", "")  # @var head: 바로 아래 선언
    module: str = ""  # @var module: 속한 모듈의 id
    lang: str = ""  # @var lang: 언어의 id
    id: str = ""  # @var id: 프로젝트에서 겹치지 않는 이름
    files: list = field(default_factory=list)  # @var files: 나눠 적은 파일 전부
    lines: int = 0  # @var lines: 주석과 빈 줄을 뺀 줄 수


# @class Read: 파일 하나를 읽은 결과
@dataclass(eq=False)
class Read:
    file: str  # @var file: 파일 경로
    text: str  # @var text: 원래 글
    lang: Any  # @var lang: 언어
    code: str  # @var code: 주석과 문자열을 지운 글
    plain: str  # @var plain: 주석만 지운 글
    comments: list  # @var comments: 주석이 있는 자리
    strings: list  # @var strings: 문자열이 있는 자리
    starts: list  # @var starts: 줄마다 첫 글자의 자리
    units: list  # @var units: 찾은 [Unit] 목록
    stray: list  # @var stray: 다른 파일에 있는 클래스의 멤버. (멤버, 코드) 목록
    problems: list  # @var problems: 모양이 틀린 헤더
    module: str = ""  # @var module: 속한 모듈의 id
    found: Any = None  # @var found: 검사기가 찾은 선언. 두 번 찾지 않으려고 남겨 둔다

    # @var has_code: 주석과 빈칸 말고 코드가 있는지
    @property
    def has_code(self):
        return not not self.code.strip()


class _Line(NamedTuple):
    words: str
    line: int
    indent: int


@dataclass(eq=False)
class _Run:
    """이어진 주석 한 덩어리. 줄 번호는 0부터다"""
    lines: list
    start: int
    stop: int
    is_beside: bool
    is_block: bool
    heads: list = field(default_factory=list)


@dataclass(eq=False)
class _Entry:
    """덩어리에서 읽은 헤더 하나"""
    kind: str
    name: str
    is_name_only: bool
    lines: list
    line: int
    indent: int
    params: list = field(default_factory=list)


def _runs_of(text, parted, starts):
    """이어진 주석을 한 덩어리로 모은다. 줄마다 기호를 떼고 들여 쓴 칸 수를 남긴다"""
    runs = []
    for start, stop, (opened, closed) in parted.comments:
        first = bisect_right(starts, start) - 1
        before = text[starts[first]:start]
        is_beside = bool(parted.plain[starts[first]:start].strip())
        indent = len(re.match(r"\s*", before)[0].replace("\t", "    "))
        body = text[start + len(opened):stop]
        if closed:
            rows = re.sub(r"(?:\*/|\]\]|#>|-\})\Z", "", body).split("\n")
            words = [re.sub(r"\A[*!]*\s?", "", rows[0])] + [re.sub(r"\A(?:\s*\*+(?!/)\s?|\s+)", "", row) for row in rows[1:]]
        else:
            signs = r"\A[#!]+" if opened == "#" else r"\A[-!|]+" if opened == "--" else r"\A[/!]+"
            words = [re.sub(r"\A\s", "", re.sub(signs, "", body))]
        lines = [_Line(one.rstrip(), first + i, indent) for i, one in enumerate(words)]
        end = first + len(words) - 1
        if not is_beside and runs and not runs[-1].is_beside and first <= runs[-1].stop + 1:
            runs[-1].lines.extend(lines)
            runs[-1].stop = end
        else:
            runs.append(_Run(lines, first, end, is_beside, bool(closed)))
    return runs


def _entries_of(run, wrong):
    """덩어리에서 헤더를 읽는다. 헤더 뒤에 이어지는 줄은 그 헤더의 설명이다"""
    found, orphans = [], []
    is_other = any(re.match(r"\s*[@\\]brief\b", one.words) for one in run.lines)
    now = into = None
    for words, line, indent in run.lines:
        tag = _TAG.match(words.strip())
        if not tag:
            if into is not None:
                into.append(words)
            continue
        kind, rest = tag[1], (tag[2] or "").strip()
        shape, own = _SHAPE.match(rest), _ALIKE.get(kind)
        if kind == "param":
            into = None
            if not shape or re.search(r"[\s{]", shape[1]):
                continue
            if not now:
                orphans.append((line, shape[1]))
                continue
            into = [shape[2] or ""]
            now.params.append((shape[1], line, into))
            continue
        now = into = None
        # 다른 도구가 쓰는 표시는 건드리지 않는다. 자바스크립트의 @class나 @var {형식}, C++의 @file 뒤에 @brief를 적는 방법이 그렇다.
        if rest.startswith("{") or not shape and is_other:
            continue
        if own and shape and not re.search(r"\s", shape[1]):
            wrong(line, f"{kind}:{shape[1]}", f"@{kind}라는 헤더는 없다: {shape[1]}", f"@{own} {rest}로 적는다")
            continue
        if kind == "module" and shape:
            wrong(line, "module:" + shape[1], f"@module은 코드 파일에 적지 않는다: {shape[1]}", "그 폴더의 _module.md에 적는다")
            continue
        if kind not in KINDS or not rest and run.is_block:
            continue
        if not rest or not shape and re.search(r"\s", rest):
            wrong(line, f"{kind}:{rest or line}", f"@{kind} 뒤에 이름과 설명이 없다", f"@{kind} 이름: 설명으로 적는다. 이름 뒤에 콜론과 빈칸을 넣는다")
            continue
        into = [shape[2] or ""] if shape else []
        now = _Entry(kind, (shape[1] if shape else rest).strip(), not shape, into, line, indent)
        found.append(now)
    # 헤더를 아예 안 쓰는 주석의 @param은 다른 도구의 것이다.
    for line, name in orphans if found else []:
        wrong(line, "param:" + name, f"@param {name}이 어느 함수의 것인지 모른다", "설명할 함수의 @func 바로 아래에 적는다")
    return found


def _past(code, at, opened, closed):
    """at에서 연 괄호가 닫힌 다음 자리"""
    depth = 0
    while at < len(code):
        if code[at] in opened:
            depth += 1
        elif code[at] in closed:
            depth -= 1
            if not depth:
                return at + 1
        at += 1
    return at


def _declared_at(code, lang):
    """선언이 시작하는 자리. 앞에 붙은 표시와 전처리 줄은 건너뛴다"""
    at = 0
    while True:
        at = _SPACE.match(code, at).end()
        if lang.has_directives and code.startswith("#", at):
            end = code.find("\n", at)
            at = end if end >= 0 else len(code)
        elif mark := _MARK.match(code, at):
            at = _past(code, mark.end(), "([{", ")]}") if code.startswith("(", mark.end()) else mark.end()
        elif lang.id in ("csharp", "cpp", "rust", "php") and code.startswith(("[", "#["), at):
            at = _past(code, at, "([{", ")]}")
        elif lang.id == "cpp" and _TEMPLATE.match(code, at):
            at = _past(code, at, "<", ">")
        else:
            return at


def _head_of(code, plain, name, lang):
    begin = at = _declared_at(code, lang)
    said, depth, turns, has_signs = name_in(name), 0, 0, False
    while at < len(code):
        sign = code[at]
        if sign in "([":
            depth += 1
            has_signs = True
        elif sign in ")]":
            depth -= 1
        elif sign == "{":
            if not depth and not re.search(r"\A(?:export\s+)?(?:const|let|var)\s*\Z|\bimport\s*\Z", code[begin:at]):
                break
            depth += 1
        elif sign == "}":
            if not depth:
                break
            depth -= 1
        elif depth:
            pass
        elif sign == ";":
            break
        elif sign == "=":
            has_signs = True
        elif sign == "\n":
            line = code[begin:at]
            if (has_signs or said(line)) and not _GOES_ON.search(line):
                break
            turns += 1
            if turns > 8:
                break
        at += 1
    return Head(code[begin:at], re.sub(r"\s*(?:=|=>|:)\Z", "", squeeze(plain[begin:at])))


def _name_after(code, at):
    """typedef struct { … } Cart; 처럼 이름이 묶음 뒤에 있을 때 그 이름"""
    at = code.find("{", at)
    if at < 0:
        return ""
    end = _past(code, at, "{", "}")
    if not code.startswith("}", end - 1):
        return ""
    stop = code.find(";", end - 1)
    return " " + code[end:stop if stop >= 0 else len(code)].strip()


# @func name_in: 그 이름이 코드에 낱말로 나오는지 보는 함수를 만든다
@lru_cache(maxsize=None)
def name_in(name):
    word = last(name)
    if re.fullmatch(r"[\w$]+", word):
        found = re.compile(r"(?<![\w$])" + re.escape(word) + r"(?![\w$])")
        return lambda code: bool(found.search(code))
    return lambda code: tight(word) in tight(code)


class _Reader:
    """덩어리를 차례로 보며 헤더마다 주인을 정한다"""

    def __init__(self, file, text, lang):
        self.file, self.text, self.lang = file, text, lang
        self.parted = split(text, lang, file)
        self.starts = [0] + [hit.end() for hit in re.finditer("\n", text)]
        self.problems, self.units, self.stray = [], [], []
        # 안에 있을수록 뒤에 온다. (주인, 들여 쓴 칸, 이름만 적었는지)
        self.open = []
        # script는 파일이 곧 클래스인 언어의 그 클래스다.
        self.base = self.script = None

    def wrong(self, line, name, message, fix):
        self.problems.append({"name": name, "line": line + 1, "message": message, "fix": fix})

    def rows(self, text, start, stop):
        return text[self.at(start):self.at(stop)]

    def at(self, line):
        return self.starts[line] if line < len(self.starts) else len(self.text)

    def inside(self, indent):
        if self.lang.scope != "flat":
            while self.open and not self.open[-1][2] and self.open[-1][1] >= indent:
                self.open.pop()
        return self.open[-1][0] if self.open else self.script or self.base

    def read(self):
        runs = []
        for run in _runs_of(self.text, self.parted, self.starts):
            run.heads = _entries_of(run, self.wrong)
            if run.heads:
                runs.append(run)
        for i, run in enumerate(runs):
            start, stop = run.start if run.is_beside else run.stop + 1, len(self.starts)
            if i + 1 < len(runs):
                after = runs[i + 1]
                stop = after.start + (1 if after.is_beside and after.start == start else 0)
            stop = max(start, stop)
            code, plain = self.rows(self.parted.code, start, stop), self.rows(self.parted.plain, start, stop)
            for one in run.heads:
                head = _head_of(code, plain, one.name, self.lang)
                if self.lang.id == "cpp" and re.match(r"typedef\b", head.code) and not name_in(one.name)(head.code):
                    named = _name_after(self.parted.code, self.at(start))
                    head = Head(head.code + named, head.plain + named)
                span = Span(self.file, start + 1, stop, code if one is run.heads[-1] else "")
                (self.put_unit if one.kind in ("class", "file") else self.put_member)(one, span, head)
        return Read(self.file, self.text, self.lang, *self.parted, self.starts, self.units, self.stray, self.problems)

    def put_unit(self, one, span, head):
        rest, avoids = avoids_of("\n".join(one.lines).strip())
        purpose, *about = re.split(r"\n\s*\n", rest)
        outer = self.inside(one.indent) if one.kind == "class" else None
        given, name = bare(one.name), one.name
        if outer and outer.kind == "class" and not one.is_name_only and "." not in given and given != bare(outer.name):
            name = bare(outer.name) + "." + one.name
        same = one.is_name_only and next((unit for unit in self.units if unit.kind == one.kind and bare(unit.name) == given), None)
        if same:
            unit = same
            unit.spans.append(span)
        else:
            unit = Unit(one.kind, name, self.file, one.line + 1, one.is_name_only, squeeze(purpose), avoids, squeeze(" ".join(about)),
                        self.params_of(one), spans=[span], is_there=name_in(one.name)(head.code), head=head)
            self.units.append(unit)
        if one.kind == "file":
            self.open, self.base = [], unit
        elif self.lang.scope == "script" and not self.script:
            self.open, self.script = [], unit
        else:
            if self.lang.scope == "flat":
                self.open = []
            self.open.append((unit, one.indent, one.is_name_only))

    def params_of(self, one):
        return [Param(name, line + 1, squeeze(" ".join(lines))) for name, line, lines in one.params]

    def put_member(self, one, span, head):
        member = Member(one.kind, one.name, self.file, one.line + 1, squeeze(" ".join(one.lines)), self.params_of(one),
                        name_in(one.name)(head.code), head, span.code)
        span.member = member
        given, place = bare(one.name), self.inside(one.indent)
        operator = re.search(r"\boperator\b", given)
        cut = given.rfind(".", 0, operator.start() if operator else len(given))
        if cut > 0:
            owner = given[:cut]
            near = next((unit for unit in self.units if unit.kind == "class" and (bare(unit.name) == owner or last(unit.name) == last(owner))), None)
            member.short = given[cut + 1:]
            if near:
                member.name = member.short
                near.members.append(member)
                near.spans.append(span)
                return
            # 다른 파일에 있는 클래스일 수도, 이름공간일 수도 있다. 합칠 때 정한다.
            member.wants = owner
        if place:
            place.members.append(member)
            place.spans.append(span)
        elif member.wants:
            self.stray.append((member, span))
        else:
            name = self.file.split("/")[-1]
            self.wrong(one.line, f"{one.kind}:{one.name}", f"@{one.kind} {one.name}의 주인이 없다",
                       f'클래스 안에 있으면 그 클래스에 @class를 달고, 밖에 있으면 앞에 "@file {name}: 설명"을 적는다')


# @func read: 파일 하나를 읽어 [Read]로 돌려준다. 줄 번호는 모두 1부터다
# @param lang: 이 파일의 언어. [languages.py]의 language_of가 준 것
def read(file, text, lang):
    return _Reader(file, text, lang).read()
