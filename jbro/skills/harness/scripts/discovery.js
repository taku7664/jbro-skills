'use strict';

// Discover project-defined candidates without loading or executing project code.
const fs=require('node:fs'),path=require('node:path');
const {read,hash,fileHash,resolveFile,safePart}=require('./files');
const {assert}=require('./design');

function scan(root,dir,suffixes) {
  const found=new Map();
  let count=0;
  function visit(folder) {
    // resolveFile checks every ancestor, including links and nested repositories.
    if(folder)resolveFile(root,folder,true);
    for(const e of fs.readdirSync(path.join(root,folder),{withFileTypes:true})) {
      if(++count>60000)throw Error('탐색 한도 초과');
      if(!safePart(e.name))continue;
      const file=folder?folder+'/'+e.name:e.name;
      if(e.isSymbolicLink())throw Error('연결 경로');
      if(e.isDirectory())visit(file);
      else if(suffixes.some(s=>e.name.toLowerCase().endsWith(s.toLowerCase())))
        found.set(file,fileHash(root,file));
    }
  }
  visit(dir==='.'?'':dir);
  return found;
}

function discover(root,rule,revision,{text,unique,exact}) {
  const spec=rule.coverage.discovery;
  if(exact(spec,['fixed'])&&text(spec.fixed))
    return {kind:'fixed',reason:spec.fixed,issues:[]};
  const pathOK=p=>text(p)&&p.split('/').every(safePart);
  const manifest=exact(spec,['manifest','entries'])&&pathOK(spec.manifest);
  const directory=exact(spec,['directory','suffixes','entries'])&&(spec.directory==='.'||pathOK(spec.directory))&&
    unique(spec.suffixes,s=>text(s)&&s.startsWith('.')&&safePart(s));
  assert(manifest||directory,'대상 탐색 범위 또는 고정 사유 확인 필요');
  const {entries}=spec;
  assert(Array.isArray(entries)&&unique(entries.map(e=>e?.key),text),'대상 등록 키 누락·중복');
  const targets=new Set(),excluded=[];
  for(const e of entries) {
    if(exact(e,['key','reason'])&&text(e.reason))excluded.push(e);
    else {
      assert(exact(e,['key','targets'])&&unique(e.targets,t=>rule.targets.includes(t)),'대상 연결 또는 제외 사유 확인: '+e.key);
      for(const t of e.targets)targets.add(t);
    }
  }
  const issues=rule.targets.filter(t=>!targets.has(t)).map(t=>'발견 근거가 없는 대상: '+t);
  const result={kind:manifest?'manifest':'directory',excluded,issues};
  let found;
  try {
    if(manifest) {
      const raw=read(root,spec.manifest);
      const data=JSON.parse(raw);
      if(!text(data?.revision)||(revision!==undefined&&data.revision!==revision)||!unique(data.items,text))throw Error('목록 확인 필요');
      found=new Map(data.items.map(s=>[s,null]));
      result.digest=hash(raw);
    } else {
      found=scan(root,spec.directory,spec.suffixes);
      result.digest=hash(JSON.stringify([...found].sort(([a],[b])=>a<b?-1:a>b?1:0)));
    }
  } catch {
    issues.push(manifest?'실행 목록 누락·중복 또는 버전 불일치':'탐색 범위 확인 불가');
    return result;
  }
  const known=new Set(entries.map(e=>e.key));
  const extra=[...found.keys()].filter(k=>!known.has(k)).sort();
  const missing=[...known].filter(k=>!found.has(k));
  result.found=found.size;
  result.registered=known.size;
  if(extra.length)issues.push('미등록 후보 '+extra.length+'건: '+extra.slice(0,10).join(', '));
  if(missing.length)issues.push('사라진 대상·예외 '+missing.length+'건: '+missing.slice(0,10).join(', '));
  return result;
}
module.exports={discover};
