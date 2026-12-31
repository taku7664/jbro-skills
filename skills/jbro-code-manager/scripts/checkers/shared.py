# @file shared.py: 검사기가 같이 쓰는 괄호와 줄 다루기
import re
from bisect import bisect_right
from dataclasses import dataclass
from functools import lru_cache
from typing import NamedTuple

_PAIR = {")": "(", "]": "[", "}": "{"}
_BRACKET = re.compile(r"[()\[\]{}]")
_SPACE = re.compile(r"\s*")


# @class Declared: 코드에서 찾은 선언 하나
@dataclass(eq=False)
class Declared:
    kinds: list  # @var kinds: 달 수 있는 헤더. 권하는 것부터 적는다
    name: str  # @var name: 이름
    owner: str  # @var owner: 바깥 클래스. 없으면 비어 있다
    line: int  # @var line: 선언한 줄
    needs: bool  # @var needs: 헤더가 꼭 있어야 하는지
    is_param: bool = False  # @var is_param: 클래스 헤더의 `@param`으로 적어도 되는지


# @class Cut: 나눈 글 한 조각
class Cut(NamedTuple):
    text: str  # @var text: 조각
    at: int  # @var at: 원래 글에서 시작하는 자리


# @func lines_of: 글자 자리를 1부터 세는 줄 번호로 바꾸는 함수를 만든다
def lines_of(text):
    starts = [0] + [hit.end() for hit in re.finditer("\n", text)]
    return lambda at: bisect_right(starts, at)


# @func pairs_of: 여는 괄호의 자리마다 닫는 괄호의 자리를 적는다. 짝이 안 맞으면 멈춘다
def pairs_of(code):
    pairs, opened = {}, []
    for hit in _BRACKET.finditer(code):
        at, sign = hit.start(), hit[0]
        if sign not in _PAIR:
            opened.append(at)
            continue
        if not opened or code[opened[-1]] != _PAIR[sign]:
            raise ValueError(f"{lines_of(code)(at)}번째 줄의 {sign}와 짝이 맞는 괄호가 없다")
        pairs[opened.pop()] = at
    if opened:
        raise ValueError(f"{lines_of(code)(opened[-1])}번째 줄의 {code[opened[-1]]}가 닫히지 않았다")
    return pairs


# @func must_close: 닫히지 않은 문자열이나 주석이 있으면 멈춘다
# @param is_closed: 문자열 조각 하나가 제대로 끝났는지 보는 함수
def must_close(read, is_closed):
    text = read.text
    for start, stop, _ in read.strings:
        if not is_closed(text[start:stop]):
            raise ValueError(f"{lines_of(text)(start)}번째 줄의 문자열이 닫히지 않았다")
    for start, stop, (opened, closed) in read.comments:
        if closed and (stop - start < len(opened) + len(closed) or not text.startswith(closed, stop - len(closed))):
            raise ValueError(f"{lines_of(text)(start)}번째 줄의 주석이 닫히지 않았다")


# @func hold_place: 지운 문자열 자리를 빈칸 대신 표시로 채운다. 문자열로 끝난 줄과 값이 없는 줄을 구분한다. 문자열 안의 줄바꿈은 줄의 끝이 아니다
def hold_place(code, strings):
    held, at = [], 0
    for start, stop, _ in strings:
        held.append(code[at:start])
        held.append(re.sub("[^\x01]", "\x02", code[start:stop].replace("\n", "\x01")))
        at = stop
    return "".join(held) + code[at:]


@lru_cache(maxsize=None)
def _stops(signs):
    return re.compile(r"[()\[\]{}" + re.escape(signs) + "]")


# @func cut_at: 괄호 밖에 있는 기호에서 글을 나눠 [Cut] 목록으로 돌려준다
# @param signs: 나눌 기호들
# @param is_cut: 그 자리에서 정말 나눌지 정하는 함수. 비우면 늘 나눈다
def cut_at(text, signs, is_cut=None):
    found, depth, start = [], 0, 0
    for hit in _stops(signs).finditer(text):
        at, sign = hit.start(), hit[0]
        if sign in "([{":
            depth += 1
        elif sign in ")]}":
            depth -= 1
        elif not depth and (not is_cut or is_cut(at)):
            found.append(Cut(text[start:at], start))
            start = at + 1
    found.append(Cut(text[start:], start))
    return found


# @func read_branches: #if는 첫 갈래만 남긴다. 두 갈래를 다 읽으면 괄호 짝이 안 맞는다. #if 0이면 다음 갈래를 읽는다
# @param text: 주석까지 있는 원래 글. 여러 줄 매크로의 줄 끝 \가 주석 안에 있을 수 있다
def read_branches(code, text=None):
    # 갈래마다 [지금 안 읽는지, 이미 읽은 갈래가 있는지]
    stack, skipped, left, is_going = [], [], [], False
    for at, (row, raw) in enumerate(zip(code.split("\n"), (text or code).split("\n"))):
        is_rest = is_going
        hit = None if is_rest else re.match(r"\s*#\s*(\w+)", row)
        is_going = bool(is_rest or hit) and bool(re.search(r"\\\s*\Z", raw))
        if hit:
            word, is_dead = hit[1], bool(re.match(r"\s*#\s*(?:el)?if\s+(?:false|0)\s*\Z", row))
            if word.startswith("if"):
                stack.append([is_dead, not is_dead])
            elif word.startswith("el") and stack:
                last = stack[-1]
                # 처음부터 안 읽는 바깥 갈래 안이면 따로 알리지 않는다.
                if last[1] and not last[0] and not any(one[0] for one in stack[:-1]):
                    skipped.append({"line": at + 1, "why": f"#{word} 갈래"})
                last[0] = last[1] or is_dead
                last[1] = last[1] or not is_dead
            elif word == "endif" and stack:
                stack.pop()
        left.append(" " * len(row) if is_rest or hit or any(one[0] for one in stack) else row)
    return "\n".join(left), skipped


# @class Walker: 괄호를 건너뛰며 코드를 읽는 검사기의 바탕
class Walker:
    # @func __init__: 읽을 코드를 정한다. 괄호 짝이 안 맞으면 멈춘다
    # @param code: 주석과 문자열을 지운 코드
    def __init__(self, code):
        self.code = code  # @var code: 읽을 코드
        self.pairs = pairs_of(code)  # @var pairs: 여는 괄호의 자리마다 닫는 괄호의 자리
        self.line_of = lines_of(code)  # @var line_of: 글자 자리를 줄 번호로 바꾸는 함수
        # @var items: 찾은 [Declared] 목록
        self.items = []

    # @func after: 여는 괄호의 짝 바로 다음 자리. 괄호가 아니면 글의 끝이다
    def after(self, at):
        return self.pairs.get(at, len(self.code)) + 1

    # @func skip: 빈칸을 건너뛴 자리
    # @param end: 여기를 넘어가지 않는다
    def skip(self, at, end=None):
        return _SPACE.match(self.code, at, len(self.code) if end is None else max(at, end)).end()

    # @func is_at: 그 자리에 이 글자 중 하나가 있는지
    def is_at(self, at, signs):
        return 0 <= at < len(self.code) and self.code[at] in signs

    # @func semicolon: 괄호 밖에서 처음 만나는 세미콜론. 없으면 end다
    def semicolon(self, at, end):
        while hit := _stops(";").search(self.code, at, max(at, end)):
            at = hit.start()
            if hit[0] == ";":
                return at
            at = self.pairs.get(at, at) + 1
        return end
