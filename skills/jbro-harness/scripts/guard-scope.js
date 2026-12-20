'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {hash,read}=require('./files');
const {analyze}=require('./inventory');
const {population}=require('./population');
const {testOverlap}=require('./overlap');

const phases=['pre-commit','prepare-commit-msg','commit-msg','post-commit','post-rewrite','pre-merge-commit','pre-applypatch','post-applypatch'];
function localGit(root){
  if(!fs.lstatSync(path.join(root,'.git'),{throwIfNoEntry:false}))return {mode:'absent',hooks:[]};
  const result={mode:'unknown',hooks:[],aliases:[]};
  const env={...process.env,GIT_OPTIONAL_LOCKS:'0',GIT_NO_LAZY_FETCH:'1'};
  const git=(args,optional=false)=>{
    const x=spawnSync('git',['-c','core.fsmonitor=false',...args],{
      cwd:root,env,encoding:'utf8',timeout:5000,windowsHide:true,stdio:['ignore','pipe','ignore']});
    if(optional&&x.status===1)return '';
    if(x.status!==0)throw Error();
    return x.stdout.trimEnd();
  };
  try{
    const meta=path.join(root,'.git');
    const top=fs.realpathSync(git(['rev-parse','--show-toplevel']));
    const dir=fs.realpathSync(git(['rev-parse','--absolute-git-dir']));
    const common=fs.realpathSync(git(['rev-parse','--path-format=absolute','--git-common-dir']));
    result.shared=common!==dir||fs.existsSync(path.join(common,'worktrees'));
    result.origin=git(['config','--show-scope','--get','core.hooksPath'],true).split(/\s/)[0]||'default';
    result.aliases=git(['config','--name-only','--get-regexp','^alias\\.'],true).split('\n').filter(Boolean)
      .filter(k=>/^alias\.[a-z0-9_-]+$/i.test(k));
    const aliases=git(['config','--get-regexp','^alias\\.'],true);
    result.aliasHash=hash(aliases);
    result.wrappers=aliases.split('\n').filter(x=>/^alias\.[\w-]+\s+!/.test(x)).map(x=>({
      name:x.split(/\s/)[0],review:'external-shell',mentionsCommit:/\bcommit\b/.test(x),
      mentionsCheck:/\b(test|check|lint|build|pytest|jest|vitest)\b/.test(x)
    }));
    const location=path.resolve(root,git(['rev-parse','--git-path','hooks']));
    result.locationHash=hash(location);
    if(top!==root||dir!==meta||!fs.lstatSync(meta).isDirectory()||result.shared||
      fs.existsSync(path.join(meta,'commondir'))){result.mode='linked-or-shared';return result;}
    if(location!==path.join(meta,'hooks')||result.origin!=='default'){
      result.mode='custom-hooks-path';return result;
    }
    if(fs.existsSync(location)&&!fs.lstatSync(location).isDirectory())return result;
    result.mode='local';
    for(const event of phases){
      const stat=fs.lstatSync(path.join(location,event),{throwIfNoEntry:false});
      if(!stat)continue;
      if(!stat.isFile()||stat.nlink!==1){result.mode='unsafe';return result;}
      const body=read(meta,'hooks/'+event);
      result.hooks.push({event,executable:!!(stat.mode&0o111)||process.platform==='win32',digest:hash(body),
        containsTest:/\b(?:test|check|pytest|jest|vitest)\b/.test(body),managed:body.startsWith('#!/bin/sh\n# jbro-harness managed index scan\n')});
    }
  }catch{result.mode='unknown';}
  return result;
}

function inspect(root){
  const data=analyze(root),git=localGit(root);
  const config=JSON.parse(read(root,'.jbro-harness/routes.json'));
  const sets=population(data,config);
  const candidates=[],settings=[],scripts=[],calls=[],hosts=[];
  for(const {file} of sets.documents){
    for(const [i,line] of data.texts.get(file).split(/\r?\n/).entries()){
      if(/(?:반드시|금지|필수|커밋|비밀정보|차단|보호|must|never|required|pre-commit)/i.test(line))
        candidates.push({file,line:i+1,classification:'review'});
    }
  }
  for(const [file,body] of data.sources){
    if(/(^|\/)(?:package\.json|\.github\/workflows\/.+\.ya?ml|\.gitlab-ci\.yml|\.husky\/.+|\.githooks\/.+|\.pre-commit-config\.yaml|\.codex\/(?:config.toml|hooks.json)|\.claude\/settings(?:\.local)?\.json|(?:\.claude-plugin\/)?plugin\.json|hooks\/hooks\.json)$/.test(file))
      settings.push({file,digest:hash(body)});
    if(/(^|\/)(?:\.codex\/(?:config\.toml|hooks\.json)|\.claude\/settings(?:\.local)?\.json|hooks\/hooks\.json|plugin\.json)$/.test(file)){
      const hooks={file,activation:'unverified',events:[]};
      try{
        const cfg=JSON.parse(body);
        for(const [name,list] of Object.entries(cfg.hooks||{}))if(Array.isArray(list))
          hooks.events.push({name,count:list.reduce((n,row)=>n+(row?.hooks?.length||0),0)});
        hooks.permissions=!!cfg.permissions;hooks.plugins=Object.keys(cfg.enabledPlugins||{}).length;
      }catch{hooks.activation='manual-review';}
      hosts.push(hooks);
    }
    if(!/(^|\/)package\.json$/.test(file))continue;
    try{
      for(const id of Object.keys(JSON.parse(body).scripts||{}))if(/^[\w:.-]+$/.test(id))scripts.push({file,id});
    }catch{ /* inventory reports config errors */ }
  }
  const tests=testOverlap(data,sets);
  for(const e of data.structure.edges)if(['script','execute'].includes(e.kind))
    calls.push({file:e.from,line:e.line,target:e.to,status:e.status});
  for(const s of scripts){
    const sites=calls.filter(x=>x.target===s.file+'#'+s.id&&x.status==='linked');
    s.sites=sites.map(({file,line})=>({file,line}));
    s.activation=sites.length?'referenced':tests.limited||tests.unknown.length?'unknown':'manual';
    s.observedRuns=null;
  }
  return {data,scope:{git,hosts,settings,candidates,scripts,calls,tests,excluded:data.structure.excluded,
    unverified:['host-trust','outside-project-settings','dynamic-calls','branch-protection'],
    truncated:!!(data.structure.truncated||tests.limited),unread:sets.unread}};
}
module.exports={localGit,inspect};
