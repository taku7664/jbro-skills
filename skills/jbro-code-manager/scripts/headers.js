'use strict';

// @file headers.js: 파일 하나의 주석에서 헤더를 읽고, 누구의 것인지와 어느 코드를 가리키는지 정한다
// 하지 않는 일: 다른 파일은 보지 않는다. 여러 파일에 나눠 적은 클래스는 [project.js]가 합친다.
const {split}=require('./languages');
const {squeeze,bare,last,avoidsOf}=require('./words');

// @var KINDS: 코드 파일에 적을 수 있는 헤더. @module은 폴더 설명에만 적어서 없다
const KINDS=new Set(['file','class','func','var','event']);
// 비슷하게 잘못 적기 쉬운 말
const ALIKE={function:'func',fn:'func',method:'func',api:'func',def:'func',const:'var',constant:'var',variable:'var',property:'var',prop:'var',field:'var',member:'var',attribute:'var',
  signal:'event',struct:'class',interface:'class',enum:'class',type:'class',record:'class',trait:'class',arg:'param',argument:'param',parameter:'param'};
const SHAPE=/^(.+?):(?:\s+(.*))?$/;

// 이어진 주석을 한 덩어리로 모은다. 줄마다 기호를 떼고 들여 쓴 칸 수를 남긴다.
function runsOf(text,parted,starts){
  const lineAt=at=>{let low=0,high=starts.length;while(high-low>1){const mid=(low+high)>>1;if(starts[mid]<=at)low=mid;else high=mid;}return low;};
  const width=space=>space.replace(/\t/g,'    ').length,runs=[];
  for(const {from,to,mark} of parted.comments){
    const first=lineAt(from),before=text.slice(starts[first],from),isBeside=/\S/.test(parted.plain.slice(starts[first],from)),indent=width(before.match(/^\s*/)[0]);
    const body=mark[1]?text.slice(from+mark[0].length,to).replace(/\*\/$|\]\]$|#>$|-\}$/,''):text.slice(from+mark[0].length,to);
    const words=mark[1]?body.split('\n').map((line,i)=>(i?line.replace(/^\s*\*+(?!\/)\s?|^\s+/,''):line.replace(/^[*!]*\s?/,'')).trimEnd())
      :[body.replace(mark[0]==='#'?/^[#!]+/:mark[0]==='--'?/^[-!|]+/:/^[/!]+/,'').replace(/^\s/,'').trimEnd()];
    const lines=words.map((words,i)=>({words,line:first+i,indent})),end=first+words.length-1,prev=runs.at(-1);
    if(!isBeside&&prev&&!prev.isBeside&&first<=prev.end+1){prev.lines.push(...lines);prev.end=end;}
    else runs.push({lines,start:first,end,isBeside,isBlock:!!mark[1]});
  }
  return runs;
}

// 덩어리에서 헤더를 읽는다. 헤더 뒤에 이어지는 줄은 그 헤더의 설명이다.
function entriesOf(run,wrong){
  const found=[],orphans=[],isOther=run.lines.some(one=>/^\s*[@\\]brief\b/.test(one.words));
  let now=null,into=null;
  for(const {words,line,indent} of run.lines){
    const tag=words.trim().match(/^@([\p{L}][\p{L}\p{N}_-]*)(?:\s+(.*))?$/u);
    if(!tag){if(into)into.push(words);continue;}
    const [,kind,given='']=tag,rest=given.trim(),shape=rest.match(SHAPE),own=Object.hasOwn(ALIKE,kind)?ALIKE[kind]:'';
    if(kind==='param'){
      if(!shape||/[\s{]/.test(shape[1])){into=null;continue;}
      if(!now){orphans.push([line,shape[1]]);into=null;continue;}
      into=[shape[2]||''];
      now.params.push({name:shape[1],lines:into,line});
      continue;
    }
    now=into=null;
    // 다른 도구가 쓰는 표시는 건드리지 않는다. 자바스크립트의 @class나 @var {형식}, C++의 @file 뒤에 @brief를 적는 방법이 그렇다.
    if(rest.startsWith('{')||!shape&&isOther)continue;
    if(own&&shape&&!/\s/.test(shape[1])){wrong(line,kind+':'+shape[1],`@${kind}라는 헤더는 없다: ${shape[1]}`,`@${own} ${rest}로 적는다`);continue;}
    if(kind==='module'&&shape){wrong(line,'module:'+shape[1],`@module은 코드 파일에 적지 않는다: ${shape[1]}`,'그 폴더의 _module.md에 적는다');continue;}
    if(!KINDS.has(kind)||!rest&&run.isBlock)continue;
    if(!rest||!shape&&/\s/.test(rest)){wrong(line,kind+':'+(rest||line),`@${kind} 뒤에 이름과 설명이 없다`,`@${kind} 이름: 설명으로 적는다. 이름 뒤에 콜론과 빈칸을 넣는다`);continue;}
    into=shape?[shape[2]||'']:[];
    now={kind,name:(shape?shape[1]:rest).trim(),isNameOnly:!shape,lines:into,params:[],line,indent};
    found.push(now);
  }
  // 헤더를 아예 안 쓰는 주석의 @param은 다른 도구의 것이다.
  if(found.length)for(const [line,name] of orphans)wrong(line,'param:'+name,`@param ${name}이 어느 함수의 것인지 모른다`,'설명할 함수의 @func 바로 아래에 적는다');
  return found;
}

// 헤더 바로 아래에 있는 선언 한 문장. 앞에 붙은 표시와 전처리 줄은 건너뛴다.
function headOf(code,plain,name,lang){
  let at=0;
  const pass=pattern=>{pattern.lastIndex=at;const hit=pattern.exec(code);if(hit)at=pattern.lastIndex;return !!hit;};
  const over=()=>{let depth=0;for(;at<code.length;at++){if('([{'.includes(code[at]))depth++;else if(')]}'.includes(code[at])&&!--depth){at++;return;}}};
  for(;;){
    pass(/\s+/y);
    if(lang.hasDirectives&&pass(/#[^\n]*/y))continue;
    if(pass(/@[\p{L}_][\p{L}\p{N}_.:]*/uy)){if(code[at]==='(')over();continue;}
    if(['csharp','cpp','rust','php'].includes(lang.id)&&(code[at]==='['||code.startsWith('#[',at))){over();continue;}
    if(lang.id==='cpp'&&/^template\s*</.test(code.slice(at,at+24))){let depth=0;for(;at<code.length;at++){if(code[at]==='<')depth++;else if(code[at]==='>'&&!--depth){at++;break;}}continue;}
    break;
  }
  const from=at,said=nameIn(name);
  let depth=0,turns=0,signs=false;
  for(;at<code.length;at++){
    const sign=code[at];
    if(sign==='('||sign==='['){depth++;signs=true;}
    else if(sign===')'||sign===']')depth--;
    else if(sign==='{'){if(depth||/^(?:export\s+)?(?:const|let|var)\s*$/.test(code.slice(from,at))||/\bimport\s*$/.test(code.slice(from,at)))depth++;else break;}
    else if(sign==='}'){if(!depth)break;depth--;}
    else if(depth)continue;
    else if(sign===';')break;
    else if(sign==='=')signs=true;
    else if(sign==='\n'){
      const line=code.slice(from,at);
      if(said(line)&&!/[,=(|&+]\s*$/.test(line)||signs&&!/[,=(|&+]\s*$/.test(line)||++turns>8)break;
    }
  }
  return {code:code.slice(from,at),plain:squeeze(plain.slice(from,at)).replace(/\s*(?:=|=>|:)$/,'')};
}

// typedef struct { … } Cart; 처럼 이름이 묶음 뒤에 있을 때 그 이름
function nameAfter(code,at){
  let depth=0;
  for(at=code.indexOf('{',at);at>=0&&at<code.length;at++){
    if(code[at]==='{')depth++;
    else if(code[at]==='}'&&!--depth)return ' '+code.slice(at+1,code.indexOf(';',at)+1||code.length).replace(/;$/,'').trim();
  }
  return '';
}

// @func nameIn: 그 이름이 코드에 낱말로 나오는지 보는 함수를 만든다
function nameIn(name){
  const word=last(name);
  if(/^[\p{L}\p{N}_$]+$/u.test(word)){
    const found=new RegExp('(?<![\\p{L}\\p{N}_$])'+word.replace(/\$/g,'\\$')+'(?![\\p{L}\\p{N}_$])','u');
    return code=>found.test(code);
  }
  const tight=word.replace(/\s+/g,'');
  return code=>code.replace(/\s+/g,'').includes(tight);
}

// @func read: 파일 하나를 읽어 {units, stray, problems, code, plain, strings, hasCode}를 돌려준다
// unit은 `@class`나 `@file` 하나이고 stray는 다른 파일에 있는 클래스의 멤버다. 줄 번호는 모두 1부터다.
// @param lang: 이 파일의 언어. [languages.js]의 languageOf가 준 것
function read(file,text,lang){
  const parted=split(text,lang,file),{code,plain,strings}=parted,starts=[0],problems=[],units=[],stray=[];
  for(let at=text.indexOf('\n');at>=0;at=text.indexOf('\n',at+1))starts.push(at+1);
  const wrong=(line,name,message,fix)=>problems.push({name,line:line+1,message,fix});
  const runs=[];
  for(const run of runsOf(text,parted,starts)){const heads=entriesOf(run,wrong);if(heads.length)runs.push({...run,heads});}
  const slice=(all,from,to)=>all.slice(starts[from]??text.length,to<starts.length?starts[to]:text.length);
  // 안에 있을수록 뒤에 온다. script는 파일이 곧 클래스인 언어의 그 클래스다.
  let open=[],base=null,script=null;
  const inside=indent=>{if(lang.scope!=='flat')while(open.length&&!open.at(-1).isWide&&open.at(-1).indent>=indent)open.pop();return open.at(-1)?.unit||script||base;};
  runs.forEach((run,i)=>{
    const from=run.isBeside?run.start:run.end+1,next=runs[i+1],to=next?next.start+(next.isBeside&&next.start===from?1:0):starts.length;
    const body=slice(code,from,Math.max(from,to)),words=slice(plain,from,Math.max(from,to));
    run.heads.forEach((head,n)=>{
      const {kind,line,indent}=head,isUnit=kind==='class'||kind==='file';
      const span={file,from:from+1,to:Math.max(from,to),code:n===run.heads.length-1?body:'',member:null};
      const found=headOf(body,words,head.name,lang);
      if(lang.id==='cpp'&&/^typedef\b/.test(found.code)&&!nameIn(head.name)(found.code)){const named=nameAfter(code,starts[from]??code.length);found.code+=named;found.plain+=named;}
      const isThere=nameIn(head.name)(found.code);
      if(isUnit){
        const [rest,avoids]=avoidsOf(head.lines.join('\n').trim()),[purpose='',...about]=rest.split(/\n\s*\n/);
        const outer=kind==='class'?inside(indent):null,isInner=!!outer&&outer.kind==='class'&&!head.isNameOnly;
        const given=bare(head.name),name=isInner&&!given.includes('.')&&given!==bare(outer.name)?bare(outer.name)+'.'+head.name:head.name;
        const unit={kind,name,file,line:line+1,lang:lang.id,isNameOnly:head.isNameOnly,purpose:squeeze(purpose),avoids,about:squeeze(about.join(' ')),params:head.params,members:[],spans:[span],isThere,head:found};
        const same=head.isNameOnly&&units.find(one=>one.kind===kind&&bare(one.name)===given);
        if(same){same.spans.push(span);}else units.push(unit);
        if(kind==='file'){open=[];base=same||unit;}
        else if(lang.scope==='script'&&!script){script=same||unit;open=[];}
        else{
          if(lang.scope==='flat')open=[];
          open.push({unit:same||unit,indent,isWide:head.isNameOnly});
        }
        return;
      }
      const member={kind,name:head.name,file,line:line+1,at:from+1,isBeside:run.isBeside,comment:squeeze(head.lines.join(' ')),params:head.params.map(one=>({name:one.name,line:one.line+1,comment:squeeze(one.lines.join(' '))})),isThere,head:found,code:span.code};
      span.member=member;
      const given=bare(head.name),cut=/^operator\b/.test(given)?-1:given.lastIndexOf('.',/\boperator\b/.test(given)?given.search(/\boperator\b/)-1:undefined),place=inside(indent);
      if(cut>0){
        const owner=given.slice(0,cut),near=units.find(one=>one.kind==='class'&&(bare(one.name)===owner||last(one.name)===last(owner)));
        member.short=given.slice(cut+1);
        if(near){member.name=member.short;near.members.push(member);near.spans.push(span);return;}
        // 다른 파일에 있는 클래스일 수도, 이름공간일 수도 있다. 합칠 때 정한다.
        member.wants=owner;
      }
      if(place){place.members.push(member);place.spans.push(span);}
      else if(member.wants)stray.push({member,span});
      else wrong(line,kind+':'+head.name,`@${kind} ${head.name}의 주인이 없다`,`클래스 안에 있으면 그 클래스에 @class를 달고, 밖에 있으면 앞에 "@file ${file.split('/').at(-1)}: 설명"을 적는다`);
    });
  });
  return {units,stray,problems,code,plain,strings,comments:parted.comments,starts,hasCode:/\S/.test(code)};
}

module.exports={read,nameIn,KINDS};
