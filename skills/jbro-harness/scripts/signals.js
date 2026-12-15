'use strict';

// Keep values, identifiers, URLs and snippets inside the scan. Only emit locations.
const path=require('node:path').posix;
const {scan}=require('./markdown');
const {hash}=require('./files');

function signals(sources,texts,connect,note,limits) {
  const symbols=new Map();
  const isKnown=file=>sources.has(file)||texts.has(file);
  // Resolve abbreviated documentation references only within the inspected tree.
  const byName=new Map();
  for(const file of sources.keys()){
    const name=path.basename(file);
    if(!byName.has(name))byName.set(name,[]);
    byName.get(name).push(file);
  }
  const keyOf=name=>name.normalize('NFC').toLowerCase().replace(/[-_]/g,'');
  let count=0;
  function remember(name,at,role,value) {
    const key=keyOf(name);
    if(key.length<4||key.length>90)return;
    if(++count>80000){limits.symbols++;return;}
    if(!symbols.has(key))symbols.set(key,[]);
    const list=symbols.get(key);
    if(list.length<33)list.push({...at,role,value});
  }
  function inspect(file,raw,line,doc) {
    if(raw.length>5000){limits.lines++;return;}
    const trimmed=raw.trim();
    if(!trimmed||(!doc&&/^(?:\/\/|\/\*|\*|#)/.test(trimmed)))return;
    const at={file,line};
    if(/\bhttps?:\/\/[^\s"']+/i.test(raw)||(!doc&&/\b(?:fetch|requests\.get|http\.get|https\.get)\s*\(/.test(raw)))note('external',at);
    if(!doc){
      for(const m of raw.matchAll(/\b(readFile(?:Sync)?|writeFile(?:Sync)?|appendFile(?:Sync)?|ReadAllText|WriteAllText)\s*\(\s*([^\s])/g))
        if(!/['"`]/.test(m[2]))note(/^read/i.test(m[1])?'dynamic-read':'dynamic-write',at);
      if(/\.ya?ml$/i.test(file)&&/(?:continue-on-error:\s*true|\|\|\s*(?:true|exit\s+0)\b)/.test(raw))note('failure-mask',at);
    }
    // Only match literals that resolve to inspected files. No new filesystem reads.
    const patterns=doc?/`([^`\n]{1,400})`/g:/["'`]([^"'`\n]{1,400})["'`]/g;
    for(const m of raw.matchAll(patterns)){
      const spec=m[1].replaceAll('\\','/'),prefix=raw.slice(0,m.index);
      if(doc&&/^[\p{L}_][\p{L}\d_-]*$/u.test(spec)&&!/^\s*[:=]/.test(raw.slice(m.index+m[0].length)))
        remember(spec,at,/^\s*[-*+]\s*\[ \]/.test(raw)?'open':'mention');
      const write=/\b(?:writeFile(?:Sync)?|appendFile(?:Sync)?|WriteAllText|WriteAllBytes)\s*\(\s*$/i.test(prefix)
        || /\bopen\s*\(\s*$/.test(prefix)&&/^\s*,\s*['"][wax]/.test(raw.slice(m.index+m[0].length));
      const read=/\b(?:readFile(?:Sync)?|ReadAllText|ReadAllBytes|open)\s*\(\s*$/i.test(prefix);
      const io=!doc&&(write||read);
      if((!spec.includes('.')&&!io)||/^\/|[:?#$*{}]/.test(spec)){
        if(io)note(write?'unresolved-write':'unresolved-read',at);
        continue;
      }
      const relative=path.join(path.dirname(file),spec),root=path.normalize(spec);
      const targets=[...new Set([relative,...(spec.startsWith('.')?[]:[root])])].filter(isKnown);
      if(doc&&!targets.length&&!spec.split('/').some(p=>!p||p==='.'||p==='..')){
        const names=byName.get(path.basename(spec))||[];
        if(names.length>100){note('ambiguous',at);continue;}
        targets.push(...names.filter(file=>file.endsWith('/'+spec)));
      }
      if(targets.length>1){note('ambiguous',at);continue;}
      if(!targets.length){
        if(io)note(write?'unresolved-write':'unresolved-read',at);
        continue;
      }
      const target=targets[0];
      if(!doc&&write)connect(file,target,'write',at);
      else if(doc)connect(target,file,'mention',at);
      else if(read)connect(target,file,'read',at);
      else if(!/(?:\b(?:require|import)\s*\(\s*|\b(?:from|import)\s*)$/.test(prefix))connect(target,file,'literal',at);
    }
    if(doc){
      const todo=trimmed.match(/^[-*+]\s*\[ \]\s+([\p{L}_][\p{L}\d_.-]*)/u);
      if(todo)remember(todo[1],at,'open');
    }else{
      const fn=raw.match(/\b(?:function|def|func|fn|class|struct|interface|enum)\s+([\p{L}_][\p{L}\d_]*)/u);
      if(fn)remember(fn[1],at,'definition');
    }
    // Local equality clues, never a decision about which value is authoritative.
    for(const m of raw.matchAll(/(?:^|[\s,{|])["'`]?([\p{L}_][\p{L}\d_.-]{2,89})["'`]?\s*(?:[:=]|\|)\s*(?:"([^"\n]{1,100})"|'([^'\n]{1,100})'|(-?\d+(?:\.\d+)?|true|false|null)(?=$|[\s,;|}\]]))/gu))
      remember(m[1],at,'scalar',hash(JSON.stringify(m[2]??m[3]??numberOrFlag(m[4]))));
  }
  for(const [file,src] of texts)scan(src,(raw,offset,line)=>{inspect(file,raw,line,true);return raw;});
  for(const [file,src] of sources)src.split(/\r?\n/).forEach((raw,i)=>inspect(file,raw,i+1,false));

  for(const group of symbols.values()){
    if(group.length>32){limits.common++;continue;}
    const declarations=group.filter(a=>a.role==='definition'||a.role==='scalar');
    if(!declarations.length)continue;
    const scalars=declarations.filter(a=>a.role==='scalar');
    // Repeated keys in different records and overloaded names are not identities.
    const ambiguous=scalars.length>5||new Set(scalars.map(s=>s.file)).size!==scalars.length;
    if(ambiguous||declarations.length-scalars.length>1)limits.common++;
    for(const a of declarations){
      for(const b of group){
        if(a.file===b.file)continue;
        let kind;
        if(b.role==='open'&&a.role==='definition'&&declarations.length-scalars.length===1)kind='open-definition';
        else if(b.role==='mention'&&declarations.length===1)kind='named-use';
        else if(a.role==='scalar'&&b.role==='scalar'){
          if(ambiguous||a.file>b.file)continue;
          if(!texts.has(a.file)&&!texts.has(b.file)&&![a,b].some(s=>/\.(json|ya?ml|toml|ini|cfg)$/i.test(s.file)))continue;
          kind=a.value===b.value?'same-value':'different-values';
        }else continue;
        connect(a.file,b.file,kind,{file:b.file,line:b.line},a.line);
      }
    }
  }
}
function numberOrFlag(value) {
  return /^(true|false|null)$/.test(value)?JSON.parse(value):Number(value);
}
module.exports={signals};
