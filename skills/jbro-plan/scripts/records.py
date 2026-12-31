# @file records.py: Claude Code와 Codex가 남긴 대화 기록에서 파일을 연 순서를 읽는다
# 하지 않는 일: 대화 내용은 꺼내지 않는다. 도구를 부른 줄만 보고, 문서와 견주는 일은 leak.py가 한다.
import json
import os
import re
import time
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from urllib.parse import unquote, urlparse

from commands import place, scan


# @class Call: 도구를 한 번 부른 일
@dataclass
class Call:
    # @var began: 부른 때. 1970년부터 센 초
    began: float
    # @var ended: 끝난 때. 아직 안 끝났으면 지금
    ended: float
    # @var cwd: 그때 있던 폴더
    cwd: str
    # @var opened: 내용을 본 파일
    opened: list = field(default_factory=list)
    # @var searched: 통째로 찾아본 폴더
    searched: list = field(default_factory=list)
    # @var made: 새로 쓴 파일
    made: list = field(default_factory=list)


# @func current: 지금 대화의 기록 파일을 (도구 이름, 파일 목록)으로 돌려준다. 다른 대화는 찾지 않는다
def current():
    found, claude, codex = [], os.environ.get("CLAUDE_CODE_SESSION_ID"), os.environ.get("CODEX_THREAD_ID")
    if claude:
        home = Path(os.environ.get("CLAUDE_CONFIG_DIR") or Path.home() / ".claude") / "projects"
        found += [("Claude Code", [path]) for path in home.glob(f"*/{claude}.jsonl")]
        found += [("Claude Code", [path]) for path in home.glob(f"*/{claude}/subagents/**/*.jsonl")]
    if codex:
        home = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex") / "sessions"
        pages = sorted(home.glob(f"**/*{codex}*.jsonl"))
        found += [("Codex", pages)] if pages else []
    return found


# @func calls: 기록 파일에서 도구를 부른 일을 시간 순서로 돌려준다
def calls(files):
    found = {}
    for path in files:
        with open(path, encoding="utf-8", errors="replace") as lines:
            for line in lines:
                if '"tool_use"' in line:
                    _claude(line, found)
                elif '"tool_result"' in line:
                    _result(line, found)
                elif '"CommandExecution"' in line or '"ImageView"' in line:
                    _codex(line, found)
    return sorted(found.values(), key=lambda call: call.began)


# @func _claude: Claude Code 기록 한 줄에서 부른 도구를 found에 담는다
def _claude(line, found):
    entry = _load(line)
    content = (entry.get("message") or {}).get("content")
    for block in content if isinstance(content, list) else []:
        if not isinstance(block, dict) or block.get("type") != "tool_use" or not entry.get("cwd"):
            continue
        name, given, call = block["name"], block.get("input") or {}, Call(_time(entry), time.time(), entry["cwd"])
        path = given.get("file_path") or given.get("notebook_path") or given.get("path")
        if name in ("Bash", "PowerShell"):
            call.opened, call.searched, call.made = scan(given.get("command") or "", call.cwd, name == "PowerShell")
        elif name in ("Read", "NotebookRead") and path:
            call.opened = [place(path, call.cwd)]
        elif name == "Write" and path:
            call.made = [place(path, call.cwd)]
        elif name == "Grep":
            target = place(path or ".", call.cwd)
            (call.opened if os.path.isfile(target) else call.searched).append(target)
        found[block["id"]] = call


# @func _result: 도구가 끝난 때를 채운다. 출력이 길 수 있어 필요한 두 값만 찾는다
def _result(line, found):
    done = re.search(r'"timestamp":\s*"([^"]+)"', line)
    for name in re.findall(r'"tool_use_id":\s*"([^"]+)"', line):
        if name in found and done:
            found[name].ended = _time({"timestamp": done[1]})


# @func _codex: Codex 기록 한 줄에서 실행한 명령과 본 그림을 found에 담는다
def _codex(line, found):
    entry = _load(line)
    item = (entry.get("payload") or {}).get("item") or {}
    command, now = item.get("command"), _time(entry)
    if item.get("type") == "ImageView" and item.get("path"):
        path = _local(item["path"])
        found[item["id"]] = Call(now, now, os.path.dirname(path), [path])
    elif item.get("type") == "CommandExecution" and command:
        words = command if isinstance(command, list) else ["bash", command]
        call = Call(now, now, _local(item.get("cwd") or "."))
        power = bool(re.search(r"(pwsh|powershell)(\.exe)?$", words[0], re.I))
        call.opened, call.searched, call.made = scan(words[-1], call.cwd, power)
        found[item["id"]] = call


def _load(line):
    try:
        return json.loads(line)
    except ValueError:
        return {}


# @func _local: file:// 주소를 이 컴퓨터의 경로로 바꾼다
def _local(text):
    if not text.startswith("file:"):
        return text
    path = unquote(urlparse(text).path)
    return path[1:] if re.match(r"/[A-Za-z]:", path) else path


def _time(entry):
    return datetime.fromisoformat(entry["timestamp"].replace("Z", "+00:00")).timestamp()
