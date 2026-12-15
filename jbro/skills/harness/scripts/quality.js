'use strict';

const path=require('node:path').posix;
const {headings}=require('./markdown');
const {budget,fixture,entry,stage,workflow,paths}=require('./reading');

function roles(file,text,kind) {
  const missing=[];
  const want=(name,re)=>{if(!re.test(text))missing.push(name);};
  if(!entry.test(file)){
    want('목적',/목적|목표|무엇을|purpose|objective/i);
    want('범위',/범위|언제|대상|적용 조건|scope|when to/i);
    want('제외·인접 업무',/다루지 않|제외|관련 문서|범위 밖|out of scope|non-goals/i);
  }
  if(kind==='rule') want('위반 시 처리',/위반|예외|실패|중단|exception/i);
  if(['action','step','workflow','check'].includes(kind)||stage.test(file)||workflow.test(file)){
    want('검수·종료',/검수|완료|검증|판정|확인 기준|done|validation|check/i);
    if(kind==='step'||stage.test(file)){
      want('입력',/입력|input/i);want('산출물',/출력|결과|산출물|output/i);
      want('실패 복귀',/실패|복귀|실패 시|recover|retry/i);
      want('다음 조건',/다음|전환|완료 조건|next/i);
    }
  }
  return missing;
}

function overlap(texts) {
  // Shared word sequences identify review candidates, not permission to merge.
  const index=new Map(),matches=new Map();
  for(const [file,body] of texts){
    const seen=new Set();
    let line=0;
    for(const raw of body.split('\n')){
      line++;
      const words=raw.replace(/\]\([^)]*\)|\x60[^\x60]*\x60|https?:\/\/\S+/g,' ').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
      if(words.length<4||raw.length<16||/^#|^목적 —|^적용 범위 —|^다루지 않는 것 —/.test(raw))continue;
      for(let i=0;i<=words.length-4;i++){
        const phrase=words.slice(i,i+4).join(' ');
        if(seen.has(phrase))continue;
        seen.add(phrase);
        const prev=index.get(phrase);
        if(!prev){index.set(phrase,{file,line});continue;}
        if(prev.file===file)continue;
        const key=prev.file+'\n'+file;
        if(!matches.has(key))matches.set(key,{file,line,other:prev.file,otherLine:prev.line,shared:0});
        matches.get(key).shared++;
      }
    }
  }
  return [...matches.values()].filter(m=>m.shared>=2).sort((a,b)=>b.shared-a.shared);
}

function quality(data,config,options={}) {
  const texts=data.texts;
  const owned=new Map((config?.modules||[]).map(m=>[m.source||m.location||'.jbro-harness/'+m.id+'.md',m.kind]));
  const scope=new Set([...texts.keys()].filter(f=>/^(?:.*\/)?SKILL\.md$/i.test(f)).map(f=>path.dirname(f)));
  const selected=new Map(),findings=[];
  const limit=Math.min(100,Math.max(1,Number(options.limit)||20));
  const offset=Math.max(0,Number(options.offset)||0);
  const inside=file=>{
    let dir=path.dirname(file);
    while(dir!=='.'&&!scope.has(dir))dir=path.dirname(dir);
    return scope.has(dir);
  };
  for(const [file,text] of texts){
    if(fixture.test(file)&&!(options.includeAll&&options.focus)||options.focus&&!file.startsWith(options.focus))continue;
    const kind=owned.get(file);
    if(!options.includeAll&&!kind&&!entry.test(file)&&!inside(file)&&!workflow.test(file)&&!stage.test(file)&&
      !/(^|\/)(rules?|actions?|forms?|workflows?|guides?|instructions?|\.jbro-harness)\//i.test(file)&&
      !/규칙|검수|체크리스트|절차|작업 순서|workflow|instructions/i.test(text.slice(0,1500)))continue;
    // Skip only verified distribution twins; keep auditing the originals inside each package.
    const twin=file.replace(/^jbro\/skills\//,'skills/jbro-');
    if(!options.focus&&twin!==file&&texts.get(twin)?.replace(/^name: jbro-/m,'name: ')===text)continue;
    selected.set(file,text);
    const info=budget(file,text),sections=headings(text).filter(h=>h.level===2);
    const missing=roles(file,text,kind);
    if(kind&&owned.has(file)&&!file.includes('.jbro-harness/')&&kind!=='reference'&&
      (config.modules.find(m=>m.source===file)?.need||[]).some(id=>{
        const module=config.modules.find(m=>m.id===id);
        return module&&!text.includes(path.basename(module.source||module.location||module.id+'.md'));
      }))missing.push('필수 규칙으로 가는 실제 링크');
    const rule=/^(?:#{1,4} )?(?:규칙|원칙|policy|rules)|반드시|금지/im.test(text);
    const action=/해야 할 일|작업 순서|절차|게시한다|발행한다|실행한다|workflow|procedure/i.test(text);
    const rolesMixed=rule&&action;
    const issues=[];
    if(info.over)issues.push('분량 초과 · 함께 읽는 절과 조건부 절 구분');
    if(missing.length)issues.push('문서 역할·필수 항목 대조');
    if(kind==='action'&&/보고|브리핑|요약/.test(text)&&/게시한다|발행한다|푸시한다/.test(text))
      issues.push('보고와 외부 게시의 종료점이 섞였는지 확인');
    if(rolesMixed)issues.push('규칙과 실행 절차가 섞였는지 확인');
    if(/(?:필요시|경우에 따라|적절히|as needed)/i.test(text))issues.push('모호한 실행 조건');
    if(issues.length)findings.push({file,kind,...info,missing,issues,
      sections:sections.slice(0,15).map((h,i)=>({line:h.line,lines:(sections[i+1]?.line??info.lines+1)-h.line}))});
  }
  findings.sort((a,b)=>Number(b.over)-Number(a.over)||b.lines-a.lines);
  const duplicates=overlap(selected);
  for(const f of findings)f.action=f.over&&f.sections.length>1?'절별로 필요한 요청을 비교해 독립된 절만 분리':
    f.over?'한 번에 필요한 본문인지 확인하고 별도 양식·예시를 연결':'역할과 종료 조건 대조 후 유지 또는 분리';
  const plan=paths(texts,options);
  const conflicts=data.conflicts.filter(c=>!options.includeAll||!options.focus||c.paths.some(f=>f.startsWith(options.focus)));
  for(const [file,text] of texts){
    if(options.includeAll&&options.focus&&!file.startsWith(options.focus))continue;
    if(!/(?:^|\/)(?:AGENTS(?:\.override)?|CLAUDE)\.md$/i.test(file)||!file.includes('/'))continue;
    let dir=path.dirname(file);
    while(dir!=='.'){
      dir=path.dirname(dir);
      const parent=path.join(dir,path.basename(file));
      if(texts.has(parent)&&texts.get(parent)!==text){
        const topics=['PR','커밋','게시','보고','보안','수정','배포','commit','push'].filter(t=>text.includes(t)&&texts.get(parent).includes(t));
        if(topics.length||/override/.test(file))conflicts.push({paths:[parent,file],topics,reason:'상위와 하위 적용 조건 대조'});
      }
    }
  }
  return {documents:selected.size,counts:{findings:findings.length,overlap:duplicates.length,paths:plan.length,conflicts:conflicts.length},
    findings:findings.slice(offset,offset+limit),overlap:duplicates.slice(offset,offset+limit),paths:plan.slice(offset,offset+limit),conflicts:conflicts.slice(offset,offset+limit)};
}
module.exports={quality,roles};
