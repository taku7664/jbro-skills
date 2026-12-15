'use strict';
const path=require('node:path');
const {read,hash,projectRoot}=require('./files');
const {assert}=require('./design');
const {audit}=require('./audit');
const filled=s=>typeof s==='string'&&!!s.trim();

function accept(root,input,dir){
  const proof=projectRoot(dir);
  const rel=path.relative(root,proof);
  assert(rel&&(path.isAbsolute(rel)||rel==='..'||rel.startsWith('..'+path.sep)),'근거 폴더는 대상 밖에 두세요.');
  const scope=audit(root,input,true);
  assert(['full','partial'].includes(scope.intent)&&Array.isArray(input.review),'진단 범위와 검수표 확인 필요');
  const errors=scope.issues.map(reason=>({reason})),rows=[];
  const expected=new Set(scope.matrix.map(p=>p.id));
  const reject=(id,reason)=>errors.push({id,reason});
  for(const row of input.review)if(!expected.has(row?.id))reject(row?.id,'unknown-principle');
  for(const {id,digest,targets,count} of scope.matrix){
    const matches=input.review.filter(r=>r?.id===id);
    if(matches.length!==1){reject(id,matches.length?'duplicate-principle':'missing-principle');continue;}
    const ref=matches[0];
    let body;
    try{
      const raw=read(proof,ref.file);
      if(!raw||hash(raw)!==ref.hash){reject(id,'proof-changed');continue;}
      body=JSON.parse(raw);
    }catch{reject(id,'proof-unavailable');continue;}
    if(body?.id!==id||body.digest!==digest){reject(id,'stale-proof');continue;}
    if(!Array.isArray(body.targets)||body.targets.length!==count||
      new Set(body.targets).size!==count||!targets.every(f=>body.targets.includes(f))){
      reject(id,'incomplete-targets');continue;
    }
    if(!['finding','clear','excluded'].includes(body.status)||!filled(body.observation)||
      !filled(body.counterexample)||!filled(body.source)||(!count&&body.status!=='excluded')||
      (body.status==='excluded'&&!filled(body.reason))||(body.status==='finding'&&!filled(body.next))){
      reject(id,'unsupported-verdict');continue;
    }
    rows.push({id,status:body.status,count,reviewed:body.status==='excluded'?0:count,
      file:ref.file,source:body.source,observation:body.observation,counterexample:body.counterexample,
      next:body.next,reason:body.reason});
  }
  const findings=rows.filter(r=>r.status==='finding').length;
  return {status:errors.length?'failed':'reviewed',scope:scope.intent,errors,rows,findings,
    full:!errors.length&&scope.intent==='full',basis:'review-records'};
}

function outcome(command,result){
  const failed=!!result.errors?.length||['failed','unresolved'].includes(result.status);
  const scope=command==='accept'?result.scope:command==='audit'?result.intent:command;
  let conclusion='observation';
  if(command==='accept')conclusion=result.findings?'reviewed-with-findings':'reviewed';
  if(command==='propose'||command==='preview')conclusion='proposal-only';
  if(command==='verify'||command==='verify-goal')conclusion='scoped-verification';
  if(command==='apply'||command==='refactor')conclusion=result.measurement?.status||'applied';
  if(failed)conclusion=result.measurement?.status||'incomplete';
  return {scope,conclusion,fullDiagnosis:command==='accept'&&result.full===true};
}
module.exports={accept,outcome};
