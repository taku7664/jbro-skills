'use strict';

// @file project.js: 설정, 폴더 설명, 코드, 흐름을 읽어 공통 형식 하나로 모은다
// 하지 않는 일: 파일을 쓰지 않고, 규격에 맞는지도 판단하지 않는다. 판단은 [check.js]가 한다.
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {languageOf}=require('./languages');
const headers=require('./headers');
const {connect}=require('./links');
const {MODULE_FILE,blank,moduleOf,nameModules,flowsOf}=require('./modules');
const {bare,last,parts,plain}=require('./words');

// @var SETTINGS: 설정 파일 이름
const SETTINGS='code-manager.json';
// @var DEFAULTS: 설정에 적지 않았을 때 쓰는 값
const DEFAULTS={title:'',roots:[],exclude:[],extensions:{},flows:'',output:'build/code-manager.html',commentsIn:'ko',bigClass:200,keepOutput:false};
const OLD=['language','insideVariables','showSource'],LIMIT={files:20000,bytes:2*1024*1024};
// @func hash: 글의 지문
const hash=text=>createHash('sha256').update(text).digest('hex');

// @func settings: 프로젝트 폴더의 설정을 읽는다. 없거나 틀렸으면 멈춘다
// @param roots: 설정 파일이 없는 작은 폴더에서 대신 쓸 코드 폴더 목록
function settings(root,roots=null){
  const file=path.join(root,SETTINGS),hasFile=fs.existsSync(file);
  if(!hasFile&&!roots)throw Error(`${SETTINGS}이 없습니다. 프로젝트 폴더가 맞는지 보고, 처음이면 init으로 시작하세요. 설정 없이 한 번만 보려면 --roots 코드폴더를 붙이세요.`);
  if(hasFile&&roots)throw Error(`${SETTINGS}이 있으면 --roots를 쓰지 않습니다. 코드 폴더는 그 파일의 roots에 적으세요.`);
  let given=roots&&{roots};
  if(hasFile)try{given=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));}
  catch(error){throw Error(`${SETTINGS}을 읽지 못했습니다. ${error.message}`);}
  if(!given||typeof given!=='object'||Array.isArray(given))throw Error(`${SETTINGS}의 형식이 다릅니다.`);
  const old=Object.keys(given).filter(key=>OLD.includes(key));
  if(old.length)throw Error(`${SETTINGS}이 예전 형식입니다. 이제 언어는 확장자로 알아내고 설명은 주석의 @class, @func 같은 헤더에서 읽습니다. 헤더로 바꾼 뒤 지울 항목: ${old.join(', ')}`);
  const unknown=Object.keys(given).filter(key=>!Object.hasOwn(DEFAULTS,key));
  if(unknown.length)throw Error(`${SETTINGS}에 모르는 항목이 있습니다. ${unknown.join(', ')}`);
  for(const [key,value] of Object.entries(given))
    if(value===null||Array.isArray(DEFAULTS[key])!==Array.isArray(value)||typeof value!==typeof DEFAULTS[key])throw Error(`${SETTINGS}의 ${key} 형식이 다릅니다.`);
  const config={...DEFAULTS,title:path.basename(root),...given};
  if(!Number.isInteger(config.bigClass)||config.bigClass<0)throw Error(`${SETTINGS}의 bigClass는 줄 수입니다. 안 쓰려면 0으로 적으세요.`);
  if(!config.roots.length)throw Error(`${SETTINGS}의 roots에 코드 폴더를 적으세요.`);
  for(const [extension,like] of Object.entries(config.extensions))
    if(!/^\.\w+$/.test(extension)||typeof like!=='string'||!languageOf('a'+like))throw Error(`${SETTINGS}의 extensions에는 {".새확장자": ".아는확장자"}로 적으세요. ${extension}`);
  for(const one of [...config.roots,...config.exclude,config.output,config.flows.split('#')[0]].filter(Boolean))inside(root,one);
  return config;
}

// @func inside: 프로젝트 안의 경로를 돌려준다. 밖이면 멈춘다
function inside(root,name){
  const full=path.resolve(root,name),rel=path.relative(root,full);
  if(path.isAbsolute(name)||rel.startsWith('..')||path.isAbsolute(rel))throw Error(`프로젝트 밖의 경로는 쓸 수 없습니다. ${name}`);
  return full;
}

// @func writable: 파일을 써도 되는 자리인지 본다. 중간에 다른 곳으로 이어진 폴더나 파일이 있으면 멈춘다
function writable(root,name){
  const full=inside(root,name);
  for(let at=full;at!==root;at=path.dirname(at))
    if(fs.lstatSync(at,{throwIfNoEntry:false})?.isSymbolicLink())throw Error(`다른 곳으로 이어진 경로에는 쓰지 않습니다. ${name}`);
  return full;
}

// @func list: 읽을 파일을 찾아 {codes, modules, others}로 나눈다. others는 확장자를 모르는 파일이다
function list(root,config){
  const codes=new Set(),modules=new Set(),others=new Set(),skip=new Set(config.exclude.map(one=>path.posix.normalize(one).replace(/\/$/,'')));
  const visit=folder=>{
    for(const item of fs.readdirSync(path.join(root,folder),{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:1)){
      const rel=folder?folder+'/'+item.name:item.name;
      if(item.name.startsWith('.')||item.name==='node_modules'||item.name==='__pycache__'||skip.has(rel))continue;
      if(item.isDirectory()){visit(rel);continue;}
      if(!item.isFile())continue;
      const lang=languageOf(item.name,config.extensions);
      if(item.name===MODULE_FILE)modules.add(rel);
      else if(!lang)others.add(rel);
      else if(!lang.skip?.test(rel))codes.add(rel);
      if(codes.size>LIMIT.files)throw Error(`파일이 ${LIMIT.files}개를 넘습니다. roots를 좁히거나 exclude를 쓰세요.`);
    }
  };
  for(const one of config.roots){
    const folder=path.posix.normalize(one).replace(/\/$/,'').replace(/^\.$/,'');
    if(!fs.existsSync(path.join(root,folder)))throw Error(`roots의 폴더가 없습니다. ${one}`);
    visit(folder);
  }
  return {codes:[...codes],modules:[...modules],others:[...others]};
}

// @func decode: 파일 내용을 글로 바꾼다. UTF-8이 아니면 윈도우의 옛 한글(CP949)로 읽고, 둘 다 아니면 오류를 낸다
function decode(data){
  let text;
  try{text=new TextDecoder('utf-8',{fatal:true}).decode(data);}
  catch{text=new TextDecoder('euc-kr',{fatal:true}).decode(data);}
  return text.replace(/\r\n?/g,'\n');
}

// @func load: 프로젝트를 읽어 모듈, 클래스, 연결, 흐름을 담아 돌려준다. 규격에 어긋난 헤더는 problems에 모은다
// @param extra: 폴더 설명이 아직 없지만 모듈로 볼 폴더. init이 지금 연결을 볼 때만 쓴다
// @param fill: 헤더가 하나도 없는 파일에서 클래스를 대신 찾는 함수. init만 쓴다
function load(dir,{config:given,roots=null,extra=[],fill=null}={}){
  const root=fs.realpathSync(path.resolve(dir)),config=given||settings(root,roots),problems=[],stamps=[],{codes,modules:tellers,others}=list(root,config);
  const text=file=>{
    try{
      const data=fs.readFileSync(path.join(root,file));
      if(data.length>LIMIT.bytes)throw Error('2 MiB를 넘습니다');
      const found=decode(data);
      stamps.push(file+'\0'+hash(found));
      return found;
    }catch(error){
      const why=error.code==='ERR_ENCODING_INVALID_ENCODED_DATA'?'UTF-8도 CP949도 아니다':error.message;
      problems.push({code:'unread',key:'unread:'+file,file,line:1,message:`파일을 읽지 못했다: ${why}`,fix:'UTF-8로 저장하거나, 생성된 파일이면 exclude에 넣는다'});
      return null;
    }
  };
  const modules=[],owners=new Map(),own=module=>{modules.push(module);owners.set(module.folder,module);};
  for(const file of tellers){const found=text(file);if(found!==null)own(moduleOf(file,found,problems));}
  extra.forEach(folder=>own(blank(folder)));
  // 코드가 한 폴더에만 있으면 나눌 구조가 없다. 폴더 설명이 없어도 그 폴더를 모듈 하나로 본다.
  const places=new Set(codes.map(one=>path.posix.dirname(one)));
  if(!modules.length&&places.size===1)own({...blank([...places][0]),title:config.title});
  nameModules(modules);
  const ownerOf=file=>{
    for(let folder=path.posix.dirname(file);;folder=path.posix.dirname(folder)){
      if(owners.has(folder))return owners.get(folder);
      if(folder==='.'||folder==='/')return null;
    }
  };
  const lost=new Map(),reads=new Map(),units=[],stray=[];
  for(const file of codes){
    const module=ownerOf(file),lang=languageOf(file,config.extensions),found=text(file);
    if(found===null||lang.skipText?.test(found.slice(0,2000)))continue;
    if(!module&&/\S/.test(found)){const folder=path.posix.dirname(file);lost.set(folder,(lost.get(folder)||0)+1);}
    const read=headers.read(file,found.replace(/^\uFEFF/,' '),lang);
    if(fill&&!read.units.length&&read.hasCode)read.units=fill(file,read,lang);
    reads.set(file,{...read,text:found,lang,module:module?module.id:''});
    for(const one of read.problems)problems.push({code:'header',key:`header:${file}:${one.name}`,file,line:one.line,message:one.message,fix:one.fix});
    for(const unit of read.units)units.push(Object.assign(unit,{module:module?module.id:''}));
    stray.push(...read.stray.map(one=>({...one,file,module:module?module.id:''})));
  }
  for(const [folder,count] of lost)problems.push({code:'module',key:'module:'+folder+':없음',file:folder,line:1,
    message:`${folder}에 폴더 설명이 없다 (코드 파일 ${count}개)`,fix:`하는 일과 하지 않는 일을 적은 파일을 만든다: ${path.posix.join(folder,MODULE_FILE)}`});
  const merged=merge(units,stray,problems);
  for(const unit of merged){
    unit.files=[...new Set([unit.file,...unit.spans.map(one=>one.file)])];
    unit.lines=unit.spans.reduce((sum,one)=>sum+one.code.split('\n').filter(line=>line.trim()).length,0);
    for(const key of ['purpose','avoids','about'])unit[key]=parts(unit[key]);
    for(const one of unit.members)one.comment=parts(one.comment);
  }
  const {links,unresolved}=connect(merged,reads,{roots:config.roots,autoloads:autoloadsOf(root,text)});
  const flows=flowsOf(config.flows,name=>fs.existsSync(path.join(root,name))?text(name)??'':null,problems);
  // 어느 쪽이든 모듈 사이의 화살표가 그대로면 못 가려도 된다.
  const homes=new Map(merged.map(one=>[one.id,one.module])),near=new Map(merged.map(one=>[one.id,new Set([one.module])]));
  for(const link of links)near.get(link.from).add(homes.get(link.to));
  const open=unresolved.filter(one=>one.among.some(id=>!near.get(one.from).has(homes.get(id))));
  return {root,config,modules,units:merged,links:join(links),unresolved:open,reads,others,flows,problems,stamp:hash(JSON.stringify(config)+stamps.sort().join('\n'))};
}

// 고도의 자동 로드. 클래스 이름이 아니어도 어디서나 부를 수 있다.
function autoloadsOf(root,text){
  const found=new Map();
  if(!fs.existsSync(path.join(root,'project.godot')))return found;
  const auto=((text('project.godot')||'').split(/^\[autoload\]$/m)[1]||'').split(/^\[/m)[0];
  for(const [,name,file] of auto.matchAll(/^([\p{L}\p{N}_]+)="\*?res:\/\/(.+?)"/gmu))found.set(name,file);
  return found;
}

// 여러 파일에 나눠 적은 클래스를 합치고, 겹치지 않는 가장 짧은 이름을 id에 적는다.
function merge(units,stray,problems){
  const full=units.filter(one=>!one.isNameOnly),stem=file=>path.posix.basename(file).split('.')[0];
  // 가까운 것부터 고른다. 같은 파일, 이름만 다른 짝 파일, 같은 폴더, 같은 모듈 순서다.
  const nearest=(name,from,kind)=>{
    const all=full.filter(one=>one.kind===kind&&(bare(one.name)===bare(name)||last(one.name)===bare(name)));
    for(const test of [one=>one.file===from.file,one=>path.posix.dirname(one.file)===path.posix.dirname(from.file)&&stem(one.file)===stem(from.file),
      one=>path.posix.dirname(one.file)===path.posix.dirname(from.file),one=>one.module===from.module,()=>true]){
      const found=all.filter(test);
      if(found.length)return found.length===1?found[0]:null;
    }
    return null;
  };
  for(const unit of units.filter(one=>one.isNameOnly)){
    const to=nearest(unit.name,unit,unit.kind);
    if(to){to.members.push(...unit.members);to.spans.push(...unit.spans);continue;}
    const alone=full.some(one=>one.kind===unit.kind&&last(one.name)===last(unit.name));
    problems.push({code:'header',key:`header:${unit.file}:${unit.kind}:${unit.name}`,file:unit.file,line:unit.line,message:alone?`@${unit.kind} ${unit.name}이 어느 것인지 모른다. 같은 이름이 여럿이다`:`@${unit.kind} ${unit.name}에 설명이 없다`,
      fix:alone?'설명을 적은 파일과 같은 폴더에 두거나 이름 앞에 바깥 클래스를 붙인다':`@${unit.kind} ${unit.name}: 설명으로 적는다. 설명은 한 곳에만 적고 다른 곳에는 이름만 적는다`});
    full.push(unit);
  }
  const settle=(member,span,from,home)=>{
    const to=nearest(member.wants,from,'class');
    if(!to)return false;
    member.name=member.short;
    if(home){home.members.splice(home.members.indexOf(member),1);home.spans.splice(home.spans.indexOf(span),1);}
    to.members.push(member);
    to.spans.push(span);
    return true;
  };
  for(const unit of [...full])for(const member of unit.members.filter(one=>one.wants))settle(member,unit.spans.find(one=>one.member===member),{file:member.file,module:unit.module},unit);
  for(const one of stray)if(!settle(one.member,one.span,one,null))
    problems.push({code:'header',key:`header:${one.file}:${one.member.kind}:${one.member.name}`,file:one.file,line:one.member.line,message:`@${one.member.kind} ${one.member.name}의 주인이 없다`,fix:`${one.member.wants}에 @class를 달거나, 앞에 "@file ${path.posix.basename(one.file)}: 설명"을 적는다`});
  // 짝 파일 양쪽에 설명을 적으면 클래스가 둘로 보인다.
  const twins=new Map();
  for(const unit of full.filter(one=>one.kind==='class'&&!one.isNameOnly)){
    const key=[path.posix.dirname(unit.file),stem(unit.file),bare(unit.name)].join('\0'),first=twins.get(key);
    if(!first){twins.set(key,unit);continue;}
    if(unit.name.includes('<')||first.name.includes('<'))continue;
    problems.push({code:'header',key:`header:${unit.file}:twice:${unit.name}`,file:unit.file,line:unit.line,message:`${unit.name}의 설명이 두 곳에 있다. 먼저 적은 곳: ${first.file}:${first.line}`,fix:`한 곳에만 설명을 적고 다른 곳에는 @class ${unit.name}이라고만 적는다`});
  }
  // 이름이 겹치면 모듈 이름을, 그래도 겹치면 파일을 붙인다.
  const used=new Set(),count=new Map();
  for(const unit of full)count.set(unit.name,(count.get(unit.name)||0)+1);
  for(const unit of full){
    unit.id=[unit.name,(unit.module||path.posix.dirname(unit.file))+'/'+unit.name].find((name,i)=>(i||count.get(unit.name)===1)&&!used.has(name))||`${unit.name}(${unit.file})`;
    while(used.has(unit.id))unit.id+='~';
    used.add(unit.id);
  }
  return full;
}

function join(links){
  const all=new Map();
  for(const link of links){
    const key=link.from+'\0'+link.to;
    if(!all.has(key))all.set(key,{from:link.from,to:link.to,at:[]});
    if(!all.get(key).at.includes(link.at))all.get(key).at.push(link.at);
  }
  return [...all.values()];
}

// @func isInside: 안에서만 쓰는 것으로 보이는지. 이름이 _나 #로 시작하거나 선언에 private이 있으면 그렇다
const isInside=member=>/^[_#]/.test(last(member.name))||/\bprivate\b/.test(member.head.code);

// @func portable: 다른 도구에 넘길 공통 JSON. 코드 원문은 뺀다
function portable(project){
  return {
    modules:project.modules.map(({id,title,does,avoids,area,uses,groups,planned})=>({id,title,does,avoids,area,uses,groups,planned})),
    units:project.units.map(unit=>({id:unit.id,kind:unit.kind,module:unit.module,file:unit.file,lines:unit.lines,purpose:plain(unit.purpose),avoids:plain(unit.avoids),about:plain(unit.about),
      members:unit.members.map(one=>({kind:one.kind,name:one.name,file:one.file,line:one.line,public:!isInside(one),comment:plain(one.comment),params:one.params.map(({name,comment})=>({name,comment}))}))})),
    links:project.links,flows:project.flows.map(({title,steps})=>({title,steps:steps.map(({units,does})=>({units,does}))})),unresolved:project.unresolved,
    unread:project.others,
  };
}

module.exports={load,settings,inside,writable,list,decode,portable,isInside,SETTINGS,DEFAULTS,hash};
