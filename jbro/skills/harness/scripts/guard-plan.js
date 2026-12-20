'use strict';
const path=require('node:path'),fs=require('node:fs');
const {hash,read,safePart}=require('./files');
const {assert}=require('./design');
const {inspect}=require('./guard-scope');
const {planTests}=require('./test-scope');
const agent=require('./guard-agent'),ci=require('./guard-ci');
const {hook}=require('./guard-commit');
const gitHook='.git/hooks/pre-commit',dir='.jbro-harness/guard/';
const configs={codex:'.codex/hooks.json',claude:'.claude/settings.json'};
const validId=s=>typeof s==='string'&&/^[a-z][a-z0-9_-]{0,63}$/.test(s);
const label=s=>typeof s==='string'&&s.trim()&&s.length<=250&&!/[\r\n\0]/.test(s);
const file=s=>label(s)&&s.split('/').every(safePart);
const unique=(list,test)=>Array.isArray(list)&&list.every(test)&&new Set(list).size===list.length;
function fields(value,keys){
  assert(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(k=>keys.includes(k)),'지원하지 않는 정책 필드');
}
function validate(rule,data){
  const common=['id','kind','source'];
  assert(validId(rule?.id),'규칙 ID 확인 필요');
  const src=rule.source;
  if(src?.decision!==undefined){
    fields(src,['decision']);assert(label(src.decision),'사용자 결정 누락');
  }else{
    fields(src,['file','line']);
    assert(file(src.file)&&Number.isSafeInteger(src.line)&&src.line>0&&
      data.texts.get(src.file)?.split('\n')[src.line-1]?.trim(),'규칙의 원문 위치 확인 필요');
  }
  if(rule.kind==='commit'){
    fields(rule,[...common,'detectors']);
    assert(unique(rule.detectors,k=>['token','assignment','private'].includes(k))&&rule.detectors.length,
      '커밋은 선택한 비밀정보 검사만 허용');
    return {owner:'git',event:'pre-commit',failure:'block',target:'index',tool:'built-in',exceptions:[]};
  }
  if(rule.kind==='checks'){
    fields(rule,[...common,'branch','status','required','testScope']);
    ci.checkPolicy(rule);
    if(rule.testScope){
      const tests=planTests(data,rule.testScope);
      const keys=xs=>JSON.stringify(xs.map(x=>x.environment+'/'+x.id).sort());
      assert(['pr-now','pr-open'].includes(tests.timing)&&!tests.issues.length&&keys(rule.required)===keys(tests.calls),
        'PR 시점·담당 환경·실제 검사 범위 불일치');
    }
    return {owner:'ci',event:'pull-request',failure:'reject-evidence',target:rule.branch,tool:'signed-results',exceptions:[]};
  }
  assert(rule.kind==='agent','알 수 없는 규칙 유형');
  fields(rule,[...common,'host','protect','denyTools','denyCommands','shell','review','exceptions','automation']);
  assert(Object.hasOwn(configs,rule.host)&&['observe','deny'].includes(rule.shell??'observe'),'지원 호스트·셸 조건 확인 필요');
  assert(unique(rule.protect??[],file)&&unique(rule.review??[],file)&&
    unique(rule.denyTools??[],s=>label(s)&&/^[a-zA-Z0-9_.:-]+$/.test(s))&&unique(rule.denyCommands??[],label),
    '도구·경로 형식 확인 필요');
  assert(rule.automation||rule.protect?.length||rule.denyTools?.length||rule.denyCommands?.length||rule.review?.length||rule.shell==='deny','빈 호스트 정책');
  assert(Array.isArray(rule.exceptions??[]),'예외 목록 확인 필요');
  for(const ex of rule.exceptions??[]){
    fields(ex,['path','expires','reason']);
    assert(file(ex.path)&&rule.protect?.some(f=>ex.path.startsWith(f+'/'))&&label(ex.reason)&&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(ex.expires)&&Number.isFinite(Date.parse(ex.expires)),'하위 경로와 예외 사유·만료 필요');
  }
  return {owner:rule.host,event:'tool',failure:'deny-supported',target:rule.protect||[],tool:'host-hooks',
    exceptions:(rule.exceptions||[]).map(x=>({path:x.path,expires:x.expires}))};
}
function agentFiles(root,r,write,automation){
  const config=configs[r.host],file=dir+r.host+'.cjs';
  const policy={id:r.id,host:r.host,automation,protect:r.protect||[],review:r.review||[],shell:r.shell||'observe',
    denyTools:r.denyTools||[],denyCommands:r.denyCommands||[],exceptions:(r.exceptions||[]).map(({path,expires})=>({path,expires}))};
  const source=agent.runtime(policy);
  const raw=read(root,config);
  let doc;
  try{doc=JSON.parse(raw?.replace(/^\uFEFF/,'')??'{}');}catch{throw Error('호스트 설정 형식 확인 필요');}
  const object=o=>o&&typeof o==='object'&&!Array.isArray(o);
  assert(object(doc)&&(!Object.hasOwn(doc,'hooks')||object(doc.hooks)),'호스트 설정 병합 불가');
  const hooks=doc.hooks??={};
  const events=['PreToolUse',...(policy.review.length||automation?['PostToolUse','Stop']:[])];
  const manifest=events.map(name=>[name,agent.registration(file,hash(source),name,automation&&name==='Stop'?50:10)]);
  let changed=false;
  for(const [name,registration] of manifest){
    assert(!Object.hasOwn(hooks,name)||Array.isArray(hooks[name]),'기존 훅 배열 확인 필요');
    const rows=hooks[name]??=[];
    const old=rows.filter(row=>JSON.stringify(row).includes(file));
    if(old.length){
      assert(old.length===1&&JSON.stringify(old[0])===JSON.stringify(registration),'기존 연결과 충돌 · 원복 후 재설계');
    }else{rows.push(registration);changed=true;}
  }
  for(const [event,rows] of Object.entries(hooks))
    if(!events.includes(event)&&JSON.stringify(rows).includes(file))throw Error('중복 호스트 연결');
  write(file,source);
  if(policy.review.length||automation)write(dir+'runtime/.gitignore','*\n');
  if(changed)write(config,JSON.stringify(doc,null,2)+'\n',true);
}
function plan(root,input={}){
  fields(input,['rules','selected']);
  const {rules=[],selected=[]}=input;
  assert(Array.isArray(rules)&&unique(rules.map(r=>r?.id),validId)&&unique(selected,validId)&&
    selected.every(id=>rules.some(r=>r.id===id)),'선택 범위·규칙 ID 중복 확인 필요');
  const {data,scope}=inspect(root);
  const rows=[],errors=[],writes=new Map(),owners=new Set();
  let automaticHash;
  for(const r of rules){
    const row={id:r.id,kind:r.kind,selected:selected.includes(r.id),execution:'unverified'};
    rows.push(row);
    try{
      Object.assign(row,validate(r,data));
      row.basis=r.source.file?{file:r.source.file,line:r.source.line}:{decision:hash(r.source.decision)};
      if(!row.selected){row.action='inactive';row.reason='미선택 · 기존 설정은 유지';continue;}
      assert(!owners.has(row.owner),'동일 실행 주체의 중복 등록');
      owners.add(row.owner);
      const prepared=[],outputs=[];
      function write(file,after,merge=false){
        outputs.push([file,hash(after)]);
        const before=file===gitHook?read(path.join(root,'.git'),'hooks/pre-commit'):read(root,file);
        if(before===after)return;
        assert(merge||before===null,'기존 사용자 파일과 충돌');
        prepared.push({file,before,after});
      }
      if(r.kind==='commit'){
        row.routes=['index'];
        row.limits=['no-verify','other-clones','alternate-wrappers'];
        assert(scope.git.mode==='local','Git 훅 경로 미확인·공유·외부 경로');
        assert(!scope.git.wrappers.some(w=>w.mentionsCommit&&w.mentionsCheck),'검사를 포함한 기존 커밋 별칭 검토 필요');
        assert(!scope.git.hooks.some(h=>h.event!=='pre-commit'||!h.managed||!h.executable),'기존 커밋 훅과 충돌');
        write(gitHook,hook(root,r.detectors));
      }else if(r.kind==='agent'){
        row.routes=[...(r.protect||[]).map(p=>'edit/'+p),...(r.denyTools||[]).map(t=>'tool/'+t),
          ...(r.shell==='deny'?['shell']:(r.denyCommands||[]).map((_,i)=>'command/'+i)),...(r.review?.length?['notice']:[])];
        row.limits=['host-trust','unknown-tools','timeouts',...(r.shell==='deny'?[]:['indirect-shell-writes'])];
        assert(!scope.git.shared,'공유 작업 트리의 호스트 설정 검토 필요');
        let automation;
        if(r.automation!==undefined){
          automation=require('./guard-automatic').compile(root,r.automation,data);
          const id=hash(JSON.stringify(automation));
          assert(!automaticHash||automaticHash===id,'한 프로젝트의 자동 검사 분담은 호스트 간 일치해야 합니다.');
          automaticHash=id;
          const other=read(root,dir+(r.host==='codex'?'claude':'codex')+'.cjs');
          if(!other?.includes('"automation":{')&&!read(root,dir+r.host+'.cjs'))
            assert(read(root,dir+'runtime/automatic.json')===null,'기존 실행 기록과 충돌');
          if(other?.includes('"automation":{'))assert(other.includes('"automation":'+JSON.stringify(automation)),'기존 자동 검사와 충돌');
          row.routes.push('direct-runner',...automation.checks.map(c=>'auto/'+c.id));
          row.automatic={events:['PreToolUse','PostToolUse','Stop'],shell:automation.shell,checks:automation.checks,
            entireSuiteHeld:!!automation.known.length};
          row.limits.push('outside-host','nested-processes','untrusted-test-dependencies');
        }
        agentFiles(root,r,write,automation);
        if(!prepared.some(p=>p.file===configs[r.host]))outputs.push([configs[r.host],hash(read(root,configs[r.host]))]);
      }else{
        row.routes=r.required.map(c=>'result/'+c.environment+'/'+c.id);
        row.limits=['server-settings','bypass-permissions','result-producer'];
        write(dir+'checks.cjs',ci.runtime(r));
        row.required=r.required.map(({id,issuer,environment})=>({id,issuer,environment}));
        row.statusCheck=r.status;row.server='unverified';
        row.proposal={branch:r.branch,required:r.status,revision:'trusted-pr-head',run:'always',
          verifier:'protected-base',issuer:'review-required',bypass:'review-required'};
      }
      const basis=r.source.file?hash(data.texts.get(r.source.file)):null;
      const extra=r.kind==='commit'?[scope.git.locationHash,scope.git.aliasHash]:
        r.kind==='agent'?[...scope.settings.filter(s=>s.file.startsWith('.'+r.host+'/')&&s.file!==configs[r.host]),
          (r.exceptions||[]).map(x=>Date.parse(x.expires)>Date.now())]:null;
      row.binding=hash(JSON.stringify([root,r,basis,outputs,extra,process.version,process.execPath]));
      for(const c of prepared)writes.set(c.file,c);
      row.action=prepared.length?'propose':'reuse';
    }catch(e){
      row.action='review';row.reason=e.code?'파일 접근 확인 필요':e.message;
      if(row.selected)errors.push({id:r.id,reason:row.reason});
    }
  }
  const change=[...writes.values()];
  const bindings=data.facts.filter(f=>f.revision&&!f.path.startsWith(dir+'runtime/')).map(f=>[f.path,f.revision]);
  const version=fs.readdirSync(__dirname).filter(f=>f.endsWith('.js')).sort().map(f=>hash(fs.readFileSync(path.join(__dirname,f))));
  const digest=hash(JSON.stringify([root,input,version,process.execPath,process.version,scope.git,bindings,change,errors]));
  const report={digest,scope,rows,errors,status:errors.length?'failed':'planned',
    change:change.map(({file,before,after})=>({file,before:before===null?null:hash(before),after:hash(after)}))};
  return {change,report};
}
module.exports={plan,gitHook,dir,configs};
