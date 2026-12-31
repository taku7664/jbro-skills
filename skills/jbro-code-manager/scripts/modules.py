# @file modules.py: 폴더 설명(_module.md)과 흐름 문서를 읽는다
import posixpath
import re
from dataclasses import dataclass, field

from words import avoids_of, folder_of, parts, squeeze

# @var MODULE_FILE: 폴더 설명을 적는 파일 이름
MODULE_FILE = "_module.md"
_TAG = re.compile(r"\s*(?:#+\s+|[-*]\s+)?@(\S+)\s*(.*)\Z")
_KNOWN = "@module 이름: 하는 일, @area, @uses, @group 이름: 클래스, @planned만 쓴다"


# @class Module: 모듈 하나. 폴더 하나와 같다
@dataclass(eq=False)
class Module:
    folder: str  # @var folder: 폴더 경로
    file: str  # @var file: 폴더 설명의 경로. 설명이 없으면 폴더 경로다
    title: str  # @var title: 화면에 보여 줄 이름
    does: str = ""  # @var does: 하는 일
    avoids: str = ""  # @var avoids: 하지 않는 일
    about: list = field(default_factory=list)  # @var about: 소개하는 말을 나눈 조각
    area: str = ""  # @var area: 구조도에서 함께 묶을 영역
    uses: list = field(default_factory=list)  # @var uses: 써도 되는 모듈의 id
    groups: list = field(default_factory=list)  # @var groups: 클래스 묶음. title과 units가 있다
    planned: bool = False  # @var planned: 아직 만드는 중인지
    id: str = ""  # @var id: 겹치지 않는 가장 짧은 폴더 이름


# @func blank: 설명이 아직 없는 모듈
def blank(folder, title=""):
    return Module(folder, folder, title or posixpath.basename(folder))


# @func module_of: 폴더 설명 하나를 읽는다. 모양이 틀린 곳은 problems에 더한다
def module_of(file, text, problems):
    folder = folder_of(file)
    module, words, is_named = Module(folder, file, posixpath.basename(folder)), [], False

    def wrong(message, fix, line=1):
        problems.append({"code": "module", "key": f"module:{folder}:{message}", "file": file, "line": line,
                         "message": f"{folder}의 폴더 설명에 {message}", "fix": fix})

    for at, line in enumerate(text.split("\n")):
        tag = _TAG.match(line)
        if not tag:
            words.append(line)
            continue
        name, rest = tag[1], tag[2]
        head, colon, tail = rest.partition(":")
        if name == "module":
            shape = re.match(r"(.+?):\s+(.+)\Z", rest)
            if shape:
                is_named = True
                module.title = shape[1].strip()
                words.append(shape[2])
        elif name == "area":
            module.area = rest.strip()
        elif name == "uses":
            module.uses.extend(one.strip() for one in rest.split(",") if one.strip())
        elif name == "planned":
            module.planned = True
        elif name == "group" and colon and head:
            module.groups.append({"title": head.strip(), "units": re.findall(r"[^\s,<]+(?:<[^>]*>)?", tail)})
        else:
            wrong(f"알 수 없는 표시가 있다: @{name}", _KNOWN, at + 1)
    rest, avoids = avoids_of("\n".join(words).strip())
    does, *about = re.split(r"\n\s*\n", rest) if is_named else ["", rest]
    module.does, module.avoids = re.sub(r"\.\Z", "", squeeze(does)), re.sub(r"\.\Z", "", avoids)
    module.about = parts(squeeze(" ".join(about)))
    if not module.does:
        wrong("이름과 하는 일이 없다", '"@module 이름: 하는 일"로 적는다')
    if not avoids:
        wrong("하지 않는 일이 없다", '그 아래에 "하지 않는 일: 하지 않거나 모르는 것"을 적는다')
    if "TODO" in module.does or "TODO" in avoids:
        wrong("아직 채우지 않은 TODO가 있다", "사용자가 정한 내용으로 바꾼다")
    return module


# @func name_modules: 모듈마다 겹치지 않는 가장 짧은 이름을 id에 적는다. 폴더 이름이 같으면 위 폴더를 붙인다
def name_modules(modules):
    def tail(one, size):
        return one.folder.split("/")[-size:]

    for module in modules:
        size = 1
        while size < len(module.folder.split("/")) and any(one is not module and tail(one, size) == tail(module, size) for one in modules):
            size += 1
        module.id = "/".join(tail(module, size))


# @func flows_of: `### 제목` 아래에 1. `클래스`: 하는 일로 적은 순서를 읽는다
# @param given: 문서 경로. 뒤에 `#제목`을 붙이면 그 제목 아래만 읽는다
# @param text_of: 파일 내용을 돌려주는 함수. 없는 파일이면 None이다
def flows_of(given, text_of, problems):
    if not given:
        return []
    file, heading = (given.split("#") + [""])[:2]
    text, flows = text_of(file), []
    if text is None:
        problems.append({"code": "flow", "key": "flow:file", "file": file, "line": 1,
                         "message": f"흐름을 적은 문서가 없다: {file}", "fix": "문서를 만들거나 설정의 flows를 고친다"})
        return []
    is_on = not heading
    for at, line in enumerate(text.split("\n")):
        if heading and line.startswith("## "):
            is_on = line[3:].strip() == heading
        if not is_on:
            continue
        title, step = re.match(r"### (.+)\Z", line), re.match(r"[0-9]+\. (.+?): (.+)\Z", line)
        if title:
            flows.append({"title": title[1].strip(), "steps": []})
        elif step and flows:
            flows[-1]["steps"].append({"units": re.findall(r"`([^`]+)`", step[1]), "does": step[2], "file": file, "line": at + 1})
    return [flow for flow in flows if flow["steps"]]
