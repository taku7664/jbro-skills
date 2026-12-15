'use strict';

const {read,hash,size}=require('./files');
const {assert,graph,index,start,end,entry,preview,inspectText}=require('./design');
const {analyze}=require('./inventory');
const {advice}=require('./advice');
const {restructure,privateDoc,addSkills}=require('./restructure');
const {transact}=require('./apply');
const {quality}=require('./quality');
const {paths}=require('./reading');
const {measure,compare}=require('./measurement');
const {planTests}=require('./test-scope');
const {audit}=require('./routes');
const {contractFile}=require('./contracts');
const {improvements}=require('./observations');
const {registerParts,impact}=require('./impact');

// A relocation must not adopt an unrelated manual change into the revision manifest.
function reindex(config,docs,result,moved,operations) {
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
  config.revisions=revisions;
  registerParts(config,model,operations,result);
  const text=result.get('AGENTS.md');
  const block=text.slice(text.indexOf(start),text.indexOf(end)+end.length);
  const next=entry(text,graph(config),hash(block));
  result.set('AGENTS.md',next.text);
  config.entry=next.digest;
  result.set(index,JSON.stringify(config,null,2)+'\n');
}

function plan(root,input={}) {
  const data=analyze(root);
  const prior=read(root,index);
  const config=prior&&JSON.parse(prior);
  const report=advice(data,input.activities,config);
  const operations=input.operations??[];
  assert(Array.isArray(operations),'변경 목록 확인 필요');
  const diagnostics=quality(data,config,input);
  const review={...report,structure:require('./structure').summary(data.structure,input),diagnostics,gaps:[...data.gaps,...data.structure.problems],conflicts:diagnostics.conflicts,operations};
  if(input.improve)review.improvements=improvements(root,input.improve);
  else if(data.facts.some(f=>f.path==='MISTAKES.md')){
    // Only summary indicators belong in a structural improvement proposal.
    try {
      const records=improvements(root);
      const recurring=records.items.filter(r=>r.repeated&&r.status!=='resolved');
      review.history={count:records.total,invalid:records.invalid.length,
        recurring:recurring.map(({type,count,review,recurred})=>({type,count,review,recurred}))};
    } catch {review.history={unverified:true};}
  }
  review.skillReview=operations.filter(op=>op.kind==='skill').map(op=>{
    const split=operations.find(x=>x.kind==='split'&&x.parts?.some(p=>p.to===op.source));
    const decision=report.actions.find(a=>a.source===(split?.from||op.source));
    const overlap=data.facts.filter(f=>f.kind==='skill'&&f.path.endsWith('/'+op.name+'/SKILL.md')).map(f=>f.path);
    return {name:op.name,overlap,decision:decision?.kind||'unverified',
      review:decision?.kind==='skill'?'독립 호출 근거 확인':'직접 지정한 생성 요청인지, 도구·테스트가 더 적합한지 확인'};
  });
  if(input.testScope)review.testScope=planTests(data,input.testScope);
  if(!operations.length&&!input.draft){
    const validation=config?audit(root,input.tests,{},config):null;
    const warnings=[...data.gaps,...diagnostics.conflicts,...(validation?.warnings||[])];
    return {...review,coverage:validation?.coverage,change:[],links:[],errors:[...(validation?.errors||[]),...(review.testScope?.issues||[])],warnings,digest:null};
  }

  const docs=new Map();
  for(const f of data.facts) {
    if(!/\.md$/i.test(f.path)||privateDoc.test(f.path))continue;
    assert(f.revision,'문서 상태 확인 필요: '+f.path);
    const body=read(root,f.path);
    assert(body!==null&&hash(body)===f.revision,'분석 중 문서 변경: '+f.path);
    docs.set(f.path,body);
  }
  const existingTests=read(root,contractFile);
  if(existingTests!==null)docs.set(contractFile,existingTests);
  const splitEntry=operations.some(op=>op.kind==='split' && op.from==='AGENTS.md');
  const twin=(input.draft||splitEntry)&&docs.has('CLAUDE.md')&&docs.get('CLAUDE.md')===docs.get('AGENTS.md');
  const {result,moved,links,skills}=restructure(root,docs,operations,twin);
  const reader=(_,file)=>result.has(file)?result.get(file):docs.has(file)?null:read(root,file);
  if(config) {
    assert(config.version===1,'관리 형식 확인 필요');
    const original=JSON.stringify(config);
    reindex(config,docs,result,moved,operations);
    if(original===JSON.stringify(config)) result.set(index,prior);
    docs.set(index,prior);
  }
  if(twin)result.set('CLAUDE.md','@AGENTS.md\n');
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
  for(const skill of review.skillReview)if(skill.decision!=='skill'||skill.overlap.length)
    warnings.push({reason:skill.review,name:skill.name,overlap:skill.overlap});
  const affected=impact(root,data,docs,result,change,moved,operations);
  errors.push(...affected.errors);
  const afterOptions={...input,readPaths:input.afterReadPaths||input.readPaths?.map(({observed,...r})=>r)};
  const afterPaths=paths(new Map([...result].filter(([f])=>/\.md$/i.test(f))),afterOptions);
  const comparison={before:diagnostics.paths,after:afterPaths.filter(a=>diagnostics.paths.some(b=>b.id===a.id)).slice(0,100)};
  comparison.savings=comparison.before.map(before=>{
    const after=comparison.after.find(p=>p.id===before.id);
    return after?{id:before.id,entryLines:before.entryLines-after.entryLines,
      uniqueLines:before.uniqueLines-after.uniqueLines,peakLines:before.peakAddedLines-after.peakAddedLines,
      unverified:!!(before.missing.length||after.missing.length)}:{id:before.id,unverified:true};
  });
  if(result.has(index)){
    const after=audit(root,input.tests,{},JSON.parse(result.get(index)),reader);
    errors.push(...after.errors);
    warnings.push(...after.warnings);
    const measure=a=>a.cases.map(c=>({route:c.route,lines:c.cost?.lines,chars:c.cost?.chars,
      automaticChars:c.automaticChars,stages:c.cost?.perStage}));
    comparison.routesAfter=measure(after);
    if(prior)comparison.routesBefore=measure(audit(root,input.tests,{},JSON.parse(prior)));
  }
  if(input.objective){
    assert(!input.afterReadPaths,'절감 목표는 동일한 요청으로 비교하세요.');
    review.forecast=compare(measure(data.texts,input),measure(new Map([...result].filter(([f])=>/\.md$/i.test(f))),input));
    if(review.forecast.status==='unverified')errors.push({reason:'필수 본문 또는 단계 보존 미확인'});
  }
  errors.push(...(review.testScope?.issues||[]));
  const policies=data.facts.filter(f=>/(^|\/)(package\.json|\.github\/workflows\/.*\.ya?ml|\.gitlab-ci\.yml)$/.test(f.path))
    .map(f=>[f.path,f.revision]);
  const digest=hash(JSON.stringify({root,input,inputs:affected.inputs,consumers:affected.consumers,change,errors,
    policies,tests:review.testScope?.digest,forecast:review.forecast}));
  return {...review,comparison,consumers:affected.consumers,links,change,errors,warnings,digest};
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
  assert(!p.errors.length,'변경 보류 · '+(p.errors[0]?.reason||'변경 후 참조 확인 필요'));
  const result=transact(root,p.change,state,hook,'refactor');
  if(!p.forecast)return result;
  try{
    result.measurement=compare(p.forecast.before,measure(analyze(root).texts,input));
    if(JSON.stringify(result.measurement.after)!==JSON.stringify(p.forecast.after))result.measurement.status='unverified';
  }catch{result.measurement={status:'unverified'};}
  if(result.measurement.status!=='reduced')result.status='failed';
  return result;
}
module.exports={propose,refactor};
