'use strict';

const path = require('node:path').posix;
const {read,hash,size} = require('./files');
const {graph,index,key,inspectText,entry,assert} = require('./design');
const {contracts,boundaries,readingCost}=require('./contracts');
const {stagePolicy,inputHashes,inspectProof,assessCoverage}=require('./evidence');

function load(root) {
  const config=JSON.parse(read(root,index));
  assert(config?.version===1,'먼저 프로젝트 초안을 적용하세요.');
  return config;
}

function entries(root,env,cwd,reader=read) {
  assert(['codex','claude'].includes(env),'codex 또는 claude를 선택하세요.');
  const dirs=[''];
  if(cwd) for(const part of cwd.split('/')) {
    assert(part && part!=='.' && part!=='..','작업 위치 확인 필요');
    dirs.push(path.join(dirs.at(-1),part));
  }
  const files=new Map();
  const add=(dir,file)=>{
    const name=path.join(dir,file);
    const text=reader(root,name);
    if(!text?.trim()) return false;
    files.set(name,text);
    return true;
  };
  for(const dir of dirs) {
    if(env==='codex') add(dir,'AGENTS.override.md') || add(dir,'AGENTS.md');
    else {
      const present=add(dir,'CLAUDE.md');
      add(dir,'.claude/CLAUDE.md');
      if(present && files.get(path.join(dir,'CLAUDE.md')).trim()==='@AGENTS.md')
        assert(add(dir,'AGENTS.md'),'공통 본문 누락');
    }
  }
  return files;
}

function simulate(root,input,config=load(root),reader=read,proofRoot=root,before) {
  const {modules,routes,required}=graph(config);
  const route=routes.find(r=>r.requests.some(q=>key(q)===key(input.request||'')));
  const chosen=input.route ? routes.find(r=>r.id===input.route):route;
  if(!chosen || (route && chosen!==route) || (!route && !input.reason?.trim()))
    return {status:'unresolved',reason:'의도와 제한을 대조한 후 행동과 선택 근거를 지정하세요.',choices:routes.map(r=>r.id)};
  const flags=input.conditions||[];
  assert(Array.isArray(flags)&&flags.every(f=>typeof f==='string'),'조건 목록 확인 필요');
  const auto=entries(root,input.environment||'codex',input.cwd,reader);
  const available=new Map(auto), excluded=[], stages=[], seen=new Set();
  const agent=auto.get('AGENTS.md')||'';
  assert(agent && entry(agent,{modules,routes,required},config.entry).text===agent,'진입점과 경로표 불일치');
  const expectations=contracts(root,reader).filter(t=>key(t.request)===key(input.request||'') &&
    (!t.environment||t.environment===(input.environment||'codex')) && (!t.cwd||t.cwd===input.cwd) &&
    JSON.stringify(t.conditions||[])===JSON.stringify(flags)).map(t=>t.expect);
  const base=[...auto].map(([file,body])=>[file,hash(body)]);
  const operation={root,request:key(input.request||''),environment:input.environment||'codex',cwd:input.cwd||'',
    revision:input.revision,route:chosen.id,flags};
  const routeCriteria=expectations.map(({evidence,...criteria})=>criteria);
  let previous=hash(JSON.stringify([operation,chosen,base,routeCriteria]));
  let allowResume=true;
  const revoked=input.invalidated??[];
  assert(Array.isArray(revoked)&&revoked.every(x=>typeof x==='string'),'철회할 단계 ID 확인 필요');
  function stage(id,reason) {
    const documents=[],visited=new Set();
    function open(name,because) {
      if(visited.has(name)) return;
      visited.add(name);
      const m=modules.get(name);
      for(const ref of m.need) open(ref,'필수 · '+name);
      for(const [flag,refs] of Object.entries(m.optional)) {
        if(flags.includes(flag)) for(const ref of refs) open(ref,'조건 · '+flag);
        else excluded.push({ids:refs,reason:'조건 불충족 · '+flag});
      }
      const text=available.get(m.file)??reader(root,m.file);
      assert(text!==null && hash(text)===config.revisions[m.file],'근거가 변경됐거나 누락됨: '+m.file);
      available.set(m.file,text);
      documents.push({id:name,file:m.file,because,reused:seen.has(name),...size(text)});
      seen.add(name);
    }
    for(const common of required) open(common,'공통');
    open(id,reason);
    const rule=stagePolicy(expectations,id);
    const inputs=inputHashes(root,rule,reader);
    const coverage=assessCoverage(root,rule,input.revision);
    const changes=require('./change-review').assess(root,rule,before,input,proofRoot);
    if(changes)inputs.push(['@changes',changes.digest??null]);
    if(coverage?.discovery?.digest)inputs.push(['@discovery',coverage.discovery.digest]);
    previous=hash(JSON.stringify([previous,id,rule,inputs,documents.map(d=>[d.file,config.revisions[d.file]])]));
    const evidence=Object.hasOwn(input.completed||{},id)?input.completed[id]:undefined;
    const proof=inspectProof(rule,{route:chosen.id,stage:id,revision:input.revision,fingerprint:previous,changes},
      evidence?.proof,proofRoot);
    if(changes)proof.issues.push(...changes.issues);
    if(inputs.some(([,digest])=>digest===null))proof.issues.push('검증 대상 파일 누락 또는 확인 불가');
    if(evidence&&evidence.fingerprint!==previous)proof.issues.push('이전 단계·입력·검사 기준 변경');
    if(revoked.includes(id))proof.issues.push('완료 판정 철회');
    if(coverage?.issues.length) {
      proof.issues.push(...coverage.issues);
      proof.covered=0;
    }
    proof.valid=!proof.issues.length;
    if(!allowResume)proof.blockedBy=stages.find(s=>!s.resume)?.id;
    allowResume=allowResume&&proof.valid;
    stages.push({id,...(coverage?{coverage}:{}),...(changes?{changes}:{}),documents,fingerprint:previous,resume:allowResume,proof,
      ...(rule?{risk:rule.risk,outside:rule.outside||[]}:{} )});
    // Invalidate downstream results when the upstream evidence changes.
    if(evidence?.proof?.hash)previous=hash(JSON.stringify([previous,evidence.proof.hash]));
  }
  const skipped=[],executed=new Set(),unmodeled=[];
  function execute(id,reason) {
    if(executed.has(id))return;
    executed.add(id);
    const m=modules.get(id);
    for(const dep of m.run)execute(dep,'선행 실행 · '+id);
    stage(id,reason);
    if(m.steps.length && /건너[뛰뛴]|생략|skip\b/i.test(available.get(m.file)) &&
      !m.steps.some(step=>modules.get(step).when||modules.get(step).unless))unmodeled.push(id);
    for(const step of m.steps) {
      const {when,unless}=modules.get(step);
      if(when&&!flags.includes(when)||unless&&flags.includes(unless))
        skipped.push({id:step,when,unless});
      else stage(step,'단계 · '+id);
    }
  }
  for(const id of chosen.actions) execute(id,'요청 · '+chosen.id);
  if(unmodeled.length)return {status:'unresolved',route:chosen.id,unmodeled,
    reason:'본문의 분기를 when 또는 unless 조건으로 먼저 명시하세요.'};
  const selected=new Set(stages.map(s=>s.id));
  assert(revoked.every(id=>selected.has(id)),'철회 대상이 현재 실행 경로에 없습니다.');
  if(input.completed)assert(Object.keys(input.completed).every(id=>selected.has(id)),'현재 경로 밖의 완료 근거');
  const violations=boundaries(input.request||'',stages,modules);
  const cost=readingCost(stages,auto);
  if(input.failed) {
    const at=stages.findIndex(s=>s.id===input.failed);
    assert(at>=0,'실패 단계 확인 필요');
    const target=modules.get(input.failed).recoverTo||input.failed;
    const back=stages.findIndex(s=>s.id===target);
    assert(back>=0 && back<=at,'생략된 복귀 단계 확인 필요');
    for(const stage of stages.slice(back)){
      stage.resume=false;
      stage.proof.issues.push('실패 단계에서 복귀: '+input.failed);
      stage.proof.valid=false;
    }
  }
  const measure=map=>[...map.values()].reduce((sum,text)=>sum+size(text).chars,0);
  const routeVerified=expectations.length>0;
  const review=[];
  if((input.changed!==undefined||before)&&!stages.some(s=>s.changes)){
    review.push('변경 영향 검토 기준 미등록');
    for(const stage of stages)stage.resume=false;
  }
  if(!routeVerified)review.push('해당 요청·조건에 독립 검수 기준이 없음');
  if(stages.some(s=>/^(commit|publish|deploy)$/.test(s.id)) &&
    [...modules.values()].some(m=>m.kind==='rule'&&/security|보안|민감정보/.test(m.id+' '+m.title)) &&
    ![...seen].some(id=>/security|보안|민감정보/.test(id+' '+modules.get(id).title)))
    review.push('민감한 작업에 보호 규칙이 연결되지 않음 · 현재 프로젝트 원본 대조 필요');
  if(input.expect)expectations.push(input.expect);
  const missing=expectations.flatMap(t=>t.include||[]).filter(id=>!seen.has(id));
  const extra=expectations.flatMap(t=>t.exclude||[]).filter(id=>seen.has(id));
  const over=expectations.some(t=>seen.size>t.maxFiles||cost.lines>t.maxLines||
    cost.chars>t.maxChars||cost.perStage.some(s=>s.addedLines>t.maxStageLines));
  const wrongStop=expectations.some(t=>t.stop!==undefined && chosen.stop!==t.stop);
  const unexpected=expectations.some(t=>t.sequence&&JSON.stringify(stages.map(s=>s.id))!==JSON.stringify(t.sequence));
  const routeFailed=!!(violations.length||missing.length||extra.length||over||wrongStop||unexpected);
  if(routeFailed)for(const stage of stages)stage.resume=false;
  const verified=routeVerified&&!routeFailed&&stages.every(s=>s.resume);
  const verification={completed:stages.filter(s=>s.resume).length,required:stages.length,
    missingPolicies:stages.filter(s=>!s.risk).map(s=>s.id)};
  const reopened=stages.filter(s=>!s.resume&&Object.hasOwn(input.completed||{},s.id)).map(s=>s.id);
  const completion=verified?'verified':reopened.length?'reopened':routeFailed?'failed':'unverified';
  return {verified,verification,routeVerified:routeVerified&&!routeFailed,completion,reopened,review,violations,cost,skipped,
    status:routeFailed?'failed':'predicted',
    route:chosen.id,reason:route?'등록 요청과 일치':input.reason,auto:[...auto.keys()],
    automaticChars:measure(auto),additionalChars:measure(available)-measure(auto),
    stages,next:stages.find(s=>!s.resume)?.id??null,excluded,
    notSelected:routes.filter(r=>r.id!==chosen.id).map(r=>r.id),stop:chosen.stop,
    missing,extra,over,wrongStop,unexpected};
}

function audit(root,tests=[],context={},config=load(root),reader=read) {
  const {modules}=graph(config);
  const files=new Map(),issues=[];
  for(const name of ['AGENTS.md','CLAUDE.md',...[...modules.values()].map(m=>m.file)]) {
    const text=reader(root,name);
    if(text===null) {issues.push({file:name,reason:'문서 누락'});continue;}
    files.set(name,text);
    if(name==='CLAUDE.md' ? text!=='@AGENTS.md\n' :
        name!=='AGENTS.md' && hash(text)!==config.revisions[name])
      issues.push({file:name,reason:'원본 변경 또는 중복 본문'});
  }
  const {errors,warnings}=inspectText(root,files,reader);
  const independent=contracts(root,reader);
  const covered=new Set(independent.filter(t=>!t.conditions?.length&&!t.cwd&&!t.environment).map(t=>key(t.request)));
  const missing=config.routes.flatMap(r=>r.requests.filter(q=>!covered.has(key(q))).map(()=>r.id));
  if(missing.length)warnings.push({reason:'독립 검수 기준 미등록',routes:[...new Set(missing)]});
  const defaults=config.routes.flatMap(r=>r.requests.filter(q=>!covered.has(key(q))).map(request=>({request})));
  const cases=[...defaults,...independent,...tests].map(input=>{
    try {const result=simulate(root,{...context,...input},config,reader);
      for(const stage of result.stages||[])
        for(const reason of stage.coverage?.issues||[])issues.push({route:result.route,stage:stage.id,reason});
      if(result.review?.some(msg=>msg.includes('보호 규칙')))
        warnings.push({route:result.route,reason:'보호 규칙의 적용 여부 미검증'});
      const failure=result.status==='unresolved'?result.reason:
        result.violations?.length?'요청 범위를 벗어난 단계 · '+result.violations.join(', '):
        result.missing?.length?'필수 항목 누락 · '+result.missing.join(', '):
        result.extra?.length?'금지 항목 포함 · '+result.extra.join(', '):'종료점·단계 순서·열람량 대조 필요';
      if(result.status!=='predicted') issues.push({reason:failure,route:result.route,violations:result.violations,
        missing:result.missing,extra:result.extra,wrongStop:result.wrongStop,unexpected:result.unexpected,over:result.over});
      return result;
    } catch(e) {issues.push({reason:e.message});return {status:'failed'};}
  });
  return {errors:[...errors,...issues],warnings,cases,coverage:{independent:independent.length,unverified:missing.length}};
}
module.exports={simulate,audit,entries};
