# @file code_manager.py: 명령줄 입구. check, review, json은 아무 파일도 쓰지 않는다
# 실행 예시: python code_manager.py check 프로젝트폴더
import json
import os
import posixpath
import subprocess
import sys
from collections import Counter
from dataclasses import dataclass, field, replace

# 검사만 해도 __pycache__ 폴더가 생기지 않게 한다. 아래 파일들을 불러오기 전에 정한다.
sys.dont_write_bytecode = True

from check import BASELINE, check, coverage, read_baseline, split  # noqa: E402
from headers import read  # noqa: E402
from init import init  # noqa: E402
from project import decode, load, portable, writable  # noqa: E402
from wiki import render  # noqa: E402
from words import parts, plain, tight  # noqa: E402

_HELP = """사용법: python code_manager.py 명령 프로젝트폴더 [옵션]
  init      설정과 폴더 설명의 틀을 보여 준다. --write를 붙이면 만든다
            --roots 폴더,폴더  --modules 폴더,폴더
  check     규격에 맞는지 본다. 어긋나면 종료 코드 1. --all 전부 보기, --json
  build     구조도와 위키를 만든다
            설정 파일이 없는 작은 폴더면 check와 build에 --roots 폴더,폴더를 붙인다
  baseline  지금 있는 문제를 적어 두고 새로 생긴 것만 잡는다. --write를 붙이면 저장한다
  review    코드는 바뀌었는데 설명이 그대로인 곳을 찾는다. 뒤에 비교할 커밋을 적는다
  json      읽은 내용을 공통 형식으로 내보낸다"""


@dataclass
class _Options:
    """명령줄에 적은 것. words는 옵션이 아닌 낱말이다"""
    words: list = field(default_factory=list)
    write: bool = False
    all: bool = False
    json: bool = False
    roots: str = ""
    modules: str = ""


def _options(args):
    given, left = _Options(), iter(args)
    for arg in left:
        name, equal, value = arg[2:].partition("=")
        if not arg.startswith("--"):
            given.words.append(arg)
        elif name in ("write", "all", "json"):
            setattr(given, name, True)
        elif name in ("roots", "modules"):
            setattr(given, name, value if equal else next(left, ""))
        else:
            raise ValueError(f"모르는 옵션입니다. --{name}")
    return given


def _dump(value):
    return json.dumps(value, ensure_ascii=False, indent=1)


def _show(problems, is_all=False):
    shown = problems if is_all else problems[:40]
    lines = [f"{one['file']}:{one['line']} {one['message']}\n    고칠 방법: {one['fix']}" for one in shown]
    if len(shown) < len(problems):
        lines.append(f"외 {len(problems) - len(shown)}개. --all로 전부 본다")
    return "\n".join(lines)


def _scope(seen):
    """무엇을 어디까지 봤는지. 검사기가 없는 언어와 안 읽은 파일을 숨기지 않는다"""
    files = ", ".join(f"{one['title']} {one['files']}개" for one in seen["languages"]) or "없음"
    found = f"읽은 파일: {files}" + (f". 모르는 확장자라 안 읽은 파일 {len(seen['others'])}개" if seen["others"] else "")
    bare = [one["title"] for one in seen["languages"] if not one["hasChecker"]]
    return found + (f"\n검사기가 없는 언어: {', '.join(bare)}. 헤더가 빠진 함수나 변수는 못 찾는다" if bare else "")


def _load(root, given):
    return load(root, roots=[one.strip() for one in given.roots.split(",") if one.strip()] or None)


def _run_check(root, given):
    project = _load(root, given)
    fresh, old, gone = split(check(project), read_baseline(project.root))
    seen = coverage(project)
    if given.json:
        print(_dump({"ok": not fresh, "problems": fresh, "known": len(old), "solved": gone, "unresolved": project.unresolved, **seen}))
        return 1 if fresh else 0
    out = sys.stderr if fresh else sys.stdout
    if fresh:
        print(_show(fresh, given.all), file=out)
    if given.all:
        for one in project.unresolved:
            print(f"못 가린 연결: {one['from']}.{one['at']}의 {one['name']}. 이 중 하나다: {', '.join(one['among'])}", file=out)
        for one in seen["skipped"]:
            print(f"읽지 않은 곳: {one['file']}:{one['line']} {one['why']}", file=out)
        if seen["others"]:
            kinds = Counter(posixpath.splitext(one)[1] or posixpath.basename(one) for one in seen["others"])
            print("안 읽은 파일: " + ", ".join(f"{name} {count}개" for name, count in kinds.items()), file=out)
    facts = [f"모듈 {len(project.modules)}개", f"클래스와 파일 {len(project.units)}개"]
    facts += [f"{words} {len(found)}개" for words, found in (("전부터 있던 문제", old), ("이름이 겹쳐 못 가린 연결", project.unresolved),
                                                            ("읽지 않은 #else 갈래", seen["skipped"]), (f"해결돼서 {BASELINE}에서 뺄 수 있는 것", gone)) if found]
    print(_scope(seen), file=out)
    print(f"{f'고칠 것 {len(fresh)}개' if fresh else '규격에 맞음'} ({', '.join(facts)})", file=out)
    return 1 if fresh else 0


def _run_build(root, given):
    project = _load(root, given)
    problems = check(replace(project, config={**project.config, "keepOutput": False}))
    fresh, _, _ = split(problems, read_baseline(project.root))
    output = project.config["output"]
    page, file = render(project, fresh).encode("utf-8", "replace"), writable(project.root, output)
    if os.path.exists(file):
        with open(file, "rb") as opened:
            if b'<meta name="made-from"' not in opened.read():
                raise ValueError(f"다른 파일이 있어서 덮어쓰지 않았습니다. {output}")
    os.makedirs(os.path.dirname(file), exist_ok=True)
    with open(file, "wb") as opened:
        opened.write(page)
    print(f"만든 파일: {output} (모듈 {len(project.modules)}개, 클래스와 파일 {len(project.units)}개, {int(len(page) / 1024 + .5)}KB)")
    if fresh:
        print(f"{_show(fresh)}\n고칠 것 {len(fresh)}개. 구조도에 빨갛게 표시했다", file=sys.stderr)
    return 1 if fresh else 0


def _run_baseline(root, given):
    project = load(root)
    problems, before = check(project), read_baseline(project.root)
    hard = [one for one in problems if one["code"] in ("unread", "module", "stale")]
    if hard:
        raise ValueError(f"이것부터 고쳐야 저장할 수 있습니다.\n{_show(hard)}")
    # 한 번 만든 목록은 줄어들기만 한다.
    kept = problems if before is None else split(problems, before)[1]
    items = {one["key"]: one.get("hash", "") for one in sorted(kept, key=lambda one: one["key"])}
    if not given.write:
        print((f"{len(items)}개를 적어 둔다" if before is None else f"{len(before)}개에서 {len(items)}개로 줄인다") + ". 저장하려면 --write를 붙인다")
        return 0
    with open(writable(project.root, BASELINE), "w", encoding="utf-8", newline="\n") as opened:
        opened.write(_dump({"about": "전부터 있던 문제. 새로 더하지 않는다.", "items": items}) + "\n")
    print(f"{BASELINE}에 {len(items)}개를 적었다")
    return 0


def _git(root, *args):
    try:
        return subprocess.run(["git", "-C", root, *args], capture_output=True, check=True).stdout
    except FileNotFoundError as error:
        raise ValueError("git을 찾지 못했습니다.") from error
    except subprocess.CalledProcessError as error:
        raise ValueError(error.stderr.decode("utf-8", "replace").strip() or f"git이 실패했습니다. {' '.join(args)}") from error


def _run_review(root, given):
    """내용이 바뀌었는데 설명이 그대로면 틀린 설명일 수 있다. 실패가 아니라 다시 읽어 볼 목록이다"""
    project, base = load(root), given.words[2] if len(given.words) > 2 else ""
    if not base or base.startswith("-"):
        raise ValueError("비교할 커밋을 적으세요. 예: review . main")
    try:
        _git(project.root, "rev-parse", "--verify", "--quiet", base + "^{commit}")
    except ValueError as error:
        raise ValueError(f"커밋을 찾지 못했습니다. {base}") from error
    prefix = _git(project.root, "rev-parse", "--show-prefix").decode("utf-8").strip()
    changed = set(_git(project.root, "diff", "--name-only", "-z", "--relative", base, "--", ".").decode("utf-8", "replace").split("\0"))
    rows = []
    for file, now in project.reads.items():
        if file not in changed:
            continue
        try:
            before = read(file, decode(_git(project.root, "show", f"{base}:{prefix}{file}")), now.lang)
        except ValueError:
            # 그때는 없던 파일이다.
            continue
        olds = {(unit.name, one.name): one for unit in before.units for one in unit.members}
        for unit in project.units:
            for one in unit.members:
                was = olds.get((unit.name, one.name)) if one.file == file else None
                if was and was.comment and plain(parts(was.comment)) == plain(one.comment) and tight(was.code) != tight(one.code):
                    rows.append(f"{one.file}:{one.line} {unit.id}.{one.name}: {plain(one.comment)}")
    print("\n".join([f"코드가 바뀌었는데 설명은 그대로인 곳 {len(rows)}개. 설명이 아직 맞는지 읽어 본다", *rows]) if rows else "코드만 바뀌고 설명이 그대로인 곳이 없다")
    return 0


def _run_json(root, given):
    print(_dump(portable(load(root))))
    return 0


_COMMANDS = {"check": _run_check, "build": _run_build, "baseline": _run_baseline, "review": _run_review, "json": _run_json, "init": init}


# @func main: 명령 하나를 실행하고 종료 코드를 돌려준다. 0은 통과, 1은 고칠 것 있음, 2는 검사하지 못함이다
# @param args: 명령줄에 적은 낱말들
def main(args):
    if args and args[0] in ("--help", "-h", "help"):
        print(_HELP)
        return 0
    try:
        given = _options(args)
        if len(given.words) < 2 or given.words[0] not in _COMMANDS:
            print(_HELP, file=sys.stderr)
            return 2
        return _COMMANDS[given.words[0]](given.words[1], given)
    except (ValueError, OSError) as error:
        print(error, file=sys.stderr)
        return 2


if __name__ == "__main__":
    # 윈도우 명령 창의 옛 글자 설정에서도 한글이 깨지거나 멈추지 않게 한다.
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8", errors="replace", newline="\n")
    sys.exit(main(sys.argv[1:]))
