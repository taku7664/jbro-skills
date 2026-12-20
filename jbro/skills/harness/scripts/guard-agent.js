'use strict';
// A dependency-free host adapter. The command is pinned to this exact source and policy.
function dispatch(event,policy,root,child) {
  const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto');
  const sha=v=>crypto.createHash('sha256').update(v).digest('hex');
  const type=event.hook_event_name,tool=event.tool_name,input=event.tool_input||{};
  const pre=type==='PreToolUse',post=type==='PostToolUse',stop=type==='Stop';
  const deny=reason=>({hookSpecificOutput:{hookEventName:'PreToolUse',permissionDecision:'deny',permissionDecisionReason:reason}});
  const unknown=reason=>pre?deny(reason):{systemMessage:reason};
  if(!child&&!pre&&!post&&!stop)return {systemMessage:'jbro: unsupported event'};
  if(!child&&!stop&&typeof tool!=='string')return unknown('jbro: missing tool');
  const cwd=path.resolve(event.cwd||process.cwd());
  const inside=file=>{
    const rel=path.relative(root,file);
    return rel!=='..'&&!rel.startsWith('..'+path.sep)&&!path.isAbsolute(rel);
  };
  if(!inside(cwd))return unknown('jbro: workspace mismatch');
  function target(name){
    if(typeof name!=='string'||!name||/[\r\n\0]/.test(name))throw Error();
    const dest=path.resolve(cwd,name);
    if(!inside(dest))throw Error();
    let cursor=root;
    for(const part of path.relative(root,dest).split(path.sep)){
      if(process.platform==='win32'&&(/[. ]$|:/.test(part)||/~\d/.test(part)))throw Error();
      cursor=path.join(cursor,part);
      const st=fs.lstatSync(cursor,{throwIfNoEntry:false});
      if(st?.isSymbolicLink()||st?.isFile()&&st.nlink!==1||st?.isDirectory()&&fs.existsSync(path.join(cursor,'.git')))throw Error();
    }
    return dest;
  }
  if(child)return observe(policy.automation,{root,target,sha,event,child});
  const patch=tool==='apply_patch',edit=patch||['Edit','Write','MultiEdit','NotebookEdit'].includes(tool);
  const shell=['Bash','PowerShell','exec_command','shell_command','shell'].includes(tool);
  if(pre){
    if(policy.denyTools.includes(tool)||shell&&policy.shell==='deny')return deny('jbro: tool restricted · '+policy.id);
    if(shell&&policy.denyCommands.length){
      const cmd=input.command??input.cmd;
      if(typeof cmd!=='string')return deny('jbro: unknown shell input');
      const flat=cmd.trim().replace(/\s+/g,' ');
      if(policy.denyCommands.some(c=>flat===c||flat.startsWith(c+' ')))return deny('jbro: command restricted · '+policy.id);
    }
    if(edit&&policy.protect.length){
      const names=patch?[...String(input.command??input.patch??input.input).matchAll(/^[ \t]*\*\*\* (?:(?:Add|Delete|Update) File|Move to):[ \t]*(.+)$/gm)].map(m=>m[1].trim()):
        [input.file_path??input.notebook_path];
      if(!names.length)return deny('jbro: unknown edit');
      try{
        for(const name of names){
          const file=target(name);
          if(policy.exceptions.some(ex=>path.relative(file,path.join(root,ex.path))===''&&Date.parse(ex.expires)>Date.now()))continue;
          for(const protect of policy.protect){
            const rel=path.relative(path.join(root,protect),file);
            if(!rel||rel!=='..'&&!rel.startsWith('..'+path.sep)&&!path.isAbsolute(rel))
              return deny('jbro: protected path · '+policy.id);
          }
        }
      }catch{return deny('jbro: unresolved edit scope');}
    }
  }
  const auto=policy.automation?observe(policy.automation,{event,root,target,sha,pre,post,stop,edit,shell,tool,input,deny}):{};
  if(auto.hookSpecificOutput||!policy.review.length)return auto;
  const notice=review();
  return auto.decision||auto.systemMessage&&!notice.decision?auto:notice;
  function review(){
  // Only file fingerprints are kept. No prompts, commands, output bodies or session IDs.
  if(!policy.review.length)return {};
  const state=path.join(root,'.jbro-harness','guard','runtime');
  const name=sha(JSON.stringify([policy,event.session_id||'']));
  if(!event.session_id)return unknown('jbro: missing session');
  const stateFile=path.join(state,name+'.json');
  try{
    if(!stop&&!edit&&!shell&&!tool.startsWith('mcp__'))return {};
    const check=target(path.join(state,'.gitignore'));
    if(!fs.existsSync(check))return unknown('jbro: state unavailable');
    target(stateFile);
    if(pre||post){
      const fingerprint=sha(JSON.stringify(policy.review.map(f=>{
        const file=target(path.join(root,f)),stat=fs.statSync(file,{throwIfNoEntry:false});
        if(!stat)return null;
        if(!stat.isFile()||stat.size>8388608)throw Error();
        return sha(fs.readFileSync(file));
      })));
      const previous=fs.existsSync(stateFile)?JSON.parse(fs.readFileSync(stateFile,'utf8')):{};
      if(pre&&!previous.fingerprint)
        fs.writeFileSync(stateFile,JSON.stringify({fingerprint,reported:true}),{mode:0o600,flag:'wx'});
      if(post&&previous.fingerprint!==fingerprint)
        fs.writeFileSync(stateFile,JSON.stringify({fingerprint,reported:false}),{mode:0o600});
      return {};
    }
    if(!fs.existsSync(stateFile))return {};
    const record=JSON.parse(fs.readFileSync(stateFile,'utf8'));
    fs.unlinkSync(stateFile);
    if(record.reported||event.stop_hook_active)return {};
    return {decision:'block',reason:'jbro: '+policy.id+' · 변경 검토 근거를 확인하고 미확인 범위를 보고하세요. 테스트를 자동 실행하지 마세요.'};
  }catch{return unknown('jbro: review state unverified');}
  }
}

function runtime(policy){
  return "'use strict';\n"+(policy.automation?require('./guard-automatic').source():'')+"const dispatch="+dispatch.toString()+";\n"+
    "const policy="+JSON.stringify(policy)+";\n"+
    "const fs=require('node:fs'),path=require('node:path');\n"+
    "const root=path.resolve(__dirname,'../..');\n"+
    "if(require.main===module&&process.argv[2]==='--session'){\n"+
    "if(!policy.automation)process.exitCode=2;else dispatch({cwd:root},policy,root,{host:policy.host,args:process.argv.slice(3)});\n"+
    "}else console.log(JSON.stringify(dispatch(JSON.parse(fs.readFileSync(0,'utf8')),policy,root)));\n";
}

function registration(file,digest,event,timeout){
  // Work from a subdirectory without embedding a private absolute path in tracked settings.
  const bootstrap="const f=require('node:fs'),p=require('node:path');let d=process.cwd();try{for(;;){"+
    "const s=p.join(d,'"+file+"');if(f.existsSync(s)){"+
    "if(require('node:crypto').createHash('sha256').update(f.readFileSync(s)).digest('hex')!=='"+digest+"')throw Error();"+
    "require(s);break}if(f.existsSync(p.join(d,'.git'))||p.dirname(d)===d)throw Error();d=p.dirname(d)}}"+
    "catch{console.error('jbro: hook unavailable or changed');process.exitCode=2}";
  return {hooks:[{type:'command',command:'node -e "' +bootstrap+'"',timeout}]};
}
module.exports={dispatch,runtime,registration};
