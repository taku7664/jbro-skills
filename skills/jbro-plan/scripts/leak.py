# @file leak.py: 단계를 하면서 문서에 적히지 않은 파일을 열었는지 잰다
# 하지 않는 일: 아무 파일도 고치지 않는다. 연 파일이 꼭 필요했는지는 판단하지 않는다.
#
# 실행 예시: python leak.py plans/faster/01-compile.md
import os
import re
import sys
from collections import Counter
from datetime import datetime
from fnmatch import fnmatch
from pathlib import Path

# 재기만 해도 __pycache__ 폴더가 생기지 않게 한다. 아래 파일을 불러오기 전에 정한다.
sys.dont_write_bytecode = True

from commands import place  # noqa: E402
from records import calls, current  # noqa: E402

_HELP = """사용법: python leak.py 단계문서 [--record 기록파일]
  지금 대화에서 단계 문서를 연 뒤로 어떤 파일을 열었는지 문서와 견준다.
  --record  다른 대화의 기록 파일을 직접 고른다"""
# @var _GUIDES: AI가 늘 읽는 지침 파일. 단계의 자료로 세지 않는다
_GUIDES = {"claude.md", "agents.md", "skill.md"}


# @func measure: 단계 문서와 부른 도구를 견줘 새어 나간 곳을 나눠 담는다. 문서를 연 적이 없으면 None
# @param doc: 단계 문서의 위치
# @param used: [calls]가 돌려준 목록
def measure(doc, used):
    me = _key(doc)
    first = next((call for call in used if me in map(_key, call.opened)), None) \
        or next((call for call in used if me in map(_key, call.made)), None)
    if not first:
        return None
    used = used[used.index(first):]
    folder = os.path.dirname(os.path.abspath(doc))
    roots = list(dict.fromkeys(filter(None, [_root(folder), _root(first.cwd) or first.cwd])))
    bases = list(dict.fromkeys([folder, *roots, *(call.cwd for call in used)]))
    whole = Path(doc).read_text(encoding="utf-8")
    text = re.sub(r"^## 실제 결과.*", "", whole, flags=re.M | re.S)
    plan = os.path.join(folder, "PLAN.md")
    shared = Path(plan).read_text(encoding="utf-8") if os.path.isfile(plan) else ""
    names, times, seen, made = _names(text + "\n" + shared), Counter(), {}, set()
    for call in used:
        # 읽기 전에 새로 쓴 파일만 이 단계에서 만든 것이다. 읽고 나서 고쳐 쓴 파일은 새어 나간 것이다.
        made |= {_key(path) for path in call.made} - seen.keys()
        for path in dict.fromkeys(call.opened):
            times[_key(path)] += 1
            seen.setdefault(_key(path), (path, call))
    result = {"since": first.began, "stages": [], "extra": [], "unused": [], "searched": [], "listed": 0}
    for key, (path, call) in seen.items():
        if key in (me, _key(plan)) or not os.path.isfile(path) or _tool(path, roots):
            continue
        shown = (_show(path, roots), times[key])
        if _key(os.path.dirname(path)) == _key(folder) and path.lower().endswith(".md"):
            result["stages"].append(shown)
        elif _match(path, names, bases):
            result["listed"] += 1
        elif not (key in made or _born(path, first.began, call.ended)):
            result["extra"].append(shown)
    first_look = re.search(r"^## 먼저 볼 것[^\n]*\n(.*?)(?=^## |\Z)", text, flags=re.M | re.S)
    for name in _names(first_look[1]) if first_look else []:
        real = next((place(name, base) for base in bases if os.path.isfile(place(name, base))), None)
        if real and _key(real) not in seen and _key(real) not in (me, _key(plan)):
            result["unused"].append(_show(real, roots))
    result["unused"] = list(dict.fromkeys(result["unused"]))
    result["searched"] = list(dict.fromkeys(
        _show(path, roots) for call in used for path in call.searched if not _tool(path, roots)))
    return result


# @func _key: 같은 파일이면 같은 글자가 되게 바꾼 경로. 연결된 폴더는 원래 위치로 푼다
def _key(path):
    return os.path.normcase(os.path.realpath(path))


# @func _root: 이 폴더가 든 git 저장소의 맨 위. 저장소가 아니면 None
def _root(folder):
    return next((str(one) for one in [Path(folder), *Path(folder).parents] if (one / ".git").exists()), None)


def _inside(path, folder):
    return _key(path) == _key(folder) or _key(path).startswith(_key(folder).rstrip(os.sep) + os.sep)


# @func _tool: 스킬, AI 도구의 설정, AI가 늘 읽는 지침이면 True. 단계의 자료가 아니라서 뺀다
# @param roots: 프로젝트 폴더. 계획을 둔 저장소와 대화를 시작한 저장소가 다를 수 있다
def _tool(path, roots):
    if os.path.basename(path).lower() in _GUIDES:
        return True
    if any(_inside(path, root) for root in roots):
        return _inside(path, Path(__file__).resolve().parents[1])
    homes = [Path.home() / name for name in (".claude", ".codex", ".agents")]
    return any(_inside(path, home) for home in homes) or any((one / "SKILL.md").is_file() for one in Path(path).parents)


# @func _born: 이 단계에서 새로 생긴 파일이면 True. 리눅스에서는 만든 때를 알 수 없어 늘 False다
# @param ended: 그 파일을 처음 연 도구가 끝난 때. 그 뒤에 생겼으면 되돌리면서 다시 쓴 파일이다
def _born(path, began, ended):
    info = os.stat(path)
    born = getattr(info, "st_birthtime", info.st_ctime if os.name == "nt" else None)
    return born is not None and began <= born <= ended


# @func _names: 문서에 나온 파일 이름을 모은다. 백틱, 링크, 확장자가 있는 낱말을 본다
def _names(text):
    found = [word for piece in re.findall(r"`([^`\n]+)`", text) for word in [piece, *piece.split()]]
    found += re.findall(r"\]\(<?([^)>\n]+)", text)
    found += re.findall(r"[A-Za-z0-9_./\\-]+\.[A-Za-z0-9]{1,8}(?![A-Za-z0-9])", text)
    clean = [re.sub(r"(#.*|:\d[\d,:-]*)$", "", name).replace("\\", "/").strip() for name in found if "://" not in name]
    return list(dict.fromkeys(name for name in clean if re.search(r"\w", name)))


# @func _match: 문서에 적힌 파일이거나 적힌 폴더 안의 파일이면 True
# @param bases: 문서에 적힌 상대 경로를 풀어 볼 폴더
def _match(path, names, bases):
    whole = _key(path).replace("\\", "/")
    for name in names:
        tail = os.path.normcase(re.sub(r"^(\.{1,2}/)+", "", name)).replace("\\", "/")
        if whole.endswith("/" + tail) or ("*" in tail and fnmatch(whole, "*/" + tail)):
            return True
        if any(os.path.isdir(place(name, base)) and _inside(path, place(name, base)) for base in bases if tail.strip("./")):
            return True
    return False


# @func _show: 보여 줄 경로. 홈 폴더는 ~로 줄여 사용자 이름이 안 나오게 한다
def _show(path, roots):
    for root in roots:
        if _inside(path, root):
            return os.path.relpath(os.path.realpath(path), os.path.realpath(root)).replace("\\", "/")
    home = str(Path.home())
    return (("~" + path[len(home):]) if _inside(path, home) else path).replace("\\", "/")


# @func report: 잰 결과를 사람이 읽는 글로 바꾼다
def report(result, tool):
    since = datetime.fromtimestamp(result["since"]).strftime("%H:%M")
    out = [f"{since}에 단계 문서를 연 뒤로 쟀습니다. ({tool})",
           f"적힌 파일은 {result['listed']}개, 적히지 않은 파일은 {len(result['extra'])}개 열었습니다."]
    for title, rows in (("적히지 않은 파일", result["extra"]), ("다른 단계 문서", result["stages"])):
        out += ["", title, *(f"- {name} ({count}번)" for name, count in rows)] if rows else []
    for title, rows in (("적었지만 안 연 파일", result["unused"]), ("통째로 찾아본 폴더", result["searched"])):
        out += ["", title, *(f"- {name}" for name in rows)] if rows else []
    return "\n".join([*out, "", "코드 안에서 읽은 파일과 다른 AI에게 맡긴 일은 세지 못합니다."])


def _main(args):
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    record = args.pop(args.index("--record") + 1) if "--record" in args[:-1] else None
    words = [arg for arg in args if not arg.startswith("-")]
    if len(words) != 1:
        print(_HELP)
        return 2
    doc = words[0]
    if not os.path.isfile(doc):
        print(f"단계 문서를 찾지 못했습니다. {doc}", file=sys.stderr)
        return 2
    if record and not os.path.isfile(record):
        print(f"기록 파일을 찾지 못했습니다. {record}", file=sys.stderr)
        return 2
    records = [("고른 기록", [record])] if record else current()
    if not records:
        print("지금 대화의 기록을 찾지 못해 재지 못했습니다. Claude Code와 Codex에서만 잴 수 있습니다.", file=sys.stderr)
        return 2
    best = None
    for tool, files in records:
        used = calls(files)
        result = measure(doc, used)
        if result and (not best or used[-1].began > best[0]):
            best = (used[-1].began, result, tool)
    if not best:
        print("이 대화에서 단계 문서를 연 흔적이 없어 재지 못했습니다.", file=sys.stderr)
        return 2
    print(report(best[1], best[2]))
    return 0


if __name__ == "__main__":
    sys.exit(_main(sys.argv[1:]))
