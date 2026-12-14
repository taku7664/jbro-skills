'use strict';

const fs=require('node:fs');
const {projectRoot,hash}=require('./files');
const {analyze}=require('./inventory');
const {preview,start,end}=require('./design');
const {simulate,audit}=require('./routes');
const {apply,restore}=require('./apply');
const {consent,observe}=require('./observations');
const {propose,refactor}=require('./refactor');

function context({environment,cwd,conditions,revision}) {
  return {environment,cwd,conditions,revision};
}

function run([cmd,dir,...args],input) {
  const root=projectRoot(dir);
  switch(cmd) {
    case 'analyze': {
      const data=analyze(root);
      if(args[0]==='--all') return data;
      const prefix=args[0]||'';
      const relevant=data.facts.filter(f=>f.path.startsWith(prefix) && (prefix || !['code','document','check'].includes(f.kind)));
      return {root,counts:{files:data.facts.length,links:data.links.length,matches:relevant.length,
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
    case 'simulate': {
      if(!input.cases) return simulate(root,input);
      const cases=input.cases.map(item=>{
        const out=simulate(root,{...context(input),...(typeof item==='string'?{request:item}:item)});
        if(out.status!=='predicted')return out;
        return {route:out.route,stages:out.stages.map(s=>s.id),stop:out.stop,
          chars:out.automaticChars+out.additionalChars,status:out.status};
      });
      return {cases,errors:cases.filter(c=>c.status!=='predicted')};
    }
    case 'check': {
      const out=audit(root,input?.tests,context(input??{}));
      return {...out,total:out.cases.length,cases:out.cases.filter(c=>c.status!=='predicted')};
    }
    case 'consent': return consent(root,...args);
    case 'observe': return observe(root,args[0],input);
    default: throw Error('analyze, propose, refactor, preview, simulate, check, apply, restore, consent, observe 중 선택하세요.');
  }
}
if(require.main===module) {
  try {
    const args=process.argv.slice(2);
    const skip=['analyze','consent','restore'].includes(args[0]) || (args[0]==='propose'&&process.stdin.isTTY);
    const text=skip?'':fs.readFileSync(0,'utf8').trim();
    const result=run(args,text?JSON.parse(text):{});
    console.log(JSON.stringify(result,null,2));
    if(result.errors?.length || ['failed','unresolved'].includes(result.status)) process.exitCode=1;
  } catch(e) {
    console.error(e instanceof SyntaxError?'JSON 형식을 확인하세요.':e.message);
    process.exitCode=2;
  }
}
module.exports={run};
