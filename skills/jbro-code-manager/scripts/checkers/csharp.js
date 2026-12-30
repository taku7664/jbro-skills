'use strict';

// @file csharp.js: C# 파일에서 밖에서 쓰는 형식과 멤버를 찾는다. 컴파일하지 않고 괄호와 낱말만 본다
const {linesOf,pairsOf,mustClose,readBranches}=require('./shared');

const W='[\\p{L}_][\\p{L}\\p{N}_]*',NAME=new RegExp(W,'u');
const MODIFIER=/^(?:(?:public|private|protected|internal|static|readonly|volatile|virtual|override|abstract|sealed|extern|unsafe|new|ref|fixed)\b|(?:async|partial|required|file)\b(?!\s*[(=;,.<]))\s*/;
const TYPE=new RegExp(`^(class|struct|interface|enum|record(?:\\s+(?:class|struct))?)\\s+@?(${W})`,'u');
// 유니티가 부르는 함수
const BY_ENGINE=/^(?:Awake|Start|Reset|(?:Late|Fixed)?Update|On(?:Enable|Disable|Destroy|GUI|Validate|DrawGizmos(?:Selected)?|Application(?:Quit|Pause|Focus)|(?:Trigger|Collision)(?:Enter|Exit|Stay)(?:2D)?))$/;

// @func find: 파일 하나의 선언을 모두 찾는다. 해석하지 못하면 오류를 낸다
function find(read){
  mustClose(read,one=>/["'{]$/.test(one)&&one!=='"');
  const {code,skipped}=readBranches(read.code),pairs=pairsOf(code),lineOf=linesOf(code),items=[],isUnity=/\busing\s+Unity(?:Engine|Editor)\b/.test(code);
  const close=at=>pairs.get(at)+1;
  const skip=at=>{while(at<code.length&&/\s/.test(code[at]))at++;return at;};
  const semicolon=at=>{for(let i=at;i<code.length;i++){if(pairs.has(i))i=pairs.get(i);else if(code[i]===';')return i+1;}return code.length;};
  // <부터 짝이 맞는 >까지. 형에 올 수 없는 글자가 나오면 크기 비교로 보고 그 자리를 돌려준다.
  const angles=at=>{
    let depth=0;
    for(let i=at;i<code.length;i++){
      if(code[i]==='<')depth++;
      else if(code[i]==='>'){if(--depth===0)return i+1;}
      else if(code[i]==='('||code[i]==='[')i=pairs.get(i);
      else if(!/[\p{L}\p{N}_@,.?:*\s]/u.test(code[i]))return at;
    }
    return at;
  };
  // List<Dictionary<int, string>>[]?처럼 끝까지가 형 하나인 곳
  const typeEnd=at=>{
    const start=at;
    for(;;){
      at=skip(at);
      if(code[at]==='('){at=close(at);break;}
      const word=code.slice(at,at+200).match(new RegExp(`^@?${W}`,'u'));
      if(!word)return start;
      at+=word[0].length;
      if(code[skip(at)]==='<')at=angles(skip(at));
      const next=skip(at);
      if(code[next]==='.')at=next+1;
      else if(code.startsWith('::',next))at=next+2;
      else break;
    }
    for(;;){
      const next=skip(at);
      if(code[next]==='?'||code[next]==='*')at=next+1;
      else if(code[next]==='['&&/^[\s,]*$/.test(code.slice(next+1,pairs.get(next))))at=close(next);
      else return at;
    }
  };
  // 괄호와 형식 매개변수 밖에 있는 쉼표에서 나눈다.
  const commas=(from,to)=>{
    const found=[];
    let start=from;
    for(let i=from;i<=to;i++){
      if(i===to||code[i]===','){if(code.slice(start,i).trim())found.push([skip(start),i]);start=i+1;}
      else if(pairs.has(i))i=pairs.get(i);
      else if(code[i]==='<'){const end=angles(i);if(end>i)i=end-1;}
    }
    return found;
  };
  const put=(kinds,name,owner,at,needs)=>items.push({kinds,name,owner:owner.path,line:lineOf(at),needs:needs&&owner.isOpen});

  // 선언 하나를 읽고 끝나는 자리를 돌려준다.
  const declaration=(at,end,owner)=>{
    while(code[at]==='[')at=skip(close(at));
    const modifiers=new Set();
    for(let hit;(hit=code.slice(at,at+40).match(MODIFIER));at=skip(at+hit[0].length))modifiers.add(hit[0].trim());
    const has=word=>modifiers.has(word),isTold=['public','protected','internal'].some(has);
    // 따로 안 적으면 클래스의 멤버는 비공개, 인터페이스의 멤버와 이름공간의 형식은 공개다.
    const isOpen=!has('file')&&(isTold||!has('private')&&owner.isShared);
    const type=code.slice(at,at+300).match(TYPE);
    if(type&&!/^record\s*\(/.test(code.slice(at,at+40))){
      const kind=type[1].split(/\s/)[0],name=type[2];
      let here=at+type[0].length,params=null;
      if(code[skip(here)]==='<')here=angles(skip(here));
      if(code[skip(here)]==='('){params=skip(here);here=close(params);}
      let body=here;
      while(body<end&&code[body]!=='{'&&code[body]!==';')body=pairs.has(body)?close(body):body+1;
      put(kind==='enum'?['class','var']:['class'],name,owner,at+type[0].length-1,isOpen);
      const inner={path:owner.path?`${owner.path}.${name}`:name,name,isOpen:owner.isOpen&&isOpen,isShared:kind==='interface',hasBase:/^\s*:/.test(code.slice(here,body))};
      // record의 괄호 안에 적은 것은 공개 변수다.
      if(kind==='record'&&params!==null)for(const [from,to] of commas(params+1,pairs.get(params))){
        const hit=code.slice(from,to).replace(/=[^=>][^]*$/,one=>' '.repeat(one.length)).match(new RegExp(`@?(${W})\\s*$`,'u'));
        if(hit){put(['var'],hit[1],inner,from+hit.index,true);items.at(-1).isParam=true;}
      }
      if(code[body]!=='{')return body+1;
      if(kind!=='enum')inside(inner,body+1,pairs.get(body));
      const next=skip(close(body));
      return code[next]===';'?next+1:close(body);
    }
    if(/^delegate\b(?!\s*[*(])/.test(code.slice(at,at+40))){
      const back=skip(typeEnd(at+8)),name=code.slice(back,back+200).match(NAME);
      if(name)put(['class','event'],name[0],owner,back+name.index,isOpen);
      return semicolon(at);
    }
    // 연산자는 이름이 기호라서 헤더를 달지 않아도 된다.
    const operator=code.slice(at,at+400).match(/^[^;{}()=]*?\boperator\b\s*(?:checked\s+)?(?:[^\s\w(]+|\w[^(]*|\(\s*\))\s*(?=\()/);
    let stop=operator?at+operator[0].length:at;
    for(;stop<end;stop++){
      const sign=code[stop];
      if(sign==='('||sign==='['){stop=pairs.get(stop);continue;}
      if(sign===';'||sign==='{'||sign==='='&&code[stop+1]!=='=')break;
    }
    if(stop>=end)throw Error(`${lineOf(at)}번째 줄의 선언이 끝나지 않았다`);
    const isArrow=code.startsWith('=>',stop);
    let to=code[stop]==='{'?close(stop):semicolon(stop);
    if(code[stop]==='{'){const next=skip(to);if(code[next]==='='&&!/[=>]/.test(code[next+1]))to=semicolon(next);}
    if(!owner.name||operator||code[at]==='~')return to;
    const maker=code.slice(at,stop).match(new RegExp(`^@?(${W})\\s*\\(`,'u'));
    if(maker&&maker[1]===owner.name)return to;
    const key=code.slice(at,at+20).match(/^(const|event)\s+/);
    if(key)at+=key[0].length;
    const back=typeEnd(at),named=code.slice(back,stop+1).match(new RegExp(`^\\s*((?:@?${W}\\s*(?:<[^()=;]*?>)?\\s*\\.\\s*)*)@?(this(?=\\s*\\[)|${W})`,'u'));
    if(!named||back===at)throw Error(`${lineOf(at)}번째 줄의 선언을 읽지 못했다`);
    if(named[2]==='this')return to;
    const place=back+named[0].length-named[2].length,after=back+named[0].length,generic=code[skip(after)]==='<'?angles(skip(after)):after;
    const isNeeded=isOpen&&!has('override')&&!named[1];
    if(code[skip(generic)]==='('&&!key){put(['func'],named[2],owner,place,isNeeded&&!(isUnity&&owner.hasBase&&BY_ENGINE.test(named[2])));return to;}
    const kinds=key?.[1]==='event'?['event']:['var'];
    // int a = 1, b = 2;는 두 변수다.
    if(code[stop]===';'||code[stop]==='='&&!isArrow)for(const [from] of commas(place,to-1)){const one=code.slice(from,from+200).match(new RegExp(`^@?(${W})`,'u'));if(one)put(kinds,one[1],owner,from,isNeeded);}
    else put(kinds,named[2],owner,place,isNeeded);
    return to;
  };
  const inside=(owner,at,end)=>{
    for(at=skip(at);at<end;at=skip(at))at=code[at]===';'?at+1:declaration(at,end,owner);
  };
  const block=(at,end)=>{
    const space={path:'',name:'',isOpen:true,isShared:true};
    for(at=skip(at);at<end;at=skip(at)){
      const rest=code.slice(at,at+400),using=rest.match(/^(?:global\s+)?using\s+(?:static\s+)?[^;(]+;/)||rest.match(/^extern\s+alias\s+\w+\s*;/),named=rest.match(/^namespace\s+[\p{L}\p{N}_.@\s]+?\s*([{;])/u);
      if(code[at]===';')at++;
      else if(using||named?.[1]===';')at+=(using||named)[0].length;
      else if(named){const open=at+named[0].length-1;block(open+1,pairs.get(open));at=close(open);}
      else if(/^\[\s*(?:assembly|module)\s*:/.test(rest))at=close(at);
      // 맨 위에 바로 적은 문장은 선언이 아니다.
      else if(code[at]==='{')at=close(at);
      else at=declaration(at,end,space);
    }
  };
  block(0,code.length);
  return {items,skipped};
}

module.exports={find};
