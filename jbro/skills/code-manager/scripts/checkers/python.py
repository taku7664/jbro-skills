# @file python.py: 파이썬 파일에서 밖에서 쓰는 클래스, 함수, 변수를 찾는다
import re
from dataclasses import dataclass

from checkers.shared import Declared, cut_at, hold_place, must_close, pairs_of

_DEFINED = re.compile(r"(?:async\s+)?(def|class)\s+([^\W\d]\w*)")
_IS_NAME = re.compile(r"[^\W\d]\w*\Z")
_OF_SELF = re.compile(r"self\s*\.\s*([^\W\d]\w*)\Z")
_TYPED = re.compile(r"type\s+([^\W\d]\w*)\s*(?:\[|=)")
_BLOCK = re.compile(r"(?:async\s+(?:for|with)|if|elif|else|while|for|with|try|except|finally)\b")
# 시험 도구가 부르는 이름
_BY_RUNNER = re.compile(r"test|setUp|tearDown|setup_|teardown_|asyncSetUp|asyncTearDown")
_LISTED = re.compile(r"^__all__\s*(?::[^=\n]*)?(?:\+?=|\.extend\s*\()\s*[\[(]([^\])]*)[\])]", re.M)


def _colon_of(text):
    """문장 앞머리의 끝인 콜론. lambda의 콜론과 := 는 아니다"""
    depth = lambdas = 0
    for hit in re.finditer(r"[()\[\]{}]|(?<![\w.])lambda(?!\w)|:(?!=)", text):
        if hit[0] in "([{":
            depth += 1
        elif hit[0] in ")]}":
            depth -= 1
        elif depth:
            continue
        elif hit[0] == "lambda":
            lambdas += 1
        elif not lambdas:
            return hit.start()
        else:
            lambdas -= 1
    return -1


def _names_in(given):
    """`a, (b, *c)`에서 이름을 하나씩 꺼낸다. 짝이 안 맞는 괄호가 있으면 이름이 아니다"""
    one = re.sub(r"\A\*\s*", "", given.strip())
    if not one:
        return
    if one[0] not in "([" or one[-1] not in ")]":
        yield one
        return
    try:
        pairs_of(one[1:-1])
    except ValueError:
        # (a)[b] 같은 것은 이름이 아니다.
        return
    for part in cut_at(one[1:-1], ","):
        yield from _names_in(part.text)


def _targets_of(text):
    """값을 넣는 문장에서 값을 받는 이름. `a = b = 1`이면 둘 다다"""
    # lambda부터는 값이다. 그 안의 =는 매개변수의 기본값이다.
    value = re.search(r"(?<![\w.])lambda\b", text)
    sides = cut_at(text, "=", lambda i: not text.startswith("=", i + 1) and (not i or text[i - 1] not in "=!<>:") and (not value or i < value.start()))
    if len(sides) > 1 and re.search(r"(?:[+\-*/%&|^@]|<<|>>)\Z", sides[0].text):
        return []
    names, first = [], sides[0].text
    colon = _colon_of(first)
    if colon > 0:
        name = first[:colon].strip()
        if _IS_NAME.match(name) or _OF_SELF.match(name):
            names.append(name)
        sides = sides[1:]
    for side in sides[:-1]:
        for part in cut_at(side.text, ","):
            names.extend(_names_in(part.text))
    return names


def _turns_in(text):
    return text.count("\n") + text.count("\x01")


@dataclass(eq=False)
class _Entry:
    """콜론으로 연 묶음 하나"""
    kind: str
    indent: int
    name: str = ""
    is_match: bool = False
    is_enum: bool = False


class _Finder:
    def __init__(self, listed):
        self.listed, self.items, self.seen = listed, [], set()
        self.stack, self.levels, self.marks = [], [0], []
        # 뒤에 들여 쓴 줄이 와야 하는 줄 번호
        self.wants = None

    def is_block(self, words):
        # match와 case는 변수 이름으로도 쓴다.
        return bool(_BLOCK.match(words) or re.match(r"match\b(?!\s*[=:,.)])", words) and re.search(r":\s*\Z", words)
                    or re.match(r"case\b", words) and self.stack and self.stack[-1].is_match)

    def put(self, kinds, name, owner, line, needs=True):
        key = (*owner, name)
        if key in self.seen:
            return
        self.seen.add(key)
        is_open = not any(one.startswith("_") for one in key) and (bool(owner) or not self.listed or name in self.listed)
        self.items.append(Declared(kinds, name, ".".join(owner), line, needs and is_open))

    def visit(self, given, line, indent):
        """문장 하나. 콜론 뒤에 이어 쓴 문장은 그 안에 든 것으로 본다. 뒤에 들여 쓴 줄이 와야 하면 참이다"""
        words = given.strip()
        if not words:
            return False
        if words[0] == "@":
            self.marks.append(words)
            return False
        cut = next((i for i, one in enumerate(self.stack) if one.kind == "def"), None)
        outer = self.stack[:cut]
        owner, is_main = [one.name for one in outer if one.kind == "class"], any(one.kind == "main" for one in self.stack)
        defined = _DEFINED.match(words)
        if defined or self.is_block(words):
            return self.open_block(words, line, indent, defined, owner, cut is not None, is_main)
        self.marks = []
        typed = _TYPED.match(words)
        for one in [typed[1]] if typed else _targets_of(words):
            own = _OF_SELF.match(one)
            if cut is not None:
                if own and owner:
                    self.put(["var", "func"], own[1], owner, line)
            elif _IS_NAME.match(one):
                self.put(["var", "func", "class"], one, owner, line, not is_main and not (outer and outer[-1].is_enum))
        return False

    def open_block(self, words, line, indent, defined, owner, is_in_function, is_main):
        colon = _colon_of(words)
        if colon < 0:
            raise ValueError(f"{line}번째 줄의 끝에 콜론이 없다")
        entry = _Entry("block", indent, is_match=words.startswith("match"))
        if defined:
            kind, name = defined.groups()
            is_run = kind == "def" and _BY_RUNNER.match(name)
            if not is_in_function:
                kinds = ["class"] if kind == "class" else ["func", "var"] if any(re.search(r"property\b", one) for one in self.marks) else ["func"]
                self.put(kinds, name, owner, line, not is_main and not is_run and not any(re.search(r"\boverride\b", one) for one in self.marks))
            entry = _Entry(kind, indent, name, is_enum=kind == "class" and bool(re.search(r"\((?:.*[\s,.(])?\w*(?:Enum|Flag)\s*[,)]", words)))
            self.marks = []
        elif re.match(r"if\s+__name__\s*==", words):
            entry.kind = "main"
        self.stack.append(entry)
        rest = words[colon + 1:]
        if not rest.strip():
            return True
        self.sentences(rest, line + _turns_in(words[:colon + 1]), indent)
        del self.stack[self.stack.index(entry):]
        return False

    def sentences(self, given, line, indent):
        # `def f(): a; b`의 b도 함수 안이다.
        if _DEFINED.match(given.strip()) or self.is_block(given.strip()):
            return self.visit(given, line, indent)
        is_open = False
        for one, at in cut_at(given, ";"):
            is_open = self.visit(one, line + _turns_in(given[:at + len(one) - len(one.lstrip())]), indent)
        return is_open

    def sentence(self, given, line):
        if not given.replace("\\", "").strip():
            return
        indent = 0
        for sign in re.match(r"[ \t\f]*", given)[0]:
            indent = (indent // 8 + 1) * 8 if sign == "\t" else 0 if sign == "\f" else indent + 1
        if self.wants is not None:
            if indent <= self.levels[-1]:
                raise ValueError(f"{self.wants}번째 줄 아래에 들여 쓴 내용이 없다")
            self.levels.append(indent)
        while indent < self.levels[-1]:
            self.levels.pop()
        if indent != self.levels[-1]:
            raise ValueError(f"{line}번째 줄의 들여쓰기가 맞지 않는다")
        while self.stack and self.stack[-1].indent >= indent:
            self.stack.pop()
        self.wants = line if self.sentences(given, line, indent) else None

    def read(self, signs):
        depth, start, line, begin, signs = 0, 0, 1, 1, signs + "\n"
        for hit in re.finditer(r"[()\[\]{}\n\x01]", signs):
            sign, at = hit[0], hit.start()
            if sign in "([{":
                depth += 1
            elif sign in ")]}":
                depth -= 1
            else:
                line += 1
            if sign != "\n" or depth or signs.startswith("\\", at - 1):
                continue
            self.sentence(signs[start:at].replace("\\\n", " \n"), begin)
            start, begin = at + 1, line
        if self.wants is not None:
            raise ValueError(f"{self.wants}번째 줄 아래에 들여 쓴 내용이 없다")


def _is_closed(one):
    sign = re.match(r"\"\"\"|'''|\"|'", one)[0]
    return len(one) >= len(sign) * 2 and one.endswith(sign)


# @func find: 파일 하나의 선언을 모두 찾는다. 해석하지 못하면 오류를 낸다
def find(read):
    must_close(read, _is_closed)
    pairs_of(read.code)
    listed = {name for hit in _LISTED.finditer(read.plain) for name in re.findall(r"[\"']([^\"']+)[\"']", hit[1])}
    finder = _Finder(listed)
    # 문자열은 자리만 남긴다. 문자열 안의 줄바꿈은 문장의 끝이 아니다.
    finder.read(hold_place(read.code, read.strings))
    return finder.items, []
