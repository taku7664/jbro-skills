'use strict';
const {plan}=require('./guard-plan');
const {assert}=require('./design');
const {outside}=require('./apply');
const {hash,read}=require('./files');

// Compare observations to an independently retained index. This cannot establish host trust or branch protection.
function review(root,policy,dir,indexHash){
  const proof=outside(root,dir);
  const raw=read(proof,'observations.json');
  assert(raw&&hash(raw)===indexHash,'외부 관찰 목록의 지문 확인 필요');
  const index=JSON.parse(raw);
  assert(index.policy===hash(JSON.stringify(policy))&&Array.isArray(index.records),'승인한 정책·분모 확인 필요');
  const {report}=plan(root,policy);
  const errors=[...report.errors],seen=new Set();
  const results=[];
  function inspect(row,route){
    const entries=index.records.filter(e=>e.id===row.id&&e.route===route);
    if(entries.length!==1)return 'missing-or-duplicate';
    const entry=entries[0];
    seen.add(entry);
    if(row.action!=='reuse')return 'installation-changed';
    try{
      const text=read(proof,entry.file);
      if(!text||hash(text)!==entry.hash)return 'missing-or-changed';
      const record=JSON.parse(text);
      if(record.id!==row.id||record.route!==route||record.binding!==row.binding)return 'stale';
      const expected=row.kind==='commit'?'git':row.kind==='checks'?'aggregate':'host';
      if(record.observer!==expected)return 'manual-or-unsupported';
      const effects=['allowed',route==='notice'?'notified':'denied','allowed'];
      const check=row.automatic?.checks.find(c=>'auto/'+c.id===route);
      const expectedTests=check&&check.environment!=='ci'?1:0;
      if(!Array.isArray(record.cases)||record.cases.length!==3)return 'incomplete';
      const traces=new Set();
      for(const [i,item] of record.cases.entries()){
        if(item.effect!==effects[i]||item.calls!==1||item.testCalls!==expectedTests||!item.trace||traces.has(item.trace))
          return 'unexpected-effect';
        traces.add(item.trace);
        const trace=read(proof,item.trace);
        if(!trace?.trim()||hash(trace)!==item.hash)return 'missing-trace';
      }
      return null;
    }catch{return 'unreadable';}
  }
  for(const row of report.rows.filter(r=>r.selected)){
    const routes=(row.routes||[]).map(route=>{
      const reason=inspect(row,route);
      if(reason)errors.push({id:row.id,route,reason});
      return {route,status:reason?'unverified':'consistent',reason};
    });
    results.push({id:row.id,routes,status:routes.length&&routes.every(r=>!r.reason)?'consistent':'unverified',
      resume:row.action==='reuse'?'observe':'guard-plan',limits:row.limits});
  }
  if(seen.size!==index.records.length)errors.push({reason:'unexpected-records'});
  return {status:errors.length?'failed':results.length?'consistent':'inactive',results,errors,
    server:'unverified',hostTrust:'unverified',executed:false};
}
module.exports={review};
