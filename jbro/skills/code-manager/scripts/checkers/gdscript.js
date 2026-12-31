'use strict';

// @file gdscript.js: 고도 스크립트에서 밖에서 쓰는 클래스, 신호, 변수, 함수를 찾는다
const {linesOf,pairsOf,mustClose,holdPlace,cutAt}=require('./shared');

const NAME='[\\p{L}_][\\p{L}\\p{N}_]*',IS_DECLARED=new RegExp(`^(static\\s+)?(class_name|signal|const|enum|var|func|class)\\b\\s*(${NAME})?`,'u');
const KINDS={class_name:['class'],class:['class'],signal:['event'],const:['var'],var:['var'],enum:['var','class'],func:['func']};
// 선언 없이 클래스 바로 안에 적을 수 있는 것. 문자열만 있는 줄은 설명이다.
const IS_PLAIN=/^(?:extends\b|pass$|\u0002)/;

// @func find: 파일 하나의 선언을 모두 찾는다. 해석하지 못하면 오류를 낸다
function find(read){
  mustClose(read,one=>{const open=/^(?:"""|''')/.test(one)?one.slice(0,3):one[0];return one.length>=open.length*2&&one.endsWith(open);});
  pairsOf(read.code);
  const code=holdPlace(read.code,read.strings),lineOf=linesOf(read.code),items=[],scopes=[{indent:0,owner:[]}];
  let body=-1;
  // 문장 하나. 같은 줄에서 뒤따르는 문장까지 함수의 내용이면 true다.
  const sentence=(given,at,indent)=>{
    let words=given;
    // @export_range(0, 10) 같은 표시는 뗀다. 표시만 있는 줄도 있다.
    for(let hit;(hit=words.match(/^\s*@[\w]+\s*/));){
      let end=hit[0].length;
      if(words[end]==='('&&!/\s$/.test(hit[0]))end+=pairsOf(words.slice(end)).get(0)+1;
      words=words.slice(end);
    }
    const start=at+given.length-words.trimStart().length;
    words=words.trim();
    if(!words)return false;
    const line=lineOf(start),owner=scopes.at(-1).owner,hit=words.match(IS_DECLARED);
    if(!hit){if(!IS_PLAIN.test(words))throw Error(`${line}번째 줄은 클래스 바로 안에 올 수 없다: ${words.split('\n')[0].slice(0,40)}`);return false;}
    const [,,kind,name]=hit,isOpen=![...owner,name||'_'].some(one=>one.startsWith('_'));
    if(!name&&kind!=='enum')throw Error(`${line}번째 줄에 이름이 없다`);
    if(name)items.push({kinds:KINDS[kind],name,owner:owner.join('.'),line,needs:isOpen&&!(kind==='func'&&name.startsWith('test_'))});
    // 이름 없는 enum의 값은 그냥 상수다.
    else for(const one of words.slice(words.indexOf('{')+1).matchAll(new RegExp(`(?:^|,)\\s*(${NAME})`,'gu')))items.push({kinds:['var'],name:one[1],owner:owner.join('.'),line,needs:false});
    if(kind==='class'){
      const colon=words.indexOf(':');
      if(colon<0)throw Error(`${line}번째 줄의 끝에 콜론이 없다`);
      const rest=words.slice(colon+1);
      scopes.push({indent:null,above:indent,owner:[...owner,name]});
      if(rest.trim())return sentence(rest,start+colon+1,indent);
    }
    else if(kind==='func'){
      if(!words.includes('('))throw Error(`${line}번째 줄의 함수에 괄호가 없다`);
      body=indent;
      return true;
    }
    else if(kind==='var')body=indent;
    return false;
  };
  let depth=0,from=0;
  for(let i=0;i<=code.length;i++){
    const sign=code[i]??'\n';
    if('([{'.includes(sign))depth++;
    else if(')]}'.includes(sign))depth--;
    if(sign!=='\n'||depth||/\\[ \t\r]*$/.test(code.slice(Math.max(0,i-9),i)))continue;
    const row=code.slice(from,i).replace(/\\(?=\s*\n)/g,' '),at=from;
    from=i+1;
    if(!row.trim())continue;
    const indent=row.match(/^[ \t]*/)[0].replace(/\t/g,'    ').length;
    // 함수의 내용이나 변수의 set, get
    if(body>=0&&indent>body)continue;
    body=-1;
    while(scopes.length>1&&indent<=scopes.at(-1).above)scopes.pop();
    const now=scopes.at(-1);
    now.indent??=indent;
    if(indent!==now.indent)throw Error(`${lineOf(at)}번째 줄의 들여쓰기가 맞지 않는다`);
    const count=scopes.length;
    for(const {text:one,at:gap} of cutAt(row,(all,k)=>all[k]===';'))if(sentence(one,at+gap,indent))break;
    // `class A: var a = 1`처럼 한 줄에 다 적은 클래스는 여기서 끝난다.
    if(scopes.length>count&&!/:\s*$/.test(row))scopes.length=count;
  }
  return {items};
}

module.exports={find};
