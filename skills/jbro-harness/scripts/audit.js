'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {hash,safePart,read}=require('./files');
const {index,assert}=require('./design');
const {principles}=require('./principles');
const {analyze}=require('./inventory');
const {population}=require('./population');
const {quality}=require('./quality');
const {report}=require('./relations');

const stops={full:'diagnosis',partial:'limited',proposal:'proposal-only',apply:'approval-required'};
const needs={
  P1:'목적·범위·제외·사용 시점과 독립 책임, 스크립트 분리 근거',
  P2:'원본·참조·사본의 소유자와 본문 대조',
  P3:'시작·단계·재개·재열람·고유량과 필수 정보 보존',
  P4:'입력·작업·산출물·검수·중단·복귀·다음 행동의 실제 경로',
  P5:'정상·결함·복구와 환경별 검사 누락·중복',
  P6:'원본→소비자→결과→검사→차단과 역방향 누락',
  P7:'프로젝트별 필요 근거·강제 시점·AI 호출 없이 위반을 차단한 증거·우회 경로'
};
function version(){
  return hash(JSON.stringify(fs.readdirSync(__dirname).filter(f=>f.endsWith('.js')).sort()
    .map(f=>[f,hash(fs.readFileSync(path.join(__dirname,f),'utf8').replace(/\r\n/g,'\n'))])));
}
function audit(root,input={},complete=false){
  const {intent='full',focus='',limit=20,offset=0,readPaths}=input;
  assert(Object.hasOwn(stops,intent)&&typeof focus==='string'&&(!focus||focus.split('/').every(safePart)),'검수 목적·경로 확인 필요');
  assert(intent!=='full'||!focus&&!input.principles,'전체 진단 범위를 줄일 수 없습니다.');
  const {source,items}=principles();
  const ids=input.principles??items.map(x=>x.id);
  assert(Array.isArray(ids)&&ids.length&&ids.every(id=>items.some(x=>x.id===id))&&
    new Set(ids).size===ids.length,'원칙 ID 누락·중복 확인 필요');
  const data=analyze(root),cfg=JSON.parse(read(root,index));
  const {counts,...sets}=population(data,cfg,focus);
  // Lower-level queries accept a raw prefix. A scoped audit owns an exact directory.
  const prefix=focus&&!data.facts.some(f=>f.path===focus)?focus+'/':focus;
  const page=list=>list.slice(offset,offset+limit);
  const relations=report(data.structure,{focus:prefix,limit,offset});
  const diagnostics=quality(data,cfg,{focus:prefix,limit,offset,readPaths,includeAll:true});
  let projection;
  if(input.conditional){
    assert(intent==='proposal'&&ids.includes('P3')&&Array.isArray(input.conditional)&&input.conditional.length,
      '조건부 경로는 열람량 제안에서만 비교합니다.');
    const paths=require('./reading').paths(data.texts,{focus:prefix,readPaths},input.conditional);
    projection=page(paths).map(({id,uniqueLines,entryLines,requiredFiles,missing})=>({
      id,estimate:true,uniqueLines,entryLines,requiredFiles,missing
    }));
  }
  const ignore=new Set(sets.excluded);
  const files=data.facts.filter(f=>(!focus||f.path===focus||f.path.startsWith(focus+'/'))&&!ignore.has(f.path)&&f.revision);
  const docs=files.filter(f=>data.texts.has(f.path));
  const code=files.filter(f=>!data.texts.has(f.path));
  const actions=new Set(sets.actions.map(x=>x.file));
  const scripts=new Set(sets.scripts.map(x=>x.file));
  const byId={P1:[...docs,...code.filter(f=>scripts.has(f.path))],P2:docs,P3:docs,
    P4:docs.filter(f=>actions.has(f.path)||f.kind==='entry'||f.path.endsWith('SKILL.md')),P5:files,P6:files,P7:files};
  const validator=version(),mode=cfg?'managed':'existing';
  const issues=[];
  const enforcement=ids.includes('P7')?{git:require('./guard-scope').localGit(root),
    next:'guard-plan',execution:'unverified'}:undefined;
  let tests;
  if(ids.includes('P5')){
    const {mentions,unknown,matches,limited}=require('./overlap').testOverlap(data,sets);
    tests={scope:'candidates',limited,counts:{mentions:mentions.length,unknown:unknown.length,matches:matches.length},
      mentions:page(mentions),unknown:page(unknown),matches:page(matches)};
    if(limited)issues.push('truncated-test-discovery');
  }
  if(!files.length)issues.push('empty-scope');
  if(counts.unread)issues.push('unread-inputs');
  if(ids.includes('P6')&&relations.truncated)issues.push('truncated-relations');
  const matrix=items.filter(p=>ids.includes(p.id)).map(({id,text})=>{
    const inputs=byId[id].map(f=>[f.path,f.revision]);
    const digest=hash(JSON.stringify([root,mode,validator,intent,focus,id,text,needs[id],inputs,
      id==='P3'?readPaths:id==='P7'?enforcement:undefined,cfg,data.structure.excluded,sets.excluded]));
    const targets=inputs.map(x=>x[0]);
    return {id,text,need:needs[id],digest,count:inputs.length,targets:complete?targets:page(targets),status:'unreviewed'};
  });
  return {intent,mode,source,stop:stops[intent],writable:false,validator,focus,issues,counts,offset,limit,
    exclusions:data.structure.excluded,matrix,...Object.fromEntries(Object.entries(sets).map(([k,v])=>[k,page(v)])),
    diagnostics,projection,tests,relations,enforcement,status:'unverified'};
}
module.exports={audit};
