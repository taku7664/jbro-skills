'use strict';

// Read-only acceptance for a GOAL that lives outside an installed project harness.
const {read,hash,projectRoot}=require('./files');
const {assert}=require('./design');
const {validatePolicy,inputHashes,inspectProof}=require('./evidence');

const id=value=>typeof value==='string' && /^[a-z0-9][a-z0-9_-]{0,95}$/.test(value);
function verifyGoal(root,planDir,proofDir,input) {
  const plan=projectRoot(planDir);
  const proofRoot=proofDir?projectRoot(proofDir):plan;
  const spec=JSON.parse(read(plan,'checks.json'));
  assert(spec?.version===1&&id(spec.id)&&Array.isArray(spec.phases)&&spec.phases.length,'목표 검수표 확인 필요');
  const completed=input.completed??{},invalidated=input.invalidated??[];
  assert(typeof completed==='object'&&!Array.isArray(completed)&&Array.isArray(invalidated),'완료·철회 목록 확인 필요');
  const phases=new Map(),route='goal/'+spec.id;
  for(const phase of spec.phases) {
    const {id:stage,dependsOn}=phase;
    assert(id(stage)&&!phases.has(stage)&&Array.isArray(dependsOn)&&new Set(dependsOn).size===dependsOn.length&&
      dependsOn.every(dep=>phases.has(dep)),'단계 ID 중복 또는 선행 단계 확인 필요');
    const rule=phase.evidence;
    assert(rule,'필수 단계의 증거 기준 누락: '+stage);
    validatePolicy({sequence:[stage],evidence:{[stage]:rule}});
    const inputs=inputHashes(root,rule,read);
    const parents=dependsOn.map(dep=>[dep,phases.get(dep).fingerprint,completed[dep]?.proof?.hash]);
    const fingerprint=hash(JSON.stringify([root,route,stage,input.revision,parents,rule,inputs]));
    const proof=inspectProof(rule,{route,stage,fingerprint,revision:input.revision},completed[stage]?.proof,proofRoot);
    const blockedBy=dependsOn.filter(dep=>phases.get(dep).status!=='verified');
    if(invalidated.includes(stage))proof.issues.push('완료 판정 철회');
    if(inputs.some(([,digest])=>!digest))proof.issues.push('검증 대상 파일 누락 또는 확인 불가');
    if(Object.hasOwn(completed,stage)&&completed[stage]?.fingerprint!==fingerprint)proof.issues.push('단계 지문 불일치');
    proof.valid=!proof.issues.length;
    const status=blockedBy.length?'blocked':proof.valid?'verified':
      Object.hasOwn(completed,stage)||invalidated.includes(stage)?'reopened':'pending';
    phases.set(stage,{id:stage,status,fingerprint,blockedBy,proof,outside:rule.outside||[]});
  }
  for(const key of [...Object.keys(completed),...invalidated])assert(phases.has(key),'등록되지 않은 단계');
  const stages=[...phases.values()];
  const count=stages.filter(s=>s.status==='verified').length;
  return {route,stages,verified:count===stages.length,status:count===stages.length?'verified':'failed',
    progress:{verified:count,required:stages.length},
    reopened:stages.filter(s=>s.status==='reopened'||s.status==='blocked'&&Object.hasOwn(completed,s.id)).map(s=>s.id),
    ready:stages.filter(s=>['pending','reopened'].includes(s.status)).map(s=>s.id)};
}
module.exports={verifyGoal};
