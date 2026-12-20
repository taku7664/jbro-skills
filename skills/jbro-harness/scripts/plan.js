'use strict';

// Read-only acceptance for a PLAN that lives outside an installed project harness.
const {read,hash,projectRoot,norm}=require('./files');
const {assert}=require('./design');
const {validatePolicy,inputHashes,inspectProof,assessCoverage}=require('./evidence');

const id=value=>typeof value==='string' && /^[a-z0-9][a-z0-9_-]{0,95}$/.test(value);

// The plan owns the population. The checklist cannot silently remove a required phase.
// Ignore mutable progress sections and checkbox state, but retain the actual tasks.
function fixed(text,end) {
  const lines=norm(text).split('\n');
  const at=lines.findIndex(line=>line.trim()===end);
  return (at<0?lines:lines.slice(0,at)).join('\n').trim()
    .replace(/^(\s*[-*+] )\[[xX ]\] /gm,'$1[ ] ');
}

function planScope(plan,spec,pin) {
  const document=read(plan,'PLAN.md'),issues=[],docs=new Map();
  const ids=spec.phases.map(p=>p?.id);
  assert(ids.every(id),'단계 ID 확인 필요');
  const population=hash(JSON.stringify([document===null?'checklist':'plan',spec.id,[...ids].sort()]));
  let common=population;
  if(document!==null) {
    const body=fixed(document,'## 진행 순서');
    common=hash(JSON.stringify([spec.id,body]));
    const sections=body.split(/^## 인수 범위[ \t]*$/m);
    const acceptance=sections.length===2?sections[1].split(/^## /m)[0]:'';
    const files=new Set();
    for(const line of acceptance.split('\n')) {
      if(!/^\s*\|/.test(line)||/^\s*\|\s*(?:단계 ID|기준 ID|:?-+)/.test(line))continue;
      const match=line.match(/^\s*\|\s*\[([^\]]+)\]\(([^()#]+\.md)\)\s*\|/);
      if(!match||!id(match[1])){issues.push('인수 범위 표의 단계 ID와 문서 링크 확인 필요');continue;}
      const [,stage,file]=match;
      if(docs.has(stage)||files.has(file.toLowerCase())||file.toLowerCase()==='plan.md'){
        issues.push('중복 단계 또는 문서: '+stage);continue;
      }
      files.add(file.toLowerCase());
      const text=read(plan,file);
      const stable=text&&fixed(text,'## 실제 결과와 발견');
      if(!stable)issues.push('단계 문서 누락: '+stage);
      docs.set(stage,stable?hash(stable):null);
    }
    if(!docs.size)issues.push('PLAN.md 인수 범위에 필수 단계 목록 필요');
    for(const stage of docs.keys())if(!ids.includes(stage))issues.push('검수표의 필수 단계 누락: '+stage);
    for(const stage of ids)if(!docs.has(stage))issues.push('계획에 미등록된 검사 단계: '+stage);
    if(!pin)issues.push('독립적으로 보관한 scopeDigest 필요');
  }
  const digest=hash(JSON.stringify([common,[...docs],spec]));
  if(pin!==undefined&&pin!==digest)issues.push('기존 인수 범위 지문 불일치');
  const scope={mode:document===null?'checklist':'plan',digest,issues,
    ...(document===null?{warning:'검수표 한정 · 전체 계획과의 일치 여부 미확인'}:{required:[...docs.keys()]})};
  return {scope,docs,common};
}

function verifyPlan(root,planDir,proofDir,input,before) {
  const plan=projectRoot(planDir);
  const proofRoot=proofDir?projectRoot(proofDir):plan;
  const spec=JSON.parse(read(plan,'checks.json'));
  assert(spec?.version===1&&id(spec.id)&&Array.isArray(spec.phases)&&spec.phases.length,'계획 검수표 확인 필요');
  const completed=input.completed??{},invalidated=input.invalidated??[];
  assert(typeof completed==='object'&&!Array.isArray(completed)&&Array.isArray(invalidated),'완료·철회 목록 확인 필요');
  const {scope,docs,common}=planScope(plan,spec,input.scopeDigest);
  const phases=new Map(),route='plan/'+spec.id;
  for(const phase of spec.phases) {
    const {id:stage,dependsOn}=phase;
    assert(id(stage)&&!phases.has(stage)&&Array.isArray(dependsOn)&&new Set(dependsOn).size===dependsOn.length&&
      dependsOn.every(dep=>phases.has(dep)),'단계 ID 중복 또는 선행 단계 확인 필요');
    const rule=phase.evidence;
    assert(rule,'필수 단계의 증거 기준 누락: '+stage);
    validatePolicy({sequence:[stage],evidence:{[stage]:rule}});
    const inputs=inputHashes(root,rule,read);
    inputs.push(['@plan',common],['@phase',scope.mode==='plan'?(docs.get(stage)??null):'checklist']);
    const coverage=assessCoverage(root,rule,input.revision);
    const changes=require('./change-review').assess(root,rule,before,input,proofRoot);
    if(changes)inputs.push(['@changes',changes.digest??null]);
    if(coverage?.discovery?.digest)inputs.push(['@discovery',coverage.discovery.digest]);
    const parents=dependsOn.map(dep=>[dep,phases.get(dep).fingerprint,completed[dep]?.proof?.hash]);
    const fingerprint=hash(JSON.stringify([root,route,stage,input.revision,parents,rule,inputs]));
    const proof=inspectProof(rule,{route,stage,fingerprint,revision:input.revision,changes},completed[stage]?.proof,proofRoot);
    if(changes)proof.issues.push(...changes.issues);
    if((input.changed!==undefined||before)&&!spec.phases.some(p=>p.evidence?.changeReview))
      proof.issues.push('변경 영향 검토 기준 미등록');
    const blockedBy=dependsOn.filter(dep=>phases.get(dep).status!=='verified');
    if(invalidated.includes(stage))proof.issues.push('완료 판정 철회');
    if(inputs.some(([,digest])=>!digest))proof.issues.push('검증 대상 또는 단계 문서 누락·확인 불가');
    if(Object.hasOwn(completed,stage)&&completed[stage]?.fingerprint!==fingerprint)proof.issues.push('단계 지문 불일치');
    if(coverage?.issues.length) {
      proof.issues.push(...coverage.issues);
      proof.covered=0;
    }
    proof.valid=!proof.issues.length;
    const status=blockedBy.length?'blocked':proof.valid?'verified':
      Object.hasOwn(completed,stage)||invalidated.includes(stage)?'reopened':'pending';
    phases.set(stage,{id:stage,...(coverage?{coverage}:{}),...(changes?{changes}:{}),status,fingerprint,blockedBy,proof,outside:rule.outside||[]});
  }
  for(const key of [...Object.keys(completed),...invalidated])assert(phases.has(key),'등록되지 않은 단계');
  const stages=[...phases.values()];
  const count=stages.filter(s=>s.status==='verified').length;
  const required=new Set([...phases.keys(),...docs.keys()]).size;
  const verified=count===required&&!scope.issues.length;
  return {route,stages,scope,verified,planVerified:verified&&scope.mode==='plan',status:verified?'verified':'failed',
    progress:{verified:count,required},
    reopened:stages.filter(s=>s.status==='reopened'||s.status==='blocked'&&Object.hasOwn(completed,s.id)).map(s=>s.id),
    ready:stages.filter(s=>['pending','reopened'].includes(s.status)).map(s=>s.id)};
}
module.exports={verifyPlan};
