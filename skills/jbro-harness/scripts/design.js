'use strict';

const path = require('node:path').posix;
const {read,hash,norm,size} = require('./files');
const {headings,references}=require('./markdown');
const index = '.jbro-harness/routes.json';
const idPattern=/^[a-z][a-z0-9-]{0,63}$/;
const start='<!-- jbro-project:start -->', end='<!-- jbro-project:end -->';
const kinds=['rule','action','step','check','reference','workflow'];

function assert(ok,message) { if (!ok) throw Error(message); }
function line(value) {
  assert(typeof value==='string' && value.trim() && !/[\r\n\0]/.test(value),'한 줄 설명이 필요합니다.');
  return value;
}
function ids(list=[]) {
  assert(Array.isArray(list) && list.every(x=>typeof x==='string' && idPattern.test(x)) &&
    list.length===new Set(list).size,'식별자 또는 목록 확인 필요');
  return list;
}
function field(value) {
  assert(typeof value==='string' && value.trim() && !/<!-- jbro-project:|^\s*@/m.test(value),'문서 내용 또는 자동 참조 확인 필요');
  return value.trim();
}
function graph(data) {
  assert(data && Array.isArray(data.modules) && data.modules.length && data.modules.length<=400,'모듈 목록 확인 필요');
  const modules=new Map(), paths=new Set();
  for (const m of data.modules) {
    ids([m.id]);
    assert(kinds.includes(m.kind) && !modules.has(m.id),'유형 또는 중복 ID 확인: '+m.id);
    assert(!/[\[\]<>@]/.test(line(m.title)),'제목 확인: '+m.id);
    assert(!m.location || (!m.source && /(?:^|\/)\.jbro-harness\/(?:[\p{L}\p{N}_-]+\/)*[a-z][a-z0-9-]*\.md$/u.test(m.location)),
      '생성 경로는 프로젝트 또는 기능 폴더의 .jbro-harness 안에 지정하세요.');
    const file=m.source || m.location || '.jbro-harness/'+m.id+'.md';
    assert(typeof file==='string' && /^[\p{L}\p{N}._/ -]+\.md$/u.test(file) &&
      !/(^|\/)(AGENTS(?:\.override)?|CLAUDE(?:\.local)?|MISTAKES)\.md$/i.test(file) &&
      (!m.source || !file.startsWith('.jbro-harness/')),'참조 경로 확인: '+m.id);
    assert(!paths.has(file.toLowerCase()),'소유자 중복: '+file);
    paths.add(file.toLowerCase());
    for(const flag of [m.when,m.unless,m.recoverTo])if(flag!==undefined) {
      assert(m.kind==='step','단계 조건 확인 필요');ids([flag]);
    }
    assert(!m.when||m.when!==m.unless,'충돌하는 단계 조건');
    modules.set(m.id,{id:m.id,title:m.title,kind:m.kind,file,external:!!m.source,
      when:m.when,unless:m.unless,recoverTo:m.recoverTo,run:ids(m.run),
      need:ids(m.need),steps:ids(m.steps),optional:m.optional??{}, related:ids(m.related)});
  }
  const required=ids(data.required);
  const routes=data.routes;
  assert(Array.isArray(routes) && routes.length,'요청 경로가 없습니다.');
  const names=new Set(), requests=new Set();
  for(const r of routes) {
    ids([r.id]);
    assert(!names.has(r.id) && ids(r.actions).length && Array.isArray(r.requests) && r.requests.length,'경로 확인: '+r.id);
    assert(!/[\[\]<>@]/.test(line(r.stop)),'종료 조건에는 일반 문장만 사용하세요.');
    names.add(r.id);
    for (const q of r.requests) {
      const value=key(line(q));
      assert(!requests.has(value),'동일 요청에 경로가 둘 이상입니다.');
      requests.add(value);
    }
  }
  const visited=new Set(), stack=new Set();
  function visit(id) {
    const m=modules.get(id);
    assert(m,'끊어진 필수 참조: '+id);
    assert(!stack.has(id),'실행 순환: '+id);
    if(visited.has(id)) return;
    stack.add(id);
    assert(m.optional && typeof m.optional==='object' && !Array.isArray(m.optional),'조건 형식 확인');
    for(const [flag,refs] of Object.entries(m.optional)) {ids([flag]);ids(refs);}
    assert((m.kind==='workflow')===(m.steps.length>0),'단계와 워크플로 확인: '+id);
    for(const step of m.steps) assert(modules.get(step)?.kind==='step','단계 유형 확인: '+step);
    for(const [i,id] of m.steps.entries()){
      const target=modules.get(id).recoverTo;
      if(target)assert(m.steps.slice(0,i).includes(target),'복귀 대상은 앞선 단계여야 합니다.');
    }
    for(const id of m.run)assert(['workflow','action','check'].includes(m.kind) &&
      modules.get(id)?.kind==='workflow','선행 실행 워크플로 확인 필요');
    for(const dep of [...m.need,...m.steps,...m.run,...Object.values(m.optional).flat()]) visit(dep);
    for(const target of m.related) assert(modules.has(target),'참고 링크 누락: '+target);
    stack.delete(id);
    visited.add(id);
  }
  for(const id of required) {
    assert(modules.get(id)?.kind==='rule','공통 규칙 확인: '+id);
    visit(id);
  }
  for(const r of routes) for(const id of r.actions) {
    assert(['action','workflow','check'].includes(modules.get(id)?.kind),'행동 확인: '+id);
    visit(id);
  }
  for (const id of modules.keys()) assert(visited.has(id),'도달할 수 없는 모듈: '+id);
  for(const m of modules.values())for(const dep of [...m.need,...Object.values(m.optional).flat()])
    assert(modules.get(dep).kind!=='workflow','워크플로 실행은 run, 참고만 하면 related로 구분하세요: '+dep);
  return {modules,routes,required};
}
const key=q=>q.normalize('NFC').trim().toLowerCase().replace(/\s+/g,' ');

function render(m,src,modules) {
  const link=id=>'['+modules.get(id).title+']('+path.relative(path.dirname(m.file),modules.get(id).file).replaceAll(' ','%20')+')';
  const lines=['# '+m.title,'목적 — '+field(src.purpose),'적용 범위 — '+field(src.scope),'다루지 않는 것 — '+field(src.exclude)];
  if(m.run.length) lines.push('먼저 실행 — '+m.run.map(link).join(' → '));
  if(m.when)lines.push('실행 조건 — '+m.when);
  if(m.unless)lines.push('생략 조건 — '+m.unless);
  if(m.recoverTo)lines.push('실패 시 돌아갈 단계 — '+link(m.recoverTo));
  if(m.need.length) lines.push('먼저 확인 — '+m.need.map(link).join(' · '));
  for(const [when,refs] of Object.entries(m.optional)) lines.push(when+' 조건에서만 — '+refs.map(link).join(' · '));
  const heading={rule:'규칙',step:'해야 할 일',action:'해야 할 일',workflow:'진행 조건',check:'판정 기준',reference:'참조'}[m.kind];
  if(m.kind==='step') lines.push('입력 — '+field(src.input));
  lines.push('## '+heading,field(src.body));
  if(m.steps.length) lines.push('## 작업 순서',m.steps.map((id,i)=>(i+1)+'. '+link(id)+(modules.get(id).when?' · 실행 조건 '+modules.get(id).when:'')+(modules.get(id).unless?' · 생략 조건 '+modules.get(id).unless:'')).join('\n'));
  if(m.kind==='step') lines.push('산출물 — '+field(src.output));
  if(m.kind!=='reference') lines.push('## '+(m.kind==='rule'?'위반 시 처리':'완료 조건과 검수'),field(src.check));
  if(m.kind==='step') lines.push('실패 시 복귀 — '+field(src.recover));
  if(m.related.length) lines.push('참고·복귀 — '+m.related.map(link).join(' · '));
  return lines.join('\n\n')+'\n';
}

function entry(previous,model,prior) {
  const link=id=>'['+model.modules.get(id).title+']('+model.modules.get(id).file.replaceAll(' ','%20')+')';
  const lines=[start,'## 프로젝트 작업 선택','요청한 범위와 원본을 보존한다. 해당 행동과 현재 단계만 열고, 참고 링크는 필요한 때만 확인한다.'];
  if(model.required.length) lines.push('공통 기준 — '+model.required.map(link).join(' · '));
  for(const r of model.routes) lines.push('- '+r.actions.map(link).join(' → ')+' — '+r.stop);
  lines.push('', '작업 중 개선할 문제가 확인되면 종료 시 jbro-harness의 프로젝트 기록 절차를 따른다. 읽기 전용·시뮬레이션은 제외하며 동의한 프로젝트에서만 기록한다.',end);
  const block=lines.join('\n');
  const old=previous??'';
  const i=old.indexOf(start), j=old.indexOf(end);
  if(prior || i!==-1 || j!==-1) {
    assert(i!==-1 && j>i && i===old.lastIndexOf(start) && j===old.lastIndexOf(end) &&
      prior===hash(old.slice(i,j+end.length)),'기존 진입점 관리 구간을 먼저 대조하세요.');
    return {text:old.slice(0,i)+block+old.slice(j+end.length),digest:hash(block)};
  }
  return {text:old+(old && !old.endsWith('\n')?'\n':'')+block+'\n',digest:hash(block)};
}

function inspectText(root,files,reader=read) {
  const warnings=[],errors=[],seen=new Map();
  for(const [file,text] of files) {
    if(!file.endsWith('.md')) continue;
    const {lines,chars}=size(text);
    const limit=file==='AGENTS.md'?40:80;
    if(lines>limit||chars>limit*50) warnings.push({file,lines,chars,reason:'분량 검토'});
    const fingerprint=hash(norm(text).replace(/^# .+$/m,''));
    if(seen.has(fingerprint) && !file.endsWith('/SKILL.md'))
      warnings.push({file,other:seen.get(fingerprint),reason:'중복 본문 후보'});
    seen.set(fingerprint,file);
    for(const {target:name,anchor} of references(text,file)) {
      const target=files.get(name)??reader(root,name);
      if(target===null || (anchor && !headings(target).some(h=>h.key===anchor)))
        errors.push({file,to:name,anchor,reason:'문서 또는 절 누락'});
    }
  }
  return {warnings,errors};
}

function preview(root,draft,reader=read) {
  const model=graph(draft);
  const previous=reader(root,index);
  const old=previous && JSON.parse(previous);
  const files=new Map(), change=[], revisions={}, impacts=[];
  const meta=[];
  for(const [i,src] of draft.modules.entries()) {
    const m=model.modules.get(src.id);
    const before=reader(root,m.file);
    const prior=old?.modules.find(x=>x.id===m.id);
    if(prior && !prior.source && !m.external)
      assert((prior.location||'.jbro-harness/'+m.id+'.md')===m.file,'기존 모듈 이동은 구조 변경안으로 검토하세요.');
    if(m.external) assert(before?.trim(),'기존 원본 없음: '+m.file);
    else assert(before===null || old?.revisions?.[m.file]===hash(before),'수동 변경 보존: '+m.file);
    const text=m.external?before:render(m,src,model.modules);
    files.set(m.file,text);
    revisions[m.file]=hash(text);
    if(old?.revisions?.[m.file]!==revisions[m.file]) impacts.push(m.id);
    const {id,kind,title,need,steps,optional,related,source,location,when,unless,recoverTo,run}=src;
    meta[i]={id,kind,title,need,steps,optional,related,source,location,when,unless,recoverTo,run};
  }
  // Changed sources affect actions even when link paths stay the same.
  const affected=new Map(impacts.map(id=>[id,true]));
  function depends(id) {
    if(!affected.has(id)) {
      const m=model.modules.get(id);
      affected.set(id,[...m.need,...m.steps,...m.run,...Object.values(m.optional).flat()].some(depends));
    }
    return affected.get(id);
  }
  const affectedRoutes=model.routes.filter(r=>model.required.some(depends) ||
    r.actions.some(depends) || !old?.routes.some(prev=>JSON.stringify(prev)===JSON.stringify(r))).map(r=>r.id);
  const previousEntry=reader(root,'AGENTS.md');
  const next=entry(previousEntry,model,old?.entry);
  files.set('AGENTS.md',next.text);
  const claude=reader(root,'CLAUDE.md');
  assert(!claude?.trim() || claude.trim()==='@AGENTS.md' || claude===previousEntry,'CLAUDE.md의 고유한 본문을 먼저 통합하세요.');
  files.set('CLAUDE.md','@AGENTS.md\n');
  const checks=inspectText(root,files,reader);
  const removed=Object.keys(old?.revisions||{}).filter(f=>!Object.hasOwn(revisions,f));
  if(removed.length) checks.warnings.push({reason:'사용 중단된 원본 보존',files:removed});
  const config={version:1,required:model.required,modules:meta,routes:model.routes,entry:next.digest,revisions};
  files.set(index,JSON.stringify(config,null,2)+'\n');
  for(const [file,after] of files) {
    const before=reader(root,file);
    if(before!==after) change.push({file,before,after});
  }
  const {contractFile}=require('./contracts');
  const current=reader(root,contractFile);
  if(draft.expectations!==undefined){
    const after=JSON.stringify(draft.expectations,null,2)+'\n';
    assert(!current||JSON.stringify(JSON.parse(current))===JSON.stringify(draft.expectations),
      '기존 독립 검수 기준은 경로 변경과 분리해 검토하세요.');
    if(current===null){files.set(contractFile,after);change.push({file:contractFile,before:null,after});}
  }
  if(!checks.errors.length){
    const overlay=(dir,file)=>files.has(file)?files.get(file):reader(dir,file);
    const validation=require('./routes').audit(root,[],{},config,overlay);
    checks.errors.push(...validation.errors);
    checks.warnings=validation.warnings.concat(checks.warnings.filter(w=>!w.file));
  }
  const digest=hash(JSON.stringify([root,change,config,current]));
  return {root,digest,change,impacts,affectedRoutes,config,...checks};
}
module.exports={graph,preview,key,index,inspectText,start,end,assert,entry};
