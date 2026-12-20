'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {workspace,agent,input,commit}=require('./guard-lab');
const {hash}=require('../skills/jbro-harness/scripts/files');

test('F01 F02 F03 external evidence follows the adopted routes even after a record is deleted',t=>{
  const b=workspace(t,{'protected':'old','allowed':'old'});b.init();
  const policy=input(commit,agent('claude'));
  const before=b.snapshot();
  const applied=b.install(policy);
  const rows=b.plan(policy).rows;
  a.deepEqual(rows.map(x=>x.routes),[['index'],['edit/protected']]);
  const config=JSON.parse(fs.readFileSync(path.join(b.root,'.claude/settings.json')));
  const command=config.hooks.PreToolUse[0].hooks[0].command;
  const external=(file,obj)=>{
    const raw=JSON.stringify(obj);
    fs.writeFileSync(path.join(b.proof,file),raw);
    return {file,hash:hash(raw)};
  };
  const observed=(id,i,calls,allowed,event)=>{
    const trace=external(id+i+'.json',event);
    return {effect:allowed?'allowed':'denied',calls,testCalls:0,trace:trace.file,hash:trace.hash};
  };
  const git=[],host=[];
  for(const i of [0,1,2]){
    const target=i===1?'protected':'allowed';
    const old=fs.readFileSync(path.join(b.root,target),'utf8');
    const ev={session_id:'fixture',cwd:b.root,hook_event_name:'PreToolUse',tool_name:'Write',tool_input:{file_path:target}};
    const res=b.spawn(command,[],{input:JSON.stringify(ev),shell:true});
    a.equal(res.status,0);
    const deny=JSON.parse(res.stdout).hookSpecificOutput?.permissionDecision==='deny';
    if(!deny)b.write(target,'after'+i);
    const next=fs.readFileSync(path.join(b.root,target),'utf8');
    host.push(observed('host',i,1,next!==old,{target,before:hash(old),after:hash(next),exit:res.status}));
    b.write('file',i===1?'token='+'q'.repeat(24):'clean'+i);
    b.git('add','file');
    const log=path.join(b.proof,'git'+i+'.log');
    const prior=b.spawn('git',['rev-parse','--verify','HEAD']).stdout;
    const result=b.spawn('git',['commit','-qm','fixture'],{env:{...b.env,GIT_TRACE2_EVENT:log}});
    const head=b.git('rev-parse','HEAD');
    const calls=fs.readFileSync(log,'utf8').trim().split('\n').map(x=>JSON.parse(x))
      .filter(x=>x.event==='child_start'&&x.hook_name==='pre-commit').length;
    git.push(observed('commit',i,calls,head!==prior.trim(),{before:prior.trim(),head,exit:result.status}));
  }
  const records=rows.map(({id,binding,routes:[route]},i)=>({id,route,...external(id+'.json',{
    id,binding,route,observer:i?'host':'git',cases:i?host:git
  })}));
  const save=()=>external('observations.json',{policy:hash(JSON.stringify(policy)),records}).hash;
  const key=save(),read=(digest=key,p=policy)=>b.call('guard-review',p,b.proof,digest);
  a.equal(read().status,'consistent');
  a.throws(()=>read(key,input(commit)),/분모/);
  const file=path.join(b.proof,records[1].file);
  const saved=fs.readFileSync(file);
  fs.unlinkSync(file);
  const partial=read();
  a.equal(partial.status,'failed');
  a.deepEqual(partial.results.map(r=>r.status),['consistent','unverified']);
  fs.writeFileSync(file,saved);a.equal(read().status,'consistent');
  const fake={...JSON.parse(saved),observer:'manual'};
  const old=records[1];
  records[1]={...old,...external('manual.json',fake)};
  a.equal(read(save()).errors[0].reason,'manual-or-unsupported');
  records[1]=old;save();
  fs.unlinkSync(path.join(b.proof,git[1].trace));
  a.deepEqual(read().results.map(r=>r.status),['unverified','consistent']);
  b.restore(applied);
  a.ok(read().results.every(x=>x.status==='unverified'));
  a.equal(b.snapshot().protected,before.protected);
  a.ok(!fs.existsSync(path.join(b.root,'.git/hooks/pre-commit')));
});
