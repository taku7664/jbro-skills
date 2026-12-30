'use strict';

// 설정과 폴더 설명의 틀을 만든다. 있는 파일은 건드리지 않는다.
const fs=require('node:fs');
const path=require('node:path');
const {inside,writable,list,load,settings,readers,SETTINGS,DEFAULTS}=require('./project');
const {arrowsOf}=require('./graph');

const names=text=>(text||'').split(',').map(one=>path.posix.normalize(one.trim().replace(/\\/g,'/')).replace(/\/$/,'')).filter(one=>one&&one!=='.');

function init(dir,given){
  const root=fs.realpathSync(path.resolve(dir)),made=[],modules=names(given.modules);
  modules.forEach(one=>inside(root,one));
  let config;
  if(fs.existsSync(path.join(root,SETTINGS)))config=settings(root);
  else{
    const language=given.language||guess(root);
    if(!readers[language])throw Error(`--language에 적을 수 있는 것: ${Object.keys(readers).join(', ')}`);
    const roots=names(given.roots);
    if(!roots.length)roots.push(...tops(root,readers[language](),modules));
    if(!roots.length)throw Error('코드 폴더를 찾지 못했습니다. --roots나 --modules에 적으세요.');
    config={...DEFAULTS,title:path.basename(root),language,roots};
    made.push([SETTINGS,JSON.stringify({title:config.title,language,roots},null,2)+'\n']);
  }
  const reader=readers[config.language]();
  const outside=modules.filter(one=>!config.roots.some(base=>base==='.'||one===base||one.startsWith(base+'/')));
  if(outside.length)throw Error(`${SETTINGS}의 roots 안에 있는 폴더만 모듈로 만들 수 있습니다. ${outside.join(', ')}`);

  // 코드가 있는 폴더마다 하나씩. --modules를 적으면 그 폴더만 만든다.
  const here={...config,roots:config.roots.filter(one=>fs.existsSync(path.join(root,one)))};
  const files=here.roots.length?list(root,here,reader):[],isWords=one=>path.posix.basename(one)===reader.moduleFile;
  const told=files.filter(isWords).map(one=>path.posix.dirname(one)),covered=folder=>told.some(one=>one==='.'||folder===one||folder.startsWith(one+'/'));
  const folders=modules.length?modules.filter(one=>!told.includes(one)):[...new Set(files.filter(one=>!isWords(one)).map(one=>path.posix.dirname(one)))].filter(one=>!covered(one));
  const uses=new Map();
  if(folders.length&&files.length){
    const project=load(root,{config:here,extra:folders}),home=new Map(project.modules.map(one=>[one.id,one.folder]));
    for(const {from,to} of arrowsOf(project))uses.set(home.get(from),[...uses.get(home.get(from))||[],to]);
  }
  for(const folder of folders){
    const name=folder==='.'?config.title:path.posix.basename(folder),tags=[];
    if(uses.has(folder))tags.push('@uses '+uses.get(folder).join(', '));
    if(!files.some(one=>folder==='.'||one.startsWith(folder+'/')))tags.push('@planned');
    const lines=[`${name}: TODO 하는 일을 한 문장으로.`,'TODO 하지 않는 일이나 모르는 것.','','TODO 처음 보는 사람에게 소개하는 말.'].map(reader.docLine);
    made.push([path.posix.join(folder,reader.moduleFile),[...lines,'',...tags.map(reader.tagLine)].join('\n').trimEnd()+'\n']);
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

// 파일이 가장 많은 언어
function guess(root){
  const [count,id]=Object.keys(readers).map(one=>[list(root,{...DEFAULTS,roots:['.']},readers[one]()).length,one]).sort((a,b)=>b[0]-a[0])[0];
  return count?id:'';
}

// 코드가 있는 맨 위 폴더
function tops(root,reader,modules){
  const files=[...list(root,{...DEFAULTS,roots:['.']},reader),...modules.map(one=>one+'/')];
  return files.some(one=>!one.includes('/'))?['.']:[...new Set(files.map(one=>one.split('/')[0]))].sort();
}

module.exports={init};
