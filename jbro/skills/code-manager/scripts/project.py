# @file project.py: 설정, 폴더 설명, 코드, 흐름을 읽어 공통 형식 하나로 모은다
# 하지 않는 일: 파일을 쓰지 않고, 규격에 맞는지도 판단하지 않는다. 판단은 [check.py]가 한다.
import hashlib
import json
import os
import posixpath
import re
import stat
from dataclasses import dataclass

import headers
from languages import language_of
from links import connect
from merge import merge
from modules import MODULE_FILE, blank, flows_of, module_of, name_modules
from packages import packages_of
from words import folder_of, last, parts, plain

# @var SETTINGS: 설정 파일 이름
SETTINGS = "code-manager.json"
# @var DEFAULTS: 설정에 적지 않았을 때 쓰는 값
DEFAULTS = {"title": "", "roots": [], "exclude": [], "extensions": {}, "flows": "", "output": "build/code-manager.html",
            "commentsIn": "ko", "bigClass": 200, "keepOutput": False}
_OLD = ("language", "insideVariables", "showSource")
_MOST_FILES, _MOST_BYTES = 20000, 2 * 1024 * 1024


# @class Project: 읽은 프로젝트 하나
@dataclass(eq=False)
class Project:
    root: str  # @var root: 프로젝트 폴더의 실제 경로
    config: dict  # @var config: 설정. 적지 않은 항목은 기본값으로 채웠다
    modules: list  # @var modules: 모듈 목록
    units: list  # @var units: 클래스와 파일 목록
    links: list  # @var links: 연결 목록. from, to와 이름이 나온 멤버들(at)이 있다
    unresolved: list  # @var unresolved: 이름이 겹쳐 못 가린 연결
    reads: dict  # @var reads: 파일 경로마다 읽은 결과
    others: list  # @var others: 확장자를 몰라서 안 읽은 파일
    flows: list  # @var flows: 흐름 목록
    problems: list  # @var problems: 읽으면서 찾은 어긋난 곳
    stamp: str  # @var stamp: 설정과 읽은 파일 전부의 지문


# @func hash_of: 글의 지문
def hash_of(text):
    return hashlib.sha256(text.encode("utf-8", "surrogatepass")).hexdigest()


def _kind(value):
    return {bool: "참거짓", int: "수", float: "수"}.get(type(value), type(value))


# @func settings: 프로젝트 폴더의 설정을 읽는다. 없거나 틀렸으면 멈춘다
# @param roots: 설정 파일이 없는 작은 폴더에서 대신 쓸 코드 폴더 목록
def settings(root, roots=None):
    file = os.path.join(root, SETTINGS)
    has_file = os.path.exists(file)
    if not has_file and not roots:
        raise ValueError(f"{SETTINGS}이 없습니다. 프로젝트 폴더가 맞는지 보고, 처음이면 init으로 시작하세요. 설정 없이 한 번만 보려면 --roots 코드폴더를 붙이세요.")
    if has_file and roots:
        raise ValueError(f"{SETTINGS}이 있으면 --roots를 쓰지 않습니다. 코드 폴더는 그 파일의 roots에 적으세요.")
    given = {"roots": roots}
    if has_file:
        try:
            with open(file, encoding="utf-8-sig") as opened:
                given = json.load(opened)
        except ValueError as error:
            raise ValueError(f"{SETTINGS}을 읽지 못했습니다. {error}") from error
    if not isinstance(given, dict):
        raise ValueError(f"{SETTINGS}의 형식이 다릅니다.")
    if old := [key for key in given if key in _OLD]:
        raise ValueError(f"{SETTINGS}이 예전 형식입니다. 이제 언어는 확장자로 알아내고 설명은 주석의 @class, @func 같은 헤더에서 읽습니다. "
                         f"헤더로 바꾼 뒤 지울 항목: {', '.join(old)}")
    if unknown := [key for key in given if key not in DEFAULTS]:
        raise ValueError(f"{SETTINGS}에 모르는 항목이 있습니다. {', '.join(unknown)}")
    for key, value in given.items():
        if _kind(value) != _kind(DEFAULTS[key]):
            raise ValueError(f"{SETTINGS}의 {key} 형식이 다릅니다.")
    config = {**DEFAULTS, "title": os.path.basename(root), **given}
    if config["bigClass"] != int(config["bigClass"]) or config["bigClass"] < 0:
        raise ValueError(f"{SETTINGS}의 bigClass는 줄 수입니다. 안 쓰려면 0으로 적으세요.")
    if not config["roots"]:
        raise ValueError(f"{SETTINGS}의 roots에 코드 폴더를 적으세요.")
    if not all(isinstance(one, str) for one in config["roots"] + config["exclude"]):
        raise ValueError(f"{SETTINGS}의 roots와 exclude에는 폴더 이름을 적으세요.")
    for extension, like in config["extensions"].items():
        if not re.fullmatch(r"\.\w+", extension) or not isinstance(like, str) or not language_of("a" + like):
            raise ValueError(f'{SETTINGS}의 extensions에는 {{".새확장자": ".아는확장자"}}로 적으세요. {extension}')
    for one in [*config["roots"], *config["exclude"], config["output"], config["flows"].split("#")[0]]:
        if one:
            inside(root, one)
    return config


# @func inside: 프로젝트 안의 경로를 돌려준다. 밖이면 멈춘다
def inside(root, name):
    full = os.path.normpath(os.path.join(root, name))
    if os.path.isabs(name) or os.path.splitdrive(name)[0] or full != root and not full.startswith(root.rstrip(os.sep) + os.sep):
        raise ValueError(f"프로젝트 밖의 경로는 쓸 수 없습니다. {name}")
    return full


def _is_linked(found):
    """다른 곳으로 이어진 폴더나 파일인지. 윈도우의 정션도 본다"""
    return stat.S_ISLNK(found.st_mode) or getattr(found, "st_reparse_tag", 0) == getattr(stat, "IO_REPARSE_TAG_MOUNT_POINT", None)


# @func writable: 파일을 써도 되는 자리인지 본다. 중간에 다른 곳으로 이어진 폴더나 파일이 있으면 멈춘다
def writable(root, name):
    full = at = inside(root, name)
    while at != root:
        if os.path.lexists(at) and _is_linked(os.lstat(at)):
            raise ValueError(f"다른 곳으로 이어진 경로에는 쓰지 않습니다. {name}")
        at = os.path.dirname(at)
    return full


# @func list_files: 읽을 파일을 찾아 (코드, 폴더 설명, 확장자를 모르는 파일)로 나눈다
def list_files(root, config):
    codes, tellers, others = {}, {}, {}
    skip = {posixpath.normpath(one) for one in config["exclude"]}

    def visit(folder):
        with os.scandir(os.path.join(root, folder)) as items:
            found = sorted(items, key=lambda one: one.name)
        for item in found:
            rel = f"{folder}/{item.name}" if folder else item.name
            if item.name.startswith(".") or item.name in ("node_modules", "__pycache__") or rel in skip or _is_linked(item.stat(follow_symlinks=False)):
                continue
            if item.is_dir():
                visit(rel)
                continue
            if not item.is_file():
                continue
            lang = language_of(item.name, config["extensions"])
            if item.name == MODULE_FILE:
                tellers[rel] = True
            elif not lang:
                others[rel] = True
            elif not (lang.skip and lang.skip.search(rel)):
                codes[rel] = True
            if len(codes) > _MOST_FILES:
                raise ValueError(f"파일이 {_MOST_FILES}개를 넘습니다. roots를 좁히거나 exclude를 쓰세요.")

    for one in config["roots"]:
        folder = posixpath.normpath(one)
        folder = "" if folder == "." else folder
        if not os.path.isdir(os.path.join(root, folder)):
            raise ValueError(f"roots의 폴더가 없습니다. {one}")
        visit(folder)
    return list(codes), list(tellers), list(others)


# @func decode: 파일 내용을 글로 바꾼다. UTF-8이 아니면 윈도우의 옛 한글(CP949)로 읽고, 둘 다 아니면 오류를 낸다
def decode(data):
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = data.decode("cp949")
    return text.replace("\r\n", "\n").replace("\r", "\n")


class _Loader:
    """프로젝트의 파일을 차례로 읽는다"""

    def __init__(self, root, config):
        self.root, self.config, self.problems, self.stamps = root, config, [], []
        self.modules, self.owners, self.reads, self.units, self.stray = [], {}, {}, [], []

    def text(self, file):
        try:
            with open(os.path.join(self.root, file), "rb") as opened:
                data = opened.read()
            if len(data) > _MOST_BYTES:
                raise ValueError("2 MiB를 넘습니다")
            found = decode(data)
        except (OSError, ValueError) as error:
            why = "UTF-8도 CP949도 아니다" if isinstance(error, UnicodeDecodeError) else error
            self.problems.append({"code": "unread", "key": "unread:" + file, "file": file, "line": 1, "message": f"파일을 읽지 못했다: {why}",
                                  "fix": "UTF-8로 저장하거나, 생성된 파일이면 exclude에 넣는다"})
            return None
        self.stamps.append(file + "\0" + hash_of(found))
        return found

    def own(self, module):
        self.modules.append(module)
        self.owners[module.folder] = module

    def owner_of(self, file):
        folder = folder_of(file)
        while folder not in self.owners and folder != ".":
            folder = folder_of(folder)
        return self.owners.get(folder)

    def read_modules(self, codes, tellers, extra):
        for file in tellers:
            found = self.text(file)
            if found is not None:
                self.own(module_of(file, found, self.problems))
        for folder in extra:
            self.own(blank(folder))
        # 코드가 한 폴더에만 있으면 나눌 구조가 없다. 폴더 설명이 없어도 그 폴더를 모듈 하나로 본다.
        places = {folder_of(one) for one in codes}
        if not self.modules and len(places) == 1:
            self.own(blank(places.pop(), self.config["title"]))
        name_modules(self.modules)

    def read_codes(self, codes, fill):
        lost = {}
        for file in codes:
            module, lang, found = self.owner_of(file), language_of(file, self.config["extensions"]), self.text(file)
            if found is None or lang.skip_text and lang.skip_text.search(found[:2000]):
                continue
            if not module and found.strip():
                lost[folder_of(file)] = lost.get(folder_of(file), 0) + 1
            read = headers.read(file, found, lang)
            read.module = module.id if module else ""
            if fill and not read.units and read.has_code:
                read.units = fill(read)
            self.reads[file] = read
            for one in read.problems:
                self.problems.append({"code": "header", "key": f"header:{file}:{one['name']}", "file": file, "line": one["line"],
                                      "message": one["message"], "fix": one["fix"]})
            for unit in read.units:
                unit.module, unit.lang = read.module, lang.id
                self.units.append(unit)
            self.stray.extend((member, span, read) for member, span in read.stray)
        for folder, count in lost.items():
            self.problems.append({"code": "module", "key": f"module:{folder}:없음", "file": folder, "line": 1,
                                  "message": f"{folder}에 폴더 설명이 없다 (코드 파일 {count}개)",
                                  "fix": f"하는 일과 하지 않는 일을 적은 파일을 만든다: {posixpath.normpath(folder + '/' + MODULE_FILE)}"})

    def flow_text(self, name):
        return (self.text(name) or "") if os.path.exists(os.path.join(self.root, name)) else None

    def autoloads(self):
        """고도의 자동 로드. 클래스 이름이 아니어도 어디서나 부를 수 있다"""
        if not os.path.exists(os.path.join(self.root, "project.godot")):
            return {}
        after = re.split(r"^\[autoload\]$", self.text("project.godot") or "", flags=re.M)
        return dict(re.findall(r'^(\w+)="\*?res://(.+?)"', re.split(r"^\[", after[1], flags=re.M)[0], re.M)) if len(after) > 1 else {}

    def packages(self):
        """자바스크립트가 이름으로 부르는 폴더"""
        def text_of(name):
            return self.text(name) if os.path.isfile(os.path.join(self.root, name)) else None

        return packages_of([file for file, read in self.reads.items() if read.lang.imports == "script"], text_of)


# @func load: 프로젝트를 읽어 모듈, 클래스, 연결, 흐름을 담아 돌려준다. 규격에 어긋난 헤더는 problems에 모은다
# @param extra: 폴더 설명이 아직 없지만 모듈로 볼 폴더. init이 지금 연결을 볼 때만 쓴다
# @param fill: 헤더가 하나도 없는 파일에서 클래스를 대신 찾는 함수. init만 쓴다
def load(folder, config=None, roots=None, extra=(), fill=None):
    root = os.path.realpath(folder)
    if not os.path.isdir(root):
        raise ValueError(f"폴더가 없습니다. {folder}")
    config = config or settings(root, roots)
    codes, tellers, others = list_files(root, config)
    loader = _Loader(root, config)
    loader.read_modules(codes, tellers, extra)
    loader.read_codes(codes, fill)
    units = merge(loader.units, loader.stray, loader.problems)
    for unit in units:
        unit.files = list(dict.fromkeys([unit.file, *(one.file for one in unit.spans)]))
        unit.lines = sum(bool(line.strip()) for one in unit.spans for line in one.code.split("\n"))
        unit.purpose, unit.avoids, unit.about = parts(unit.purpose), parts(unit.avoids), parts(unit.about)
        for one in unit.members:
            one.comment = parts(one.comment)
    links, unresolved = connect(units, loader.reads, config["roots"], loader.autoloads(), loader.packages())
    flows = flows_of(config["flows"], loader.flow_text, loader.problems)
    # 어느 쪽이든 모듈 사이의 화살표가 그대로면 못 가려도 된다.
    homes, near = {one.id: one.module for one in units}, {one.id: {one.module} for one in units}
    for link in links:
        near[link["from"]].add(homes[link["to"]])
    unclear = [one for one in unresolved if any(homes[name] not in near[one["from"]] for name in one["among"])]
    stamp = hash_of(json.dumps(config, ensure_ascii=False, separators=(",", ":")) + "\n".join(sorted(loader.stamps)))
    return Project(root, config, loader.modules, units, _join(links), unclear, loader.reads, others, flows, loader.problems, stamp)


def _join(links):
    found = {}
    for link in links:
        one = found.setdefault((link["from"], link["to"]), {"from": link["from"], "to": link["to"], "at": []})
        if link["at"] not in one["at"]:
            one["at"].append(link["at"])
    return list(found.values())


# @func is_inside: 안에서만 쓰는 것으로 보이는지. 이름이 _나 #로 시작하거나 선언에 private이 있으면 그렇다
def is_inside(member):
    return last(member.name).startswith(("_", "#")) or bool(re.search(r"\bprivate\b", member.head.code))


# @func portable: 다른 도구에 넘길 공통 JSON. 코드 원문은 뺀다
def portable(project):
    return {
        "modules": [{key: getattr(one, key) for key in ("id", "title", "does", "avoids", "area", "uses", "groups", "planned")} for one in project.modules],
        "units": [{
            "id": unit.id, "kind": unit.kind, "module": unit.module, "file": unit.file, "lines": unit.lines,
            "purpose": plain(unit.purpose), "avoids": plain(unit.avoids), "about": plain(unit.about),
            "members": [{"kind": one.kind, "name": one.name, "file": one.file, "line": one.line, "public": not is_inside(one), "comment": plain(one.comment),
                         "params": [{"name": param.name, "comment": param.comment} for param in one.params]} for one in unit.members],
        } for unit in project.units],
        "links": project.links,
        "flows": [{"title": flow["title"], "steps": [{"units": step["units"], "does": step["does"]} for step in flow["steps"]]} for flow in project.flows],
        "unresolved": project.unresolved,
        "unread": project.others,
    }
