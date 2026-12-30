'use strict';

// C# 파일에서 형식과 멤버, 그 위의 /// 주석을 읽는다. 컴파일하지 않고 괄호와 낱말만 본다.
const fs=require('node:fs'),path=require('node:path');
const {nameOf,squeeze,plain,every,avoidsOf}=require('./words');

const W='[\\p{L}_][\\p{L}\\p{N}_]*',NAME=new RegExp(W,'u');
const MODIFIER=/^(?:(?:public|private|protected|internal|static|readonly|volatile|virtual|override|abstract|sealed|extern|unsafe|new|ref|fixed)\b|(?:async|partial|required|file)\b(?!\s*[(=;,.<]))\s*/;
const TYPE=new RegExp(`^(class|struct|interface|enum|record(?:\\s+(?:class|struct))?)\\s+@?(${W})`,'u');
const ENGINE={
  Awake:'만들어진 직후 한 번 실행된다.',Start:'첫 프레임 전에 한 번 실행된다.',OnEnable:'켜질 때마다 실행된다.',OnDisable:'꺼질 때마다 실행된다.',OnDestroy:'없어질 때 실행된다.',
  Update:'매 프레임 실행된다.',LateUpdate:'매 프레임, 다른 Update가 끝난 뒤 실행된다.',FixedUpdate:'물리 계산을 할 때마다 실행된다.',OnGUI:'화면을 그리거나 입력이 들어올 때 실행된다.',
  OnValidate:'에디터에서 값을 바꿀 때 실행된다.',Reset:'에디터에서 처음 붙이거나 초기화할 때 실행된다.',OnDrawGizmos:'에디터에서 안내선을 그릴 때 실행된다.',OnDrawGizmosSelected:'에디터에서 골랐을 때 안내선을 그린다.',
  OnApplicationQuit:'게임이 끝날 때 실행된다.',OnApplicationPause:'게임이 멈추거나 다시 시작할 때 실행된다.',OnApplicationFocus:'창이 앞이나 뒤로 갈 때 실행된다.',
  OnTriggerEnter:'다른 물체가 영역에 들어올 때 실행된다.',OnTriggerExit:'다른 물체가 영역에서 나갈 때 실행된다.',OnTriggerStay:'다른 물체가 영역 안에 있는 동안 실행된다.',
  OnTriggerEnter2D:'다른 물체가 영역에 들어올 때 실행된다.',OnTriggerExit2D:'다른 물체가 영역에서 나갈 때 실행된다.',OnTriggerStay2D:'다른 물체가 영역 안에 있는 동안 실행된다.',
  OnCollisionEnter:'다른 물체와 부딪힐 때 실행된다.',OnCollisionExit:'부딪힌 물체와 떨어질 때 실행된다.',OnCollisionEnter2D:'다른 물체와 부딪힐 때 실행된다.',OnCollisionExit2D:'부딪힌 물체와 떨어질 때 실행된다.',
};
const ENGINE_BASES=new Set(['MonoBehaviour','ScriptableObject','UIBehaviour','NetworkBehaviour','EditorWindow','Editor','ScriptableWizard','StateMachineBehaviour']);

// 문자열과 주석을 빈칸으로 바꾼다. $"{이름}"의 중괄호 안은 코드라서 남긴다.
function mask(text,keepStrings=false){
  const out=[...Array(text.length).keys()].map(at=>text[at]);
  const wipe=(from,to,isString)=>{if(!isString||!keepStrings)for(let at=from;at<to&&at<text.length;at++)if(text[at]!=='\n')out[at]=' ';};
  const string=at=>{
    const [head]=text.slice(at).match(/^(?:\$+@?|@\$?)?"+/),dollars=head.split('$').length-1,quotes=head.split('"').length-1,verbatim=head.includes('@');
    const raw=quotes>=3,close=raw?'"'.repeat(quotes):'"';
    if(!raw&&quotes===2&&!(verbatim&&text[at+head.length]==='"')){wipe(at,at+head.length,true);return at+head.length;}
    let from=at,here=at+(raw?head.length:head.indexOf('"')+1);
    while(here<text.length){
      if(text.startsWith(close,here)){
        if(!raw&&verbatim&&text[here+1]==='"'){here+=2;continue;}
        here+=close.length;
        break;
      }
      if(!raw&&!verbatim&&text[here]==='\\'){here+=2;continue;}
      if(!raw&&!verbatim&&text[here]==='\n')break;
      if(dollars&&text[here]==='{'){
        let run=1;
        while(text[here+run]==='{')run++;
        const need=raw?dollars:1;
        if(raw?run<need:run%2===0){here+=run;continue;}
        wipe(from,here+run,true);
        here=code(here+run,true);
        from=here;
        here+=need;
        continue;
      }
      here++;
    }
    wipe(from,here,true);
    return here;
  };
  const code=(at,inHole)=>{
    let depth=0;
    while(at<text.length){
      const sign=text[at];
      if(text.startsWith('//',at)){const end=text.indexOf('\n',at);wipe(at,end<0?text.length:end);at=end<0?text.length:end;}
      else if(text.startsWith('/*',at)){const end=text.indexOf('*/',at+2),to=end<0?text.length:end+2;wipe(at,to);at=to;}
      else if(/^(?:\$+@?|@\$?)?"/.test(text.slice(at,at+12)))at=string(at);
      else if(sign==="'"){const end=text.slice(at).match(/^'(?:\\[^\n]|[^\\'\n])[^'\n]*'/);if(end){wipe(at,at+end[0].length,true);at+=end[0].length;}else at++;}
      else if(inHole&&!depth&&sign==='}')return at;
      else{if('([{'.includes(sign))depth++;if(')]}'.includes(sign))depth--;at++;}
    }
    return at;
  };
  code(0,false);
  return out.join('');
}

// #if는 첫 갈래만 읽는다. 두 갈래를 다 읽으면 괄호 짝이 안 맞는다. #if false면 다음 갈래를 읽는다.
// stack에는 갈래마다 지금 읽는 중인지와 이미 읽었는지를 쌓는다.
function directives(masked,skipped){
  const stack=[];
  return masked.split('\n').map((line,at)=>{
    const found=line.match(/^\s*#\s*(\w+)/);
    if(found){
      const last=stack.at(-1),dead=/^\s*#\s*(?:el)?if\s+(?:false|0)\s*$/.test(line);
      if(found[1]==='if')stack.push({off:dead,done:!dead});
      else if((found[1]==='elif'||found[1]==='else')&&last){
        if(last.done&&!last.off)skipped.push({line:at+1,why:`#${found[1]} 갈래`});
        last.off=last.done||dead;
        last.done||=!dead;
      }
      else if(found[1]==='endif')stack.pop();
    }
    return found||stack.some(one=>one.off)?' '.repeat(line.length):line;
  }).join('\n');
}

// 여는 괄호의 짝이 끝나는 자리
function close(code,at){
  let depth=0;
  for(let i=at;i<code.length;i++){
    if('([{'.includes(code[i]))depth++;
    else if(')]}'.includes(code[i])&&--depth===0)return i+1;
  }
  throw Error(`${code.slice(0,at).split('\n').length}번째 줄의 ${code[at]}가 닫히지 않는다`);
}
const semicolon=(code,at)=>{for(let i=at;i<code.length;i++){if('([{'.includes(code[i]))i=close(code,i)-1;else if(code[i]===';')return i+1;}return code.length;};
const skip=(code,at)=>{while(at<code.length&&/\s/.test(code[at]))at++;return at;};

// `List<Dictionary<int, string>>[]?`처럼 끝까지가 형 하나인 곳을 찾는다.
function typeEnd(code,at){
  const start=at;
  for(;;){
    at=skip(code,at);
    if(code[at]==='('){at=close(code,at);break;}
    const word=code.slice(at).match(new RegExp(`^@?${W}`,'u'));
    if(!word)return start;
    at+=word[0].length;
    if(code[skip(code,at)]==='<')at=angles(code,skip(code,at));
    const next=skip(code,at);
    if(code[next]==='.')at=next+1;
    else if(code.startsWith('::',next))at=next+2;
    else break;
  }
  for(;;){
    const next=skip(code,at);
    if(code[next]==='?'||code[next]==='*')at=next+1;
    else if(code[next]==='['&&/^\[[\s,]*\]/.test(code.slice(next)))at=close(code,next);
    else return at;
  }
}

// `<`부터 짝이 맞는 `>`까지. 형에 올 수 없는 글자가 나오면 크기 비교로 보고 그 자리를 돌려준다.
function angles(code,at){
  let depth=0;
  for(let i=at;i<code.length;i++){
    if(code[i]==='<')depth++;
    else if(code[i]==='>'){if(--depth===0)return i+1;}
    else if(code[i]==='('||code[i]==='['){try{i=close(code,i)-1;}catch{return at;}}
    else if(!/[\p{L}\p{N}_@,.?:*\s]/u.test(code[i]))return at;
  }
  return at;
}

// 이름 바로 뒤의 <T, U>. 없으면 빈 글이다.
function genericAt(code,at){
  const open=skip(code,at),end=code[open]==='<'?angles(code,open):open;
  return end>open?'<'+commas(code.slice(open+1,end-1)).map(name=>name.trim().replace(/^(?:in|out)\s+/,'')).join(',')+'>':'';
}

const commas=(code,text=code)=>{
  const list=[];
  let from=0;
  for(let i=0;i<=code.length;i++){
    if(i===code.length||code[i]===','){if(code.slice(from,i).trim())list.push([from,i]);from=i+1;}
    else if('([{'.includes(code[i]))i=close(code,i)-1;
    else if(code[i]==='<'){const end=angles(code,i);if(end>i)i=end-1;}
  }
  return list.map(([a,b])=>text.slice(a,b).trim());
};

// XML 주석. <summary>가 없으면 적힌 글을 그대로 쓴다.
const REF=/<(see|seealso)\s+(?:cref|langword|href)="([^"]*)"\s*(?:\/>|>(.*?)<\/\1>)|<(paramref|typeparamref)\s+name="([^"]*)"\s*\/>|<c>(.*?)<\/c>|<code>(.*?)<\/code>|<[^<>]*>/gs;
const entity=text=>text.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&');
function parts(text){
  const found=[];
  let at=0;
  for(const match of text.matchAll(REF)){
    if(match.index>at)found.push({text:entity(text.slice(at,match.index))});
    if(match[2]!==undefined){
      const name=match[2].replace(/^[A-Z]:/,'').replace(/\{.*?\}|\(.*$/g,'').trim();
      if(/^(?:https?:|true$|false$|null$)/.test(match[2]))found.push(match[3]?{text:entity(match[3])}:{code:match[2]});
      else found.push({ref:name,as:`<see cref="${match[2]}"/>`});
    }else if(match[4]==='paramref')found.push({param:match[5],as:match[0]});
    else if(match[4])found.push({code:match[5]});
    else if(match[6]!==undefined||match[7]!==undefined)found.push({code:entity(match[6]??match[7]).trim()});
    at=match.index+match[0].length;
  }
  if(at<text.length)found.push({text:entity(text.slice(at))});
  return found.filter(one=>one.text!=='');
}
const tag=(doc,name)=>{const found=doc.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));return found?squeeze(found[1]):'';};
const paramWords=(doc,name)=>{const found=doc.match(new RegExp(`<param\\s+name="${name}"\\s*>([\\s\\S]*?)</param>`));return found?squeeze(found[1]):'';};
function told(doc){
  if(/<summary[\s>]/.test(doc))return [tag(doc,'summary'),tag(doc,'remarks')];
  if(/<inheritdoc\b/.test(doc))return ['',tag(doc,'remarks')];
  const [first,...rest]=doc.replace(/<(param|returns|typeparam|exception|remarks|example)\b[\s\S]*?<\/\1>/g,'').trim().split(/\n\s*\n/);
  return [squeeze(first),squeeze(rest.join(' '))||tag(doc,'remarks')];
}

function read(file,original){
  const skipped=[],text=original.replace(/^\uFEFF/,' '),code=directives(mask(text),skipped),strings=mask(text,true);
  const scope={usings:[],globals:[],statics:[],aliases:new Map()},units=[],loose=[],starts=[0];
  for(let at=text.indexOf('\n');at>=0;at=text.indexOf('\n',at+1))starts.push(at+1);
  const lineAt=at=>{let low=0,high=starts.length;while(high-low>1){const mid=(low+high)>>1;if(starts[mid]<=at)low=mid;else high=mid;}return low+1;};
  const docs=(from,to)=>{
    const block=text.slice(from,to),lines=block.split('\n').map(line=>line.trim()).filter(line=>/^\/\/\/(?!\/)/.test(line)).map(line=>line.slice(3).replace(/^ /,''));
    if(lines.length)return lines.join('\n');
    const star=[...block.matchAll(/\/\*\*(?!\/)([\s\S]*?)\*\//g)].at(-1);
    return star?star[1].split('\n').map(line=>line.trim().replace(/^\*\s?/,'')).join('\n').trim():'';
  };
  // 선언 하나. 이름과 종류를 알아내고 끝나는 자리를 돌려준다.
  const declaration=(at,end,before,owner)=>{
    const start=at;
    let attributes='';
    while(code[at]==='['){const to=close(code,at);attributes+=code.slice(at,to);at=skip(code,to);}
    const modifiers=new Set();
    for(let found;(found=code.slice(at,at+40).match(MODIFIER));at=skip(code,at+found[0].length))modifiers.add(found[0].trim());
    const type=code.slice(at).match(TYPE),doc=docs(before,start),base={line:lineAt(start),static:modifiers.has('static'),doc,modifiers,attributes,start,members:[]};
    if(type&&!/^record\s*\(/.test(code.slice(at))){
      let here=at+type[0].length,params='';
      const generic=genericAt(code,here);
      if(generic)here=angles(code,skip(code,here));
      if(code[skip(code,here)]==='('){const open=skip(code,here);here=close(code,open);params=[code.slice(open+1,here-1),strings.slice(open+1,here-1)];}
      let body=here;
      while(body<end&&code[body]!=='{'&&code[body]!==';')body++;
      const bases=(code.slice(here,body).split(/\bwhere\b/)[0].match(/:([\s\S]*)/)||['',''])[1];
      const one={...base,kind:type[1].split(/\s+/)[0]==='record'?'record':type[1],name:type[2],generic,params,head:code.slice(here,body),bases:commas(bases).map(squeeze)};
      let to=body+1;
      if(code[body]==='{'){
        to=close(code,body);
        if(one.kind==='enum')one.values=[body+1,to-1];else inside(one,body+1,to-1);
        if(code[skip(code,to)]===';')to=skip(code,to)+1;
      }
      return {...one,end:to};
    }
    if(/^delegate\b(?!\s*[*(])/.test(code.slice(at))){
      const to=semicolon(code,at),back=typeEnd(code,at+8),name=code.slice(back).match(NAME);
      return {...base,...callable(back+name.index+name[0].length,to),returns:strings.slice(at+8,back).trim(),kind:'delegate',name:name[0],generic:genericAt(code,back+name.index+name[0].length),bases:[],head:code.slice(at,to),end:to};
    }
    // 첫 번째로 끊기는 자리. 괄호 안은 건너뛴다.
    let stop=at;
    const operator=code.slice(at).match(/^[^;{}()]*?\boperator\b\s*(?:checked\s+)?(?:[^\s\w(]+|\w[^(]*|\(\s*\))\s*(?=\()/);
    if(operator)stop=at+operator[0].length;
    for(;stop<end;stop++){
      const sign=code[stop];
      if(sign==='('||sign==='['){stop=close(code,stop)-1;continue;}
      if(sign===';'||sign==='{'||sign==='='&&code[stop+1]!=='=')break;
      if(sign==='}'||sign===')'||sign===']')throw Error(`${lineAt(stop)}번째 줄의 ${sign} 짝이 없다`);
    }
    if(stop>=end)return {...base,end};
    const head=code.slice(at,stop),isArrow=code.startsWith('=>',stop);
    let to=code[stop]==='{'?close(code,stop):semicolon(code,stop);
    if(code[stop]==='{'){const next=skip(code,to);if(code[next]==='='&&code[next+1]!=='>'&&code[next+1]!=='=')to=semicolon(code,next);}
    const one={...base,end:to};
    if(!owner)return one;
    if(operator)return {...one,...callable(at+operator[0].length,to),kind:'func',name:squeeze(operator[0].slice(operator[0].indexOf('operator')))};
    if(code[at]==='~')return {...one,kind:'func',name:'~'+owner,params:[],names:[],returns:'',byRuntime:'메모리에서 없어질 때 실행된다.'};
    const maker=head.match(new RegExp(`^@?(${W})\\s*\\(`,'u'));
    if(maker&&maker[1]===owner)return {...one,...callable(at+maker[0].length-1,to),returns:'',kind:'func',name:owner,isMaker:true,byRuntime:modifiers.has('static')?'처음 쓰일 때 한 번 실행된다.':'만들 때 한 번 실행된다.'};
    let kind='';
    const key=head.match(/^(const|event)\s+/);
    if(key){kind=key[1];at+=key[0].length;}
    const back=typeEnd(code,at),shape=strings.slice(at,back).trim(),rest=code.slice(back,stop);
    const named=rest.match(new RegExp(`^\\s*((?:@?${W}\\s*(?:<[^()=;]*?>)?\\s*\\.\\s*)*)@?(this(?=\\s*\\[)|${W})`,'u'));
    if(!named||back===at)return one;
    const after=back+named[0].length,open=skip(code,after),explicit=!!named[1];
    const generic=code[open]==='<'?typeEnd(code,back+named[0].length-named[2].length):open;
    if(named[2]==='this')return {...one,kind:'var',name:'this[]',type:shape,explicit,value:''};
    if(code[skip(code,generic)]==='('&&!kind)return {...one,...callable(skip(code,generic),to),returns:shape==='void'?'':shape,kind:'func',name:named[2],explicit};
    // int a = 1, b = 2;는 두 변수다.
    const from=back+named[0].length-named[2].length,isField=code[stop]===';'||code[stop]==='='&&!isArrow;
    const pieces=isField?commas(code.slice(from,to-1),strings.slice(from,to-1)):[strings.slice(from,stop)];
    const list=pieces.map(piece=>{const [,name,value='']=piece.match(new RegExp(`^@?(${W})\\s*(?:\\[[^\\]]*\\]\\s*)?(?:=\\s*([\\s\\S]*))?`,'u'))||['',named[2]];
      return {...one,kind:kind==='event'?'signal':kind==='const'?'const':'var',name,type:shape,value:squeeze(value),explicit,isProperty:!isField};});
    return {...list[0],others:list.slice(1)};
  };
  const callable=(open,to)=>{
    open=code.indexOf('(',open);
    const last=close(code,open)-1,wants=commas(code.slice(open+1,last),strings.slice(open+1,last)).map(squeeze);
    return {params:wants,names:wants.map(one=>(one.replace(/\s*=[^=>][\s\S]*$/,'').match(new RegExp(`(${W})$`,'u'))||[])[1]),returns:''};
  };
  const inside=(owner,at,end)=>{
    let before=at;
    for(at=skip(code,at);at<end;before=at,at=skip(code,at)){
      if(code[at]===';'){at++;continue;}
      const one=declaration(at,end,before,owner.name);
      if(one.kind)owner.members.push(one,...one.others||[]);
      at=one.end;
    }
  };
  const block=(at,end,space)=>{
    let before=at;
    for(at=skip(code,at);at<end;before=at,at=skip(code,at)){
      const rest=code.slice(at),using=rest.match(/^(global\s+)?using\s+(static\s+)?([^;(]+);/),named=rest.match(/^namespace\s+([\p{L}\p{N}_.\s]+?)\s*([{;])/u);
      if(code[at]===';'){at++;continue;}
      if(using){
        const alias=using[3].match(/^([\p{L}\p{N}_]+)\s*=\s*([\s\S]+)$/u);
        if(alias)scope.aliases.set(alias[1],squeeze(alias[2]));
        else (using[2]?scope.statics:using[1]?scope.globals:scope.usings).push(using[3].replace(/\s|global::/g,''));
        at+=using[0].length;
        continue;
      }
      if(named){
        const name=(space?space+'.':'')+named[1].replace(/\s/g,'');
        if(named[2]===';'){block(at+named[0].length,end,name);return;}
        const open=at+named[0].length-1,to=close(code,open);
        block(open+1,to-1,name);
        at=to;
        continue;
      }
      if(/^\[\s*(?:assembly|module)\s*:/.test(rest)){at=close(code,at);continue;}
      const one=declaration(at,end,before,'');
      if(one.kind)units.push(unitOf(one,space));
      else loose.push([at,one.end,before]);
      at=one.end;
    }
  };
  const sourceOf=one=>{
    const from=starts[lineAt(one.start)-1],margin=text.slice(from,one.start);
    const body=text.slice(/^\s*$/.test(margin)?from:one.start,one.end).split('\n').filter(line=>!line.trimStart().startsWith('///'));
    return body.map(line=>line.startsWith(margin)?line.slice(margin.length):line.trimStart()).join('\n').trimEnd();
  };
  const memberOf=(one,owner)=>{
    const open=['public','internal','protected'].some(word=>one.modifiers.has(word))&&!(one.modifiers.has('private'))||owner.kind==='interface'&&!one.modifiers.has('private');
    const kind={class:'class',struct:'class',record:'class',interface:'class',delegate:'class',enum:'enum'}[one.kind]||one.kind,[first,more]=told(one.doc);
    const member={kind,name:one.name,line:one.line,static:one.static,inside:!open&&!/\[[^\]]*\bSerialize(?:Field|Reference)\b/.test(one.attributes),
      comment:parts(squeeze(first+' '+more)),inherits:one.modifiers.has('override')||/<inheritdoc\b/.test(one.doc),isRuntime:!!one.byRuntime,note:one.byRuntime||'',
      source:sourceOf(one),code:code.slice(one.start,one.end),scope,params:one.params,names:one.names,returns:one.returns||'',type:one.type||'',value:one.value||'',
      extends:one.bases?.[0]?simple(one.bases[0]):'',members:[]};
    if(kind==='class'&&one.kind!=='delegate')member.members=membersOf(one);
    if(one.kind==='enum'&&one.values)member.value=squeeze(code.slice(...one.values)).replace(/,$/,'');
    if(kind==='func'&&!one.isMaker&&!open)member.explicit=one.explicit;
    return member;
  };
  const membersOf=one=>{
    const list=one.members.map(item=>memberOf(item,one));
    // record의 괄호 안에 적은 것은 공개 변수다.
    if(one.kind==='record'&&one.params)list.unshift(...commas(...one.params).map(squeeze).map(param=>{
      const found=param.replace(/\s*=[^=>][\s\S]*$/,'').match(new RegExp(`^(?:\\[[^\\]]*\\]\\s*)*([\\s\\S]*?)\\s*(${W})$`,'u'))||['','',param];
      return {kind:'var',name:found[2],line:one.line,static:false,inside:false,comment:parts(paramWords(one.doc,found[2])),source:param,code:found[1],scope,type:found[1],value:'',members:[],note:'',
        howTo:`${one.name}의 주석에 <param name="${found[2]}">으로 적는다`};
    }));
    const count=new Map();
    for(const item of list)count.set(item.name,(count.get(item.name)||0)+1);
    for(const item of list)if(count.get(item.name)>1&&item.kind==='func')item.overload=`(${(item.params||[]).map(param=>squeeze(param).replace(/\s+\S+(\s*=.*)?$/,'')).join(', ')})`;
    return list;
  };
  const unitOf=(one,space)=>{
    const [doc,avoids]=avoidsOf(one.doc),[purpose,about]=told(doc),members=one.kind==='delegate'?[]:membersOf(one);
    if(one.kind==='enum'&&one.values){
      let from=one.values[0];
      for(const piece of code.slice(...one.values).split(',')){
        const name=piece.replace(/\[[^\]]*\]/g,'').match(NAME),at=from+(name?piece.lastIndexOf(name[0],piece.length):0);
        if(name)members.push({kind:'const',name:name[0],line:lineAt(from+piece.search(/\S/)),static:false,inside:false,comment:parts(squeeze(told(docs(from,at)).join(' '))),source:squeeze(piece),code:'',scope,type:'',
          value:squeeze(piece.slice(piece.indexOf('=')+1&&piece.indexOf('=')+1||piece.length)),members:[],note:'',free:true});
        from+=piece.length+1;
      }
    }
    return {name:one.name,generic:one.generic||'',space,kind:one.kind,partial:one.modifiers.has('partial'),file,line:one.line,purposeLine:one.line,extends:one.bases[0]?simple(one.bases[0]):'',bases:one.bases,
      heads:[{scope,space,code:one.head+(one.params&&one.params[0]&&typeof one.params[0]==='string'?' '+one.params[0]:'')+(one.kind==='enum'&&one.values?'{'+code.slice(...one.values)+'}':''),attributes:one.attributes}],purpose:parts(purpose),about:parts(about),avoids:parts(avoids),
      lines:text.slice(one.start,one.end).split('\n').filter(line=>!line.trimStart().startsWith('///')).length,members};
  };
  block(0,code.length,'');
  // 클래스 없이 바로 적은 문장은 프로그램의 시작이다.
  if(loose.length){
    const [from,to]=[loose[0][0],loose.at(-1)[1]],body=text.slice(from,to),[doc,avoids]=avoidsOf(docs(loose[0][2],from)),[purpose,about]=told(doc);
    units.unshift({name:nameOf(file).replace(/[^\p{L}\p{N}_]/gu,'_'),space:'',kind:'class',partial:false,file,line:lineAt(from),purposeLine:lineAt(from),extends:'',bases:[],heads:[],purpose:parts(purpose),about:parts(about),avoids:parts(avoids),
      lines:body.split('\n').length,members:[{kind:'func',name:'시작',line:lineAt(from),static:false,inside:false,comment:[],note:'프로그램을 켜면 실행된다.',isRuntime:true,source:body,code:loose.map(([a,b])=>code.slice(a,b)).join('\n'),scope,params:[],names:[],returns:'',members:[]}]});
  }
  return {units,skipped};
}

const simple=name=>name.replace(/<[\s\S]*$/,'').replace(/\([\s\S]*$/,'').trim().split(/::|\./).at(-1);

function settle(units,{keepInside}){
  const byName=new Map();
  for(const unit of units)byName.set(unit.name,byName.has(unit.name)?null:unit);
  const root=unit=>{let name=unit.extends;for(let i=0;i<50&&byName.get(name);i++)name=byName.get(name).extends;return name;};
  const visit=(list,base)=>{
    for(const member of list){
      if(member.kind==='func'&&ENGINE[member.name]&&ENGINE_BASES.has(base)){member.note=ENGINE[member.name];member.byEngine=true;member.inside=false;}
      else if(!plain(member.comment)&&member.inherits)member.note='물려받은 설명을 따른다.';
      const quiet=member.free||member.byEngine||member.isRuntime||member.inherits||member.explicit;
      member.needs=!quiet&&!(member.inside&&(member.kind==='func'||!keepInside));
      visit(member.members,member.extends);
    }
  };
  for(const unit of units)visit(unit.members,root(unit));
}

// 유니티는 asmdef마다 따로 컴파일한다. 참조하지 않은 쪽의 형식은 이름이 같아도 안 보인다.
// asmdef가 없는 코드는 유니티가 정한 묶음(보통, Editor 폴더, Plugins 폴더)에 들어간다. asmdef가 하나도 없으면 null.
function assemblies(root,files,{text,broken}){
  const made=new Map(),byGuid=new Map(),spots=new Map();
  const parse=file=>{
    try{return JSON.parse(text(file)??'{}');}
    catch(error){broken(file,error.message);return {};}
  };
  const spot=folder=>{
    if(spots.has(folder))return spots.get(folder);
    const names=fs.readdirSync(path.join(root,folder)).filter(name=>/\.asm(?:def|ref)$/i.test(name)).sort(),up=path.posix.dirname(folder);
    let found=null;
    if(names.length){
      const file=path.posix.join(folder,names[0]),read=parse(file);
      if(/ref$/i.test(file))found=read.reference||file;
      else{
        found=read.name||file;
        made.set(found,{refs:read.references||[],isOpen:read.autoReferenced!==false});
        const guid=fs.existsSync(path.join(root,file+'.meta'))&&text(file+'.meta')?.match(/^guid:\s*(\w+)/m);
        if(guid)byGuid.set('GUID:'+guid[1],found);
      }
    }
    else if(folder!=='.')found=spot(up);
    spots.set(folder,found);
    return found;
  };
  const homes=new Map(files.map(file=>[file,spot(path.posix.dirname(file))]));
  if(!made.size)return null;
  const real=name=>byGuid.get(String(name).replace(/^guid:/i,'GUID:'))||name;
  const sees={main:['main','first'],first:['first'],editor:['editor','main','first','firstEditor'],firstEditor:['firstEditor','first']};
  const home=file=>{
    if(homes.get(file))return real(homes.get(file));
    const isFirst=/^Assets\/(?:Plugins|(?:Pro )?Standard Assets)\//i.test(file),isEditor=/(?:^|\/)Editor\//.test(file);
    return '*'+(isFirst?isEditor?'firstEditor':'first':isEditor?'editor':'main');
  };
  const canSee=(from,to)=>from===to||(from.startsWith('*')
    ?to.startsWith('*')?sees[from.slice(1)].includes(to.slice(1)):made.get(to)?.isOpen!==false
    :(made.get(from)?.refs||[]).some(one=>real(one)===to));
  return {home,canSee};
}

// 이름만으로는 어느 형식인지 모를 수 있다. 네임스페이스와 using을 보고 고르고, 그래도 둘 이상이면 고르지 않고 남긴다.
function connect(units,{canSee=()=>true}={}){
  const byName=new Map(),byFull=new Map(),methods=new Map(),links=[],unresolved=[],put=(map,key,one)=>map.set(key,[...map.get(key)||[],one]);
  const globals=new Map(),reach=(from,list)=>list.filter(one=>canSee(from.assembly,one.assembly));
  for(const unit of units)for(const one of [...unit.heads,...unit.members])for(const space of one.scope?.globals||[])put(globals,unit.assembly,space);
  for(const unit of units){
    unit.arity=unit.generic?unit.generic.split(',').length:0;
    put(byName,unit.name,unit);
    put(byFull,unit.full,unit);
    for(const member of unit.members)if(member.kind==='func')put(methods,member.name,{unit,isExtension:/^(?:\[[^\]]*\]\s*)*(?:(?:ref|in|scoped)\s+)*this\s/.test(member.params?.[0]||'')});
  }
  // 가까운 네임스페이스부터 본다. 안쪽, 바깥쪽, using 순서다.
  const seen=(unit,scope)=>{
    const near=[];
    for(let space=unit.space;space;space=space.includes('.')?space.slice(0,space.lastIndexOf('.')):'')near.push([space]);
    return [...near,[''],[...scope.usings,...scope.globals,...globals.get(unit.assembly)||[]]];
  };
  const fit=(list,arity)=>arity===null?list:list.filter(one=>one.arity===arity);
  const pick=(name,unit,scope,arity)=>{
    const all=reach(unit,fit(byName.get(name)||[],arity));
    for(const spaces of all.length?seen(unit,scope):[]){
      const found=all.filter(one=>spaces.includes(one.space));
      if(found.length)return found;
    }
    return [];
  };
  for(const unit of units){
    const own=new Set([...every(unit.members)].map(([,one])=>one.name)),add=(found,name,at)=>{
      const others=found.filter(one=>one!==unit);
      if(found.length===1&&others.length)links.push({from:unit.id,to:others[0].id,at});
      else if(found.length>1)unresolved.push({from:unit.id,name,at,among:found.map(one=>one.id)});
    };
    const look=(code,scope,at)=>{
      const done=new Set();
      for(const found of code.matchAll(/(?<![\p{L}\p{N}_@])(?:global::)?([\p{L}_][\p{L}\p{N}_]*(?:\s*\.\s*[\p{L}_][\p{L}\p{N}_]*)*)/gu)){
        const chain=found[1].replace(/\s/g,'').split('.'),before=code.slice(Math.max(0,found.index-200),found.index).trimEnd(),after=code.slice(found.index+found[0].length,found.index+found[0].length+400);
        const isMember=before.endsWith('.')&&!before.endsWith('..'),last=(isMember?chain:chain.slice(1)).at(-1);
        // 점 뒤의 이름은 형식이 아니라 멤버다. 확장 메서드면 그것을 가진 클래스와 이어진다.
        if(last&&/^\s*[(<]/.test(after)&&methods.has(last)&&!done.has('.'+last)){
          done.add('.'+last);
          const all=methods.get(last).filter(one=>canSee(unit.assembly,one.unit.assembly)),usable=all.filter(one=>one.isExtension&&seen(unit,scope).flat().includes(one.unit.space)).map(one=>one.unit);
          if(usable.length)add([...new Set(all.some(one=>!one.isExtension)?all.map(one=>one.unit):usable)],last,at);
        }
        if(isMember)continue;
        const name=chain[0],isPlain=chain.length===1,shape=angles(after,skip(after,0)),arity=!isPlain?null:after[skip(after,0)]==='<'&&shape>skip(after,0)?commas(after.slice(skip(after,0)+1,shape-1)).length||after.slice(skip(after,0)+1,shape-1).split(',').length:0;
        const isTag=/(?:^|[;{}(,\]>])\s*\[\s*(?:\p{L}+\s*:\s*)?$/u.test(before)||/(?:^|[;{}(,\]>])\s*\[[^\[\]]*,$/.test(before)&&/^\s*[(,\]]/.test(after),key=chain.join('.')+'`'+arity+(isTag?'[':'');
        if(done.has(key))continue;
        // 이름을 붙여 넘기는 값이나 대입하는 변수는 형식이 아니다.
        if(isPlain&&(/^\s*=(?![=>])/.test(after)||/^\s*:(?!:)/.test(after)&&/[(,]$/.test(before)))continue;
        if(isPlain&&own.has(name)&&!isTag&&!(/(?:\b(?:new|is|as|typeof\s*\(|default\s*\()|[<(,:])$/.test(before)&&!/^\s*[).,;(]/.test(after)||/^\s*(?:<[^;(){}]*>)?\s*(?:\[[\s,]*\])?\??\s+[\p{L}_]/u.test(after)))continue;
        done.add(key);
        if(scope.aliases.has(name)){look(scope.aliases.get(name),{...scope,aliases:new Map()},at);continue;}
        let picked=isTag&&isPlain?pick(name+'Attribute',unit,scope,null):[];
        if(!picked.length)picked=pick(name,unit,scope,arity);
        // 네임스페이스까지 적은 이름. Shop.Items.Book.Make처럼 뒤에 멤버가 붙을 수 있다.
        for(let size=chain.length;size>1&&!picked.length;size--)for(const [space] of [[''],...seen(unit,scope).slice(0,-1)])
          if(!picked.length)picked=['','Attribute'].slice(0,isTag?2:1).flatMap(tail=>reach(unit,byFull.get((space?space+'.':'')+chain.slice(0,size).join('.')+tail)||[]));
        if(!picked.length&&!own.has(name))picked=scope.statics.flatMap(full=>reach(unit,byFull.get(full)||[])).filter(one=>one.members.some(member=>member.name===name));
        add(picked,name,at);
      }
    };
    for(const head of unit.heads){look(head.attributes,head.scope,'선언');look(head.code,head.scope,'선언');}
    for(const member of unit.members)if(member.code)look(member.code,member.scope,member.name);
  }
  return {links,unresolved};
}

module.exports={
  id:'csharp',extensions:['.cs'],moduleFile:'_module.cs',
  skipFolder:/^(?:bin|obj)$/i,skipFile:/\.(?:g|g\.i|designer|generated)\.cs$|^AssemblyInfo\.cs$/i,skipText:/^\s*\/\/\s*<auto-generated/m,
  words:{signal:'이벤트',var:'변수',func:'메서드',const:'상수',enum:'enum',class:'안에 든 형식'},
  engine:'엔진이 부르는 메서드',insideRule:'private이라 밖에서 부르지 못한다',
  highlight:{text:'\\$?@?"(?:\\\\.|[^"\\\\\\n])*"',comment:'//[^\\n]*',words:'public|private|protected|internal|static|readonly|const|virtual|override|abstract|sealed|async|await|partial|class|struct|interface|enum|record|event|delegate|void|int|float|double|bool|string|object|var|new|return|if|else|for|foreach|in|while|do|switch|case|default|break|continue|throw|try|catch|finally|using|namespace|this|base|null|true|false|is|as|out|ref|params|get|set|init|where|yield|lock|typeof|nameof'},
  commentLine:line=>{const found=line.match(/^\s*\/\/\/?\s?(.*)$/);return found?found[1].trimEnd():null;},
  tagLine:tag=>'// '+tag,docLine:line=>('// '+line).trimEnd(),
  howUnit:'바로 위에 /// <summary>로 용도를 적는다',howMember:'바로 위에 /// <summary>로 설명을 적는다',
  howAvoids:'<remarks>에 "하지 않는 일: "로 시작하는 줄을 적는다',
  read,settle,connect,parts,mask,assemblies,
};
