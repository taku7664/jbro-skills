'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync, execFileSync} = require('node:child_process');
const {godot, csharp, lines, shop, state} = require('./code-manager-fixture');
const {workspace, input, decision} = require('./guard-lab');
const tool = path.join(__dirname, '../skills/jbro-code-manager/scripts');
const {load} = require(tool + '/project');
const {check} = require(tool + '/check');
const {render} = require(tool + '/wiki');
const {arrowsOf, reduce} = require(tool + '/graph');

const run = (...args) => spawnSync(process.execPath, [tool + '/code-manager.js', ...args], {encoding:'utf8',windowsHide:true});
const codes = root => check(load(root)).map(one => one.code + ' ' + one.key.slice(one.code.length + 1));
const swap = (from, to) => text => text.replace(from, () => to);
const config = more => ({'code-manager.json':text => JSON.stringify({...JSON.parse(text),...more})});
const dataOf = page => JSON.parse(page.match(/id="data">([\s\S]*?)<\/script>/)[1]);

test('규격에 맞는 고도와 C# 프로젝트는 통과하고 아무 파일도 바뀌지 않는다', t => {
  for (const [files, count] of [[godot, 4], [csharp, 6]]) {
    const root = shop(t, files), before = state(root), ran = run('check', root);
    assert.equal(ran.status, 0, ran.stderr);
    assert.match(ran.stdout, new RegExp(`규격에 맞음 \\(모듈 4개, 클래스 ${count}개`));
    assert.deepEqual(state(root), before);
  }
});

test('이름이 겹치는 폴더는 위 폴더까지 붙이고 이름 속 빈칸도 읽는다', t => {
  const book = (name, words) => ({[`game/${name}/_module.gd`]:lines('## 책: 책을 안다.','## 나머지를 모른다.','##','## 책장.','',...words)});
  const root = shop(t, {'code-manager.json':godot['code-manager.json'].replace(/,"flows":"[^"]*"/, ''),
    ...book('old/data', ['# @planned']), ...book('new/data', ['# @uses old/data, my shelf','# @planned']), ...book('my shelf', ['# @planned'])});
  assert.deepEqual(load(root).modules.map(one => one.id).sort(), ['my shelf','new/data','old/data']);
  assert.equal(run('check', root).status, 0, run('check', root).stderr);
});

test('코드에서 읽은 연결은 두 언어가 같고 이어지는 화살표는 줄인다', t => {
  for (const files of [godot, csharp]) {
    const arrows = arrowsOf(load(shop(t, files)));
    const names = list => list.map(one => (one.from + '>' + one.to).toLowerCase()).sort();
    assert.deepEqual(names(arrows), ['pay>log','pay>stock','screen>pay','screen>stock']);
    assert.ok(arrows.every(one => one.state === 'ok'));
    assert.deepEqual(names(reduce(arrows)), ['pay>log','pay>stock','screen>pay']);
  }
  const used = load(shop(t, csharp)).links.filter(one => one.from === 'Till').map(one => one.to).sort();
  assert.deepEqual(used, ['Book','Diary','Money'], '확장 메서드도 연결이다');
});

test('고도에서 규격을 어기면 그 자리를 하나씩 짚는다', t => {
  const till = 'game/pay/till.gd', pay = 'game/pay/_module.gd', stock = 'game/stock/_module.gd';
  const cases = [
    ['comment Till', till, swap(/## 값 받기\n##\n.*\n/, '')],
    ['comment Till.total', till, swap('## 지금까지 받은 돈.\n', '')],
    ['comment Till.total', till, swap('## 지금까지 받은 돈.', '# 지금까지 받은 돈.')],
    ['comment Till.total', till, swap('## 지금까지 받은 돈.', '## Money so far.')],
    ['comment Till.total', till, swap('## 지금까지 받은 돈.', '## TODO 적기')],
    ['comment ShelfView._book', 'game/screen/shelf_view.gd', swap('## 책.\n', '')],
    ['reference Till.total>gone', till, swap('지금까지 받은', '[member gone]까지 받은')],
    ['reference Till.pay>gone', till, swap('[param book]', '[param gone]')],
    ['reference screen>Tilll', 'game/screen/_module.gd', swap('[Till]', '[Tilll]')],
    ['module game/pay:없음', pay, null],
    ['module game/pay:하지 않는 일이 없다', pay, swap('## 화면을 모른다.\n', '')],
    ['module game/pay:알 수 없는 표시가 있다: @aera', pay, swap('@area', '@aera')],
    ['uses Book>Diary', 'game/stock/book.gd', swap('var price := 0', 'var price := 0\n## 기록.\nvar diary: Diary')],
    ['uses pay>stok', pay, swap('stock, log', 'stock, log, stok')],
    ['idle stock>log', stock, swap('# @area 창고', '# @area 창고\n# @uses log')],
    ['circle log>pay', 'game/log/diary.gd', swap('\tprint', '\tTill.new()\n\tprint')],
    ['group pay>Till', pay, swap('계산대: Till', '계산대: Book')],
    ['missing pay:Tiller', pay, swap('계산대: Till', '계산대: Till, Tiller')],
    ['flow 책을 사면>Tiller', 'GUIDE.md', swap('`Till`', '`Tiller`')],
    ['unread game/pay/till.gd', till, () => Buffer.from([0xff, 0xff, 0x0a])],
  ];
  for (const [wanted, file, change] of cases) {
    const found = codes(shop(t, godot, {[file]:change}));
    assert.ok(found.includes(wanted), wanted + '\n' + found.join('\n'));
  }
});

test('class_name이 없는 파일은 같은 이름의 함수나 변수와 잇지 않고 경로로 부를 때만 잇는다', t => {
  const files = {'game/log/diary_row.gd':lines('extends RefCounted','## 기록 한 줄.','','','## 글.','static func text() -> String:','\treturn ""')};
  const from = (file, change) => load(shop(t, godot, {...files, [file]:change})).links.filter(one => one.to === 'diary_row').map(one => one.from);
  assert.deepEqual(from('game/stock/book.gd', text => text + '\n\n## 줄.\nfunc diary_row() -> int:\n\treturn price\n'), []);
  assert.deepEqual(from('game/pay/till.gd', text => text + '\n\n## 줄.\nconst Row = preload("res://game/log/diary_row.gd")\n'), ['Till']);
});

test('씬 안 노드를 부르는 이름은 같은 이름의 클래스와 잇지 않는다', t => {
  const from = line => load(shop(t, godot, {'game/stock/book.gd':text => text + `\n\n## 줄.\nfunc row() -> void:\n\t${line}\n`})).links.filter(one => one.from === 'Book' && one.to === 'Diary').length;
  for (const line of ['%Diary.show()', '$Diary.show()', '$Rows/Diary.show()', 'show(%Rows/Diary)']) assert.equal(from(line), 0, line);
  assert.equal(from('Diary.new()'), 1);
});

test('C#에서 규격을 어기면 그 자리를 하나씩 짚는다', t => {
  const till = 'Shop/Pay/Till.cs', shelf = 'Shop/Stock/Shelf.cs';
  const cases = [
    ['comment Till', till, swap('/// <summary>값 받기.</summary>\n', '')],
    ['comment Till.Pay', till, swap(/ {4}\/\/\/ <summary>책의[\s\S]*?<\/param>\n/, '')],
    ['comment Shelf._all', shelf, swap('    /// <summary>놓인 것.</summary>\n', '')],
    ['comment ShelfView._row', 'Shop/Screen/ShelfView.cs', swap('책을 놓는 자리.', '')],
    ['reference Till.Pay>gone', till, swap('<paramref name="given"/>', '<paramref name="gone"/>')],
    ['uses Diary>Book', 'Shop/Log/Diary.cs', swap('    /// <summary>한 줄', '    /// <summary>책.</summary>\n    public static Shop.Stock.Book Last;\n    /// <summary>한 줄')],
    ['idle Pay>Log', till, text => text.replace(/ +Diary.*\n/, '').replace('.Rounded()', '')],
    ['unread Shop/Pay/Till.cs', till, swap('return -1; }', 'return -1;')],
  ];
  for (const [wanted, file, change] of cases) {
    const found = codes(shop(t, csharp, {[file]:change}));
    assert.ok(found.includes(wanted), wanted + '\n' + found.join('\n'));
  }
});

test('큰 클래스만 하지 않는 일을 꼭 적고, 적은 것은 위키에 따로 나온다', t => {
  for (const [files, file, link, add] of [
    [godot, 'game/pay/till.gd', '\n## [Book]이 한다.', note => swap('## 책 한 권씩 받는다.', '## 책 한 권씩 받는다.\n## ' + note)],
    [csharp, 'Shop/Pay/Till.cs', '\n/// <see cref="Book"/>이 한다.', note => swap('값 받기.</summary>', `값 받기.</summary>\n/// <remarks>\n/// 책 한 권씩 받는다.\n/// ${note}\n/// </remarks>`)],
  ]) {
    const note = '하지 않는 일: 재고를 줄이지 않는다.' + link, want = 'comment Till:하지 않는 일', given = more => codes(shop(t, files, {...config({bigClass:12}), ...more}));
    assert.ok(given({}).includes(want));
    assert.deepEqual(codes(shop(t, files)), [], '기본값에서는 작은 클래스다');
    assert.deepEqual(codes(shop(t, files, config({bigClass:0}))), []);
    assert.ok(!given({[file]:add(note)}).includes(want));
    assert.deepEqual(codes(shop(t, files, {[file]:add('하지 않는 일: TODO')})), [want], '작아도 적었으면 본다');
    assert.deepEqual(codes(shop(t, files, {[file]:add(note.replace('Book', 'Boook'))})), ['reference Till>Boook']);
    const project = load(shop(t, files, {[file]:add(note)})), till = project.units.find(one => one.name === 'Till');
    assert.equal(till.about.map(one => one.text).join(''), '책 한 권씩 받는다.', '나머지 설명과 섞이지 않는다');
    const page = render(project, []);
    assert.match(page, /<p class="avoids"><b>하지 않는 일<\/b>재고를 줄이지 않는다\. <a [^>]*><code>Book<\/code><\/a>이 한다\.<\/p>/);
    assert.equal(page.split('class="avoids"').length, 2, '적지 않은 클래스에는 없다');
  }
  const words = lines('class_name Till','extends Node','## 값 받기','## 하지 않는 일: 재고를 모른다.','##','## 책을 받는다.');
  const {units:[unit]} = require(tool + '/read-gdscript').read('till.gd', words);
  assert.deepEqual([unit.purpose, unit.avoids, unit.about].map(one => one[0].text), ['값 받기','재고를 모른다.','책을 받는다.']);
  assert.equal(run('check', shop(t, godot, config({bigClass:-1}))).status, 2);
});

test('C#의 같은 이름은 네임스페이스로 고르고 못 고르면 지어내지 않고 알린다', t => {
  const root = shop(t, csharp, {
    'Shop/Cart/_module.cs':lines('// 장바구니: 고른 책을 기억한다.','// 결제를 모른다.','//','// 담아 두는 곳.','','// @uses Stock'),
    'Shop/Cart/Cart.cs':lines('using Shop.Stock;','namespace Shop.Cart;','/// <summary>담은 책.</summary>','public class Basket','{','    /// <summary>고른 책.</summary>','    public Book Picked;','}'),
    'Shop/Notes/_module.cs':lines('// 공책: 적을 종이를 안다.','// 나머지를 모른다.','//','// 빈 공책.'),
    'Shop/Notes/Book.cs':lines('namespace Shop.Notes;','/// <summary>공책.</summary>','public class Book { }'),
    'Shop/Pay/Till.cs':swap('using Shop.Log;', 'using Shop.Log;\nusing Shop.Notes;'),
  });
  assert.match(run('check', root, '--all').stderr, /읽지 않은 곳: Shop\/Pay\/Till\.cs:16 #else 갈래/);
  const project = load(root);
  assert.deepEqual(project.links.filter(one => one.from === 'Basket').map(one => one.to), ['Shop.Stock.Book']);
  assert.deepEqual(project.unresolved.map(one => one.from + '>' + one.name), ['Till>Book']);
  assert.match(run('check', root, '--all').stderr, /못 가린 연결: Till\.Pay의 Book\. 이 중 하나다: Shop\.\w+\.Book, Shop\.\w+\.Book/);
});

test('유니티의 asmdef가 참조하지 않은 쪽은 이름이 같아도 잇지 않는다', t => {
  const asm = (name, references, more) => JSON.stringify({name,references,...more}), clash = {
    'Shop/Notes/_module.cs':lines('// 공책: 적을 종이를 안다.','// 나머지를 모른다.','//','// 빈 공책.'),
    'Shop/Notes/Diary.cs':lines('/// <summary>전역 일기장.</summary>','public static class Diary','{','    /// <summary>적는다.</summary>','    public static void Write(string text) { }','}'),
    'Shop/Stock/Shelf.cs':swap('_all[0];', '_all[Seen()];\n\n    private static int Seen() { Diary.Write("본 책"); return 0; }'),
  };
  const used = more => load(shop(t, csharp, {...clash, ...more})).links.filter(one => one.from === 'Shelf').map(one => one.to);
  assert.deepEqual(used({}), ['Diary'], 'asmdef가 없으면 전역 이름이 보인다');
  assert.deepEqual(used({'Shop/Stock/Stock.asmdef':asm('Stock', [])}), [], 'asmdef는 밖의 코드를 못 본다');
  const apart = {'Shop/Stock/Stock.asmdef':asm('Stock', ['GUID:0a1b']),'Shop/Notes/Notes.asmdef':asm('Notes', []),'Shop/Notes/Notes.asmdef.meta':'fileFormatVersion: 2\nguid: 0a1b\n'};
  assert.deepEqual(used(apart), ['Diary'], 'GUID로 참조해도 보인다');
  assert.deepEqual(load(shop(t, csharp, {'Shop/Log/Log.asmdef':asm('Log', [], {autoReferenced:false})})).links.filter(one => one.from === 'Till').map(one => one.to), ['Book']);
  assert.match(run('check', shop(t, csharp, {'Shop/Log/Log.asmdef':'{"name":'})).stderr, /Shop\/Log\/Log\.asmdef:1 +파일을 해석하지 못했다/);
});

test('서로 물고 도는 모듈은 이어진 클래스가 적은 쪽을 거꾸로 그리고 큰 프로젝트는 이름을 줄인다', t => {
  const back = {'game/stock/book.gd':text => text + '\n## 담은 곳.\nvar cart: Cart\n','game/stock/_module.gd':text => text.replace(/# @uses .*/, found => found + ', pay')};
  const files = {...godot, 'game/pay/cart.gd':lines('class_name Cart','extends RefCounted','## 담은 책.','','## 첫 책.','var one: Book','','## 진열대.','func shelf(from: Shelf) -> Shelf:','\treturn from')};
  const root = shop(t, files, {...back, 'game/stock/_module.gd':text => /@uses/.test(text) ? text.replace(/# @uses (.*)/, '# @uses $1, pay') : text.trimEnd() + '\n\n# @uses pay\n'});
  const {layout} = require(tool + '/layout'), drawn = layout(load(root)).arrows;
  assert.deepEqual(drawn.filter(one => one.state === 'back').map(one => one.from + '>' + one.to), ['stock>pay']);
  assert.match(run('check', root).stderr, /가장 적게 끊으려면: stock → pay \(클래스 연결 1개\)/);
  const many = Object.fromEntries(Array.from({length:160}, (_, i) => [`game/log/extra_${i}.gd`, lines(`class_name Extra${i}`,'extends RefCounted','## 남는 것.')]));
  const big = shop(t, godot, many);
  assert.equal(run('build', big).status, 0);
  const html = fs.readFileSync(path.join(big, 'build/code-manager.html'), 'utf8'), map = html.slice(0, html.indexOf('data-key="m/'));
  assert.match(map, />외 \d+개</);
  assert.ok((map.match(/data-unit="Extra/g) || []).length < 8);
  assert.match(html, /data-key="c\/Extra159"/, '줄인 클래스도 위키에는 있다');
});

test('CP949로 저장한 오래된 파일도 읽는다', t => {
  const root = shop(t, godot), file = path.join(root, 'game/log/old.gd');
  // "책방"을 CP949로 적은 바이트.
  fs.writeFileSync(file, Buffer.concat([Buffer.from('class_name Old\nextends RefCounted\n## '), Buffer.from([0xc3, 0xa5, 0xb9, 0xe6]), Buffer.from('.\n')]));
  assert.equal(run('check', root).status, 0, run('check', root).stderr);
  assert.equal(load(root).units.find(one => one.id === 'Old').purpose[0].text, '책방.');
});

test('코드가 없어도 @planned인 폴더 설명만으로 구조도를 만든다', t => {
  const words = Object.fromEntries(Object.entries(godot).filter(([name]) => /_module\.gd$/.test(name))
    .map(([name, text]) => [name, text.replace('[Till]', '계산대') + (text.includes('@') ? '' : '\n') + '# @planned\n']));
  const root = shop(t, {'code-manager.json':JSON.stringify({language:'gdscript',roots:['game']}), ...words}), ran = run('check', root);
  assert.equal(ran.status, 0, ran.stderr);
  assert.equal(run('build', root).status, 0);
  const page = fs.readFileSync(path.join(root, 'build/code-manager.html'), 'utf8');
  assert.match(page, /점선은 아직 만들지 않은 것/);
  assert.deepEqual([...new Set(dataOf(page).arrows.map(one => one.state))], ['planned']);
});

test('위키의 링크는 모두 있는 곳으로 가고 코드 속 태그는 글자로 남는다', t => {
  for (const files of [godot, csharp]) {
    const project = load(shop(t, files)), page = render(project, check(project));
    const keys = new Set([...page.matchAll(/(?:data-key|id)="([^"]+)"/g)].map(one => one[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>')));
    const wanted = [...page.matchAll(/href="#([^"]*)"/g)].map(one => decodeURI(one[1])).filter(Boolean);
    assert.ok(wanted.length > 20);
    assert.deepEqual(wanted.filter(one => !keys.has(one)), []);
    assert.equal(page.match(/<\/script/g).length, 2);
    for (const [,key] of dataOf(page).index) assert.ok(keys.has(key), key);
  }
  assert.doesNotMatch(render(load(shop(t, godot, config({showSource:false})))), /total \+= /);
});

test('좁은 창에서도 화살표를 숨기지 않고 구조도를 밀어 볼 상자에 넣는다', t => {
  const project = load(shop(t, godot)), page = render(project, check(project));
  assert.match(page, /<div class="wide"><div class="map /);
  assert.doesNotMatch(page, /\.arrows \{[^}]*display:/);
});

test('적지 않은 연결은 구조도에 빨간 화살표로 남고 build도 실패한다', t => {
  const root = shop(t, godot, {'game/stock/book.gd':swap('var price := 0', 'var price := 0\n## 기록.\nvar diary: Diary')}), ran = run('build', root);
  assert.equal(ran.status, 1);
  assert.match(ran.stderr, /game\/stock\/book\.gd:8 적지 않은 연결: Book → Diary/);
  const page = fs.readFileSync(path.join(root, 'build/code-manager.html'), 'utf8');
  assert.ok(dataOf(page).arrows.some(one => one.state === 'wrong' && one.shown));
  assert.match(page, /고칠 것 1개/);
});

test('프로젝트 밖이나 다른 파일에는 쓰지 않는다', t => {
  assert.equal(run('build', shop(t, godot, config({output:'../out.html'}))).status, 2);
  const mine = shop(t, godot, {...config({output:'page.html'}), 'page.html':'<p>내 글</p>'}), kept = run('build', mine);
  assert.equal(kept.status, 2);
  assert.match(kept.stderr, /덮어쓰지 않았습니다/);
  assert.equal(fs.readFileSync(path.join(mine, 'page.html'), 'utf8'), '<p>내 글</p>');
  const root = shop(t, godot), outside = path.join(path.dirname(root), '바깥');
  fs.mkdirSync(outside);
  fs.symlinkSync(outside, path.join(root, 'build'), 'junction');
  assert.equal(run('build', root).status, 2);
  assert.deepEqual(fs.readdirSync(outside), []);
});

test('검사를 못 하면 종료 코드 2로 규격 위반과 구분한다', t => {
  const broken = [{colour:'red'}, {language:'python'}, {roots:['nowhere']}, {roots:'game'}, {roots:['..']}, {commentsIn:'kr'}].map(more => shop(t, godot, config(more)));
  for (const root of [shop(t, {'a.gd':''}), ...broken]) assert.equal(run('check', root).status, 2);
  assert.match(run('check', broken[0]).stderr, /모르는 항목이 있습니다\. colour/);
  assert.equal(run('check', shop(t, godot), '--fast').status, 2);
  assert.equal(run('paint', shop(t, godot)).status, 2);
  assert.equal(run().status, 2);
});

test('전부터 있던 문제는 적어 두고 새로 생긴 것과 고친 코드만 다시 잡는다', t => {
  const till = 'game/pay/till.gd', root = shop(t, godot, {[till]:text => text.replace('## 지금까지 받은 돈.\n', '').replace(/## \[param.*\n/, '')});
  const file = path.join(root, till), write = change => fs.writeFileSync(file, change(fs.readFileSync(file, 'utf8')));
  assert.equal(run('check', root).status, 1);
  assert.match(run('baseline', root).stdout, /2개를 적어 둔다/);
  assert.equal(run('check', root).status, 1, '보여 주기만 할 때는 저장하지 않는다');
  run('baseline', root, '--write');
  assert.match(run('check', root).stdout, /전부터 있던 문제 2개/);
  write(text => text + '\n\nfunc close() -> void:\n\tpass\n');
  assert.match(run('check', root).stderr, /Till\.close에 설명이 없다[\s\S]*고칠 것 1개/);
  run('baseline', root, '--write');
  assert.equal(run('check', root).status, 1, '목록에 새 문제를 더하지 않는다');
  write(text => text.replace(/\n\nfunc close[\s\S]*$/, '\n').replace('given - book.price', 'given'));
  assert.match(run('check', root).stderr, /Till\.pay에 설명이 없다[\s\S]*고칠 것 1개/);
  write(text => text.replace('func pay', '## 값을 받는다.\nfunc pay'));
  assert.equal(run('check', root).status, 0);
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
  assert.match(ran.stdout, /1개[\s\S]*Till\.pay: book의 값을 받고/);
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

test('init은 보여 주기만 하고 --write일 때 지금 연결로 틀을 만든다', t => {
  for (const [files, module, uses] of [[godot, 'game/pay/_module.gd', '# @uses log, stock'], [csharp, 'Shop/Pay/_module.cs', '// @uses Log, Stock']]) {
    const root = shop(t, Object.fromEntries(Object.entries(files).filter(([name]) => !/_module|code-manager|GUIDE/.test(name)))), before = state(root);
    assert.match(run('init', root).stdout, /파일 5개\. 만들려면 --write/);
    assert.deepEqual(state(root), before);
    assert.equal(run('init', root, '--write').status, 0);
    assert.ok(fs.readFileSync(path.join(root, module), 'utf8').split('\n').includes(uses));
    const found = codes(root);
    assert.equal(found.length, 4, '채우지 않은 TODO만 남는다\n' + found.join('\n'));
    const after = state(root);
    assert.match(run('init', root, '--write').stdout, /만들 것이 없다/);
    assert.deepEqual(state(root), after);
  }
  const empty = shop(t, {'README.md':'책방'});
  assert.equal(run('init', empty, '--write', '--language', 'csharp', '--modules', 'Shop/Pay,Shop/Stock').status, 0);
  assert.match(fs.readFileSync(path.join(empty, 'Shop/Pay/_module.cs'), 'utf8'), /@planned/);
  assert.equal(run('init', empty, '--write', '--modules', '../밖').status, 2);
});

test('문서대로 연결하면 AI가 검사를 부르지 않아도 어긋난 채로 작업을 끝내지 못한다', t => {
  const words = fs.readFileSync(path.join(tool, '../references/enforce.md'), 'utf8'), probe = words.match(/```js\n([\s\S]*?)```/)[1];
  const files = {...godot, 'tools/code-manager.probe.cjs':probe};
  for (const dir of ['scripts', 'templates']) for (const name of fs.readdirSync(path.join(tool, '..', dir)))
    files[`tools/code-manager/${dir}/${name}`] = fs.readFileSync(path.join(tool, '..', dir, name), 'utf8');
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
    edit(godot['game/stock/book.gd'] + `\n## ${host}의 기록.\nvar diary: Diary\n`);
    assert.equal(fire('Stop').decision, 'block', host + '에서 적지 않은 연결');
    edit(godot['game/stock/book.gd'] + `\n## ${host}가 매긴 쪽수.\nvar pages := 0\n`);
    const ended = fire('Stop');
    assert.notEqual(ended.decision, 'block');
    assert.match(ended.systemMessage, /passed/);
  }
  box.restore(app);
  assert.deepEqual(Object.values(settings).filter(file => fs.existsSync(path.join(box.root, file))), []);
});
