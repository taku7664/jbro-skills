'use strict';

const {read,hash,safePart,fileHash}=require('./files');
const {assert}=require('./design');
const {coverage,checkReview}=require('./coverage');

const name=v=>typeof v==='string' && /^[a-z0-9][a-z0-9_-]{0,95}$/.test(v);
const text=v=>typeof v==='string' && !!v.trim() && v.length<=512 && !/[\r\n\0]/.test(v);
const scalar=v=>text(v)||typeof v==='boolean'||Number.isFinite(v);
const object=v=>v!==null && typeof v==='object' && !Array.isArray(v);
const exact=(v,fields)=>object(v)&&Object.keys(v).length===fields.length&&fields.every(k=>Object.hasOwn(v,k));
const unique=(items,valid)=>Array.isArray(items)&&items.length>0&&items.every(valid)&&new Set(items).size===items.length;

const validators={name,text,unique,exact};
function assessCoverage(root,rule,revision) {
  return coverage(root,rule,revision,validators);
}

// Only the independent expectations file can define the population and the oracle.
function validatePolicy(expect) {
  if(expect.evidence===undefined)return;
  assert(object(expect.evidence)&&Object.keys(expect.evidence).length,'단계별 증거 기준 확인 필요');
  for(const [stage,rule] of Object.entries(expect.evidence)){
    assert(expect.sequence.includes(stage)&&object(rule),'실행 순서 밖 증거 기준: '+stage);
    const {risk,inputs,targets,checks,outside=[]}=rule;
    if(rule.changeReview!==undefined)require('./change-review').validateLinks(rule.changeReview);
    if(rule.artifacts!==undefined)assert(unique(rule.artifacts,p=>text(p)&&p.split('/').every(safePart)),
      '증거 원본 목록 확인 필요');
    assert(['standard','high','validator'].includes(risk)&&text(rule.oracle),'위험도와 독립 판정 근거 확인: '+stage);
    assert(unique(inputs,p=>text(p)&&p.split('/').every(safePart))&&unique(targets,name),
      '검증할 입력과 대상 목록 확인: '+stage);
    assert(Array.isArray(outside)&&outside.every(x=>object(x)&&name(x.id)&&!targets.includes(x.id)&&text(x.reason))&&
      new Set(outside.map(x=>x.id)).size===outside.length,'별도 확인 대상과 사유 확인: '+stage);
    assert(Array.isArray(checks)&&unique(checks.map(c=>c?.id),name),'검사 ID 누락·중복: '+stage);
    const definitions=new Map(checks.map(c=>[c.id,c]));
    for(const c of checks){
      assert(['normal','negative','mutation','recovery'].includes(c.kind)&&targets.includes(c.target)&&scalar(c.expected),
        '검사 종류·대상·기대값 확인: '+c.id);
      if(c.kind==='normal')continue;
      const control=definitions.get(c.control);
      if(c.kind==='recovery'){
        const mutation=definitions.get(c.mutation);
        assert(mutation?.kind==='mutation'&&mutation.target===c.target&&mutation.control===c.control&&
          control?.kind==='normal'&&control.expected===c.expected,'같은 결함의 복구 대조 필요: '+c.id);
        continue;
      }
      assert(control?.kind==='normal'&&control.target===c.target&&text(c.fault)&&text(c.expected)&&
        !/^(?:fail|error|reject|pass|skip|blocked)$/i.test(c.expected.trim()),
        '동일 대상의 정상 대조군, 결함과 구체적인 거부 사유 필요: '+c.id);
    }
    for(const target of targets) {
      const group=checks.filter(c=>c.target===target);
      assert(group.some(c=>c.kind==='normal'),'정상 대조군 누락: '+target);
      if(risk==='validator')assert(group.some(c=>c.kind==='mutation'),'검증기 결함 주입 누락: '+target);
      if(risk==='high')assert(group.some(c=>['negative','mutation'].includes(c.kind)),'고위험 실패 사례 누락: '+target);
      for(const c of group.filter(c=>c.kind==='mutation'))
        assert(group.some(r=>r.kind==='recovery'&&r.mutation===c.id),'결함 제거 뒤 재통과 근거 누락: '+c.id);
    }
  }
}

function stagePolicy(expectations,id) {
  const rules=expectations.filter(e=>e.evidence&&Object.hasOwn(e.evidence,id)).map(e=>e.evidence[id]);
  assert(rules.every(r=>JSON.stringify(r)===JSON.stringify(rules[0])),'겹치는 증거 기준 불일치: '+id);
  return rules[0];
}

function inputHashes(root,rule,reader) {
  if(!rule)return [];
  return rule.inputs.map(file=>{
    try {
      if(reader===read)return [file,fileHash(root,file)];
      const data=reader(root,file);
      return [file,data===null?null:hash(data)];
    } catch {return [file,null];}
  });
}

function inspectResults(rule,rows) {
  const required=new Map(rule.checks.map(c=>[c.id,c]));
  const seen=new Set(),passed=new Set(),issues=[];
  const fields=['id','kind','target','status','actual'];
  const levels=new Map();
  if(rule.coverage) {
    fields.push('level');
    for(const r of rule.coverage.requirements)levels.set(r.id,r.level);
  }
  if(!Array.isArray(rows))issues.push('검사 결과 목록 누락');
  else for(const row of rows) {
    if(!exact(row,fields)||!required.has(row.id)) {
      issues.push('미등록 검사 또는 결과 형식 오류');continue;
    }
    const c=required.get(row.id);
    if(seen.has(c.id)){issues.push('중복 검사: '+c.id);passed.delete(c.id);continue;}
    seen.add(c.id);
    if(rule.coverage&&row.level!==levels.get(c.requirement))issues.push('요구한 검증 수준 불일치: '+c.id);
    else if(row.kind!==c.kind||row.target!==c.target)issues.push('검사 종류·대상 불일치: '+c.id);
    else if(row.status!==(['normal','recovery'].includes(c.kind)?'PASS':'REJECT')||row.actual!==c.expected)
      issues.push('상태·관찰값 불일치: '+c.id);
    else passed.add(c.id);
  }
  for(const id of required.keys())if(!seen.has(id))issues.push('필수 검사 누락: '+id);
  for(const c of rule.checks.filter(c=>c.kind==='mutation')){
    const order=Array.isArray(rows)?rows.map(r=>r?.id):[];
    const recovery=rule.checks.find(r=>r.kind==='recovery'&&r.mutation===c.id);
    if(order.indexOf(c.control)>=order.indexOf(c.id)||order.indexOf(c.id)>=order.indexOf(recovery.id)){
      issues.push('정상·결함·복구 순서 불일치: '+c.id);
      passed.delete(c.id);
    }
  }
  const covered=rule.targets.filter(t=>rule.checks.filter(c=>c.target===t).every(c=>passed.has(c.id)));
  const requirements=rule.coverage?.requirements.map(r=>{
    const group=rule.checks.filter(c=>c.requirement===r.id);
    return {id:r.id,passed:group.filter(c=>passed.has(c.id)).length,required:group.length,
      outstanding:group.filter(c=>!passed.has(c.id)).map(c=>c.id)};
  });
  return {valid:!issues.length,issues:issues.slice(0,20),...(requirements?{requirements}:{}),passed:passed.size,required:required.size,
    covered:covered.length,targets:rule.targets.length};
}

function inspectProof(rule,context,proof,proofRoot) {
  const fail=reason=>({valid:false,issues:[reason],passed:0,required:rule?.checks.length||0,
    covered:0,targets:rule?.targets.length||0});
  if(!rule)return fail('독립 증거 기준 미등록');
  if(!text(context.revision))return fail('대상 버전 확인 필요');
  if(!proof)return fail('근거 미제출');
  if(!exact(proof,['file','hash'])||!text(proof.file)||!/^[a-f0-9]{64}$/.test(proof.hash))return fail('근거 경로·지문 확인 필요');
  let data;
  try {
    const raw=read(proofRoot,proof.file);
    if(!raw?.trim()||hash(raw)!==proof.hash)return fail('근거 누락·비어 있음·변경');
    data=JSON.parse(raw);
  } catch {return fail('읽을 수 없는 근거 또는 JSON 형식 오류');}
  const fields=['version','route','stage','revision','fingerprint','results'];
  if(rule.changeReview)fields.push('changes');
  if(rule.artifacts)fields.push('artifacts');
  if(rule.coverage)fields.push('review');
  if(!exact(data,fields)||data.version!==1||
    data.route!==context.route||data.stage!==context.stage||data.revision!==context.revision||
    data.fingerprint!==context.fingerprint)return fail('근거의 대상·단계·버전·지문 불일치');
  if(rule.artifacts) {
    if(!exact(data.artifacts,rule.artifacts))return fail('증거 원본 목록 불일치');
    for(const file of rule.artifacts) {
      try {
        if(fileHash(proofRoot,file,true)!==data.artifacts[file])return fail('증거 원본 지문 불일치');
      } catch {return fail('증거 원본 누락·비어 있음·확인 불가');}
    }
  }
  if(rule.coverage&&!checkReview(data.review,rule,validators))return fail('독립 반례 검토 누락·미확인 또는 허점 발견');
  if(rule.changeReview){
    const problem=require('./change-review').reviewProblem(data.changes,context.changes,proofRoot);
    if(problem)return fail(problem);
  }
  return inspectResults(rule,data.results);
}

module.exports={assessCoverage,validatePolicy,stagePolicy,inputHashes,inspectProof};
