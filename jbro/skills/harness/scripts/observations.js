'use strict';

const fs=require('node:fs');
const path=require('node:path');
const {read,hash,projectRoot}=require('./files');
const {assert}=require('./design');
const {outside,replace}=require('./apply');

const types=new Map([
  ['mistake','실수 · 같은 입력으로 재현하고 코드와 회귀 테스트 확인'],
  ['explanation','반복 설명 · 기존 규칙의 위치와 적용 조건 확인'],
  ['research','반복 조사 · 원본 링크와 조회 도구 확인'],
  ['missed-check','검수 누락 · 완료 조건과 테스트 확인'],
  ['sequence','비효율적인 순서 · 선행 조건과 재작업 구간 확인'],
  ['reading','과잉 열람 · 참조 조건과 선택 경로 확인']
]);
const history='MISTAKES.md';

// Consent lives outside the checkout. A cloned file must never opt a user in.
function consent(root,state,action='status') {
  root=projectRoot(root);
  const dir=outside(root,state);
  const identity=file=>{
    const stat=fs.lstatSync(file,{bigint:true,throwIfNoEntry:false});
    if(!stat)return '-';
    assert(!stat.isSymbolicLink() && stat.ino && stat.birthtimeNs,'프로젝트 식별 근거 확인 필요');
    return [stat.dev,stat.ino,stat.birthtimeNs].join('/');
  };
  // A path can be reused by another checkout. Old path-only consent is not inherited.
  const key=hash([root,identity(root),identity(path.join(root,'.git'))].join('|'));
  const filename='consent-'+key+'.json';
  const current=read(dir,filename);
  const value=JSON.stringify({root,key,scope:'project-observations-v2'});
  assert(['status','enable','disable'].includes(action),'동의 작업 확인 필요');
  assert(current===null || current===value,'동의 파일 대조 필요');
  if(action==='enable' && !current) replace(dir,filename,null,value);
  if(action==='disable' && current) replace(dir,filename,value,null);
  return {root,enabled:read(dir,filename)===value};
}

function validate(value) {
  assert(typeof value==='string' && value.trim() && value.length<=180 &&
    !/[\x00-\x1f<>`@]|https?:|[\\/][\\/]|[A-Za-z]:[\\/]|\.env\b|\.pem\b|\.key\b|credentials\.|password|bearer|secret|api[_-]?key|token\s*[:=]|비밀번호|[A-Za-z0-9_-]{32,}/i.test(value),
    '개인정보·비밀·원문 로그 없이 짧게 요약하세요.');
  return value.trim();
}
function recordBody(section) {
  const at=section.indexOf(' -->\n');
  const body=section.slice(at+5);
  assert(at===64 && hash(body)===section.slice(0,at),'수동으로 바뀐 기록 보존');
  return body;
}

function observe(root,state,input) {
  const {type,task,incident}=input;
  assert(types.has(type) && [task,incident].every(x=>typeof x==='string' && /^[a-z0-9-]{1,30}$/.test(x)),'유형·작업·사건 식별자 확인 필요');
  const id=type+'/'+incident;
  const lines=['## '+id,'- 단계 · '+validate(input.stage),'- 현상 · '+validate(input.fact),
    '- 영향 · '+validate(input.impact),'- 근거 · '+validate(input.evidence),
    '- 원인 가설 · '+validate(input.hypothesis||'미확인'),'- 검토 후보 · '+types.get(type),
    '- 후속 확인 · '+validate(input.followup||'미확인')];
  if(!state || !consent(root,state).enabled) return {saved:false,reason:'기록 미동의',preview:lines};
  const src=read(root,history);
  const text=src??'';
  const begin='<!-- project-observation '+id+' ';
  const pos=text.indexOf(begin);
  const end='<!-- /project-observation -->';
  const status=input.status||'open';
  assert(['open','testing','resolved'].includes(status),'상태 확인 필요');
  if(status==='resolved')assert(input.followup && input.before && input.after && input.counter,'개선 전후와 반대 사례 근거 필요');
  let tasks=[],first='',tail='',head=text,log=[],priorStatus;
  if(pos!==-1) {
    const last=text.indexOf(end,pos);
    assert(last>pos && pos===text.lastIndexOf(begin),'기록 중복 또는 손상');
    const section=text.slice(pos,last);
    const body=recordBody(section.slice(begin.length));
    log=body.split('\n').filter(l=>l.startsWith('- 이력 · '));
    priorStatus=body.match(/^- 상태 · (.+)$/m)?.[1];
    const old=body.match(/^- 작업 · ([a-z0-9,-]+)$/m);
    assert(old,'기록 형식 확인 필요');
    tasks=old[1].split(',');
    first = body.match(/^- 최초 · (.+)$/m)?.[1];
    if(!log.length)log.push('- 이력 · 이전 기록 · '+tasks.length+' · '+body.match(/^- 근거 · (.+)$/m)?.[1]);
    head=text.slice(0,pos);
    tail=text.slice(last+end.length);
  }
  const recurrence=priorStatus==='resolved' && !tasks.includes(task);
  if(!tasks.includes(task)) tasks.push(task);
  const verification=[input.before,input.after,input.counter].map(v=>v===undefined?'미확인':validate(v));
  const event=[task,status,validate(input.evidence),...verification].join(' · ');
  if(!log.at(-1)?.endsWith(' · '+event))
    log.push('- 이력 · '+(recurrence?'재발':'관찰')+' · '+event);
  const now=new Date().toISOString();
  const body=[...lines,'- 상태 · '+status,...log,'- 작업 · '+tasks.join(','),'- 발생 횟수 · '+tasks.length,
    '- 최초 · '+(first||now),'- 갱신 · '+now,''].join('\n');
  const next=head+(pos<0 && head?'\n\n':'')+begin+hash(body)+' -->\n'+body+end+(pos<0?'\n':tail);
  assert(Buffer.byteLength(next)<=2*1024*1024,'프로젝트 기록 크기 확인 필요');
  replace(root,history,src,next);
  return {saved:true,file:history,id,count:tasks.length};
}
// Explicit improvement review returns only validated summaries, never arbitrary Markdown.
function improvements(root,filter={}) {
  const text=read(root,history)||'',items=[],invalid=[];
  for(const m of text.matchAll(/<!-- project-observation ([a-z-]+)\/([a-z0-9-]{1,30}) ([\s\S]*?)<!-- \/project-observation -->/g)){
    const [,type,incident,section]=m;
    if(!types.has(type)||filter.type&&type!==filter.type||filter.incident&&incident!==filter.incident)continue;
    try {
      const body=recordBody(section),count=Number(body.match(/^- 발생 횟수 · (\d+)$/m)?.[1]);
      const status=body.match(/^- 상태 · (open|testing|resolved)$/m)?.[1]||'open';
      const evidence=validate(body.match(/^- 근거 · (.+)$/m)?.[1]);
      const item={type,incident,count,status,evidence,repeated:count>1,
        recurred:body.includes('- 이력 · 재발 · '),review:types.get(type)};
      if(filter.incident)item.context={stage:validate(body.match(/^- 단계 · (.+)$/m)?.[1]),
        fact:validate(body.match(/^- 현상 · (.+)$/m)?.[1]),impact:validate(body.match(/^- 영향 · (.+)$/m)?.[1]),
        followup:validate(body.match(/^- 후속 확인 · (.+)$/m)?.[1])};
      if(filter.incident) item.history=body.split('\n').filter(l=>l.startsWith('- 이력 · ')).slice(-10)
        .map(l=>l.split(' · ').map(validate).join(' · '));
      items.push(item);
    } catch {invalid.push(type+'/'+incident);}
  }
  items.sort((a,b)=>Number(a.status==='resolved')-Number(b.status==='resolved')||b.count-a.count);
  return {total:items.length,items:items.slice(0,20),invalid};
}
module.exports={consent,observe,improvements};
