# @file __init__.py: 언어마다 있는 검사기를 고른다. 검사기는 밖에서 쓰는 선언에 헤더가 빠졌는지만 본다
from checkers import cpp, csharp, gdscript, python, script

# @var CHECKERS: 언어 이름마다 선언을 찾는 함수
CHECKERS = {
    "gdscript": gdscript.find,
    "csharp": csharp.find,
    "cpp": cpp.find,
    "python": python.find,
    "javascript": script.find,
    "typescript": script.find,
}


# @func checker_of: 그 언어의 검사기. 아직 없으면 None이다. 검사기는 읽은 파일을 받아 (선언 목록, 안 읽은 곳)을 돌려주고, 해석하지 못하면 오류를 낸다
def checker_of(lang_id):
    return CHECKERS.get(lang_id)
