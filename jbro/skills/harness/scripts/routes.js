'use strict';

const path = require('node:path').posix;
const {read,hash,size} = require('./files');
const {graph,index,key,inspectText,start,end,assert} = require('./design');

function load(root) {
  const config=JSON.parse(read(root,index));
  assert(config?.version===1,'먼저 프로젝트 초안을 적용하세요.');
  return config;
}

function entries(root,env,cwd) {
  assert(['codex','claude'].includes(env),'codex 또는 claude를 선택하세요.');
  const dirs=[''];
  if(cwd) for(const part of cwd.split('/')) {
    assert(part && part!=='.' && part!=='..','작업 위치 확인 필요');
    dirs.push(path.join(dirs.at(-1),part));
  }
  const files=new Map();
  const add=(dir,file)=>{
    const name=path.join(dir,file);
    const text=read(root,name);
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

function simulate(root,input,config=load(root)) {
  const {modules,routes,required}=graph(config);
  const route=routes.find(r=>r.requests.some(q=>key(q)===key(input.request||'')));
  const chosen=input.route ? routes.find(r=>r.id===input.route):route;
  if(!chosen || (route && chosen!==route) || (!route && !input.reason?.trim()))
    return {status:'unresolved',reason:'의도와 제한을 대조한 후 행동과 선택 근거를 지정하세요.',choices:routes.map(r=>r.id)};
  const flags=input.conditions||[];
  const auto=entries(root,input.environment||'codex',input.cwd);
  const available=new Map(auto), excluded=[], stages=[], seen=new Set();
  const agent=auto.get('AGENTS.md')||'';
  assert(agent.includes(start) && agent.includes(end) && hash(agent.slice(agent.indexOf(start),agent.indexOf(end)+end.length))===config.entry,'진입점 재정의 또는 관리 구간 불일치');
  const base=[...auto.values()].map(hash);
  let previous=hash(JSON.stringify([chosen,base,input.revision,flags]));
  let allowResume=!!input.revision;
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
      const text=available.get(m.file)??read(root,m.file);
      assert(text!==null && hash(text)===config.revisions[m.file],'근거가 변경됐거나 누락됨: '+m.file);
      available.set(m.file,text);
      documents.push({id:name,file:m.file,because,reused:seen.has(name),...size(text)});
      seen.add(name);
    }
    for(const common of required) open(common,'공통');
    open(id,reason);
    previous=hash(JSON.stringify([previous,documents.map(d=>[d.file,config.revisions[d.file]])]));
    const evidence=input.completed?.[id];
    allowResume=allowResume && evidence?.fingerprint===previous && !!evidence?.proof?.trim();
    stages.push({id,documents,fingerprint:previous,resume:!!allowResume});
  }
  for(const id of chosen.actions) {
    stage(id,'요청 · '+chosen.id);
    for(const step of modules.get(id).steps) stage(step,'단계 · '+id);
  }
  const measure=map=>[...map.values()].reduce((sum,text)=>sum+size(text).chars,0);
  const missing=(input.expect?.include||[]).filter(id=>!seen.has(id));
  const extra=(input.expect?.exclude||[]).filter(id=>seen.has(id));
  const limit=input.expect?.maxFiles;
  const over=limit!==undefined && seen.size>limit;
  const wrongStop=input.expect?.stop!==undefined && chosen.stop!==input.expect.stop;
  const unexpected=(input.expect?.sequence && JSON.stringify(stages.map(s=>s.id))!==JSON.stringify(input.expect.sequence))||false;
  return {status:missing.length||extra.length||over||wrongStop||unexpected?'failed':'predicted',
    route:chosen.id,reason:route?'등록 요청과 일치':input.reason,auto:[...auto.keys()],
    automaticChars:measure(auto),additionalChars:measure(available)-measure(auto),
    stages,next:stages.find(s=>!s.resume)?.id??null,excluded,
    notSelected:routes.filter(r=>r.id!==chosen.id).map(r=>r.id),stop:chosen.stop,
    missing,extra,over,wrongStop,unexpected};
}

function audit(root,tests=[],context={}) {
  const config=load(root);
  const {modules}=graph(config);
  const files=new Map(),issues=[];
  for(const name of ['AGENTS.md','CLAUDE.md',...[...modules.values()].map(m=>m.file)]) {
    const text=read(root,name);
    if(text===null) {issues.push({file:name,reason:'문서 누락'});continue;}
    files.set(name,text);
    if(name==='CLAUDE.md' ? text!=='@AGENTS.md\n' :
        name!=='AGENTS.md' && hash(text)!==config.revisions[name])
      issues.push({file:name,reason:'원본 변경 또는 중복 본문'});
  }
  const {errors,warnings}=inspectText(root,files);
  const cases=[...config.routes.map(r=>({request:r.requests[0]})),...tests].map(input=>{
    try {const result=simulate(root,{...context,...input},config);
      if(result.status!=='predicted') issues.push({reason:'경로 검증 실패',route:result.route});
      return result;
    } catch(e) {issues.push({reason:e.message});return {status:'failed'};}
  });
  return {errors:[...errors,...issues],warnings,cases};
}
module.exports={simulate,audit,entries};
