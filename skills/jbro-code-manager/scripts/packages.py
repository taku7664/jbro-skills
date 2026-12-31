# @file packages.py: 자바스크립트가 경로 대신 이름으로 부르는 곳을 package.json과 tsconfig.json에서 찾는다
import json
import posixpath
import re

from words import folder_of

_ENTRIES = ("source", "main", "module", "types", "typings")
_SETTINGS = ("tsconfig.json", "tsconfig.base.json", "jsconfig.json")
_BASE = re.compile(r'"baseUrl"\s*:\s*"([^"]*)"')
_PATHS = re.compile(r'"paths"\s*:\s*\{([^{}]*)\}')
_ALIAS = re.compile(r'"([^"*\s]+?)(/\*)?"\s*:\s*\[([^\]]*)\]')


def _texts_in(given):
    """조건마다 나눠 적은 것을 모두 모은다"""
    if isinstance(given, str):
        return [given]
    return [text for one in (given.values() if isinstance(given, dict) else given if isinstance(given, list) else ()) for text in _texts_in(one)]


def _sources_of(folder, paths):
    """적어 둔 경로와, 그것이 빌드한 결과일 때 원래 코드가 있을 만한 경로"""
    found = []
    for path in paths:
        path = re.sub(r"\.d(\.[mc]?ts)\Z", r"\1", path)
        found += [path, re.sub(r"\A((?:\./)?)(?:dist|build|lib|out)/", r"\1src/", path)]
    return [posixpath.normpath(f"{folder}/{one}") for one in dict.fromkeys(found)]


def _names_in(folder, told):
    """package.json 하나에 적힌 이름과 찾아볼 경로"""
    name, given = told["name"], told.get("exports")
    parts = {key: one for key, one in given.items() if key.startswith(".")} if isinstance(given, dict) else {}
    main = _texts_in(parts.get(".") if parts else given) + [one for key in _ENTRIES for one in _texts_in(told.get(key))]
    for key, one in parts.items():
        whole = re.fullmatch(r"\./([^*]+?)(/\*)?|\./\*", key)
        if whole:
            yield posixpath.join(name, whole[1] or "").rstrip("/"), _sources_of(folder, [path for path in _texts_in(one) if ("*" in path) == key.endswith("*")])
    yield name, _sources_of(folder, main) + [posixpath.normpath(folder + one) for one in ("", "/src", "/*", "/src/*")]


# @func packages_of: 이름마다 찾아볼 경로를 적는다. `*`는 이름 뒤에 더 적은 부분이다. 설치한 패키지는 프로젝트에 없으니 들어 있지 않다
# @param files: 코드 파일
# @param text_of: 프로젝트 안의 파일을 읽는 함수. 없거나 못 읽으면 None을 돌려준다
def packages_of(files, text_of):
    folders, found = set(), {}
    for file in files:
        folder = folder_of(file)
        while folder not in folders:
            folders.add(folder)
            folder = folder_of(folder)
    for folder in sorted(folders):
        try:
            told = json.loads(text_of(posixpath.normpath(folder + "/package.json")) or "{}")
        except ValueError:
            told = {}
        if isinstance(told, dict) and isinstance(told.get("name"), str):
            for name, paths in _names_in(folder, told):
                found.setdefault(name, []).extend(paths)
        for name in _SETTINGS:
            # 주석과 끝 쉼표가 들어 있을 수 있어서 JSON으로 읽지 않는다.
            text = text_of(posixpath.normpath(f"{folder}/{name}")) or ""
            base, paths = _BASE.search(text), _PATHS.search(text)
            for alias, star, targets in _ALIAS.findall(paths[1] if paths else ""):
                found.setdefault(alias, []).extend(posixpath.normpath(f"{folder}/{base[1] if base else '.'}/{one}")
                                                   for one in re.findall(r'"([^"]*)"', targets) if ("*" in one) == bool(star))
    return found
