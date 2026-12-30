'use strict';

// @file modules.js: 폴더 설명(_module.md)과 흐름 문서를 읽는다
const path=require('node:path').posix;
const {squeeze,parts,avoidsOf}=require('./words');

// @var MODULE_FILE: 폴더 설명을 적는 파일 이름
const MODULE_FILE='_module.md';
const TAG=/^\s*(?:#+\s+|[-*]\s+)?@(\S+)\s*(.*)$/;

// @func blank: 설명이 아직 없는 모듈
const blank=folder=>({folder,file:folder,title:path.basename(folder),does:'',avoids:'',about:[],area:'',uses:[],groups:[],planned:false});

// @func moduleOf: 폴더 설명 하나를 읽는다. 모양이 틀린 곳은 problems에 더한다
function moduleOf(file,text,problems){
  const folder=path.dirname(file),module={...blank(folder),file},words=[];
  const wrong=(message,fix,line=1)=>problems.push({code:'module',key:'module:'+folder+':'+message,file,line,message:`${folder}의 폴더 설명에 ${message}`,fix});
  let isNamed=false;
  text.split('\n').forEach((line,at)=>{
    const tag=line.match(TAG);
    if(!tag){words.push(line);return;}
    const [,name,rest]=tag,cut=rest.indexOf(':');
    if(name==='module'){
      const shape=rest.match(/^(.+?):\s+(.+)$/);
      if(!shape)return;
      isNamed=true;
      module.title=shape[1].trim();
      words.push(shape[2]);
    }
    else if(name==='area')module.area=rest.trim();
    else if(name==='uses')module.uses.push(...rest.split(',').map(one=>one.trim()).filter(Boolean));
    else if(name==='planned')module.planned=true;
    else if(name==='group'&&cut>0)module.groups.push({title:rest.slice(0,cut).trim(),units:rest.slice(cut+1).match(/[^\s,<]+(?:<[^>]*>)?/g)||[]});
    else wrong(`알 수 없는 표시가 있다: @${name}`,'@module 이름: 하는 일, @area, @uses, @group 이름: 클래스, @planned만 쓴다',at+1);
  });
  const [rest,avoids]=avoidsOf(words.join('\n').trim()),[does='',...about]=isNamed?rest.split(/\n\s*\n/):['',rest];
  Object.assign(module,{does:squeeze(does).replace(/\.$/,''),avoids:avoids.replace(/\.$/,''),about:parts(squeeze(about.join(' ')))});
  if(!isNamed||!module.does)wrong('이름과 하는 일이 없다','"@module 이름: 하는 일"로 적는다');
  if(!avoids)wrong('하지 않는 일이 없다','그 아래에 "하지 않는 일: 하지 않거나 모르는 것"을 적는다');
  if([module.does,avoids].some(one=>one.includes('TODO')))wrong('아직 채우지 않은 TODO가 있다','사용자가 정한 내용으로 바꾼다');
  return module;
}

// @func nameModules: 모듈마다 겹치지 않는 가장 짧은 이름을 id에 적는다. 폴더 이름이 같으면 위 폴더를 붙인다
function nameModules(modules){
  const tail=(one,size)=>one.folder.split('/').slice(-size).join('/');
  for(const module of modules){
    const most=module.folder.split('/').length;
    let size=1;
    while(size<most&&modules.some(other=>other!==module&&tail(other,size)===tail(module,size)))size++;
    module.id=tail(module,size);
  }
}

// @func flowsOf: `### 제목` 아래에 1. `클래스`: 하는 일로 적은 순서를 읽는다
// @param given: 문서 경로. 뒤에 `#제목`을 붙이면 그 제목 아래만 읽는다
// @param fileText: 파일 내용을 돌려주는 함수. 없는 파일이면 null이다
function flowsOf(given,fileText,problems){
  if(!given)return [];
  const [file,heading]=given.split('#'),text=fileText(file),flows=[];
  if(text===null){
    problems.push({code:'flow',key:'flow:file',file,line:1,message:`흐름을 적은 문서가 없다: ${file}`,fix:'문서를 만들거나 설정의 flows를 고친다'});
    return [];
  }
  let on=!heading;
  text.split('\n').forEach((line,at)=>{
    if(heading&&/^## /.test(line))on=line.slice(3).trim()===heading;
    if(!on)return;
    const title=line.match(/^### (.+)$/),step=line.match(/^\d+\. (.+?): (.+)$/);
    if(title)flows.push({title:title[1].trim(),steps:[]});
    else if(step&&flows.length)flows.at(-1).steps.push({units:[...step[1].matchAll(/`([^`]+)`/g)].map(one=>one[1]),does:step[2],file,line:at+1});
  });
  return flows.filter(flow=>flow.steps.length);
}

module.exports={MODULE_FILE,blank,moduleOf,nameModules,flowsOf};
