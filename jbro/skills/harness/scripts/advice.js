'use strict';

const path=require('node:path').posix;
const {assert}=require('./design');
const {fixture,entry}=require('./reading');

// Document shape is evidence for review, never permission to rewrite.
function layouts(facts,links,structure) {
  const signals=new Map();
  function evidence(dir,kind,file) {
    if(dir==='.'||!dir)return;
    if(!signals.has(dir))signals.set(dir,[]);
    const group=signals.get(dir);
    if(group.length<4&&!group.some(s=>s.kind===kind))group.push({kind,file});
  }
  for(const link of links) {
    if(path.dirname(link.from)!==path.dirname(link.to))
      evidence(path.dirname(link.from),'outbound-document',link.from);
  }
  for(const edge of structure.edges){
    if(edge.status!=='linked')continue;
    if(['execute','script','build'].includes(edge.kind))evidence(path.dirname(edge.to),'entrypoint',edge.to);
    if(path.dirname(edge.from)!==path.dirname(edge.to))evidence(path.dirname(edge.from),'dependency',edge.from);
  }
  const folders=new Map(),areas=new Set();
  for(const f of facts) {
    const dir=path.dirname(f.path);
    if(f.kind==='document' && dir!=='.') folders.set(dir,(folders.get(dir)||0)+1);
    if(f.kind==='entry' && dir!=='.'){areas.add(dir);evidence(dir,'guidance',f.path);}
    if(f.kind==='config'&&path.basename(f.path)==='package.json'&&f.scripts?.length&&dir!=='.'){
      areas.add(dir);evidence(dir,'scripts',f.path);
    }
    const domain=f.path.match(/^(.*?(?:plugins|packages|features|services|apps)\/[^/]+)\//);
    if(domain&&signals.has(domain[1]))areas.add(domain[1]);
  }
  const existing=[...folders].sort((a,b)=>b[1]-a[1]).slice(0,8).map(([dir,count])=>({dir,count}));
  const common=links.filter(l=>path.dirname(l.from)!==path.dirname(l.to)).length;
  const recommended=areas.size?'hybrid':existing.length?'preserve':'central';
  const alternatives=[
    {id:'preserve',benefit:'기존 원본과 링크를 그대로 이용',cost:'흩어진 진입점을 검토해야 함',
      paths:existing.map(d=>d.dir)},
    {id:'central',benefit:'작은 저장소의 공통 규칙과 행동을 한곳에서 관리',cost:'기능별 변경과 문서가 멀어질 수 있음',
      paths:['.jbro-harness/rules','.jbro-harness/actions','.jbro-harness/workflows']},
    {id:'hybrid',benefit:'공통 규칙은 루트, 기능별 절차는 담당 폴더 가까이 배치',cost:'영역 간 참조와 중복 검사 필요',
      paths:['.jbro-harness/rules',...[...areas].slice(0,8).map(dir=>dir+'/.jbro-harness/actions')]}
  ];
  return {recommended,evidence:{areas:areas.size,existing,crossFolderLinks:common,owners:[...areas].slice(0,8).map(directory=>({directory,signals:signals.get(directory)})),status:'candidate'},
    alternatives:alternatives.sort((a,b)=>Number(b.id===recommended)-Number(a.id===recommended))};
}

const reasons={
  rule:'공유하는 판단 기준은 규칙 한 곳에서 관리',
  action:'요청이 있을 때만 여는 짧은 절차',
  workflow:'단계별 검수 또는 중간 재개가 필요',
  skill:'반복 호출하며 입력과 종료 조건이 분명한 독립 작업',
  tool:'동일 입력에 같은 결과를 계산하는 반복 절차',
  test:'판정 가능한 검수 누락이나 재발은 회귀 검사 우선',
  keep:'기존 원본을 연결하고 별도 명령 추가는 보류'
};

function classify(facts) {
  if(facts.testable && facts.regression) return 'test';
  if(facts.deterministic && facts.repeated) return 'tool';
  if(facts.sharedRule) return 'rule';
  if(facts.independent && facts.repeated && facts.hasInput && facts.hasStop) return 'skill';
  if(facts.staged) return 'workflow';
  return facts.independent?'action':'keep';
}

function advice(data,activities=[],config) {
  const known=new Map(data.facts.map(f=>[f.path,f]));
  const candidates=[],actions=[],copies=new Map();
  const packages=new Set(data.facts.filter(f=>f.kind==='skill').map(f=>path.dirname(f.path)));
  const registered=new Set((config?.modules||[]).map(m=>m.source||m.location||'.jbro-harness/'+m.id+'.md'));
  const hints=new Map();
  function packaged(file) {
    let dir=path.dirname(file);
    while(dir!=='.') {
      if(packages.has(dir))return true;
      dir=path.dirname(dir);
    }
    return packages.has('.');
  }
  const inbound=new Map();
  for(const {to,from} of data.links) {
    if(!inbound.has(to)) inbound.set(to,new Set());
    inbound.get(to).add(from);
  }
  for(const f of data.facts) {
    if(!f.revision || !/\.md$/i.test(f.path)) continue;
    const incoming=inbound.get(f.path)||new Set();
    const add=(kind,reason,extra={})=>candidates.push({kind,file:f.path,reason,incoming:incoming.size,...extra});
    if(fixture.test(f.path))continue;
    if(f.kind==='entry'||f.kind==='document'||f.kind==='skill') {
      const large=entry.test(f.path)?f.lines>40||f.chars>2000:f.lines>80||f.chars>4000;
      if(large) add('split','분량 초과 · 독립 작업 단위 확인',{lines:f.lines,chars:f.chars,sections:f.sections});
      if(f.steps>=2) add('workflow','여러 단계가 있는 문서 · 독립 검수와 재개 필요성 확인',{steps:f.steps});
      if(f.kind!=='document'||registered.has(f.path))continue;
      const existingSkills=[...incoming].filter(p=>known.get(p)?.kind==='skill');
      if(existingSkills.length)hints.set(f.path,{source:f.path,kind:'keep',existingSkills,review:'기존 호출 경로와 겹치는지 검토'});
      else if(incoming.size>=2)hints.set(f.path,{source:f.path,kind:'action',incoming:incoming.size,review:'여러 호출부 확인 · 독립 요청 이력과 도구·테스트 적합성 대조'});
      if(packaged(f.path))continue;
      if(!existingSkills.length&&f.hasInput&&f.hasStop) hints.set(f.path,{source:f.path,kind:'skill',
        review:'입력과 종료 절 확인 · 반복 호출과 독립 실행 여부를 확인한 뒤 판단'});
      else if(!existingSkills.length&&f.hasChecks) hints.set(f.path,{source:f.path,kind:'test',
        review:'검수 절 확인 · 반복 누락과 기계 판정 가능한 조건 검토'});
      if(copies.has(f.revision)) add('dedupe','동일 본문 · 상대 경로와 소유자 대조 후 제거 검토',{keep:copies.get(f.revision)});
      else copies.set(f.revision,f.path);
      const owner=[...incoming][0];
      if(f.chars<300 && incoming.size===1 && known.get(owner)?.kind==='document' && !packaged(owner) &&
        !registered.has(owner) && path.dirname(owner)===path.dirname(f.path) && !f.hasInput && !f.hasStop)
        add('merge','같은 폴더의 유일한 참조처와 목적 대조',{with:owner});
      if(f.path.startsWith('docs/') && incoming.size) {
        const dirs=new Set([...incoming].map(p=>p.match(/^(.*?(?:plugins|packages|features|services|apps)\/[^/]+)\//)?.[1]));
        if(dirs.size===1 && [...dirs][0]) add('move','한 기능 영역에서만 참조',{to:[...dirs][0]+'/docs/'+path.basename(f.path)});
      }
    }
  }
  for(const m of config?.modules||[]) {
    const source=m.source||m.location||'.jbro-harness/'+m.id+'.md';
    if(!known.has(source)) continue;
    const requests=config.routes.filter(r=>r.actions.includes(m.id)).length;
    if(requests||m.kind==='rule') hints.set(source,{source,kind:m.kind,requests,
      review:requests?'실제 반복 이력과 독립 입출력이 확인되면 스킬 후보':'규칙 원본 유지'});
  }
  assert(Array.isArray(activities),'활동 목록을 확인하세요.');
  for(const activity of activities) {
    const {source,signals,evidence}=activity;
    const fact=known.get(source);
    assert((fact?.revision||fact?.inspection==='static')&&signals &&
      Object.keys(signals).every(k=>['repeated','independent','hasInput','hasStop','staged','deterministic',
        'sharedRule','testable','regression'].includes(k)&&typeof signals[k]==='boolean') &&
      typeof evidence==='string' && evidence.trim() && evidence.length<=180,'활동 원본·판단 근거·조건 확인 필요');
    const existingSkills=[...(inbound.get(source)||[])].filter(p=>known.get(p)?.kind==='skill');
    const result=classify(signals);
    const kind=result==='skill'&&existingSkills.length?'keep':result;
    actions.push({source,kind,existingSkills,evidence,reason:reasons[kind],...(!/\.md$/i.test(source)?{needsDocument:true}:{}),retainWorkflow:kind==='skill'&&!!signals.staged});
    hints.delete(source);
  }
  return {layout:layouts(data.facts,data.links,data.structure),candidates,actions,review:[...hints.values()]};
}
module.exports={advice};
