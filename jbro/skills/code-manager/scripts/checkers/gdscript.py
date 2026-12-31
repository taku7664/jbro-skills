# @file gdscript.py: 고도 스크립트에서 밖에서 쓰는 클래스, 신호, 변수, 함수를 찾는다
import re
from dataclasses import dataclass
from typing import Optional

from checkers.shared import Declared, cut_at, hold_place, lines_of, must_close, pairs_of

_DECLARED = re.compile(r"(?:static\s+)?(class_name|signal|const|enum|var|func|class)\b\s*([^\W\d]\w*)?")
_KINDS = {"class_name": ["class"], "class": ["class"], "signal": ["event"], "const": ["var"], "var": ["var"], "enum": ["var", "class"], "func": ["func"]}
# 선언 없이 클래스 바로 안에 적을 수 있는 것. 문자열만 있는 줄은 설명이다.
_PLAIN = re.compile(r"extends\b|pass\Z|\x02")
_MARK = re.compile(r"\s*@\w+\s*")


@dataclass(eq=False)
class _Scope:
    """클래스 하나의 안쪽. indent는 첫 줄을 봐야 안다"""
    owner: list
    indent: Optional[int] = None
    above: int = 0


class _Finder:
    def __init__(self, read):
        self.code, self.line_of = hold_place(read.code, read.strings), lines_of(read.code)
        self.items, self.scopes = [], [_Scope([], 0)]
        # 함수나 변수의 내용은 이 칸보다 안쪽에 있다.
        self.body = -1

    def put(self, kinds, name, owner, line, needs):
        self.items.append(Declared(kinds, name, ".".join(owner), line, needs))

    def sentence(self, given, at, indent):
        """문장 하나. 같은 줄에서 뒤따르는 문장까지 함수의 내용이면 참이다"""
        words = given
        # @export_range(0, 10) 같은 표시는 뗀다. 표시만 있는 줄도 있다.
        while hit := _MARK.match(words):
            end = hit.end()
            if words.startswith("(", end) and not hit[0][-1].isspace():
                end += pairs_of(words[end:])[0] + 1
            words = words[end:]
        start, words = at + len(given) - len(words.lstrip()), words.strip()
        if not words:
            return False
        line, owner, hit = self.line_of(start), self.scopes[-1].owner, _DECLARED.match(words)
        if not hit:
            if not _PLAIN.match(words):
                raise ValueError(f"{line}번째 줄은 클래스 바로 안에 올 수 없다: {words.split(chr(10))[0][:40]}")
            return False
        kind, name = hit.groups()
        if name:
            is_open = not any(one.startswith("_") for one in [*owner, name])
            self.put(_KINDS[kind], name, owner, line, is_open and not (kind == "func" and name.startswith("test_")))
        elif kind != "enum":
            raise ValueError(f"{line}번째 줄에 이름이 없다")
        else:
            # 이름 없는 enum의 값은 그냥 상수다.
            for one in re.finditer(r"(?:\A|,)\s*([^\W\d]\w*)", words[words.find("{") + 1:]):
                self.put(["var"], one[1], owner, line, False)
        if kind == "class":
            colon = words.find(":")
            if colon < 0:
                raise ValueError(f"{line}번째 줄의 끝에 콜론이 없다")
            self.scopes.append(_Scope([*owner, name], above=indent))
            if words[colon + 1:].strip():
                return self.sentence(words[colon + 1:], start + colon + 1, indent)
        elif kind == "func":
            if "(" not in words:
                raise ValueError(f"{line}번째 줄의 함수에 괄호가 없다")
            self.body = indent
            return True
        elif kind == "var":
            self.body = indent
        return False

    def row(self, row, at):
        """괄호와 줄 끝의 \\로 이어진 것을 합친 한 줄"""
        indent = len(re.match(r"[ \t]*", row)[0].replace("\t", "    "))
        # 함수의 내용이나 변수의 set, get
        if 0 <= self.body < indent:
            return
        self.body = -1
        while len(self.scopes) > 1 and indent <= self.scopes[-1].above:
            self.scopes.pop()
        now = self.scopes[-1]
        if now.indent is None:
            now.indent = indent
        if indent != now.indent:
            raise ValueError(f"{self.line_of(at)}번째 줄의 들여쓰기가 맞지 않는다")
        count = len(self.scopes)
        for one, gap in cut_at(row, ";"):
            if self.sentence(one, at + gap, indent):
                break
        # `class A: var a = 1`처럼 한 줄에 다 적은 클래스는 여기서 끝난다.
        if not re.search(r":\s*\Z", row):
            del self.scopes[count:]

    def read(self):
        depth, start, code = 0, 0, self.code + "\n"
        for hit in re.finditer(r"[()\[\]{}\n]", code):
            sign, at = hit[0], hit.start()
            if sign in "([{":
                depth += 1
            elif sign in ")]}":
                depth -= 1
            if sign != "\n" or depth or re.search(r"\\[ \t\r]*\Z", code[max(0, at - 9):at]):
                continue
            row, begin, start = re.sub(r"\\(?=\s*\n)", " ", code[start:at]), start, at + 1
            if row.strip():
                self.row(row, begin)
        return self.items


def _is_closed(one):
    sign = one[:3] if one.startswith(('"""', "'''")) else one[0]
    return len(one) >= len(sign) * 2 and one.endswith(sign)


# @func find: 파일 하나의 선언을 모두 찾는다. 해석하지 못하면 오류를 낸다
def find(read):
    must_close(read, _is_closed)
    pairs_of(read.code)
    return _Finder(read).read(), []
