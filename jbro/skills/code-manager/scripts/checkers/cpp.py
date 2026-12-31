# @file cpp.py: C와 C++ 파일에서 클래스, 함수, 변수를 찾는다. 헤더 파일에 있는 것만 밖에서 쓴다고 본다
# 하지 않는 일: 매크로를 풀지 않는다. 매크로가 만드는 이름은 모른다.
import re
from dataclasses import dataclass, replace

from checkers.shared import Declared, Walker, hold_place, lines_of, must_close, read_branches

_N = r"[^\W\d]\w*"
_PATH = rf"(?:{_N}\s*(?:<[^;{{}}()]*>)?\s*::\s*)*~?{_N}"
_NAME, _IS_HEADER = re.compile(_N), re.compile(r"\.(?:h|hh|hpp|hxx|inl|ipp)\Z", re.I)
# 이름을 만들지 않는 문장
_PASSED = re.compile(r"(?:using|friend|static_assert|_Static_assert|asm|__asm|import|module|return|goto|namespace\s+\w+\s*=|extern\s+template)\b"
                     r"|namespace\s+\w+\s*=")
_SPECIFIER = re.compile(r"(?:(?:inline|static|virtual|constexpr|consteval|constinit|const|volatile|mutable|extern|thread_local|register|typedef|export"
                        r"|typename|__forceinline|__inline|__extension__)\b(?:\s*\x02+)?|explicit\b)\s*")
# 괄호가 붙지만 함수 이름이 아닌 말
_WITH_PAREN = re.compile(r"(?:\A|\W)(?:alignas|_Alignas|__declspec|__attribute__|__attribute|decltype|typeof|__typeof__|noexcept|explicit|throw|requires|sizeof)\s*\Z")
_MACRO = re.compile(r"_*[A-Z][A-Z0-9_]*[A-Z0-9_]\b")
_MACRO_LAST = re.compile(r"\W[A-Z][A-Z0-9_]+\s*\Z")
# 함수를 가리키는 변수의 첫 괄호 속. (*done)이나 (STDCALL *done)
_POINTER = re.compile(rf"\s*(?:(?:__\w+|[A-Z][A-Z0-9_]*)\s+)?(?:{_N}\s*::\s*)*[*&]+\s*(?:const\s+)?({_N})?")
# 형을 이루는 말과, 형도 이름도 아닌 말
_BUILT_IN = frozenset("unsigned signed long short int char float double void bool auto wchar_t".split())
_NO_TYPE = frozenset("struct enum class union const volatile static extern inline constexpr typename mutable thread_local register".split())
_INNER_SPACE = frozenset("detail details internal impl".split())
# 선언 앞에 혼자 붙은 매크로 뒤에 올 수 있는 것
_AFTER_LABEL = re.compile(r"(?:(?:public|private|protected|signals|Q_SIGNALS)\b[^;{(]*:(?!:)|(?:inline\s+)?namespace\b|extern\s*\x02+\s*\{)")
_AFTER_MACRO = re.compile(r"(?:typedef|template|enum|class|struct|union|static|inline|virtual|extern|constexpr)\b")
_TYPE = re.compile(r"(enum(?:\s+(?:class|struct))?|class|struct|union|__interface)\b")
_ONLY_NAME = re.compile(rf"\s*(?:[A-Z][A-Z0-9_]+\s+)?{_PATH}\s*(?:<[\s\S]*>)?\s*(?::[^:][\s\S]*)?\Z")
_LAST_PATH = re.compile(rf"({_PATH})\s*(<[\s\S]*>)?\s*\Z")
_ARGS = r"\s*\((?:[^()]|\([^()]*\))*\)"
# 묶음 뒤에 이어 적은 변수 이름
_GIVEN = re.compile(rf"(?:\s*(?:const\b|__\w+(?:{_ARGS})?|[A-Z][A-Z0-9_]*(?:{_ARGS}|(?=\s+[^\W\d]|\s+\*))))*[\s*&]*({_N})")
_OPERATOR = re.compile(r"[^;{}=]*?(?<!\w)operator\s*(?:\(\s*\)|\[\s*\]|\x02+\s*[^\W\d]\w*|[^\s\w(]+|[^\W\d][^(;]*?)\s*(?=\()")
_WRAPPED_TYPE = re.compile(rf"[\s*&]*(?:{_N}[\s*&]+)*{_PATH}\s*\(")
_MADE_TYPE = re.compile(rf"[\s*&]*(?!(?:const|volatile|noexcept|override|final|try|throw|requires)\b)(?![A-Z][A-Z0-9_]*\b){_N}\s*[;=,\[]")
_MAKER = re.compile(rf"({_N})\s*(?:<[\s\S]*>)?\s*::\s*\1\Z")
_MORE = re.compile(rf",[\s*&]*({_N})")
_VARIABLE = re.compile(rf"[\s*&]*(?:const\s+)?(?:\(\s*\*\s*)?({_N})")
_ACCESS = re.compile(r"(public|private|protected|signals|Q_SIGNALS)\b(?:\s+\w+)?\s*:(?!:)")
_SPACE = re.compile(rf"(?:export\s+)?(?:inline\s+)?namespace\b((?:\s*\[\[[^{{]*?\]\])?\s*(?:[A-Z][A-Z0-9_]*\s+)?(?:(?:inline\s+)?{_N}(?:\s*::\s*|(?!\w)))*)\s*\{{")
_LINKED = re.compile(r"extern\s*\x02+\s*\{")


def _without_tail(head):
    """int count SHOP_ALIGNED;처럼 변수 이름 뒤에 붙은 매크로를 뗀다. 형과 이름이 앞에 다 있을 때만 매크로로 본다"""
    cut = re.match(rf"([\s\S]*?)({_N})\s+_*[A-Z][A-Z0-9_]+\s*\Z", head)
    if not cut or cut[2] in _BUILT_IN or cut[2] in _NO_TYPE:
        return head
    has_type = re.search(r"[*&>]\s*\Z", cut[1]) or any(not _MACRO.match(one) and one not in _NO_TYPE for one in _NAME.findall(cut[1]))
    return cut[1] + cut[2] if has_type else head


def _blank(hit):
    return " " * len(hit[0])


def _class_words(words):
    """class와 {나 : 사이에서 이름만 남긴다. class Cart SHOP_FINAL처럼 이름 뒤에 붙은 매크로는 이름이 아니다"""
    words = re.sub(r"\[\[[\s\S]*?\]\]", _blank, words)
    words = re.sub(r"(?:\b(?:final|abstract|sealed)\b\s*)+\Z", _blank, words)
    words = re.sub(r"([\w>]\s+)[A-Z0-9_]*(?:FINAL|SEALED|ABSTRACT)\s*\Z", r"\1", words)
    return re.sub(r"((?:\A|\s)(?!_)(?![A-Z][A-Z0-9_]*\s)\w+\s+)[A-Z][A-Z0-9_]*[A-Z0-9]\s*\Z", r"\1", words)


@dataclass(frozen=True)
class _Scope:
    """선언이 들어 있는 곳"""
    path: str = ""
    name: str = ""
    is_open: bool = True
    is_public: bool = True
    is_class: bool = False
    is_signal: bool = False


def _joined(*names):
    return ".".join(one for one in names if one)


class _Finder(Walker):
    def __init__(self, code, is_header):
        super().__init__(code)
        self.is_header, self.seen = is_header, {}

    def angle_of(self, at):
        """템플릿 <의 짝. 크기를 비교하는 <면 -1이다"""
        depth, code = 0, self.code
        while hit := re.compile(r"[(\[<>;{}]").search(code, at):
            at, sign = hit.start(), hit[0]
            if sign in "([":
                at = self.pairs[at]
            elif sign == "<":
                depth += 1
            elif sign != ">":
                return -1
            elif code[at - 1] != "-":
                depth -= 1
                if not depth:
                    return at
            at += 1
        return -1

    def seek(self, at, end, signs):
        """괄호와 <> 밖에서 처음 만나는 기호. ::와 ->는 건너뛴다"""
        code, find = self.code, re.compile(r"::|->|[(\[{<" + re.escape(signs) + "]")
        while at < end and (hit := find.search(code, at, end)):
            at, sign = hit.start(), hit[0]
            if code.startswith(("::", "->"), at):
                at += 1
            elif sign in signs:
                return at
            elif sign == "<":
                before = code[max(0, at - 40):at]
                if re.search(r"\w\s*\Z", before) and not re.search(r"operator\s*\Z", before[-12:]):
                    to = self.angle_of(at)
                    at = to if 0 < to < end else at
            else:
                at = self.pairs[at]
            at += 1
        return end

    def put(self, kinds, name, scope, at, needs):
        needs = self.is_header and needs and scope.is_open
        old = self.seen.get((scope.path, name))
        if old:
            old.needs = old.needs or needs
            return
        self.seen[scope.path, name] = item = Declared(kinds, name, scope.path, self.line_of(at), needs)
        self.items.append(item)

    def put_named(self, kinds, full, scope, at, needs):
        """이름이 Cart::pay면 다른 곳에 선언한 것을 여기서 구현한 것이다"""
        names = [one.strip() for one in re.sub(r"<[\s\S]*?>(?=\s*::)", "", full).split("::") if one.strip()]
        name = names.pop() if names else ""
        if not name or name.startswith("~") or name == scope.name or names and name == names[-1]:
            return
        if names:
            self.put(kinds, name, _Scope(_joined(scope.path, *names), is_open=False), at, False)
        else:
            self.put(kinds, name, scope, at, needs and not name.startswith("_"))

    def variables(self, start, end, scope, first, at):
        """쉼표로 이어 적은 변수들. start는 첫 이름이 끝난 자리다"""
        self.put_named(["var", "class"], first, scope, at, scope.is_public)
        i = self.seek(start, end, ",")
        while i < end:
            if hit := _VARIABLE.match(self.code, i + 1, end):
                self.put(["var", "class"], hit[1], scope, hit.start(1), scope.is_public)
            i = self.seek(i + 1, end, ",")

    def more_types(self, start, end, scope):
        """typedef에 쉼표로 이어 적은 이름들"""
        i = self.seek(start, end, ",")
        while i < end:
            if more := _MORE.match(self.code, i, end):
                self.put(["class", "var"], more[1], scope, i, False)
            i = self.seek(i + 1, end, ",")

    def tail_of(self, at, end):
        """함수의 괄호 뒤에서 (본문이나 선언이 끝나는 자리, 그 사이의 말)을 돌려준다"""
        code, i = self.code, at
        while i < end:
            sign = code[i]
            if code.startswith(("::", "->"), i):
                i += 1
            elif sign == ";":
                return i + 1, code[at:i]
            elif sign == "{":
                return self.after(i), code[at:i]
            elif sign == "=":
                return self.semicolon(i, end) + 1, code[at:i]
            elif sign == ":":
                return self.maker_end(i + 1, end), code[at:i]
            elif sign == "<" and self.angle_of(i) > 0:
                i = self.angle_of(i)
            elif i in self.pairs:
                i = self.pairs[i]
            i += 1
        return end, code[at:end]

    def maker_end(self, at, end):
        """생성자의 초기화 목록. 이름마다 (…)나 {…}가 붙고, 그다음 {가 본문이다"""
        while at < end:
            opened = self.seek(at, end, "({;")
            if opened >= end or self.code[opened] == ";":
                return opened + 1
            following = self.skip(self.after(opened))
            if self.code[opened] == "{" and not self.code[at:opened].strip():
                return self.after(opened)
            at = self.skip(following + 3) if self.code.startswith("...", following) else following
            if self.is_at(at, ","):
                at += 1
        return end

    def lead(self, at, end):
        """선언 앞에 붙은 표시와 매크로를 뗀다. (선언의 자리, 끝난 자리, typedef인지, 매크로가 있었는지)이고 선언이 없으면 앞이 None이다"""
        code, is_typedef, has_lead = self.code, False, False
        while True:
            at = self.skip(at, end)
            if code.startswith("[[", at):
                at = self.after(at)
                continue
            near = code[at:at + 120]
            if template := re.match(r"template\s*<", near):
                to = self.angle_of(at + template.end() - 1)
                if to < 0:
                    raise ValueError(f"{self.line_of(at)}번째 줄의 <가 닫히지 않았다")
                at = to + 1
                continue
            if pragma := re.match(r"(?:__pragma|_Pragma)\s*(?=\()", near):
                at = self.after(at + pragma.end())
                if not code[at:end].strip():
                    return None, end, is_typedef, has_lead
                continue
            if re.match(r"extern\s+template\b", near):
                return None, self.semicolon(at, end) + 1, is_typedef, has_lead
            if specifier := _SPECIFIER.match(near):
                is_typedef = is_typedef or near.startswith("typedef")
                at += specifier.end()
                if specifier[0].startswith("explicit") and self.is_at(at, "("):
                    at = self.after(at)
                continue
            macro = _MACRO.match(near)
            if not macro:
                break
            stop = at + macro.end()
            opened = self.skip(stop)
            if self.is_at(opened, "("):
                # Q_OBJECT나 UPROPERTY(...)처럼 선언 앞에 붙인 매크로
                behind = self.skip(self.after(opened), end)
                if behind < end and code[behind] in "([" and _POINTER.match(code[opened + 1:self.pairs[opened]]):
                    break
                if behind < end and code[behind] not in ";{:=":
                    at, has_lead = behind, True
                    continue
                if not self.is_at(opened + 1, "*"):
                    following = self.skip(self.after(opened))
                    to = self.after(following) if self.is_at(following, "{") else self.tail_of(following, end)[0] if self.is_at(following, ":") \
                        else self.semicolon(following, end) + 1
                    return None, to, is_typedef, has_lead
            # 혼자 한 줄을 쓰거나 class, typedef 앞에 붙은 매크로
            following = self.skip(stop, end)
            later = code[following:following + 200]
            if _AFTER_LABEL.match(later):
                return None, stop, is_typedef, has_lead
            if "\n" in code[stop:following] and re.match(r"[^\W\d]|\[", later) or _AFTER_MACRO.match(later):
                at, has_lead = following, True
                continue
            break
        return at, at, is_typedef, has_lead

    def statement(self, start, end, scope):
        """문장 하나를 읽고 끝나는 자리를 돌려준다"""
        code = self.code
        at, to, is_typedef, has_lead = self.lead(start, end)
        if at is None:
            return to
        rest = code[at:min(end, at + 400)]
        if not rest or rest[0] == ";":
            return at + 1
        if made := re.match(rf"using\s+({_N})[^=;]*=", rest) or re.match(rf"concept\s+({_N})", rest):
            self.put(["class", "var"], made[1], scope, at, False)
            return self.semicolon(at, end) + 1
        if re.match(r"friend\b", rest):
            stop = self.seek(at, end, ";{")
            return self.after(stop) if self.is_at(stop, "{") else stop + 1
        if _PASSED.match(rest):
            return self.semicolon(at, end) + 1
        if kind := _TYPE.match(rest):
            done = self.type_statement(kind[1], at + kind.end(), end, scope, is_typedef)
            if done is not None:
                return done
        if operator := _OPERATOR.match(code[at:at + 600]):
            opened, cut = at + operator.end(), operator[0].rfind("operator")
            before = re.search(rf"((?:{_N}\s*(?:<[^;{{}}()]*>)?\s*::\s*)+)\Z", operator[0][:cut])
            self.put_named(["func"], (before[1] if before else "") + re.sub(r"\s+(?!\w)", "", operator[0][cut:]).strip(), scope, opened, False)
            return self.tail_of(self.after(opened), end)[0]
        return self.named_statement(at, end, scope, is_typedef, has_lead)

    def type_statement(self, kind, start, end, scope, is_typedef):
        """class, struct, enum. 형을 만드는 문장이 아니면 None이다"""
        code, stop = self.code, start
        # 이름 앞에는 alignas(16), __declspec(...), API 매크로가 올 수 있다.
        while True:
            stop = self.seek(stop, end, "{;=(")
            if self.is_at(stop, "(") and stop < end and (_WITH_PAREN.search(code[max(start - 1, stop - 30):stop]) or _MACRO_LAST.search(code[start - 1:stop])):
                stop = self.after(stop)
                continue
            break
        if self.is_at(stop, ";") and _ONLY_NAME.match(code[start:stop]):
            # class Cart; 는 이름만 알리는 선언이다.
            return stop + 1
        if not self.is_at(stop, "{"):
            return None
        named = _LAST_PATH.search(_class_words(code[start:self.seek(start, stop, ":")]))
        after, is_enum = self.after(stop), kind.startswith("enum")
        close = self.semicolon(after, end)
        given = _GIVEN.match(code[after:close])
        is_name = named and named[1] not in ("final", "class", "struct")
        # typedef struct { } Cart;는 Cart가 클래스 이름이다.
        if is_typedef and given:
            own, place = given[1], after + given.start(1)
        elif is_name:
            own, place = ".".join(re.sub(r"<[\s\S]*", "", one).strip() for one in named[1].split("::")), start + named.start()
        else:
            own, place = "", stop
        if own:
            outer, _, name = own.rpartition(".")
            inner = _Scope(_joined(scope.path, outer), is_open=scope.is_open) if outer else scope
            is_open = scope.is_public and not (not is_typedef and named and named[2]) and not name.startswith("_")
            self.put(["class", "var"] if is_enum else ["class"], name, inner, place, is_open)
            if not is_enum:
                self.walk(stop + 1, self.pairs[stop], _Scope(_joined(inner.path, name), name, inner.is_open and is_open, kind != "class", True))
            if is_typedef and is_name and named[1] != own:
                self.put(["class"], named[1], scope, start, False)
        elif not is_enum:
            # 이름 없는 묶음의 멤버는 바깥 클래스의 것으로 본다.
            self.walk(stop + 1, self.pairs[stop], replace(scope, is_class=True, is_public=scope.is_public and (scope.is_class or not given)))
        if is_typedef:
            self.more_types(after, close, scope)
        elif given:
            self.variables(after + given.end(), close, scope, given[1], after + given.start(1))
        return close + 1

    def name_end(self, at, end):
        """함수나 변수의 이름이 끝난 자리와, 형을 감싼 매크로가 있었는지"""
        code, stop, has_lead = self.code, at, False
        while True:
            stop = self.seek(stop, end, "(=;{:,[")
            if stop < end and code[stop] == "(":
                before, behind = code[at:stop], code[self.after(stop):self.after(stop) + 300]
                if _WITH_PAREN.search(before):
                    stop = self.after(stop)
                    continue
                # API(bool) make(int)처럼 형을 감싼 매크로와 ptr_t(char) data;처럼 형을 만드는 매크로
                if re.search(r"(?:\A|\s)[A-Z][A-Z0-9_]+\s*\Z", before) and _WRAPPED_TYPE.match(behind) \
                        or re.fullmatch(rf"\s*{_N}\s*", before) and _MADE_TYPE.match(behind):
                    stop, has_lead = self.after(stop), True
                    continue
            if stop < end and code.startswith("[[", stop):
                stop = self.after(stop)
                continue
            return stop, has_lead

    def named_statement(self, at, end, scope, is_typedef, has_lead):
        """함수나 변수"""
        code = self.code
        stop, has_macro = self.name_end(at, end)
        has_lead = has_lead or has_macro
        if stop >= end:
            if code[at:end].strip() and not _MACRO.match(code[at:end]):
                raise ValueError(f"{self.line_of(at)}번째 줄의 선언이 끝나지 않았다")
            return end
        if code[stop] == "(":
            return self.function(at, stop, end, scope, is_typedef, has_lead)
        head = _without_tail(code[at:stop])
        named, close = _LAST_PATH.search(head), self.semicolon(stop, end)
        if not named or not head[:named.start()].strip() and not has_lead:
            return self.after(stop) if code[stop] == "{" else stop + 1 if code[stop] == ":" else close + 1
        if is_typedef:
            self.put(["class", "var"], named[1], scope, at + named.start(), False)
            self.more_types(stop, close, scope)
        else:
            self.variables(stop, close, scope, named[1], at + named.start())
        return close + 1

    def function(self, at, stop, end, scope, is_typedef, has_lead):
        code, inner = self.code, self.code[stop + 1:self.pairs[stop]]
        named, after = _LAST_PATH.search(code[at:stop]), self.skip(self.after(stop))
        pointer = _POINTER.match(inner) or is_typedef and re.match(rf"\s*({_N})\s*\Z", inner)
        # 함수를 가리키는 변수 int (*done)(int)
        if pointer and self.is_at(after, "(["):
            if pointer[1]:
                self.put(["class", "var"] if is_typedef else ["var", "class", "func"], pointer[1], scope, stop + 1 + pointer.start(1), not is_typedef and scope.is_public)
            return self.semicolon(after, end) + 1
        to, words = self.tail_of(self.after(stop), end)
        if not named:
            return to
        full, place = named[1], at + named.start()
        if is_typedef:
            self.put(["class", "var"], full, scope, place, False)
        # 앞에 형이 없으면 생성자이거나 매크로를 부른 것이다.
        elif code[at:place].strip() or has_lead and re.search("[a-z]", full):
            self.put_named(["event", "func"] if scope.is_signal else ["func"], full, scope, place,
                           scope.is_public and not re.search(r"(?:\A|\s)(?:override|final)(?!\w)", words))
        elif "::" in full and "~" not in full and not _MAKER.search(full) and re.search("[a-z]", full):
            self.put_named(["func"], full, scope, place, False)
        return to

    def walk(self, start, end, scope):
        at = self.skip(start, end)
        while at < end:
            access = scope.is_class and _ACCESS.match(self.code, at)
            space, linked = _SPACE.match(self.code, at, at + 300), _LINKED.match(self.code, at)
            if access:
                scope = replace(scope, is_public=access[1] != "private", is_signal="signals" in access[1].lower())
                at = access.end()
            elif space or linked:
                opened, name = (space or linked).end() - 1, space[1].strip() if space else "extern"
                is_open = scope.is_open and bool(name) and not any(one.strip() in _INNER_SPACE for one in name.split("::"))
                self.walk(opened + 1, self.pairs[opened], replace(scope, is_open=is_open))
                at = self.after(opened)
            elif self.code[at] == "{":
                at = self.after(at)
            else:
                at = max(at + 1, self.statement(at, end, scope))
            at = self.skip(at, end)


# @func find: 파일 하나의 선언을 모두 찾는다. 해석하지 못하면 오류를 낸다
def find(read):
    must_close(read, lambda one: one[-1] in "\"'" and len(one) > 1)
    code, skipped = read_branches(hold_place(read.code, read.strings), hold_place(read.text, read.strings))
    finder = _Finder(code, bool(_IS_HEADER.search(read.file)))
    # 여러 줄 문자열의 줄바꿈은 표시로 바뀌었으니 줄 번호는 원래 글에서 센다.
    finder.line_of = lines_of(read.code)
    finder.walk(0, len(code), _Scope())
    return finder.items, skipped
