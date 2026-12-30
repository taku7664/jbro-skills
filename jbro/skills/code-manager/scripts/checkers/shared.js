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

// @func mustClose: 닫히지 않은 문자열이나 주석이 있으면 멈춘다
// @param isClosed: 문자열 조각 하나가 제대로 끝났는지 보는 함수
function mustClose({text,strings,comments},isClosed){
  const stop=(at,what)=>{throw Error(`${linesOf(text)(at)}번째 줄의 ${what} 닫히지 않았다`);};
  for(const {from,to} of strings)if(!isClosed(text.slice(from,to)))stop(from,'문자열이');
  for(const {from,to,mark} of comments)if(mark[1]&&(to-from<mark[0].length+mark[1].length||!text.startsWith(mark[1],to-mark[1].length)))stop(from,'주석이');
}

// @func holdPlace: 지운 문자열 자리를 빈칸 대신 표시로 채운다. 문자열로 끝난 줄과 값이 없는 줄을 구분한다. 문자열 안의 줄바꿈은 줄의 끝이 아니다
function holdPlace(code,strings){
  let held='',at=0;
  for(const {from,to} of strings){held+=code.slice(at,from)+code.slice(from,to).replace(/\n/g,'\u0001').replace(/[^\u0001]/g,'\u0002');at=to;}
  return held+code.slice(at);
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

// @func readBranches: #if는 첫 갈래만 남긴다. 두 갈래를 다 읽으면 괄호 짝이 안 맞는다. #if 0이면 다음 갈래를 읽는다
// @param text: 주석까지 있는 원래 글. 여러 줄 매크로의 줄 끝 \가 주석 안에 있을 수 있다
function readBranches(code,text=code){
  const stack=[],skipped=[],rows=code.split('\n'),raw=text.split('\n');
  let isGoing=false;
  const left=rows.map((row,at)=>{
    const isRest=isGoing,hit=!isRest&&row.match(/^\s*#\s*(\w+)/);
    isGoing=!!(isRest||hit)&&/\\\s*$/.test(raw[at]);
    if(hit){
      const last=stack.at(-1),isDead=/^\s*#\s*(?:el)?if\s+(?:false|0)\s*$/.test(row);
      if(/^if/.test(hit[1]))stack.push({isOff:isDead,isDone:!isDead});
      else if(/^el/.test(hit[1])&&last){
        // 처음부터 안 읽는 바깥 갈래 안이면 따로 알리지 않는다.
        if(last.isDone&&!last.isOff&&!stack.slice(0,-1).some(one=>one.isOff))skipped.push({line:at+1,why:`#${hit[1]} 갈래`});
        last.isOff=last.isDone||isDead;
        last.isDone||=!isDead;
      }
      else if(hit[1]==='endif')stack.pop();
    }
    return isRest||hit||stack.some(one=>one.isOff)?' '.repeat(row.length):row;
  });
  return {code:left.join('\n'),skipped};
}

module.exports={linesOf,pairsOf,mustClose,holdPlace,cutAt,readBranches};
