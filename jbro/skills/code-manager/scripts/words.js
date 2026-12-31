'use strict';

// @file words.js: 주석에 적힌 글을 다루는 작은 도구
const path=require('node:path').posix;

// @func nameOf: 확장자를 뺀 파일 이름
const nameOf=file=>path.basename(file).replace(/\.[^.]+$/,'');
// @func squeeze: 줄바꿈과 겹친 빈칸을 한 칸으로 줄인다
const squeeze=text=>text.split(/\s+/).filter(Boolean).join(' ');
// @func bare: 이름에서 `<T>`나 `(값)`, `[]`를 떼고 `::`를 `.`으로 바꾼다. 연산자 이름은 그대로 둔다
const bare=name=>/\boperator\b/.test(name)?name.replace(/\s+/g,'').replace(/\boperator(?=\w)/,'operator '):name.replace(/<.*>|\(.*\)|\[\]/g,'').replace(/::/g,'.').trim();
// @func last: 점으로 이은 이름의 마지막 부분
const last=name=>bare(name).split('.').at(-1);

// @func parts: 설명을 글, 다른 이름, 코드 조각으로 나눈다. `[이름]`은 다른 이름이고 백틱 안은 코드다
function parts(text){
  const found=[];
  let at=0;
  for(const hit of text.matchAll(/`([^`]+)`|\[([\p{L}_][\p{L}\p{N}_]*(?:(?:::|[./-])[\p{L}\p{N}_]+)*)\](?!\()/gu)){
    if(hit.index>at)found.push({text:text.slice(at,hit.index)});
    found.push(hit[1]!==undefined?{code:hit[1]}:{ref:hit[2],as:hit[0]});
    at=hit.index+hit[0].length;
  }
  if(at<text.length)found.push({text:text.slice(at)});
  return found;
}

// @func plain: 나눠 둔 설명을 글자만 이어 붙인다
const plain=pieces=>pieces.map(one=>one.text??one.code??one.ref).join('');

// @func avoidsOf: `하지 않는 일:`로 시작하는 문단을 떼어 [나머지, 하지 않는 일]로 돌려준다. 빈 줄에서 끝난다
function avoidsOf(text){
  const AVOIDS=/(^|\n)[ \t]*(?:하지 않는 일|Does not):[ \t]*([\s\S]*?)(?=\n[ \t]*\n|$)/,found=text.match(AVOIDS);
  return found?[text.replace(AVOIDS,(all,before)=>before),squeeze(found[2])]:[text,''];
}

module.exports={nameOf,squeeze,bare,last,parts,plain,avoidsOf};
