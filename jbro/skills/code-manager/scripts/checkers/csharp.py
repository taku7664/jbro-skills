# @file csharp.py: C# 파일에서 밖에서 쓰는 형식과 멤버를 찾는다. 컴파일하지 않고 괄호와 낱말만 본다
import re
from dataclasses import dataclass

from checkers.shared import Declared, Walker, must_close, read_branches

_W = r"[^\W\d]\w*"
_NAME, _AT_NAME = re.compile(_W), re.compile(f"@?({_W})")
_MODIFIER = re.compile(r"(?:(?:public|private|protected|internal|static|readonly|volatile|virtual|override|abstract|sealed|extern|unsafe|new|ref|fixed)\b"
                       r"|(?:async|partial|required|file)\b(?!\s*[(=;,.<]))\s*")
_TYPE = re.compile(rf"(class|struct|interface|enum|record(?:\s+(?:class|struct))?)\s+@?({_W})")
# 연산자는 이름이 기호라서 헤더를 달지 않아도 된다.
_OPERATOR = re.compile(r"[^;{}()=]*?\boperator\b\s*(?:checked\s+)?(?:[^\s\w(]+|\w[^(]*|\(\s*\))\s*(?=\()")
_MEMBER = re.compile(rf"\s*((?:@?{_W}\s*(?:<[^()=;]*?>)?\s*\.\s*)*)@?(this(?=\s*\[)|{_W})")
_USING = re.compile(r"(?:global\s+)?using\s+(?:static\s+)?[^;(]+;|extern\s+alias\s+\w+\s*;")
_NAMESPACE = re.compile(r"namespace\s+[\w.@\s]+?\s*([{;])")
# 유니티가 부르는 함수
_BY_ENGINE = re.compile(r"(?:Awake|Start|Reset|(?:Late|Fixed)?Update|On(?:Enable|Disable|Destroy|GUI|Validate|DrawGizmos(?:Selected)?"
                        r"|Application(?:Quit|Pause|Focus)|(?:Trigger|Collision)(?:Enter|Exit|Stay)(?:2D)?))\Z")


@dataclass(frozen=True)
class _Scope:
    """선언이 들어 있는 곳. is_shared면 따로 안 적어도 공개다"""
    path: str = ""
    name: str = ""
    is_open: bool = True
    is_shared: bool = True
    has_base: bool = False


class _Finder(Walker):
    def __init__(self, code):
        super().__init__(code)
        self.is_unity = bool(re.search(r"\busing\s+Unity(?:Engine|Editor)\b", code))

    def angles(self, at):
        """<부터 짝이 맞는 >까지. 형에 올 수 없는 글자가 나오면 크기 비교로 보고 그 자리를 돌려준다"""
        depth, here = 0, at
        while hit := re.compile(r"[^\w@,.?:*\s]").search(self.code, here):
            here, sign = hit.start(), hit[0]
            if sign == "<":
                depth += 1
            elif sign == ">":
                depth -= 1
                if not depth:
                    return here + 1
            elif sign in "([":
                here = self.pairs[here]
            else:
                return at
            here += 1
        return at

    def past_angles(self, at):
        """형식 매개변수가 있으면 그 뒤. 없으면 그대로다"""
        return self.angles(self.skip(at)) if self.is_at(self.skip(at), "<") else at

    def type_end(self, at):
        """List<Dictionary<int, string>>[]?처럼 끝까지가 형 하나인 곳"""
        start = at
        while True:
            at = self.skip(at)
            if self.is_at(at, "("):
                at = self.after(at)
                break
            word = _AT_NAME.match(self.code, at)
            if not word:
                return start
            at = self.past_angles(word.end())
            following = self.skip(at)
            if self.is_at(following, "."):
                at = following + 1
            elif self.code.startswith("::", following):
                at = following + 2
            else:
                break
        while True:
            following = self.skip(at)
            if self.is_at(following, "?*"):
                at = following + 1
            elif self.is_at(following, "[") and re.fullmatch(r"[\s,]*", self.code[following + 1:self.pairs[following]]):
                at = self.after(following)
            else:
                return at

    def commas(self, start, end):
        """괄호와 형식 매개변수 밖에 있는 쉼표에서 나눈다"""
        found, at = [], start
        while at <= end:
            if at == end or self.code[at] == ",":
                if self.code[start:at].strip():
                    found.append((self.skip(start), at))
                start = at + 1
            elif at in self.pairs:
                at = self.pairs[at]
            elif self.code[at] == "<":
                at = max(at, self.angles(at) - 1)
            at += 1
        return found

    def put(self, kinds, name, owner, at, needs, is_param=False):
        self.items.append(Declared(kinds, name, owner.path, self.line_of(at), needs and owner.is_open, is_param))

    def declaration(self, at, end, owner):
        """선언 하나를 읽고 끝나는 자리를 돌려준다"""
        code = self.code
        while self.is_at(at, "["):
            at = self.skip(self.after(at))
        modifiers = set()
        while hit := _MODIFIER.match(code, at):
            modifiers.add(hit[0].strip())
            at = self.skip(hit.end())
        # 따로 안 적으면 클래스의 멤버는 비공개, 인터페이스의 멤버와 이름공간의 형식은 공개다.
        is_open = "file" not in modifiers and (bool(modifiers & {"public", "protected", "internal"}) or "private" not in modifiers and owner.is_shared)
        kind = _TYPE.match(code, at)
        if kind and not re.compile(r"record\s*\(").match(code, at):
            return self.type_declaration(kind, end, owner, is_open)
        if re.compile(r"delegate\b(?!\s*[*(])").match(code, at):
            back = self.skip(self.type_end(at + 8))
            if name := _NAME.search(code, back, back + 200):
                self.put(["class", "event"], name[0], owner, name.start(), is_open)
            return self.semicolon(at, len(code)) + 1
        return self.member(at, end, owner, is_open, "override" in modifiers)

    def type_declaration(self, hit, end, owner, is_open):
        kind, name = hit[1].split()[0], hit[2]
        here, params = self.past_angles(hit.end()), None
        if self.is_at(self.skip(here), "("):
            params = self.skip(here)
            here = self.after(params)
        body = here
        while body < end and self.code[body] not in "{;":
            body = self.after(body) if body in self.pairs else body + 1
        self.put(["class", "var"] if kind == "enum" else ["class"], name, owner, hit.end() - 1, is_open)
        inner = _Scope(f"{owner.path}.{name}" if owner.path else name, name, owner.is_open and is_open, kind == "interface",
                       self.code[here:body].lstrip().startswith(":"))
        # record의 괄호 안에 적은 것은 공개 변수다.
        for start, stop in self.commas(params + 1, self.pairs[params]) if kind == "record" and params is not None else ():
            words = re.sub(r"=[^=>][\s\S]*\Z", "", self.code[start:stop])
            if one := re.search(rf"@?({_W})\s*\Z", words):
                self.put(["var"], one[1], inner, start + one.start(), True, is_param=True)
        if not self.is_at(body, "{"):
            return body + 1
        if kind != "enum":
            self.inside(inner, body + 1, self.pairs[body])
        following = self.skip(self.after(body))
        return following + 1 if self.is_at(following, ";") else self.after(body)

    def member(self, at, end, owner, is_open, is_override):
        code = self.code
        operator = _OPERATOR.match(code, at, at + 400)
        stop = operator.end() if operator else at
        while stop < end:
            if self.is_at(stop, "(["):
                stop = self.pairs[stop]
            elif code[stop] in ";{" or code[stop] == "=" and not self.is_at(stop + 1, "="):
                break
            stop += 1
        if stop >= end:
            raise ValueError(f"{self.line_of(at)}번째 줄의 선언이 끝나지 않았다")
        is_block, is_arrow = code[stop] == "{", code.startswith("=>", stop)
        to = self.after(stop) if is_block else min(len(code), self.semicolon(stop, len(code)) + 1)
        if is_block:
            following = self.skip(to)
            if self.is_at(following, "=") and not self.is_at(following + 1, "=>"):
                to = min(len(code), self.semicolon(following, len(code)) + 1)
        if not owner.name or operator or code[at] == "~":
            return to
        maker = re.compile(rf"@?({_W})\s*\(").match(code, at, stop)
        if maker and maker[1] == owner.name:
            return to
        key = re.compile(r"(const|event)\s+").match(code, at)
        if key:
            at = key.end()
        back = self.type_end(at)
        named = _MEMBER.match(code, back, stop + 1)
        if not named or back == at:
            raise ValueError(f"{self.line_of(at)}번째 줄의 선언을 읽지 못했다")
        if named[2] == "this":
            return to
        place, needs = named.start(2), is_open and not is_override and not named[1]
        if self.is_at(self.skip(self.past_angles(named.end())), "(") and not key:
            self.put(["func"], named[2], owner, place, needs and not (self.is_unity and owner.has_base and bool(_BY_ENGINE.match(named[2]))))
            return to
        kinds = ["event"] if key and key[1] == "event" else ["var"]
        # int a = 1, b = 2;는 두 변수다.
        if code[stop] == ";" or code[stop] == "=" and not is_arrow:
            for start, _ in self.commas(place, to - 1):
                if one := _AT_NAME.match(code, start):
                    self.put(kinds, one[1], owner, start, needs)
        else:
            self.put(kinds, named[2], owner, place, needs)
        return to

    def inside(self, owner, at, end):
        at = self.skip(at)
        while at < end:
            at = self.skip(at + 1 if self.code[at] == ";" else self.declaration(at, end, owner))

    def block(self, at, end):
        at = self.skip(at)
        while at < end:
            using, named = _USING.match(self.code, at, at + 400), _NAMESPACE.match(self.code, at, at + 400)
            if self.code[at] == ";":
                at += 1
            elif using or named and named[1] == ";":
                at = (using or named).end()
            elif named:
                opened = named.end() - 1
                self.block(opened + 1, self.pairs[opened])
                at = self.after(opened)
            # 맨 위에 바로 적은 문장은 선언이 아니다.
            elif self.code[at] == "{" or re.compile(r"\[\s*(?:assembly|module)\s*:").match(self.code, at):
                at = self.after(at)
            else:
                at = self.declaration(at, end, _Scope())
            at = self.skip(at)


# @func find: 파일 하나의 선언을 모두 찾는다. 해석하지 못하면 오류를 낸다
def find(read):
    must_close(read, lambda one: one[-1] in "\"'{" and one != '"')
    code, skipped = read_branches(read.code)
    finder = _Finder(code)
    finder.block(0, len(code))
    return finder.items, skipped
