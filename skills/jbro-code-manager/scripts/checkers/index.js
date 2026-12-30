'use strict';

// @file index.js: 언어마다 있는 검사기를 고른다. 검사기는 밖에서 쓰는 선언에 헤더가 빠졌는지만 본다
// @var CHECKERS: 언어 이름마다 검사기를 불러오는 함수. 쓸 때만 불러온다
const CHECKERS={
  gdscript:()=>require('./gdscript'),
  csharp:()=>require('./csharp'),
  cpp:()=>require('./cpp'),
  python:()=>require('./python'),
  javascript:()=>require('./script'),
  typescript:()=>require('./script'),
};

// @func checkerOf: 그 언어의 검사기. 아직 없으면 null이다
// 검사기의 find(read)는 {items, skipped}를 돌려준다. item은 종류(kinds), 이름, 바깥 클래스(owner), 줄, 헤더가 꼭 있어야 하는지(needs)다.
// 클래스 헤더의 @param으로 적어도 되는 것은 isParam이다. 안 읽은 곳은 skipped에 줄과 이유로 적는다. 해석하지 못하면 오류를 낸다.
const checkerOf=id=>Object.hasOwn(CHECKERS,id)?CHECKERS[id]():null;

module.exports={checkerOf,CHECKERS};
