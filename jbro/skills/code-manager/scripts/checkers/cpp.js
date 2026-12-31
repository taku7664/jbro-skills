'use strict';

// @file cpp.js: C와 C++ 파일에서 클래스, 함수, 변수를 찾는다. 헤더 파일에 있는 것만 밖에서 쓴다고 본다
// 하지 않는 일: 매크로를 풀지 않는다. 매크로가 만드는 이름은 모른다.
const {linesOf,pairsOf,mustClose,holdPlace,readBranches}=require('./shared');

const NAME='[\\p{L}_][\\p{L}\\p{N}_]*',PATH=`(?:${NAME}\\s*(?:<[^;{}()]*>)?\\s*::\\s*)*~?${NAME}`;
const IS_HEADER=/\.(?:h|hh|hpp|hxx|inl|ipp)$/i;
// 이름을 만들지 않는 문장
const IS_PASSED=/^(?:using\s+namespace|using\s+(?:typename\s+)?[\w:<>,\s]+;|friend|static_assert|_Static_assert|asm|__asm|import|module|return|goto|namespace\s+\w+\s*=|extern\s+template)\b/;
const SPECIFIER=/^(?:(?:inline|static|virtual|constexpr|consteval|constinit|const|volatile|mutable|extern|thread_local|register|typedef|export|typename|__forceinline|__inline|__extension__)\b(?:\s*\u0002+)?|explicit\b)\s*/;
// 괄호가 붙지만 함수 이름이 아닌 말
const WITH_PAREN=/(?:^|[^\p{L}\p{N}_])(?:alignas|_Alignas|__declspec|__attribute__|__attribute|decltype|typeof|__typeof__|noexcept|explicit|throw|requires|sizeof)\s*$/u;
const MACRO=/^_*[A-Z][A-Z0-9_]*[A-Z0-9_]\b/;
// 함수를 가리키는 변수의 첫 괄호 속. (*done)이나 (STDCALL *done)
const POINTER=new RegExp(`^\\s*(?:(?:__\\w+|[A-Z][A-Z0-9_]*)\\s+)?(?:${NAME}\\s*::\\s*)*[*&]+\\s*(?:const\\s+)?(${NAME})?`,'u');
// 형을 이루는 말과, 형도 이름도 아닌 말
const BUILT_IN=/^(?:unsigned|signed|long|short|int|char|float|double|void|bool|auto|wchar_t)$/,NO_TYPE=/^(?:struct|enum|class|union|const|volatile|static|extern|inline|constexpr|typename|mutable|thread_local|register)$/;
const INNER_SPACE=/^(?:detail|details|internal|impl)$/;

// int count SHOP_ALIGNED;처럼 변수 이름 뒤에 붙은 매크로를 뗀다. 형과 이름이 앞에 다 있을 때만 매크로로 본다.
const withoutTail=head=>{
  const cut=head.match(new RegExp(`^([^]*?)(${NAME})\\s+_*[A-Z][A-Z0-9_]+\\s*$`,'u'));
  if(!cut||BUILT_IN.test(cut[2])||NO_TYPE.test(cut[2]))return head;
  const hasType=/[*&>]\s*$/.test(cut[1])||(cut[1].match(new RegExp(NAME,'gu'))||[]).some(one=>!MACRO.test(one)&&!NO_TYPE.test(one));
  return hasType?cut[1]+cut[2]:head;
};

// @func find: 파일 하나의 선언을 모두 찾는다. 해석하지 못하면 오류를 낸다
function find(read){
  mustClose(read,one=>/["']$/.test(one)&&one.length>1);
  const {skipped}=readBranches(read.code,read.text),{code}=readBranches(holdPlace(read.code,read.strings),holdPlace(read.text,read.strings)),pairs=pairsOf(code),lineOf=linesOf(read.code),isShared=IS_HEADER.test(read.file),items=[],seen=new Map();
  const skip=(at,end=code.length)=>{while(at<end&&/\s/.test(code[at]))at++;return at;};
  // 템플릿 <의 짝. 크기를 비교하는 <면 -1이다.
  const angleOf=at=>{
    let depth=0;
    for(let i=at;i<code.length;i++){
      if(pairs.has(i)&&code[i]!=='{'){i=pairs.get(i);continue;}
      if(code[i]==='<')depth++;
      else if(code[i]==='>'&&code[i-1]!=='-'){if(!--depth)return i;}
      else if(/[;{}]/.test(code[i]))return -1;
    }
    return -1;
  };
  // 괄호와 <> 밖에서 처음 만나는 기호. ::와 ->는 건너뛴다.
  const seek=(at,end,signs)=>{
    for(let i=at;i<end;i++){
      if(code.startsWith('::',i)||code.startsWith('->',i)){i++;continue;}
      if(signs.includes(code[i]))return i;
      if(code[i]==='<'&&/[\p{L}\p{N}_]\s*$/u.test(code.slice(Math.max(0,i-40),i))&&!/operator\s*$/.test(code.slice(Math.max(0,i-12),i))){const to=angleOf(i);if(to>0&&to<end){i=to;continue;}}
      if(pairs.has(i))i=pairs.get(i);
    }
    return end;
  };
  const put=(kinds,name,scope,at,needs)=>{
    const key=scope.path+'\0'+name,old=seen.get(key);
    if(old){old.needs||=isShared&&needs&&scope.isOpen;return old;}
    const item={kinds,name,owner:scope.path,line:lineOf(at),needs:isShared&&needs&&scope.isOpen};
    seen.set(key,item);
    items.push(item);
    return item;
  };
  // 이름이 Cart::pay면 다른 곳에 선언한 것을 여기서 구현한 것이다.
  const putNamed=(kinds,full,scope,at,needs)=>{
    const parts=full.replace(/<[^]*?>(?=\s*::)/g,'').split('::').map(one=>one.trim()).filter(Boolean),name=parts.pop();
    if(!name||name.startsWith('~')||name===scope.name||name===parts.at(-1))return;
    if(parts.length)put(kinds,name,{path:[scope.path,...parts].filter(Boolean).join('.'),isOpen:false},at,false);
    else put(kinds,name,scope,at,needs&&!name.startsWith('_'));
  };
  // 쉼표로 이어 적은 변수들. from은 첫 이름이 끝난 자리다.
  const variables=(from,end,scope,isOpen,first,at)=>{
    if(first)putNamed(['var','class'],first,scope,at,isOpen);
    for(let i=seek(from,end,',');i<end;i=seek(i+1,end,',')){
      const hit=code.slice(i+1,Math.min(end,i+200)).match(new RegExp(`^[\\s*&]*(?:const\\s+)?(?:\\(\\s*\\*\\s*)?(${NAME})`,'u'));
      if(hit)put(['var','class'],hit[1],scope,i+1+hit[0].length-hit[1].length,isOpen);
    }
  };
  const semicolon=(at,end)=>{for(let i=at;i<end;i++){if(code[i]===';')return i;if(pairs.has(i))i=pairs.get(i);}return end;};
  // 함수의 괄호 뒤에서 본문이나 선언이 끝나는 자리와 물려받은 함수인지를 돌려준다.
  const tailOf=(at,end)=>{
    for(let i=at;i<end;i++){
      if(code.startsWith('::',i)||code.startsWith('->',i)){i++;continue;}
      if(code[i]===';')return {end:i+1,words:code.slice(at,i)};
      if(code[i]==='{')return {end:pairs.get(i)+1,words:code.slice(at,i)};
      if(code[i]==='=')return {end:semicolon(i,end)+1,words:code.slice(at,i)};
      if(code[i]===':'){
        // 생성자의 초기화 목록. 이름마다 (…)나 {…}가 붙고, 그다음 {가 본문이다.
        const words=code.slice(at,i);
        for(let k=i+1;k<end;){
          const open=seek(k,end,'({;');
          if(open>=end||code[open]===';')return {end:open+1,words};
          const next=skip(pairs.get(open)+1);
          if(code[open]==='{'&&/^\s*$/.test(code.slice(k,open)))return {end:pairs.get(open)+1,words};
          k=code.startsWith('...',next)?skip(next+3):next;
          if(code[k]===',')k++;
        }
        return {end,words};
      }
      if(code[i]==='<'){const to=angleOf(i);if(to>0){i=to;continue;}}
      if(pairs.has(i))i=pairs.get(i);
    }
    return {end,words:code.slice(at,end)};
  };

  // 문장 하나를 읽고 끝나는 자리를 돌려준다.
  const statement=(start,end,scope)=>{
    let at=start,isTypedef=false,hasLead=false;
    for(;;){
      at=skip(at,end);
      if(code.startsWith('[[',at)){at=pairs.get(at)+1;continue;}
      const near=code.slice(at,at+120),template=near.match(/^template\s*</),specifier=near.match(SPECIFIER);
      if(template){const to=angleOf(at+template[0].length-1);if(to<0)throw Error(`${lineOf(at)}번째 줄의 <가 닫히지 않았다`);at=to+1;continue;}
      const pragma=near.match(/^(?:__pragma|_Pragma)\s*(?=\()/);
      if(pragma){at=pairs.get(at+pragma[0].length)+1;if(!/\S/.test(code.slice(at,end)))return end;continue;}
      if(/^extern\s+template\b/.test(near))return semicolon(at,end)+1;
      if(specifier){isTypedef||=near.startsWith('typedef');at+=specifier[0].length;if(specifier[0].startsWith('explicit')&&code[at]==='(')at=pairs.get(at)+1;continue;}
      const macro=near.match(MACRO);
      if(macro){
        const open=skip(at+macro[0].length);
        // Q_OBJECT나 UPROPERTY(...)처럼 선언 앞에 붙인 매크로
        const behind=code[open]==='('?skip(pairs.get(open)+1,end):end;
        if(behind<end&&/[([]/.test(code[behind])&&POINTER.test(code.slice(open+1,pairs.get(open))))break;
        if(behind<end&&!/[;{:=]/.test(code[behind])){at=behind;hasLead=true;continue;}
        if(code[open]==='('&&code[open+1]!=='*'){const next=skip(pairs.get(open)+1);return code[next]==='{'?pairs.get(next)+1:code[next]===':'?tailOf(next,end).end:semicolon(next,end)+1;}
        // 혼자 한 줄을 쓰거나 class, typedef 앞에 붙은 매크로
        const next=skip(at+macro[0].length,end),later=code.slice(next,next+200);
        if(/^(?:(?:public|private|protected|signals|Q_SIGNALS)\b[^;{(]*:(?!:)|(?:inline\s+)?namespace\b|extern\s*\u0002+\s*\{)/.test(later))return at+macro[0].length;
        if(code.slice(at+macro[0].length,next).includes('\n')&&/^[\p{L}_[]/u.test(later)||/^(?:typedef|template|enum|class|struct|union|static|inline|virtual|extern|constexpr)\b/.test(later)){at=next;hasLead=true;continue;}
      }
      break;
    }
    const rest=code.slice(at,Math.min(end,at+400));
    if(!rest||code[at]===';')return at+1;
    const alias=rest.match(new RegExp(`^using\\s+(${NAME})[^=;]*=`,'u')),concept=rest.match(new RegExp(`^concept\\s+(${NAME})`,'u'));
    if(alias||concept){put(['class','var'],(alias||concept)[1],scope,at,false);return semicolon(at,end)+1;}
    if(/^friend\b/.test(rest)){const stop=seek(at,end,';{');return code[stop]==='{'?pairs.get(stop)+1:stop+1;}
    if(IS_PASSED.test(rest)||/^using\b/.test(rest))return semicolon(at,end)+1;

    const type=rest.match(/^(enum(?:\s+(?:class|struct))?|class|struct|union|__interface)\b/);
    if(type){
      // 이름 앞에는 alignas(16), __declspec(...), API 매크로가 올 수 있다.
      let from=at+type[0].length,stop=from;
      for(;;){stop=seek(stop,end,'{;=(');if(code[stop]==='('&&(WITH_PAREN.test(code.slice(Math.max(from-1,stop-30),stop))||/[^\p{L}\p{N}_][A-Z][A-Z0-9_]+\s*$/u.test(code.slice(from-1,stop)))){stop=pairs.get(stop)+1;continue;}break;}
      if(code[stop]==='{'){
        const colon=seek(from,stop,':'),words=code.slice(from,colon).replace(/\[\[[^]*?\]\]/g,one=>' '.repeat(one.length)).replace(/(?:\b(?:final|abstract|sealed)\b\s*)+$/,one=>' '.repeat(one.length));
        // class Cart SHOP_FINAL처럼 이름 뒤에 붙은 매크로는 이름이 아니다.
        const bare=words.replace(/(?<=[\p{L}\p{N}_>]\s+)[A-Z0-9_]*(?:FINAL|SEALED|ABSTRACT)\s*$/u,'').replace(/(?<=(?:^|\s)(?!_)(?![A-Z][A-Z0-9_]*\s)[\p{L}\p{N}_]+\s+)[A-Z][A-Z0-9_]*[A-Z0-9]\s*$/u,'');
        const named=bare.match(new RegExp(`(${PATH})\\s*(<[^]*>)?\\s*$`,'u')),after=pairs.get(stop)+1,isEnum=type[1].startsWith('enum'),close=semicolon(after,end);
        const tail=code.slice(after,close),given=tail.match(new RegExp(`^(?:\\s*(?:const\\b|__\\w+(?:\\s*\\((?:[^()]|\\([^()]*\\))*\\))?|[A-Z][A-Z0-9_]*(?:\\s*\\((?:[^()]|\\([^()]*\\))*\\)|(?=\\s+[\\p{L}_*]))))*[\\s*&]*(${NAME})`,'u')),isName=named&&!/^(?:final|class|struct)$/.test(named[1]);
        // typedef struct { } Cart;는 Cart가 클래스 이름이다.
        const own=isTypedef&&given?given[1]:isName?named[1].split('::').map(one=>one.replace(/<[^]*/,'').trim()).join('.'):'',place=isTypedef&&given?after+given[0].length-given[1].length:isName?from+named.index:stop;
        const isSpecial=!isTypedef&&!!named?.[2],isPart=own.includes('.');
        if(own){
          const inner=isPart?{path:[scope.path,own.slice(0,own.lastIndexOf('.'))].filter(Boolean).join('.'),isOpen:scope.isOpen}:scope,name=own.split('.').at(-1),isOpen=scope.isPublic&&!isSpecial&&!name.startsWith('_');
          put(isEnum?['class','var']:['class'],name,inner,place,isOpen);
          if(!isEnum)walk(stop+1,pairs.get(stop),{path:[inner.path,name].filter(Boolean).join('.'),name,isOpen:inner.isOpen&&isOpen,isPublic:type[1]!=='class',isClass:true});
          if(isTypedef&&isName&&named[1]!==own)put(['class'],named[1],scope,from,false);
        }
        // 이름 없는 묶음의 멤버는 바깥 클래스의 것으로 본다.
        else if(!isEnum)walk(stop+1,pairs.get(stop),{...scope,isClass:true,isPublic:scope.isPublic&&(scope.isClass||!given)});
        if(isTypedef){for(let i=seek(after,close,',');i<close;i=seek(i+1,close,',')){const more=code.slice(i,close).match(new RegExp(`^,[\\s*&]*(${NAME})`,'u'));if(more)put(['class','var'],more[1],scope,i,false);}}
        else if(given)variables(after+given[0].length,close,scope,scope.isPublic,given[1],after+given[0].length-given[1].length);
        return close+1;
      }
      // class Cart; 는 이름만 알리는 선언이다.
      if(code[stop]===';'&&new RegExp(`^\\s*(?:[A-Z][A-Z0-9_]+\\s+)?${PATH}\\s*(?:<[^]*>)?\\s*(?::[^:][^]*)?$`,'u').test(code.slice(from,stop)))return stop+1;
    }

    // 함수나 변수
    const operator=code.slice(at,at+600).match(/^[^;{}=]*?(?<![\p{L}\p{N}_])operator\s*(?:\(\s*\)|\[\s*\]|\u0002+\s*[\p{L}_]\w*|[^\s\p{L}\p{N}_(]+|[\p{L}_][^(;]*?)\s*(?=\()/u);
    if(operator){
      const open=at+operator[0].length,name=operator[0].slice(operator[0].lastIndexOf('operator')).replace(/\s+(?!\w)|(?<=operator)\s+(?!\w)/g,'').trim(),tail=tailOf(pairs.get(open)+1,end),before=operator[0].slice(0,operator[0].lastIndexOf('operator')).match(new RegExp(`((?:${NAME}\\s*(?:<[^;{}()]*>)?\\s*::\\s*)+)$`,'u'));
      putNamed(['func'],(before?before[1]:'')+name,scope,open,false);
      return tail.end;
    }
    let stop=at;
    for(;;){
      stop=seek(stop,end,'(=;{:,[');
      if(code[stop]==='('){
        const before=code.slice(at,stop);
        if(WITH_PAREN.test(before)){stop=pairs.get(stop)+1;continue;}
        // API(bool) make(int)처럼 형을 감싼 매크로
        if(/(?:^|\s)[A-Z][A-Z0-9_]+\s*$/.test(before)&&new RegExp(`^[\\s*&]*(?:${NAME}[\\s*&]+)*${PATH}\\s*\\(`,'u').test(code.slice(pairs.get(stop)+1,pairs.get(stop)+300))){hasLead=true;stop=pairs.get(stop)+1;continue;}
      }
      // ptr_t(char) data;처럼 형을 만드는 매크로
      if(code[stop]==='('&&new RegExp(`^\\s*${NAME}\\s*$`,'u').test(code.slice(at,stop))&&new RegExp(`^[\\s*&]*(?!(?:const|volatile|noexcept|override|final|try|throw|requires)\\b)(?![A-Z][A-Z0-9_]*\\b)${NAME}\\s*[;=,[]`,'u').test(code.slice(pairs.get(stop)+1,pairs.get(stop)+200))){hasLead=true;stop=pairs.get(stop)+1;continue;}
      if(code[stop]==='['&&code[stop+1]==='['){stop=pairs.get(stop)+1;continue;}
      break;
    }
    if(stop>=end){if(/\S/.test(code.slice(at,end))&&!MACRO.test(rest))throw Error(`${lineOf(at)}번째 줄의 선언이 끝나지 않았다`);return end;}
    const head=code[stop]==='('?code.slice(at,stop):withoutTail(code.slice(at,stop)),named=head.match(new RegExp(`(${PATH})\\s*(?:<[^]*>)?\\s*$`,'u'));
    if(code[stop]==='('){
      const inner=code.slice(stop+1,pairs.get(stop)),after=skip(pairs.get(stop)+1),pointer=inner.match(POINTER)||isTypedef&&inner.match(new RegExp(`^\\s*(${NAME})\\s*$`,'u'));
      // 함수를 가리키는 변수 int (*done)(int)
      if(pointer&&/[([]/.test(code[after]||'')){
        const close=semicolon(after,end);
        if(pointer[1])put(isTypedef?['class','var']:['var','class','func'],pointer[1],scope,stop+1+pointer[0].length-pointer[1].length,!isTypedef&&scope.isPublic);
        return close+1;
      }
      const tail=tailOf(pairs.get(stop)+1,end);
      if(!named)return tail.end;
      const before=head.slice(0,named.index).trim(),full=named[1];
      if(isTypedef){put(['class','var'],full,scope,at+named.index,false);return tail.end;}
      // 앞에 형이 없으면 생성자이거나 매크로를 부른 것이다.
      if(before||hasLead&&/[a-z]/.test(full))putNamed(scope.isSignal?['event','func']:['func'],full,scope,at+named.index,scope.isPublic&&!/(?:^|\s)(?:override|final)(?!\w)/.test(tail.words));
      else if(full.includes('::')&&!/~/.test(full)&&!new RegExp(`(${NAME})\\s*(?:<[^]*>)?\\s*::\\s*\\1$`,'u').test(full)&&/[a-z]/.test(full))putNamed(['func'],full,scope,at+named.index,false);
      return tail.end;
    }
    const close=semicolon(stop,end);
    if(!named||!head.slice(0,named.index).trim()&&!hasLead)return code[stop]==='{'?pairs.get(stop)+1:code[stop]===':'?stop+1:close+1;
    if(isTypedef){
      put(['class','var'],named[1],scope,at+named.index,false);
      for(let i=seek(stop,close,',');i<close;i=seek(i+1,close,',')){const more=code.slice(i,close).match(new RegExp(`^,[\\s*&]*(${NAME})`,'u'));if(more)put(['class','var'],more[1],scope,i,false);}
      return close+1;
    }
    variables(stop,close,scope,scope.isPublic,named[1],at+named.index);
    return close+1;
  };

  const walk=(from,to,scope)=>{
    for(let at=skip(from,to);at<to;at=skip(at,to)){
      const rest=code.slice(at,at+300),access=scope.isClass&&rest.match(/^(public|private|protected|signals|Q_SIGNALS)\b(?:\s+\w+)?\s*:(?!:)/);
      if(access){scope={...scope,isPublic:access[1]!=='private',isSignal:/signals/i.test(access[1])};at+=access[0].length;continue;}
      const space=rest.match(new RegExp(`^(?:export\\s+)?(?:inline\\s+)?namespace\\b((?:\\s*\\[\\[[^{]*?\\]\\])?\\s*(?:[A-Z][A-Z0-9_]*\\s+)?(?:(?:inline\\s+)?${NAME}(?:\\s*::\\s*)?)*)\\s*\\{`,'u')),linked=rest.match(/^extern\s*\u0002+\s*\{/);
      if(space||linked){
        const open=at+(space||linked)[0].length-1,name=space?space[1].trim():'extern';
        walk(open+1,pairs.get(open),{...scope,isOpen:scope.isOpen&&!!name&&!name.split('::').some(one=>INNER_SPACE.test(one.trim()))});
        at=pairs.get(open)+1;
        continue;
      }
      if(code[at]==='{'){at=pairs.get(at)+1;continue;}
      const next=statement(at,to,scope);
      at=next>at?next:at+1;
    }
  };
  walk(0,code.length,{path:'',name:'',isOpen:true,isPublic:true,isClass:false});
  return {items,skipped};
}

module.exports={find};
