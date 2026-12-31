# @file script.py: 자바스크립트와 타입스크립트에서 다른 파일이 가져다 쓰는 선언과 그 멤버를 찾는다
# 하지 않는 일: 형식이 맞는지, 불러온 이름이 있는지는 보지 않는다. 타입스크립트 컴파일러가 한다.
import re

from checkers.shared import Declared, Walker, cut_at, hold_place, lines_of, must_close

_N = r"(?:[^\W\d]|\$)[\w$]*"
_WORD, _SPACE = re.compile(_N), re.compile(r"\s*")
_MEMBER = re.compile(r"((?:(?:public|private|protected|static|readonly|abstract|override|async|declare|accessor|get|set)\s+(?![(:=;?!,}]))*)"
                     rf"\*?\s*(#?{_N})\s*[?!]?\s*(<|\(|:|=(?!=)|;|,|\n|\}}|\Z)")
# 값이 아직 안 끝난 줄. 다음 줄로 이어진다.
_GOES_ON = re.compile(r"(?:[=+\-*/%&|^~!?:,.<(\[{]|(?<![\w$.])(?:return|typeof|new|await|in|of|instanceof|extends|implements|as|satisfies|keyof|void|delete"
                      r"|case|default|throw|yield|is|infer))\s*\Z")
_COMES_ON = re.compile(r"\s*(?:[=+*%&|^?:,.<>)\]}(\[`/]|-(?!-)|!=|(?:in|instanceof|as|satisfies|extends|implements|is)(?![\w$]))")
_FUNCTION = re.compile(rf"(?:async\s+)?(?:function\b|(?:<[^()]*>\s*)?\([\s\S]*?\)\s*(?::[^=]*)?=>|{_N}\s*=>)")
_ANGLE = re.compile(r"[(\[{<>;)\]}+*/%^!]|&&|\|\||==")
_FIELD = re.compile(rf"\s*(?:@[\w$.]+(?:\([^)]*\))?\s*)*((?:(?:public|private|protected|readonly|override)\s+)+)({_N})")
_MADE = re.compile(rf"(?:async\s+)?(class|function)(?![\w$])\s*\*?\s*({_N})?")
_PART = re.compile(rf"\s*(?:(?:async|get|set)\s+(?!\s*[(:,]))?\*?\s*({_N})\s*(:|\(|\Z)")
_EXPORTS = re.compile(rf"(?:(?:module\s*\.\s*)?exports)(?:\s*\.\s*({_N}))?\s*=(?!=)")
_INNER = re.compile(r"(?<![\w$.])(?:function|class)(?![\w$])")
_FILLED = re.compile(rf"(?<![\w$.])this\s*\.\s*(#?{_N})\s*=(?![=>])")
_MARK = re.compile(r"[\w$.]*")
_WHOLE_NAME = re.compile(_N + r"\Z")


class _Finder(Walker):
    def __init__(self, code):
        super().__init__(code)
        # given은 밖으로 내보낸 이름, filled는 this.이름 = 값으로만 본 멤버, bodies는 클래스의 본문과 인터페이스인지다.
        self.seen, self.given, self.filled, self.bodies = {}, set(), set(), {}

    def put(self, kinds, name, owner, at, needs, is_filled=False):
        old = self.seen.get((owner, name))
        if not old:
            self.seen[owner, name] = item = Declared(kinds, name, owner, self.line_of(at), needs)
            self.items.append(item)
            if is_filled:
                self.filled.add(item)
            return item
        # 같은 이름의 함수를 형식만 바꿔 여러 번 적거나, 값과 형식에 같은 이름을 쓴다. 헤더는 하나면 된다.
        # this.이름 = 값은 선언이 따로 있으면 선언을 따른다. private으로 선언하고 생성자에서 채운 것은 안쪽 것이다.
        if (old in self.filled) == is_filled:
            old.needs = old.needs or needs
        elif old in self.filled:
            old.kinds, old.line, old.needs = kinds, self.line_of(at), needs
            self.filled.discard(old)
        return old

    def word_at(self, at):
        hit = _WORD.match(self.code, at)
        return hit[0] if hit else ""

    def past_mark(self, at):
        """@표시와 그 괄호를 건너뛴 자리"""
        at = _MARK.match(self.code, self.skip(at + 1)).end()
        return self.after(at) if self.is_at(at, "(") else at

    def angle_of(self, at):
        """<로 시작하는 형식 매개변수의 끝. 크기를 비교하는 <면 -1이다"""
        depth = 0
        while hit := _ANGLE.search(self.code, at):
            at, sign = hit.start(), hit[0]
            if at in self.pairs:
                at = self.pairs[at]
            elif sign == "<":
                depth += 1
            elif sign != ">":
                return -1
            elif self.code[at - 1] != "=":
                depth -= 1
                if not depth:
                    return at
            at += 1
        return -1

    def is_break(self, at, start):
        code = self.code
        return code[at] == "\n" and not _GOES_ON.search(code[max(start, at - 40):at]) and not _COMES_ON.match(code, at, at + 400)

    def end_of(self, start, to, cut=""):
        """문장의 끝. 세미콜론이 없으면 이어질 수 없는 줄에서 끝난다. cut을 주면 그 기호에서도 끝난다"""
        i, find = start, re.compile(r"[(\[{<;\n" + cut + "]")
        while i < to and (hit := find.search(self.code, i, to)):
            i, sign = hit.start(), hit[0]
            if i in self.pairs:
                i = self.pairs[i]
            elif sign == "<":
                i = max(i, self.angle_of(i))
            elif sign == "=":
                if not self.is_at(i + 1, "=>"):
                    return i
            elif sign != "\n" or self.is_break(i, start):
                return i
            i += 1
        return to

    def body_of(self, at, to):
        """클래스나 인터페이스의 본문이 열리는 자리. 없으면 -1이다"""
        while at < to and (hit := re.compile(r"[(\[{<;]").search(self.code, at, to)):
            at, sign = hit.start(), hit[0]
            if sign == "{":
                return at
            if sign == ";":
                return -1
            at = (self.pairs[at] if at in self.pairs else max(at, self.angle_of(at))) + 1
        return -1

    def body_in(self, at, to):
        """메서드의 본문. 선언만 있으면 -1이다"""
        i = self.skip(at, to)
        if self.is_at(i, "{"):
            return i
        if not self.is_at(i, ":"):
            return -1
        i += 1
        while i < to and (hit := re.compile(r"[(\[{<;\n]").search(self.code, i, to)):
            i, sign = hit.start(), hit[0]
            # 앞이 형식을 잇는 기호면 { }도 형식이다.
            if sign == "{" and not re.search(r"(?:[:|&<,(]|=>)\s*\Z", self.code[at:i]):
                return i
            if i in self.pairs:
                i = self.pairs[i]
            elif sign == "<":
                i = max(i, self.angle_of(i))
            elif sign == ";" or self.is_break(i, at):
                return -1
            i += 1
        return -1

    def names_of(self, at, to):
        """{ a, b: c, d = 1, ...e }나 [a, b]에서 새로 만드는 (이름, 자리)"""
        start = self.skip(at, to)
        if not self.is_at(start, "{["):
            name = self.code[start:to].strip()
            return [(name, start)] if _WHOLE_NAME.match(name) else []
        found, signs = [], "=:" if self.code[start] == "{" else "="
        for one, gap in cut_at(self.code[start + 1:self.pairs[start]], ","):
            begin, until = 0, len(one)
            for _, here in cut_at(one, signs)[1:]:
                if one[here - 1] == "=":
                    until = here - 1
                    break
                begin = here
            lead = re.match(r"\s*(?:\.\.\.\s*)?", one[begin:until]).end()
            found.extend(self.names_of(start + 1 + gap + begin + lead, start + 1 + gap + until))
        return found

    def members(self, start, to, owner, is_open, is_shape):
        """클래스와 인터페이스의 멤버"""
        code, i, is_fresh, last = self.code, start, True, ""
        while i < to:
            sign = code[i]
            if sign.isspace():
                if sign == "\n" and (not last or last not in "=+-*/&|?:,.<("):
                    is_fresh = True
                i += 1
                continue
            if sign in ";,":
                is_fresh, last = True, sign
                i += 1
                continue
            if sign == "@" and is_fresh:
                i = self.past_mark(i)
                continue
            if is_fresh and (not last or last not in "=+-&|?:.<>"):
                hit = _MEMBER.match(code, i)
                if hit and hit.end() <= to + 1:
                    i, is_fresh, last = self.member(hit, to, owner, is_open, is_shape), False, "x"
                    continue
            if is_fresh and re.compile(r"static\s*\{").match(code, i):
                opened = code.index("{", i)
                self.own(opened, self.pairs[opened], owner, is_open)
            is_fresh = False
            if i in self.pairs:
                i = self.pairs[i] + 1
                last = code[i - 1]
                is_fresh = last == "}"
            elif sign == "<" and self.angle_of(i) > 0:
                i, last = self.angle_of(i) + 1, "x"
            else:
                word = re.compile(r"[\w$]+").match(code, i)
                i, last = (word.end(), "x") if word else (i + 1, sign)

    def member(self, hit, to, owner, is_open, is_shape):
        """멤버 하나를 적고 이어서 볼 자리를 돌려준다"""
        modifiers, name, sign = hit.groups()
        said, at, is_call = modifiers.split(), hit.start(3), sign in ("(", "<")
        if name == "constructor" and is_call:
            self.fields(at, owner, is_open)
        # 인터페이스의 new(...)는 만드는 방법이지 멤버가 아니다.
        elif not (is_shape and name == "new" and is_call):
            is_function = is_call or sign == "=" and _FUNCTION.match(self.code, self.skip(at + 1), at + 400)
            kinds = ["var", "func"] if "get" in said or "set" in said or not is_function else ["func", "var"]
            self.put(kinds, name, owner, hit.start(2), is_open and "private" not in said and "override" not in said and name[0] not in "#_")
        if not is_call:
            return at
        if sign == "<":
            at = self.angle_of(at) + 1 or at + 1
        at = self.skip(at, to)
        if self.is_at(at, "("):
            at = self.after(at)
            opened = self.body_in(at, to)
            if opened > 0:
                self.own(opened, self.pairs[opened], owner, is_open)
        return at

    def fields(self, at, owner, is_open):
        """constructor(public name: string)은 멤버도 만든다"""
        if not self.is_at(at, "("):
            return
        for one, gap in cut_at(self.code[at + 1:self.pairs[at]], ","):
            if hit := _FIELD.match(one):
                self.put(["var", "func"], hit[2], owner, at + 1 + gap + hit.start(2),
                         is_open and not re.search(r"\b(?:private|override)\b", hit[1]) and not hit[2].startswith("_"))

    def own(self, start, to, owner, is_open):
        """메서드 안에서 this.이름 = 값으로 만든 멤버. 안쪽 function과 class의 this는 다른 것이다"""
        inner = self.code[start:to]
        if "this" not in inner:
            return
        opened = [self.body_of(start + hit.end(), to) for hit in _INNER.finditer(inner)]
        for hit in _FILLED.finditer(inner):
            at = start + hit.start()
            if not any(0 < one < at < self.pairs[one] for one in opened):
                self.put(["var", "func"], hit[1], owner, at, is_open and hit[1][0] not in "#_", is_filled=True)

    def make_class(self, name, owner, at, after, to, is_open, is_shape=False):
        opened, item = self.body_of(after, to), self.put(["class"], name, owner, at, is_open)
        if opened < 0:
            return after
        self.bodies.setdefault(item, (opened + 1, self.pairs[opened], is_shape))
        return self.after(opened)

    def put_value(self, name, owner, at, value, to, is_open):
        """값 하나. 클래스를 바로 만들면 클래스로 본다"""
        start = self.skip(value, to)
        if re.compile(r"class(?![\w$])").match(self.code, start, to):
            self.make_class(name, owner, at, start + 5, to, is_open)
        else:
            self.put(["func", "var", "class"] if _FUNCTION.match(self.code, start, to) else ["var", "func", "class"], name, owner, at, is_open)

    def variables(self, start, to, owner, is_open):
        at = self.skip(start, to)
        while at < to:
            until = self.end_of(at, to, ",")
            equal, first = self.end_of(at, until, "="), self.skip(at, until)
            is_taken_apart = self.is_at(first, "{[")
            typed = None if is_taken_apart else re.compile("[:!]").search(self.code, at, equal)
            for name, here in self.names_of(at, self.after(first) if is_taken_apart else typed.start() if typed else equal):
                if equal < until and not is_taken_apart:
                    self.put_value(name, owner, here, equal + 1, until, is_open)
                else:
                    self.put(["var", "func", "class"], name, owner, here, is_open)
            if not self.is_at(until, ","):
                return until
            at = self.skip(until + 1, to)
        return to

    def give_value(self, name, at, to):
        """밖으로 내보내는 값. 이름이면 그 선언을, 값이면 값 자체를 내보낸다"""
        start = self.skip(at, to)
        value = self.code[start:to].strip()
        if _WHOLE_NAME.match(value) and value not in ("true", "false", "null", "undefined", "this"):
            self.given.add(value)
            return
        made = _MADE.match(value)
        called = made[2] if made and made[2] and made[2] != "extends" else name
        if called:
            self.put_value(called, "", start, start, to, True)
        if name or not self.is_at(start, "{"):
            return
        for one, gap in cut_at(self.code[start + 1:self.pairs[start]], ","):
            begin, part = start + 1 + gap, _PART.match(one)
            if not part:
                continue
            if part[2] == ":":
                self.give_value(part[1], begin + part.end(), begin + len(one))
            elif part[2] == "(":
                self.put(["func", "var"], part[1], "", begin + part.start(1), True)
            else:
                self.given.add(part[1])

    def walk(self, at, to, owner):
        """문장을 차례로 본다. 이름공간 안이면 owner가 있다"""
        at = self.skip(at, to)
        while at < to:
            at = self.skip(self.past_mark(at) if self.code[at] == "@" else self.statement(at, to, owner), to)

    def statement(self, at, to, owner):
        """문장 하나를 읽고 다음 문장의 자리를 돌려준다"""
        code, start, word, is_out = self.code, at, self.word_at(at), False
        if word == "export":
            is_out = True
            at = self.skip(at + 6, to)
            word = self.word_at(at)
            if word == "default":
                return self.default(self.skip(at + 7, to), to, owner)
            if self.is_at(at, "{") or word == "type" and self.is_at(self.skip(at + 4), "{"):
                return self.export_list(code.index("{", at), to)
            if self.is_at(at, "="):
                end = self.end_of(at + 1, to)
                self.give_value("", at + 1, end)
                return end + 1
        at, word = self.past_modifiers(at, word, to)
        if word in ("function", "class"):
            return self.function_or_class(at, word, to, owner, is_out)
        place = self.skip(at + len(word))
        named = self.word_at(place)
        after = place + len(named)
        if word == "interface" and named and re.compile(r"\s*(?:[<{]|extends\b)").match(code, after):
            return self.make_class(named, owner, place, after, to, is_out, True)
        if word == "type" and named and re.compile(r"\s*(?:=(?!=)|<)").match(code, after):
            self.put(["class", "var"], named, owner, place, is_out)
            return self.end_of(after, to) + 1
        if word == "enum" and named or word == "const" and named == "enum":
            name_at = place if word == "enum" else self.skip(place + 4)
            self.put(["class", "var"], self.word_at(name_at), owner, name_at, is_out)
            return self.after(code.find("{", name_at))
        if word in ("namespace", "module") and named and re.compile(r"[\s.\w$]*\{").match(code, place):
            opened = code.index("{", place)
            self.put(["class", "var"], named, owner, place, is_out)
            self.walk(opened + 1, self.pairs[opened], f"{owner}.{named}" if owner else named)
            return self.after(opened)
        if word in ("const", "let", "var"):
            return self.variables(at + len(word), to, owner, is_out) + 1
        return self.other(start, at, word, to, owner)

    def past_modifiers(self, at, word, to):
        while word in ("declare", "abstract", "async") and re.compile(r"[ \t]+(?:[^\W\d]|\$)").match(self.code, at + len(word)):
            at = self.skip(at + len(word), to)
            word = self.word_at(at)
        return at, word

    def default(self, at, to, owner):
        """export default 뒤에 온 것"""
        start = at
        at, word = self.past_modifiers(at, self.word_at(at), to)
        if word in ("function", "class"):
            return self.function_or_class(at, word, to, owner, True)
        end = self.end_of(at, to)
        if _WHOLE_NAME.match(self.code[at:end].strip()):
            self.given.add(self.code[at:end].strip())
        return max(start, end) + 1

    def export_list(self, opened, to):
        """export { a, b as c }. from이 뒤에 있으면 다른 파일의 것이다"""
        end = self.end_of(self.after(opened), to)
        if not re.match(r"\s*from\b", self.code[self.after(opened):end]):
            for one in self.code[opened + 1:self.pairs[opened]].split(","):
                name = re.split(r"\s+as\s+", re.sub(r"\Atype\s+(?!as\b)", "", one.strip()))[0]
                if name:
                    self.given.add(name)
        return end + 1

    def function_or_class(self, at, word, to, owner, is_out):
        place = self.skip(at + len(word), to)
        if word == "function" and self.is_at(place, "*"):
            place = self.skip(place + 1, to)
        named = self.word_at(place)
        if word == "class":
            if named and named not in ("extends", "implements"):
                return self.make_class(named, owner, place, place + len(named), to, is_out)
            opened = self.body_of(at + 5, to)
            return at + 5 if opened < 0 else self.after(opened)
        if named:
            self.put(["func", "var"], named, owner, place, is_out)
        opened = self.code.find("(", at)
        after = at + 8 if opened < 0 else self.after(opened)
        body = -1 if opened < 0 else self.body_in(after, to)
        return self.after(body) if body > 0 else self.end_of(after, to) + 1

    def other(self, start, at, word, to, owner):
        """exports.이름 = 값이거나, 선언이 아니라서 건너뛸 문장"""
        outs, value = {}, at
        while not owner and (hit := _EXPORTS.match(self.code, value)):
            outs[hit[1] or ""] = True
            value = self.skip(hit.end(), to)
        if outs:
            end = self.end_of(value, to)
            # exports.a = exports.b = 값이면 둘 다 내보낸다. void 0은 자리만 잡아 둔 것이다.
            if not re.match(r"void 0\s*\Z", self.code[value:end]):
                for name in outs:
                    self.give_value(name, value, end)
            return end + 1
        # 나머지 문장은 건너뛴다. if나 for의 본문 뒤에는 새 문장이 온다.
        if at in self.pairs:
            return self.after(at)
        if word in ("if", "for", "while", "switch", "try", "catch", "finally", "else", "do", "with"):
            return at + len(word)
        if self.is_at(at, ";"):
            return at + 1
        return max(start + 1, self.end_of(at + (len(word) or 1), to) + 1)


def _is_closed(one):
    if one[0] in "\"'":
        return len(one) > 1 and one[-1] == one[0]
    return one[0] not in "`}" or one.endswith(("`", "${")) and one != "`"


# @func find: 파일 하나의 선언을 모두 찾는다. 해석하지 못하면 오류를 낸다
def find(read):
    # `글${값`처럼 중괄호 안에서 끝난 것도 본다.
    holes = [one for one in (read.text[start:stop] for start, stop, _ in read.strings) if one[0] in "`}"]
    if sum(one.endswith("${") for one in holes) != sum(one[0] == "}" for one in holes):
        raise ValueError("`로 연 문자열이 닫히지 않았다")
    must_close(read, _is_closed)
    finder = _Finder(hold_place(read.code, read.strings))
    # 여러 줄 문자열의 줄바꿈은 표시로 바뀌었으니 줄 번호는 원래 글에서 센다.
    finder.line_of = lines_of(read.code)
    finder.walk(0, len(finder.code), "")
    for name in finder.given:
        if item := finder.seen.get(("", name)):
            item.needs = True
    # 멤버는 클래스가 밖으로 나가는지 정해진 뒤에 본다.
    for item, (start, stop, is_shape) in finder.bodies.items():
        finder.members(start, stop, f"{item.owner}.{item.name}" if item.owner else item.name, item.needs, is_shape)
    return sorted(finder.items, key=lambda one: one.line), []
