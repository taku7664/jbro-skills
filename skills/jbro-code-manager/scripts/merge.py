# @file merge.py: 여러 파일에 나눠 적은 클래스를 합치고, 겹치지 않는 이름을 붙인다
import posixpath
from collections import Counter

from words import bare, folder_of, last

# 클래스 하나를 여러 파일에 나눠 적지 않는 언어
_WHOLE = frozenset(("python", "javascript", "typescript", "gdscript"))


def _stem(file):
    return posixpath.basename(file).split(".")[0]


def _nearest(units, name, kind, file, module):
    """이름이 같은 것 중 가까운 것부터 고른다. 같은 파일, 이름만 다른 짝 파일, 같은 폴더, 같은 모듈 순서다. 못 고르면 None이다"""
    wanted, folder = bare(name), folder_of(file)
    same = [one for one in units if one.kind == kind and wanted in (bare(one.name), last(one.name))]
    for test in (lambda one: one.file == file, lambda one: folder_of(one.file) == folder and _stem(one.file) == _stem(file),
                 lambda one: folder_of(one.file) == folder, lambda one: one.module == module, lambda one: True):
        found = [one for one in same if test(one)]
        if found:
            return found[0] if len(found) == 1 else None
    return None


def _wrong(file, line, name, message, fix):
    return {"code": "header", "key": f"header:{file}:{name}", "file": file, "line": line, "message": message, "fix": fix}


# @func merge: 합친 클래스와 파일의 목록을 돌려준다. 주인을 못 찾은 것은 problems에 더한다
# @param stray: 다른 파일에 있는 클래스의 멤버. (멤버, 코드, 읽은 파일) 목록
def merge(units, stray, problems):
    full = [one for one in units if not one.is_name_only]
    for unit in units:
        if unit.is_name_only:
            _join_name_only(full, unit, problems)
    for unit in list(full):
        for member in [one for one in unit.members if one.wants]:
            span = next(one for one in unit.spans if one.member is member)
            if _settle(full, member, span, unit.module):
                unit.members.remove(member)
                unit.spans.remove(span)
    for member, span, read in stray:
        if not _settle(full, member, span, read.module):
            problems.append(_wrong(read.file, member.line, f"{member.kind}:{member.name}", f"@{member.kind} {member.name}의 주인이 없다",
                                   f'{member.wants}에 @class를 달거나, 앞에 "@file {posixpath.basename(read.file)}: 설명"을 적는다'))
    _find_twins(full, problems)
    _name_units(full)
    return full


def _join_name_only(full, unit, problems):
    to = _nearest(full, unit.name, unit.kind, unit.file, unit.module)
    if to and unit.kind == "class" and to.file != unit.file and unit.is_there and unit.lang in _WHOLE:
        problems.append(_wrong(unit.file, unit.line, f"{unit.kind}:{unit.name}", f"@{unit.kind} {unit.name}에 이름만 적혀 있어서 {to.file}의 것과 같은 것인지 모른다",
                               "이름만 같고 다른 것이면 설명을 적거나, 안에서만 쓰는 것이면 헤더를 지운다"))
        full.append(unit)
        return
    if to:
        to.members.extend(unit.members)
        to.spans.extend(unit.spans)
        return
    if any(one.kind == unit.kind and last(one.name) == last(unit.name) for one in full):
        message, fix = f"@{unit.kind} {unit.name}이 어느 것인지 모른다. 같은 이름이 여럿이다", "설명을 적은 파일과 같은 폴더에 두거나 이름 앞에 바깥 클래스를 붙인다"
    else:
        message = f"@{unit.kind} {unit.name}에 설명이 없다"
        fix = f"@{unit.kind} {unit.name}: 설명으로 적는다. 설명은 한 곳에만 적고 다른 곳에는 이름만 적는다"
    problems.append(_wrong(unit.file, unit.line, f"{unit.kind}:{unit.name}", message, fix))
    full.append(unit)


def _settle(full, member, span, module):
    """이름 앞에 주인을 적은 멤버를 그 클래스로 옮긴다"""
    to = _nearest(full, member.wants, "class", member.file, module)
    if not to:
        return False
    member.name = member.short
    to.members.append(member)
    to.spans.append(span)
    return True


def _find_twins(full, problems):
    """짝 파일 양쪽에 설명을 적으면 클래스가 둘로 보인다"""
    twins = {}
    for unit in full:
        if unit.kind != "class" or unit.is_name_only:
            continue
        first = twins.setdefault((folder_of(unit.file), _stem(unit.file), bare(unit.name)), unit)
        if first is unit or "<" in unit.name or "<" in first.name:
            continue
        problems.append(_wrong(unit.file, unit.line, f"twice:{unit.name}", f"{unit.name}의 설명이 두 곳에 있다. 먼저 적은 곳: {first.file}:{first.line}",
                               f"한 곳에만 설명을 적고 다른 곳에는 @class {unit.name}이라고만 적는다"))


def _name_units(full):
    """이름이 겹치면 모듈 이름을, 그래도 겹치면 파일을 붙인다"""
    used, count = set(), Counter(one.name for one in full)
    for unit in full:
        longer = f"{unit.module or folder_of(unit.file)}/{unit.name}"
        if count[unit.name] == 1 and unit.name not in used:
            unit.id = unit.name
        else:
            unit.id = longer if longer not in used else f"{unit.name}({unit.file})"
        while unit.id in used:
            unit.id += "~"
        used.add(unit.id)
