'use strict';

const {read,hash,size}=require('./files');
const {assert,graph,index,start,end,entry,preview,inspectText}=require('./design');
const {analyze}=require('./inventory');
const {advice}=require('./advice');
const {restructure,privateDoc,addSkills}=require('./restructure');
const {transact}=require('./apply');

// A relocation must not adopt an unrelated manual change into the revision manifest.
function reindex(config,docs,result,moved) {
  const model=graph(config);
  const original=docs.get('AGENTS.md');
  assert(original && entry(original,model,config.entry).text===original,'기존 진입점 확인 필요');
  const revisions={};
  for(const m of config.modules) {
    const from=model.modules.get(m.id).file;
    assert(docs.has(from)&&hash(docs.get(from))===config.revisions[from],'원본 변경 확인 필요: '+from);
    const to=moved.get(from)||from;
    if(to!==from) {
      if(m.source)m.source=to;
      else m.location=to;
    }
    assert(result.has(to),'모듈 원본 누락: '+to);
    revisions[to]=hash(result.get(to));
  }
  const text=result.get('AGENTS.md');
  const block=text.slice(text.indexOf(start),text.indexOf(end)+end.length);
  const next=entry(text,graph(config),hash(block));
  result.set('AGENTS.md',next.text);
  config.entry=next.digest;
  config.revisions=revisions;
  result.set(index,JSON.stringify(config,null,2)+'\n');
}

function plan(root,input={}) {
  const data=analyze(root);
  const prior=read(root,index);
  const config=prior&&JSON.parse(prior);
  const report=advice(data,input.activities,config);
  const operations=input.operations??[];
  assert(Array.isArray(operations),'변경 목록 확인 필요');
  const review={...report,gaps:data.gaps,conflicts:data.conflicts,operations};
  if(!operations.length&&!input.draft)
    return {...review,change:[],links:[],errors:[],warnings:[],digest:null};

  const docs=new Map();
  for(const f of data.facts) {
    if(!/\.md$/i.test(f.path)||privateDoc.test(f.path))continue;
    assert(f.revision,'문서 상태 확인 필요: '+f.path);
    const body=read(root,f.path);
    assert(body!==null&&hash(body)===f.revision,'분석 중 문서 변경: '+f.path);
    docs.set(f.path,body);
  }
  const {result,moved,links,skills}=restructure(root,docs,operations);
  const reader=(_,file)=>result.has(file)?result.get(file):docs.has(file)?null:read(root,file);
  if(config) {
    assert(config.version===1,'관리 형식 확인 필요');
    const original=JSON.stringify(config);
    reindex(config,docs,result,moved);
    if(original===JSON.stringify(config)) result.set(index,prior);
    docs.set(index,prior);
  }
  // A split can leave an identical Claude copy pointing to stale instructions.
  const splitEntry=operations.some(op=>op.kind==='split' && op.from==='AGENTS.md');
  if((input.draft||splitEntry) && docs.has('CLAUDE.md') && docs.get('CLAUDE.md')===docs.get('AGENTS.md'))
    result.set('CLAUDE.md','@AGENTS.md\n');
  let update;
  if(input.draft) {
    update=preview(root,input.draft,reader);
    for(const item of update.change) result.set(item.file,item.after);
  }
  addSkills(root,result,skills);
  const change=[];
  for(const file of new Set([...result.keys(),...docs.keys()])) {
    const before=docs.get(file)??null,after=result.get(file)??null;
    if(before!==after)change.push({file,before,after});
  }
  const inspect=new Map(change.filter(c=>c.after!==null).map(c=>[c.file,c.after]));
  const {errors,warnings}=inspectText(root,inspect,reader);
  if(update) {
    // Include unchanged modules reused by the new design and any retired sources.
    errors.push(...update.errors.filter(e=>!inspect.has(e.file)));
    warnings.push(...update.warnings.filter(w=>!inspect.has(w.file)));
  }
  const inputs=[...docs].map(([file,text])=>[file,hash(text)]).sort(([a],[b])=>a.localeCompare(b));
  const digest=hash(JSON.stringify({root,input,inputs,change}));
  return {...review,links,change,errors,warnings,digest};
}

function propose(root,input,detail) {
  const {change,...report}=plan(root,input);
  return {root,...report,change:change.map(({file,before,after})=>({
    file,kind:before===null?'create':after===null?'remove':'update',
    before:before===null?null:{...size(before),hash:hash(before)},
    after:after===null?null:{...size(after),hash:hash(after)},
    ...(detail===file?{original:before,proposed:after}:{})
  }))};
}

function refactor(root,input,digest,state,hook) {
  assert(typeof digest==='string'&&/^[a-f0-9]{64}$/.test(digest),'승인한 설계안의 지문이 필요합니다.');
  const p=plan(root,input);
  assert(p.digest===digest,'제안 이후 변경이 있습니다. 다시 비교하세요.');
  assert(!p.errors.length,'변경 후 참조를 먼저 확인하세요.');
  return transact(root,p.change,state,hook,'refactor');
}
module.exports={propose,refactor};
