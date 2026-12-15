'use strict';
const path=require('node:path').posix;
const {fixture,entry,stage,workflow}=require('./reading');
const {headings}=require('./markdown');

const codeFile=/\.(?:[cm]?[jt]sx?|py|ps1|sh|bat|cmd|rb|php|gd|lua|cs|java|go|rs|cpp|c|swift|kt|pl|r)$/i;
const signatures={
  input:/\b(?:readFile(?:Sync)?|read_text|ReadAllText|stdin|Get-Content)\b/i,
  output:/\b(?:writeFile(?:Sync)?|write_text|WriteAllText|appendFile(?:Sync)?|Set-Content|unlinkSync)\b/i,
  network:/\b(?:fetch|axios|requests|Invoke-RestMethod|https?\.get)\b/i,
  process:/\b(?:execFile(?:Sync)?|spawn(?:Sync)?|subprocess|Start-Process|child_process)\b/i,
  presentation:/\b(?:document\.|render\(|createElement|innerHTML)\b/i,
  verification:/\b(?:assert|expect|pytest|test\(|describe\()\b/i
};
function scriptProfile(f,body){
  const clues={},functions=[];
  for(const [i,line] of body.split('\n').entries()){
    if(line.length>5000||/^\s*(?:\/\/|#|\*)/.test(line))continue;
    for(const [kind,re] of Object.entries(signatures))if(!clues[kind]&&re.test(line))clues[kind]=i+1;
    if(/^\s*(?:export\s+)?(?:async\s+)?(?:function|def|func|fn|class)\s+\w+/.test(line))functions.push(i+1);
  }
  const external=Object.keys(clues).filter(k=>!['input','output'].includes(k));
  const combined=external.length>=2||external.length&&!!(clues.input||clues.output);
  return {file:f.path,lines:f.lines,clues,functions:functions.length,
    review:combined?'coupled':f.lines>500?'size':'ownership'};
}

// Enumerate from files, not the route registry or a page of diagnostics.
function population(data,config,focus=''){
  const selected=f=>!focus||f===focus||f.startsWith(focus.endsWith('/')?focus:focus+'/');
  const owners=new Map(),documents=[],scripts=[],actions=[],unread=[],excluded=[];
  const mapped=new Map((config?.modules||[]).map(m=>[m.source||m.location||'.jbro-harness/'+m.id+'.md',m.kind]));
  const directories=new Set([...data.texts.keys()].filter(f=>entry.test(f)||/^README\.md$/i.test(path.basename(f))).map(f=>path.dirname(f)));
  for(const f of data.facts){
    const file=f.path;
    if(!selected(file)||f.kind==='history'||f.kind==='media')continue;
    if(fixture.test(file)&&!focus&&data.texts.has(file)){excluded.push(file);continue;}
    if(f.inspection==='unreadable'||f.inspection==='limit'){unread.push(file);continue;}
    if(!data.texts.has(file)){
      if(data.sources.has(file)&&(codeFile.test(file)||data.sources.get(file).startsWith('#!')))
        scripts.push(scriptProfile(f,data.sources.get(file)));
      continue;
    }
    const text=data.texts.get(file);
    let owner=path.dirname(file);
    while(owner!=='.'&&!directories.has(owner))owner=path.dirname(owner);
    if(owner==='.'&&!directories.has(owner))owner=path.dirname(file);
    const kind=mapped.get(file);
    const action=['action','step','check','workflow'].includes(kind)||stage.test(file)||workflow.test(file)||
      /(?:^|\/)actions?\//i.test(file)||/^(?:#+\s*)?(?:해야 할 일|작업 순서|절차|procedure|workflow)/im.test(text);
    if(!owners.has(owner))owners.set(owner,{directory:owner,files:0});
    const group=owners.get(owner);group.files++;
    if(/^README\.md$/i.test(path.basename(file)))group.readme=file;
    if(/(^|\/)SKILL\.md$/i.test(file))group.skill=file;
    const sections=headings(text).filter(h=>h.level===2).map(h=>h.line);
    documents.push({file,owner,lines:f.lines,sections,kind:kind||f.kind});
    if(action){
      const criteria=text.split(/\r?\n/).findIndex(line=>!/^#+\s/.test(line)&&
        /(?:확인|검증|대조|일치|통과|거부|검사|assert|verify|expect|must|equals)/i.test(line)&&line.trim().length>7);
      actions.push({file,criteria:criteria<0?null:criteria+1,review:criteria<0?'no-observable-criterion':'confirm-execution'});
    }
  }
  const groups=[...owners.values()];
  return {groups,documents,scripts,actions,unread,excluded,
    counts:{owners:groups.length,skills:groups.filter(g=>g.skill).length,readmes:groups.filter(g=>g.readme).length,
      documents:documents.length,scripts:scripts.length,actions:actions.length,unread:unread.length,excluded:excluded.length}};
}
module.exports={population,scriptProfile};
