'use strict';

// jbro-code-manager 테스트에 쓰는 지어낸 책방. 같은 구조를 고도와 C#으로, 그리고 파이썬과 자바스크립트를 섞어 적었다.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const lines = (...all) => all.join('\n') + '\n';

// 폴더 설명은 언어와 상관없이 같다. 폴더 이름만 다르다.
const modules = (root, screen, pay, stock, log) => ({
  [`${root}/${screen}/_module.md`]: lines('@module 화면: 진열대를 보여 준다','하지 않는 일: 값을 계산하지 않는다','','누른 것을 아래에 알린다. [Till]을 본다.','',`@uses ${pay}, ${stock}`),
  [`${root}/${pay}/_module.md`]: lines('@module 결제: 값을 받는다','하지 않는 일: 화면을 모른다','','거스름돈까지 센다.','','@area 사기',`@uses ${stock}, ${log}`,'@group 계산대: Till'),
  [`${root}/${stock}/_module.md`]: lines('@module 재고: 책을 안다','하지 않는 일: 누가 사는지 모른다','','책 정보는 여기에만 있다.','','@area 창고'),
  [`${root}/${log}/_module.md`]: lines('@module 기록: 있었던 일을 남긴다','하지 않는 일: 나머지 모듈을 모른다','','하루 끝에 읽는다.'),
});

const godot = {
  'code-manager.json': JSON.stringify({title:'동네 책방',roots:['game'],flows:'GUIDE.md#흐름'}),
  'GUIDE.md': lines('# 안내','## 흐름','### 책을 사면','1. `Till`: 값을 받는다','2. `Diary`: 적는다','## 다음','### 흐름이 아니다','1. `Nobody`: 읽지 않는다'),
  ...modules('game', 'screen', 'pay', 'stock', 'log'),
  'game/screen/shelf_view.gd': lines('# @class ShelfView: 진열대 화면','class_name ShelfView','extends Control','','@onready var _till: Till = $Till','var _book: Book','','','func _ready() -> void:','\t_till.pay(_book, 3)'),
  'game/pay/till.gd': lines('# @class Till: 값 받기','#','# 책 한 권씩 받는다.','class_name Till','extends Node','','# @event paid: 다 냈다','signal paid(change: int)','','# @var total: 지금까지 받은 돈','var total := 0','','','# @func pay: 책값을 받고 [paid]로 알린다','# @param given: 낸 돈','func pay(book: Book, given: int) -> void:','\ttotal += book.price','\tDiary.write("</script><b>")','\tpaid.emit(given - book.price)','','','func _count() -> int:','\treturn total'),
  'game/stock/book.gd': lines('# @class Book: 책 한 권','class_name Book','extends Resource','','# @var price: 값(원)','@export var price := 0'),
  'game/log/diary.gd': lines('# @class Diary: 하루 기록','class_name Diary','extends RefCounted','','','# @func write: 한 줄 적는다','static func write(text: String) -> void:','\tprint(text) # 끝'),
};

const csharp = {
  'code-manager.json': JSON.stringify({title:'동네 책방',roots:['Shop']}),
  ...modules('Shop', 'Screen', 'Pay', 'Stock', 'Log'),
  'Shop/Screen/ShelfView.cs': lines('using UnityEngine;','using Shop.Pay;','using Shop.Stock;','','namespace Shop.Screen','{','    /// @class ShelfView: 진열대 화면','    public class ShelfView : MonoBehaviour','    {','        [SerializeField] private RectTransform _row, _next;','        private readonly Shelf<Book> _shelf = new();','','        private void Awake() => new Till().Pay(_shelf.Take(), 3);','    }','}'),
  'Shop/Pay/Till.cs': lines('using Shop.Log;','using Shop.Stock;','','namespace Shop.Pay;','','// @class Till: 값 받기','public sealed partial class Till','{','    // @func Pay: 책값을 받는다. 모자라면 음수다','    // @param given: 낸 돈','    public int Pay(Book book, int given)','    {','#if TRIAL','        if (given < 0) {','#else','        if (given < 1) {','#endif','            return -1; }','        Diary.Write($"{book.Title} {(given > 1 ? $"{given}원" : "}")} {{");','        return given - book.Price;','    }','}'),
  'Shop/Pay/Till.Count.cs': lines('namespace Shop.Pay;','','// @class Till','public sealed partial class Till','{','    // @var Total: 지금까지 받은 돈','    public int Total { get; private set; }','}'),
  'Shop/Stock/Shelf.cs': lines('namespace Shop.Stock;','','// @class Book: 책 한 권','// @param Title: 제목','// @param Price: 값(원)','public record Book(string Title, int Price);','','// @class Shelf<T>: 책이 놓인 칸','public class Shelf<T> where T : class','{','    // @var Room: 칸 수','    public const int Room = 12;','    private readonly T[] _all = new T[Room];','','    public Shelf() { }','','    // @func Take: 하나 꺼낸다','    public T Take() => _all[0];','','    public override string ToString() => """','        class Fake { "','        """;','}'),
  'Shop/Log/Diary.cs': lines('namespace Shop.Log;','','// @class Diary: 하루 기록','public static class Diary','{','    // @func Write: 한 줄 적는다','    public static void Write(string text) => System.Console.WriteLine(text);','}'),
};

// 화면은 자바스크립트, 나머지는 파이썬이고 고도 파일도 하나 있다.
const mixed = {
  'code-manager.json': JSON.stringify({title:'동네 책방',roots:['src']}),
  ...modules('src', 'screen', 'pay', 'stock', 'log'),
  'src/screen/shelf_view.js': lines("// @file shelf_view.js: 진열대 화면","const {pay} = require('../pay/till.py');","const Book = require('../stock/book.py');",'','// @func draw: 책을 늘어놓는다','function draw(row) {','  return pay(new Book(row));','}','','module.exports = {draw};'),
  'src/pay/till.py': lines('# @file till.py: 값 받기','#','# [Till] 하나를 여럿이 같이 쓴다.','from stock.book import Book','from log import diary','','','# @class Till: 계산대','class Till:','    # @var total: 지금까지 받은 돈','    total = 0','','    # @func pay: 책값을 받는다','    def pay(self, book: Book, given):','        self.total += book.price','        diary.write("</script><b>")','        return given - book.price','','','# @func pay: 계산대를 열고 값을 받는다','def pay(book):','    return Till().pay(book, 0)'),
  'src/stock/book.py': lines('# @class Book: 책 한 권','class Book:','    # @var price: 값(원)','    price = 0','','    def _count(self):','        return 1'),
  'src/log/diary.py': lines('# @file diary.py: 하루 기록','','','# @func write: 한 줄 적는다','def write(text):','    print(text)  # 끝'),
  'src/log/page.gd': lines('# @class Page: 공책 한 장','class_name Page','extends RefCounted'),
};
mixed['src/pay/_module.md'] = mixed['src/pay/_module.md'].replace('Till', 'Till, till.py');

// 책방을 임시 폴더에 만든다. 경로에 한글과 빈칸을 넣어 둔다.
function shop(t, files, changes = {}) {
  const home = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'code-manager-')), root = path.join(home, '책방 하나');
  t.after(() => fs.rmSync(home, {recursive:true,force:true}));
  fs.mkdirSync(root);
  for (const [name, text] of Object.entries({...files, ...changes})) {
    if (text === null) continue;
    const made = typeof text === 'function' ? text(files[name]) : text, file = path.join(root, name);
    if (typeof text === 'function' && made === files[name]) throw Error('바뀐 것이 없다: ' + name);
    fs.mkdirSync(path.dirname(file), {recursive:true});
    fs.writeFileSync(file, made);
  }
  return root;
}

// 파일 이름, 내용, 고친 시각. 검사가 아무것도 안 건드렸는지 볼 때 쓴다.
const state = root => fs.readdirSync(root, {recursive:true,withFileTypes:true}).filter(one => one.isFile())
  .map(one => path.join(one.parentPath, one.name)).sort().map(file => [file, fs.readFileSync(file).toString('base64'), fs.statSync(file).mtimeMs]);

module.exports = {godot, csharp, mixed, lines, shop, state};
