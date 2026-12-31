'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync, execFileSync} = require('node:child_process');
const {godot, csharp, mixed, lines, shop, state} = require('./code-manager-fixture');
const {samples, marks} = require('./code-manager-headers');
const {workspace, input, decision} = require('./guard-lab');
const tool = path.join(__dirname, '../skills/jbro-code-manager/scripts');
const {load, portable} = require(tool + '/project');
const {check} = require(tool + '/check');
const {render} = require(tool + '/wiki');
const {read} = require(tool + '/headers');
const {languageOf, split} = require(tool + '/languages');
const {arrowsOf, reduce} = require(tool + '/graph');

const run = (...args) => spawnSync(process.execPath, [tool + '/code-manager.js', ...args], {encoding:'utf8',windowsHide:true});
const none = {checkers:() => null};
const codes = (root, how) => check(load(root), how).map(one => one.code + ' ' + one.key.slice(one.code.length + 1));
const swap = (from, to) => text => text.replace(from, () => to);
const config = more => ({'code-manager.json':text => JSON.stringify({...JSON.parse(text),...more})});
const dataOf = page => JSON.parse(page.match(/id="data">([\s\S]*?)<\/script>/)[1]);
const page = root => { assert.equal(run('build', root).status, 0, run('build', root).stderr); return fs.readFileSync(path.join(root, 'build/code-manager.html'), 'utf8'); };
const headersOf = (file, text) => read(file, text, languageOf(file)).units.flatMap(unit => [[unit.line, `${unit.kind}||${unit.name}|${unit.purpose}`],
  ...unit.members.map(one => [one.line, `${one.kind}|${unit.name}|${one.name}|${one.comment}`])]).sort((a, b) => a[0] - b[0]).map(one => one[1]);
// 어긋난 곳 하나를 넣은 책방마다 그 자리를 짚는지, 넣기 전에는 조용한지 본다.
const catches = (t, files, cases, how = none) => {
  assert.deepEqual(codes(shop(t, files), how), []);
  for (const [wanted, file, change] of cases) {
    const found = codes(shop(t, files, {[file]:change}), how);
    assert.ok(found.includes(wanted), wanted + '\n' + found.join('\n'));
  }
};

// 1. 헤더 읽기
test('언어 여덟 개의 예제를 손으로 적은 정답대로 읽는다', () => {
  for (const [file, [text, wanted]] of Object.entries(samples)) {
    assert.deepEqual(headersOf(file, text), wanted, file);
    assert.deepEqual(headersOf(file, text.replace(/fake: 가짜/g, 'fake2: 가짜')), wanted, file + ' 문자열 속 헤더');
    const told = read(file, text, languageOf(file));
    assert.deepEqual(told.problems, [], file);
    for (const unit of told.units) for (const one of [unit, ...unit.members]) if (one.kind !== 'file') assert.ok(one.isThere, `${file} ${one.name}`);
  }
});

test('주석 기호 여섯 가지에서 헤더 다섯 종류를 모두 읽는다', () => {
  const heads = [['','@file x: 파일'],['','@class Cart: 클래스'],['  ','@event paid: 이벤트'],['  ','@var total: 변수'],['','@func Cart.pay: 함수']];
  for (const [mark, [file, write]] of Object.entries(marks))
    assert.deepEqual(headersOf(file, heads.map(([space, one]) => space + write(one) + '\nx\n').join('\n')), ['file||x|파일','class||Cart|클래스','event|Cart|paid|이벤트','var|Cart|total|변수','func|Cart|pay|함수'], mark);
});

test('나눈 글은 원래 글과 자리가 같고 표에 있는 언어는 모두 읽힌다', () => {
  const {LANGUAGES} = require(tool + '/languages');
  for (const lang of LANGUAGES) {
    const file = 'x' + lang.files[0], mark = lang.line[0], text = `${mark} @func add: 더한다\nadd "${mark} @func fake: 가짜" \n\n${mark} 끝`;
    const told = split(text, languageOf(file));
    for (const one of [told.code, told.plain]) assert.deepEqual([one.length, one.split('\n').length], [text.length, 4], lang.id);
    assert.deepEqual(headersOf(file, `${mark} @file x: 파일\n` + text), ['file||x|파일','func|x|add|더한다'], lang.id);
  }
});

test('설명은 여러 줄로 이어지고 하지 않는 일과 매개변수는 따로 읽는다', () => {
  const [unit] = read('till.gd', lines('# @class Till: 값 받기,','# 거스름돈 세기','# 하지 않는 일: 재고를 모른다.','#','# 책을 받는다.','class_name Till','','# @func pay: 받는다.','# 두 번째 줄','# @param given: 낸 돈.','# 원 단위','func pay(given):','\tpass'), languageOf('till.gd')).units;
  assert.deepEqual([unit.purpose, unit.avoids, unit.about], ['값 받기, 거스름돈 세기','재고를 모른다.','책을 받는다.']);
  assert.equal(unit.members[0].comment, '받는다. 두 번째 줄');
  assert.deepEqual(unit.members[0].params.map(one => [one.name, one.comment]), [['given','낸 돈. 원 단위']]);
});

test('여러 파일에 나눠 적은 클래스는 하나로 합치고 다른 파일의 멤버도 주인을 찾는다', t => {
  const root = shop(t, {
    'code-manager.json':JSON.stringify({roots:['src']}),
    'src/_module.md':lines('@module 가게: 판다','하지 않는 일: 만들지 않는다'),
    'src/cart.h':lines('// @class Cart: 담은 물건','class Cart {','  // @func add: 더한다','  void add();','  int pay();','};','','// @class Cart.Item: 한 칸','struct Item { int count; };'),
    'src/cart.cpp':lines('#include "cart.h"','','// @func Cart::pay: 치른다','int Cart::pay() { return 0; }','// @var Cart::Item::count: 개수','int count = 0;'),
    'src/total.cpp':lines('// @file total.cpp: 더한다','','// @func shop::total: 모두 더한다','int shop::total() { return Cart().pay(); }'),
  });
  const {units, links} = load(root), membersOf = name => units.find(one => one.name === name).members.map(one => one.name);
  assert.deepEqual(codes(root, none), []);
  assert.deepEqual(units.map(one => one.name).sort(), ['Cart','Cart.Item','total.cpp']);
  assert.deepEqual([membersOf('Cart'), membersOf('Cart.Item'), membersOf('total.cpp')], [['add','pay'], ['count'], ['shop::total']]);
  assert.deepEqual(links.map(one => one.from + '>' + one.to), ['total.cpp>Cart']);
  assert.deepEqual(units.find(one => one.name === 'Cart').files, ['src/cart.h','src/cart.cpp']);
});

test('모양이 틀린 헤더와 주인 없는 헤더를 짚고 다른 도구의 표시는 지나간다', t => {
  const till = 'src/pay/till.py', view = 'src/screen/shelf_view.js';
  catches(t, mixed, [
    ['header src/pay/till.py:func:pay 책값을 받는다', till, swap('# @func pay: 책값', '# @func pay 책값')],
    ['header src/pay/till.py:function:pay', till, swap('# @func pay: 책값', '# @function pay: 책값')],
    ['header src/pay/till.py:module:till', till, swap('# @file till.py: 값 받기', '# @file till.py: 값 받기\n# @module till: 값')],
    ['header src/stock/book.py:var:price', 'src/stock/book.py', swap('# @class Book: 책 한 권\n', '')],
    ['header src/stock/book.py:class:Book', 'src/stock/book.py', swap('# @class Book: 책 한 권', '# @class Book')],
    ['header src/pay/till.py:param:x', till, swap('# @file till.py', '# @param x: 값\n# @file till.py')],
    ['header src/pay/till.py:func:Shelf.pay', till, text => '# @func Shelf.pay: 판다\npay()\n\n' + text],
  ]);
  const quiet = swap('// @func draw: 책을 늘어놓는다', '/**\n * @func draw: 책을 늘어놓는다\n * @deprecated 쓰지 않는다\n * @param {string} row - 줄\n * @returns {void}\n * @type {x}\n */');
  assert.deepEqual(codes(shop(t, mixed, {[view]:quiet}), none), []);
  assert.deepEqual(codes(shop(t, mixed, {[view]:text => text + '\n/** @class */\nfunction Old() {}\n/** @var {number} */\nlet x;\n'}), none), []);
});

test('설명이 비었거나 한국어가 아니거나 TODO면 짚는다', t => {
  const till = 'src/pay/till.py';
  catches(t, mixed, [
    ['comment Till', till, swap('계산대\n', '\n')],
    ['comment Till.total', till, swap('지금까지 받은 돈', '')],
    ['comment Till.total', till, swap('지금까지 받은 돈', 'Money so far')],
    ['comment Till.total', till, swap('지금까지 받은 돈', 'TODO 적기')],
    ['comment till.py', till, swap('값 받기', 'TODO')],
  ]);
  const english = swap('지금까지 받은 돈', 'Money so far');
  assert.deepEqual(codes(shop(t, mixed, {[till]:english, ...config({commentsIn:'any'})}), none), []);
});

// 2. 구조와 공통 검사
test('규격에 맞는 세 책방은 통과하고 아무 파일도 바뀌지 않는다', t => {
  for (const [files, count] of [[godot, 4], [csharp, 5], [mixed, 6]]) {
    const root = shop(t, files), before = state(root), ran = run('check', root);
    assert.equal(ran.status, 0, ran.stderr);
    assert.match(ran.stdout, new RegExp(`규격에 맞음 \\(모듈 4개, 클래스와 파일 ${count}개`));
    assert.deepEqual(state(root), before);
  }
});

test('섞인 언어의 파일을 모두 읽고 안 읽은 것과 검사기가 없는 언어를 알린다', t => {
  const root = shop(t, mixed, {'src/log/a.weird':'?','src/log/b.txt':'글','src/log/c.lua':lines('-- @file c.lua: 옛 기록')}), ran = run('check', root);
  assert.equal(ran.status, 0, ran.stderr);
  assert.match(ran.stdout, /읽은 파일: Python 3개, .*JavaScript 1개/);
  assert.match(ran.stdout, /Lua 1개/);
  assert.match(ran.stdout, /안 읽은 파일 2개/);
  assert.match(ran.stdout, /검사기가 없는 언어: [^\n]*Lua/);
  assert.match(run('check', root, '--all').stdout, /안 읽은 파일: \.weird 1개, \.txt 1개/);
  assert.match(run('check', shop(t, mixed, {'src/log/a.weird':'# @file a.weird: 새 언어\n', ...config({extensions:{'.weird':'.py'}})})).stdout, /Python 4개/);
});

test('이름이 겹치는 폴더는 위 폴더까지 붙이고 이름 속 빈칸도 읽는다', t => {
  const book = (name, words) => ({[`src/${name}/_module.md`]:lines('@module 책: 책을 안다','하지 않는 일: 나머지를 모른다','',...words)});
  const root = shop(t, {'code-manager.json':mixed['code-manager.json'],
    ...book('old/data', ['@planned']), ...book('new/data', ['@uses old/data, my shelf','@planned']), ...book('my shelf', ['@planned'])});
  assert.deepEqual(load(root).modules.map(one => one.id).sort(), ['my shelf','new/data','old/data']);
  assert.equal(run('check', root).status, 0, run('check', root).stderr);
});

test('연결은 세 책방이 같고 이어지는 화살표는 줄인다', t => {
  for (const files of [godot, csharp, mixed]) {
    const arrows = arrowsOf(load(shop(t, files))), names = list => list.map(one => (one.from + '>' + one.to).toLowerCase()).sort();
    assert.deepEqual(names(arrows), ['pay>log','pay>stock','screen>pay','screen>stock']);
    assert.ok(arrows.every(one => one.state === 'ok'));
    assert.deepEqual(names(reduce(arrows)), ['pay>log','pay>stock','screen>pay']);
  }
});

test('구조가 어긋나면 그 자리를 하나씩 짚는다', t => {
  const till = 'game/pay/till.gd', pay = 'game/pay/_module.md', stock = 'game/stock/_module.md', book = 'game/stock/book.gd', diary = 'var price := 0\n\n# @var diary: 기록\nvar diary: Diary';
  catches(t, godot, [
    ['renamed Till.total', till, swap('\nvar total', '\nvar sum')],
    ['renamed Till2', till, text => text.replace('@class Till', '@class Till2')],
    ['renamed Till.pay', till, swap('\nfunc pay', '\nfunc sell')],
    ['reference Till.total>gone', till, swap('지금까지 받은', '[gone]까지 받은')],
    ['reference Till.pay>gone', till, swap('@param given', '@param gone')],
    ['reference screen>Tilll', 'game/screen/_module.md', swap('[Till]', '[Tilll]')],
    ['bare game/stock/shelf.gd', 'game/stock/shelf.gd', () => 'extends Node\n'],
    ['module game/pay:없음', pay, null],
    ['module game/pay:하지 않는 일이 없다', pay, swap('하지 않는 일: 화면을 모른다\n', '')],
    ['module game/pay:이름과 하는 일이 없다', pay, swap('@module 결제: 값을 받는다', '결제')],
    ['module game/pay:알 수 없는 표시가 있다: @aera', pay, swap('@area', '@aera')],
    ['uses Book>Diary', book, swap('var price := 0', diary)],
    ['uses pay>stok', pay, swap('stock, log', 'stock, log, stok')],
    ['idle stock>log', stock, swap('@area 창고', '@area 창고\n@uses log')],
    ['group pay>Till', pay, swap('계산대: Till', '계산대: Book')],
    ['missing pay:Tiller', pay, swap('계산대: Till', '계산대: Till, Tiller')],
    ['flow 책을 사면>Tiller', 'GUIDE.md', swap('`Till`', '`Tiller`')],
    ['unread game/pay/till.gd', till, () => Buffer.from([0xff, 0xff, 0x0a])],
  ]);
  const round = shop(t, godot, {'game/log/diary.gd':swap('\tprint', '\tTill.new()\n\tprint'),'game/log/_module.md':text => text + '\n@uses pay\n'});
  assert.ok(codes(round, none).includes('circle log>pay'));
});

test('빈 파일과 자동으로 만든 파일은 헤더가 없어도 된다', t => {
  assert.deepEqual(codes(shop(t, mixed, {'src/log/__init__.py':'','src/log/only.py':'# 주석뿐이다\n','src/log/x.min.js':'a()'}), none), []);
  assert.deepEqual(codes(shop(t, csharp, {'Shop/Log/Made.cs':'// <auto-generated/>\nclass X {}\n','Shop/Log/Form.Designer.cs':'class Y {}\n'}), none), []);
});

test('문자열과 주석에 나온 이름, 씬 안 노드 이름은 잇지 않는다', t => {
  const from = line => load(shop(t, godot, {'game/stock/book.gd':text => text + `\n\n# @func row: 줄\nfunc row() -> void:\n\t${line}\n`})).links.filter(one => one.from === 'Book' && one.to === 'Diary').length;
  for (const line of ['%Diary.show()', '$Diary.show()', '$Rows/Diary.show()', 'show(%Rows/Diary)', 'show("Diary")', 'pass # Diary']) assert.equal(from(line), 0, line);
  assert.equal(from('Diary.new()'), 1);
});

test('클래스가 없는 파일은 경로로 부를 때만 잇고 언어마다 불러오는 방법을 안다', t => {
  const at = (more, to) => load(shop(t, mixed, more)).links.filter(one => one.to === to).map(one => one.from).sort();
  assert.deepEqual(at({}, 'diary.py'), ['Till']);
  assert.deepEqual(at({'src/pay/till.py':swap('from log import diary', '')}, 'diary.py'), []);
  for (const line of ['import log.diary', 'from log.diary import write', 'from ..log import diary', 'from log import (\n    diary,\n)', 'import os, log.diary as d'])
    assert.deepEqual(at({'src/stock/book.py':text => text.replace('\nclass Book:', `\n${line}\nclass Book:`)}, 'diary.py'), ['Book','Till'], line);
  assert.deepEqual(at({'src/stock/book.py':text => text + '\n    def show(self):\n        import sys; from log.diary import write\n'}, 'diary.py'), ['Book','Till']);
  const js = line => at({'src/screen/shelf_view.js':text => text.replace("const Book", line + "\nconst Book")}, 'diary.py');
  assert.deepEqual([js("import d from '../log/diary.py';"), js("const d = '../log/diary.py';")], [['Till','shelf_view.js'],['Till']], '불러오는 문장만 본다');
  const cpp = {'src/log/pen.h':lines('// @file pen.h: 펜','int ink();'),'src/log/a.cpp':lines('// @file a.cpp: 쓴다','#include "pen.h"'),'src/pay/b.cpp':lines('// @file b.cpp: 쓴다','#include <log/pen.h>')};
  assert.deepEqual(at(cpp, 'pen.h'), ['a.cpp','b.cpp']);
  const auto = {'project.godot':'[autoload]\n\nDiaryLog="*res://game/log/row.gd"\n','game/log/row.gd':lines('# @file row.gd: 줄','extends Node'),'game/pay/till.gd':swap('Diary.write', 'DiaryLog.write')};
  assert.ok(load(shop(t, godot, auto)).links.some(one => one.from === 'Till' && one.to === 'row.gd'));
});

test('같은 이름은 가까운 쪽으로 고르고 못 고르면 지어내지 않고 알린다', t => {
  const folder = name => ({[`Shop/${name}/_module.md`]:lines(`@module ${name}: 책을 둔다`,'하지 않는 일: 나머지를 모른다')}), book = lines('// @class Book: 공책','public class Book { }');
  const root = shop(t, csharp, {...folder('Notes'), ...folder('Desk'), 'Shop/Notes/Book.cs':book,
    'Shop/Notes/Bag.cs':lines('// @class Bag: 가방','public class Bag','{','    private Book _one;','}'),'Shop/Desk/Lamp.cs':lines('using Shop.Stock;','// @class Lamp: 등','public class Lamp','{','    private Book _one;','}')});
  const project = load(root);
  assert.deepEqual(project.links.filter(one => one.from === 'Bag').map(one => one.to), ['Notes/Book']);
  assert.deepEqual(project.links.filter(one => one.from === 'Shelf<T>').map(one => one.to), []);
  assert.ok(project.unresolved.some(one => one.from === 'Lamp' && one.name === 'Book'));
  assert.match(run('check', root, '--all').stdout + run('check', root, '--all').stderr, /못 가린 연결: Lamp\.선언의 Book\. 이 중 하나다: \w+\/Book, \w+\/Book/);
});

test('C#은 불러온 이름공간의 클래스만 잇고 속성 이름과 확장 메서드를 구분한다', t => {
  const shelf = 'Shop/Stock/Shelf.cs', from = (line, using = 'using Shop.Log;\n') => load(shop(t, csharp, {[shelf]:text => using + text.replace('public Shelf() { }', line)})).links.filter(one => one.from === 'Shelf<T>' && one.to === 'Diary').length;
  assert.equal(from('void A() { Diary.Write(""); }'), 1);
  assert.equal(from('void A() { Diary.Write(""); }', ''), 0, '안 불러온 이름공간');
  assert.equal(from('void A() { Shop.Log.Diary.Write(""); }', ''), 1, '이름공간까지 적었다');
  assert.equal(from('string Diary { get; } void A() { Diary.Trim(); }'), 0, '속성 이름이다');
  assert.equal(from('string Diary { get; } List<Diary> _all;'), 1, '속성과 이름이 같아도 클래스 자리다');
  assert.equal(from('object A() => new Pen { Diary = 1 };'), 0);
  const money = {'Shop/Log/Money.cs':lines('namespace Shop.Log;','// @class Money: 돈 계산','public static class Money','{','    // @func Rounded: 십 원 자리에서 자른다','    public static int Rounded(this int money) => money / 10 * 10;','}'),'Shop/Pay/Till.cs':swap('book.Price;', 'book.Price.Rounded();')};
  assert.ok(load(shop(t, csharp, money)).links.some(one => one.from === 'Till' && one.to === 'Money'));
});

test('큰 클래스만 하지 않는 일을 꼭 적고, 적은 것은 위키에 따로 나온다', t => {
  const till = 'game/pay/till.gd', add = note => ({[till]:swap('# 책 한 권씩 받는다.', '# 책 한 권씩 받는다.\n# ' + note)}), want = 'comment Till:하지 않는 일';
  const note = '하지 않는 일: 재고를 줄이지 않는다.\n# [Book]이 한다.';
  assert.ok(codes(shop(t, godot, config({bigClass:9})), none).includes(want));
  assert.deepEqual(codes(shop(t, godot, config({bigClass:0})), none), []);
  assert.ok(!codes(shop(t, godot, {...config({bigClass:9}), ...add(note)}), none).includes(want));
  assert.deepEqual(codes(shop(t, godot, add('하지 않는 일: TODO')), none), [want], '작아도 적었으면 본다');
  assert.deepEqual(codes(shop(t, godot, add(note.replace('Book', 'Boook'))), none), ['reference Till>Boook']);
  const html = page(shop(t, godot, add(note)));
  assert.match(html, /<p class="avoids"><b>하지 않는 일<\/b>재고를 줄이지 않는다\. <a [^>]*><code>Book<\/code><\/a>이 한다\.<\/p>/);
  assert.equal(html.split('class="avoids"').length, 2, '적지 않은 클래스에는 없다');
  assert.equal(run('check', shop(t, godot, config({bigClass:-1}))).status, 2);
});

test('서로 물고 도는 모듈은 이어진 클래스가 적은 쪽을 거꾸로 그리고 큰 프로젝트는 이름을 줄인다', t => {
  const files = {...godot, 'game/pay/cart.gd':lines('# @class Cart: 담은 책','class_name Cart','extends RefCounted','# @var one: 첫 책','var one: Book')};
  const root = shop(t, files, {'game/stock/book.gd':text => text + '\n# @var cart: 담은 곳\nvar cart: Cart\n','game/stock/_module.md':text => text + '@uses pay\n','game/pay/_module.md':swap('계산대: Till', '계산대: Till, Cart')});
  const {layout} = require(tool + '/layout'), drawn = layout(load(root)).arrows;
  assert.deepEqual(drawn.filter(one => one.state === 'back').map(one => one.from + '>' + one.to), ['stock>pay']);
  assert.match(run('check', root).stderr, /가장 적게 끊으려면: stock → pay \(클래스 연결 1개\)/);
  const many = Object.fromEntries(Array.from({length:160}, (_, i) => [`game/log/extra_${i}.gd`, lines(`# @class Extra${i}: 남는 것`,`class_name Extra${i}`,'extends RefCounted')]));
  const html = page(shop(t, godot, many)), map = html.slice(0, html.indexOf('data-key="m/'));
  assert.match(map, />외 \d+개</);
  assert.ok((map.match(/data-unit="Extra/g) || []).length < 8);
  assert.match(html, /data-key="c\/Extra159"/, '줄인 클래스도 위키에는 있다');
});

test('CP949로 저장한 오래된 파일도 읽는다', t => {
  const root = shop(t, godot), file = path.join(root, 'game/log/old.gd');
  // "책방"을 CP949로 적은 바이트.
  fs.writeFileSync(file, Buffer.concat([Buffer.from('# @class Old: '), Buffer.from([0xc3, 0xa5, 0xb9, 0xe6]), Buffer.from('\nclass_name Old\nextends RefCounted\n')]));
  assert.equal(run('check', root).status, 0, run('check', root).stderr);
  assert.equal(load(root).units.find(one => one.id === 'Old').purpose[0].text, '책방');
});

test('코드가 없어도 @planned인 폴더 설명만으로 구조도를 만든다', t => {
  const words = Object.fromEntries(Object.entries(mixed).filter(([name]) => /_module\.md$/.test(name)).map(([name, text]) => [name, text.replace('[Till]', '계산대') + '@planned\n']));
  const root = shop(t, {'code-manager.json':JSON.stringify({roots:['src']}), ...words}), ran = run('check', root);
  assert.equal(ran.status, 0, ran.stderr);
  const html = page(root);
  assert.match(html, /점선은 아직 만들지 않은 것/);
  assert.deepEqual([...new Set(dataOf(html).arrows.map(one => one.state))], ['planned']);
});

test('위키의 링크는 모두 있는 곳으로 가고 설명 속 태그는 글자로 남는다', t => {
  for (const [files, change] of [[godot, {'game/pay/till.gd':swap('지금까지 받은 돈', '지금까지 받은 돈 </script><b>')}], [csharp, {}], [mixed, {}]]) {
    const project = load(shop(t, files, change)), html = render(project, check(project, none));
    const keys = new Set([...html.matchAll(/(?:data-key|id)="([^"]+)"/g)].map(one => one[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>')));
    const wanted = [...html.matchAll(/href="#([^"]*)"/g)].map(one => decodeURI(one[1])).filter(Boolean);
    assert.ok(wanted.length > 20);
    assert.deepEqual(wanted.filter(one => !keys.has(one)), []);
    assert.equal(html.match(/<\/script/g).length, 2);
    for (const [,key] of dataOf(html).index) assert.ok(keys.has(key), key);
    assert.match(html, /<div class="wide"><div class="map /, '좁은 창에서는 밀어 본다');
    assert.doesNotMatch(html, /\.arrows \{[^}]*display:|undefined/);
  }
});

test('적지 않은 연결은 구조도에 빨간 화살표로 남고 build도 실패한다', t => {
  const root = shop(t, godot, {'game/stock/book.gd':text => text + '\n# @var diary: 기록\nvar diary: Diary\n'}), ran = run('build', root);
  assert.equal(ran.status, 1);
  assert.match(ran.stderr, /game\/stock\/book\.gd:8 적지 않은 연결: Book → Diary/);
  const html = fs.readFileSync(path.join(root, 'build/code-manager.html'), 'utf8');
  assert.ok(dataOf(html).arrows.some(one => one.state === 'wrong' && one.shown));
  assert.match(html, /고칠 것 1개/);
});

test('프로젝트 밖이나 다른 파일에는 쓰지 않는다', t => {
  assert.equal(run('build', shop(t, godot, config({output:'../out.html'}))).status, 2);
  const mine = shop(t, godot, {...config({output:'page.html'}), 'page.html':() => '<p>내 글</p>'}), kept = run('build', mine);
  assert.equal(kept.status, 2);
  assert.match(kept.stderr, /덮어쓰지 않았습니다/);
  assert.equal(fs.readFileSync(path.join(mine, 'page.html'), 'utf8'), '<p>내 글</p>');
  const root = shop(t, godot), outside = path.join(path.dirname(root), '바깥');
  fs.mkdirSync(outside);
  fs.symlinkSync(outside, path.join(root, 'build'), 'junction');
  assert.equal(run('build', root).status, 2);
  assert.deepEqual(fs.readdirSync(outside), []);
});

test('검사를 못 하면 종료 코드 2로 규격 위반과 구분하고 예전 설정이면 바꿀 것을 알려 준다', t => {
  const broken = [{colour:'red'}, {language:'gdscript'}, {roots:['nowhere']}, {roots:'game'}, {roots:['..']}, {commentsIn:'kr'}, {extensions:{'.x':'.y'}}].map(more => shop(t, godot, config(more)));
  for (const root of [shop(t, {'a.gd':''}), ...broken]) assert.equal(run('check', root).status, 2);
  assert.match(run('check', broken[0]).stderr, /모르는 항목이 있습니다\. colour/);
  assert.match(run('check', broken[1]).stderr, /예전 형식입니다[\s\S]*지울 항목: language/);
  assert.equal(run('check', shop(t, godot), '--fast').status, 2);
  assert.equal(run('paint', shop(t, godot)).status, 2);
  assert.equal(run().status, 2);
});

test('전부터 있던 문제는 적어 두고 새로 생긴 것과 고친 코드만 다시 잡는다', t => {
  const till = 'src/pay/till.py', root = shop(t, mixed, {[till]:text => text.replace('지금까지 받은 돈', '').replace('@func pay: 책값을 받는다', '@func pay:')});
  const file = path.join(root, till), write = change => { const was = fs.readFileSync(file, 'utf8'), now = change(was); assert.notEqual(now, was); fs.writeFileSync(file, now); };
  assert.equal(run('check', root).status, 1);
  assert.match(run('baseline', root).stdout, /2개를 적어 둔다/);
  assert.equal(run('check', root).status, 1, '보여 주기만 할 때는 저장하지 않는다');
  run('baseline', root, '--write');
  assert.match(run('check', root).stdout, /전부터 있던 문제 2개/);
  write(text => text + '\n\n# @func close:\ndef close():\n    pass\n');
  assert.match(run('check', root).stderr, /till\.py\.close에 설명이 없다[\s\S]*고칠 것 1개/);
  run('baseline', root, '--write');
  assert.equal(run('check', root).status, 1, '목록에 새 문제를 더하지 않는다');
  write(text => text.replace(/\n\n# @func close[\s\S]*$/, '\n').replace('given - book.price', 'given'));
  assert.match(run('check', root).stderr, /Till\.pay에 설명이 없다[\s\S]*고칠 것 1개/);
  write(text => text.replace('@func pay:\n', '@func pay: 값을 받는다\n'));
  assert.equal(run('check', root).status, 0, run('check', root).stderr);
  run('baseline', root, '--write');
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(path.join(root, 'code-manager-baseline.json'), 'utf8')).items).length, 1);
});

test('코드만 바뀌고 설명이 그대로인 곳을 다시 읽을 목록으로 보여 준다', t => {
  const root = shop(t, godot), till = path.join(root, 'game/pay/till.gd'), text = fs.readFileSync(till, 'utf8');
  const git = (...args) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], {stdio:'ignore'});
  git('init'); git('add', '-A'); git('commit', '-m', 'first');
  assert.match(run('review', root, 'HEAD').stdout, /없다/);
  fs.writeFileSync(till, text.replace('total += book.price', 'total +=  book.price   # 더한다'));
  assert.match(run('review', root, 'HEAD').stdout, /없다/, '빈칸과 주석만 바뀐 것은 넘어간다');
  fs.writeFileSync(till, text.replace('total += book.price', 'total += given'));
  const ran = run('review', root, 'HEAD');
  assert.equal(ran.status, 0);
  assert.match(ran.stdout, /1개[\s\S]*Till\.pay: 책값을 받고/);
  assert.equal(run('review', root, 'nowhere').status, 2);
  assert.equal(run('review', root, '-x').status, 2);
});

test('저장소에 넣기로 한 위키가 코드보다 오래되면 실패한다', t => {
  const root = shop(t, godot, config({keepOutput:true,output:'docs/code-manager.html'}));
  assert.match(run('check', root).stderr, /위키가 없다/);
  assert.equal(run('build', root).status, 0);
  assert.equal(run('check', root).status, 0);
  const book = path.join(root, 'game/stock/book.gd'), text = fs.readFileSync(book, 'utf8');
  fs.writeFileSync(book, text.replace(/\n/g, '\r\n'));
  assert.equal(run('check', root).status, 0, '줄바꿈 방식만 다른 것은 같은 코드다');
  fs.writeFileSync(book, text.replace('값(원)', '값(달러)'));
  assert.match(run('check', root).stderr, /위키가 코드보다 오래됐다/);
});

test('코드가 한 폴더에만 있으면 폴더 설명이 없어도 되고, 두 폴더가 되면 둘 다 요구한다', t => {
  const one = {'code-manager.json':JSON.stringify({title:'동네 책방', roots:['src']}), 'src/cart.py':'# @class Cart: 책을 담는다\nclass Cart:\n    pass\n', 'src/__init__.py':''};
  const root = shop(t, one);
  assert.deepEqual(codes(root), []);
  assert.match(page(root), /<h1>동네 책방<code>src<\/code><\/h1><p class="lead">하는 일이 적혀 있지 않다\./);
  assert.deepEqual(load(shop(t, {...one, 'src/log/diary.py':'# @file diary.py: 적는다\n'})).problems.map(one => one.file).sort(), ['src', 'src/log']);
});

test('설정 파일이 없는 작은 폴더는 --roots로 바로 검사하고, 설정이 있으면 같이 쓰지 않는다', t => {
  const good = {'tools/cart.py':'# @file cart.py: 담은 책을 센다\n# @func add: 한 권 더한다\ndef add():\n    pass\n'};
  const root = shop(t, good), bad = shop(t, {'tools/cart.py':good['tools/cart.py'].replace(/.*@func.*\n/, '')});
  assert.equal(run('check', root).status, 2);
  assert.equal(run('check', root, '--roots', 'tools').status, 0);
  assert.match(run('check', bad, '--roots', 'tools').stderr, /cart\.py:2 헤더가 없는 함수: add/);
  assert.equal(run('check', path.join(root, 'tools'), '--roots', '.').status, 0);
  assert.equal(run('check', path.join(bad, 'tools'), '--roots', '.').status, 1);
  assert.equal(run('build', root, '--roots', 'tools').status, 0);
  assert.equal(run('check', root, '--roots', '../').status, 2);
  assert.equal(run('check', shop(t, {...good, 'code-manager.json':'{"roots":["tools"]}'}), '--roots', 'tools').status, 2);
});

test('init은 보여 주기만 하고 --write일 때 지금 연결로 틀을 만든다', t => {
  // 헤더가 아직 하나도 없는 프로젝트에서도 파일끼리의 연결을 찾는다.
  const bareOf = files => Object.fromEntries(Object.entries(files).filter(([name]) => !/_module|code-manager|GUIDE/.test(name)).map(([name, text]) => [name, text.split('\n').filter(line => !/^\s*(?:#|\/\/\/?) @/.test(line)).join('\n')]));
  for (const [files, module, uses] of [[mixed, 'src/pay/_module.md', '@uses log, stock'], [godot, 'game/pay/_module.md', '@uses log, stock'], [csharp, 'Shop/Pay/_module.md', '@uses Log, Stock']]) {
    const root = shop(t, bareOf(files)), before = state(root);
    assert.match(run('init', root).stdout, /파일 5개\. 만들려면 --write/);
    assert.deepEqual(state(root), before);
    assert.equal(run('init', root, '--write').status, 0);
    assert.ok(fs.readFileSync(path.join(root, module), 'utf8').split('\n').includes(uses), fs.readFileSync(path.join(root, module), 'utf8'));
    assert.equal(codes(root, none).filter(one => /^module .*TODO/.test(one)).length, 4);
    const after = state(root);
    assert.match(run('init', root, '--write').stdout, /만들 것이 없다/);
    assert.deepEqual(state(root), after);
  }
  const blank = shop(t, {'src/__init__.py':'\n','src/pay/__init__.py':'','src/pay/cart.py':'class Cart:\n    pass\n'});
  assert.equal(run('init', blank, '--write').status, 0);
  assert.deepEqual(['src/_module.md','src/pay/_module.md'].map(one => fs.existsSync(path.join(blank, one))), [false, true], '빈 파일만 있는 폴더에는 틀을 만들지 않는다');
  fs.rmSync(path.join(blank, 'src/pay/_module.md'));
  assert.deepEqual(load(blank).problems.filter(one => one.code === 'module').map(one => one.file), ['src/pay'], '빈 파일만 있는 폴더에는 설명도 요구하지 않는다');
  assert.equal(run('--help').status, 0);
  const empty = shop(t, {'README.md':'책방'});
  assert.equal(run('init', empty, '--write', '--modules', 'Shop/Pay,Shop/Stock').status, 0);
  assert.match(fs.readFileSync(path.join(empty, 'Shop/Pay/_module.md'), 'utf8'), /@planned/);
  assert.equal(run('init', empty, '--write', '--modules', '../밖').status, 2);
});

test('문서대로 연결하면 AI가 검사를 부르지 않아도 어긋난 채로 작업을 끝내지 못한다', t => {
  const words = fs.readFileSync(path.join(tool, '../references/enforce.md'), 'utf8'), probe = words.match(/```js\n([\s\S]*?)```/)[1];
  const files = {...godot, 'tools/code-manager.probe.cjs':probe};
  for (const dir of ['scripts', 'scripts/checkers', 'templates']) for (const one of fs.readdirSync(path.join(tool, '..', dir), {withFileTypes:true}).filter(one => one.isFile()))
    files[`tools/code-manager/${dir}/${one.name}`] = fs.readFileSync(path.join(tool, '..', dir, one.name), 'utf8');
  const box = workspace(t, files), settings = {codex:'.codex/hooks.json',claude:'.claude/settings.json'};
  const checks = [{id:'code-manager',environment:'pc',runner:'probe',file:'tools/code-manager.probe.cjs',inputs:['game','code-manager.json','GUIDE.md','tools/code-manager']}];
  const app = box.install(input(...Object.keys(settings).map(host => ({id:host,kind:'agent',host,source:decision,automation:{checks}}))));
  for (const [host, file] of Object.entries(settings)) {
    const hooks = JSON.parse(fs.readFileSync(path.join(box.root, file), 'utf8')).hooks, book = path.join(box.root, 'game/stock/book.gd');
    const fire = (event, more = {}) => {
      const ran = box.spawn(hooks[event].flatMap(one => one.hooks)[0].command, [], {shell:true,input:JSON.stringify({hook_event_name:event,cwd:box.root,session_id:host,...more})});
      assert.equal(ran.status, 0, ran.stderr);
      return JSON.parse(ran.stdout);
    };
    const edit = text => {
      const call = {tool_name:'Edit',tool_input:{file_path:'game/stock/book.gd'}};
      fire('PreToolUse', call);
      fs.writeFileSync(book, text);
      fire('PostToolUse', call);
    };
    edit(godot['game/stock/book.gd'] + `\n## @var diary: ${host}의 기록\nvar diary: Diary\n`);
    assert.equal(fire('Stop').decision, 'block', host + '에서 적지 않은 연결');
    edit(godot['game/stock/book.gd'] + `\n## @var pages: ${host}가 매긴 쪽수\nvar pages := 0\n`);
    const ended = fire('Stop');
    assert.notEqual(ended.decision, 'block');
    assert.match(ended.systemMessage, /passed/);
  }
  box.restore(app);
  assert.deepEqual(Object.values(settings).filter(file => fs.existsSync(path.join(box.root, file))), []);
});
