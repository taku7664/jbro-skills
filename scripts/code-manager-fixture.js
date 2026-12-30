'use strict';

// jbro-code-manager 테스트에 쓰는 지어낸 책방. 같은 구조를 고도와 C#으로 적었다.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const lines = (...all) => all.join('\n') + '\n';

const godot = {
  'code-manager.json': JSON.stringify({title:'동네 책방',language:'gdscript',roots:['game'],flows:'GUIDE.md#흐름'}),
  'GUIDE.md': lines('# 안내','## 흐름','### 책을 사면','1. `Till`: 값을 받는다','2. `Diary`: 적는다','## 다음','### 흐름이 아니다','1. `Nobody`: 읽지 않는다'),
  'game/screen/_module.gd': lines('## 화면: 진열대를 보여 준다.','## 값을 계산하지 않는다.','##','## 누른 것을 아래에 알린다. [Till]을 본다.','','# @uses pay, stock'),
  'game/screen/shelf_view.gd': lines('class_name ShelfView','extends Control','## 진열대 화면','','## 계산대.','@onready var _till: Till = $Till','## 책.','var _book: Book','','','func _ready() -> void:','\t_till.pay(_book, 3)'),
  'game/pay/_module.gd': lines('## 결제: 값을 받는다.','## 화면을 모른다.','##','## 거스름돈까지 센다.','','# @area 사기','# @uses stock, log','# @group 계산대: Till'),
  'game/pay/till.gd': lines('class_name Till','extends Node','## 값 받기','##','## 책 한 권씩 받는다.','','## 다 냈다.','signal paid(change: int)','','## 지금까지 받은 돈.','var total := 0','','','## [param book]의 값을 받고 [signal paid]로 알린다.','func pay(book: Book, given: int) -> void:','\ttotal += book.price','\tDiary.write("</script><b>")','\tpaid.emit(given - book.price)','','','func _count() -> int:','\treturn total'),
  'game/stock/_module.gd': lines('## 재고: 책을 안다.','## 누가 사는지 모른다.','##','## 책 정보는 여기에만 있다.','','# @area 창고'),
  'game/stock/book.gd': lines('class_name Book','extends Resource','## 책 한 권','','## 값(원).','@export var price := 0'),
  'game/log/_module.gd': lines('## 기록: 있었던 일을 남긴다.','## 나머지 모듈을 모른다.','##','## 하루 끝에 읽는다.'),
  'game/log/diary.gd': lines('class_name Diary','extends RefCounted','## 하루 기록','','','## 한 줄 적는다.','static func write(text: String) -> void:','\tprint(text) # 끝'),
};

const csharp = {
  'code-manager.json': JSON.stringify({title:'동네 책방',language:'csharp',roots:['Shop']}),
  'Shop/Screen/_module.cs': lines('// 화면: 진열대를 보여 준다.','// 값을 계산하지 않는다.','//','// 누른 것을 아래에 알린다.','','// @uses Pay, Stock'),
  'Shop/Screen/ShelfView.cs': lines('using UnityEngine;','using Shop.Pay;','using Shop.Stock;','','namespace Shop.Screen','{','    /// <summary>진열대 화면.</summary>','    public class ShelfView : MonoBehaviour','    {','        /// <summary>책을 놓는 자리.</summary>','        [SerializeField] private RectTransform _row, _next;','        /// <summary>남은 책.</summary>','        private readonly Shelf<Book> _shelf = new();','','        private void Awake() => new Till().Pay(_shelf.Take(), 3);','    }','}'),
  'Shop/Pay/_module.cs': lines('// 결제: 값을 받는다.','// 화면을 모른다.','//','// 거스름돈까지 센다.','','// @area 사기','// @uses Stock, Log'),
  'Shop/Pay/Till.cs': lines('using Shop.Log;','using Shop.Stock;','','namespace Shop.Pay;','','/// <summary>값 받기.</summary>','public sealed partial class Till','{','    /// <summary>책의 값을 받는다. <paramref name="given"/>이 모자라면 음수다.</summary>','    /// <param name="given">낸 돈.</param>','    public int Pay(Book book, int given)','    {','#if TRIAL','        if (given < 0) {','#else','        if (given < 1) {','#endif','            return -1; }','        Diary.Write($"{book.Title} {(given > 1 ? $"{given}원" : "}")} {{");','        return (given - book.Price).Rounded();','    }','}'),
  'Shop/Pay/Till.Count.cs': lines('namespace Shop.Pay;','','public sealed partial class Till','{','    /// <summary>지금까지 받은 돈.</summary>','    public int Total { get; private set; }','}'),
  'Shop/Stock/_module.cs': lines('// 재고: 책을 안다.','// 누가 사는지 모른다.','//','// 책 정보는 여기에만 있다.','','// @area 창고'),
  'Shop/Stock/Shelf.cs': lines('namespace Shop.Stock;','','/// <summary>책 한 권.</summary>','/// <param name="Title">제목.</param>','/// <param name="Price">값(원).</param>','public record Book(string Title, int Price);','','/// <summary>책이 놓인 칸.</summary>','public class Shelf<T> where T : class','{','    /// <summary>한 칸.</summary>','    public const int Room = 12;','    /// <summary>놓인 것.</summary>','    private readonly T[] _all = new T[Room];','','    public Shelf() { }','','    /// <summary>하나 꺼낸다.</summary>','    public T Take() => _all[0];','','    /// <inheritdoc/>','    public override string ToString() => """','        class Fake { "','        """;','}'),
  'Shop/Log/_module.cs': lines('// 기록: 있었던 일을 남긴다.','// 나머지 모듈을 모른다.','//','// 하루 끝에 읽는다.'),
  'Shop/Log/Diary.cs': lines('namespace Shop.Log;','','/// <summary>하루 기록.</summary>','public static class Diary','{','    /// <summary>한 줄 적는다.</summary>','    public static void Write(string text) => System.Console.WriteLine(text);','}','','/// <summary>돈 계산.</summary>','public static class Money','{','    /// <summary>십 원 자리에서 자른다.</summary>','    public static int Rounded(this int money) => money / 10 * 10;','}'),
};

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

module.exports = {godot, csharp, lines, shop, state};
