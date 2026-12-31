'use strict';

// @file links.js: 코드에 나온 클래스 이름과 파일 경로로 누가 누구를 쓰는지 찾는다
// 하지 않는 일: 코드를 해석하지 않는다. 이름이 겹쳐서 못 가리면 지어내지 않고 남긴다.
const path=require('node:path').posix;
const {bare,last}=require('./words');

const WORD=/[\p{L}_$][\p{L}\p{N}_$]*/gu;
// C#은 속성과 인자에 클래스와 같은 이름을 자주 붙인다. `글 이름;`처럼 선언한 이름은 클래스로 보지 않는다.
const NOT_TYPE=new Set('new return is as in out ref case class struct record interface enum throw where typeof await not or and else delegate using namespace goto yield nameof default sizeof'.split(' '));
const propertiesOf=code=>new Set([...code.matchAll(/([\p{L}_][\p{L}\p{N}_]*)[>\]?]*\s+([\p{L}_][\p{L}\p{N}_]*)\s*(?=[,)=;{])/gu)].filter(hit=>!NOT_TYPE.has(hit[1])&&hit[1]!==hit[2]).map(hit=>hit[2]));
// 그런 이름이라도 글이 올 자리에 있으면 클래스다. `목록<이름>`, `new 이름`, `이름 변수`가 그렇다.
const isTyped=(before,after)=>/(?:\b(?:new|is|as)\s+|[<:]\s*|\btypeof\s*\(\s*)$/.test(before)&&!/^\s*\./.test(after)||/^(?:<[^<>]*>)?(?:\?|\[\])*\s+(?!is\b|as\b|and\b|or\b|with\b|switch\b|in\b)[\p{L}_]/u.test(after);
// 이름공간이 있는 언어. 불러오지 않은 이름공간의 클래스는 이름이 같아도 보이지 않는다.
const spaceOf=code=>code.match(/^[ \t]*(?:namespace|package)[ \t]+([\w.]+)/m)?.[1]||'';
const usingOf=code=>[...code.matchAll(/^[ \t]*(?:global[ \t]+)?(?:using|import)[ \t]+(?:static[ \t]+)?(?:\w+[ \t]*=[ \t]*)?([\w.]+)/gm)].map(hit=>hit[1]);
// 확장자를 안 적은 경로에 붙여 볼 것
const TAILS=['','.js','.ts','.tsx','.jsx','.mjs','.cjs','.py','.lua','.dart','.php','.rb','/index.js','/index.ts','/index.tsx','/__init__.py'];

// 파일이 가리키는 다른 파일. 문자열 속 경로와, 따옴표 없이 적는 파이썬 import와 C++ #include를 본다.
function pathsOf(file,read,lang,find){
  const found=new Map(),here=path.dirname(file),add=(target,at)=>{if(target&&target!==file&&!found.has(target))found.set(target,at);};
  // 불러오는 문장이 따로 있는 언어는 그 문장에 있는 경로만 본다. 나머지는 경로처럼 생긴 문자열을 모두 본다.
  const BEFORE={script:/(?:\b(?:from|import)|\b(?:require|import|URL|Worker|importScripts)\s*\()\s*$/,include:/^[ \t]*#[ \t]*include[ \t]*$/m,python:/$^/}[lang.imports];
  for(const {from,to} of read.strings){
    if(to-from>300||BEFORE&&!BEFORE.test(read.code.slice(Math.max(0,from-40),from)))continue;
    const words=read.text.slice(from,to).replace(/^[^"'`<[(]*["'`<[(]+|["'`>\])]+$/g,'').replace(/^res:\/\//,'/').replace(/\\/g,'/');
    if(!/^[\w@.~/ \p{L}-]+$/u.test(words)||!/[/.]/.test(words))continue;
    add(find(here,words)||lang.imports==='include'&&find(here,words.replace(/^(?:\.\.?\/)+/,'')),from);
  }
  if(lang.imports==='include')for(const hit of read.code.matchAll(/^[ \t]*#[ \t]*include[ \t]*<([^>\n]+)>/gm))add(find(here,hit[1]),hit.index);
  if(lang.imports==='python'){
    const names=text=>text.replace(/[()\\]/g,' ').split(',').map(one=>one.trim().split(/\s+as\s+|\s/)[0]).filter(Boolean);
    const look=(dots,name,at)=>{
      const steps=name.split('.').filter(Boolean).join('/'),base=dots?path.join(here,'../'.repeat(dots.length-1)||'.'):'';
      return find(dots?base:here,(dots?'./':'')+(steps||'.')+(steps?'':'/'),!dots)||null;
    };
    for(const hit of read.code.matchAll(/(?:^|[;:])[ \t]*from[ \t]+(\.*)([\w.]*)[ \t]+import[ \t]+(\([^)]*\)|(?:[^\n\\;]|\\\n)*)/gm)){
      const [,dots,name,given]=hit;
      let isWhole=false;
      for(const one of names(given)){const target=look(dots,(name?name+'.':'')+one);if(target)add(target,hit.index);else isWhole=true;}
      if(isWhole)add(look(dots,name),hit.index);
    }
    for(const hit of read.code.matchAll(/(?:^|[;:])[ \t]*import[ \t]+([^\n;]+)/gm))for(const one of names(hit[1]))add(look('',one),hit.index);
  }
  return found;
}

// 경로로 파일을 찾는다. 가까운 곳부터 보고, 없으면 끝이 같은 파일이 하나일 때만 고른다.
function finderOf(files,roots){
  const all=new Set(files),byName=new Map();
  for(const file of files){const name=path.basename(file);byName.set(name,[...byName.get(name)||[],file]);}
  const swap=words=>/\.[mc]?jsx?$/.test(words)?[words,words.replace(/\.([mc]?)jsx?$/,'.$1ts'),words.replace(/\.[mc]?jsx?$/,'.tsx')]:[words];
  return (here,words,isModule=false)=>{
    const isNear=/^\.\.?(?:\/|$)/.test(words),tries=swap(words).flatMap(one=>TAILS.map(tail=>one+tail)),bases=isNear?[here]:words.startsWith('/')?['',...roots]:[here,'',...roots];
    for(const base of bases)for(const one of tries){
      const full=path.normalize(path.join(base,one)).replace(/^\.\//,'').replace(/^\//,'');
      if(all.has(full))return full;
    }
    if(isNear||!isModule&&!/\/|\.[a-z]+$/i.test(words))return null;
    // 앞쪽 폴더를 모르는 경로. 끝이 같은 파일이 여럿이면 폴더가 가장 많이 겹치는 것을 고르고, 그래도 여럿이면 버린다.
    const clean=words.replace(/^(?:[@~][\w-]*)?\//,''),ends=swap(clean).flatMap(one=>TAILS.map(tail=>'/'+one+tail));
    const hits=[...new Set(ends.flatMap(one=>(byName.get(path.basename(one))||[]).filter(file=>('/'+file).endsWith(one))))];
    if(hits.length<2)return hits[0]||null;
    const near=file=>{const a=file.split('/'),b=here.split('/');let same=0;while(a[same]===b[same]&&same<b.length)same++;return same;};
    const best=Math.max(...hits.map(near)),top=hits.filter(one=>near(one)===best);
    return top.length===1?top[0]:null;
  };
}

// @func connect: 모든 연결을 찾아 {links, unresolved}로 돌려준다. unresolved는 이름이 겹쳐 못 가린 것이다
// @param reads: 파일마다 읽은 결과. text, code, strings, lang이 들어 있다
// @param autoloads: 이름만으로 부를 수 있는 파일. 고도의 자동 로드다
function connect(units,reads,{roots=[],autoloads=new Map()}={}){
  const byFile=new Map(),byName=new Map(),links=[],unresolved=[],put=(map,key,one)=>map.set(key,[...map.get(key)||[],one]);
  for(const unit of units){
    for(const file of new Set(unit.spans.map(one=>one.file)))put(byFile,file,unit);
    // 안쪽 클래스는 같은 파일이거나 바깥 이름까지 적었을 때만 잇는다.
    if(unit.kind==='class')put(byName,last(unit.name),unit);
  }
  for(const [name,file] of autoloads)if(byFile.has(file)&&!byName.has(name))byName.set(name,[byFile.get(file)[0]]);
  // C#의 확장 메서드는 클래스 이름 없이 부른다.
  const extensions=new Map();
  for(const unit of units)for(const one of unit.members)if(one.kind==='func'&&/\(\s*this\b/.test(one.head.code))put(extensions,last(one.name),unit);
  const spaces=new Map(),shared=new Set();
  for(const [file,read] of reads)if(read.lang.hasNamespaces){
    spaces.set(file,{own:spaceOf(read.code),uses:new Set(usingOf(read.code))});
    for(const hit of read.code.matchAll(/^[ \t]*global[ \t]+using[ \t]+(?:static[ \t]+)?([\w.]+)/gm))shared.add(hit[1]);
  }
  const find=finderOf([...reads.keys()],roots);
  for(const [file,read] of reads){
    const mine=byFile.get(file);
    if(!mine)continue;
    const paths=pathsOf(file,read,read.lang,find),near=new Set([...paths.keys()].flatMap(one=>byFile.get(one)||[])),reached=new Set(),properties=read.lang.id==='csharp'?propertiesOf(read.code):null;
    const nearMembers=new Map([...near].filter(one=>one.kind==='file').map(one=>[one,new Set(one.members.map(member=>last(member.name)))]));
    const add=(unit,other,at)=>{if(unit!==other){links.push({from:unit.id,to:other.id,at});reached.add(other);}};
    const here=spaces.get(file),sees=one=>{
      const there=spaces.get(one.file)?.own;
      return !here||there===undefined||!there||here.own===there||here.own.startsWith(there+'.')||[here.uses,shared].some(uses=>uses.has(there)||uses.has(there+'.'+last(one.name)));
    };
    for(const unit of mine)for(const span of unit.spans){
      if(span.file!==file||!span.code)continue;
      const code=read.lang.noise?span.code.replace(read.lang.noise,one=>' '.repeat(one.length)):span.code,at=span.member?.name||'선언',done=new Set();
      for(const {0:word,index} of code.matchAll(WORD)){
        const before=code.slice(Math.max(0,index-60),index),isAfterDot=(read.lang.hasArrows?/(?:\.|::|->)\s*$/:/(?:\.|::)\s*$/).test(before)&&!/\.\.\s*$/.test(before);
        // 앞에 붙은 이름. `결제.Till`처럼 폴더 이름을 앞에 적었는지 볼 때 쓴다.
        const lead=isAfterDot?before.match(/([\p{L}_][\p{L}\p{N}_]*)\s*(?:\.|::)\s*$/u)?.[1]||'':'';
        const key=(isAfterDot?lead+'.':'')+word;
        if(done.has(key))continue;
        // 값을 넣는 속성 이름과 이름 붙인 인자
        if(properties&&(/[{,(]\s*$/.test(before)&&/^\s*(?:=(?![=>])|:(?!:))/.test(code.slice(index+word.length,index+word.length+9))))continue;
        if(isAfterDot&&extensions.has(word)&&/^\s*[(<]/.test(code.slice(index+word.length,index+word.length+9))){const all=extensions.get(word).filter(sees);if(all.length===1)add(unit,all[0],at);}
        // 경로로 가리킨 파일의 함수와 변수. 그 파일의 @file과 잇는다.
        for(const [other,names] of nearMembers)if(names.has(word))add(unit,other,at);
        const all=byName.get(word);
        if(!all||!isAfterDot&&properties?.has(word)&&!isTyped(before,code.slice(index+word.length,index+word.length+60)))continue;
        const inner=one=>one.kind==='class'&&bare(one.name).includes('.');
        done.add(key);
        const usable=all.filter(one=>near.has(one)||!isAfterDot&&sees(one)&&(!inner(one)||one.file===file)||isAfterDot&&inner(one)&&new RegExp(bare(one.name).split('.').slice(-2).join('\\s*(?:\\.|::)\\s*')+'(?![\\p{L}\\p{N}_])','u').test(code.slice(Math.max(0,index-80),index+word.length))
          ||isAfterDot&&!inner(one)&&(/::\s*$/.test(before)||[path.basename(path.dirname(one.file)),spaces.get(one.file)?.own.split('.').at(-1)].includes(lead)));
        if(!usable.length||usable.includes(unit))continue;
        // 같은 이름이 여럿이면 같은 파일, 경로로 가리킨 파일, 같은 폴더, 같은 모듈 순서로 고른다.
        const closer=[one=>one.file===file,one=>near.has(one),one=>path.dirname(one.file)===path.dirname(file),one=>one.module&&one.module===unit.module].map(test=>usable.filter(test)).find(one=>one.length)||usable;
        if(closer.length===1)add(unit,closer[0],at);
        else unresolved.push({from:unit.id,name:word,at,among:closer.map(one=>one.id)});
      }
    }
    // 경로로 가리켰는데 이름이 하나도 안 나온 파일. 그 파일의 대표와 잇는다.
    for(const [target,from] of paths){
      const theirs=byFile.get(target);
      if(!theirs||theirs.some(one=>reached.has(one)||mine.includes(one)))continue;
      const line=read.code.slice(0,from).split('\n').length,home=mine.find(unit=>unit.spans.some(span=>span.file===file&&span.from<=line&&line<=span.to))||mine.find(one=>one.kind==='file')||mine[0];
      const span=home.spans.find(one=>one.file===file&&one.from<=line&&line<=one.to);
      add(home,theirs.find(one=>one.kind==='file')||theirs[0],span?.member?.name||'가져오기');
    }
  }
  return {links,unresolved};
}

module.exports={connect};
