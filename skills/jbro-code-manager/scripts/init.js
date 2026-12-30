'use strict';

// @file init.js: 설정과 폴더 설명의 틀을 만든다. 있는 파일은 건드리지 않는다
const fs=require('node:fs');
const path=require('node:path');
const {inside,writable,list,load,settings,SETTINGS,DEFAULTS}=require('./project');
const {MODULE_FILE}=require('./modules');
const {arrowsOf}=require('./graph');

const names=text=>(text||'').split(',').map(one=>path.posix.normalize(one.trim().replace(/\\/g,'/')).replace(/\/$/,'')).filter(one=>one&&one!=='.');

// @func init: 만들 파일을 보여 주고, --write를 붙였으면 만든다
function init(dir,given){
  const root=fs.realpathSync(path.resolve(dir)),made=[],modules=names(given.modules);
  modules.forEach(one=>inside(root,one));
  let config;
  if(fs.existsSync(path.join(root,SETTINGS)))config=settings(root);
  else{
    const roots=names(given.roots);
    if(!roots.length)roots.push(...tops(root,modules));
    if(!roots.length)throw Error('코드 폴더를 찾지 못했습니다. --roots나 --modules에 적으세요.');
    config={...DEFAULTS,title:path.basename(root),roots};
    made.push([SETTINGS,JSON.stringify({title:config.title,roots},null,2)+'\n']);
  }
  const outside=modules.filter(one=>!config.roots.some(base=>base==='.'||one===base||one.startsWith(base+'/')));
  if(outside.length)throw Error(`${SETTINGS}의 roots 안에 있는 폴더만 모듈로 만들 수 있습니다. ${outside.join(', ')}`);

  // 코드가 있는 폴더마다 하나씩. --modules를 적으면 그 폴더만 만든다.
  const here={...config,roots:config.roots.filter(one=>fs.existsSync(path.join(root,one)))};
  const {codes,modules:tellers}=here.roots.length?list(root,here):{codes:[],modules:[]};
  const told=tellers.map(one=>path.posix.dirname(one)),covered=folder=>told.some(one=>one==='.'||folder===one||folder.startsWith(one+'/'));
  const folders=modules.length?modules.filter(one=>!told.includes(one)):[...new Set(codes.filter(one=>/\S/.test(fs.readFileSync(path.join(root,one),'latin1'))).map(one=>path.posix.dirname(one)))].filter(one=>!covered(one));
  const uses=new Map();
  if(folders.length&&codes.length){
    const project=load(root,{config:here,extra:folders,fill}),home=new Map(project.modules.map(one=>[one.id,one.folder]));
    for(const {from,to,pairs} of arrowsOf(project))if(pairs.length)uses.set(home.get(from),[...uses.get(home.get(from))||[],to]);
  }
  for(const folder of folders){
    const name=folder==='.'?config.title:path.posix.basename(folder),tags=[];
    if(uses.has(folder))tags.push('@uses '+uses.get(folder).join(', '));
    if(!codes.some(one=>folder==='.'||one.startsWith(folder+'/')))tags.push('@planned');
    made.push([path.posix.join(folder,MODULE_FILE),[`@module ${name}: TODO 하는 일을 한 문장으로`,'하지 않는 일: TODO 하지 않거나 모르는 것','','TODO 처음 보는 사람에게 소개하는 말.','',...tags].join('\n').trimEnd()+'\n']);
  }
  if(!made.length){console.log('만들 것이 없다. 모듈마다 이미 설명이 있다');return 0;}
  made.forEach(([name])=>writable(root,name));
  for(const [name,text] of made){
    if(!given.write){console.log(`--- ${name}\n${text}`);continue;}
    const to=writable(root,name);
    fs.mkdirSync(path.dirname(to),{recursive:true});
    fs.writeFileSync(to,text,{flag:'wx'});
    console.log(`만든 파일: ${name}`);
  }
  if(!given.write)console.log(`파일 ${made.length}개. 만들려면 --write를 붙인다`);
  else console.log('TODO를 채운 뒤 check를 돌린다.'+(uses.size?' @uses는 지금 코드에서 찾은 연결이다. 원래 의도와 맞는지 사용자와 확인한다.':''));
  return 0;
}

// 헤더가 아직 없는 파일은 파일 하나로 보고, 클래스 이름은 선언하는 모양으로 어림한다. @uses를 제안할 때만 쓴다.
function fill(file,read,lang){
  const one=(kind,name,code)=>({kind,name,file,line:1,lang:lang.id,isNameOnly:false,purpose:'',avoids:'',about:'',params:[],members:[],spans:[{file,from:1,to:read.starts.length,code,member:null}],isThere:true,head:{code:'',plain:''}});
  const classes=new Set([...read.code.matchAll(/^[ \t]*(?:[\w]+[ \t]+)*?(?:class|class_name|struct|interface|enum|record|trait|object|protocol)[ \t]+([\p{L}_][\p{L}\p{N}_]*)/gmu)].map(hit=>hit[1]));
  return [one('file',path.posix.basename(file),read.code),...[...classes].map(name=>one('class',name,''))];
}

// 코드가 있는 맨 위 폴더
function tops(root,modules){
  const files=[...list(root,{...DEFAULTS,roots:['.']}).codes,...modules.map(one=>one+'/')];
  return files.some(one=>!one.includes('/'))?['.']:[...new Set(files.map(one=>one.split('/')[0]))].sort();
}

module.exports={init};
