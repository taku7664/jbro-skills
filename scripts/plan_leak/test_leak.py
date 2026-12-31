# @file test_leak.py: 단계 밖의 파일을 열었는지 재는 도구를 지어낸 대화 기록으로 시험한다
# 실행 예시: python -m unittest discover -s scripts/plan_leak
import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.dont_write_bytecode = True
# @var TOOL: 시험할 도구가 든 폴더
TOOL = Path(__file__).resolve().parents[2] / "skills" / "jbro-plan" / "scripts"
sys.path.insert(0, str(TOOL))

from commands import scan  # noqa: E402

# @var STAGE: 시험에 쓰는 단계 문서
STAGE = """# 01 · 빨라진다

## 먼저 볼 것

- `src/count.py`의 `count` — 고칠 곳
- [재는 법](../../docs/bench.md#방법)
- `docs/unused.md` — 안 열 문서

## 할 일

- [ ] `data/` 안의 표를 고친다.

## 실제 결과와 발견

`docs/late.md`도 봐야 했다.
"""


# @class Box: 지어낸 프로젝트와 대화 기록을 담은 임시 폴더
class Box:

    # @func __init__: 프로젝트 파일을 만든다. 기록은 비어 있다
    def __init__(self, case):
        held = tempfile.TemporaryDirectory()
        case.addCleanup(held.cleanup)
        # @var root: 프로젝트 폴더
        self.root = Path(os.path.realpath(held.name)) / "project"
        # @var home: 기록이 쌓이는 폴더
        self.home = self.root.parent / "home"
        # @var lines: 지금까지 적은 기록
        self.lines = []
        self.write("plans/fast/01-a.md", STAGE)
        self.write("plans/fast/02-b.md", "# 02\n")
        self.write("plans/fast/PLAN.md", "# 계획\n\n[01](01-a.md) [02](02-b.md)\n")
        for name in ("src/count.py", "src/other.py", "docs/bench.md", "docs/unused.md", "docs/late.md", "data/a.csv", "AGENTS.md"):
            self.write(name, name)
        (self.root / ".git").mkdir()
        time.sleep(0.05)

    # @func write: 프로젝트 안에 파일을 쓴다
    def write(self, name, text):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")

    # @var cwd: 대화를 시작한 폴더. 비었으면 프로젝트 폴더
    cwd = None

    # @func claude: Claude Code 기록에 도구를 부른 일을 더한다
    # @param act: 도구가 도는 동안 일어날 일
    def claude(self, tool, act=None, **given):
        name = f"toolu_{len(self.lines)}"
        self.lines.append({"type": "assistant", "timestamp": _now(), "cwd": str(self.cwd or self.root),
                           "message": {"content": [{"type": "tool_use", "id": name, "name": tool, "input": given}]}})
        time.sleep(0.02)
        if act:
            act()
            time.sleep(0.02)
        self.lines.append({"type": "user", "timestamp": _now(),
                           "message": {"content": [{"type": "tool_result", "tool_use_id": name, "content": "비밀 내용"}]}})

    # @func codex: Codex 기록에 PowerShell 명령을 더한다
    def codex(self, command):
        item = {"type": "CommandExecution", "id": f"exec-{len(self.lines)}", "command": ["pwsh.exe", "-Command", command],
                "cwd": self.root.as_uri(), "aggregated_output": "비밀 내용"}
        self.lines.append({"type": "event_msg", "timestamp": _now(), "payload": {"type": "item_completed", "item": item}})

    # @func save: 적은 기록을 파일로 남기고 새 기록을 시작한다
    def save(self, name):
        path = self.home / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("\n".join(json.dumps(line, ensure_ascii=False) for line in self.lines), encoding="utf-8")
        self.lines = []
        return path

    # @func run: 도구를 실제로 실행한다
    # @param env: 더할 환경 변수. 이 컴퓨터의 진짜 대화 번호는 넘기지 않는다
    def run(self, *args, doc="plans/fast/01-a.md", **env):
        drop = ("CLAUDE_CODE_SESSION_ID", "CODEX_THREAD_ID", "PYTHONDONTWRITEBYTECODE")
        clean = {key: value for key, value in os.environ.items() if key not in drop}
        clean |= {"CLAUDE_CONFIG_DIR": str(self.home), "CODEX_HOME": str(self.home), **env}
        return subprocess.run([sys.executable, str(TOOL / "leak.py"), str(self.root / doc), *map(str, args)],
                              capture_output=True, encoding="utf-8", env=clean, cwd=self.root)


def _now():
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _part(text, title):
    lines = text.split(title + "\n", 1)
    return [line[2:].split(" (")[0] for line in lines[1].split("\n\n")[0].splitlines()] if len(lines) > 1 else []


# @class Measure: 단계 문서와 기록을 견준 결과를 본다
class Measure(unittest.TestCase):

    def test_sorts_what_was_opened(self):
        box = Box(self)
        box.claude("Read", file_path=str(box.root / "docs/late.md"))
        for name in ("plans/fast/PLAN.md", "plans/fast/01-a.md", "src/count.py", "data/a.csv", "AGENTS.md"):
            box.claude("Read", file_path=str(box.root / name))
        box.claude("Bash", command="cat docs/bench.md src/other.py && head -3 src/other.py; cat plans/fast/02-b.md")
        box.claude("Grep", pattern="x", path=str(box.root / "docs"))
        done = box.run("--record", box.save("a.jsonl"))
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertIn("적힌 파일은 3개, 적히지 않은 파일은 1개", done.stdout)
        self.assertEqual(_part(done.stdout, "적히지 않은 파일"), ["src/other.py"])
        self.assertEqual(_part(done.stdout, "다른 단계 문서"), ["plans/fast/02-b.md"])
        self.assertEqual(_part(done.stdout, "적었지만 안 연 파일"), ["docs/unused.md"])
        self.assertEqual(_part(done.stdout, "통째로 찾아본 폴더"), ["docs"])
        self.assertNotIn("비밀", done.stdout)

    def test_result_section_does_not_hide_a_leak(self):
        box = Box(self)
        box.claude("Read", file_path=str(box.root / "plans/fast/01-a.md"))
        box.claude("Read", file_path=str(box.root / "docs/late.md"))
        self.assertEqual(_part(box.run("--record", box.save("a.jsonl")).stdout, "적히지 않은 파일"), ["docs/late.md"])

    @unittest.skipUnless(os.name == "nt" or sys.platform == "darwin", "리눅스에서는 파일을 만든 때를 알 수 없다")
    def test_files_made_in_this_stage_are_not_leaks(self):
        box = Box(self)
        box.claude("Read", file_path=str(box.root / "plans/fast/01-a.md"))
        box.claude("Bash", act=lambda: box.write("out/log.txt", "1"), command="python a.py > out/log.txt; cat out/log.txt")
        self.assertEqual(_part(box.run("--record", box.save("a.jsonl")).stdout, "적히지 않은 파일"), [])

    def test_overwritten_before_reading_is_not_a_leak(self):
        box = Box(self)
        box.claude("Read", file_path=str(box.root / "plans/fast/01-a.md"))
        box.claude("Bash", command="python a.py > docs/late.md; cat docs/late.md")
        box.claude("Write", file_path=str(box.root / "src/other.py"), content="새로")
        box.claude("Read", file_path=str(box.root / "src/other.py"))
        self.assertEqual(_part(box.run("--record", box.save("a.jsonl")).stdout, "적히지 않은 파일"), [])

    def test_overwritten_after_reading_is_a_leak(self):
        box = Box(self)
        box.claude("Read", file_path=str(box.root / "plans/fast/01-a.md"))
        box.claude("Read", file_path=str(box.root / "src/other.py"))
        box.claude("Write", file_path=str(box.root / "src/other.py"), content="새로")
        box.claude("Bash", command="cat docs/late.md >> out.txt; echo 1 >> docs/late.md; echo 1 > docs/late.md")
        self.assertEqual(_part(box.run("--record", box.save("a.jsonl")).stdout, "적히지 않은 파일"), ["src/other.py", "docs/late.md"])

    @unittest.skipUnless(os.name == "nt" or sys.platform == "darwin", "리눅스에서는 파일을 만든 때를 알 수 없다")
    def test_restored_file_is_still_a_leak(self):
        box = Box(self)
        box.claude("Read", file_path=str(box.root / "plans/fast/01-a.md"))
        box.claude("Read", file_path=str(box.root / "src/other.py"))

        def restore():
            fresh = box.root / "src" / "fresh.tmp"
            fresh.write_text("새로", encoding="utf-8")
            (box.root / "src/other.py").rename(box.root.parent / "old.py")
            os.replace(fresh, box.root / "src/other.py")

        box.claude("Bash", act=restore, command="git checkout -- src/other.py")
        self.assertEqual(_part(box.run("--record", box.save("a.jsonl")).stdout, "적히지 않은 파일"), ["src/other.py"])

    def test_conversation_started_in_another_folder(self):
        box = Box(self)
        box.cwd = box.root.parent / "elsewhere"
        box.cwd.mkdir()
        for name in ("plans/fast/01-a.md", "src/count.py", "src/other.py"):
            box.claude("Read", file_path=str(box.root / name))
        done = box.run("--record", box.save("a.jsonl"))
        self.assertIn("적힌 파일은 1개", done.stdout)
        self.assertEqual(_part(done.stdout, "적히지 않은 파일"), ["src/other.py"])
        self.assertCountEqual(_part(done.stdout, "적었지만 안 연 파일"), ["docs/bench.md", "docs/unused.md"])

    def test_codex_record(self):
        box = Box(self)
        box.codex("Get-Content -Encoding utf8 plans/fast/01-a.md,src/count.py")
        box.codex("$p='src/other.py'; $t = Get-Content $p -Raw; Get-ChildItem docs")
        box.save("sessions/2026/01/02/rollout-2026-01-02T03-04-05-thread-1.jsonl")
        done = box.run(CODEX_THREAD_ID="thread-1")
        self.assertIn("(Codex)", done.stdout)
        self.assertEqual(_part(done.stdout, "적히지 않은 파일"), ["src/other.py"])

    def test_reads_only_this_conversation(self):
        box = Box(self)
        for name, extra in (("mine", "src/other.py"), ("yours", "docs/late.md")):
            box.claude("Read", file_path=str(box.root / "plans/fast/01-a.md"))
            box.claude("Read", file_path=str(box.root / extra))
            box.save(f"projects/slug/{name}.jsonl")
        self.assertEqual(_part(box.run(CLAUDE_CODE_SESSION_ID="mine").stdout, "적히지 않은 파일"), ["src/other.py"])

    def test_agent_that_did_the_stage_is_measured(self):
        box = Box(self)
        box.claude("Read", file_path=str(box.root / "plans/fast/01-a.md"))
        box.claude("Read", file_path=str(box.root / "docs/late.md"))
        box.save("projects/slug/mine.jsonl")
        box.claude("Read", file_path=str(box.root / "plans/fast/01-a.md"))
        box.claude("Read", file_path=str(box.root / "src/other.py"))
        box.save("projects/slug/mine/subagents/agent-1.jsonl")
        self.assertEqual(_part(box.run(CLAUDE_CODE_SESSION_ID="mine").stdout, "적히지 않은 파일"), ["src/other.py"])

    def test_says_when_it_cannot_measure(self):
        box = Box(self)
        box.claude("Read", file_path=str(box.root / "src/other.py"))
        record = box.save("a.jsonl")
        for done, words in ((box.run(), "기록을 찾지 못해"), (box.run("--record", record), "연 흔적이 없어"),
                            (box.run(doc="plans/none.md"), "단계 문서를 찾지 못했습니다"),
                            (box.run("--record", box.root / "none.jsonl"), "기록 파일을 찾지 못했습니다")):
            self.assertEqual(done.returncode, 2, done.stderr)
            self.assertIn(words, done.stderr)
            self.assertNotIn("Traceback", done.stderr)

    def test_changes_nothing(self):
        box = Box(self)
        box.claude("Read", file_path=str(box.root / "plans/fast/01-a.md"))
        record = box.save("a.jsonl")
        before = {path: path.read_bytes() for path in box.root.parent.rglob("*") if path.is_file()}
        box.run("--record", record)
        self.assertEqual(before, {path: path.read_bytes() for path in box.root.parent.rglob("*") if path.is_file()})
        self.assertEqual(list(TOOL.rglob("__pycache__")), [])


# @class Commands: 명령 한 줄에서 연 파일을 골라내는지 본다
class Commands(unittest.TestCase):

    # @func check: 명령마다 연 파일과 찾아본 폴더가 적은 대로인지 본다
    # @param rows: (명령, 연 파일, 찾아본 폴더) 목록
    def check(self, power, rows):
        root = Box(self).root
        for command, opened, searched in rows:
            with self.subTest(command):
                got = scan(command, str(root), power)
                self.assertEqual([sorted({os.path.relpath(path, root).replace("\\", "/") for path in some}) for some in got[:2]],
                                 [sorted(opened), sorted(searched)])

    def test_bash(self):
        self.check(False, [
            ("cat src/count.py | head -5", ["src/count.py"], []),
            ("cd src && sed -n 1,5p count.py; cat other.py", ["src/count.py", "src/other.py"], []),
            ("for f in src/*.py; do echo $f; cat \"$f\"; done", ["src/count.py", "src/other.py"], []),
            ("D=docs; cat $D/{bench,late}.md 2>/dev/null", ["docs/bench.md", "docs/late.md"], []),
            ("X=1 timeout 5 cat 'src/count.py'", ["src/count.py"], []),
            ("bash -lc \"cat src/count.py\"", ["src/count.py"], []),
            ("git show HEAD:src/count.py; git -C src diff -- other.py; git diff docs", ["src/count.py", "src/other.py"], ["docs"]),
            ("git show team/fast:src/count.py", ["src/count.py"], []),
            ("g(){ grep -n \"$1\" \"$2\" | head; }\ng word docs/late.md; g x src/count.py", ["docs/late.md", "src/count.py"], []),
            ("p(){ f=$1; shift; for n in \"$@\"; do sed -n ${n}p $f; done; }; p src/other.py 1 2", ["src/other.py"], []),
            ("g(){ cat docs/late.md; }; echo g", [], []),
            ("g(){ g; cat src/count.py; }; g", ["src/count.py"], []),
            ("grep -rn word docs src/count.py; echo a | grep a", ["src/count.py"], ["docs"]),
            ("rg word", [], ["."]),
            ("grep AGENTS.md src/count.py", ["src/count.py"], []),
            ("grep word docs/*.md", [], ["docs"]),
            ("cat <<'E' > src/new.py\ncat src/other.py\nE\ncat src/count.py # cat docs/late.md", ["src/count.py"], []),
            ("cat docs/late.md > src/count.py", ["docs/late.md"], []),
        ])

    def test_bash_things_that_do_not_show_contents(self):
        self.check(False, [(command, [], []) for command in (
            "python src/count.py", "ls docs src/count.py", "rm src/count.py", "git add src/count.py", "sed -i s/a/b/ src/count.py",
            "wc -l src/count.py", "git diff --stat src/count.py", "echo src/count.py", "cp src/count.py docs/", "rg --files docs",
            "cat 'src/*.py'", "echo hi > src/count.py", "")])

    def test_powershell(self):
        self.check(True, [
            ("Get-Content src/count.py, 'src/other.py' -Raw", ["src/count.py", "src/other.py"], []),
            ("Set-Location src; gc .\\count.py | Select-Object -First 3", ["src/count.py"], []),
            ("foreach ($f in 'src/count.py','docs/late.md') { Get-Content $f }", ["docs/late.md", "src/count.py"], []),
            ("foreach($f in @('src/count.py','docs/late.md')){Get-Content $f}", ["docs/late.md", "src/count.py"], []),
            ("$all=@('src/count.py','docs/late.md'); Get-Content $all", ["docs/late.md", "src/count.py"], []),
            ("$t=[System.IO.File]::ReadAllText('src/count.py',[Text.Encoding]::UTF8); [IO.File]::WriteAllText('src/other.py',$t)",
             ["src/count.py"], []),
            ("foreach($f in @('src/count.py')){[Console]::Write([IO.File]::ReadAllText((Resolve-Path $f).Path))}", ["src/count.py"], []),
            ("$d='docs'; $t=Get-Content \"$d/late.md\" -Raw; $t.Length", ["docs/late.md"], []),
            ("'src/count.py','docs/late.md' | ForEach-Object { Get-Content $_ }", ["docs/late.md", "src/count.py"], []),
            ("$a=(Get-Content \"src/count.py\")[1..3]; $a", ["src/count.py"], []),
            ("Select-String -Path docs/late.md -Pattern 'src/count.py'", ["docs/late.md"], []),
            ("Get-ChildItem docs; Set-Content src/count.py x", [], []),
            ("@'\nGet-Content src/other.py\n'@ | Set-Content a.txt", [], []),
        ])

    @unittest.skipUnless(os.name == "nt", "Git Bash의 /c/ 표기는 윈도우에만 있다")
    def test_git_bash_drive(self):
        root = Box(self).root
        text = root.as_posix()
        self.assertEqual(scan(f"cat /{text[0].lower()}{text[2:]}/src/count.py", str(root))[0][0].lower(), str(root / "src" / "count.py").lower())


if __name__ == "__main__":
    unittest.main()
