# @file samples.py: 언어 여덟 개로 적은 짧은 예제와, 거기서 읽혀야 할 헤더를 손으로 적은 정답표. 읽는 코드를 보고 고치지 않는다

# @var SAMPLES: 파일 이름마다 (예제, 정답). 정답 한 줄은 `종류|주인|이름|설명`이다
SAMPLES = {
    "cart.py": ('''# @file cart.py: 장바구니를 만든다
NOTE = "@func fake: 가짜"
LONG = """
# @func fake: 가짜
"""


# @class Cart: 담은 물건을 센다
# 하지 않는 일: 값을 치르지 않는다. [Till]이 한다.
class Cart:
    # @var limit: 담을 수 있는 개수
    limit = 10

    # @class Item: 한 칸
    class Item:
        # @var count: 개수
        count = 0

    # @func add: 물건을 하나 더한다.
    # 이미 있으면 개수만 늘린다.
    # @param count: 더할 개수. 0이면 아무것도 안 한다
    def add(self, item, count):
        # 그냥 주석
        self.changed()


# @func make: 빈 장바구니를 만든다
def make():
    return Cart()
''', [
        "file||cart.py|장바구니를 만든다",
        "class||Cart|담은 물건을 센다",
        "var|Cart|limit|담을 수 있는 개수",
        "class||Cart.Item|한 칸",
        "var|Cart.Item|count|개수",
        "func|Cart|add|물건을 하나 더한다. 이미 있으면 개수만 늘린다.",
        "func|cart.py|make|빈 장바구니를 만든다",
    ]),
    "cart.js": ("""// @file cart.js: 장바구니를 만든다
const quote = /["'`]/g, half = 4 / 2;
const text = `// @func fake: 가짜 ${`안쪽 ${quote}`} '`;

// @class Cart: 담은 물건을 센다
class Cart {
  // @event onChange: 바뀌면 부른다
  onChange = null;
  /* @func add: 물건을 하나 더한다 */
  add(item) { return 1 / 2; }
}

// @func make: 빈 장바구니를 만든다
exports.make = () => new Cart();
const limit = 10; // @var limit: 담을 수 있는 개수
""", [
        "file||cart.js|장바구니를 만든다",
        "class||Cart|담은 물건을 센다",
        "event|Cart|onChange|바뀌면 부른다",
        "func|Cart|add|물건을 하나 더한다",
        "func|cart.js|make|빈 장바구니를 만든다",
        "var|cart.js|limit|담을 수 있는 개수",
    ]),
    "cart.ts": ("""/// @class Cart: 담은 물건을 센다
export class Cart {
  /**
   * @func add: 물건을 하나 더한다
   *
   * 두 번째 문단.
   * @param count: 개수
   */
  add(count: number): void {}
  /** @var limit: 담을 수 있는 개수 */
  limit = 10;
}
""", [
        "class||Cart|담은 물건을 센다",
        "func|Cart|add|물건을 하나 더한다 두 번째 문단.",
        "var|Cart|limit|담을 수 있는 개수",
    ]),
    "cart.cpp": ("""#include "cart.h"
// @file cart.cpp: 장바구니를 만든다
const int big = 1'000; const char* raw = R"x(
// @func fake: 가짜
)x";
const char quote = '"';
// @class Cart.Item: 한 칸
struct Cart::Item {
    int count; // @var count: 개수
};
// @class Cart: 담은 물건을 센다
class Cart {
};
// @func Cart::pay: 값을 치른다
int Cart::pay() { return 0; }
/* @func shop::total: 모두 더한다 */
int shop::total() { return 0; }
""", [
        "file||cart.cpp|장바구니를 만든다",
        "class||Cart.Item|한 칸",
        "var|Cart.Item|count|개수",
        "class||Cart|담은 물건을 센다",
        "func|Cart|pay|값을 치른다",
        "func|cart.cpp|shop::total|모두 더한다",
    ]),
    "cart.gd": ("""# @class Cart: 담은 물건을 센다
#
# 화면을 모른다.
class_name Cart
extends Node

## @event changed: 바뀌면 알린다
signal changed
# @var limit: 담을 수 있는 개수
@export var limit := 10
const COLOR := "#ffffff" # @var COLOR: 바탕색

# @class Item: 한 칸
class Item:
	# @var count: 개수
	var count := 0

# @func add: 물건을 하나 더한다
func add(item: Item) -> void:
	pass
""", [
        "class||Cart|담은 물건을 센다",
        "event|Cart|changed|바뀌면 알린다",
        "var|Cart|limit|담을 수 있는 개수",
        "var|Cart|COLOR|바탕색",
        "class||Cart.Item|한 칸",
        "var|Cart.Item|count|개수",
        "func|Cart|add|물건을 하나 더한다",
    ]),
    "Cart.cs": (r'''namespace Shop
{
    // @class Cart: 담은 물건을 센다
    public class Cart
    {
        private string path = @"C:\", more = $"{(Limit > 1 ? "// @func fake: 가짜" : "}")}";
        private string raw = @"""// @func fake: 가짜""";
        // @var Limit: 담을 수 있는 개수
        public int Limit { get; set; }

        /// @event Changed: 바뀌면 알린다
        public event System.Action Changed;

        // @func Add: 물건을 하나 더한다
        public void Add() { }
    }
}
''', [
        "class||Cart|담은 물건을 센다",
        "var|Cart|Limit|담을 수 있는 개수",
        "event|Cart|Changed|바뀌면 알린다",
        "func|Cart|Add|물건을 하나 더한다",
    ]),
    "cart.lua": ("""-- @class Cart: 담은 물건을 센다
local Cart = {}
local long = [[
-- @func fake: 가짜
]]
-- @var limit: 담을 수 있는 개수
Cart.limit = 10
--[[ @func add: 물건을 하나 더한다 ]]
function Cart:add(item)
end
-- @event changed: 바뀌면 부른다
Cart.changed = nil
-- @file cart.lua: 장바구니를 만든다
-- @func make: 빈 장바구니를 만든다
local function make() end
""", [
        "class||Cart|담은 물건을 센다",
        "var|Cart|limit|담을 수 있는 개수",
        "func|Cart|add|물건을 하나 더한다",
        "event|Cart|changed|바뀌면 부른다",
        "file||cart.lua|장바구니를 만든다",
        "func|cart.lua|make|빈 장바구니를 만든다",
    ]),
    "cart.go": ("""package shop

// @file cart.go: 장바구니를 만든다
var raw = `
// @func fake: 가짜
`

// @class Cart: 담은 물건을 센다
type Cart struct {
	// @var Limit: 담을 수 있는 개수
	Limit int
}

// @func Add: 물건을 하나 더한다
func (c *Cart) Add() {}
""", [
        "file||cart.go|장바구니를 만든다",
        "class||Cart|담은 물건을 센다",
        "var|Cart|Limit|담을 수 있는 개수",
        "func|Cart|Add|물건을 하나 더한다",
    ]),
}
# @var MARKS: 주석 기호 여섯 가지. (파일 이름, 여는 기호, 닫는 기호)이고 `@module`은 _module.md에서 따로 본다
MARKS = [("x.js", "// ", ""), ("x.cs", "/// ", ""), ("x.cpp", "/* ", " */"), ("x.py", "# ", ""), ("x.gd", "## ", ""), ("x.lua", "-- ", "")]
