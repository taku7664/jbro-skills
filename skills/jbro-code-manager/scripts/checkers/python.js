'use strict';

// @file python.js: 파이썬 파일에서 밖에서 쓰는 클래스, 함수, 변수를 찾는다
const {pairsOf,cutAt}=require('./shared');

const NAME='[\\p{L}_][\\p{L}\\p{N}_]*',DEFINED=new RegExp(`^(?:async\\s+)?(def|class)\\s+(${NAME})`,'u'),IS_NAME=new RegExp(`^${NAME}$`,'u'),OF_SELF=new RegExp(`^self\\s*\\.\\s*(${NAME})$`,'u');
const BLOCK=/^(?:async\s+(?:for|with)|if|elif|else|while|for|with|try|except|finally)\b/;
// 시험 도구가 부르는 이름
const BY_RUNNER=/^(?:test|setUp|tearDown|setup_|teardown_|asyncSetUp|asyncTearDown)/;

// 문장 앞머리의 끝인 콜론. lambda의 콜론과 := 는 아니다.
function colonOf(text){
  let depth=0,lambdas=0;
  for(let i=0;i<text.length;i++){
    if('([{'.includes(text[i]))depth++;
    else if(')]}'.includes(text[i]))depth--;
    else if(!depth&&text.startsWith('lambda',i)&&!/[\w.]/.test(text[i-1]||'')&&!/\w/.test(text[i+6]||'')){lambdas++;i+=5;}
    else if(!depth&&text[i]===':'&&text[i+1]!=='='&&!lambdas--)return i;
  }
  return -1;
}

// 값을 넣는 문장에서 값을 받는 이름. `a = b = 1`이면 둘 다다.
function targetsOf(text){
  // lambda부터는 값이다. 그 안의 =는 매개변수의 기본값이다.
  const lambda=text.search(/(?<![\w.])lambda\b/),sides=cutAt(text,(all,i)=>all[i]==='='&&all[i+1]!=='='&&!/[=!<>:]/.test(all[i-1]||'')&&(lambda<0||i<lambda));
  if(sides.length>1&&/[+\-*/%&|^@]$|<<$|>>$/.test(sides[0].text))return [];
  const names=[],add=given=>{
    const one=given.trim().replace(/^\*\s*/,'');
    if(!one)return;
    if(/^[(\[]/.test(one)&&/[)\]]$/.test(one)){const inner=one.slice(1,-1);if(pairsOf(inner))cutAt(inner,(all,i)=>all[i]===',').forEach(part=>add(part.text));}
    else names.push(one);
  };
  sides.forEach(({text:side},i)=>{
    if(!i){
      const colon=colonOf(side);
      if(colon>0){if(IS_NAME.test(side.slice(0,colon).trim())||OF_SELF.test(side.slice(0,colon).trim()))names.push(side.slice(0,colon).trim());return;}
    }
    if(i===sides.length-1)return;
    cutAt(side,(all,at)=>all[at]===',').forEach(part=>{try{add(part.text);}catch{/* (a)[b] 같은 것은 이름이 아니다 */}});
  });
  return names;
}

// @func find: 파일 하나의 선언을 모두 찾는다. 해석하지 못하면 오류를 낸다
function find({code,plain,strings,text}){
  for(const {from,to} of strings){
    const [open]=text.slice(from,to).match(/^(?:"""|'''|"|')/);
    if(to-from<open.length*2||!text.startsWith(open,to-open.length))throw Error(`${text.slice(0,from).split('\n').length}번째 줄의 문자열이 닫히지 않았다`);
  }
  pairsOf(code);
  // 문자열은 자리만 남긴다. 문자열 안의 줄바꿈은 문장의 끝이 아니다.
  const signs=code.split('');
  for(const {from,to} of strings)for(let i=from;i<to;i++)signs[i]=text[i]==='\n'?'\u0001':'\u0002';
  const listed=[...plain.matchAll(/^__all__\s*(?::[^=\n]*)?(?:\+?=|\.extend\s*\()\s*[\[(]([^\])]*)[\])]/gm)].flatMap(hit=>[...hit[1].matchAll(/["']([^"']+)["']/g)].map(one=>one[1]));
  const items=[],seen=new Set(),stack=[],levels=[0];
  let wants=null,marks=[];
  // match와 case는 변수 이름으로도 쓴다.
  const isBlock=words=>BLOCK.test(words)||/^match\b(?!\s*[=:,.)])/.test(words)&&/:\s*$/.test(words)||/^case\b/.test(words)&&!!stack.at(-1)?.isMatch;
  const put=(kinds,name,owner,line,more=true)=>{
    const key=owner.join('.')+'\0'+name;
    if(seen.has(key))return;
    seen.add(key);
    const isOpen=![...owner,name].some(one=>one.startsWith('_'))&&(owner.length||!listed.length||listed.includes(name));
    items.push({kinds,name,owner:owner.join('.'),line,needs:!!more&&!!isOpen});
  };
  const around=()=>{
    const cut=stack.findIndex(one=>one.kind==='def'),open=cut<0?stack:stack.slice(0,cut);
    return {isInFunction:cut>=0,owner:open.filter(one=>one.kind==='class').map(one=>one.name),isMain:stack.some(one=>one.kind==='main'),isEnum:open.at(-1)?.isEnum};
  };
  // 문장 하나. 콜론 뒤에 이어 쓴 문장은 그 안에 든 것으로 본다. 뒤에 들여 쓴 줄이 와야 하면 true다.
  const visit=(given,line,indent)=>{
    const words=given.trim(),{isInFunction,owner,isMain,isEnum}=around(),defined=words.match(DEFINED);
    if(!words)return false;
    if(words[0]==='@'){marks.push(words);return false;}
    if(defined||isBlock(words)){
      const colon=colonOf(words),rest=words.slice(colon+1);
      if(colon<0)throw Error(`${line}번째 줄의 끝에 콜론이 없다`);
      let entry={kind:'block',indent,isMatch:words.startsWith('match')};
      if(defined){
        const [,kind,name]=defined,isRun=kind==='def'&&BY_RUNNER.test(name);
        if(!isInFunction)put(kind==='class'?['class']:marks.some(one=>/property\b/.test(one))?['func','var']:['func'],name,owner,line,!isMain&&!isRun&&!marks.some(one=>/\boverride\b/.test(one)));
        entry={kind,name,indent,isEnum:kind==='class'&&/\((?:.*[\s,.(])?\w*(?:Enum|Flag)\s*[,)]/.test(words)};
        marks=[];
      }
      else if(/^if\s+__name__\s*==/.test(words))entry.kind='main';
      stack.push(entry);
      if(!rest.trim())return true;
      const begin=line+(words.slice(0,colon+1).match(/[\n\u0001]/g)||[]).length;
      sentences(rest,begin,indent);
      stack.splice(stack.indexOf(entry));
      return false;
    }
    marks=[];
    const typed=words.match(new RegExp(`^type\\s+(${NAME})\\s*(?:\\[|=)`,'u'));
    for(const one of typed?[typed[1]]:targetsOf(words)){
      const own=one.match(OF_SELF);
      if(isInFunction){if(own&&owner.length)put(['var','func'],own[1],owner,line);}
      else if(IS_NAME.test(one))put(['var','func','class'],one,owner,line,!isMain&&!isEnum);
    }
    return false;
  };
  const sentences=(given,line,indent)=>{
    // `def f(): a; b`의 b도 함수 안이다.
    if(DEFINED.test(given.trim())||isBlock(given.trim()))return visit(given,line,indent);
    let isOpen=false;
    for(const {text:one,at} of cutAt(given,(all,i)=>all[i]===';'))isOpen=visit(one,line+(given.slice(0,at+one.length-one.trimStart().length).match(/[\n\u0001]/g)||[]).length,indent);
    return isOpen;
  };
  const sentence=(given,line)=>{
    if(!given.replace(/\\/g,'').trim())return;
    let indent=0;
    for(const sign of given.match(/^[ \t\f]*/)[0])indent=sign==='\t'?(Math.floor(indent/8)+1)*8:sign==='\f'?0:indent+1;
    if(wants!==null){
      if(indent<=levels.at(-1))throw Error(`${wants}번째 줄 아래에 들여 쓴 내용이 없다`);
      levels.push(indent);
    }
    else if(indent>levels.at(-1))throw Error(`${line}번째 줄의 들여쓰기가 맞지 않는다`);
    while(indent<levels.at(-1))levels.pop();
    if(indent!==levels.at(-1))throw Error(`${line}번째 줄의 들여쓰기가 맞지 않는다`);
    while(stack.length&&stack.at(-1).indent>=indent)stack.pop();
    wants=sentences(given,line,indent)?line:null;
  };
  let depth=0,from=0,line=1,begin=1;
  for(let i=0;i<=signs.length;i++){
    const sign=signs[i]??'\n';
    if('([{'.includes(sign))depth++;
    else if(')]}'.includes(sign))depth--;
    if(sign==='\n'||sign==='\u0001')line++;
    if(sign!=='\n'||depth||signs[i-1]==='\\')continue;
    sentence(signs.slice(from,i).join('').replace(/\\\n/g,' \n'),begin);
    from=i+1;
    begin=line;
  }
  if(wants!==null)throw Error(`${wants}번째 줄 아래에 들여 쓴 내용이 없다`);
  return {items};
}

module.exports={find};
