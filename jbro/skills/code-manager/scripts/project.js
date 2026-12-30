'use strict';

// 설정, 모듈 주석, 코드, 흐름을 읽어 공통 형식 하나로 모은다. 파일을 쓰지 않는다.
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {squeeze,every}=require('./words');

const readers=Object.fromEntries(['gdscript','csharp'].map(id=>[id,()=>require('./read-'+id)]));
const SETTINGS='code-manager.json';
const DEFAULTS={title:'',language:'',roots:[],exclude:[],flows:'',output:'build/code-manager.html',commentsIn:'ko',insideVariables:true,bigClass:200,showSource:true,keepOutput:false};
const LIMIT={files:20000,bytes:2*1024*1024};
const hash=text=>createHash('sha256').update(text).digest('hex');

function settings(root){
  const file=path.join(root,SETTINGS);
  if(!fs.existsSync(file))throw Error(`${SETTINGS}이 없습니다. 프로젝트 폴더가 맞는지 보고, 처음이면 init으로 시작하세요.`);
  let given;
  try{given=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));}
  catch(error){throw Error(`${SETTINGS}을 읽지 못했습니다. ${error.message}`);}
  const unknown=Object.keys(given).filter(key=>!Object.hasOwn(DEFAULTS,key));
  if(unknown.length)throw Error(`${SETTINGS}에 모르는 항목이 있습니다. ${unknown.join(', ')}`);
  for(const [key,value] of Object.entries(given))
    if(Array.isArray(DEFAULTS[key])!==Array.isArray(value)||typeof value!==typeof DEFAULTS[key])throw Error(`${SETTINGS}의 ${key} 형식이 다릅니다.`);
  const config={...DEFAULTS,title:path.basename(root),...given};
  if(!Number.isInteger(config.bigClass)||config.bigClass<0)throw Error(`${SETTINGS}의 bigClass는 줄 수입니다. 안 쓰려면 0으로 적으세요.`);
  if(!readers[config.language])throw Error(`${SETTINGS}의 language는 ${Object.keys(readers).join(', ')} 중 하나입니다.`);
  if(!config.roots.length)throw Error(`${SETTINGS}의 roots에 코드 폴더를 적으세요.`);
  for(const one of [...config.roots,...config.exclude,config.output,config.flows.split('#')[0]].filter(Boolean))inside(root,one);
  return config;
}

// 프로젝트 밖을 읽거나 쓰지 않는다.
function inside(root,name){
  const full=path.resolve(root,name),rel=path.relative(root,full);
  if(path.isAbsolute(name)||rel.startsWith('..')||path.isAbsolute(rel))throw Error(`프로젝트 밖의 경로는 쓸 수 없습니다. ${name}`);
  return full;
}

// 쓸 자리. 중간에 다른 곳으로 이어진 폴더나 파일이 있으면 쓰지 않는다.
function writable(root,name){
  const full=inside(root,name);
  for(let at=full;at!==root;at=path.dirname(at))
    if(fs.lstatSync(at,{throwIfNoEntry:false})?.isSymbolicLink())throw Error(`다른 곳으로 이어진 경로에는 쓰지 않습니다. ${name}`);
  return full;
}

function list(root,config,reader){
  const files=[],skip=new Set(config.exclude.map(one=>path.posix.normalize(one).replace(/\/$/,'')));
  const visit=folder=>{
    for(const item of fs.readdirSync(path.join(root,folder),{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:1)){
      const rel=folder?folder+'/'+item.name:item.name;
      if(item.name.startsWith('.')||item.name==='node_modules'||skip.has(rel)||reader.skipFolder?.test(item.name)&&item.isDirectory()||reader.skipFile?.test(item.name))continue;
      if(item.isDirectory())visit(rel);
      else if(item.isFile()&&reader.extensions.includes(path.extname(item.name)))files.push(rel);
      if(files.length>LIMIT.files)throw Error(`파일이 ${LIMIT.files}개를 넘습니다. roots를 좁히거나 exclude를 쓰세요.`);
    }
  };
  for(const one of config.roots){
    const folder=path.posix.normalize(one).replace(/\/$/,'').replace(/^\.$/,'');
    if(!fs.existsSync(path.join(root,folder)))throw Error(`roots의 폴더가 없습니다. ${one}`);
    visit(folder);
  }
  return [...new Set(files)];
}

// 폴더 설명. 첫 줄은 `이름: 하는 일.`, 둘째 줄은 `하지 않는 일.`, 한 줄 띄우고 소개, 그리고 @로 시작하는 표시.
function moduleOf(file,text,reader,problems){
  const words=text.split('\n').map(reader.commentLine).filter(line=>line!==null);
  const tags=words.filter(line=>/^@\S/.test(line)),lines=words.filter(line=>!/^@\S/.test(line));
  while(lines.length&&!lines.at(-1))lines.pop();
  const folder=path.posix.dirname(file),[first='',avoids='',gap='',...about]=lines;
  const title=first.match(/^([^:]+):\s*(.+)$/);
  const wrong=(message,fix)=>problems.push({code:'module',key:'module:'+folder+':'+message,file,line:1,message:`${folder}의 폴더 설명에 ${message}`,fix});
  if(!title)wrong('이름과 하는 일이 없다','첫 줄에 "이름: 하는 일."로 적는다');
  if(!avoids)wrong('하지 않는 일이 없다','둘째 줄에 "하지 않는 일."이나 "모르는 것."을 적는다');
  else if(gap)wrong('빈 줄이 없다','둘째 줄 다음에 한 줄 띄우고 소개를 적는다');
  if([first,avoids].some(line=>line.includes('TODO')))wrong('아직 채우지 않은 TODO가 있다','사용자가 정한 내용으로 바꾼다');
  const module={folder,file,title:title?title[1].trim():path.posix.basename(folder),does:title?title[2].trim().replace(/\.$/,''):'',
    avoids:avoids.replace(/\.$/,''),about:reader.parts(squeeze(about.join(' '))),area:'',uses:[],groups:[],planned:false};
  for(const tag of tags){
    const [,name,rest]=tag.match(/^@(\S+)\s*(.*)$/);
    if(name==='area')module.area=rest;
    else if(name==='uses')module.uses.push(...rest.split(',').map(one=>one.trim()).filter(Boolean));
    else if(name==='planned')module.planned=true;
    else if(name==='group'&&rest.includes(':')){
      const cut=rest.indexOf(':');
      module.groups.push({title:rest.slice(0,cut).trim(),units:rest.slice(cut+1).match(/[^\s,<]+(?:<[^>]*>)?/g)||[]});
    }else wrong(`알 수 없는 표시가 있다: @${name}`,'@area, @uses, @group 이름: 클래스, @planned만 쓴다');
  }
  return module;
}

// `### 제목` 아래 `1. \`클래스\`: 하는 일`로 적은 순서.
function flowsOf(root,config,fileText,problems){
  if(!config.flows)return [];
  const [file,heading]=config.flows.split('#');
  if(!fs.existsSync(path.join(root,file))){
    problems.push({code:'flow',key:'flow:file',file,line:1,message:`흐름을 적은 문서가 없다: ${file}`,fix:`문서를 만들거나 ${SETTINGS}의 flows를 고친다`});
    return [];
  }
  const flows=[];
  let on=!heading;
  fileText(file).split('\n').forEach((line,at)=>{
    if(heading&&/^## /.test(line))on=line.slice(3).trim()===heading;
    if(!on)return;
    const title=line.match(/^### (.+)$/),step=line.match(/^\d+\. (.+?): (.+)$/);
    if(title)flows.push({title:title[1].trim(),steps:[]});
    else if(step&&flows.length)flows.at(-1).steps.push({units:[...step[1].matchAll(/`([^`]+)`/g)].map(one=>one[1]),does:step[2],file,line:at+1});
  });
  return flows.filter(flow=>flow.steps.length);
}

// extra는 폴더 설명이 아직 없지만 모듈로 볼 폴더다. init이 지금 연결을 볼 때만 쓴다.
function load(dir,{config:given,extra=[]}={}){
  const root=fs.realpathSync(path.resolve(dir)),config=given||settings(root),reader=readers[config.language]();
  const problems=[],texts=new Map();
  const fileText=name=>{
    if(!texts.has(name)){
      const full=path.join(root,name);
      let text='';
      if(fs.existsSync(full)){
        const data=fs.readFileSync(full);
        if(data.length>LIMIT.bytes)throw Error('2 MiB를 넘습니다');
        // 윈도우에서 만든 오래된 파일은 CP949일 때가 있다. 둘 다 아니면 읽지 못한 파일로 알린다.
        try{text=new TextDecoder('utf-8',{fatal:true}).decode(data);}
        catch{text=new TextDecoder('euc-kr',{fatal:true}).decode(data);}
        text=text.replace(/\r\n?/g,'\n');
      }
      texts.set(name,text);
    }
    return texts.get(name);
  };
  const files=list(root,config,reader),modules=[],units=[],owners=new Map(),stamps=[];
  const text=file=>{
    try{
      const found=fileText(file);
      stamps.push(file+'\0'+hash(found));
      return found;
    }catch(error){
      const why=error.code==='ERR_ENCODING_INVALID_ENCODED_DATA'?'UTF-8도 CP949도 아니다':error.message;
      problems.push({code:'unread',key:'unread:'+file,file,line:1,message:`파일을 읽지 못했다: ${why}`,fix:'UTF-8로 저장하거나, 생성된 파일이면 exclude에 넣는다'});
      return null;
    }
  };
  for(const file of files.filter(one=>path.posix.basename(one)===reader.moduleFile)){
    const found=text(file);
    if(found===null)continue;
    const module=moduleOf(file,found,reader,problems);
    modules.push(module);
    owners.set(module.folder,module);
  }
  for(const folder of extra){
    const module={folder,file:folder,title:path.posix.basename(folder),does:'',avoids:'',about:[],area:'',uses:[],groups:[],planned:false};
    modules.push(module);
    owners.set(folder,module);
  }
  // 폴더 이름이 겹치면 구분될 때까지 위 폴더를 붙인다.
  for(const module of modules){
    const names=module.folder.split('/'),tail=(one,size)=>one.folder.split('/').slice(-size).join('/');
    let size=1;
    while(size<names.length&&modules.some(other=>other!==module&&tail(other,size)===tail(module,size)))size++;
    module.id=tail(module,size);
  }
  const ownerOf=file=>{
    for(let folder=path.posix.dirname(file);;folder=path.posix.dirname(folder)){
      if(owners.has(folder))return owners.get(folder);
      if(folder==='.'||folder==='/')return null;
    }
  };
  const lost=new Map(),notRead=[],codes=files.filter(one=>path.posix.basename(one)!==reader.moduleFile);
  // 따로 컴파일하는 묶음이 있으면 서로 볼 수 있는 것끼리만 잇는다.
  const split=reader.assemblies?.(root,codes,{text,broken:(file,why)=>problems.push({code:'unread',key:'unread:'+file,file,line:1,message:`파일을 해석하지 못했다: ${why}`,fix:'JSON 문법을 고친다'})});
  for(const file of codes){
    const module=ownerOf(file);
    if(!module){const folder=path.posix.dirname(file);lost.set(folder,(lost.get(folder)||0)+1);}
    const found=text(file);
    if(found===null||reader.skipText?.test(found.slice(0,2000)))continue;
    try{
      const {units:all,skipped=[]}=reader.read(file,found);
      for(const unit of all)units.push(Object.assign(unit,{module:module?module.id:'',assembly:split?.home(file)||''}));
      for(const {line,why} of skipped)notRead.push({file,line,why});
    }
    catch(error){problems.push({code:'unread',key:'unread:'+file,file,line:1,message:`코드를 해석하지 못했다: ${error.message}`,fix:'문법 오류인지 보고, 도구가 모르는 문법이면 알린다'});}
  }
  for(const [folder,count] of lost)problems.push({code:'module',key:'module:'+folder+':없음',file:folder,line:1,
    message:`${folder}에 폴더 설명이 없다 (코드 파일 ${count}개)`,fix:`하는 일과 하지 않는 일을 적은 파일을 만든다: ${folder}/${reader.moduleFile}`});
  const merged=merge(units);
  reader.settle(merged,{keepInside:config.insideVariables});
  const {links,unresolved}=reader.connect(merged,{canSee:split?.canSee,fileText:name=>{try{return fileText(name);}catch{return '';}}});
  const flows=flowsOf(root,config,name=>{const found=text(name);return found??'';},problems);
  // 어느 쪽이든 모듈 사이의 화살표가 그대로면 못 가려도 된다.
  const homes=new Map(merged.map(one=>[one.id,one.module])),near=new Map(merged.map(one=>[one.id,new Set([one.module])]));
  for(const link of links)near.get(link.from).add(homes.get(link.to));
  const open=unresolved.filter(one=>one.among.some(id=>!near.get(one.from).has(homes.get(id))));
  return {root,config,reader,modules,units:merged,links:join(links),unresolved:open,notRead,flows,problems,stamp:hash(JSON.stringify(config)+stamps.sort().join('\n'))};
}

// 한 클래스를 여러 파일에 나눠 적은 것(partial)을 합치고, 같은 이름은 네임스페이스까지 붙여 구분한다.
function merge(units){
  const full=new Map();
  for(const unit of units){
    unit.full=unit.space?unit.space+'.'+unit.name:unit.name;
    unit.files=[unit.file];
    const key=unit.assembly+'\0'+unit.full+(unit.generic||'').replace(/[^,<]/g,''),first=full.get(key);
    if(!first||!unit.partial){full.set(first?key+'@'+unit.file:key,unit);continue;}
    if(!first.purpose.length){first.purpose=unit.purpose;first.about=unit.about;}
    if(!first.avoids.length)first.avoids=unit.avoids;
    first.files.push(unit.file);
    first.lines+=unit.lines;
    first.members.push(...unit.members.map(member=>Object.assign(member,{file:unit.file})));
    first.bases=[...new Set([...first.bases,...unit.bases])];
    first.extends||=unit.extends;
    first.heads.push(...unit.heads);
  }
  // 겹치지 않는 가장 짧은 이름을 쓴다. Box와 Box<T>는 꺾쇠로, 같은 이름은 네임스페이스로 구분한다.
  const all=[...full.values()],used=new Set(),names=[one=>one.name,one=>one.name+(one.generic||''),one=>one.full,one=>one.full+(one.generic||'')];
  const count=names.map(name=>{const times=new Map();for(const unit of all)times.set(name(unit),(times.get(name(unit))||0)+1);return times;});
  for(const unit of all){
    unit.id=(names.find((name,i)=>count[i].get(name(unit))===1)||names[3])(unit);
    while(used.has(unit.id))unit.id+=`(${unit.file})`;
    used.add(unit.id);
  }
  return all;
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

// 다른 도구에 넘길 공통 JSON. 코드 원문은 뺀다.
function portable(project){
  const {plain}=require('./words');
  const member=one=>({kind:one.kind,name:one.name,line:one.line,public:!one.inside,comment:plain(one.comment),members:one.members.map(member)});
  return {
    modules:project.modules.map(({id,title,does,avoids,area,uses,groups,planned})=>({id,title,does,avoids,area,uses,groups,planned})),
    units:project.units.map(unit=>({id:unit.id,module:unit.module,file:unit.file,lines:unit.lines,purpose:plain(unit.purpose),avoids:plain(unit.avoids),about:plain(unit.about),members:unit.members.map(member)})),
    links:project.links,flows:project.flows.map(({title,steps})=>({title,steps:steps.map(({units,does})=>({units,does}))})),unresolved:project.unresolved,notRead:project.notRead,
  };
}

module.exports={load,settings,inside,writable,list,portable,readers,SETTINGS,DEFAULTS,hash,every};
