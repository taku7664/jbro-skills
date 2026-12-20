'use strict';
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {read,resolveFile,hash}=require('./files');
const {outside,replace}=require('./apply');
const {assert}=require('./design');
const {plan,gitHook,dir,configs}=require('./guard-plan');
const {localGit}=require('./guard-scope');
const cache=dir+'runtime/automatic.json';
const owned=[...Object.values(configs),dir+'codex.cjs',dir+'claude.cjs',dir+'checks.cjs',dir+'runtime/.gitignore',cache];
function locate(root,file){
  if(file===gitHook){
    assert(localGit(root).mode==='local','Git 경로 변경 · 작업 중단');
    return [path.join(root,'.git'),'hooks/pre-commit'];
  }
  assert(owned.includes(file),'승인 범위 밖의 경로');
  return [root,file];
}
function snapshot(root,file){
  const pair=locate(root,file);
  const text=read(...pair);
  return {text,mode:text===null?null:fs.statSync(resolveFile(...pair)).mode&0o777};
}
function cleanup(root,folders){
  for(const f of folders.slice().reverse()){
    if(![dir.slice(0,-1),dir+'runtime','.jbro-harness','.codex','.claude','.git/hooks'].includes(f))continue;
    try{
      const dest=f==='.git/hooks'?path.dirname(resolveFile(...locate(root,gitHook))):resolveFile(root,f,true);
      if(fs.readdirSync(dest).length===0)fs.rmdirSync(dest);
    }catch{ /* keep changed directories */ }
  }
}
function transaction(root,change,state,hook=()=>{}){
  if(!change.length)return {changed:[]};
  const folders=new Map(),done=[],created=[];
  const list=change.map(c=>{
    const pair=locate(root,c.file),prior=snapshot(root,c.file);
    assert(prior.text===c.before,'승인 후 입력 변경');
    const parts=pair[1].split('/');
    if(c.after!==null)for(let i=1;i<parts.length;i++){
      const folder=parts.slice(0,i).join('/');
      const dest=resolveFile(pair[0],folder,true);
      if(!fs.existsSync(dest))folders.set(pair[0]===root?folder:'.git/'+folder,dest);
    }
    assert(c.after===null||Buffer.byteLength(c.after)<=2097152,'대상 파일 크기 초과');
    return {file:c.file,before:c.before,mode:prior.mode,after:c.after===null?null:hash(c.after),
      nextMode:c.after===null?null:c.mode??prior.mode??(c.file===gitHook?0o700:0o600)};
  });
  const backup='guard-'+randomUUID()+'.json';
  const payload=JSON.stringify({root,folders:[...folders.keys()],list});
  assert(Buffer.byteLength(payload)<=2097152,'백업 크기 초과');
  fs.writeFileSync(resolveFile(state,backup),payload,{flag:'wx',mode:0o600});
  try{
    for(const [f,dest] of folders){fs.mkdirSync(dest);created.push(f);}
    for(const [i,c] of change.entries()){
      hook(c,i);
      const pair=locate(root,c.file);
      replace(...pair,c.before,c.after);done.push(i);
      if(c.after!==null)fs.chmodSync(resolveFile(...pair),list[i].nextMode);
      assert(read(...pair)===c.after,'적용 후 파일 불일치');
    }
    for(const c of change)assert(snapshot(root,c.file).text===c.after,'적용 중 동시 변경');
  }catch(e){
    const kept=[];
    for(const i of done.reverse()){
      const c=change[i];
      try{
        const pair=locate(root,c.file);
        replace(...pair,c.after,c.before);
        if(c.before!==null)fs.chmodSync(resolveFile(...pair),list[i].mode);
      }catch{kept.push(c.file);}
    }
    cleanup(root,created);
    throw Error('적용 중단 · '+(e.code||e.message)+' · 복구 보류 '+JSON.stringify(kept)+' · '+backup);
  }
  return {changed:list.map(x=>x.file),backup,backupHash:hash(payload)};
}
function install(root,input,digest,backupDir,confirmation,hook){
  assert(confirmation==='--approved','사람이 검토한 변경안만 --approved로 적용하세요.');
  const {change,report}=plan(root,input);
  assert(report.digest===digest,'승인한 변경안과 현재 입력이 다릅니다.');
  assert(!report.errors.length,'선택한 정책에 충돌이 있습니다.');
  return transaction(root,change,outside(root,backupDir),hook);
}
function restore(root,backupDir,name,expected,digest){
  const state=outside(root,backupDir);
  assert(/^guard-[a-f0-9-]+\.json$/.test(name),'백업 이름 확인 필요');
  const raw=read(state,name);
  assert(raw&&hash(raw)===expected,'백업 무결성 확인 필요');
  const doc=JSON.parse(raw);
  assert(doc.root===root&&Array.isArray(doc.list)&&Array.isArray(doc.folders),'다른 프로젝트의 백업');
  let transient;
  const release=doc.list.some(item=>item.file===dir+'runtime/.gitignore'&&item.before===null);
  const agents=Object.keys(configs).map(host=>dir+host+'.cjs');
  const removing=f=>doc.list.some(c=>c.file===f&&c.before===null);
  if(release||agents.some(removing)){
    let owner=false,shared=false;
    const rawCache=read(root,cache);
    for(const file of agents){
      const source=read(root,file);
      if(!removing(file)&&release&&/"review":\["|"automation":\{/.test(source))
        throw Error('실행 기록을 공유하는 후속 연결부터 복원하세요.');
      if(!source?.includes('"automation":{'))continue;
      if(!removing(file)){shared=true;continue;}
      if(rawCache===null)continue;
      const cfg=JSON.parse(source.match(/^const policy=(.+);$/m)[1]);
      const record=JSON.parse(rawCache);
      owner=record.version===1&&hash(JSON.stringify(cfg.automation))===record.policy&&
        hash(JSON.stringify(record.data))===record.checksum&&!Object.keys(record.data.sessions).length;
      assert(owner,'미종료 세션·후속 파일 보존 · 종료 후 다시 확인');
    }
    if(!shared&&owner)transient=rawCache;
    if(release)assert(rawCache===null||owner,'기존 실행 기록 보존');
  }
  const change=doc.list.slice().reverse().map(item=>{
    if(item.file===dir+'runtime/.gitignore'&&item.before===null){
      const dest=resolveFile(root,dir+'runtime',true);
      assert(fs.readdirSync(dest).every(f=>f==='.gitignore'||f==='automatic.json'),'미종료 세션·후속 파일 보존 · 종료 후 다시 확인');
    }
    const current=snapshot(root,item.file);
    assert((current.text===null?null:hash(current.text))===item.after,'후속 편집 보존 · '+item.file);
    if(process.platform!=='win32')assert(current.mode===item.nextMode,'후속 권한 변경 보존');
    return {file:item.file,before:current.text,after:item.before,mode:item.mode};
  });
  if(transient)change.push({file:cache,before:transient,after:null});
  const key=hash(JSON.stringify([root,expected,change]));
  if(!digest)return {files:change.map(c=>c.file),digest:key};
  assert(digest===key,'복원 미리보기 불일치');
  const result=transaction(root,change,state);
  cleanup(root,doc.folders);
  return result;
}
module.exports={install,restore};
