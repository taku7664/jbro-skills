'use strict';

// Static connections only. No shell, project imports, source snippets or command bodies.
const path=require('node:path').posix;
const {safePart}=require('./files');
const {assert}=require('./design');

function structure(facts,sources,excluded) {
  const names=new Set(facts.map(f=>f.path)),scripts=new Map(),edges=[],problems=[],uncertain=[];
  const groups=new Map(),areas=new Map(),entries=[],seen=new Set(),unresolved=[];
  const cross=new Map();
  const parent=file=>path.dirname(file)==='.'?'':path.dirname(file);
  const safe=p=>p.length<400&&p.split('/').every(safePart);
  const area=file=>file.split('/').slice(0,file.includes('/')?1:0).join('/')||'.';
  for(const fact of facts) {
    const file=fact.path,ext=path.extname(file).toLowerCase()||'(none)';
    if(!groups.has(ext))groups.set(ext,{extension:ext,files:0,inspected:0,example:file});
    const g=groups.get(ext);g.files++;
    if(sources.has(file)||fact.revision)g.inspected++;
    const id=area(file);
    if(!areas.has(id))areas.set(id,{directory:id,files:0,checks:0,entries:0});
    const a=areas.get(id);a.files++;
    if(fact.kind==='check')a.checks++;
    if(['entry','skill','config'].includes(fact.kind))a.entries++;
    if(fact.scripts)scripts.set(file,new Set(fact.scripts));
  }
  function add(from,to,kind,line,status='linked',via) {
    const key=[from,to,kind,line,via].join('\0');
    if(seen.has(key))return;
    seen.add(key);
    const link={from,to,kind,line,status,...(via?{via}:{})};
    if(edges.length<100000)edges.push(link);
    if(status==='linked'&&area(from)!==area(to)){
      const id=area(from)+'\0'+area(to);
      if(!cross.has(id))cross.set(id,{from:area(from),to:area(to),connections:0,example:link});
      cross.get(id).connections++;
    }
    if(status==='missing')problems.push({...link,reason:'실행 경로의 대상 미확인'});
    if(status==='review')uncertain.push(link);
  }
  const filesByBase=new Map();
  for(const file of names) {
    const base=path.basename(file);
    if(!filesByBase.has(base))filesByBase.set(base,[]);
    filesByBase.get(base).push(file);
  }
  function local(file,spec,kind,line) {
    const normalized=spec.replaceAll('\\','/');
    if(!normalized||normalized.startsWith('/')||/[?#$%*{}]/.test(normalized))return;
    const start=parent(file);
    const expected=path.join(start,normalized);
    if(!safe(expected))return;
    const candidates=[expected];
    if(kind==='import'){
      for(const ext of ['.js','.mjs','.cjs','.jsx','.ts','.tsx','.json','.py']){
        candidates.push(expected+ext,expected+'/index'+ext);
        if(/\.js$/.test(expected))candidates.push(expected.slice(0,-3)+ext);
      }
    }
    if(kind==='resource'||kind==='include'){
      let dir=start;
      while(dir){dir=parent(dir);candidates.push(path.join(dir,normalized));}
    }
    const resolved=candidates.find(p=>names.has(p));
    if(resolved)add(file,resolved,kind,line);
    else if(kind==='include'){
      const options=filesByBase.get(path.basename(expected))||[];
      add(file,options.length===1?options[0]:expected,kind,line,'review');
    }else add(file,expected,kind,line,'review');
  }
  function command(file,cmd,line,via,workingDir) {
    const before=seen.size,prior=unresolved.length;
    const unknown=part=>unresolved.push({file,line,part,...(via?{script:via}:{}),reason:'정적 실행 경로 미확인'});
    if(typeof cmd!=='string')return;
    let folder=via?parent(file):workingDir||'';
    for(const [index,piece] of cmd.split(/&&|\|\||[;\n]/).entries()){
      const part=index+1;
      if(!piece.trim())continue;
      const s=piece.trim();
      const cd=s.match(/^cd\s+([\w./-]+)$/);
      if(cd){folder=path.join(folder,cd[1]);continue;}
      if(!via&&workingDir===null){unknown(part);break;}
      const tests=s.match(/^node\s+--test\s+["']?([\w./*-]+\*[\w./*-]*)["']?\s*$/);
      if(tests) {
        const pattern=path.join(folder,tests[1]);
        if(safe(pattern.replaceAll('*','x'))&&pattern.length<200){
          const matches=[...names].filter(p=>path.matchesGlob(p,pattern));
          for(const match of matches)add(file,match,'execute',line,'linked',via);
          if(!matches.length)add(file,pattern,'execute',line,'review',via);
        }else unknown(part);
        continue;
      }
      const call=s.replace(/^npm\s+run\s+(?:-s|--silent)\s+/,'npm run ').match(/^(?:npm\s+(?:run(?:-script)?\s+|(?!run\b)(?=test\b|start\b))|(?:pnpm|yarn|bun)\s+(?:run\s+)?)([\w:.-]+)(?:\s|$)/);
      if(call){
        const target=path.join(folder,'package.json');
        if(!safe(target)){unknown(part);continue;}
        if(!scripts.has(target)&&!via){add(file,target,'script',line,'review');continue;}
        if(!scripts.get(target)?.has(call[1])&&/^(ci|install|i|add|exec|dlx|setup)$/.test(call[1])&&!/\brun\s/.test(s)){unknown(part);continue;}
        add(file,target+'#'+call[1],'script',line,scripts.get(target)?.has(call[1])?'linked':/^npm\s+run(?:-script)?\s/.test(s)&&scripts.has(target)?'missing':'review',via);
        continue;
      }
      const exec=s.match(/^(?:node|python3?|bash|sh|pwsh|ruby|deno\s+run)\s+(?:(?:--test|--no-warnings|--enable-source-maps|-File)\s+)*["']?((?!-)[\p{L}\p{N}_./\\-]+\.[A-Za-z0-9]+)["']?(?:\s|$)/u);
      if(!exec){unknown(part);continue;}
      const target=path.join(folder,exec[1].replaceAll('\\','/'));
      if(safe(target))add(file,target,'execute',line,names.has(target)?'linked':via?'missing':'review',via);
      else unknown(part);
    }
    if(before===seen.size&&prior===unresolved.length)unknown(1);
    return prior===unresolved.length;
  }
  const ordered=[...sources].sort(([a],[b])=>Number(b.endsWith('package.json'))-Number(a.endsWith('package.json')));
  for(const [file,src] of ordered){
    if(path.basename(file)==='package.json'){
      let parsed;try{parsed=JSON.parse(src.replace(/^\uFEFF/,''));}catch{continue;}
      for(const [id,value] of Object.entries(parsed?.scripts||{})){
        if(!scripts.get(file)?.has(id))continue;
        const before=edges.length,at=src.indexOf(JSON.stringify(id));
        const resolved=command(file,value,at<0?null:src.slice(0,at).split('\n').length,id);
        entries.push({file,script:id,linked:resolved&&edges.length>before&&edges.slice(before).every(e=>e.status==='linked')});
      }
      continue;
    }
    const flow=/\.ya?ml$/i.test(file);
    const lines=src.split(/\r?\n/);
    // Respect the nearest step's directory regardless of YAML key order.
    let workingDir='';
    const defaults=flow?src.match(/^\s*defaults:\s*\n\s*run:\s*\n\s*working-directory:\s*([^\n]+)/m)?.[1]:null;
    const folder=value=>!value?'':/^["']?[\w./-]+["']?$/.test(value.trim())?value.trim().replace(/^["']|["']$/g,''):null;
    let block=-1;
    for(const [i,raw] of lines.entries()){
      if(raw.length>5000)continue;
      const line=raw.trim(),at=i+1;
      if(flow){
        if(line.startsWith('- ')){
          workingDir=folder(defaults);
          const indent=raw.indexOf('-');
          for(let j=i;j<lines.length;j++){
            const row=lines[j];
            if(j>i&&row.trim()&&row.search(/\S/)<=indent)break;
            const dir=row.match(/^\s*(?:- )?working-directory:\s*(.+)$/);
            if(dir){workingDir=folder(dir[1]);break;}
          }
        }
        const step=raw.match(/^(\s*)(?:-\s*)?run:\s*(.*)$/);
        if(step){
          block=/^[|>]/.test(step[2])?step[1].length:-1;
          if(block===-1)command(file,step[2].replace(/^['"]|['"]$/g,''),at,null,workingDir);
        }else if(block>=0&&line){
          if(raw.search(/\S/)<=block)block=-1;
          else command(file,line,at,null,workingDir);
        }
        continue;
      }
      if(/^(?:\/\/|\/\*|\*|#(?!\s*include))/.test(line))continue;
      for(const m of line.matchAll(/(?:\b(?:require|import)\s*\(\s*|\b(?:from|import)\s*)["'](\.\.?\/[^"']+)["']/g))local(file,m[1],'import',at);
      const inc=line.match(/^#\s*include\s*"([^"]+)"/);
      if(inc)local(file,inc[1],'include',at);
      for(const m of line.matchAll(/["']res:\/\/([^"'?#]+)["']/g))local(file,m[1],'resource',at);
      if(/(?:^|\/)CMakeLists\.txt$|\.cmake$/i.test(file)){
        const inc=line.match(/^include\s*\(\s*"?([\w./-]+\.cmake)/i);
        if(inc)local(file,inc[1],'build',at);
        const program=line.match(/^add_(?:library|executable)\s*\(\s*\S+\s+"?([\w./-]+\.\w+)/i);
        if(program)local(file,program[1],'build',at);
      }
      const build=line.match(/^add_subdirectory\s*\(\s*"?([\w./-]+)/i);
      if(build)local(file,build[1]+'/CMakeLists.txt','build',at);
    }
  }
  const outgoing=new Map();
  for(const e of edges){
    const key=e.via?e.from+'#'+e.via:e.from;
    if(!outgoing.has(key))outgoing.set(key,[]);
    outgoing.get(key).push(e);
  }
  const incomplete=new Set(unresolved.map(u=>u.script?u.file+'#'+u.script:u.file+':'+u.line));
  const workflows=[];
  for(const e of edges.filter(e=>!e.via&&['script','execute'].includes(e.kind))){
    const queue=[e],trace=[],visited=new Set();
    while(queue.length&&trace.length<32){
      const step=queue.shift();
      if(visited.has(step.to))continue;
      visited.add(step.to);trace.push(step);
      if(step.status==='linked')queue.push(...(outgoing.get(step.to)||[]));
    }
    const partial=incomplete.has(e.from+':'+e.line)||trace.some(step=>incomplete.has(step.to));
    const end=trace.some(s=>s.kind==='execute'&&s.status==='linked');
    workflows.push({entry:e.from,line:e.line,steps:trace,truncated:!!queue.length,
      status:end&&!partial&&!queue.length&&trace.every(s=>s.status==='linked')?'linked':'review'});
  }
  return {scope:'static',excluded,extensions:[...groups.values()].sort((a,b)=>b.files-a.files),
    areas:[...areas.values()],dependencies:[...cross.values()].sort((a,b)=>b.connections-a.connections),entries,workflows,edges,problems,unresolved,uncertain:uncertain.length+unresolved.length,truncated:seen.size>edges.length};
}

function summary(data,options={}) {
  const {focus='',offset=0,limit=20}=options;
  assert(typeof focus==='string'&&Number.isSafeInteger(offset)&&offset>=0&&Number.isSafeInteger(limit)&&limit>=1&&limit<=100,'범위·시작 위치·출력 수 확인 필요');
  const {extensions,dependencies,entries,workflows,edges,areas,problems,unresolved,scope,excluded,truncated,uncertain}=data;
  const out={scope,excluded,truncated,uncertain,counts:{},
    relations:require('./relations').report(data,{focus,offset,limit:Math.min(limit,5),changed:options.changed})};
  const match=s=>!focus||s?.startsWith(focus)||s===focus.replace(/\/$/,'');
  for(const [k,rows] of Object.entries({extensions,areas,dependencies,entries,workflows,problems,unresolved,edges})){
    const list=!focus||k==='extensions'?rows:rows.filter(r=>match(r.from||r.entry||r.directory||r.file)||match(r.to)||
      r.steps?.some(s=>match(s.to)));
    out.counts[k]=list.length;
    out[k]=list.slice(offset,offset+limit);
  }
  return out;
}
module.exports={structure,summary};
