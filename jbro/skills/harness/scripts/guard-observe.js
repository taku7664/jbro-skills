'use strict';
// Serialized into each opted-in adapter. One lock and one result cache for the whole checkout.
function observe(config,ctx){
  const {event,root,target,sha,pre,post,stop,edit,shell,tool,input,deny}=ctx;
  const fs=require('node:fs'),path=require('node:path');
  const command=shell?input.command??input.cmd:'';
  const mcp=tool?.startsWith('mcp__');
  const prEvent=shell&&typeof command==='string'&&/\bgh\s+pr\s+(?:create|close|reopen|merge|view|checks)\b/i.test(command)||
    mcp&&/pull_request|pullrequest/i.test(tool);
  const warn=reason=>pre?deny('jbro: '+reason):stop&&!event.stop_hook_active?
    {decision:'block',reason:'jbro: '+reason+' · 검증을 완료하지 못했습니다. 임의로 재실행하지 마세요.'}:
    {systemMessage:'jbro: '+reason};
  if(pre&&shell){
    if(typeof command!=='string')return deny('jbro: unknown command');
    const plain=command.replace(/["'`]/g,'').replace(/\\/g,'/').trim();
    const launcher=/(?:^|[^\w.-])(?:npx|pytest|jest|vitest|mocha|ctest|tox|npm|pnpm|yarn|bun|deno)(?:\.(?:exe|cmd|bat))?(?=$|[^\w.-])|(?:\.test|\.spec|\.probe)\.[cm]?js\b|(?:^|\s)--test\b/i;
    const testLike=/(?:^|[^\w])(?:run[-_]?)?(?:tests?|unittest|checks?|specs?|verify|coverage)(?:$|[^\w]|_)/i;
    const safe=/^git (?:status|diff|log|show|ls-files|rev-parse)(?: [\w./@^-]+)*$/i.test(command.trim())&&
      !/--(?:exec|ext-diff|textconv|output|config|upload-pack)/i.test(command)||
      config.shell==='detect'&&/^(?:git\s+commit\b|gh\s+pr\s+[\w-]+|(?:node|npm|python)\s+--version$)/i.test(plain)&&!/[;&|$<>()\r\n`]/.test(command);
    const reader=/^(?:Get-Content|Set-Content|Get-ChildItem|Select-String|cat|ls|rg|echo|type|dir)\s/i.test(plain)&&!/[;&|$<>()\r\n`]/.test(command);
    if(!safe&&(config.shell==='restricted'||!reader&&(launcher.test(plain)||testLike.test(plain))))
      return deny('jbro: direct runner restricted · 변경된 입력의 선택 검사는 종료 시점에 관리합니다.');
  }
  if(!ctx.child&&!stop&&!edit&&!shell&&!mcp)return {};
  if(shell&&typeof command==='string'&&/^\s*git\s+(?:commit|status|log|diff|show|add|push|rev-parse)\b/i.test(command)&&!/[;&|\r\n]/.test(command))return {};
  if(!ctx.child&&!event.session_id||sha(root)!==config.rootHash||process.version!==config.node){
    if(ctx.child)process.exitCode=2;
    return warn('automation scope changed');
  }
  const cache=path.join(root,'.jbro-harness','guard','runtime','automatic.json');
  const lock=cache+'.lock',sid=sha(event.session_id||''),policy=sha(JSON.stringify(config));
  let held=false;
  function digest(c){
    const entries=[];
    let bytes=0;
    function visit(rel){
      const file=target(path.join(root,rel)),s=fs.lstatSync(file,{throwIfNoEntry:false});
      if(!s){entries.push([rel,null]);return;}
      if(s.isDirectory()){
        if(rel.split('/').length>32)throw Error();
        for(const part of fs.readdirSync(file).sort()){
          if(/^(?:\.git|\.env(?:\..*)?|node_modules|\.jbro-harness)$/i.test(part))throw Error();
          visit(rel+'/'+part);
        }
      }else{
        if(!s.isFile()||entries.length>=2048||(bytes+=s.size)>16777216)throw Error();
        entries.push([rel,sha(fs.readFileSync(file))]);
      }
    }
    for(const f of c.inputs)visit(f);
    if(c.file)visit(c.file);
    return sha(JSON.stringify(entries));
  }
  if(ctx.child)return supervise(config,ctx,digest,cache,policy);
  function write(){
    const next=lock+'/next';
    fs.writeFileSync(next,JSON.stringify({version:1,policy,data:state,checksum:sha(JSON.stringify(state))}),{flag:'wx',mode:0o600});
    fs.renameSync(next,cache);
  }
  let state;
  try{
    if(!fs.existsSync(target(path.join(path.dirname(cache),'.gitignore'))))throw Error();
    target(cache);target(lock);
    fs.mkdirSync(lock);held=true;
    if(fs.existsSync(cache)){
      const doc=JSON.parse(fs.readFileSync(cache,'utf8'));
      if(doc.version!==1||doc.policy!==policy||doc.checksum!==sha(JSON.stringify(doc.data)))return warn('automatic state mismatch');
      state=doc.data;
    }else state={sessions:{},results:{}};
    let session=state.sessions[sid];
    if(!session&&!pre)return {};
    if(!session){
      if(Object.keys(state.sessions).length>=64)throw Error();
      session=state.sessions[sid]={before:config.checks.map(digest),pending:[]};
    }
    if(pre){if(prEvent)session.recheck=true;write();return {};}
    const values=config.checks.map(digest);
    const selected=config.checks.filter((c,i)=>session.before[i]!==values[i]||
      session.recheck&&c.environment!=='pc'&&state.results[c.id]?.fingerprint===values[i]);
    session.pending=selected.map(c=>c.id);
    if(post){write();return {};}
    delete state.sessions[sid];
    if(!selected.length){write();return {};}
    const started=Date.now();
    const lane=selected.some(c=>c.environment!=='pc')?delivery(root,config):{timing:'finish'};
    const todo=[],messages=[],issues=[];
    for(const c of selected){
      const fingerprint=values[config.checks.indexOf(c)];
      const cached=state.history?.[c.id]?.[fingerprint];
      const note=(status,ok=false)=>{
        state.results[c.id]={fingerprint,status};
        (ok?messages:issues).push(c.id+' '+status);
      };
      if(c.environment!=='pc'&&lane.timing==='unknown'){note('pr-unknown');continue;}
      if(c.environment!=='pc'&&lane.timing==='pr-open'){
        const git=require('node:child_process').spawnSync('git',['-c','core.fsmonitor=false','status','--porcelain=v1','--untracked-files=all','--ignored=matching','--',...c.inputs,...(c.file?[c.file]:[])],
          {cwd:root,timeout:2500,windowsHide:true,stdio:['ignore','pipe','ignore'],env:{...process.env,GIT_OPTIONAL_LOCKS:'0',GIT_LITERAL_PATHSPECS:'1'}});
        if(git.status!==0){note('pr-unknown');continue;}
        if(!git.stdout.length){
          const runs=lane.checks.filter(r=>r.head_sha===lane.head&&r.name===c.status&&r.app?.id===c.appId);
          if(cached==='passed'){issues.push(c.id+' local-ci-overlap');continue;}
          if(state.remote)delete state.remote[c.id];
          if(runs.length!==1){note('ci-unconfirmed');continue;}
          const r=runs[0];
          if(r.status!=='completed')note('ci-pending');
          else if(r.conclusion==='success'){
            (state.remote??={})[c.id]={fingerprint,head:lane.head};
            note('ci-observed',true);
          }
          else note('ci-unsuccessful');
          continue;
        }
      }
      const remote=state.remote?.[c.id];
      if(remote&&remote.fingerprint===fingerprint&&remote.head===lane.head){
        note('ci-observed',true);continue;
      }
      if(c.environment==='ci'){note('ci-unavailable');continue;}
      if(cached){
        note(cached,cached==='passed');continue;
      }
      todo.push({...c,environment:'pc',fingerprint});
    }
    const broad=config.known.length&&config.known.every(f=>selected.some(c=>c.file===f));
    for(const c of split({timing:'finish'},todo).schedule){
      const record=status=>{
        state.results[c.id]={fingerprint:c.fingerprint,status};
        if(!['held','changed'].includes(status)){
          const history=(state.history??={})[c.id]??={};
          history[c.fingerprint]=status;
          if(Object.keys(history).length>32)delete history[Object.keys(history)[0]];
        }
        write();
      };
      const time=Math.min(10000,35000-(Date.now()-started));
      if(broad||time<1000){
        issues.push(c.id+' '+(broad?'whole-suite-held':'time-limit'));record('held');continue;
      }
      const file=target(path.join(root,c.file));
      if(sha(fs.readFileSync(file))!==c.pin||digest(c)!==c.fingerprint){
        issues.push(c.id+' changed');record('changed');continue;
      }
      record('running');
      const result=execute(root,c,file,time);
      const final=digest(c)===c.fingerprint?result:'changed';
      record(final);
      (final==='passed'?messages:issues).push(c.id+' '+final);
    }
    write();
    return issues.length?warn(issues.concat(messages).join(', ')):{systemMessage:'jbro: '+messages.join(', ')};
  }catch{return warn('automatic state or input unavailable');}
  finally{if(held)try{fs.rmdirSync(lock);}catch{ /* never discard another process's data */ }}
}
module.exports={observe};
