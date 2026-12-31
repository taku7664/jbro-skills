# @file shops.py: 시험에 쓰는 지어낸 책방. 같은 구조를 고도와 C#으로, 그리고 파이썬과 자바스크립트를 섞어 적었다

# @var GODOT: 고도로 적은 책방
GODOT = {
    "code-manager.json": '{"title":"동네 책방","roots":["game"],"flows":"GUIDE.md#흐름"}',
    "GUIDE.md": """# 안내
## 흐름
### 책을 사면
1. `Till`: 값을 받는다
2. `Diary`: 적는다
## 다음
### 흐름이 아니다
1. `Nobody`: 읽지 않는다
""",
    "game/screen/_module.md": """@module 화면: 진열대를 보여 준다
하지 않는 일: 값을 계산하지 않는다

누른 것을 아래에 알린다. [Till]을 본다.

@uses pay, stock
""",
    "game/pay/_module.md": """@module 결제: 값을 받는다
하지 않는 일: 화면을 모른다

거스름돈까지 센다.

@area 사기
@uses stock, log
@group 계산대: Till
""",
    "game/stock/_module.md": """@module 재고: 책을 안다
하지 않는 일: 누가 사는지 모른다

책 정보는 여기에만 있다.

@area 창고
""",
    "game/log/_module.md": """@module 기록: 있었던 일을 남긴다
하지 않는 일: 나머지 모듈을 모른다

하루 끝에 읽는다.
""",
    "game/screen/shelf_view.gd": """# @class ShelfView: 진열대 화면
class_name ShelfView
extends Control

@onready var _till: Till = $Till
var _book: Book


func _ready() -> void:
	_till.pay(_book, 3)
""",
    "game/pay/till.gd": """# @class Till: 값 받기
#
# 책 한 권씩 받는다.
class_name Till
extends Node

# @event paid: 다 냈다
signal paid(change: int)

# @var total: 지금까지 받은 돈
var total := 0


# @func pay: 책값을 받고 [paid]로 알린다
# @param given: 낸 돈
func pay(book: Book, given: int) -> void:
	total += book.price
	Diary.write("</script><b>")
	paid.emit(given - book.price)


func _count() -> int:
	return total
""",
    "game/stock/book.gd": """# @class Book: 책 한 권
class_name Book
extends Resource

# @var price: 값(원)
@export var price := 0
""",
    "game/log/diary.gd": """# @class Diary: 하루 기록
class_name Diary
extends RefCounted


# @func write: 한 줄 적는다
static func write(text: String) -> void:
	print(text) # 끝
""",
}

# @var CSHARP: C#으로 적은 책방
CSHARP = {
    "code-manager.json": '{"title":"동네 책방","roots":["Shop"]}',
    "Shop/Screen/_module.md": """@module 화면: 진열대를 보여 준다
하지 않는 일: 값을 계산하지 않는다

누른 것을 아래에 알린다. [Till]을 본다.

@uses Pay, Stock
""",
    "Shop/Pay/_module.md": """@module 결제: 값을 받는다
하지 않는 일: 화면을 모른다

거스름돈까지 센다.

@area 사기
@uses Stock, Log
@group 계산대: Till
""",
    "Shop/Stock/_module.md": """@module 재고: 책을 안다
하지 않는 일: 누가 사는지 모른다

책 정보는 여기에만 있다.

@area 창고
""",
    "Shop/Log/_module.md": """@module 기록: 있었던 일을 남긴다
하지 않는 일: 나머지 모듈을 모른다

하루 끝에 읽는다.
""",
    "Shop/Screen/ShelfView.cs": """using UnityEngine;
using Shop.Pay;
using Shop.Stock;

namespace Shop.Screen
{
    /// @class ShelfView: 진열대 화면
    public class ShelfView : MonoBehaviour
    {
        [SerializeField] private RectTransform _row, _next;
        private readonly Shelf<Book> _shelf = new();

        private void Awake() => new Till().Pay(_shelf.Take(), 3);
    }
}
""",
    "Shop/Pay/Till.cs": """using Shop.Log;
using Shop.Stock;

namespace Shop.Pay;

// @class Till: 값 받기
public sealed partial class Till
{
    // @func Pay: 책값을 받는다. 모자라면 음수다
    // @param given: 낸 돈
    public int Pay(Book book, int given)
    {
#if TRIAL
        if (given < 0) {
#else
        if (given < 1) {
#endif
            return -1; }
        Diary.Write($"{book.Title} {(given > 1 ? $"{given}원" : "}")} {{");
        return given - book.Price;
    }
}
""",
    "Shop/Pay/Till.Count.cs": """namespace Shop.Pay;

// @class Till
public sealed partial class Till
{
    // @var Total: 지금까지 받은 돈
    public int Total { get; private set; }
}
""",
    "Shop/Stock/Shelf.cs": '''namespace Shop.Stock;

// @class Book: 책 한 권
// @param Title: 제목
// @param Price: 값(원)
public record Book(string Title, int Price);

// @class Shelf<T>: 책이 놓인 칸
public class Shelf<T> where T : class
{
    // @var Room: 칸 수
    public const int Room = 12;
    private readonly T[] _all = new T[Room];

    public Shelf() { }

    // @func Take: 하나 꺼낸다
    public T Take() => _all[0];

    public override string ToString() => """
        class Fake { "
        """;
}
''',
    "Shop/Log/Diary.cs": """namespace Shop.Log;

// @class Diary: 하루 기록
public static class Diary
{
    // @func Write: 한 줄 적는다
    public static void Write(string text) => System.Console.WriteLine(text);
}
""",
}

# @var MIXED: 화면은 자바스크립트, 나머지는 파이썬이고 고도 파일도 하나 있는 책방
MIXED = {
    "code-manager.json": '{"title":"동네 책방","roots":["src"]}',
    "src/screen/_module.md": """@module 화면: 진열대를 보여 준다
하지 않는 일: 값을 계산하지 않는다

누른 것을 아래에 알린다. [Till]을 본다.

@uses pay, stock
""",
    "src/pay/_module.md": """@module 결제: 값을 받는다
하지 않는 일: 화면을 모른다

거스름돈까지 센다.

@area 사기
@uses stock, log
@group 계산대: Till, till.py
""",
    "src/stock/_module.md": """@module 재고: 책을 안다
하지 않는 일: 누가 사는지 모른다

책 정보는 여기에만 있다.

@area 창고
""",
    "src/log/_module.md": """@module 기록: 있었던 일을 남긴다
하지 않는 일: 나머지 모듈을 모른다

하루 끝에 읽는다.
""",
    "src/screen/shelf_view.js": """// @file shelf_view.js: 진열대 화면
const {pay} = require('../pay/till.py');
const Book = require('../stock/book.py');

// @func draw: 책을 늘어놓는다
function draw(row) {
  return pay(new Book(row));
}

module.exports = {draw};
""",
    "src/pay/till.py": """# @file till.py: 값 받기
#
# [Till] 하나를 여럿이 같이 쓴다.
from stock.book import Book
from log import diary


# @class Till: 계산대
class Till:
    # @var total: 지금까지 받은 돈
    total = 0

    # @func pay: 책값을 받는다
    def pay(self, book: Book, given):
        self.total += book.price
        diary.write("</script><b>")
        return given - book.price


# @func pay: 계산대를 열고 값을 받는다
def pay(book):
    return Till().pay(book, 0)
""",
    "src/stock/book.py": """# @class Book: 책 한 권
class Book:
    # @var price: 값(원)
    price = 0

    def _count(self):
        return 1
""",
    "src/log/diary.py": """# @file diary.py: 하루 기록


# @func write: 한 줄 적는다
def write(text):
    print(text)  # 끝
""",
    "src/log/page.gd": """# @class Page: 공책 한 장
class_name Page
extends RefCounted
""",
}

# @var PYTHON_SHOP: 파이썬의 여러 문법을 담은 가게
PYTHON_SHOP = {
    "code-manager.json": '{"roots":["src"]}',
    "src/_module.md": """@module 가게: 판다
하지 않는 일: 만들지 않는다
""",
    "src/till.py": '''# @file till.py: 값 받기
import enum


# @var WIDE: 너비
WIDE = 1


# @class Till: 계산대
class Till:
    # @var room: 칸 수
    room = 3

    def __init__(self):
        # @var total: 받은 돈
        self.total = 0
        self._book = None
        book = 1

    # @func pay: 값을 받는다
    @staticmethod
    def pay(book,
            given=(1, 2)):
        def inner():
            return book
        return inner()

    # @func change: 거스름돈
    @property
    def change(self):
        return 0

    @change.setter
    def change(self, given):
        self.total = given

    # @class Row: 한 줄
    class Row:
        """설명 문자열만 있다."""


# @class Color: 색
class Color(enum.Enum):
    RED = 1


class _Hidden:
    total = 0

    def pay(self):
        pass


# @func make: 만든다
async def make():
    return Till()


if __name__ == "__main__":
    result = make()
''',
}

# @var SCRIPT_SHOP: 자바스크립트와 타입스크립트의 여러 문법을 담은 가게
SCRIPT_SHOP = {
    "code-manager.json": '{"roots":["src"]}',
    "src/_module.md": """@module 가게: 판다
하지 않는 일: 만들지 않는다
""",
    "src/till.ts": """// @file till.ts: 값 받기
import {Book} from './book';

// @var WIDE: 너비
export const WIDE = 1,
  // @var DEEP: 깊이
  DEEP = 2;

// @class Row: 한 줄
export interface Row {
  // @var id: 번호
  id: string
  // @func show: 보여 준다
  show(): { a: number }
}

// @class Way: 방향
export type Way = 'left' | 'right'

// @class Till: 계산대
@Shown({ a: 1 })
export class Till<T extends { a: number }> extends Desk<T> implements Row {
  // @var id: 번호
  id = 'a'
  // @var total: 받은 돈
  readonly total: Map<string, number> = new Map<string, number>()
  private book?: Book
  #count = 0

  // @var name: 이름
  constructor(public name: string, private size = 1) { super(); }

  // @func pay: 받는다
  async pay(book: Book, given = { a: 1 }): Promise<{ left: number }> {
    const inner = () => given;
    return { left: 0 };
  }

  // @var left: 남은 돈
  get left(): number { return 0; }

  override close() {}
}

// @func make: 만든다
export default function make() {}

function inner() {}

// @func late: 나중에
const late = async () => {};

export { late as later };
""",
    "src/view.tsx": """// @file view.tsx: 화면
// @func View: 화면
export function View({ a }: Props) {
  return <p title='a>b'>don't {a > 1 ? <b>it's</b> : <i/>} do {`it's ${a}`}</p>;
}

// @var pick: 고르기
export const pick = <T,>(one: T) => one;
""",
    "src/old.js": """// @file old.js: 예전 방식
// @func add: 더한다
function add() {}

module.exports = {
  add,
  // @func sub: 뺀다
  sub(a) { return a; },
  // @var ONE: 하나
  ONE: 1,
};
// @func more: 더
exports.more = function () {};
""",
}

# @var GODOT_SHOP: 고도의 여러 문법을 담은 가게
GODOT_SHOP = {
    "code-manager.json": '{"roots":["game"]}',
    "game/_module.md": """@module 가게: 판다
하지 않는 일: 만들지 않는다
""",
    "game/till.gd": """@tool
## @class Till: 계산대
class_name Till
extends Node

## @event paid: 다 냈다
signal paid(change: int)

## @var State: 상태
enum State { OPEN, CLOSED = 3 }
enum { LEFT, RIGHT }

## @var WIDE: 너비
const WIDE := 3; const _DEEP = 2

## @var room: 칸 수
@export_range(0, 10) var room: int = 3:
	set(given):
		room = given

## @var bag: 가방
@export
var bag := {
	"a": 1,
}
var _count = 0

func _ready() -> void:
	pass

## @func pay: 받는다
@rpc("any_peer") static func pay(book: Book,
		given := func(): return 1) -> int:
	var left = 1
	return left

## @func shut: 닫는다
func shut(): room = 0; bag = {}

## @class Row: 한 줄
class Row extends RefCounted:
	## @var id: 번호
	var id = 0

	func _init(): pass

	## @func show: 보여 준다
	func show():
		pass
""",
}

# @var CSHARP_SHOP: C#의 여러 문법을 담은 가게
CSHARP_SHOP = {
    "code-manager.json": '{"roots":["Shop"]}',
    "Shop/_module.md": """@module 가게: 판다
하지 않는 일: 만들지 않는다
""",
    "Shop/Till.cs": '''using System;
namespace Shop
{
    /// @class Way: 방향
    public enum Way { Left, Right }

    /// @class Paid: 냈을 때 부르는 모양
    public delegate void Paid(int change);

    /// @class IRow: 한 줄
    internal interface IRow
    {
        /// @var Id: 번호
        int Id { get; }
        /// @func Show: 보여 준다
        void Show();
    }

    /// @class Till: 계산대
    [Serializable]
    public abstract class Till<T> : Desk, IRow where T : class
    {
        /// @var Room: 칸 수
        public const int Room = 1,
            /// @var Deep: 깊이
            Deep = 2;
        private int _count;
        int _left;
        /// @event Changed: 바뀌면 부른다
        public event Action<int, string> Changed;
        /// @var Id: 번호
        public int Id { get; private set; } = 3;
        /// @var Name: 이름
        protected string Name => $"{(Room > 1 ? "}" : "{")}";

        public Till() { }
        ~Till() { }
        public override string ToString() => @"""{";
        void IRow.Show() { }
        public static bool operator ==(Till<T> a, Till<T> b) => true;
        public int this[int at] => at;

        /// @func Pay: 받는다
        public Dictionary<string, List<int>> Pay<U>(U book, int given = 1) where U : T
        {
            int Inner() => 1;
            return null;
        }

        /// @class Row: 안쪽 줄
        protected struct Row
        {
            /// @var Size: 크기
            public (int, int) Size;
        }
        class Hidden { public int Shown; }
    }
}
''',
    "Shop/Till.More.cs": """namespace Shop;
// @class Till
partial class Till<T>
{
    // @func Shut: 닫는다
    public void Shut() { }
}

// @class Book: 책
// @param Title: 제목
// @param Price: 값
public record Book(string Title, [property: Old] int Price = 1);
""",
}

# @var CPP_SHOP: C++의 여러 문법을 담은 가게
CPP_SHOP = {
    "code-manager.json": '{"roots":["src"]}',
    "src/_module.md": """@module 가게: 판다
하지 않는 일: 만들지 않는다
""",
    "src/till.h": r"""/// @file till.h: 계산대와 줄
#pragma once
#include "book.h"
#define SHOP_API(type) \
  /* 내보낸다 \
   */ type

namespace shop {

/// @class Way: 방향
enum class Way : int { Left, Right = 1'000 };

/// @class Point: 자리
typedef struct {
  /// @var x: 가로
  int /* 가로 */ x;
} Point, *PointPtr;

/// @class Row<T>: 한 줄
template <typename T, int N = (3 > 2)>
class SHOP_EXPORT Row final : public Base<T>, private Other {
 public:
  /// @var size: 크기
  static constexpr int size = N < 2 ? 1 : 2;
  /// @func at: 하나 꺼낸다
  const T& at(int i) const noexcept { return all_[i]; }
 private:
  T all_[N];
};

/// @class Till: 계산대
class Till abstract : public Desk {
  int count_ = 0;
  void add();
public:
  explicit Till(int room) : room{room}, count_(1) { add(); }
  ~Till() override;
  Till& operator=(const Till&) = delete;
  bool operator==(const Till& a) const { return room == a.room; }
  explicit operator bool() const;
  void draw() const override;
  friend void peek(Till&);

  /// @var room: 칸 수
  int room;
  /// @var done: 끝나면 부른다
  void (*done)(int change) = nullptr;
  /// @var left: 왼쪽
  std::map<std::string, std::vector<int>> left,
      /// @var right: 오른쪽
      right;
  /// @func pay: 받는다
  [[nodiscard]] virtual auto pay(const Book& book, int given = 1) -> std::vector<int> = 0;
  /// @func shut: 닫는다
  template <class F> SHOP_API(void) shut(F&& f);
protected:
  /// @func open: 연다
  static void open() {}
};

/// @var limit: 한도
extern const char* limit;
/// @func sell: 판다
inline int sell(int n) { struct Local { int no; }; return n; }

namespace detail { void inner(); }
namespace { int secret; }
class Later;
}  // namespace shop
""",
    "src/till.cpp": """// @file till.cpp: 계산대 구현
#include "till.h"

namespace shop {
static int helper(int a) { return a < 3 ? 1 : 2; }
void Till::add() { count_++; }
const char* limit = R"x(class Fake { "})x";
}
""",
}
