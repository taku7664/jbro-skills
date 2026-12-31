# @file layout.py: 구조도의 자리를 정한다. 쓰는 쪽이 위, 쓰이는 쪽이 아래다. 화살표의 길은 화면에서 상자를 재고 나서 정한다
import math
from collections import Counter
from dataclasses import dataclass, field
from itertools import permutations

from graph import arrows_of, backwards, layers_of, reaches, reduce

_WIDE, _HEAD, _LETTER, _NARROW, _CARD = 1500, 140, 192, 250, 205
# 한 줄에 놓을 영역, 줄여서 그리기 시작할 클래스 수, 줄였을 때 모듈마다 보일 수
_PER_LINE, _MANY, _BRIEF = 4, 150, 6


# @class Card: 구조도의 상자 하나. 모듈 하나다
@dataclass(eq=False)
class Card:
    id: str  # @var id: 모듈의 id
    area: str  # @var area: 묶을 영역
    names: list  # @var names: 상자에 보일 클래스의 id
    rest: int = 0  # @var rest: 줄이느라 안 보이는 클래스 수. 줄이지 않았으면 0이다

    # @var letters: 상자에 들어갈 이름의 글자 수. 너비를 나눌 때 쓴다
    @property
    def letters(self):
        return max(60, sum(len(name) + 3 for name in self.names))


# @class Region: 구조도에서 함께 묶은 상자들
@dataclass(eq=False)
class Region:
    title: str  # @var title: 영역 이름. 없으면 비어 있다
    cards: list  # @var cards: 안에 든 [Card] 목록
    rows: list  # @var rows: 줄마다 놓을 상자
    tone: int = 0  # @var tone: 색 번호. 이름이 없으면 0이다
    width: int = 0  # @var width: 같은 줄의 영역끼리 나눠 가질 너비

    # @var size: 안에 든 글자 수
    @property
    def size(self):
        return sum(one.letters for one in self.cards)


# @class Layout: 다 정한 구조도
@dataclass(eq=False)
class Layout:
    wide: int  # @var wide: 구조도의 너비
    cards: dict  # @var cards: 모듈의 id마다 상자
    is_brief: bool  # @var is_brief: 클래스가 많아서 줄여 그렸는지
    top: list  # @var top: 영역 위에 넓게 놓을 줄
    lines: list = field(default_factory=list)  # @var lines: 줄마다 놓을 [Region] 목록
    bottom: list = field(default_factory=list)  # @var bottom: 영역 아래에 넓게 놓을 줄
    arrows: list = field(default_factory=list)  # @var arrows: 화면에 넘길 화살표


def _widest_first(row):
    return sorted(row, key=lambda one: (-one.letters, one.id))


def _shorten(cards, project):
    """모듈마다 밖과 많이 이어진 것만 보여 준다. 흐름에 나오는 클래스와 앞으로 만들 클래스는 남긴다"""
    home, ties = {one.id: one.module for one in project.units}, Counter()
    keep = {name for flow in project.flows for step in flow["steps"] for name in step["units"]}
    for link in project.links:
        if home[link["from"]] != home[link["to"]]:
            ties.update((link["from"], link["to"]))

    def must(name):
        return name in keep or name.split(".")[-1] in keep or name not in home

    for card in cards:
        if len(card.names) > _BRIEF + 2:
            shown = sorted(card.names, key=lambda name: (not must(name), -ties[name], name))[:max(_BRIEF, sum(map(must, card.names)))]
            card.names, card.rest = shown, len(card.names) - len(shown)


def _rows_of(cards, arrows, crowd):
    """영역 안의 줄. 한 줄에 너무 많으면 상자가 실처럼 좁아진다. 같은 높이끼리는 서로 안 이어져서 줄을 나눠도 된다"""
    ids = [one.id for one in cards]
    inside = [one for one in arrows if one.source in ids and one.target in ids]
    level, rows = layers_of(ids, inside), []
    for height in sorted(set(level.values()), reverse=True):
        row = [one for one in cards if level[one.id] == height]
        rows.extend(row[i:i + crowd] for i in range(0, len(row), crowd))
    place = {}

    def wish(card):
        """위에 있는 상자 밑에 오도록 하는 자리"""
        ups = [place[one.source] for one in inside if one.target == card.id and one.source in place]
        return sum(ups) / len(ups) if ups else .5

    for at, row in enumerate(rows):
        rows[at] = row = sorted(row, key=lambda one: (wish(one), one.id)) if at else _widest_first(row)
        place.update((card.id, (i + .5) / len(row)) for i, card in enumerate(row))
    return rows


# @func layout: 모듈마다 놓을 줄과 영역, 그릴 화살표를 정해 [Layout]으로 돌려준다
def layout(project):
    cards = [Card(one.id, one.area, list(dict.fromkeys([unit.id for unit in project.units if unit.module == one.id]
                                                       + [name for group in one.groups for name in group["units"]]))) for one in project.modules]
    ids, arrows = [one.id for one in cards], arrows_of(project)
    said = [one for one in arrows if one.declared]
    back = set(backwards(ids, said))
    meant = [one for one in said if one not in back]
    height, crowd = layers_of(ids, meant), len(cards) + 1
    if sum(len(one.names) for one in cards) > _MANY:
        _shorten(cards, project)
        if any(one.rest for one in cards):
            crowd = 2 if len({one.area for one in cards if one.area}) > 2 else 3

    # 영역이 없는 모듈은 영역보다 위나 아래에 넓게 놓는다. 위아래로 다 이어지면 이름 없는 영역이 된다.
    in_area, top, bottom, areas = [one.id for one in cards if one.area], [], [], {}
    for card in cards:
        above, below = any(reaches(meant, card.id, name) for name in in_area), any(reaches(meant, name, card.id) for name in in_area)
        if card.area or not in_area:
            areas.setdefault((card.area, ""), []).append(card)
        elif above and below:
            areas["", card.id] = [card]
        elif above or not below and height[card.id] > 0:
            top.append(card)
        else:
            bottom.append(card)

    def by_height(found):
        return [_widest_first(one for one in found if height[one.id] == at) for at in sorted({height[one.id] for one in found}, reverse=True)]

    regions = [Region(title, found, _rows_of(found, meant, crowd)) for (title, _), found in areas.items()]
    regions = _beside(sorted(regions, key=lambda one: (-one.size, one.title)), arrows)
    for i, region in enumerate(regions):
        region.tone = i + 1 if region.title else 0
    lines, kept = [regions[i:i + _PER_LINE] for i in range(0, len(regions), _PER_LINE)], set(reduce(meant))
    for line in lines:
        _share(line)
    # 모듈이 적으면 좁게 그린다. 빈 상자가 옆으로 늘어지지 않는다.
    wide = min(1720, math.floor(880 + 1.5 * sum(one.letters for one in cards) + .5))
    return Layout(wide, {one.id: one for one in cards}, any(one.rest for one in cards), by_height(top), lines, by_height(bottom), [
        {"from": one.source, "to": one.target, "state": "back" if one in back and one.state == "ok" else one.state,
         "shown": one.state == "wrong" or one in back or one in kept, "count": len(one.pairs)} for one in arrows])


def _beside(regions, arrows):
    """서로 이어진 영역이 붙어 있게 놓는다. 이어진 것이 없으면 큰 것부터다"""
    home = {card.id: i for i, region in enumerate(regions) for card in region.cards}
    ties = [(home[one.source], home[one.target]) for one in arrows if one.source in home and one.target in home and home[one.source] != home[one.target]]
    if not ties or not 3 <= len(regions) <= 7:
        return regions
    best = min(permutations(range(len(regions))), key=lambda order: sum(abs(order.index(a) - order.index(b)) for a, b in ties))
    return [regions[i] for i in best]


def _share(line):
    """영역의 높이가 비슷해지도록 너비를 나눈다. 글자 수에서 높이를 어림한다"""
    def need(region, tall):
        return max(_NARROW, _CARD * max(map(len, region.rows)), _LETTER * region.size / max(1, tall - len(region.rows) * _HEAD))

    low = max(len(one.rows) for one in line) * _HEAD
    high = low + 20000
    for _ in range(40):
        tall = (low + high) / 2
        if sum(need(one, tall) for one in line) > _WIDE:
            low = tall
        else:
            high = tall
    for region in line:
        region.width = math.floor(need(region, high) + .5)
