# @file init.py: 설정과 폴더 설명의 틀을 만든다. 있는 파일은 건드리지 않는다
import json
import os
import posixpath
import re

from graph import arrows_of
from headers import Span, Unit
from modules import MODULE_FILE
from project import DEFAULTS, SETTINGS, inside, list_files, load, settings, writable
from words import folder_of


def _names(text):
    found = [posixpath.normpath(one.strip().replace("\\", "/")) for one in (text or "").split(",") if one.strip()]
    return [one for one in found if one != "."]


def _has_words(root, file):
    with open(os.path.join(root, file), "rb") as opened:
        return bool(opened.read().strip())


# @func init: 만들 파일을 보여 주고, --write를 붙였으면 만든다. 종료 코드를 돌려준다
# @param given: 명령줄에서 읽은 옵션
def init(folder, given):
    root, modules, made = os.path.realpath(folder), _names(given.modules), []
    if not os.path.isdir(root):
        raise ValueError(f"폴더가 없습니다. {folder}")
    for one in modules:
        inside(root, one)
    if os.path.exists(os.path.join(root, SETTINGS)):
        config = settings(root)
    else:
        roots = _names(given.roots) or _tops(root, modules)
        if not roots:
            raise ValueError("코드 폴더를 찾지 못했습니다. --roots나 --modules에 적으세요.")
        config = {**DEFAULTS, "title": os.path.basename(root), "roots": roots}
        made.append((SETTINGS, json.dumps({"title": config["title"], "roots": roots}, ensure_ascii=False, indent=2) + "\n"))
    bases = [posixpath.normpath(one) for one in config["roots"]]
    outside = [one for one in modules if not any(base == "." or one == base or one.startswith(base + "/") for base in bases)]
    if outside:
        raise ValueError(f"{SETTINGS}의 roots 안에 있는 폴더만 모듈로 만들 수 있습니다. {', '.join(outside)}")

    # 코드가 있는 폴더마다 하나씩. --modules를 적으면 그 폴더만 만든다.
    here = {**config, "roots": [one for one in config["roots"] if os.path.isdir(os.path.join(root, one))]}
    codes, tellers, _ = list_files(root, here)
    told = [folder_of(one) for one in tellers]
    folders = [one for one in modules if one not in told] if modules else [
        one for one in dict.fromkeys(folder_of(one) for one in codes if _has_words(root, one))
        if not any(other == "." or one == other or one.startswith(other + "/") for other in told)]
    uses = _uses_of(root, here, folders) if folders and codes else {}
    for one in folders:
        made.append((posixpath.normpath(f"{one}/{MODULE_FILE}"), _frame(one, config["title"], uses.get(one), any(one == "." or code.startswith(one + "/") for code in codes))))
    if not made:
        print("만들 것이 없다. 모듈마다 이미 설명이 있다")
        return 0
    for name, _ in made:
        writable(root, name)
    for name, text in made:
        if not given.write:
            print(f"--- {name}\n{text}")
            continue
        file = writable(root, name)
        os.makedirs(os.path.dirname(file), exist_ok=True)
        with open(file, "x", encoding="utf-8", newline="\n") as opened:
            opened.write(text)
        print(f"만든 파일: {name}")
    if not given.write:
        print(f"파일 {len(made)}개. 만들려면 --write를 붙인다")
    else:
        print("TODO를 채운 뒤 check를 돌린다." + (" @uses는 지금 코드에서 찾은 연결이다. 원래 의도와 맞는지 사용자와 확인한다." if uses else ""))
    return 0


def _frame(folder, title, uses, has_code):
    tags = ([f"@uses {', '.join(uses)}"] if uses else []) + ([] if has_code else ["@planned"])
    return "\n".join([f"@module {title if folder == '.' else posixpath.basename(folder)}: TODO 하는 일을 한 문장으로", "하지 않는 일: TODO 하지 않거나 모르는 것", "",
                      "TODO 처음 보는 사람에게 소개하는 말.", "", *tags]).rstrip() + "\n"


def _uses_of(root, config, folders):
    """지금 코드에서 찾은 폴더 사이의 연결"""
    project, uses = load(root, config, extra=folders, fill=_fill), {}
    home = {one.id: one.folder for one in project.modules}
    for arrow in arrows_of(project):
        if arrow.pairs:
            uses.setdefault(home[arrow.source], []).append(arrow.target)
    return uses


def _fill(read):
    """헤더가 아직 없는 파일은 파일 하나로 보고, 클래스 이름은 선언하는 모양으로 어림한다. @uses를 제안할 때만 쓴다"""
    names = re.findall(r"^[ \t]*(?:\w+[ \t]+)*?(?:class|class_name|struct|interface|enum|record|trait|object|protocol)[ \t]+([^\W\d]\w*)", read.code, re.M)
    whole = Unit("file", posixpath.basename(read.file), read.file, 1, spans=[Span(read.file, 1, len(read.starts), read.code)])
    return [whole] + [Unit("class", name, read.file, 1, spans=[Span(read.file, 1, len(read.starts), "")]) for name in dict.fromkeys(names)]


def _tops(root, modules):
    """코드가 있는 맨 위 폴더"""
    files = list_files(root, {**DEFAULTS, "roots": ["."]})[0] + [one + "/" for one in modules]
    return ["."] if any("/" not in one for one in files) else sorted({one.split("/")[0] for one in files})
