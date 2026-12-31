# @file links.py: 코드에 나온 클래스 이름과 파일 경로로 누가 누구를 쓰는지 찾는다
# 하지 않는 일: 코드를 해석하지 않는다. 이름이 겹쳐서 못 가리면 지어내지 않고 남긴다.
import posixpath
import re
from collections import defaultdict

from names import imported_names, needs_import, own_names
from words import bare, folder_of, last

_WORD = re.compile(r"(?:[^\W\d]|\$)[\w$]*")
# C#은 속성과 인자에 클래스와 같은 이름을 자주 붙인다. `글 이름;`처럼 선언한 이름은 클래스로 보지 않는다.
_PROPERTY = re.compile(r"([^\W\d]\w*)[>\]?]*\s+([^\W\d]\w*)\s*(?=[,)=;{])")
_NOT_TYPE = frozenset("new return is as in out ref case class struct record interface enum throw where typeof await not or and else delegate "
                      "using namespace goto yield nameof default sizeof".split())
# 그런 이름이라도 글이 올 자리에 있으면 클래스다. `목록<이름>`, `new 이름`, `이름 변수`가 그렇다.
_TYPE_BEFORE = re.compile(r"(?:\b(?:new|is|as)\s+|[<:]\s*|\btypeof\s*\(\s*)\Z")
_TYPE_AFTER = re.compile(r"(?:<[^<>]*>)?(?:\?|\[\])*\s+(?!is\b|as\b|and\b|or\b|with\b|switch\b|in\b)[^\W\d]")
# 이름공간이 있는 언어. 불러오지 않은 이름공간의 클래스는 이름이 같아도 보이지 않는다.
_SPACE = re.compile(r"^[ \t]*(?:namespace|package)[ \t]+([\w.]+)", re.M)
_USING = re.compile(r"^[ \t]*(?:global[ \t]+)?(?:using|import)[ \t]+(?:static[ \t]+)?(?:\w+[ \t]*=[ \t]*)?([\w.]+)", re.M)
_USING_EVERYWHERE = re.compile(r"^[ \t]*global[ \t]+using[ \t]+(?:static[ \t]+)?([\w.]+)", re.M)
# 확장자를 안 적은 경로에 붙여 볼 것
_TAILS = ("", ".js", ".ts", ".tsx", ".jsx", ".mjs", ".cjs", ".py", ".lua", ".dart", ".php", ".rb", "/index.js", "/index.ts", "/index.tsx", "/__init__.py")
# 불러오는 문장이 따로 있는 언어는 그 문장에 있는 경로만 본다. 나머지는 경로처럼 생긴 문자열을 모두 본다.
_BEFORE_PATH = {"script": re.compile(r"(?:\b(?:from|import)|\b(?:require|import|URL|Worker|importScripts)\s*\()\s*\Z"),
                "include": re.compile(r"^[ \t]*#[ \t]*include[ \t]*\Z", re.M)}
# 이 문장에 폴더 없이 적은 것은 `chart.js` 같은 설치한 패키지의 이름이다.
_BEFORE_NAME = re.compile(r"(?:\b(?:from|import)|\b(?:require|import)\s*\()\s*\Z")
_INCLUDE = re.compile(r"^[ \t]*#[ \t]*include[ \t]*<([^>\n]+)>", re.M)
_FROM = re.compile(r"(?:^|[;:])[ \t]*from[ \t]+(\.*)([\w.]*)[ \t]+import[ \t]+(\([^)]*\)|(?:[^\n\\;]|\\\n)*)", re.M)
_IMPORT = re.compile(r"(?:^|[;:])[ \t]*import[ \t]+([^\n;]+)", re.M)


class _Finder:
    """경로로 파일을 찾는다. 가까운 곳부터 보고, 없으면 끝이 같은 파일이 하나일 때만 고른다"""

    def __init__(self, files, roots, packages):
        self.files, self.roots, self.packages, self.by_name, self.known = set(files), roots, packages, defaultdict(list), {}
        for file in files:
            self.by_name[posixpath.basename(file)].append(file)
        steps = [one.split("/") for one in {folder_of(file) for file in files}]
        self.folders = {"/".join(one[start:stop]) for one in steps for start in range(len(one)) for stop in range(start + 1, len(one) + 1)}

    def find(self, here, words, is_module=False):
        key = here, words, is_module
        if key not in self.known:
            self.known[key] = self.look(*key)
        return self.known[key]

    @staticmethod
    def swap(words):
        """타입스크립트에서 .js로 적은 경로는 .ts일 수 있다"""
        if not re.search(r"\.[mc]?jsx?\Z", words):
            return [words]
        return [words, re.sub(r"\.([mc]?)jsx?\Z", r".\1ts", words), re.sub(r"\.[mc]?jsx?\Z", ".tsx", words)]

    def in_package(self, name, rest):
        """이름에 적어 둔 경로에서 찾는다"""
        for path in self.packages[name]:
            for one in self.swap(path.replace("*", rest)) if ("*" in path) == bool(rest) else ():
                for tail in _TAILS:
                    full = posixpath.normpath(one + tail)
                    if full in self.files:
                        return full
        return None

    def look(self, here, words, is_module):
        steps = words.split("/")
        names = [count for count in range(len(steps), 0, -1) if "/".join(steps[:count]) in self.packages] if self.packages else ()
        if names:
            # 자세히 적은 이름부터 본다.
            return next(filter(None, (self.in_package("/".join(steps[:count]), "/".join(steps[count:])) for count in names)), None)
        is_near = bool(re.match(r"\.\.?(?:/|\Z)", words))
        tries = [one + tail for one in self.swap(words) for tail in _TAILS]
        for base in [here] if is_near else ["", *self.roots] if words.startswith("/") else [here, "", *self.roots]:
            for one in tries:
                full = posixpath.normpath(f"{base}/{one}").lstrip("/")
                if full in self.files and not one.endswith("/"):
                    return full
        if is_near or not is_module and not re.search(r"/|\.[a-z]+\Z", words, re.I):
            return None
        # 앞쪽 폴더를 모르는 경로. 끝이 같은 파일이 여럿이면 폴더가 가장 많이 겹치는 것을 고르고, 그래도 여럿이면 버린다.
        # `@이름/파일`은 설치한 패키지일 수 있어서, 이름이 같은 폴더에 있는 파일만 고른다.
        clean = re.sub(r"\A[@~]?/|\A[@~]", "", words)
        ends = ["/" + one + tail for one in self.swap(clean) for tail in _TAILS]
        hits = list(dict.fromkeys(file for one in ends for file in self.by_name.get(posixpath.basename(one), ()) if ("/" + file).endswith(one)))
        if len(hits) < 2:
            return hits[0] if hits else None

        def near(file):
            same = 0
            for a, b in zip(file.split("/"), here.split("/")):
                if a != b:
                    break
                same += 1
            return same

        best = max(map(near, hits))
        top = [one for one in hits if near(one) == best]
        return top[0] if len(top) == 1 else None


def _paths_of(read, finder):
    """파일이 가리키는 다른 파일과 그 자리. 문자열 속 경로와, 따옴표 없이 적는 파이썬 import와 C++ #include를 본다"""
    found, here, imports = {}, folder_of(read.file), read.lang.imports

    def add(target, at):
        if target and target != read.file:
            found.setdefault(target, at)

    before = _BEFORE_PATH.get(imports)
    is_named = _BEFORE_NAME if imports == "script" else re.compile(r"(?!)")
    for start, stop, _ in read.strings if imports != "python" else ():
        if stop - start > 300 or before and not before.search(read.code[max(0, start - 40):start]):
            continue
        words = re.sub(r"\A[^\"'`<\[(]*[\"'`<\[(]+|[\"'`>\])]+\Z", "", read.text[start:stop])
        words = re.sub(r"\Ares://", "/", words).replace("\\", "/")
        if re.fullmatch(r"[\w@.~/ -]+", words) and (re.search(r"[/.]", words) or words in finder.packages):
            if is_named.search(read.code[max(0, start - 40):start]) and not re.search(r"/|\A\.", words) and words not in finder.packages:
                continue
            add(finder.find(here, words) or imports == "include" and finder.find(here, re.sub(r"\A(?:\.\.?/)+", "", words)), start)
    if imports == "include":
        for hit in _INCLUDE.finditer(read.code):
            add(finder.find(here, hit[1]), hit.start())
    if imports == "python":
        for target, at in _python_paths(read.code, here, finder):
            add(target, at)
    return found


def _python_paths(code, here, finder):
    def names(text):
        return [re.split(r"\s+as\s+|\s", one.strip())[0] for one in re.sub(r"[()\\]", " ", text).split(",") if one.strip()]

    def look(dots, name):
        steps = "/".join(one for one in name.split(".") if one)
        if not dots:
            return finder.find(here, steps, True) if steps else None
        return finder.find(posixpath.normpath(here + "/" + "../" * (len(dots) - 1)), "./" + (steps or "."))

    for hit in _FROM.finditer(code):
        dots, name, given = hit.groups()
        targets = [look(dots, (name + "." if name else "") + one) for one in names(given)]
        for target in targets:
            yield target, hit.start()
        if None in targets:
            yield look(dots, name), hit.start()
    for hit in _IMPORT.finditer(code):
        for one in names(hit[1]):
            yield look("", one), hit.start()


class _Linker:
    """파일마다 코드를 훑어 연결을 모은다"""

    def __init__(self, units, reads, roots, autoloads, packages):
        self.units, self.reads, self.links, self.unresolved = units, reads, [], []
        self.by_file, self.by_name, self.extensions = defaultdict(list), defaultdict(list), defaultdict(list)
        for unit in units:
            for file in dict.fromkeys(one.file for one in unit.spans):
                self.by_file[file].append(unit)
            # 안쪽 클래스는 같은 파일이거나 바깥 이름까지 적었을 때만 잇는다.
            if unit.kind == "class":
                self.by_name[last(unit.name)].append(unit)
            # C#의 확장 메서드는 클래스 이름 없이 부른다.
            for one in unit.members:
                if one.kind == "func" and re.search(r"\(\s*this\b", one.head.code):
                    self.extensions[last(one.name)].append(unit)
        for name, file in autoloads.items():
            if file in self.by_file and name not in self.by_name:
                self.by_name[name] = [self.by_file[file][0]]
        # 파일마다 자기 이름공간과 불러온 이름공간
        self.spaces, self.shared = {}, set()
        for file, read in reads.items():
            if read.lang.has_namespaces:
                own = _SPACE.search(read.code)
                self.spaces[file] = own[1] if own else "", set(_USING.findall(read.code))
                self.shared.update(_USING_EVERYWHERE.findall(read.code))
        # 불러오지 않아도 어디서나 이름이 보이는 자바스크립트
        self.everywhere = {file for file, read in reads.items() if read.lang.imports == "script" and not needs_import(read)}
        self.finder = _Finder(list(reads), roots, packages)

    def add(self, unit, other, at):
        if unit is not other:
            self.links.append({"from": unit.id, "to": other.id, "at": at})
            self.reached.add(other)

    def space_of(self, unit):
        return self.spaces.get(unit.file, ("",))[0]

    def sees(self, one):
        """지금 읽는 파일에서 그 클래스가 보이는지"""
        there = self.space_of(one)
        if self.file not in self.spaces or not there:
            return True
        own, uses = self.spaces[self.file]
        return own == there or own.startswith(there + ".") or any(name in uses or name in self.shared for name in (there, f"{there}.{last(one.name)}"))

    def is_ours(self, words, here):
        """불러오는 곳이 이 프로젝트 안인지. 못 찾았어도 상대 경로면 안이다"""
        if self.read.lang.imports == "python":
            path = words.replace(".", "/")
            return words.startswith(".") or path in self.finder.folders or bool(self.finder.find(here, path, True))
        if words[0] in "./~" or words.startswith("@/") or any(words == name or words.startswith(name + "/") for name in self.finder.packages):
            return True
        # 외부 패키지를 프로젝트 안에 넣어 두고 쓰면 이름이 같은 폴더가 있다.
        return words.lstrip("@") in self.finder.folders or "/" in words and bool(self.finder.find(here, words))

    def is_known(self, one, name):
        """이 파일에서 그 이름을 쓸 수 있는지. 불러오는 문장이 꼭 있어야 하는 언어만 가린다"""
        if self.imported is not None:
            return name in self.imported or "*" in self.imported or one.file in self.everywhere and self.read.lang.imports == "script"
        # C++과 C#에서는 다른 언어의 클래스를 이름으로 부르지 못한다.
        return self.read.lang.id not in ("cpp", "csharp") or self.reads[one.file].lang.id == self.read.lang.id

    def visit(self, file, read):
        mine = self.by_file.get(file)
        if not mine:
            return
        self.file, self.read, self.reached = file, read, set()
        paths = _paths_of(read, self.finder)
        self.near = {unit for path in paths for unit in self.by_file.get(path, ())}
        # 경로로 가리킨 파일의 함수와 변수
        self.near_members = defaultdict(list)
        for unit in dict.fromkeys(unit for path in paths for unit in self.by_file.get(path, ()) if unit.kind == "file"):
            for name in dict.fromkeys(last(one.name) for one in unit.members):
                self.near_members[name].append(unit)
        self.own, self.imported = own_names(read), None
        if needs_import(read):
            self.imported = imported_names(read, lambda words: self.is_ours(words, folder_of(file)))
            # 함수 안에서만 만든 이름일 수 있다. 불러온 이름이면 불러온 쪽으로 본다.
            self.own -= self.imported
        self.properties = None
        if read.lang.id == "csharp":
            self.properties = {hit[2] for hit in _PROPERTY.finditer(read.code) if hit[1] not in _NOT_TYPE and hit[1] != hit[2]}
        for unit in mine:
            for span in unit.spans:
                if span.file == file and span.code:
                    self.visit_span(unit, span)
        # 경로로 가리켰는데 이름이 하나도 안 나온 파일. 그 파일의 대표와 잇는다.
        for target, at in paths.items():
            theirs = self.by_file.get(target)
            if not theirs or any(one in self.reached or one in mine for one in theirs):
                continue
            line = read.code.count("\n", 0, at) + 1

            def span_of(unit):
                return next((one for one in unit.spans if one.file == file and one.start <= line <= one.stop), None)

            home = next((unit for unit in mine if span_of(unit)), None) or next((one for one in mine if one.kind == "file"), mine[0])
            span = span_of(home)
            self.add(home, next((one for one in theirs if one.kind == "file"), theirs[0]), span.member.name if span and span.member else "가져오기")

    def visit_span(self, unit, span):
        lang, code, done = self.read.lang, span.code, set()
        if lang.noise:
            code = lang.noise.sub(lambda hit: " " * len(hit[0]), code)
        at = span.member.name if span.member else "선언"
        dot = re.compile(r"(?:\.|::|->)\s*\Z" if lang.has_arrows else r"(?:\.|::)\s*\Z")
        for hit in _WORD.finditer(code):
            word = hit[0]
            if word not in self.by_name and word not in self.near_members and word not in self.extensions:
                continue
            before = code[max(0, hit.start() - 60):hit.start()]
            is_after_dot = bool(dot.search(before)) and not re.search(r"\.\.\s*\Z", before)
            # 앞에 붙은 이름. `결제.Till`처럼 폴더 이름을 앞에 적었는지 볼 때 쓴다.
            lead = is_after_dot and re.search(r"([^\W\d]\w*)\s*(?:\.|::)\s*\Z", before)
            lead = lead[1] if lead else ""
            key = is_after_dot, lead, word
            if key in done:
                continue
            # 값을 넣는 속성 이름과 이름 붙인 인자
            if self.properties and re.search(r"[{,(]\s*\Z", before) and re.match(r"\s*(?:=(?![=>])|:(?!:))", code[hit.end():hit.end() + 9]):
                continue
            if is_after_dot and word in self.extensions and re.match(r"\s*[(<]", code[hit.end():hit.end() + 9]):
                seen = [one for one in self.extensions[word] if self.sees(one)]
                if len(seen) == 1:
                    self.add(unit, seen[0], at)
            for other in self.near_members.get(word, ()):
                self.add(unit, other, at)
            if word not in self.by_name:
                continue
            if not is_after_dot and self.properties and word in self.properties and not self.is_typed(before, code[hit.end():hit.end() + 60]):
                continue
            done.add(key)
            usable = [one for one in self.by_name[word] if self.is_usable(one, code[max(0, hit.start() - 80):hit.end()], before, is_after_dot, lead)]
            if usable and unit not in usable:
                self.choose(unit, usable, word, at)

    @staticmethod
    def is_typed(before, after):
        return bool(_TYPE_BEFORE.search(before) and not re.match(r"\s*\.", after) or _TYPE_AFTER.match(after))

    def is_usable(self, one, code, before, is_after_dot, lead):
        """그 자리에서 이 클래스를 부른 것으로 봐도 되는지"""
        if not is_after_dot and one.file != self.file and last(one.name) in self.own:
            return False
        if one in self.near:
            return True
        if one.file != self.file and not self.is_known(one, lead if is_after_dot else last(one.name)):
            return False
        name, is_inner = bare(one.name), one.kind == "class" and "." in bare(one.name)
        if not is_after_dot:
            return self.sees(one) and (not is_inner or one.file == self.file)
        if is_inner:
            return bool(re.search(r"\s*(?:\.|::)\s*".join(map(re.escape, name.split(".")[-2:])) + r"(?!\w)", code))
        return bool(re.search(r"::\s*\Z", before)) or lead == posixpath.basename(folder_of(one.file)) \
            or one.file in self.spaces and lead == self.space_of(one).split(".")[-1]

    def choose(self, unit, usable, word, at):
        """같은 이름이 여럿이면 같은 파일, 경로로 가리킨 파일, 같은 폴더, 같은 모듈 순서로 고른다"""
        folder = folder_of(self.file)
        for test in (lambda one: one.file == self.file, lambda one: one in self.near, lambda one: folder_of(one.file) == folder,
                     lambda one: one.module and one.module == unit.module):
            closer = [one for one in usable if test(one)]
            if closer:
                break
        else:
            closer = usable
        if len(closer) == 1:
            self.add(unit, closer[0], at)
        else:
            self.unresolved.append({"from": unit.id, "name": word, "at": at, "among": [one.id for one in closer]})


# @func connect: 모든 연결을 찾아 (연결, 못 가린 연결)로 돌려준다. 못 가린 연결은 이름이 겹친 것이다
# @param reads: 파일마다 읽은 결과
# @param autoloads: 이름만으로 부를 수 있는 파일. 고도의 자동 로드다
# @param packages: 경로 대신 이름으로 부르는 폴더. packages_of가 찾은 것이다
def connect(units, reads, roots=(), autoloads=None, packages=None):
    linker = _Linker(units, reads, roots, autoloads or {}, packages or {})
    for file, read in reads.items():
        linker.visit(file, read)
    return linker.links, linker.unresolved
