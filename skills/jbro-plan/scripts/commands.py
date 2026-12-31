# @file commands.py: 셸 명령에서 내용을 보려고 연 파일, 통째로 찾아본 폴더, 새로 쓴 파일을 골라낸다
# 하지 않는 일: 명령을 실행하지 않는다. 실행만 하거나 이름만 본 파일은 고르지 않는다. 기록 파일은 records.py가 읽는다.
import glob
import itertools
import os
import re

# @var _SHOW: 파일 내용을 그대로 보여 주는 명령
_SHOW = {"cat", "head", "tail", "sed", "awk", "less", "more", "bat", "nl", "tac", "jq", "diff", "cut", "sort",
         "uniq", "strings", "xxd", "od", "type", "get-content", "gc"}
# @var _FIND: 글을 찾는 명령. 첫 낱말이 경로가 아니라 찾을 글이다
_FIND = {"grep", "egrep", "fgrep", "rg", "select-string", "sls"}
# @var _MOVE: 폴더를 옮기는 명령
_MOVE = {"cd", "pushd", "set-location", "push-location", "sl"}
# @var _WRAP: 떼어 내고 뒤의 진짜 명령을 봐야 하는 낱말
_WRAP = {"sudo", "env", "command", "time", "nohup", "exec", "export", "do", "then", "else", "if", "while", "!", "{", "."}
# @var _SHELL: -c 뒤에 명령을 통째로 받는 셸
_SHELL = {"bash", "sh", "zsh", "pwsh", "powershell"}
# @var _MOST: 변수 하나가 풀릴 수 있는 경로의 최대 개수
_MOST = 200

_CUT = r"(?P<cut>\n|;|\|\|?|&&?|[(){}])"
_TO = r"(?P<to>&?>>?(?:&\d)?)|(?P<of><)"
_BASH = re.compile(r"""(?P<word>(?:"(?:[^"\\]|\\.)*"|'[^']*'|\\.|[^\s;|&<>()"'\\])+)|""" + _TO + "|" + _CUT, re.S)
_POWER = re.compile(r"""(?P<word>(?:"(?:[^"`]|`.)*"|'(?:[^']|'')*'|`.|[^\s,;|&<>(){}"'`])+)|""" + _TO + "|" + _CUT, re.S)


# @func place: 명령에 적힌 경로를 실제 위치로 바꾼다. Git Bash의 /c/ 표기도 읽는다
# @param cwd: 명령을 실행한 폴더
def place(text, cwd):
    text = os.path.expanduser(text)
    drive = re.match(r"/([a-zA-Z])(?=/|$)", text) if os.name == "nt" else None
    if drive:
        text = f"{drive[1].upper()}:/{text[3:]}"
    return os.path.normpath(os.path.join(cwd, text))


# @func scan: 명령 하나에서 (연 파일, 찾아본 폴더, >로 새로 쓴 파일)을 돌려준다. 읽고 나서 덮어쓴 파일은 새로 쓴 것으로 치지 않는다
# @param power: PowerShell 명령이면 True
# @param names: 바깥에서 이미 정해진 셸 변수와 함수
def scan(command, cwd, power=False, names=None):
    opened, searched, made, names = [], [], [], dict(names or {})
    for words, piped, saved in _split(_plain(command, power, names), power, names):
        fresh = [place(one, cwd) for word in saved for one in _fill(word, names)]
        made += [path for path in fresh if path not in opened]
        cwd = _one(words, piped, cwd, power, names, opened, searched, made)
    return opened, searched, made


# @func _plain: 명령을 끊기 전에 읽기 쉽게 다듬는다. 파일에 써넣는 긴 글은 빼고, 셸 함수는 names에 옮겨 담는다
def _plain(command, power, names):
    if power:
        command = re.sub(r"@(['\"])[ \t]*\r?\n.*?\n\1@", "''", command, flags=re.S).replace("@(", " ")
        command = re.sub(r"\(\s*Resolve-Path\s+(?:-\w+\s+)?([^()]+)\)(?:\.\w+)?", r" \1 ", command, flags=re.I)
        return re.sub(r"\[(?:System\.)?IO\.File\]::Read\w+\(", ";Get-Content ", command, flags=re.I)
    command = re.sub(r"<<-?[ \t]*(['\"]?)(\w+)\1([^\n]*)\n(?:.*?\n)??[ \t]*\2(?=\n|$)", r"\3", command, flags=re.S)
    function = re.compile(r"(\w+)[ \t]*\(\)\s*\{(.*?)[;\n]\s*\}", re.S)
    names.update((name + "()", body) for name, body in function.findall(command))
    return function.sub("", command).replace("\\\n", " ")


# @func _split: 명령을 ;, |, &&, 줄바꿈에서 끊어 (낱말 목록, 앞 명령의 결과를 받는지, >로 쓸 파일)로 하나씩 내준다
# 낱말은 (글자, 따옴표가 있었는지)다. >> 뒤에 적힌 파일은 새로 쓰는 것이 아니라서 버린다.
def _split(command, power, names):
    words, piped, saved, into, at = [], False, [], "", 0
    while at < len(command):
        found = (_POWER if power else _BASH).match(command, at)
        if not found:
            at += 1
            continue
        at, kind, text = found.end(), found.lastgroup, found[0]
        if kind == "word" and text.startswith("#"):
            end = command.find("\n", at)
            at = len(command) if end < 0 else end
        elif kind == "word":
            if not into:
                words.append((_bare(text, power), "'" in text or '"' in text))
            elif not into.endswith(">>"):
                saved.append(_bare(text, power))
            into = ""
        elif kind == "to":
            into = "" if "&" in text[1:] else text
        elif kind == "cut":
            yield words, piped, saved
            if power and text == "|":
                names["_"] = [word for word, _ in words]
            words, piped, saved, into = [], text == "|" or (piped and text in "({"), [], ""
    yield words, piped, saved


# @func _bare: 낱말에서 따옴표와, 다음 글자를 그대로 쓰라는 표시를 벗긴다
def _bare(text, power):
    mark = "`" if power else r"\\"
    return re.sub(rf"""'([^']*)'|"((?:[^"{mark}]|{mark}.)*)"|{mark}(.)""",
                  lambda one: next(part for part in one.groups() if part is not None), text, flags=re.S)


# @func _one: 끊은 명령 하나를 읽어 opened, searched, made에 더하고, 그다음 명령이 실행될 폴더를 돌려준다
# @param names: 지금까지 정해진 셸 변수와 값
def _one(words, piped, cwd, power, names, opened, searched, made):
    words = list(words)
    while words:
        head = words[0][0]
        sign = re.match(r"\$?([A-Za-z_]\w*)\s*=(.*)", head, re.S)
        if len(words) > 2 and words[1][0] == "in" and head.startswith("$"):
            words = [("for", False)] + words
        elif len(words) > 1 and words[1][0] == "=" and head.startswith("$"):
            names[head[1:]] = [word for word, _ in words[2:]]
            words = words[2:]
        elif sign:
            more = [word for word, _ in words[1:]] if power else []
            names[sign[1]] = [one for word in [sign[2], *more] if word for one in _fill(word, names)]
            words = ([(sign[2], words[0][1])] if power and sign[2] else []) + words[1:]
        elif head.lower() == "timeout":
            words = words[2:]
        elif head.lower() in _WRAP:
            words = words[1:]
        else:
            break
    if not words:
        return cwd
    verb = re.split(r"[\\/]", words[0][0])[-1].lower().removesuffix(".exe")
    rest = words[1:]
    if verb == "for" and len(rest) > 2 and rest[1][0] == "in":
        names[rest[0][0].lstrip("$")] = [path for word, quoted in rest[2:] for path in _paths(word, quoted, cwd, names, True)]
    elif verb in _MOVE:
        for word, _ in rest:
            for path in _fill(word, names):
                if not path.startswith("-") and os.path.isdir(place(path, cwd)):
                    return place(path, cwd)
    elif verb in _SHELL or words[0][0] + "()" in names:
        for found, more in zip((opened, searched, made), _inner(verb, words, cwd, power, names)):
            found += more
    elif verb == "git":
        for path in _git(rest, cwd, names):
            (searched if os.path.isdir(path) else opened).append(path)
    elif verb in _SHOW and not (verb == "sed" and any(re.match(r"-\w*i|--in-place", word) for word, _ in rest)):
        for word, quoted in rest:
            opened += [path for path in _paths(word, quoted and not power, cwd, names) if os.path.isfile(path)]
    elif verb in _FIND:
        _find(verb, rest, piped, cwd, names, opened, searched)
    return cwd


# @func _inner: bash -c 뒤의 명령이나 셸 함수의 몸통을 읽는다. 함수에 넘긴 값은 $1, $@로 채운다
def _inner(verb, words, cwd, power, names):
    name = words[0][0] + "()"
    if name in names:
        given = [one for word, _ in words[1:] for one in _fill(word, names)]
        known = {key: value for key, value in names.items() if key != name}
        return scan(names[name], cwd, power, known | {str(at): [one] for at, one in enumerate(given, 1)} | {"@": given})
    for (flag, _), (script, _) in zip(words[1:], words[2:]):
        if re.fullmatch(r"-(l?c|command)", flag, re.I):
            return scan(script, cwd, verb in ("pwsh", "powershell"))
    return [], [], []


# @func _paths: 낱말의 변수, {a,b}, 별표를 풀어 경로로 만든다. 없는 파일도 그대로 돌려준다
# @param raw: 별표가 없으면 경로로 바꾸지 않고 적힌 글자 그대로 둔다
def _paths(word, quoted, cwd, names, raw=False):
    found = []
    for text in _fill(word, names):
        for one in [text] if quoted else _braces(text):
            path = place(one, cwd)
            wild = not quoted and re.search(r"[*?\[]", one)
            found += sorted(glob.glob(path, recursive=True)) if wild else [one if raw else path]
    return found


# @func _fill: 변수를 값으로 바꾼다. 값이 여럿이면 모두 돌려준다
def _fill(word, names):
    parts = re.split(r"\$\{?(\w+|@)\}?", word)
    choices = [[part] if at % 2 == 0 else names.get(part) or [os.environ.get(part, "$" + part)] for at, part in enumerate(parts)]
    return ["".join(one) for one in itertools.islice(itertools.product(*choices), _MOST)]


# @func _braces: a.{js,css}를 a.js와 a.css로 푼다
def _braces(text):
    found = re.search(r"\{([^{}]*,[^{}]*)\}", text)
    if not found:
        return [text]
    return [one for part in found[1].split(",") for one in _braces(text[:found.start()] + part + text[found.end():])]


# @func _git: git 명령이 내용을 보여 주는 파일과 폴더. show, diff, blame에 경로를 적었을 때만 센다
def _git(rest, cwd, names):
    words = [text for word, _ in rest for text in _fill(word, names)]
    while len(words) > 1 and words[0] == "-C":
        cwd, words = place(words[1], cwd), words[2:]
    if not words or words[0] not in ("show", "diff", "blame") or any(re.match(r"--(stat|name|quiet)", word) for word in words):
        return []
    paths = [place(re.sub(r"^[^:]{2,}:", "", word), cwd) for word in words[1:] if not word.startswith("-")]
    return [path for path in paths if os.path.exists(path)]


# @func _find: 찾기 명령이 본 곳. 파일을 콕 집었으면 연 것으로, 폴더나 별표면 찾아본 폴더로 친다
def _find(verb, rest, piped, cwd, names, opened, searched):
    flags = [word.lower() for word, _ in rest if word.startswith("-")]
    if "--files" in flags:
        return
    given, skip = [], False
    for word, quoted in rest:
        if skip or word.startswith("-"):
            skip = word.lower() in ("-pattern", "-e", "-g", "--glob", "-t", "--type", "--include", "-context", "-encoding")
        else:
            given.append((word, quoted))
    if not any(flag in ("-pattern", "-e") for flag in flags):
        given = given[1:]
    deep = verb == "rg" or any(re.match(r"-\w*r|--recursive", flag) for flag in flags) and verb.endswith("grep")
    if not given and deep and not piped:
        searched.append(cwd)
    for word, quoted in given:
        if re.search(r"[*?]", word):
            above = place(re.split(r"[^\\/]*[*?]", _fill(word, names)[0])[0] or ".", cwd)
            searched += [above] if os.path.isdir(above) else []
            continue
        for path in _paths(word, quoted, cwd, names):
            if os.path.isfile(path):
                opened.append(path)
            elif os.path.isdir(path):
                searched.append(path)
