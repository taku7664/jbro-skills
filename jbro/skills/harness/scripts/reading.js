'use strict';

const path=require('node:path').posix;
const {size}=require('./files');
const {references,imports}=require('./markdown');

const fixture=/(?:^|\/)(?:__tests__|tests?|test[-_]?workspace|(?:.*[-_])?fixtures?|snapshots?|testdata|examples?|samples?|mocks?)(?:\/|$)/i;
const stage=/(?:^|\/)(?:steps?|stages?|phases?)\/|(?:^|\/)\d+[-_.]/i;
const workflow=/(?:^|\/)workflow\.md$/i;
const entry=/(?:^|\/)(?:AGENTS(?:\.override)?|CLAUDE|SKILL|INDEX)\.md$/i;

function budget(file,body) {
  const {lines,chars}=size(body);
  const limit=entry.test(file)?40:80;
  return {lines,chars,limit,over:lines>limit||chars>limit*50};
}

// A normal link is a choice. Only imports and explicit required references are expanded.
function paths(texts,options={},conditional=[]) {
  const lengths=new Map(),edges=new Map(),skills=new Map();
  const optional=new Map(conditional.map(r=>[JSON.stringify([r.from,r.to]),r]));
  if(optional.size!==conditional.length)throw Error('중복 조건부 참조');
  for(const [file,text] of texts) {
    lengths.set(file,size(text));
    if(/(^|\/)SKILL\.md$/i.test(file))skills.set(path.dirname(file),[]);
    const lines=text.split('\n');
    const refs=[...references(text,file),...imports(text,file)];
    const paths=new Map();
    for(const {target,line,imported} of refs) {
      if(target===file||!texts.has(target))continue;
      const must=imported||/^(?:먼저 확인|공통 기준|필수|반드시|always read|required)\s*[—:·-]/i.test(lines[line-1].trim());
      const key=JSON.stringify([file,target]);
      const proposed=must&&!imported&&optional.has(key);
      if(proposed){
        if(!optional.get(key).when?.trim())throw Error('사용 조건 확인 필요');
        optional.delete(key);
      }
      paths.set(target,paths.get(target)||!!must&&!proposed);
    }
    edges.set(file,paths);
  }
  if(optional.size)throw Error('명시된 필수 참조를 확인하세요.');
  for(const file of texts.keys()){
    let dir=path.dirname(file);
    while(dir!=='.'&&!skills.has(dir))dir=path.dirname(dir);
    if(skills.has(dir))skills.get(dir).push(file);
  }
  const total=files=>[...files].reduce((n,f)=>n+(lengths.get(f)?.lines||0),0);
  const expand=(files)=>{
    const seen=new Set(files.filter(f=>texts.has(f)));
    for(const f of seen)for(const [target,required] of edges.get(f)||[])if(required)seen.add(target);
    return seen;
  };
  function measure(id,initial,steps,others,mode) {
    const seen=expand(initial);
    const entryLines=total(seen),stages=[];
    const missing=new Set(initial.filter(f=>!texts.has(f)));
    const opened=new Set(seen);
    for(const item of steps){
      const files=typeof item==='string'?[item]:item.files;
      const group=expand(files);
      const again=[...group].filter(f=>seen.has(f));
      for(const f of files)if(!texts.has(f))missing.add(f);
      const optional=new Set();
      for(const f of group){
        for(const [target,required] of edges.get(f)||[])if(!required&&!group.has(target)&&!seen.has(target))optional.add(target);
        seen.add(f);
      }
      const addedLines=total(group)-total(again);
      stages.push({file:files[0],lines:total(group),addedLines,reusedLines:total(again),
        cumulativeLines:total(seen),freshStartLines:total(new Set([...opened,...group])),
        optionalLines:total(optional),optional:[...optional].slice(0,10)});
    }
    const unused=others.filter(f=>!seen.has(f));
    const peak=Math.max(0,...stages.map(s=>s.addedLines));
    return {id,mode,estimate:true,requiredFiles:[...seen],entryLines,uniqueLines:total(seen),peakAddedLines:peak,
      reusedLines:stages.reduce((n,s)=>n+s.reusedLines,0),stages,missing:[...missing],
      separateLines:total(unused),separate:unused.slice(0,15).map(file=>({file,...lengths.get(file)}))};
  }
  const reports=[];
  for(const request of options.readPaths||[]){
    const {id,initial=[],steps=[]}=request;
    if(typeof id!=='string'||!Array.isArray(initial)||!Array.isArray(steps)||
      !steps.every(s=>typeof s==='string'||Array.isArray(s.files)))throw Error('열람 경로 입력 확인 필요');
    const result=measure(id,initial,steps,[],'declared');
    if(Array.isArray(request.observed)){
      const actual=request.observed,seen=new Set(actual);
      result.observed={lines:total(actual),uniqueLines:total(seen),rereadLines:total(actual)-total(seen),
        unexpected:[...seen].filter(f=>!expand([...initial,...steps.flatMap(s=>typeof s==='string'?[s]:s.files)]).has(f)),
        unknown:[...seen].filter(f=>!texts.has(f))};
    }
    reports.push(result);
  }
  for(const [dir,files] of skills){
    if(fixture.test(dir)&&!options.focus||options.focus&&dir+'/'!==options.focus&&!dir.startsWith(options.focus))continue;
    if(!options.focus&&dir.startsWith('jbro/skills/')&&skills.has(dir.replace('jbro/skills/','skills/jbro-')) &&
      files.every(f=>texts.get(f.replace('jbro/skills/','skills/jbro-'))?.replace(/^name: jbro-/m,'name: ')===texts.get(f)))continue;
    const initial=files.filter(f=>/\/SKILL\.md$/i.test('/'+f)||workflow.test(f));
    const steps=files.filter(f=>stage.test(path.relative(dir,f))&&!initial.includes(f)&&!/\/forms?\//i.test(f))
      .sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
    reports.push(measure(dir,initial,steps,files,'inferred'));
  }
  for(const [file] of texts){
    if(!/(^|\/)(AGENTS|CLAUDE)\.md$/i.test(file)||fixture.test(file)&&!options.focus||options.focus&&!file.startsWith(options.focus))continue;
    const p=measure(file,[file],[],[],'entry');
    p.choices=[...(edges.get(file)||[])].filter(([,required])=>!required)
      .map(([target])=>({file:target,additionalLines:total(expand([target]))})).slice(0,20);
    reports.push(p);
  }
  return reports;
}
module.exports={fixture,stage,entry,workflow,budget,paths};
