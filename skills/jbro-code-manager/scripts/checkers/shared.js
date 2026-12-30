'use strict';

// @file shared.js: 검사기가 같이 쓰는 괄호와 줄 다루기

const PAIR={')':'(',']':'[','}':'{'};

// @func linesOf: 글자 자리를 1부터 세는 줄 번호로 바꾸는 함수를 만든다
function linesOf(text){
  const starts=[0];
  for(let at=text.indexOf('\n');at>=0;at=text.indexOf('\n',at+1))starts.push(at+1);
  return at=>{let low=0,high=starts.length;while(high-low>1){const mid=(low+high)>>1;if(starts[mid]<=at)low=mid;else high=mid;}return low+1;};
}

// @func pairsOf: 여는 괄호의 자리마다 닫는 괄호의 자리를 적는다. 짝이 안 맞으면 멈춘다
function pairsOf(code){
  const pairs=new Map(),open=[],lineOf=linesOf(code);
  for(let i=0;i<code.length;i++){
    const sign=code[i];
    if(sign==='('||sign==='['||sign==='{')open.push(i);
    else if(PAIR[sign]){
      const from=open.pop();
      if(from===undefined||code[from]!==PAIR[sign])throw Error(`${lineOf(i)}번째 줄의 ${sign}와 짝이 맞는 괄호가 없다`);
      pairs.set(from,i);
    }
  }
  if(open.length)throw Error(`${lineOf(open.at(-1))}번째 줄의 ${code[open.at(-1)]}가 닫히지 않았다`);
  return pairs;
}

// @func cutAt: 괄호 밖에 있는 기호에서 글을 나눠 {text, at} 목록으로 돌려준다
// @param isCut: 그 자리에서 나눌지 정하는 함수
function cutAt(text,isCut){
  const found=[];
  let depth=0,from=0;
  for(let i=0;i<text.length;i++){
    if('([{'.includes(text[i]))depth++;
    else if(')]}'.includes(text[i]))depth--;
    else if(!depth&&isCut(text,i)){found.push({text:text.slice(from,i),at:from});from=i+1;}
  }
  found.push({text:text.slice(from),at:from});
  return found;
}

module.exports={linesOf,pairsOf,cutAt};
