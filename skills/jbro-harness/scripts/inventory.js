'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {read,safePart,size,hash} = require('./files');
const {headings,references}=require('./markdown');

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
  const facts=[], gaps=[], candidates=[], links=[];
  let visited=0;
  function visit(dir) {
    const entries = fs.readdirSync(path.join(root,dir),{withFileTypes:true});
    for (const entry of entries) {
      if (++visited > 60000) throw Error('탐색 범위 초과. 더 작은 작업 루트를 지정하세요.');
      if (!safePart(entry.name) || entry.isSymbolicLink()) continue;
      const name=path.posix.join(dir,entry.name);
      if (entry.isDirectory()) {
        if (!fs.existsSync(path.join(root,name,'.git'))) visit(name);
        continue;
      }
      if (!entry.isFile() || !/\.(md|[cm]?[jt]sx?|py|cs|cpp|h|rs|go|ya?ml|sln|csproj)$|^(package\.json|Cargo.toml|pyproject.toml|CMakeLists.txt|Makefile|go.mod)$/i.test(entry.name)) continue;
      const kind=role(entry.name);
      const fact={path:name,kind};
      facts.push(fact);
      if (['history','code'].includes(kind) || entry.name==='CLAUDE.local.md') continue;
      let src;
      try {src=read(root,name);} catch {gaps.push({path:name,reason:'읽기 제외'});continue;}
      if (src===null) {gaps.push({path:name,reason:'파일 변경'});continue;}
      Object.assign(fact,size(src),{revision:hash(src)});
      const line = offset=>src.slice(0,offset).split('\n').length;
      if (entry.name==='package.json') {
        try {
          const pkg=JSON.parse(src.replace(/^\uFEFF/,''));
          fact.scripts=Object.keys(pkg.scripts||{}).filter(s=>/^[\w:.-]+$/.test(s));
        } catch {gaps.push({path:name,reason:'설정 형식 확인 필요'});}
      }
      if (!/\.md$/i.test(name)) continue;
      const sections=headings(src).filter(h=>h.level===2);
      fact.sections=sections.map(h=>h.line);
      fact.steps=sections.filter(h=>/^(?:\d+[.) ]|단계|step\s*\d)/i.test(h.title)).length;
      // Only structural indicators leave the scan. Confirm the semantics separately.
      const titles=sections.map(h=>h.title).join('\n');
      fact.hasInput=/입력|시작 조건|준비물|prerequisites?|inputs?/i.test(titles);
      fact.hasStop=/산출물|결과|종료|완료|outputs?|done criteria/i.test(titles);
      fact.hasChecks=/검수|검증|테스트|verification|checks?/i.test(titles);
      for (const match of src.matchAll(/^#{1,4}\s+.*?\b(Opinion|Outcome|Remaining|What|Why|How)\b/gmi))
        candidates.push({path:name,line:line(match.index),heading:match[1],status:'적용 범위 확인 필요'});
      for(const {target,line:at} of references(src,name)) {
        if(target!==name && target.split('/').every(safePart)) links.push({from:name,to:target,line:at});
      }
    }
  }
  visit('');
  const names=new Set(facts.map(f=>f.path));
  for (const link of links) if (!names.has(link.to)) gaps.push({...link,reason:'참조 위치 미확인'});
  if (!facts.some(f=>f.kind==='entry')) gaps.push({reason:'진입 지침 미확인'});
  const conflicts=[];
  for (const f of facts.filter(f=>f.path.endsWith('CLAUDE.md') && f.revision)) {
    const other=f.path.replace(/CLAUDE.md$/,'AGENTS.md');
    if (names.has(other) && read(root,f.path).trim()!=='@AGENTS.md')
      conflicts.push({paths:[other,f.path],reason:'독립 본문 대조 필요'});
  }
  return {root,facts,candidates,conflicts,gaps,links};
}
module.exports={analyze};
