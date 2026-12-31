# @file scanners.py: 글에서 주석과 문자열이 있는 자리를 찾는다. 기호만 보면 되는 언어는 한 함수로, 자바스크립트와 C#은 따로 읽는다
# 하지 않는 일: 글을 고치거나 지우지 않는다. 찾은 자리를 `put(종류, 처음, 끝, 기호)`로 넘기면 [languages.py]가 나눈다.
import re
from functools import lru_cache

_LINE, _BLOCK = ("//", ""), ("/*", "*/")


def _end_of(text, sign, at):
    """sign이 끝나는 자리. 없으면 글의 끝이다"""
    end = text.find(sign, at)
    return len(text) if end < 0 else end + len(sign)


def _line_end(text, at):
    end = text.find("\n", at)
    return len(text) if end < 0 else end


@lru_cache(maxsize=None)
def _signs_of(lang):
    """언어마다 다음에 볼 기호를 한 번에 찾는 정규식. 긴 것부터 본다"""
    signs = [one[0] for one in lang.block] + list(lang.line) + [one[0] for one in lang.text]
    return re.compile("|".join(re.escape(one) for one in sorted(signs, key=len, reverse=True)))


@lru_cache(maxsize=None)
def _stops_of(close, how):
    """문자열 안에서 멈춰 볼 기호. 닫는 기호, 줄바꿈, 역슬래시다"""
    return re.compile("|".join([re.escape(close)] + ([] if "m" in how else ["\n"]) + ([] if "r" in how else [r"\\"])))


# @func scan_plain: 언어 표에 적은 기호만으로 나눈다
def scan_plain(text, put, lang, file=""):
    at = 0
    while hit := _signs_of(lang).search(text, at):
        at = max(_scan_sign(text, put, lang, hit.start(), hit[0]), hit.start() + 1)


def _scan_sign(text, put, lang, at, sign):
    """기호 하나를 읽고 다음에 볼 자리를 돌려준다"""
    block = next((one for one in lang.block if one[0] == sign), None)
    if block:
        to = _end_of(text, block[1], at + len(sign))
        put("comment", at, to, block)
        return to
    if sign in lang.line:
        # 셸의 $#나 ${이름#앞}은 주석이 아니다. PHP의 #[ 는 표시다.
        if lang.is_word_only and at and not re.match(r"[\s;(]", text[at - 1]) or lang.id == "php" and text.startswith("#[", at):
            return at + 1
        to = _line_end(text, at)
        put("comment", at, to, (sign, ""))
        return to
    start, close, how = next(one for one in lang.text if one[0] == sign)
    if how == "raw":
        named = re.match(r'R"([^(\s\\)]{0,16})\(', text[at:at + 24])
        before = text[max(0, at - 3):at]
        if not named or re.search(r"\w\Z", before) and not re.search(r"(?:\A|\W)(?:u8|u|U|L)\Z", before):
            return at + 1
        to = _end_of(text, ")" + named[1] + '"', at)
        put("text", at, to)
        return to
    # 1'000의 작은따옴표는 자릿수 표시다.
    if sign == "'" and lang.id == "cpp" and re.match(r"'\w", text[at:at + 2]) and re.search(r"(?:\A|[^\w'])[0-9][\w']*\Z", text[max(0, at - 24):at]):
        return at + 1
    if how == "c":
        one = re.match(r"'(?:\\[^\n']+|\\'|[^\\'\n]{1,2})'", text[at:at + 14])
        if not one:
            return at + 1
        put("text", at, at + one.end())
        return at + one.end()
    end = at + len(start)
    while end < len(text) and not text.startswith(close, end):
        stop = _stops_of(close, how).search(text, end)
        end = stop.start() if stop else len(text)
        if not stop or stop[0] != "\\":
            break
        end += 2
    to = min(len(text), end + len(close) if text.startswith(close, end) else end)
    put("text", at, to)
    return to


class _Script:
    """자바스크립트는 나눗셈과 정규식을 앞 글자로 가려야 하고, 백틱 문자열의 ${} 안은 다시 코드다"""

    WORD = re.compile(r"[\w$]+")
    SPACE = re.compile(r"\s+")
    TAG = re.compile(r"<(?:>|((?:[^\W\d]|\$)[\w$.:-]*)(?=[\s/<>]))")
    BEFORE_VALUE = re.compile(r"[(,=:\[!&|?{};+\-*%~^<>]")
    WORD_BEFORE_VALUE = re.compile(r"(?:return|typeof|case|in|of|delete|void|throw|new|else|do|await|yield|default)\Z")

    def __init__(self, text, put, file):
        self.text, self.put = text, put
        self.has_markup = bool(re.search(r"\.(?:jsx|tsx|js)\Z", file))
        # 바로 앞에 나온 기호와 낱말. 값이 올 자리인지 볼 때 쓴다.
        self.prev = self.word = ""

    def after(self, prev):
        self.prev, self.word = prev, ""

    def template(self, start):
        text, begin, at = self.text, start, start + 1
        while at < len(text) and text[at] != "`":
            if text[at] == "\\":
                at += 2
            elif text.startswith("${", at):
                self.put("text", begin, at + 2)
                self.after("")
                begin = self.code(at + 2, True)
                at = begin + 1
            else:
                at += 1
        self.put("text", begin, min(len(text), at + 1))
        return at + 1

    def is_markup(self, at):
        hit = self.TAG.match(self.text, at)
        if not hit or not hit[1]:
            return bool(hit)
        # 형식 매개변수 <T,>, <T extends A>, <T>(a: T) => T와 구분한다.
        if re.match(r"\s+extends\b", self.text[hit.end():hit.end() + 40]):
            return False
        return self.text[hit.end()] != ">" or f"</{hit[1]}" in self.text[at:]

    def markup(self, start):
        """<p>글</p>의 글은 코드가 아니다. 태그와 중괄호 안만 코드로 남긴다"""
        text, at, depth = self.text, start + 1, 0
        while at < len(text):
            sign = text[at]
            if sign in "\"'":
                to = _end_of(text, sign, at + 1)
                self.put("text", at, to)
                at = to - 1
            elif sign == "{":
                self.after("")
                at = self.code(at + 1, True)
            elif text.startswith("/*", at):
                to = _end_of(text, "*/", at + 2)
                self.put("comment", at, to, _BLOCK)
                at = to - 1
            elif sign == "<":
                if text[at - 1] == "=":
                    at = self.markup(at) - 1
                else:
                    depth += 1
            elif sign == ">" and text[at - 1] != "=":
                if not depth:
                    break
                depth -= 1
            at += 1
        if text[at - 1:at] == "/" and text[at - 2] != "<":
            return at + 1
        at += 1
        begin = at
        while at < len(text):
            if text[at] not in "{<":
                at += 1
                continue
            self.put("text", begin, at)
            if text[at] == "{":
                self.after("")
                at = self.code(at + 1, True) + 1
            elif text.startswith("/", at + 1):
                return _end_of(text, ">", at)
            else:
                at = self.markup(at)
            begin = at
        return at

    def code(self, at, is_hole):
        """코드를 읽는다. ${ 안이면 짝이 맞는 }의 자리에서 멈춘다"""
        text, depth = self.text, 0
        while at < len(text):
            if word := self.WORD.match(text, at):
                self.prev, self.word, at = "x", word[0], word.end()
                continue
            if space := self.SPACE.match(text, at):
                at = space.end()
                continue
            sign = text[at]
            if text.startswith("//", at):
                to = _line_end(text, at)
                self.put("comment", at, to, _LINE)
                at = to
                continue
            if text.startswith("/*", at):
                to = _end_of(text, "*/", at + 2)
                self.put("comment", at, to, _BLOCK)
                at = to
                continue
            if sign in "\"'":
                to = self.quoted(at, sign)
                self.put("text", at, to)
                self.after("x")
                at = to
                continue
            if sign == "`":
                at = self.template(at)
                self.after("x")
                continue
            if sign in "</":
                is_value = not self.prev or self.BEFORE_VALUE.match(self.prev) or self.WORD_BEFORE_VALUE.match(self.word)
                if sign == "<" and self.has_markup and is_value and self.is_markup(at):
                    at = self.markup(at)
                    self.after("x")
                    continue
                end = self.pattern_end(at) if sign == "/" and is_value else 0
                if end:
                    self.put("text", at, end)
                    self.after("x")
                    at = end
                    continue
            if is_hole and sign == "{":
                depth += 1
            elif is_hole and sign == "}":
                if not depth:
                    return at
                depth -= 1
            self.after(sign)
            at += 1
        return at

    def quoted(self, at, sign):
        text, end = self.text, at + 1
        while end < len(text) and text[end] != sign and text[end] != "\n":
            end += 2 if text[end] == "\\" else 1
        return min(len(text), end + 1 if text.startswith(sign, end) else end)

    def pattern_end(self, at):
        """/로 시작하는 정규식의 끝. 정규식이 아니면 0이다"""
        text, end, is_set = self.text, at + 1, False
        while end < len(text) and text[end] != "\n":
            if text[end] == "\\":
                end += 1
            elif text[end] == "[":
                is_set = True
            elif text[end] == "]":
                is_set = False
            elif text[end] == "/" and not is_set:
                return end + 1
            end += 1
        return 0


# @func scan_script: 자바스크립트와 타입스크립트를 나눈다. 정규식, 백틱 문자열, 화면 태그를 안다
def scan_script(text, put, lang, file=""):
    first = _line_end(text, 0) if text.startswith("#!") else 0
    put("comment", 0, first, ("#", ""))
    _Script(text, put, file).code(first, False)


class _Csharp:
    """C#의 $"{이름}"에서 중괄호 안은 코드다. @"..."와 \"\"\"...\"\"\"는 끝나는 방법이 서로 다르다"""

    SIGN = re.compile(r"[/\"$@'{}()\[\]]")
    OPENED = re.compile(r'(?:\$+@?|@\$?)?"+')
    LETTER = re.compile(r"'(?:\\[^\n]|[^\\'\n])[^'\n]*'")

    def __init__(self, text, put):
        self.text, self.put = text, put

    def string(self, at):
        text = self.text
        head = self.OPENED.match(text, at)[0]
        dollars, quotes, is_verbatim = head.count("$"), head.count('"'), "@" in head
        is_raw = quotes >= 3 and not is_verbatim
        close = '"' * quotes if is_raw else '"'
        if not is_raw and quotes == 2 and not (is_verbatim and text.startswith('"', at + len(head))):
            self.put("text", at, at + len(head))
            return at + len(head)
        begin, here = at, at + (len(head) if is_raw else head.index('"') + 1)
        while here < len(text):
            sign = text[here]
            if text.startswith(close, here):
                if is_verbatim and text.startswith('"', here + 1):
                    here += 2
                    continue
                here += len(close)
                break
            if not is_raw and not is_verbatim:
                if sign == "\\":
                    here += 2
                    continue
                if sign == "\n":
                    break
            if dollars and sign == "{":
                run = 1
                while text.startswith("{", here + run):
                    run += 1
                need = dollars if is_raw else 1
                if run < need if is_raw else run % 2 == 0:
                    here += run
                    continue
                self.put("text", begin, here + run)
                begin = self.code(here + run, True)
                here = begin + need
                continue
            here += 1
        self.put("text", begin, min(len(text), here))
        return here

    def code(self, at, is_hole):
        text, depth = self.text, 0
        while hit := self.SIGN.search(text, at):
            at, sign = hit.start(), hit[0]
            if text.startswith("//", at):
                to = _line_end(text, at)
                self.put("comment", at, to, _LINE)
                at = to
            elif text.startswith("/*", at):
                to = _end_of(text, "*/", at + 2)
                self.put("comment", at, to, _BLOCK)
                at = to
            elif sign in "\"$@" and self.OPENED.match(text, at):
                at = self.string(at)
            elif sign == "'":
                one = self.LETTER.match(text, at, at + 14)
                if one:
                    self.put("text", at, one.end())
                at = one.end() if one else at + 1
            elif is_hole and not depth and sign == "}":
                return at
            else:
                depth += 1 if sign in "([{" else -1 if sign in ")]}" else 0
                at += 1
        return max(at, len(text))


# @func scan_csharp: C#을 나눈다. 중괄호를 넣은 문자열과 여러 줄 문자열을 안다
def scan_csharp(text, put, lang, file=""):
    _Csharp(text, put).code(0, False)
