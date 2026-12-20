'use strict';
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {lab}=require('./harness-lab');
const decision={decision:'fixture owner decision'};
const commit={id:'index-scan',kind:'commit',source:decision,detectors:['token','private','assignment']};
const input=(...rules)=>({rules,selected:rules.map(r=>r.id)});
const agent=(host,more={})=>({id:host,kind:'agent',host,source:decision,protect:['protected'],...more});
function workspace(t,files={}){
  const box=lab(t,files);
  const {root,proof,call}=box;
  const home=path.join(proof,'profile');
  fs.mkdirSync(home);
  const env={...process.env,HOME:home,USERPROFILE:home,XDG_CONFIG_HOME:home,GIT_CONFIG_NOSYSTEM:'1',
    GIT_CONFIG_GLOBAL:path.join(home,'empty'),GIT_TERMINAL_PROMPT:'0',GIT_AUTHOR_NAME:'Fixture',GIT_COMMITTER_NAME:'Fixture',
    GIT_AUTHOR_EMAIL:'fixture@example.invalid',GIT_COMMITTER_EMAIL:'fixture@example.invalid'};
  for(const k of Object.keys(env))if(/^GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|CONFIG_COUNT|CONFIG_PARAMETERS|TRACE.*)$/.test(k))delete env[k];
  const spawn=(exe,args,opts={})=>spawnSync(exe,args,{cwd:root,env,encoding:'utf8',windowsHide:true,timeout:30000,...opts});
  const git=(...args)=>{
    const r=spawn('git',args);
    a.equal(r.status,0,r.stderr);return r.stdout.trimEnd();
  };
  const init=()=>git('init','-q','--template=');
  const plan=spec=>call('guard-plan',spec);
  function install(spec){
    const p=plan(spec);a.deepEqual(p.errors,[]);
    return call('guard-apply',spec,p.digest,proof,'--approved');
  }
  function restore(result){
    const args=[proof,result.backup,result.backupHash];
    const {digest}=call('guard-restore',{},...args);
    return call('guard-restore',{},...args,digest);
  }
  return {...box,spawn,git,init,plan,install,restore,env};
}
module.exports={workspace,agent,commit,decision,input};
