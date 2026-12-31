# @file words.py: 주석에 적힌 글과 파일 이름을 다루는 작은 도구
import posixpath
import re
from functools import lru_cache

_REFERENCE = re.compile(r"`([^`]+)`|\[([^\W\d]\w*(?:(?:::|[./-])\w+)*)\](?!\()")
_AVOIDS = re.compile(r"(\A|\n)[ \t]*(?:하지 않는 일|Does not):[ \t]*(.*?)(?=\n[ \t]*\n|\Z)", re.S)


# @func folder_of: 파일이 든 폴더. 맨 위에 있으면 `.`이다
def folder_of(file):
    return posixpath.dirname(file) or "."


# @func name_of: 확장자를 뺀 파일 이름
def name_of(file):
    return re.sub(r"\.[^.]+\Z", "", posixpath.basename(file))


# @func squeeze: 줄바꿈과 겹친 빈칸을 한 칸으로 줄인다
def squeeze(text):
    return " ".join(text.split())


# @func tight: 빈칸과 줄바꿈을 모두 뺀다
def tight(text):
    return re.sub(r"\s+", "", text)


# @func bare: 이름에서 `<T>`나 `(값)`, `[]`를 떼고 `::`를 `.`으로 바꾼다. 연산자 이름은 그대로 둔다
@lru_cache(maxsize=None)
def bare(name):
    if re.search(r"\boperator\b", name):
        return re.sub(r"\boperator(?=\w)", "operator ", tight(name), count=1)
    return re.sub(r"<.*>|\(.*\)|\[\]", "", name).replace("::", ".").strip()


# @func last: 점으로 이은 이름의 마지막 부분
@lru_cache(maxsize=None)
def last(name):
    return bare(name).split(".")[-1]


# @func parts: 설명을 글(text), 코드 조각(code), 다른 이름(ref)으로 나눈다. `[이름]`은 다른 이름이고 백틱 안은 코드다
def parts(text):
    found, at = [], 0
    for hit in _REFERENCE.finditer(text):
        if hit.start() > at:
            found.append({"text": text[at:hit.start()]})
        found.append({"code": hit[1]} if hit[1] is not None else {"ref": hit[2], "as": hit[0]})
        at = hit.end()
    if at < len(text):
        found.append({"text": text[at:]})
    return found


# @func plain: 나눠 둔 설명을 글자만 이어 붙인다
def plain(pieces):
    return "".join(one.get("text") or one.get("code") or one.get("ref") or "" for one in pieces)


# @func avoids_of: `하지 않는 일:`로 시작하는 문단을 떼어 (나머지, 하지 않는 일)로 돌려준다. 빈 줄에서 끝난다
def avoids_of(text):
    found = _AVOIDS.search(text)
    if not found:
        return text, ""
    return text[:found.start()] + found[1] + text[found.end():], squeeze(found[2])
