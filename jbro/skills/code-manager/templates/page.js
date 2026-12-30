const DATA = JSON.parse(document.getElementById('data').textContent);
const pages = new Map([...document.querySelectorAll('.page')].map(page => [page.dataset.key, page]));
const members = new Map([...document.querySelectorAll('.member')].map(member => [member.dataset.key, member]));
const names = new Map(DATA.index.filter(one => one[2] === '클래스').map(one => [one[0].split('.').at(-1), one[1]]));
const tree = document.getElementById('tree'), search = document.getElementById('search'), found = document.getElementById('found');
const map = document.querySelector('.map'), svg = map.querySelector('.arrows');

// 한 번에 한 장. 주소가 어디인지 정한다: #m/모듈, #c/클래스, #c/클래스/메서드
const heights = new Map();
let shown = null, isNew = false;

function show() {
  const hash = decodeURI(location.hash.slice(1)), member = members.get(hash);
  const key = pages.has(hash) ? hash : member ? member.closest('.page').dataset.key : '', page = pages.get(key);
  pages.forEach(other => other.hidden = other !== page);
  document.title = key ? `${page.dataset.title} - ${DATA.title}` : `${DATA.title} 구조도`;
  tree.querySelectorAll('[aria-current]').forEach(link => link.removeAttribute('aria-current'));
  const here = [...tree.querySelectorAll('a')].find(link => decodeURI(link.getAttribute('href').slice(1)) === key);
  tree.querySelectorAll('.open').forEach(module => module.classList.remove('open'));
  if (here) {
    here.setAttribute('aria-current', 'page');
    here.closest('[data-branch]')?.classList.add('open');
    const box = here.getBoundingClientRect();
    if (box.bottom > innerHeight || box.top < 0) here.scrollIntoView({block: 'center'});
  }
  document.querySelectorAll('.here').forEach(other => other.classList.remove('here'));
  if (member) {
    for (let around = member; around; around = around.parentElement.closest('details')) around.open = true;
    member.classList.add('here');
    member.scrollIntoView({block: 'start'});
  } else {
    scrollTo(0, isNew ? 0 : heights.get(location.hash) ?? 0);
  }
  shown = location.hash;
  isNew = false;
  if (!key) draw();
}

// 뒤로 가면 보던 자리로 돌아간다.
history.scrollRestoration = 'manual';
addEventListener('scroll', () => { if (location.hash === shown) heights.set(shown, scrollY); }, {passive: true});
addEventListener('hashchange', show);
document.addEventListener('click', event => {
  const link = event.target.closest('a[href^="#"]');
  if (!link) return;
  heights.set(location.hash, scrollY);
  isNew = true;
  if (link.closest('#found')) { search.value = ''; look(); }
  if ((location.hash || '#') === link.getAttribute('href')) { event.preventDefault(); show(); }
});

// 코드는 펼칠 때 색을 입힌다.
const SIGNS = new RegExp(`(${DATA.highlight.text})|(${DATA.highlight.comment})|\\b(${DATA.highlight.words})\\b|\\b(\\d[\\w.]*)|([\\p{L}_][\\p{L}\\p{N}_]*)`, 'gu');
document.addEventListener('toggle', event => {
  const pre = event.target.querySelector?.(':scope > pre');
  if (!pre || pre.dataset.done) return;
  pre.dataset.done = 'yes';
  const code = pre.textContent, pieces = [];
  let at = 0;
  for (const hit of code.matchAll(SIGNS)) {
    const [all, text, comment, word, number, name] = hit;
    if (name && !names.has(name)) continue;
    pieces.push(code.slice(at, hit.index));
    const piece = document.createElement(name ? 'a' : 'span');
    if (name) piece.href = '#' + encodeURI(names.get(name));
    else piece.className = text ? 's' : comment ? 'c' : word ? 'k' : 'd';
    piece.textContent = all;
    pieces.push(piece);
    at = hit.index + all.length;
  }
  pre.replaceChildren(...pieces, code.slice(at));
}, true);

// 이름이나 설명에 나오는 말로 찾는다. 이름이 맞는 것을 먼저 보여 준다.
function look() {
  const wanted = search.value.trim().toLowerCase();
  tree.hidden = !!wanted;
  found.hidden = !wanted;
  if (!wanted) return;
  const rank = ([name, , kind, words]) => {
    const low = name.toLowerCase(), at = low.indexOf(wanted);
    const how = low === wanted ? 0 : at === 0 ? 1 : at > 0 ? 2 : words.toLowerCase().includes(wanted) ? 3 : 9;
    return how * 10 + (kind === '모듈' ? 0 : kind === '클래스' ? 1 : name.startsWith('_') ? 6 : 2);
  };
  const hits = DATA.index.map(one => [rank(one), one]).filter(([much]) => much < 90).sort((a, b) => a[0] - b[0]).map(([, one]) => one);
  found.replaceChildren(...hits.slice(0, 40).map(([name, where, kind, words, owner]) => {
    const row = document.createElement('li'), link = document.createElement('a'), title = document.createElement('b'), what = document.createElement('small'), told = document.createElement('span');
    link.href = '#' + encodeURI(where);
    title.textContent = name;
    what.textContent = ` ${kind}${owner ? ', ' + owner : ''}`;
    told.textContent = words;
    link.append(title, what, told);
    row.append(link);
    return row;
  }));
  if (!hits.length || hits.length > 40) {
    const row = document.createElement('li');
    row.className = 'none';
    row.textContent = hits.length ? `${hits.length - 40}개 더 있다. 조금 더 적어 본다.` : '찾는 것이 없다.';
    found.append(row);
  }
}
search.addEventListener('input', look);
search.addEventListener('keydown', event => {
  if (event.key === 'Enter') found.querySelector('a')?.click();
  if (event.key === 'Escape') { search.value = ''; look(); }
});

// 구조도를 보는 방법
const buttons = [...document.querySelectorAll('.views button')];
buttons.forEach(button => button.addEventListener('click', () => {
  const view = button.dataset.view, isFlow = view.startsWith('flow');
  buttons.forEach(other => other.setAttribute('aria-pressed', other === button));
  document.querySelectorAll('.said').forEach(said => said.hidden = !said.dataset.for.split(' ').includes(view));
  map.classList.toggle('glance', view !== 'jobs');
  map.classList.toggle('jobs', view === 'jobs');
  map.classList.toggle('tracing', isFlow);
  const rows = new Map([...map.querySelectorAll('[data-unit]')].map(row => [row.dataset.unit, row]));
  rows.forEach(row => { row.classList.remove('on'); row.querySelector('.n').textContent = ''; });
  if (isFlow) document.querySelectorAll(`.said[data-for=${view}] li`).forEach((step, i) => JSON.parse(step.dataset.units).forEach(name => {
    const row = rows.get(name);
    if (!row) return;
    row.classList.add('on');
    const sign = row.querySelector('.n');
    sign.textContent += (sign.textContent ? ',' : '') + (i + 1);
  }));
  draw();
}));

// 화살표. 상자의 자리를 재고 8픽셀 칸 위에서 상자를 피해 가는 가장 짧은 길을 찾는다. 꺾거나, 다른 선과 겹치거나, 화살촉이 있는 상자 옆에 붙어 가면 비싸다.
const STEP = 8, MARGIN = 5, TURN = 10, SIDES = [[0, -1], [1, 0], [0, 1], [-1, 0]];
let plan = null, pointed = null, leaving = 0;

function measure() {
  const box = map.getBoundingClientRect(), cols = Math.ceil(box.width / STEP), rows = Math.ceil(box.height / STEP);
  const at = one => { const r = one.getBoundingClientRect(); return {l: r.left - box.left, t: r.top - box.top, r: r.right - box.left, b: r.bottom - box.top}; };
  const cards = new Map([...map.querySelectorAll('.card')].map(card => [card.dataset.module, at(card)])), cost = new Float32Array(cols * rows), edge = new Uint8Array(cols * rows);
  const fill = (area, margin, value, on = cost) => {
    for (let y = Math.max(0, Math.ceil((area.t - margin) / STEP - .5)); y < rows && (y + .5) * STEP <= area.b + margin; y++)
      for (let x = Math.max(0, Math.ceil((area.l - margin) / STEP - .5)); x < cols && (x + .5) * STEP <= area.r + margin; x++) on[y * cols + x] = value;
  };
  map.querySelectorAll('.region > h2').forEach(title => fill(at(title), 2, 6));
  cards.forEach(area => { fill(area, MARGIN, Infinity); fill(area, MARGIN + STEP, 1, edge); });
  return {cols, rows, cards, cost, edge, taken: new Uint8Array(cols * rows), width: box.width, height: box.height};
}

// 상자 바로 바깥의 칸. 아래로 나가서 위로 들어가는 것이 가장 싸고, 가운데에 가까울수록 싸다.
function doors(area, goesOut) {
  const list = [], {cols, rows, cost} = plan;
  const add = (x, y, side, off, size) => {
    if (x < 0 || y < 0 || x >= cols || y >= rows || cost[y * cols + x] === Infinity) return;
    const best = goesOut ? 2 : 0;
    list.push({cell: y * cols + x, side, price: (side === best ? 0 : side === (best + 2) % 4 ? 26 : 9) + Math.abs(off) / Math.max(20, size) * 5});
  };
  const above = Math.ceil((area.t - MARGIN) / STEP - .5) - 1, below = Math.floor((area.b + MARGIN) / STEP - .5) + 1;
  const left = Math.ceil((area.l - MARGIN) / STEP - .5) - 1, right = Math.floor((area.r + MARGIN) / STEP - .5) + 1;
  for (let x = Math.ceil((area.l + 14) / STEP - .5); (x + .5) * STEP <= area.r - 14; x++) {
    const off = (x + .5) * STEP - (area.l + area.r) / 2, size = area.r - area.l;
    add(x, above, 0, off, size); add(x, below, 2, off, size);
  }
  for (let y = Math.ceil((area.t + 14) / STEP - .5); (y + .5) * STEP <= area.b - 14; y++) {
    const off = (y + .5) * STEP - (area.t + area.b) / 2, size = area.b - area.t;
    add(left, y, 3, off, size); add(right, y, 1, off, size);
  }
  return list;
}

function route(from, to) {
  const a = plan.cards.get(from), b = plan.cards.get(to), {cols, rows, cost, edge, taken} = plan, isUp = b.b < a.t;
  // 위로 가는 선은 적지 않은 연결뿐이다. 나가는 쪽과 들어가는 쪽을 바꾼다.
  const starts = doors(a, !isUp), ends = new Map();
  for (const one of doors(b, isUp)) ends.set(one.cell * 4 + (one.side + 2) % 4, one.price);
  const far = cell => { const x = (cell % cols + .5) * STEP, y = (Math.floor(cell / cols) + .5) * STEP; return (Math.max(b.l - x, 0, x - b.r) + Math.max(b.t - y, 0, y - b.b)) / STEP - 2; };
  const best = new Float32Array(cols * rows * 4).fill(Infinity), came = new Int32Array(cols * rows * 4).fill(-1), heap = [];
  const push = (rank, state) => {
    let i = heap.push([rank, state]) - 1;
    for (; i && heap[(i - 1) >> 1][0] > rank; i = (i - 1) >> 1) heap[i] = heap[(i - 1) >> 1];
    heap[i] = [rank, state];
  };
  const pop = () => {
    const first = heap[0], last = heap.pop();
    if (!heap.length) return first;
    let i = 0;
    for (;;) {
      let child = i * 2 + 1;
      if (child >= heap.length) break;
      if (child + 1 < heap.length && heap[child + 1][0] < heap[child][0]) child++;
      if (heap[child][0] >= last[0]) break;
      heap[i] = heap[child];
      i = child;
    }
    heap[i] = last;
    return first;
  };
  for (const {cell, side, price} of starts) if (price < best[cell * 4 + side]) { best[cell * 4 + side] = price; push(price + far(cell), cell * 4 + side); }
  let end = -1, least = Infinity;
  while (heap.length) {
    const [rank, state] = pop();
    if (rank >= least) break;
    const cell = state >> 2, side = state & 3, x = cell % cols, y = (cell - x) / cols;
    if (ends.has(state) && best[state] + ends.get(state) < least) { least = best[state] + ends.get(state); end = state; }
    for (let turn = 0; turn < 4; turn++) {
      if (turn === (side + 2) % 4) continue;
      const isTurn = turn !== side, nx = isTurn ? x : x + SIDES[side][0], ny = isTurn ? y : y + SIDES[side][1];
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const next = ny * cols + nx, lies = side % 2 ? 1 : 2;
      if (cost[next] === Infinity) continue;
      const price = best[state] + (isTurn ? TURN : 1 + cost[next] + (edge[next] && edge[cell] ? 5 : 0) + (taken[next] & lies ? 14 : taken[next] ? 4 : 0));
      const to = next * 4 + turn;
      if (price < best[to]) { best[to] = price; came[to] = state; push(price + Math.max(0, far(next)), to); }
    }
  }
  if (end < 0) return null;
  const states = [];
  for (let state = end; state >= 0; state = came[state]) states.unshift(state);
  const last = states.at(-1) & 3, first = states[0] & 3, spot = state => [((state >> 2) % cols + .5) * STEP, (Math.floor((state >> 2) / cols) + .5) * STEP];
  const rim = ([x, y], side, area) => side === 0 ? [x, area.t] : side === 2 ? [x, area.b] : side === 1 ? [area.r, y] : [area.l, y];
  const points = [rim(spot(states[0]), first, a), ...states.map(spot), rim(spot(states.at(-1)), (last + 2) % 4, b)];
  // 같은 자리를 하나로 합친 다음 꺾이는 점만 남긴다.
  const bends = points.filter((p, i) => !i || p[0] !== points[i - 1][0] || p[1] !== points[i - 1][1])
    .filter((p, i, all) => !i || i === all.length - 1 || !(all[i - 1][0] === all[i + 1][0] || all[i - 1][1] === all[i + 1][1]));
  return {bends, side: last, cells: states.map(state => [state >> 2, state & 1 ? 1 : 2])};
}

function line({bends, side}) {
  const [ex, ey] = bends.at(-1), [dx, dy] = SIDES[side], path = bends.map(point => [...point]);
  path[path.length - 1] = [ex - dx * 8, ey - dy * 8];
  let d = `M${path[0]}`;
  for (let i = 1; i < path.length; i++) {
    const [x, y] = path[i], next = path[i + 1];
    if (!next) { d += `L${x} ${y}`; break; }
    const [px, py] = path[i - 1], near = Math.min(7, Math.hypot(x - px, y - py) / 2, Math.hypot(next[0] - x, next[1] - y) / 2);
    const back = [x - Math.sign(x - px) * near, y - Math.sign(y - py) * near], on = [x + Math.sign(next[0] - x) * near, y + Math.sign(next[1] - y) * near];
    d += `L${back}Q${x} ${y} ${on}`;
  }
  return [d, `M${ex} ${ey}l${-dx * 9 - dy * 5} ${-dy * 9 - dx * 5}l${dy * 10} ${dx * 10}z`];
}

function put(arrow, extra = false) {
  const way = route(arrow.from, arrow.to);
  if (!way) return;
  if (!extra) for (const [cell, lies] of way.cells) plan.taken[cell] |= lies;
  const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  group.setAttribute('class', `${arrow.state} ${DATA.tones[arrow.from] || ''}${extra ? ' extra' : ''}`);
  Object.assign(group.dataset, {from: arrow.from, to: arrow.to});
  // 마우스가 닿는 넓은 자리, 선, 흐르는 점선, 화살촉
  const [body, tip] = line(way);
  for (const [name, d] of [['hit', body], ['body', body], ['flow', body], ['tip', tip]]) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    path.setAttribute('class', name);
    group.append(path);
  }
  svg.append(group);
}

function draw() {
  svg.replaceChildren();
  plan = null;
  if (map.closest('.page').hidden || getComputedStyle(svg).display === 'none') return;
  plan = measure();
  svg.setAttribute('viewBox', `0 0 ${plan.width} ${plan.height}`);
  const gap = ({from, to}) => { const a = plan.cards.get(from), b = plan.cards.get(to); return Math.max(b.t - a.b, a.t - b.b, 0) + Math.max(b.l - a.r, a.l - b.r, 0); };
  DATA.arrows.filter(one => one.shown).sort((a, b) => gap(a) - gap(b)).forEach(one => put(one));
  if (pointed) light();
}

// 모듈을 가리키면 들어오고 나가는 화살표가 흐르고, 화살표를 가리키면 그 화살표와 양 끝 모듈만 남는다. 나머지는 흐려진다.
function light() {
  const {id, from, to} = pointed ?? {}, isOn = one => id ? one.from === id || one.to === id : one.from === from && one.to === to;
  svg.querySelectorAll('.extra').forEach(one => { if (!pointed || !isOn(one.dataset)) one.remove(); });
  map.classList.toggle('lit', !!pointed && !!plan);
  map.querySelectorAll('.card').forEach(card => card.classList.remove('near', 'self', 'uses-it', 'used'));
  svg.querySelectorAll('g').forEach(one => one.classList.remove('on', 'in', 'out'));
  if (!pointed || !plan) return;
  const drawn = () => [...svg.querySelectorAll('g')], cards = new Map([...map.querySelectorAll('.card')].map(card => [card.dataset.module, card]));
  if (id) {
    // 줄여서 안 그린 화살표도 이때는 보여 준다.
    const there = new Set(drawn().map(one => one.dataset.from + '\n' + one.dataset.to));
    DATA.arrows.filter(one => isOn(one) && !there.has(one.from + '\n' + one.to)).forEach(one => put(one, true));
    cards.get(id).classList.add('near', 'self');
  }
  for (const one of drawn().filter(one => isOn(one.dataset))) {
    const goesOut = one.dataset.from === id;
    one.classList.add('on');
    if (id) one.classList.add(goesOut ? 'out' : 'in');
    cards.get(one.dataset.from).classList.add('near');
    cards.get(one.dataset.to).classList.add('near');
    if (id) cards.get(goesOut ? one.dataset.to : one.dataset.from).classList.add(goesOut ? 'used' : 'uses-it');
  }
}
const point = (next, wait = 0) => {
  clearTimeout(leaving);
  if (wait) { leaving = setTimeout(point, wait, next); return; }
  if (JSON.stringify(next) === JSON.stringify(pointed)) return;
  pointed = next;
  light();
};
const under = target => {
  const arrow = target.closest('.arrows g'), card = target.closest('.card');
  return arrow ? {from: arrow.dataset.from, to: arrow.dataset.to} : card ? {id: card.dataset.module} : null;
};
// 빈 곳으로 나가면 조금 기다린다. 그래야 모듈에서 그 모듈의 화살표로 옮겨 갈 수 있다.
map.addEventListener('pointerover', event => { const next = under(event.target); point(next, next ? 0 : 220); });
map.addEventListener('pointerleave', () => point(null, 220));
map.addEventListener('focusin', event => point(under(event.target)));
map.addEventListener('focusout', () => point(null));

// 좁은 창에서는 구조도를 잡고 끌어 옮긴다. 조금만 움직이면 누른 것으로 본다.
const wide = map.parentElement;
let grab = null, dragged = false;
wide.addEventListener('dragstart', event => event.preventDefault());
wide.addEventListener('pointerdown', event => {
  dragged = false;
  if (event.button || event.pointerType !== 'mouse' || event.target === wide && (event.offsetX > wide.clientWidth || event.offsetY > wide.clientHeight)) return;
  grab = {x: event.clientX, y: event.clientY, left: wide.scrollLeft, top: wide.scrollTop};
});
addEventListener('pointermove', event => {
  if (!grab) return;
  const x = event.clientX - grab.x, y = event.clientY - grab.y;
  if (!dragged && Math.hypot(x, y) < 6 || wide.scrollWidth <= wide.clientWidth && wide.scrollHeight <= wide.clientHeight) return;
  dragged = true;
  wide.classList.add('moving');
  wide.scrollTo(grab.left - x, grab.top - y);
});
for (const name of ['pointerup', 'pointercancel']) addEventListener(name, () => { grab = null; wide.classList.remove('moving'); });
wide.addEventListener('click', event => { if (dragged) { event.preventDefault(); event.stopPropagation(); dragged = false; } }, true);

let waiting = 0;
new ResizeObserver(() => { cancelAnimationFrame(waiting); waiting = requestAnimationFrame(draw); }).observe(map);
document.fonts?.ready.then(draw);
show();
