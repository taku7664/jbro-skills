'use strict';

const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {read,resolveFile,hash,rootAt}=require('./files');
const {assert,preview,index}=require('./design');

function outside(root,dir) {
  const state=rootAt(dir);
  const rel=path.relative(root,state);
  assert(path.isAbsolute(rel) || rel==='..' || rel.startsWith('..'+path.sep),'프로젝트 외부의 보관 폴더가 필요합니다.');
  return state;
}

function replace(root,file,before,after) {
  assert(read(root,file)===before,'동시 수정 보존: '+file);
  const dest=resolveFile(root,file);
  if(after===null) return fs.unlinkSync(dest);
  const tmp=dest+'.'+randomUUID()+'.tmp';
  const fd=fs.openSync(tmp,'wx',0o600);
  try {
    try {fs.writeFileSync(fd,after);} finally {fs.closeSync(fd);}
    assert(read(root,file)===before,'동시 수정 보존: '+file);
    if(before===null) fs.linkSync(tmp,dest);
    else fs.renameSync(tmp,dest);
  } finally {
    if(fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
}

function removeEmpty(root,dirs) {
  for (const dir of [...dirs].reverse()) {
    try {
      const dest=path.dirname(resolveFile(root,dir+'/.check'));
      if(fs.existsSync(dest)&&fs.readdirSync(dest).length===0)fs.rmdirSync(dest);
    } catch { /* Keep folders that were replaced or are in use. */ }
  }
}

function transact(root,change,backupDir,beforeWrite=()=>{},mode='design') {
  if(!change.length) return {changed:[]};
  const state=outside(root,backupDir);
  const list=change.map(({file,before,after})=>({file,before,afterHash:after===null?null:hash(after)}));
  const backup=path.join(state,'project-'+randomUUID()+'.json');
  const folders=new Set();
  for(const {file,after} of change) {
    resolveFile(root,file);
    if(after===null)continue;
    assert(Buffer.byteLength(after)<=2*1024*1024,'파일 크기 확인 필요: '+file);
    const parts=file.split('/');
    for(let i=1;i<parts.length;i++) {
      const dir=parts.slice(0,i).join('/');
      if(!fs.existsSync(path.join(root,dir)))folders.add(dir);
    }
  }
  const payload=JSON.stringify({root,list,mode,folders:[...folders]});
  assert(Buffer.byteLength(payload)<=2*1024*1024,'복구 자료 크기 초과 · 변경안을 나누세요.');
  fs.writeFileSync(backup,payload,{flag:'wx',mode:0o600});
  const done=[],created=[];
  try {
    for(const dir of folders) {
      fs.mkdirSync(path.dirname(resolveFile(root,dir+'/.check')));
      created.push(dir);
    }
    for(const item of change) {
      beforeWrite(item,done.length);
      replace(root,item.file,item.before,item.after);
      done.push(item);
    }
    for(const {file,after} of change) assert(read(root,file)===after,'적용 후 대조 실패: '+file);
  } catch(error) {
    const kept=[];
    for(const item of done.reverse()) {
      try {replace(root,item.file,item.after,item.before);} catch {kept.push(item.file);}
    }
    removeEmpty(root,created);
    throw Error(error.message+' · 복구 보류 '+JSON.stringify(kept)+' · 백업 '+backup);
  }
  return {changed:done.map(c=>c.file),backup,backupHash:hash(payload)};
}

function apply(root,draft,digest,state,hook) {
  const plan=preview(root,draft);
  assert(plan.digest===digest,'미리보기와 달라졌습니다.');
  assert(!plan.errors.length,'문서·작업 경로 확인 필요 · '+(plan.errors[0]?.reason||''));
  return transact(root,plan.change,state,hook);
}

function restore(root,state,name,backupHash,confirmed) {
  const dir=outside(root,state);
  assert(/^project-[a-f0-9-]+\.json$/.test(name),'백업 파일명 확인 필요');
  const raw=read(dir,name);
  assert(raw && hash(raw)===backupHash,'백업 무결성 확인 필요');
  const {root:original,list,mode='design',folders=[]}=JSON.parse(raw);
  assert(original===root && Array.isArray(list),'백업 대상 불일치');
  const change=list.reverse().map(({file,before,afterHash})=>{
    const doc=mode==='refactor' && /\.md$/i.test(file) && !/(^|\/)(MISTAKES|CLAUDE\.local)\.md$/i.test(file);
    assert(doc || ['AGENTS.md','CLAUDE.md',index,'.jbro-harness/expectations.json'].includes(file) ||
      /(^|\/)\.jbro-harness\/(?:[\p{L}\p{N}_-]+\/)*[a-z][a-z0-9-]*\.md$/u.test(file),'복구 범위 밖');
    const current=read(root,file);
    assert((current===null?null:hash(current))===afterHash,'후속 변경 보존: '+file);
    return {file,before:current,after:before};
  });
  require('./impact').guardRestore(root,change);
  const digest=hash(JSON.stringify([root,change]));
  if(!confirmed) return {files:change.map(c=>c.file),digest};
  assert(confirmed===digest,'복구 미리보기 불일치');
  const result=transact(root,change,dir,undefined,mode);
  removeEmpty(root,folders.filter(d=>change.some(c=>c.file.startsWith(d+'/') && c.after===null)));
  return result;
}
module.exports={apply,restore,replace,outside,transact};
