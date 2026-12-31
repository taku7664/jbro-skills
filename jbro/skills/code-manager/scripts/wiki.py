# @file wiki.py: 읽은 내용을 HTML 파일 하나로 만든다. 첫 장은 구조도, 나머지는 모듈과 클래스마다 한 장이다
# 하지 않는 일: 상자의 자리는 정하지 않는다. [layout.py]가 정한다. 화살표는 화면을 연 뒤 `page.js`가 그린다.
import json
import os
import re
from collections import Counter, defaultdict
from datetime import date
from urllib.parse import quote

from layout import layout
from project import is_inside
from words import bare, last, plain

_WORDS = {"event": "이벤트", "var": "변수", "func": "함수"}
_LINE = '<svg width="30" height="10"><path d="M0 5H30"/></svg>'
_ARROW = '<svg width="30" height="10"><path d="M0 5H22"/><path class="tip" d="M30 5l-9-4.5v9z"/></svg>'
_NONE = '<li class="none">없음</li>'


def _template(name):
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "templates", name), encoding="utf-8") as opened:
        return opened.read()


def _esc(text):
    return str(text).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")


def _link(key, inner, more=""):
    return f'<a href="#{_esc(quote(key, safe=";,/?:@&=+$#!*()" + chr(39)))}"{more}>{inner}</a>'


def _title(one):
    """모듈 이름과 폴더 이름"""
    return f"{_esc(one.title)}<code>{_esc(one.id)}</code>"


class _Wiki:
    def __init__(self, project, problems):
        self.project, self.problems, self.config = project, problems, project.config
        self.units, self.map = project.units, layout(project)
        self.by_id, self.modules = {one.id: one for one in self.units}, {one.id: one for one in project.modules}
        self.by_name = {name: one for one in self.units for name in (last(one.name), bare(one.name), one.name, one.id)}
        self.regions = [region for line in self.map.lines for region in line]
        self.tones = {card.id: self.tone(region) for region in self.regions for card in region.cards}
        self.uses, self.used_by = defaultdict(list), defaultdict(list)
        for one in project.links:
            self.uses[one["from"]].append(one["to"])
            self.used_by[one["to"]].append(one["from"])
        rows = [*self.map.top, *(row for region in self.regions for row in region.rows), *self.map.bottom]
        self.order = [self.modules[card.id] for row in rows for card in row]
        self.wrong = {one["key"] for one in problems if one["code"] == "uses"}
        # 같은 이름의 함수가 여럿이면 자리 이름에 번호를 붙인다.
        for unit in self.units:
            seen = Counter()
            for member in unit.members:
                seen[member.name] += 1
                member.key = f"c/{unit.id}/{member.name}" + (f"~{seen[member.name]}" if seen[member.name] > 1 else "")

    @staticmethod
    def tone(region):
        return f"t{(region.tone - 1) % 6 + 1}" if region.tone else ""

    def groups_of(self, module):
        """(묶음 이름, [(클래스, 이름)]) 목록. 아직 안 만든 클래스는 None이다"""
        groups, listed = [], set()
        for group in module.groups:
            found = []
            for name in group["units"]:
                unit = self.by_name.get(name)
                unit = unit if unit and unit.module == module.id else None
                listed.add(unit)
                found.append((unit, unit.id if unit else name))
            groups.append((group["title"], found))
        rest = [(one, one.id) for one in self.units if one.module == module.id and one not in listed]
        return groups + ([("묶음에 없음" if groups else "", rest)] if rest else [])

    def tell(self, pieces, unit=None):
        """설명. 가리키는 이름이 있으면 링크로 만든다"""
        return "".join(_esc(one["text"]) if "text" in one else f"<code>{_esc(one['code'])}</code>" if "code" in one else self.reference(one["ref"], unit) for one in pieces)

    def reference(self, ref, unit):
        name, inner = bare(ref), f"<code>{_esc(ref)}</code>"
        known = self.by_name.get(ref) or self.by_name.get(name)
        if known:
            return _link("c/" + known.id, inner)
        if ref in self.modules:
            return _link("m/" + ref, inner)
        outer, dot, word = name.rpartition(".")
        owner = self.by_name.get(outer) if dot else unit
        found = next((one for one in owner.members if last(one.name) == word), None) if owner else None
        return _link(found.key, inner) if found else inner

    # 구조도
    @staticmethod
    def name_row(unit, name):
        inner = f'<i class="n"></i><code>{_esc(name)}</code><span class="job">'
        if not unit:
            return f'<li data-unit="{_esc(name)}" class="planned"><span class="one" title="아직 코드가 없다">{inner}아직 만들지 않았다</span></span></li>'
        purpose = _esc(plain(unit.purpose))
        row = _link("c/" + name, f"{inner}{purpose or '설명이 없다'}</span>", f' class="one" title="{purpose}"')
        return f'<li data-unit="{_esc(name)}">{row}</li>'

    def names(self, card):
        if card.rest:
            rows = "".join(self.name_row(self.by_id.get(name), name) for name in card.names)
            more = _link("m/" + card.id, f"외 {card.rest}개", ' class="one"')
            return f'<div class="group"><ul>{rows}<li class="rest">{more}</li></ul></div>'
        return "".join(f'<div class="group">{f"<h4>{_esc(title)}</h4>" if title else ""}<ul>{"".join(self.name_row(*one) for one in found)}</ul></div>'
                       for title, found in self.groups_of(self.modules[card.id]))

    def card(self, card, kind=""):
        module = self.modules[card.id]
        return (f'<section class="card {kind} {"soon" if module.planned else ""}" data-module="{_esc(card.id)}" style="flex-grow:{card.letters}"><div class="head">'
                f'<h3>{_link("m/" + card.id, _title(module))}{"<em>만드는 중</em>" if module.planned else ""}</h3>'
                f'<p class="does">{_esc(module.does) or "하는 일이 적혀 있지 않다"}</p><p class="not">{_esc(module.avoids)}</p></div><div class="names">{self.names(card)}</div></section>')

    def bands(self):
        """영역 위와 아래에 넓게 놓는 줄"""
        def band(row, kind):
            return f'<div class="row band">{"".join(self.card(one, kind) for one in row)}</div>'

        return "".join(band(row, "dark" if not i and len(row) == 1 else "plain") for i, row in enumerate(self.map.top)), "".join(band(row, "base") for row in self.map.bottom)

    def region(self, region):
        is_named = region.title and not (len(region.cards) == 1 and self.modules[region.cards[0].id].title == region.title)
        rows = "".join(f'<div class="row">{"".join(map(self.card, row))}</div>' for row in region.rows)
        return f'<div class="region {self.tone(region)}">{f"<h2>{_esc(region.title)}</h2>" if is_named else ""}{rows}</div>'

    def legend(self):
        arrows, states = self.map.arrows, {one["state"] for one in self.map.arrows}
        rows = [(True, "", f"{_ARROW}쓰는 쪽에서 쓰이는 쪽으로. 아래는 위를 모른다"),
                (arrows, "out", f"{_ARROW}가리킨 모듈이 쓰는 것"),
                (arrows, "in", f"{_ARROW}가리킨 모듈을 쓰는 곳"),
                (any(not one["shown"] for one in arrows), "", "다른 화살표로 이어지는 것은 줄였다. 모듈을 가리키면 전부 보인다"),
                ("planned" in states or any(one.planned for one in self.project.modules), "planned", f"{_LINE}점선은 아직 만들지 않은 것"),
                ("wrong" in states, "wrong", f"{_LINE}빨간 선은 적지 않은 연결"),
                ("back" in states, "wrong", f"{_LINE}거꾸로 가는 연결. 끊으면 서로 물고 도는 것이 풀린다"),
                ("idle" in states, "idle", f"{_LINE}흐린 선은 적었지만 아무도 안 쓰는 연결")]
        return "".join(f'<li{f" class={chr(34)}{kind}{chr(34)}" if kind else ""}>{words}</li>' for is_on, kind, words in rows if is_on)

    def flow(self, i, flow):
        rows = []
        for n, step in enumerate(flow["steps"]):
            ids = [self.by_name[name].id if name in self.by_name else name for name in step["units"]]
            rows.append(f'<li data-units="{_esc(json.dumps(ids, ensure_ascii=False, separators=(",", ":")))}"><i class="n">{n + 1}</i><span>{_esc(step["does"])}</span></li>')
        return f'<ol class="said" data-for="flow{i}" hidden>{"".join(rows)}</ol>'

    def map_page(self):
        flows, (top, bottom), count = self.project.flows, self.bands(), len(self.problems)
        views = [("glance", "한눈에"), ("jobs", "맡은 일까지"), *((f"flow{i}", flow["title"]) for i, flow in enumerate(flows))]
        buttons = "".join(f'<button type="button" data-view="{view}" aria-pressed="{"true" if view == "glance" else "false"}">{_esc(words)}</button>' for view, words in views)
        alarm = " " + _link("problems", f"고칠 것 {count}개", ' class="alarm"') if count else ""
        lines = "".join(f'<div class="regions" style="grid-template-columns:{" ".join(f"minmax(0,{one.width}fr)" for one in line)}">{"".join(map(self.region, line))}</div>'
                        for line in self.map.lines)
        return (f'<article class="page" data-key="" data-title="구조도"><header class="top"><div><h1>{_esc(self.config["title"])} 구조도</h1>'
                f'<p>모듈 {len(self.modules)}개, 클래스와 파일 {len(self.units)}개, 코드 {sum(one.lines for one in self.units):,}줄. 이름을 누르면 안에 뭐가 있는지 나온다.{alarm}</p></div>\n'
                f'<div class="views" role="group" aria-label="보는 방법">{buttons}</div></header>\n'
                f'<ul class="said" data-for="glance jobs">{self.legend()}</ul>{"".join(self.flow(i, one) for i, one in enumerate(flows))}\n'
                f'<div class="wide"><div class="map glance{" many" if self.map.is_brief else ""}" style="max-width:{self.map.wide}px">{top}{lines}{bottom}'
                '<svg class="arrows" aria-hidden="true"></svg></div></div></article>')

    # 모듈 한 장
    def ties(self, module, is_using):
        """이 모듈이 쓰는 것이나 쓰는 곳을 모듈마다 접어서 보여 준다"""
        rows, near, far = [], *(("from", "to") if is_using else ("to", "from"))
        for other in self.order:
            found = defaultdict(list)
            for one in self.project.links if other is not module else ():
                if self.by_id[one[near]].module == module.id and self.by_id[one[far]].module == other.id:
                    found[one["from"]].append(one["to"])
            if not found:
                continue
            source, target = (module.id, other.id) if is_using else (other.id, module.id)
            is_wrong = any(one["state"] == "wrong" and (one["from"], one["to"]) == (source, target) for one in self.map.arrows)
            pairs = "".join(f'<li>{_link("c/" + name, _esc(name))} → {", ".join(self.pair(name, one) for one in names)}</li>' for name, names in found.items())
            rows.append(f'<details><summary>{_link("m/" + other.id, _title(other))}<span>클래스 {len(found)}개</span>'
                        f'{"<em class={0}alarm{0}>적지 않은 연결</em>".format(chr(34)) if is_wrong else ""}</summary><ul>{pairs}</ul></details>')
        return "".join(rows) or '<p class="none">없음</p>'

    def pair(self, source, target):
        return _link("c/" + target, _esc(target), ' class="alarm"' if f"uses:{source}>{target}" in self.wrong else "")

    def class_row(self, unit, name):
        if not unit:
            return f'<li class="planned"><code>{_esc(name)}</code><div><p>아직 만들지 않았다</p></div><span class="counts"></span></li>'
        counts = Counter(one.kind for one in unit.members if not is_inside(one))
        return (f'<li>{_link("c/" + name, f"<code>{_esc(name)}</code>")}<div><strong>{self.tell(unit.purpose, unit)}</strong><p>{self.tell(unit.about, unit)}</p></div>'
                f'<span class="counts">{", ".join(f"{words} {counts[kind]}" for kind, words in _WORDS.items() if counts[kind])}<br>{unit.lines}줄</span></li>')

    def module_page(self, module):
        groups = "".join(f'<h2>{_esc(title or "클래스")}</h2><ul class="classes">{"".join(self.class_row(*one) for one in found)}</ul>' for title, found in self.groups_of(module))
        return (f'<article class="page {self.tones.get(module.id, "")}" data-key="m/{_esc(module.id)}" data-title="{_esc(module.title)}" hidden>'
                f'<p class="crumb">{_link("", "구조도")}{" / " + _esc(module.area) if module.area else ""}</p>\n'
                f'<h1>{_title(module)}{"<em>만드는 중</em>" if module.planned else ""}</h1><p class="lead">{_esc(module.does) or "하는 일이 적혀 있지 않다"}. '
                f'<span>{_esc(module.avoids) + "." if module.avoids else ""}</span></p><p class="about">{self.tell(module.about)}</p>'
                f'<p class="facts"><code>{_esc(module.folder)}/</code></p>\n<div class="ties"><section><h2>이 모듈을 쓰는 곳</h2>{self.ties(module, False)}</section>'
                f'<section><h2>이 모듈이 쓰는 것</h2>{self.ties(module, True)}</section></div>{groups}</article>')

    # 클래스 한 장
    def signature(self, member, unit):
        """선언. 처음 나온 이름만 굵게 쓰고, 다른 클래스의 이름은 링크로 만든다"""
        said, name, is_done, found = member.head.plain, last(member.name), False, []
        if not member.is_there or not re.fullmatch(r"[\w$]+", name):
            return f"<b>{_esc(member.name)}</b>"
        if len(said) > 200:
            said = said[:196].rstrip() + "…"
        for i, word in enumerate(re.split(r"((?:[^\W\d]|\$)[\w$]*)", said)):
            other = self.by_name.get(word)
            if not i % 2:
                found.append(_esc(word))
            elif not is_done and word == name:
                is_done = True
                found.append(f"<b>{_esc(word)}</b>")
            elif other and other is not unit and other.kind == "class":
                found.append(_link("c/" + other.id, _esc(word)))
            else:
                found.append(f'<span class="value">{_esc(word)}</span>')
        return "".join(found)

    def member_row(self, member, unit):
        params = "".join(f"<dt><code>{_esc(one.name)}</code></dt><dd>{_esc(one.comment)}</dd>" for one in member.params)
        return (f'<details class="member" data-key="{_esc(member.key)}"><summary><span class="sig">{self.signature(member, unit)}</span>'
                f'<span class="told">{self.tell(member.comment, unit)}</span></summary>{f"<dl class={chr(34)}params{chr(34)}>{params}</dl>" if params else ""}'
                f'<p class="where"><code>{_esc(member.file)}:{member.line}</code></p></details>')

    def neighbours(self, ids):
        rows = []
        for module in self.order:
            mine = sorted(one for one in ids if self.by_id[one].module == module.id)
            if mine:
                rows.append(f'<li><span>{_esc(module.title)}</span> {", ".join(_link("c/" + one, _esc(one)) for one in mine)}</li>')
        return "".join(rows) or _NONE

    def unit_page(self, unit):
        module, sections = self.modules.get(unit.module), []
        for kind, words in _WORDS.items():
            found = [one for one in unit.members if one.kind == kind and not is_inside(one)]
            if found:
                note = "<p>생긴 일을 밖에 알린다</p>" if kind == "event" else ""
                sections.append(f'<section class="part"><h2>{words}<span>{len(found)}</span></h2>{note}{"".join(self.member_row(one, unit) for one in found)}</section>')
        own = [one for one in unit.members if is_inside(one)]
        if own:
            sections.append(f'<details class="part own"><summary><h2>안에서만 쓰는 것<span>{len(own)}</span></h2><p>밖에서 부르지 않는다</p></summary>'
                            f'{"".join(self.member_row(one, unit) for one in own)}</details>')
        avoids = f'<p class="avoids"><b>하지 않는 일</b>{self.tell(unit.avoids, unit)}</p>' if unit.avoids else ""
        about = f'<p class="about">{self.tell(unit.about, unit)}</p>' if unit.about else ""
        return (f'<article class="page {self.tones.get(unit.module, "")}" data-key="c/{_esc(unit.id)}" data-title="{_esc(unit.id)}" hidden>'
                f'<p class="crumb">{_link("", "구조도")}{" / " + _link("m/" + module.id, _esc(module.title)) if module else ""}</p>\n'
                f'<h1 class="class">{_esc(unit.id)}</h1><p class="lead">{self.tell(unit.purpose, unit) or "설명이 없다"}</p>{avoids}{about}\n'
                f'<p class="facts"><code>{", ".join(map(_esc, unit.files))}</code>{"<span>파일</span>" if unit.kind == "file" else ""}<span>{unit.lines}줄</span></p>\n'
                f'<div class="ties"><section><h2>쓰이는 곳</h2><ul>{self.neighbours(self.used_by[unit.id])}</ul></section>'
                f'<section><h2>쓰는 클래스</h2><ul>{self.neighbours(self.uses[unit.id])}</ul></section></div>{"".join(sections)}</article>')

    def problem_page(self):
        rows = "".join(f'<li><strong>{_esc(one["message"])}</strong><p>{_esc(one["fix"])}</p><code>{_esc(one["file"])}:{one["line"]}</code></li>' for one in self.problems)
        return (f'<article class="page" data-key="problems" data-title="고칠 것" hidden><p class="crumb">{_link("", "구조도")}</p>'
                f'<h1>고칠 것 {len(self.problems)}개</h1><ul class="problems">{rows}</ul></article>') if rows else ""

    # 왼쪽 목록과 찾기
    def tree(self):
        rows = [f'<li class="home">{_link("", "구조도")}</li>']
        if self.problems:
            rows.append(f'<li class="home alarm">{_link("problems", f"고칠 것 {len(self.problems)}개")}</li>')
        for module in self.order:
            names = "".join(f'<li>{_link("c/" + name, _esc(name))}</li>' for _, found in self.groups_of(module) for unit, name in found if unit)
            rows.append(f'<li class="{self.tones.get(module.id, "")}" data-branch="{_esc(module.id)}">{_link("m/" + module.id, _title(module))}<ul>{names}</ul></li>')
        return f"<ul>{''.join(rows)}</ul>"

    def data(self):
        index = [[one.id, "m/" + one.id, "모듈", f"{one.title}. {one.does}", ""] for one in self.order]
        index += [[one.id, "c/" + one.id, "파일" if one.kind == "file" else "클래스", plain(one.purpose), ""] for one in self.units]
        index += [[one.name, one.key, _WORDS[one.kind], plain(one.comment), unit.id] for unit in self.units for one in unit.members]
        found = {"title": self.config["title"], "index": index, "arrows": self.map.arrows, "tones": self.tones}
        return json.dumps(found, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")

    def page(self):
        title, today = _esc(self.config["title"]), date.today()
        when = "" if self.config["keepOutput"] else f'<p class="when">{today.year}년 {today.month}월 {today.day}일 코드로 만듦</p>'
        return f"""<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><meta name="made-from" content="{self.project.stamp}"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title} 구조도</title><style>{_template('page.css')}</style></head><body>
<nav aria-label="모듈과 클래스"><a class="name" href="#">{title}</a><label for="search">찾기</label><input id="search" type="search" placeholder="클래스, 함수, 설명" autocomplete="off">
<ul id="found" hidden></ul><div id="tree">{self.tree()}</div>{when}</nav>
<main>{self.map_page()}{self.problem_page()}{''.join(map(self.module_page, self.order))}{''.join(map(self.unit_page, self.units))}</main>
<script type="application/json" id="data">{self.data()}</script><script>{_template('page.js')}</script></body></html>
"""


# @func render: HTML 글을 돌려준다. problems가 있으면 구조도에 빨갛게 표시하고 고칠 것을 한 장으로 넣는다
def render(project, problems=()):
    return _Wiki(project, list(problems)).page()
