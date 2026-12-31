# @file packages.py: 자바스크립트가 경로 대신 이름으로 부르는 폴더를 package.json과 tsconfig.json에서 찾는다
import json
import posixpath
import re

from words import folder_of

_ENTRIES = ("source", "main", "module", "types", "typings")
_BASE = re.compile(r'"baseUrl"\s*:\s*"([^"]*)"')
_ALIAS = re.compile(r'"([^"*\s]+)/\*"\s*:\s*\[([^\]]*)\]')


def _entries_of(told):
    """대표 파일로 적어 둔 경로"""
    given = told.get("exports")
    if isinstance(given, dict):
        given = given.get(".", given)
    found = [given, *(given.values() if isinstance(given, dict) else ()), *(told.get(key) for key in _ENTRIES)]
    return [one for one in found if isinstance(one, str)]


# @func packages_of: 이름마다 (찾아볼 폴더, 대표 파일) 목록을 적는다. 설치한 패키지는 프로젝트에 없으니 들어 있지 않다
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
            entries = [posixpath.normpath(f"{folder}/{one}") for one in _entries_of(told)]
            found.setdefault(told["name"], []).extend([(folder, entries), (posixpath.normpath(folder + "/src"), [])])
        for name in ("tsconfig.json", "jsconfig.json"):
            # 주석과 끝 쉼표가 들어 있을 수 있어서 JSON으로 읽지 않는다.
            text = text_of(posixpath.normpath(f"{folder}/{name}")) or ""
            base = _BASE.search(text)
            for alias, targets in _ALIAS.findall(text):
                for one in re.findall(r'"([^"*]*)/\*"', targets):
                    found.setdefault(alias, []).append((posixpath.normpath(f"{folder}/{base[1] if base else '.'}/{one or '.'}"), []))
    return found
