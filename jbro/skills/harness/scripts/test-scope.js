'use strict';

// Interpret an explicit subset. Nothing from the inspected package is executed.
const path=require('node:path').posix;
const {assert}=require('./design');
const {hash,safePart}=require('./files');
const {timingFor,checkRange,split}=require('./test-timing');
const name=s=>typeof s==='string'&&/^[\w.-]{1,100}$/.test(s);
const label=s=>typeof s==='string'&&s.trim().length>0&&s.length<500&&!/[\0\r\n]/.test(s);
const key=(id,env)=>JSON.stringify([id,env]);

function planTests(data,policy,inspect){
  const {intent,revision,lanes,observed}=policy||{};
  assert(['question','targeted','acceptance'].includes(intent)&&label(revision)&&Array.isArray(policy.required)&&
    Array.isArray(lanes),'검사 목적·버전·필수 검사·환경 확인 필요');
  const context=timingFor(policy),{timing,required}=context;
  assert(intent==='question'?required.length===0:context.none||required.length>0,'질문은 시험 0건, 검수는 독립 대상 목록 필요');
  assert(!policy.scope||['targeted','full'].includes(policy.scope),'검사 범위 확인 필요');
  const issues=[],commands=new Map(),owners=new Map(),seen=new Set(),calls=[],inputs=new Map();
  const names=data.fileIndex||new Map(data.facts.map(f=>[f.path,f]));
  const add=(reason,details={})=>issues.push({reason,...details});
  for(const r of required){
    assert(name(r?.id)&&name(r.environment)&&label(r.command),'검사 ID·담당 환경·독립 실행 단위 확인 필요');
    const k=key(r.id,r.environment);
    assert(!seen.has(k),'같은 환경의 필수 검사 중복');
    seen.add(k);
    assert(!owners.has(r.id),'동일 검사의 환경 중복 · 한 곳만 선택하세요.');
    if(commands.has(r.command))assert(commands.get(r.command)===r.id,'동일 실행 단위에 서로 다른 검사 ID');
    commands.set(r.command,r.id);
    owners.set(r.id,r.environment);
  }
  const supplied=new Set(),skips=[];
  let steps=0;
  for(const lane of lanes){
    const env=lane?.environment;
    assert(name(env)&&!supplied.has(env)&&Array.isArray(lane.commands)&&lane.commands.every(label),'환경·호출 목록 확인 필요');
    supplied.add(env);
    const base=lane.directory||'.';
    assert(base==='.'||typeof base==='string'&&base.split('/').every(safePart),'실행 폴더 확인 필요');
    const pkg=path.join(base,'package.json');
    const unknown=()=>add('unresolved-command',{environment:env});
    let scripts;
    function leaf(command,file,nested,wide=false){
      const fact=names.get(file);
      if(!fact?.revision){unknown();return;}
      inputs.set(file,fact.revision);
      if(inspect){inspect({file,via:nested,key:hash(command)});return;}
      const id=commands.get(command);
      if(!id){add('extra-test',{environment:env,file});return;}
      if(!seen.has(key(id,env)))add('wrong-environment',{id,environment:env});
      calls.push({id,environment:env,file,via:nested,group,...(wide?{wide:true}:{})});
    }
    function expand(line,nested=[]){
      if(++steps>10000||nested.length>=32){if(steps<=10001)unknown();return;}
      if(!label(line)||/[|;$<>`\r\n]/.test(line)){unknown();return;}
      const pieces=line.split('&&');
      if(pieces.length>1){for(const part of pieces)expand(part.trim(),nested);return;}
      const call=line.trim().match(/^npm\s+(?:run(?:-script)?\s+([\w:.-]+)|(test|start))$/);
      if(call){
        const id=call[1]||call[2];
        if(!scripts){
          const body=data.sources.get(pkg);
          if(!body)return unknown();
          try{scripts=JSON.parse(body.replace(/^\uFEFF/,'')).scripts;}catch{return unknown();}
          inputs.set(pkg,hash(body));
        }
        if(!scripts||!Object.hasOwn(scripts,id)||nested.includes(id))return unknown();
        for(const part of ['pre'+id,id,'post'+id]){
          if(Object.hasOwn(scripts,part))expand(scripts[part],[...nested,part]);
        }
        return;
      }
      const run=line.trim().match(/^(node(?:\s+--test)?|python3?|bash|sh|pwsh)\s+["']?([\p{L}\p{N}_./*-]+)["']?((?:\s+[\w./=-]+)*)$/u);
      if(!run||run[2].startsWith('-'))return unknown();
      if(run[1]==='node --test'&&run[3].trim())return unknown();
      const file=path.join(base,run[2]);
      if(!file.replaceAll('*','x').split('/').every(safePart))return unknown();
      const command=f=>run[1].replace(/\s+/g,' ')+' '+f+run[3];
      if(!file.includes('*'))return leaf(command(file),file,nested);
      if(run[1]!=='node --test')return unknown();
      const matches=[...names.keys()].filter(f=>path.matchesGlob(f,file)).sort();
      if(!matches.length)return unknown();
      for(const f of matches)leaf(command(f),f,nested,/^(?:\*\*\/)?\*\./.test(file));
    }
    let group=0;
    for(const line of lane.commands){group++;expand(line);}
    const local=calls.filter(c=>c.environment===env);
    for(const [i,c] of local.entries()){
      const prior=local[i-1];
      if(prior&&prior.group===c.group)c.afterSuccess=prior.id;
      const condition=required.find(r=>r.id===c.id&&r.environment===env)?.afterSuccess;
      if(condition!==undefined&&condition!==(c.afterSuccess??null))add('condition-changed',{id:c.id,environment:env});
    }
    const ids=required.filter(r=>r.environment===env).map(r=>r.id);
    const actual=calls.filter(r=>r.environment===env).map(r=>r.id);
    if(ids.length===actual.length&&ids.some((id,i)=>id!==actual[i]))add('order-changed',{environment:env});
  }
  const visited=new Set(),ran=new Map();
  for(const {id,environment} of calls){
    const k=key(id,environment);
    if(visited.has(k))add('duplicate-test',{id,environment});
    if(ran.has(id)&&ran.get(id)!==environment&&(!seen.has(k)||!seen.has(key(id,ran.get(id)))))
      add('duplicate-across-environments',{id,environment,other:ran.get(id)});
    ran.set(id,environment);
    visited.add(k);
  }
  for(const {id,environment} of required)
    if(!visited.has(key(id,environment)))add('missing-test',{id,environment});
  const scope=inspect?'discovery':checkRange(policy,context,names.keys(),calls,add);
  const digest=hash(JSON.stringify([intent,revision,required,lanes,[...inputs],scope,policy.wholeSuite]));
  const units=new Map();
  for(const c of calls){
    const k=key(c.id,c.environment),r=required.find(r=>key(r.id,r.environment)===k);
    c.unitDigest=hash(JSON.stringify([revision,r,inputs.get(c.file),c.afterSuccess,c.via,
      c.via.length?[...inputs].filter(([f])=>f.endsWith('package.json')):[]]));
    units.set(k,c.unitDigest);
  }
  const results=new Map(),pending=[];
  if(observed!==undefined){
    assert(Array.isArray(observed),'실행 근거 목록 확인 필요');
    for(const row of observed){
      if(row?.status==='skipped'&&owners.has(row.id)&&supplied.has(row.environment)&&!seen.has(key(row.id,row.environment))){
        skips.push({id:row.id,environment:row.environment});continue;
      }
      if(!row||!seen.has(key(row.id,row.environment))){add('unexpected-result');continue;}
      const {id,environment}=row,k=key(id,environment);
      if(results.has(k))add('duplicate-result',{id,environment});
      results.set(k,row);
      if(row.revision!==revision||(row.unitDigest!==undefined?row.unitDigest!==units.get(k):row.digest!==digest))
        add('stale-result',{id,environment});
      if(row.status!=='passed'||!label(row.evidence))add('unproven-test',{id,environment});
    }
    for(const {id,environment} of required)
      if(!results.has(key(id,environment)))pending.push({id,environment});
  }
  const remaining=calls.filter(c=>!results.has(key(c.id,c.environment)));
  const blocked=new Set();
  for(const c of remaining)if(c.afterSuccess){
    const previous=results.get(key(c.afterSuccess,c.environment));
    if(previous&&previous.status!=='passed'||blocked.has(key(c.afterSuccess,c.environment)))
      blocked.add(key(c.id,c.environment));
  }
  return {intent,timing,scope,digest,calls,issues,pending,skips,executed:false,
    blocked:remaining.filter(c=>blocked.has(key(c.id,c.environment))),
    status:issues.length?'failed':observed===undefined?'planned':pending.length?'pending':'accounted',
    // A receipt records the host's claim. Only verify checks the referenced artifacts.
    ...split(context,issues.length?[]:remaining.filter(c=>!blocked.has(key(c.id,c.environment))))};
}
module.exports={planTests};
