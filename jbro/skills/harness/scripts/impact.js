'use strict';

const path=require('node:path').posix;
const {hash,read}=require('./files');
const {references,imports,headings}=require('./markdown');
const {fixture}=require('./reading');
const {assert,graph,index}=require('./design');
const {contractFile}=require('./contracts');

function registerParts(config,model,operations,result) {
  for(const op of operations.filter(op=>op.kind==='split')){
    const parent=[...model.modules.values()].find(m=>m.file===op.from);
    if(!parent)continue;
    const owner=config.modules.find(m=>m.id===parent.id);
    for(const [i,part] of op.parts.entries()){
      const check=/검수|검증|완료|check|verification/i.test(part.heading);
      const id=part.id||parent.id+'-part-'+(i+1);
      const kind=part.kind||(check?'check':'reference');
      assert(['reference','rule','check'].includes(kind),'분리한 절의 역할 확인 필요');
      const info={id,kind,title:part.heading};
      if(part.to.includes('.jbro-harness/'))info.location=part.to;
      else info.source=part.to;
      assert(!config.modules.some(m=>m.id===id),'분리 모듈 ID 중복 · id 지정 필요');
      config.modules.push(info);
      config.revisions[part.to]=hash(result.get(part.to));
      if(part.condition){
        assert(!check,'검수 절은 원래 경로에 유지하세요.');
        owner.optional={...owner.optional,[part.condition]:[...(owner.optional?.[part.condition]||[]),id]};
      }else owner.need=[...(owner.need||[]),id];
    }
  }
}

function impact(root,data,docs,result,change,moved,operations) {
  const targets=new Set(change.map(c=>c.file));
  const errors=[],dependencies=new Set([index,contractFile]);
  const split=operations.filter(o=>o.kind==='split');
  const names=new Set([...moved.keys(),...split.map(op=>op.from)]);
  const consumers=[];
  for(const file of moved.keys())if(fixture.test(file))
    errors.push({file,reason:'테스트 자료의 경로 보존 필요'});
  for(const [file,body] of result){
    if(!/\.md$/i.test(file))continue;
    for(const link of [...references(body,file),...imports(body,file)]){
      const {target,anchor,line}=link;
      if(!targets.has(target)&&!targets.has(file))continue;
      dependencies.add(file);dependencies.add(target);
      if(!result.has(target)||anchor&&!headings(result.get(target)).some(h=>h.key===anchor))
        errors.push({file,line,target,reason:'변경 후 참조 또는 절 누락'});
    }
    if(!names.size)continue;
    // Bare references in metadata and code spans cannot be safely rewritten as links.
    for(const match of body.matchAll(/(?:\x60|^\s*[\w.-]+:\s*["']?)([^\s\x60"']+\.md)(?=\x60|["'\s#]|$)/gmi)){
      const value=match[1];
      if(moved.has(value)||moved.has(path.join(path.dirname(file),value)))
        errors.push({file,reason:'본문 경로 또는 메타데이터 참조를 먼저 검토하세요.'});
    }
    for(const match of body.matchAll(/(?:\[\[|(?:href|src)=["'])([^"'\]|\n]+)(?=["'\]|])/gi)){
      const value=match[1].split('#')[0];
      if([...names].some(old=>old===value||old===value+'.md'||old===path.join(path.dirname(file),value)
        ||path.basename(old,'.md')===value))
        errors.push({file,reason:'위키 또는 HTML 참조를 먼저 검토하세요.'});
    }
  }
  checkConsumers(root,data,names,errors,consumers);
  for(const op of operations)if(op.kind==='skill'||op.kind==='dedupe')dependencies.add(op.source||op.to);
  if(result.has(index)){
    const config=JSON.parse(result.get(index));
    const model=graph(config);
    for(const m of model.modules.values())dependencies.add(m.file);
    for(const op of split){
      const parent=[...model.modules.values()].find(m=>m.file===op.from);
      if(!parent)continue;
      for(const part of op.parts){
        const ids=part.condition?parent.optional[part.condition]||[]:parent.need;
        if(!ids.some(id=>model.modules.get(id).file===part.to))
          errors.push({file:part.to,reason:'분리 문서에 도달할 수 없음'});
      }
    }
  }
  const inputs=[...dependencies].sort().map(f=>[f,docs.has(f)?hash(docs.get(f)):null]);
  return {errors,inputs,consumers};
}

function checkConsumers(root,data,names,errors,consumers,skip=new Set()) {
  if(names.size)for(const fact of data.facts){
    if(skip.has(fact.path)||fact.path===index||!['config','code','check'].includes(fact.kind))continue;
    let source;
    try {source=read(root,fact.path);} catch {
      errors.push({file:fact.path,reason:'참조 조사 불가 · 이동 보류'});continue;
    }
    if(!source)continue;
    const normalized=source.replaceAll('\\','/').toLowerCase();
    for(const old of names){
      const base=path.basename(old).toLowerCase();
      if(!normalized.includes(base))continue;
      const folder=path.dirname(fact.path);
      const local=path.relative(folder,old).toLowerCase();
      if(!normalized.includes(old.toLowerCase())&&!normalized.includes(local)&&!normalized.includes('/'+base)&&
        !normalized.includes('"'+base+'"')&&!normalized.includes("'"+base+"'"))continue;
      const matched=normalized.split('\n').findIndex(l=>l.includes(base));
      consumers.push({file:fact.path,line:matched+1,document:old,revision:hash(source)});
      errors.push({file:fact.path,line:matched+1,target:old,reason:'코드·설정의 문서 참조 확인 필요'});
    }
  }
}

// The reverse operation must not remove a target now used by a later edit.
function guardRestore(root,change) {
  const changed=new Set(change.map(c=>c.file));
  const docs=new Map(change.filter(c=>/\.md$/i.test(c.file)).map(c=>[c.file,c.after]));
  if(!docs.size)return;
  const data=require('./inventory').analyze(root);
  const removed=new Set([...docs].filter(([,body])=>body===null).map(([file])=>file));
  const errors=[];
  for(const [file,body] of data.texts){
    if(changed.has(file))continue;
    for(const {target,anchor} of [...references(body,file),...imports(body,file)]){
      if(!docs.has(target))continue;
      if(removed.has(target)||anchor&&!headings(docs.get(target)).some(h=>h.key===anchor))
        errors.push({file,target});
    }
    for(const old of removed){
      const rel=path.relative(path.dirname(file),old);
      if(body.includes(old)||body.includes(rel)||body.includes('[['+path.basename(old,'.md')+']]'))
        errors.push({file,target:old});
    }
  }
  checkConsumers(root,data,removed,errors,[],changed);
  assert(!errors.length,'복원 후 참조 손상 가능 · 후속 변경 보존: '+(errors[0]?.file||''));
}
module.exports={registerParts,impact,guardRestore};
