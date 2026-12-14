'use strict';

const {assert}=require('./design');
const {discover}=require('./discovery');

const levels=['declaration','binding','execution','observation'];

// Build the expected combinations from requirements, never from available checks.
function coverage(root,rule,revision,validators) {
  if(!rule)return;
  if(rule.coverage===undefined) {
    if(rule.risk==='standard')return;
    return {issues:['요구사항별 검수표 누락 · 기존 기준 보완 필요']};
  }
  const {name,text,unique,exact}=validators;
  const spec=rule.coverage;
  assert(exact(spec,['requirements','discovery'])&&Array.isArray(spec.requirements)&&
    unique(spec.requirements.map(r=>r?.id),name),'요구사항 목록 누락·중복');
  const discovery=discover(root,rule,revision,validators);
  const issues=[...discovery.issues],pairs=new Map(),requirements=[];
  for(const r of spec.requirements) {
    assert(text(r.source)&&text(r.claim)&&levels.includes(r.level)&&
      unique(r.targets,t=>rule.targets.includes(t))&&unique(r.modes,name),'요구사항별 근거·수준·대상·실패 유형 확인: '+r.id);
    for(const target of r.targets) {
      const row={requirement:r.id,target,level:r.level,normal:[],modes:new Map(r.modes.map(m=>[m,[]]))};
      pairs.set(r.id+'/'+target,row);
    }
  }
  const faults=new Set();
  const checks=new Map(rule.checks.map(c=>[c.id,c]));
  for(const c of rule.checks) {
    const row=pairs.get(c.requirement+'/'+c.target);
    if(!name(c.requirement)||!row){issues.push('검사에 대응하는 요구사항·대상 누락: '+c.id);continue;}
    if(c.kind==='normal')row.normal.push(c.id);
    else {
      if(checks.get(c.control)?.requirement!==c.requirement)
        issues.push('다른 요구사항의 정상 대조군: '+c.id);
      if(c.kind==='recovery')continue;
      const fault=JSON.stringify([c.requirement,c.target,c.fault.trim().replace(/\s+/g,' ')]);
      if(faults.has(fault))issues.push('동일 결함 중복: '+c.id);
      faults.add(fault);
      if(!row.modes.has(c.mode))issues.push('미등록 실패 유형: '+c.id);
      else if(rule.risk!=='validator'||c.kind==='mutation')row.modes.get(c.mode).push(c.id);
    }
  }
  for(const target of rule.targets)
    if(!spec.requirements.some(r=>r.targets.includes(target)))issues.push('요구사항 미연결: '+target);
  for(const [key,row] of pairs) {
    const missing=[...row.modes].filter(([,ids])=>!ids.length).map(([mode])=>mode);
    if(!row.normal.length)issues.push('정상 검사 누락: '+key);
    if(missing.length)issues.push('필수 실패 유형 누락: '+key+' · '+missing.join(', '));
    requirements.push({requirement:row.requirement,target:row.target,level:row.level,
      normal:row.normal,modes:Object.fromEntries(row.modes),missing});
  }
  return {requirements,discovery,issues};
}

function checkReview(review,rule,{exact,text}) {
  return exact(review,['probe','observed','outcome'])&&text(review.probe)&&text(review.observed)&&
    review.outcome==='clear'&&!rule.checks.some(c=>text(c.fault)&&c.fault.trim()===review.probe.trim());
}

module.exports={coverage,checkReview};
