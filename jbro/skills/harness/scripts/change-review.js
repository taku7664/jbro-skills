'use strict';

const path=require('node:path');
const {fileHash,hash,projectRoot,safePart}=require('./files');
const {assert}=require('./design');
const {analyze}=require('./inventory');
const {impact}=require('./relations');

const external=name=>typeof name==='string'&&/^external:[a-z0-9][a-z0-9_-]{0,79}$/.test(name);
const local=name=>typeof name==='string'&&name.length<400&&name.split('/').every(safePart);
const list=(items,valid)=>Array.isArray(items)&&items.length>0&&items.every(valid)&&new Set(items).size===items.length;
function validateLinks(links){
  assert(Array.isArray(links)&&links.every(l=>l&&typeof l.when==='string'&&local(l.when.replace(/\/$/,''))&&
    list(l.also,x=>local(x)||external(x))),'동시 검토 조건과 대상 확인 필요');
}
function contains(a,b){
  const rel=path.relative(a,b);
  return !rel||!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep);
}

// Snapshots come from the caller, never a command or path read from the project.
// No pagination or focus filters are applied to the review population.
function snapshot(root) {
  const data=analyze(root),files=new Map(),issues=[];
  for(const fact of data.facts){
    if(fact.kind==='history'||/(^|\/)(?:CLAUDE\.local|MISTAKES\.template)\.md$/i.test(fact.path))continue;
    try {files.set(fact.path,fact.revision||fileHash(root,fact.path));}
    catch {issues.push('대조할 파일 확인 불가: '+fact.path);}
  }
  const {relations,excluded,truncated}=data.structure;
  if(truncated||relations.limits.edges||relations.limits.observations||excluded.limited||excluded.unreadable)
    issues.push('파일 또는 연결 탐색 미완료');
  return {files,issues,relations};
}

function scope(root,before,input={},links=[],proofRoot) {
  validateLinks(links);
  const base=before&&projectRoot(before);
  if(base){
    assert(!contains(base,root)&&!contains(root,base),'변경 전후 폴더는 독립된 사본이어야 합니다.');
    if(proofRoot)for(const dir of [base,root])
      assert(!contains(dir,proofRoot)&&!contains(proofRoot,dir),'변경 검토 근거 폴더는 비교 대상 밖에 두세요.');
  }
  const now=snapshot(root),old=base?snapshot(base):null;
  const issues=[...now.issues,...(old?.issues||[])];
  const paths=new Set([...now.files.keys(),...(old?.files.keys()||[])]);
  if(!old)assert(list(input.changed,local)&&input.changed.every(f=>paths.has(f)),'현재 파일 목록에서 변경 예정 대상을 지정하세요.');
  const changed=old?[...paths].filter(f=>old.files.get(f)!==now.files.get(f)).sort():input.changed;
  if(!changed.length)issues.push('실제 변경 미확인');
  if(old&&input.changed!==undefined&&(!list(input.changed,local)||input.changed.length!==changed.length||
    changed.some(f=>!input.changed.includes(f))))issues.push('신고 목록과 실제 변경 불일치');
  const required=new Map(changed.map(file=>[file,{target:file,kind:'changed'}]));
  function add(target,kind,via){
    if(!required.has(target))required.set(target,{target,kind,via});
  }
  for(const l of links){
    const trigger=changed.find(f=>l.when.endsWith('/')?f.startsWith(l.when):f===l.when);
    if(!trigger)continue;
    for(const target of l.also){
      if(!paths.has(target)&&!external(target))issues.push('등록된 검토 대상 없음: '+target);
      add(target,'declared',trigger);
    }
  }
  for(const scan of [now,old].filter(Boolean)){
    const {rows,inspections}=scan.relations;
    const {affected,visited,strong}=impact(rows,changed);
    for(const e of affected)add(e.file,e.kind,e.via);
    for(const {subject,checker,workflow} of inspections){
      if(visited.has(subject))add(checker,'inspection',subject);
      if(strong.has(checker)||strong.has(workflow?.file))add(subject,'subject',checker);
    }
  }
  const targets=[...required.values()].sort((a,b)=>a.target.localeCompare(b.target,'en'));
  const digest=hash(JSON.stringify([base,root,links,targets.map(t=>[t,old?.files.get(t.target),now.files.get(t.target)])]));
  return {mode:old?'comparison':'preview',changed,targets,digest,issues,
    limits:{current:now.relations.limits,previous:old?.relations.limits}};
}

function assess(root,rule,before,input,proofRoot){
  if(!rule?.changeReview)return;
  if(!before)return {issues:['변경 전 기준 사본 누락'],targets:[]};
  return scope(root,before,input,rule.changeReview,proofRoot);
}

function reviewProblem(review,scope,proofRoot){
  if(!scope||scope.issues.length)return '변경 영향 범위 미확인';
  if(!Array.isArray(review)||review.length!==scope.targets.length)return '동시 검토 대상 수 불일치';
  const pending=new Map(scope.targets.map(t=>[t.target,t.kind]));
  for(const row of review){
    if(!row||!pending.has(row.target))return '미등록 또는 중복 검토 대상';
    const kind=pending.get(row.target);
    pending.delete(row.target);
    const allowed=kind==='changed'?['changed']:kind==='declared'?['reviewed']:['reviewed','unrelated'];
    if(!allowed.includes(row.decision)||typeof row.reason!=='string'||!row.reason.trim())return '판정·사유 누락 또는 미해결: '+row.target;
    try {
      if(!local(row.file)||fileHash(proofRoot,row.file,true)!==row.hash)return '검토 근거 지문 불일치: '+row.target;
    } catch {return '검토 근거 누락 또는 확인 불가: '+row.target;}
  }
}
module.exports={validateLinks,scope,assess,reviewProblem};
