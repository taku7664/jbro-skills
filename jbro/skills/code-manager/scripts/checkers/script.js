'use strict';

// @file script.js: 자바스크립트와 타입스크립트에서 다른 파일이 가져다 쓰는 선언과 그 멤버를 찾는다
// 하지 않는 일: 형식이 맞는지, 불러온 이름이 있는지는 보지 않는다. 타입스크립트 컴파일러가 한다.
const {linesOf,pairsOf,mustClose,holdPlace,cutAt}=require('./shared');

const NAME='[\\p{L}_$][\\p{L}\\p{N}_$]*',WORD=new RegExp(NAME,'uy'),IS_NAME=new RegExp(`^${NAME}$`,'u');
const MODIFIER='(?:(?:public|private|protected|static|readonly|abstract|override|async|declare|accessor|get|set)\\s+(?![(:=;?!,}]))*';
const MEMBER=new RegExp(`(${MODIFIER})(\\*?\\s*)(#?${NAME})\\s*([?!]?)\\s*(<|\\(|:|=(?!=)|;|,|\\n|\\}|$)`,'uy');
// 값이 아직 안 끝난 줄. 다음 줄로 이어진다.
const GOES_ON=/(?:[=+\-*/%&|^~!?:,.<(\[{]|(?<![\p{L}\p{N}_$.])(?:return|typeof|new|await|in|of|instanceof|extends|implements|as|satisfies|keyof|void|delete|case|default|throw|yield|is|infer))\s*$/u;
const COMES_ON=/^\s*(?:[=+*%&|^?:,.<>)\]}(\[`/]|-(?!-)|!=|(?:in|instanceof|as|satisfies|extends|implements|is)(?![\p{L}\p{N}_$]))/u;
const isFunction=value=>/^(?:async\s+)?(?:function\b|(?:<[^()]*>\s*)?\([^]*?\)\s*(?::[^=]*)?=>|[\p{L}_$][\p{L}\p{N}_$]*\s*=>)/u.test(value);

// @func find: 파일 하나의 선언을 모두 찾는다. 해석하지 못하면 오류를 낸다
function find(read){
  const {code:bare,strings}=read,code=holdPlace(bare,strings),lineOf=linesOf(bare),items=[],seen=new Map(),given=new Set();
  // `글${값`처럼 중괄호 안에서 끝난 것도 본다.
  const holes=strings.map(({from,to})=>read.text.slice(from,to)).filter(one=>/^[`}]/.test(one));
  if(holes.filter(one=>one.endsWith('${')).length!==holes.filter(one=>one[0]==='}').length)throw Error('`로 연 문자열이 닫히지 않았다');
  mustClose(read,one=>/^["']/.test(one)?one.length>1&&one.endsWith(one[0]):!/^[`}]/.test(one)||/(?:`|\$\{)$/.test(one)&&one!=='`');
  const pairs=pairsOf(code);

  const put=(kinds,name,owner,at,needs,more={})=>{
    const key=owner+'\0'+name,old=seen.get(key);
    // 같은 이름의 함수를 형식만 바꿔 여러 번 적거나, 값과 형식에 같은 이름을 쓴다. 헤더는 하나면 된다.
    // this.이름 = 값은 선언이 따로 있으면 선언을 따른다. private으로 선언하고 생성자에서 채운 것은 안쪽 것이다.
    if(old&&!old.isFilled===!more.isFilled){old.needs||=needs;return old;}
    if(old){if(old.isFilled)Object.assign(old,{kinds,line:lineOf(at),needs,isFilled:false});return old;}
    const item={kinds,name,owner,line:lineOf(at),needs,...more};
    seen.set(key,item);
    items.push(item);
    return item;
  };
  const blank=(at,to=code.length)=>{while(at<to&&/\s/.test(code[at]))at++;return at;};
  const wordAt=at=>{WORD.lastIndex=at;return WORD.exec(code)?.[0]||'';};
  // <로 시작하는 형식 매개변수의 끝. 크기를 비교하는 <면 -1이다.
  const angleOf=at=>{
    let depth=0;
    for(let i=at;i<code.length;i++){
      if(pairs.has(i)){i=pairs.get(i);continue;}
      if(code[i]==='<')depth++;
      else if(code[i]==='>'&&code[i-1]!=='='){if(!--depth)return i;}
      else if(/[;)\]}+*/%^!]/.test(code[i])||/^(?:&&|\|\||==)/.test(code.slice(i,i+2)))return -1;
    }
    return -1;
  };
  const isBreak=(at,from)=>code[at]==='\n'&&!GOES_ON.test(code.slice(Math.max(from,at-40),at))&&!COMES_ON.test(code.slice(at,at+400));
  // 문장의 끝. 세미콜론이 없으면 이어질 수 없는 줄에서 끝난다.
  const endOf=(from,to,isCut=()=>false)=>{
    for(let i=from;i<to;i++){
      if(pairs.has(i)){i=pairs.get(i);continue;}
      if(code[i]==='<'){const end=angleOf(i);if(end>0){i=end;continue;}}
      if(code[i]===';'||isCut(i)||isBreak(i,from))return i;
    }
    return to;
  };
  // 클래스나 인터페이스의 본문이 열리는 자리
  const bodyOf=(at,to)=>{
    for(let i=at;i<to;i++){
      if(code[i]==='{')return i;
      if(pairs.has(i))i=pairs.get(i);
      else if(code[i]==='<'){const end=angleOf(i);if(end>0)i=end;}
      else if(code[i]===';')return -1;
    }
    return -1;
  };
  // { a, b: c, d = 1, ...e }나 [a, b]에서 새로 만드는 이름
  const namesOf=(at,to)=>{
    const start=blank(at,to);
    if(!'{['.includes(code[start]))return IS_NAME.test(code.slice(start,to).trim())?[[code.slice(start,to).trim(),start]]:[];
    const end=pairs.get(start);
    return cutAt(code.slice(start+1,end),(all,i)=>all[i]===',').flatMap(({text:one,at:gap})=>{
      let from=0,until=one.length;
      for(const {text:part,at:here} of cutAt(one,(all,i)=>all[i]==='='||all[i]===':'&&code[start]==='{')){
        const sign=one[here-1];
        if(sign===':')from=here;
        if(sign==='='){until=Math.min(until,here-1);break;}
        if(!part&&!sign)break;
      }
      const lead=one.slice(from,until).match(/^\s*(?:\.\.\.\s*)?/)[0].length;
      return namesOf(start+1+gap+from+lead,start+1+gap+until);
    });
  };

  // 클래스와 인터페이스의 멤버
  const members=(from,to,owner,isOpen,isShape)=>{
    let isFresh=true,last='';
    for(let i=from;i<to;){
      const sign=code[i];
      if(/\s/.test(sign)){if(sign==='\n'&&!/[=+\-*/&|?:,.<(]/.test(last))isFresh=true;i++;continue;}
      if(sign===';'||sign===','){isFresh=true;last=sign;i++;continue;}
      if(sign==='@'&&isFresh){i=blank(i+1);while(/[\p{L}\p{N}_$.]/u.test(code[i]))i++;if(code[i]==='(')i=pairs.get(i)+1;continue;}
      if(isFresh&&!/[=+\-&|?:.<>]/.test(last==='x'?'':last)||isFresh&&last==='}'){
        MEMBER.lastIndex=i;
        const hit=MEMBER.exec(code);
        if(hit&&MEMBER.lastIndex<=to+1){
          const [all,modifiers,star,name,,next]=hit,isCall=next==='('||next==='<',is=word=>new RegExp(`\\b${word}\\b`).test(modifiers),start=i+all.length-next.length,isAccessor=is('get')||is('set');
          const value=next==='='?code.slice(blank(start+1),start+400):next===':'?'':'';
          if(name==='constructor'&&isCall)fields(start,owner,isOpen);
          // 인터페이스의 new(...)는 만드는 방법이지 멤버가 아니다.
          else if(!isShape||name!=='new'||!isCall)put(isAccessor?['var','func']:isCall||isFunction(value)?['func','var']:['var','func'],name,owner,i+modifiers.length+star.length,isOpen&&!is('private')&&!is('override')&&!/^[#_]/.test(name));
          isFresh=false;last='x';i=start;
          if(isCall){
            if(next==='<')i=angleOf(i)+1||i+1;
            i=blank(i,to);
            if(code[i]==='('){const end=pairs.get(i);i=end+1;const open=bodyIn(i,to);if(open>0){own(open,pairs.get(open),owner,isOpen);}}
          }
          continue;
        }
      }
      if(isFresh&&/^static\s*\{/.test(code.slice(i,i+40))){const open=code.indexOf('{',i);own(open,pairs.get(open),owner,isOpen);}
      isFresh=false;
      if(pairs.has(i)){i=pairs.get(i)+1;last=code[i-1];if(last==='}')isFresh=true;continue;}
      if(sign==='<'){const end=angleOf(i);if(end>0){i=end+1;last='x';continue;}}
      last=/[\p{L}\p{N}_$]/u.test(sign)?'x':sign;
      i++;
    }
  };
  // 메서드의 본문. 선언만 있으면 -1이다.
  const bodyIn=(at,to)=>{
    let i=blank(at,to);
    if(code[i]==='{')return i;
    if(code[i]!==':')return -1;
    for(i++;i<to;i++){
      if(code[i]==='{'){
        // 앞이 형식을 잇는 기호면 { }도 형식이다.
        if(!/[:|&<,(]\s*$|=>\s*$/.test(code.slice(at,i)))return i;
        i=pairs.get(i);
      }
      else if(pairs.has(i))i=pairs.get(i);
      else if(code[i]==='<'){const end=angleOf(i);if(end>0)i=end;}
      else if(code[i]===';'||isBreak(i,at))return -1;
    }
    return -1;
  };
  // constructor(public name: string)은 멤버도 만든다.
  const fields=(at,owner,isOpen)=>{
    if(code[at]!=='(')return;
    for(const {text:one,at:gap} of cutAt(code.slice(at+1,pairs.get(at)),(all,i)=>all[i]===',')){
      const hit=one.match(new RegExp(`^(\\s*(?:@[\\w$.]+(?:\\([^)]*\\))?\\s*)*)((?:(?:public|private|protected|readonly|override)\\s+)+)(${NAME})`,'u'));
      if(hit)put(['var','func'],hit[3],owner,at+1+gap+hit[1].length+hit[2].length,isOpen&&!/\bprivate\b|\boverride\b/.test(hit[2])&&!hit[3].startsWith('_'));
    }
  };
  // 메서드 안에서 this.이름 = 값으로 만든 멤버. 안쪽 function과 class의 this는 다른 것이다.
  const own=(from,to,owner,isOpen)=>{
    const inner=code.slice(from,to);
    if(!inner.includes('this'))return;
    const skips=[];
    for(const hit of inner.matchAll(/(?<![\p{L}\p{N}_$.])(function|class)(?![\p{L}\p{N}_$])/gu)){
      const open=bodyOf(from+hit.index+hit[0].length,to);
      if(open>0)skips.push([open,pairs.get(open)]);
    }
    for(const hit of inner.matchAll(/(?<![\p{L}\p{N}_$.])this\s*\.\s*(#?[\p{L}_$][\p{L}\p{N}_$]*)\s*=(?![=>])/gu)){
      const at=from+hit.index;
      if(!skips.some(([open,close])=>open<at&&at<close))put(['var','func'],hit[1],owner,at,isOpen&&!/^[#_]/.test(hit[1]),{isFilled:true});
    }
  };

  const makeClass=(name,owner,at,after,to,isOpen,isShape=false)=>{
    const open=bodyOf(after,to),item=put(['class'],name,owner,at,isOpen);
    if(open<0)return after;
    item.body??=[open+1,pairs.get(open)];
    item.isShape??=isShape;
    return pairs.get(open)+1;
  };
  // 값 하나. 클래스를 바로 만들면 클래스로 본다.
  const putValue=(name,owner,at,value,to,isOpen)=>{
    const start=blank(value,to),shape=code.slice(start,to).match(/^class(?![\p{L}\p{N}_$])/u);
    if(shape)makeClass(name,owner,at,start+5,to,isOpen);
    else put(isFunction(code.slice(start,to))?['func','var','class']:['var','func','class'],name,owner,at,isOpen);
  };
  const variables=(from,to,owner,isOpen)=>{
    for(let at=blank(from,to);at<to;){
      const isCut=i=>code[i]===',',until=endOf(at,to,isCut),equal=endOf(at,until,i=>code[i]==='='&&!/[=>]/.test(code[i+1])),colon='{['.includes(code[blank(at,until)])?-1:code.slice(at,equal).search(/[:!]/);
      let end=colon<0?equal:at+colon;
      if('{['.includes(code[blank(at,until)]))end=pairs.get(blank(at,until))+1;
      for(const [name,here] of namesOf(at,end))if(equal<until&&/^\S*$/.test(name)&&!'{['.includes(code[blank(at)]))putValue(name,owner,here,equal+1,until,isOpen);else put(['var','func','class'],name,owner,here,isOpen);
      if(code[until]!==',')return until;
      at=blank(until+1,to);
    }
    return to;
  };
  // 밖으로 내보내는 값. 이름이면 그 선언을, 값이면 값 자체를 내보낸다.
  const giveValue=(name,at,to)=>{
    const start=blank(at,to),value=code.slice(start,to).trim();
    if(IS_NAME.test(value)&&!/^(?:true|false|null|undefined|this)$/.test(value)){given.add(value);return;}
    const made=value.match(new RegExp(`^(?:async\\s+)?(class|function\\s*\\*?)\\s*(${NAME})?`,'u')),called=made?.[2]&&made[2]!=='extends'?made[2]:name;
    if(called&&!(!name&&!made))putValue(called,'',start,start,to,true);
    if(!name&&code[start]==='{'){
      for(const {text:one,at:gap} of cutAt(code.slice(start+1,pairs.get(start)),(all,i)=>all[i]===',')){
        const from=start+1+gap,part=one.match(new RegExp(`^(\\s*)(?:(?:async|get|set)\\s+(?!\\s*[(:,]))?\\*?\\s*(${NAME})\\s*(:|\\(|$)`,'u'));
        if(!part)continue;
        const here=from+one.indexOf(part[2],part[1].length);
        if(part[3]===':')giveValue(part[2],from+part[0].length,from+one.length);
        else if(part[3]==='(')put(['func','var'],part[2],'',here,true);
        else given.add(part[2]);
      }
    }
  };

  // 문장을 차례로 본다. 이름공간 안이면 owner가 있다.
  const walk=(from,to,owner)=>{
    for(let at=from;at<to;){
      at=blank(at,to);
      if(at>=to)return;
      if(code[at]==='@'){at=blank(at+1);while(/[\p{L}\p{N}_$.]/u.test(code[at]))at++;if(code[at]==='(')at=pairs.get(at)+1;continue;}
      const start=at;
      let isOut=false,isDefault=false,word=wordAt(at);
      const step=()=>{at=blank(at+word.length,to);word=wordAt(at);};
      if(word==='export'){
        isOut=true;step();
        if(word==='default'){isDefault=true;step();}
        else if(code[at]==='{'||word==='type'&&code[blank(at+4)]==='{'){
          const open=code.indexOf('{',at),end=endOf(pairs.get(open)+1,to);
          if(!/^\s*from\b/.test(code.slice(pairs.get(open)+1,end)))for(const one of code.slice(open+1,pairs.get(open)).split(',')){const name=one.trim().replace(/^type\s+(?!as\b)/,'').split(/\s+as\s+/)[0];if(name)given.add(name);}
          at=end+1;continue;
        }
        else if(code[at]==='='){const end=endOf(at+1,to);giveValue('',at+1,end);at=end+1;continue;}
      }
      while(/^(?:declare|abstract|async)$/.test(word)&&/^[ \t]+[\p{L}_$]/u.test(code.slice(at+word.length)))step();
      const next=at=>blank(at,to),named=wordAt(next(at+word.length+(word==='function'&&code[next(at+8)]==='*'?next(at+8)+1-at-8:0)));
      if(word==='function'||word==='class'){
        const place=code.indexOf(named,at+word.length),has=named&&!(word==='class'&&/^(?:extends|implements)$/.test(named));
        if(word==='class'){
          if(has)at=makeClass(named,owner,place,place+named.length,to,isOut);
          else{const open=bodyOf(at+5,to);at=open<0?at+5:pairs.get(open)+1;}
          continue;
        }
        if(has)put(['func','var'],named,owner,place,isOut);
        const open=code.indexOf('(',at),body=open<0?-1:bodyIn(pairs.get(open)+1,to);
        at=body>0?pairs.get(body)+1:endOf(open<0?at+8:pairs.get(open)+1,to)+1;
        continue;
      }
      if(isDefault){const end=endOf(at,to);if(IS_NAME.test(code.slice(at,end).trim()))given.add(code.slice(at,end).trim());at=end+1;continue;}
      const place=at+word.length+(code.slice(at+word.length).match(/^\s*/)[0].length);
      if(word==='interface'&&named&&/^\s*(?:[<{]|extends\b)/.test(code.slice(place+named.length))){at=makeClass(named,owner,place,place+named.length,to,isOut,true);continue;}
      if(word==='type'&&named&&/^\s*(?:=(?!=)|<)/.test(code.slice(place+named.length))){put(['class','var'],named,owner,place,isOut);at=endOf(place+named.length,to)+1;continue;}
      if(word==='enum'&&named||word==='const'&&named==='enum'){const from=word==='enum'?place:blank(place+4),name=wordAt(from);put(['class','var'],name,owner,from,isOut);at=pairs.get(code.indexOf('{',from))+1;continue;}
      if(/^(?:namespace|module)$/.test(word)&&named&&/^[\s.\p{L}\p{N}_$]*\{/u.test(code.slice(place))){
        const open=code.indexOf('{',place);
        put(['class','var'],named,owner,place,isOut);
        walk(open+1,pairs.get(open),owner?`${owner}.${named}`:named);
        at=pairs.get(open)+1;continue;
      }
      if(/^(?:const|let|var)$/.test(word)){at=variables(at+word.length,to,owner,isOut)+1;continue;}
      const outs=[];
      let from=at;
      for(let hit;!owner&&(hit=code.slice(from,from+200).match(new RegExp(`^(?:(?:module\\s*\\.\\s*)?exports)(?:\\s*\\.\\s*(${NAME}))?\\s*=(?!=)`,'u')));from=blank(from+hit[0].length,to))outs.push(hit[1]||'');
      if(outs.length){
        const end=endOf(from,to);
        // exports.a = exports.b = 값이면 둘 다 내보낸다. void 0은 자리만 잡아 둔 것이다.
        if(!/^void 0\s*$/.test(code.slice(from,end)))for(const name of new Set(outs))giveValue(name,from,end);
        at=end+1;continue;
      }
      // 나머지 문장은 건너뛴다. if나 for의 본문 뒤에는 새 문장이 온다.
      if(pairs.has(at)){at=pairs.get(at)+1;continue;}
      if(/^(?:if|for|while|switch|try|catch|finally|else|do|with)$/.test(word)){at+=word.length;continue;}
      if(code[at]===';'){at++;continue;}
      at=Math.max(start+1,endOf(at+(word.length||1),to)+1);
    }
  };
  walk(0,code.length,'');
  for(const name of given){const item=seen.get('\0'+name);if(item)item.needs=true;}
  // 멤버는 클래스가 밖으로 나가는지 정해진 뒤에 본다.
  for(let i=0;i<items.length;i++){const item=items[i];if(item.body)members(...item.body,item.owner?item.owner+'.'+item.name:item.name,item.needs,item.isShape);}
  return {items:items.map(({kinds,name,owner,line,needs})=>({kinds,name,owner,line,needs})).sort((a,b)=>a.line-b.line)};
}

module.exports={find};
