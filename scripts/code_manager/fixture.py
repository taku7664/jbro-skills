# @file fixture.py: 시험마다 책방을 임시 폴더에 만들고 도구를 실행한다
import base64
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

sys.dont_write_bytecode = True
# @var TOOL: 시험할 도구가 있는 폴더
TOOL = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../skills/jbro-code-manager/scripts"))
sys.path.insert(0, TOOL)

from check import check  # noqa: E402
from project import load  # noqa: E402


# @func no_checker: 언어별 검사기를 모두 끈다
def no_checker(lang_id):
    return None


# @func swap: 글 하나를 바꾸는 함수를 만든다. 처음 나온 것만 바꾼다
# @param old: 바꿀 글
# @param new: 넣을 글
def swap(old, new):
    return lambda text: text.replace(old, new, 1)


# @func more: 글 끝에 이어 붙이는 함수를 만든다
def more(added):
    return lambda text: text + added


# @func config: 설정 몇 가지만 바꾸는 변경을 만든다
def config(**given):
    return {"code-manager.json": lambda text: json.dumps({**json.loads(text), **given}, ensure_ascii=False)}


# @func run: 도구를 명령줄에서 실행한다
def run(*args):
    return subprocess.run([sys.executable, os.path.join(TOOL, "code_manager.py"), *args], capture_output=True, encoding="utf-8")


# @func write: 폴더를 만들고 파일을 쓴다. 줄바꿈을 바꾸지 않는다
# @param data: 글이나 바이트
def write(root, name, data):
    file = os.path.join(root, name)
    os.makedirs(os.path.dirname(file), exist_ok=True)
    with open(file, "wb") as opened:
        opened.write(data if isinstance(data, bytes) else data.encode("utf-8"))


# @func text_of: 파일의 글
def text_of(root, name):
    with open(os.path.join(root, name), encoding="utf-8", newline="") as opened:
        return opened.read()


# @func state: 파일 이름, 내용, 고친 시각. 검사가 아무것도 안 건드렸는지 볼 때 쓴다
def state(root):
    found = []
    for folder, _, files in os.walk(root):
        for name in files:
            file = os.path.join(folder, name)
            with open(file, "rb") as opened:
                found.append((file, base64.b64encode(opened.read()), os.stat(file).st_mtime_ns))
    return sorted(found)


# @class ShopTest: 책방으로 하는 시험의 바탕
class ShopTest(unittest.TestCase):
    maxDiff = None  # @var maxDiff: 다른 곳을 줄이지 않고 다 보여 준다

    # @func shop: 책방을 만들고 폴더 경로를 돌려준다. 경로에 한글과 빈칸을 넣어 둔다
    # @param changes: 바꿀 파일. 글이나 바이트면 그대로 쓰고, 함수면 원래 글을 고치고, None이면 만들지 않는다
    def shop(self, files, changes=None):
        home = tempfile.mkdtemp(prefix="code-manager-", dir=os.path.realpath(tempfile.gettempdir()))
        self.addCleanup(shutil.rmtree, home, ignore_errors=True)
        root = os.path.join(home, "책방 하나")
        for name, given in {**files, **(changes or {})}.items():
            made = given(files[name]) if callable(given) else given
            if callable(given):
                self.assertNotEqual(made, files[name], "바뀐 것이 없다: " + name)
            if made is not None:
                write(root, name, made)
        return root

    # @func codes: 책방을 검사해 나온 문제를 `종류 이름`으로 돌려준다
    # @param how: check에 넘길 검사기. 비우면 언어별 검사기를 모두 쓴다
    def codes(self, root, **how):
        return [one["code"] + " " + one["key"][len(one["code"]) + 1:] for one in check(load(root), **how)]

    # @func catches: 어긋난 곳 하나를 넣은 책방마다 그 자리를 짚는지, 넣기 전에는 조용한지 본다
    # @param cases: (나와야 할 문제, 바꿀 파일, 바꿀 내용) 목록
    def catches(self, files, cases):
        self.assertEqual(self.codes(self.shop(files), checkers=no_checker), [])
        for wanted, file, change in cases:
            with self.subTest(wanted):
                self.assertIn(wanted, self.codes(self.shop(files, {file: change}), checkers=no_checker))

    # @func drop_each: 헤더를 하나씩 지우면 그 이름으로 걸리고, 되돌리면 조용한지 본다. 지워 본 헤더 수를 돌려준다
    # @param endings: 헤더를 지울 파일의 확장자
    def drop_each(self, files, *endings):
        self.assertEqual(self.codes(self.shop(files)), [])
        count = 0
        for file, text in files.items():
            rows = text.split("\n") if file.endswith(endings) else []
            for i, row in enumerate(rows):
                head = re.search(r"@(?:class|func|var|event) ([^:\s]+):", row)
                if not head:
                    continue
                count += 1
                name = re.split(r"\.|::", re.sub("<.*", "", head[1]))[-1]
                lost = self.codes(self.shop(files, {file: "\n".join(rows[:i] + rows[i + 1:])}))
                self.assertTrue(any(one.startswith(f"absent {file}:") and re.search(f"[:.]{name}$", one) for one in lost), f"{file} {row}\n{lost}")
        return count
