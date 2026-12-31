# @file graph.py: 모듈 사이의 화살표를 다룬다
from dataclasses import dataclass, field


# @class Arrow: 모듈에서 모듈로 가는 화살표
@dataclass(eq=False)
class Arrow:
    source: str  # @var source: 쓰는 모듈
    target: str  # @var target: 쓰이는 모듈
    declared: bool = False  # @var declared: `@uses`에 적었는지
    pairs: list = field(default_factory=list)  # @var pairs: 이 화살표를 만든 클래스 연결
    state: str = ""  # @var state: ok 적은 대로 씀, planned 아직 안 만든 연결, idle 적었지만 아무도 안 씀, wrong 적지 않았는데 씀


# @func arrows_of: 코드에서 찾은 연결과 `@uses`에 적은 의도를 겹쳐 본다
def arrows_of(project):
    by_id, home, found = {one.id: one for one in project.modules}, {one.id: one.module for one in project.units}, {}

    def arrow(source, target):
        return found.setdefault((source, target), Arrow(source, target))

    for module in project.modules:
        for other in module.uses:
            if other in by_id and other != module.id:
                arrow(module.id, other).declared = True
    for link in project.links:
        source, target = home[link["from"]], home[link["to"]]
        if source and target and source != target:
            arrow(source, target).pairs.append(link)
    for one in found.values():
        if one.pairs:
            one.state = "ok" if one.declared else "wrong"
        else:
            one.state = "planned" if by_id[one.source].planned or by_id[one.target].planned else "idle"
    return sorted(found.values(), key=lambda one: one.source + one.target)


# @func reaches: 화살표를 따라가면 닿는지
def reaches(arrows, start, target):
    seen, todo = {start}, [start]
    while todo:
        here = todo.pop()
        for arrow in arrows:
            if arrow.source == here and arrow.target not in seen:
                if arrow.target == target:
                    return True
                seen.add(arrow.target)
                todo.append(arrow.target)
    return False


# @func reduce: 다른 화살표로 이미 이어지는 것은 뺀다. 하나씩 빼면서 보므로 순환이 있어도 길이 끊기지 않는다
def reduce(arrows):
    kept = list(arrows)
    for arrow in arrows:
        rest = [one for one in kept if one is not arrow]
        if reaches(rest, arrow.source, arrow.target):
            kept = rest
    return kept


# @func circles: 서로 물고 도는 모듈끼리 묶는다
def circles(ids, arrows):
    left, found = set(ids), []
    for name in ids:
        if name not in left:
            continue
        group = [other for other in ids if other == name or reaches(arrows, name, other) and reaches(arrows, other, name)]
        left.difference_update(group)
        if len(group) > 1:
            found.append(group)
    return found


def _weight(arrow):
    return max(1, len(arrow.pairs))


# @func backwards: 도는 모듈을 풀려면 끊어야 할 화살표. 이어진 클래스가 가장 적은 쪽을 거꾸로 가는 것으로 본다
def backwards(ids, arrows):
    found = []
    for group in circles(ids, arrows):
        inside = [one for one in arrows if one.source in group and one.target in group]
        order = (_best_order if len(group) <= 12 else _quick_order)(group, inside)
        found.extend(one for one in inside if order.index(one.source) > order.index(one.target))
    return found


def _best_order(group, inside):
    """위에서부터 놓을 차례를 모두 따져 거꾸로 가는 양이 가장 적은 것을 고른다"""
    ups = [[(group.index(one.target), _weight(one)) for one in inside if one.source == name] for name in group]
    full = (1 << len(group)) - 1
    least, last = [0] + [float("inf")] * full, [-1] * (full + 1)
    for placed in range(full):
        for following, up in enumerate(ups):
            if placed >> following & 1:
                continue
            total, after = least[placed] + sum(n for to, n in up if placed >> to & 1), placed | 1 << following
            if total < least[after]:
                least[after], last[after] = total, following
    order, placed = [], full
    while placed:
        order.insert(0, group[last[placed]])
        placed ^= 1 << last[placed]
    return order


def _quick_order(group, inside):
    left, order = list(group), []

    def pull(name):
        near = [one for one in inside if one.source in left and one.target in left]
        return sum(_weight(one) if one.source == name else -_weight(one) for one in near if name in (one.source, one.target))

    while left:
        order.append(max(left, key=pull))
        left.remove(order[-1])
    return order


# @func layers_of: 가장 긴 길로 높이를 정한다. 쓰는 쪽이 위, 쓰이는 쪽이 아래다. 도는 화살표를 뺀 뒤에 부른다
def layers_of(ids, arrows):
    height = {}

    def visit(name):
        if name not in height:
            height[name] = max((visit(one.target) + 1 for one in arrows if one.source == name and one.target in ids), default=0)
        return height[name]

    return {name: visit(name) for name in ids}
