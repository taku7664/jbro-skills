'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {read,safePart,size,hash} = require('./files');
const {headings,references,imports}=require('./markdown');
const {structure}=require('./structure');
const media=/\.(?:png|jpg|jpeg|webp|gif|ico|mp[34]|wav|ogg|flac|woff2?|ttf|otf|eot|bin|exe|dll|lib|obj|wasm|pdb|so|zip|gz|tgz|7z|pdf|psd|blend|glb|fbx|moc3|db|sqlite|lock)$/i;

function role(name) {
  if (/^(AGENTS(?:\.override)?|CLAUDE(?:\.local)?)\.md$/i.test(name)) return 'entry';
  if (/^SKILL.md$/i.test(name)) return 'skill';
  if (/pull_request_template|issue_template/i.test(name)) return 'template';
  if (/^MISTAKES\.md$/i.test(name)) return 'history';
  if (/\.md$/i.test(name)) return 'document';
  if (/^(package\.json|Cargo.toml|pyproject.toml|CMakeLists.txt|Makefile|.*\.csproj|.*\.sln|go.mod|.*\.ya?ml)$/i.test(name)) return 'config';
  if (/test|spec|check|audit|validate/i.test(name)) return 'check';
  return 'code';
}

// Return locations and fingerprints, never the actual lines, script bodies or command arguments.
function analyze(root) {
  const facts=[], gaps=[], candidates=[], links=[],sources=new Map();
  const excluded={private:0,links:0,nested:0,dependencies:0,generated:0,media:0,unreadable:0,limited:0};
  let bytes=0;
  const texts=new Map(),anchors=new Map(),anchorsPending=[],resources=[];
  let visited=0;
  function visit(dir) {
    const entries = fs.readdirSync(path.join(root,dir),{withFileTypes:true});
    for (const entry of entries) {
      if (++visited > 60000) throw Error('탐색 범위 초과. 더 작은 작업 루트를 지정하세요.');
      if(entry.isSymbolicLink()){excluded.links++;continue;}
      if(!safePart(entry.name)||(entry.isDirectory()&&/^(?:\.godot|__pycache__|\.pytest_cache|\.next|\.turbo)$/.test(entry.name))||/^(?:\.npmrc|\.netrc|\.pypirc|\.ssh|\.aws|\.gnupg|\.git-credentials|\.codex-global-state.*|auth\.json|.*\.keystore|.*\.jks)$/i.test(entry.name)){
        const reason=/^(?:node_modules|vendor|\.venv)$/i.test(entry.name)?'dependencies':
          /^(?:dist|build|out|coverage|target|\.cache|library|temp|obj|bin|\.godot|__pycache__|\.pytest_cache|\.next|\.turbo)$/i.test(entry.name)?'generated':'private';
        excluded[reason]++;continue;
      }
      const name=path.posix.join(dir,entry.name);
      if (entry.isDirectory()) {
        if (!fs.existsSync(path.join(root,name,'.git'))) visit(name);else excluded.nested++;
        continue;
      }
      if(!entry.isFile())continue;
      let kind=role(entry.name);
      if(media.test(name)){kind='media';excluded.media++;}
      else if(kind==='code'&&/(?:^|\/)(?:tests?|specs?|qa|checks?)\//i.test(name))kind='check';
      const fact={path:name,kind};
      facts.push(fact);
      if (['history','media'].includes(kind) || /^(?:CLAUDE\.local|MISTAKES(?:\.template)?)\.md$/i.test(entry.name)) continue;
      if(['code','check'].includes(kind)&&bytes>160*1024*1024){fact.inspection='limit';excluded.limited++;continue;}
      let src;
      try {src=read(root,name);} catch {
        excluded.unreadable++;fact.inspection='unreadable';
        if(!['code','check'].includes(kind))gaps.push({path:name,reason:'읽기 제외'});
        continue;
      }
      if (src===null) {gaps.push({path:name,reason:'파일 변경'});continue;}
      if(!/\.md$/i.test(name)){
        bytes+=Buffer.byteLength(src);sources.set(name,src);
        if(kind==='code')fact.inspection='static';
      }
      Object.assign(fact,size(src),{revision:hash(src)});
      const line = offset=>src.slice(0,offset).split('\n').length;
      if (entry.name==='package.json') {
        try {
          const pkg=JSON.parse(src.replace(/^\uFEFF/,''));
          fact.scripts=Object.keys(pkg.scripts||{}).filter(s=>/^[\w:.-]+$/.test(s));
        } catch {gaps.push({path:name,reason:'설정 형식 확인 필요'});}
      }
      if (!/\.md$/i.test(name)) continue;
      texts.set(name,src);
      const outline=headings(src);
      anchors.set(name,new Set(outline.map(h=>h.key)));
      const sections=outline.filter(h=>h.level===2);
      fact.sections=sections.map(h=>h.line);
      fact.steps=sections.filter(h=>/^(?:\d+[.) ]|단계|step\s*\d)/i.test(h.title)).length;
      // Only structural indicators leave the scan. Confirm the semantics separately.
      const titles=sections.map(h=>h.title).join('\n');
      fact.hasInput=/입력|시작 조건|준비물|prerequisites?|inputs?/i.test(titles);
      fact.hasStop=/산출물|결과|종료|완료|outputs?|done criteria/i.test(titles);
      fact.hasChecks=/검수|검증|테스트|verification|checks?/i.test(titles);
      for (const match of src.matchAll(/^#{1,4}\s+.*?\b(Opinion|Outcome|Remaining|What|Why|How)\b/gmi))
        candidates.push({path:name,line:line(match.index),heading:match[1],status:'적용 범위 확인 필요'});
      for(const {target,line:at,anchor,imported} of [...references(src,name,true),...imports(src,name)]) {
        if(target.split('/').every(safePart)){
          if(!/\.md$/i.test(target)){resources.push({from:name,to:target,line:at});continue;}
          if(target!==name||anchor) links.push({from:name,to:target,line:at,...(imported?{imported:true}:{})});
          if(anchor)anchorsPending.push({file:name,line:at,target,anchor});
        }else if(imported) gaps.push({path:name,line:at,reason:'외부 가져오기 확인 필요'});
      }
    }
  }
  visit('');
  for(const {file,line,target,anchor} of anchorsPending)if(anchors.has(target)&&!anchors.get(target).has(anchor))
    gaps.push({from:file,line,to:target,reason:'참조 절 미확인'});
  const names=new Set(facts.map(f=>f.path));
  for (const link of links) if (!names.has(link.to)) gaps.push({...link,reason:'참조 위치 미확인'});
  if (!facts.some(f=>f.kind==='entry')) gaps.push({reason:'진입 지침 미확인'});
  const conflicts=[];
  for (const f of facts.filter(f=>f.path.endsWith('CLAUDE.md') && f.revision)) {
    const other=f.path.replace(/CLAUDE.md$/,'AGENTS.md');
    if (names.has(other) && read(root,f.path).trim()!=='@AGENTS.md')
      conflicts.push({paths:[other,f.path],reason:'독립 본문 대조 필요'});
  }
  const topology=structure(facts,sources,excluded);
  topology.relations=require('./relations').discover(facts,sources,texts,[...links,...resources],topology);
  return Object.defineProperties({root,facts,candidates,conflicts,gaps,links,structure:topology},
    {texts:{value:texts},sources:{value:sources}});
}
module.exports={analyze};
