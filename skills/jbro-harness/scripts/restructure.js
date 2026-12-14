'use strict';

const path=require('node:path').posix;
const {read,resolveFile}=require('./files');
const {headings,rewrite,slug}=require('./markdown');
const {assert,start}=require('./design');

const protectedDoc=/(?:^|\/)(?:AGENTS(?:\.override)?|CLAUDE(?:\.local)?|MISTAKES(?:\.template)?|SKILL)\.md$/i;
const privateDoc=/(?:^|\/)(?:MISTAKES(?:\.template)?|CLAUDE\.local)\.md$/i;
const rel=(file,target)=>path.relative(path.dirname(file),target).replaceAll(' ','%20');
const valid=file=>typeof file==='string' && /^[\p{L}\p{N}_./ -]+\.md$/u.test(file) && !privateDoc.test(file);

function divide(source,text,parts,anchors,emit) {
  const all=headings(text);
  const top=all.filter(h=>h.level<=2);
  assert(Array.isArray(parts)&&parts.length,'나눌 절을 지정하세요.');
  assert(!/^ {0,3}\[[^\]]+\]:/m.test(text),'공유 링크 정의를 먼저 본문 링크로 전환하세요.');
  const slices=[];
  for(const {heading,to} of parts) {
    const matches=top.filter(h=>h.level===2 && h.title===heading);
    assert(matches.length===1 && !/[\[\]<>]/.test(heading),'이름이 유일한 ## 절이 필요합니다: '+source);
    const h=matches[0];
    const end=top[top.indexOf(h)+1]?.at??text.length;
    const section=text.slice(h.at,end);
    assert(!section.includes(start)&&!section.includes('<!-- jbro-project:end -->'),'관리 구간 분리 금지');
    for(const sub of all.filter(sub=>sub.at>=h.at&&sub.at<end)){
      assert(sub.key && all.filter(x=>x.key===sub.key).length===1 && !anchors.has(source+'#'+sub.key),
        '중복되거나 모호한 절: '+source);
      anchors.set(source+'#'+sub.key,to);
    }
    emit(to,[{from:source,text:section.replace(/^ {0,3}## /,'# ')}]);
    slices.push({start:h.at,end,to,heading});
  }
  const nl=text.includes('\r\n')?'\r\n':'\n';
  for(const part of slices.sort((a,b)=>b.start-a.start))
    text=text.slice(0,part.start)+'- ['+part.heading+']('+rel(source,part.to)+')'+nl+nl+text.slice(part.end);
  return text;
}

function skillText(file,source,op) {
  assert(typeof op.description==='string' && op.description.trim() && op.description.length<=180 &&
    !/[\x00-\x1f<>@]/.test(op.description),'스킬의 한 줄 호출 조건이 필요합니다.');
  return ['---','name: '+op.name,'description: '+JSON.stringify(op.description),'---','',
    '# '+op.name,'','## 공통 원칙','','현재 프로젝트의 요청 범위와 승인 조건을 지킵니다.','',
    '## 작업 선택','','- 요청 대상에 해당할 때 [작업 원본]('+rel(file,source)+')을 확인합니다.',''].join('\n');
}

// Resolve the whole operation set before writing, so incoming links can be fixed once.
function restructure(root,docs,operations,twin=false) {
  assert(Array.isArray(operations),'변경 목록 확인 필요');
  const used=new Set(),destinations=new Set([...docs.keys()].map(p=>p.toLowerCase()));
  const moved=new Map(),anchors=new Map(),replacements=new Map(),links=[],skills=[];
  function take(file,split=false) {
    assert(docs.has(file) && valid(file) && (!protectedDoc.test(file)||split&&file==='AGENTS.md') &&
      !used.has(file),'원본 중복·누락 또는 보호된 문서: '+file);
    used.add(file);
    return docs.get(file);
  }
  function emit(file,chunks) {
    assert(valid(file) && !protectedDoc.test(file) && !destinations.has(file.toLowerCase()) &&
      read(root,file)===null,'대상 충돌 또는 금지된 경로: '+file);
    destinations.add(file.toLowerCase());
    replacements.set(file,chunks);
  }
  for(const op of operations) {
    const {kind,from,to}=op;
    switch(kind) {
      case 'move':
        emit(to,[{from,text:take(from)}]);
        moved.set(from,to);
        break;
      case 'split': {
        const text=take(from,true);
        const body=divide(from,text,op.parts,anchors,emit);
        replacements.set(from,[{from,text:body}]);
        break;
      }
      case 'merge': {
        assert(Array.isArray(from)&&from.length>=2,'통합할 원본이 두 개 이상 필요합니다.');
        const keys=new Set();
        const chunks=from.map(file=>{
          const text=take(file);
          assert(!/^\uFEFF?---\s*$/m.test(text.split('\n')[0]),'메타데이터가 있는 문서는 별도 검토하세요.');
          for(const {key} of headings(text)) {
            assert(key&&!keys.has(key),'통합 후 절 중복: '+file);
            keys.add(key);
          }
          moved.set(file,to);
          return {from:file,text};
        });
        emit(to,chunks);
        break;
      }
      case 'dedupe': {
        const text=take(from);
        assert(from!==to&&valid(to)&&!protectedDoc.test(to)&&docs.get(to)===text,'동일한 보존 원본 필요');
        assert(rewrite(text,from,to,p=>p).text===text,'상대 경로가 다른 중복 문서');
        moved.set(from,to);
        break;
      }
      case 'skill': skills.push(op);break;
      default: throw Error('지원하지 않는 변경 유형');
    }
  }
  for(const file of moved.values())assert(!used.has(file),'연쇄 이동·중복 제거 대상 충돌');
  const lookup=(file,anchor)=>{
    if(twin&&file==='CLAUDE.md'&&anchor)file='AGENTS.md';
    return anchors.get(file+'#'+anchor)||moved.get(file)||file;
  };
  const result=new Map(docs);
  for(const file of moved.keys())result.delete(file);
  for(const file of replacements.keys())result.set(file,'');
  for(const file of result.keys()){
    const chunks=replacements.get(file)||[{from:file,text:docs.get(file)}];
    const body=chunks.map(({from,text})=>{
      const updated=rewrite(text,from,file,lookup);
      links.push(...updated.links);
      return updated.text;
    }).join('\n\n');
    if(body!==docs.get(file)) {
      assert(!privateDoc.test(file),'개인 기록 수정 금지');
      resolveFile(root,file);
    }
    result.set(file,body);
  }
  for(const {target,anchor,file} of links) {
    if(!/\.md$/i.test(target)) continue;
    assert(result.has(target)&&(!anchor||headings(result.get(target)).some(h=>h.key===slug(anchor))),
      '변경 후 참조 확인 필요: '+file+' → '+target);
  }
  return {result,moved,links,skills};
}

function addSkills(root,result,skills) {
  const destinations=new Set([...result.keys()].map(p=>p.toLowerCase()));
  for(const op of skills) {
    const {name,source,clients}=op;
    assert(typeof name==='string'&&/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(name)&&name.length<=64 &&
      Array.isArray(clients)&&clients.length && clients.every(c=>['codex','claude'].includes(c)),'스킬 이름·환경 확인 필요');
    assert(valid(source)&&!protectedDoc.test(source)&&result.has(source),'스킬이 참조할 최종 원본 확인 필요');
    for(const client of clients) {
      const file=(client==='codex'?'.agents':'.claude')+'/skills/'+name+'/SKILL.md';
      assert(!destinations.has(file.toLowerCase()) && read(root,file)===null,'기존 스킬 보존: '+file);
      destinations.add(file.toLowerCase());
      result.set(file,skillText(file,source,op));
    }
  }
}
module.exports={restructure,privateDoc,addSkills};
