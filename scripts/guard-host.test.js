'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {workspace,agent,input}=require('./guard-lab');
const settings={codex:'.codex/hooks.json',claude:'.claude/settings.json'};
function send(box,host,event,tool,data={},extra={}){
  const config=JSON.parse(fs.readFileSync(path.join(box.root,settings[host])));
  const rows=config.hooks[event].flatMap(x=>x.hooks).filter(h=>h.command.includes('guard/'+host+'.cjs'));
  a.equal(rows.length,1);a.equal(rows[0].type,'command');
  const message=JSON.stringify({hook_event_name:event,cwd:box.root,session_id:'case',tool_name:tool,tool_input:data,...extra});
  const result=box.spawn(rows[0].command,[],{shell:true,input:message});
  if(result.status===2)return {error:result.stderr.trim()};
  a.equal(result.status,0,result.stderr);
  return JSON.parse(result.stdout);
}
const blocked=result=>result.hookSpecificOutput?.permissionDecision==='deny';
test('A03 timeout and unrecognized tools have no confirmed block',t=>{
  const b=workspace(t,{'protected':'old'});
  for(const host of ['codex','claude']){
    const installed=b.install(input(agent(host)));
    const config=JSON.parse(fs.readFileSync(path.join(b.root,settings[host])));
    const reg=config.hooks.PreToolUse[0].hooks[0];
    a.equal(reg.timeout,10);
    const result=b.spawn(process.execPath,['-e',reg.command.slice(9,-1)],{timeout:1,input:'{}'});
    a.equal(result.error?.code,'ETIMEDOUT');a.equal(result.stdout||'','');
    a.equal(blocked(send(b,host,'PreToolUse','unlisted',{file_path:'protected'})),false);
    a.equal(blocked(send(b,host,'PreToolUse','Bash',{command:'write protected'})),false);
    a.ok(blocked(send(b,host,'PreToolUse','apply_patch',{command:'*** Update File: x\n*** Move to: protected'})));
    a.ok(blocked(send(b,host,'PreToolUse','Edit',{file_path:'../external'})));
    b.restore(installed);
  }
});
for(const host of ['codex','claude']){
  test('A01 A02 A03 '+host+' installed command, edits, shell, MCP and scoped exceptions',t=>{
    const config={hooks:{SessionStart:[{hooks:[{type:'command',command:'existing'}]}]},other:42};
    const box=workspace(t,{[settings[host]]:JSON.stringify(config),'protected/source':'old','README.md':'# Test'});
    const spec=input(agent(host,{denyTools:['mcp__demo__update'],denyCommands:['npm test'],shell:'deny',
      exceptions:[{path:'protected/ok',reason:'fixture',expires:'2099-12-01T00:00:00Z'},
        {path:'protected/old',reason:'fixture',expires:'2000-01-01T00:00:00Z'}]}));
    const before=box.snapshot(),installed=box.install(spec);
    a.deepEqual(box.install(spec).changed,[]);
    const current=JSON.parse(fs.readFileSync(path.join(box.root,settings[host])));
    a.deepEqual(current.hooks.SessionStart,config.hooks.SessionStart);a.equal(current.other,42);
    a.equal(fs.existsSync(path.join(box.root,settings[host==='codex'?'claude':'codex'])),false);
    function edit(file){
      const r=host==='codex'?send(box,host,'PreToolUse','apply_patch',{command:'*** Begin Patch\n*** Update File: '+file+'\n*** End Patch'}):
        send(box,host,'PreToolUse','Edit',{file_path:path.join(box.root,file)});
      return blocked(r);
    }
    a.equal(edit('allowed'),false);a.equal(edit('protected/source'),true);a.equal(edit('allowed'),false);
    a.equal(edit('protected/ok'),false);a.equal(edit('protected/old'),true);
    a.ok(blocked(send(box,host,'PreToolUse','Bash',{command:'echo bad > protected/source'})));
    a.ok(blocked(send(box,host,'PreToolUse','mcp__demo__update')));
    a.equal(fs.readFileSync(path.join(box.root,'protected/source'),'utf8'),'old');
    const file='.jbro-harness/guard/'+host+'.cjs';
    const saved=fs.readFileSync(path.join(box.root,file));
    box.write(file,'throw Error("should not load")');
    a.match(send(box,host,'PreToolUse','Edit',{file_path:'x'}).error,/unavailable/);
    box.write(file,saved);a.equal(edit('protected/source'),true);
    box.restore(installed);a.deepEqual(box.snapshot(),before);
  });
  test('A04 '+host+' changed fingerprint only, bounded stop and no test scheduling',t=>{
    const b=workspace(t,{'watched':'original'}),before=b.snapshot();
    const installed=b.install(input(agent(host,{review:['watched'],denyCommands:['npm test']})));
    const emit=(event,tool,command,extra)=>send(b,host,event,tool,{command},extra);
    const stop=extra=>emit('Stop',undefined,undefined,extra);
    a.deepEqual(stop(),{});
    a.ok(blocked(emit('PreToolUse','Bash','npm test')));
    for(const cmd of ['git commit -m ok','git status']){
      emit('PreToolUse','Bash',cmd);emit('PostToolUse','Bash',cmd);a.deepEqual(stop(),{});
    }
    emit('PreToolUse','Bash','write fixture');b.write('watched','new content');
    a.throws(()=>b.restore(installed),/미종료/);
    emit('PostToolUse','Bash','write fixture');
    a.equal(stop().decision,'block');a.deepEqual(stop(),{});
    emit('PreToolUse','Bash','write fixture');b.write('watched','original');
    emit('PostToolUse','Bash','write fixture');
    a.deepEqual(stop({stop_hook_active:true}),{});a.deepEqual(stop(),{});
    b.restore(installed);a.deepEqual(b.snapshot(),before);
  });
}
