'use strict';

const fs=require('node:fs');
const {projectRoot,hash,read}=require('./files');
const {analyze}=require('./inventory');
const {summary}=require('./structure');
const {preview,start,end}=require('./design');
const {simulate,audit}=require('./routes');
const {apply,restore}=require('./apply');
const {consent,observe,improvements}=require('./observations');
const {index}=require('./design');
const {quality}=require('./quality');
const {propose,refactor}=require('./refactor');

function context({environment,cwd,conditions,revision,failed,completed,invalidated,changed}) {
  return {environment,cwd,conditions,revision,failed,completed,invalidated,changed};
}

function run(args,input={}) {
  const result=dispatch(args,input);
  // simulate is a prediction. Its CLI and the in-process route API share an exact JSON contract.
  if(['accept','audit','check','propose','refactor','apply','preview','verify','verify-plan','test-scope'].includes(args[0]))
    result.outcome=require('./decision').outcome(args[0],result);
  return result;
}
function dispatch([cmd,dir,...args],input) {
  if(cmd==='principles')return require('./principles').principles();
  const root=projectRoot(dir);
  switch(cmd) {
    case 'guard-plan':return require('./guard-plan').plan(root,input).report;
    case 'guard-review':return require('./guard-review').review(root,input,args[0],args[1]);
    case 'guard-apply':return require('./guard-store').install(root,input,args[0],args[1],args[2]);
    case 'guard-restore':return require('./guard-store').restore(root,...args);
    case 'audit':return require('./audit').audit(root,input);
    case 'accept':return require('./decision').accept(root,input,args[0]);
    case 'test-scope':return require('./test-scope').planTests(analyze(root),input);
    case 'changes':
      if(args.length>1)throw Error('changes ROOT [BEFORE]');
      return require('./change-review').scope(root,args[0],input,input.changeReview);
    case 'relations':return require('./relations').report(analyze(root).structure,input);
    case 'structure':return summary(analyze(root).structure,input);
    case 'analyze': {
      const data=analyze(root);
      if(args[0]==='--all') return data;
      const prefix=args[0]||'';
      const relevant=data.facts.filter(f=>f.path.startsWith(prefix) && (prefix || !['code','document','check','media'].includes(f.kind)));
      return {root,structure:summary(data.structure,{focus:prefix,limit:5}),counts:{files:data.facts.length,links:data.links.length,matches:relevant.length,
        candidates:data.candidates.length,gaps:data.gaps.length,conflicts:data.conflicts.length},
        facts:relevant.slice(0,25),candidates:data.candidates.slice(0,10),
        conflicts:data.conflicts.slice(0,10),gaps:data.gaps.slice(0,10)};
    }
    case 'propose': return propose(root,input,args[0]);
    case 'refactor': return refactor(root,input,args[0],args[1]);
    case 'preview': {
      const {digest,change,impacts,affectedRoutes,warnings,errors}=preview(root,input);
      return {root,digest,impacts,affectedRoutes,warnings,errors,change:change.map(({file,before,after})=>({
        proposed:args[0]===file ? (file==='AGENTS.md'?after.slice(after.indexOf(start),after.indexOf(end)+end.length):after) : undefined,
        file,before:before===null?null:hash(before),after:hash(after),
        linesBefore:before?.split('\n').length||0,linesAfter:after.split('\n').length
      }))};
    }
    case 'apply': return apply(root,input,args[0],args[1]);
    case 'restore': return restore(root,...args);
    case 'verify-plan':
      if(!args[0]||args.length>3)throw Error('verify-plan ROOT PLAN_DIR [PROOF_DIR [BEFORE]]');
      return require('./plan').verifyPlan(root,args[0],args[1],input,args[2]);
    case 'verify':
    case 'simulate': {
      if(args.length>2)throw Error('근거 폴더와 변경 전 사본을 확인하세요.');
      const proofRoot=args[0]?projectRoot(args[0]):root;
      const evaluate=q=>{
        const result=simulate(root,q,undefined,read,proofRoot,args[1]);
        if(cmd==='verify')return {...result,routeStatus:result.status,status:result.verified?'verified':'failed'};
        return result;
      };
      if(!input.cases)return evaluate(input);
      if(!Array.isArray(input.cases)||!input.cases.length)throw Error('검사할 사례가 없습니다.');
      const cases=input.cases.map(item=>{
        const out=evaluate({...context(input),...(typeof item==='string'?{request:item}:item)});
        if(out.status!=='predicted')return out;
        return {route:out.route,stages:out.stages.map(s=>s.id),stop:out.stop,
          chars:out.automaticChars+out.additionalChars,status:out.status,verified:out.verified,routeVerified:out.routeVerified,completion:out.completion,review:out.review,cost:out.cost,
          changes:out.stages.filter(s=>s.changes).map(s=>s.changes)};
      });
      return {cases,errors:cases.filter(c=>c.status!==(cmd==='verify'?'verified':'predicted'))};
    }
    case 'improve': return improvements(root,input);
    case 'check': {
      const data=analyze(root);
      const cfg=JSON.parse(read(root,index));
      const diagnostics=quality(data,cfg,input);
      const structure=summary(data.structure,input);
      const problems=data.gaps.filter(g=>g.from&&!/진입/.test(g.reason));
      problems.push(...data.structure.problems);
      if(!cfg)return {structure,mode:'existing',verdict:problems.length?'failed':'unverified',diagnostics,total:0,cases:[],coverage:{independent:0,unverified:true},
        errors:problems,warnings:[...data.gaps.filter(g=>!g.from),...diagnostics.conflicts],routes:'미등록 · 문서만 검사'};
      const out=audit(root,input?.tests,context(input??{}));
      out.errors.push(...data.structure.problems);
      return {...out,structure,mode:'managed',verdict:out.errors.length?'failed':out.coverage.unverified?'unverified':out.warnings.length||diagnostics.conflicts.length||problems.length?'review':'checked',diagnostics,otherGaps:problems.slice(0,20),
        warnings:[...out.warnings,...diagnostics.conflicts],qualityReview:diagnostics.counts.findings+diagnostics.counts.overlap,
        costs:out.cases.map(c=>({route:c.route,automaticChars:c.automaticChars,cost:c.cost})),
        total:out.cases.length,cases:out.cases.filter(c=>c.status!==(cmd==='verify'?'verified':'predicted'))};
    }
    case 'consent': return consent(root,...args);
    case 'observe': return observe(root,args[0],input);
    default: throw Error('guard-plan, guard-review, guard-apply, guard-restore, principles, audit, accept, test-scope, analyze, structure, relations, changes, propose, refactor, preview, simulate, verify, verify-plan, check, apply, restore, consent, observe, improve 중 선택하세요.');
  }
}
if(require.main===module) {
  try {
    const args=process.argv.slice(2);
    const skip=['principles','analyze','consent','restore','guard-restore'].includes(args[0]) || (['guard-plan','audit','propose','check','improve','structure','relations','changes'].includes(args[0])&&process.stdin.isTTY);
    const text=skip?'':fs.readFileSync(0,'utf8').trim();
    const result=run(args,text?JSON.parse(text):{});
    console.log(JSON.stringify(result,null,2));
    if(result.errors?.length || ['failed','unresolved','pending'].includes(result.status)||args[0]==='changes'&&result.issues.length) process.exitCode=1;
  } catch(e) {
    console.error(e instanceof SyntaxError?'JSON 형식을 확인하세요.':e.message);
    process.exitCode=2;
  }
}
module.exports={run};
