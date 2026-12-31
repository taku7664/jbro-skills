# @file names.py: 파일 하나에서 어떤 클래스 이름이 보이는지 안다. 만든 이름과 불러온 이름을 찾는다
# 하지 않는 일: 누구와 이을지는 고르지 않는다. [links.py]가 고른다.
import re

_WORD = re.compile(r"(?:[^\W\d]|\$)[\w$]*")
# 이름을 선언하는 문장. 나눠 적은 클래스와, 몸통 없이 이름만 알리는 C++ 선언은 여기서 만든 것이 아니다.
_OWN = re.compile(r"(?<![\w$.@])(partial\s+)?(?:(?:class|struct|interface|enum|record|trait|protocol)\s+([^\W\d][\w$]*)\s*(<[^;{}()]*>\s*)?"
                  r"(?=[{(]|:(?!:)|(?:extends|implements|where|final)\b)"
                  r"|(?:type|using)\s+([^\W\d][\w$]*)\s*(?:<[^;{}()]*>\s*)?(?==|struct\b|interface\b))")
# 불러오는 문장. (이름들, 불러오는 곳)
_SCRIPT = (re.compile(r"\b(?:import|export)\s+([\w$*\s,{}]*?)\s*\bfrom\s*[\"']([^\"'\n]+)[\"']"),
           re.compile(r"\b(?:const|let|var|import)\s+([\w$\s,:{}]*?)\s*=\s*(?:await\s+)?(?:require|import)\s*\(\s*[\"']([^\"'\n]+)[\"']"))
# 풀어서 받은 이름. 어디서 왔는지 모르니 불러온 것으로 본다. 경로를 그대로 적은 것은 위에서 가린다.
_TAKEN = re.compile(r"\b(?:const|let|var)\s*(\{[^{}]*\})\s*=(?!=)(?!\s*(?:await\s+)?(?:require|import)\s*\(\s*[\"'])")
_PYTHON_FROM = re.compile(r"(?:^|[;:])[ \t]*from[ \t]+(\.*[\w.]*)[ \t]+import[ \t]+(\([^)]*\)|(?:[^\n\\;]|\\\n)*)", re.M)
_PYTHON_IMPORT = re.compile(r"(?:^|[;:])[ \t]*import[ \t]+([^\n;]+)", re.M)
_MODULE = re.compile(r"^[ \t]*(?:import\b(?!\s*\()|export\b)", re.M)


# @func own_names: 이 파일에서 만든 형식의 이름. 다른 파일에 같은 이름이 있어도 이 파일에서는 이것을 부른다
def own_names(read):
    # C++에서 이름 뒤에 <>를 붙인 선언은 있던 틀에 경우를 더하는 것이다.
    is_cpp = read.lang.imports == "include"
    return {hit[2] or hit[4] for hit in _OWN.finditer(read.code) if not hit[1] and not (is_cpp and hit[3])}


# @func needs_import: 불러와야만 다른 파일의 이름을 쓸 수 있는 파일인지. 불러오거나 내보내는 문장이 없는 자바스크립트는 이름을 서로 다 본다
def needs_import(read):
    return read.lang.imports == "python" or read.lang.imports == "script" and bool(_MODULE.search(read.code))


# @func imported_names: 이 프로젝트에서 불러온 이름. 외부 패키지에서 불러온 것은 뺀다. `*`가 있으면 무엇이든 불러온 것이다
# @param is_ours: 불러오는 곳이 이 프로젝트 안인지 보는 함수
def imported_names(read, is_ours):
    found = set()
    if read.lang.imports == "script":
        for pattern in _SCRIPT:
            for hit in pattern.finditer(read.plain):
                if read.code[hit.start()].strip() and is_ours(hit[2]):
                    found.update(_WORD.findall(hit[1]))
        for hit in _TAKEN.finditer(read.plain):
            if read.code[hit.start()].strip():
                found.update(_WORD.findall(hit[1]))
    if read.lang.imports == "python":
        for hit in _PYTHON_FROM.finditer(read.code):
            if is_ours(hit[1]):
                found.update(_WORD.findall(hit[2]), "*" if "*" in hit[2] else ())
        for hit in _PYTHON_IMPORT.finditer(read.code):
            found.update(_WORD.findall(hit[1]))
    return found
