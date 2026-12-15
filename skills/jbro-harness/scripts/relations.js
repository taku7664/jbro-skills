'use strict';

const {assert}=require('./design');
const {signals}=require('./signals');

const symmetric=new Set(['different-values','same-value','named-use','open-definition','shared-source']);
const terminal=new Set([...symmetric,'link','mention','literal']);
const rank=['different-values','open-definition','transform','shared-source','write','read','named-use','mention','same-value','literal','link','import','resource','include','build'];
const priority=kind=>rank.indexOf(kind);

// Dependencies and checker observations are separate graphs. A test referencing
// two files is a lead for inspection, never evidence that it compares them.
function discover(facts,sources,texts,links,topology) {
  const limits={lines:0,symbols:0,common:0,unscoped:0,fanout:0,edges:0,observations:0,notes:0};
  const checks=new Set(facts.filter(f=>f.kind==='check'&&!/\.(?:json|csv|toml|ini|cfg|tsv)$/i.test(f.path)).map(f=>f.path));
  let observationCount=0;
  const observed=new Map(),pairs=new Map(),notes=[],involved=new Set(),neighbors=new Set();
  const known=file=>sources.has(file)||texts.has(file);
  const flows=new Map();
  for(const flow of topology.workflows){
    for(const step of flow.steps){
      if(step.status!=='linked'||!checks.has(step.to))continue;
      if(!flows.has(step.to))flows.set(step.to,[]);
      flows.get(step.to).push({file:flow.entry,line:flow.line,status:flow.status});
    }
  }
  function note(kind,at){
    if(notes.length<10000)notes.push({kind,...at,...(checks.has(at.file)?{checker:true,workflow:flows.get(at.file)?.[0]}:{})});
    else limits.notes++;
  }
  function connect(from,to,kind,at,otherLine,source){
    if(from===to||!known(from)||!known(to))return;
    if(checks.has(to)||checks.has(from)){
      if(checks.has(from)&&checks.has(to))return;
      const check=checks.has(from)?from:to,subject=check===from?to:from;
      // A document pointing to a test is not the test reading the document.
      if(at.file===check&&!symmetric.has(kind)&&kind!=='write'){
        if(observed.get(subject)?.has(check))return;
        if(observationCount>=50000){limits.observations++;return;}
        observationCount++;
        if(!observed.has(subject))observed.set(subject,new Map());
        observed.get(subject).set(check,at.line);
      }
      return;
    }
    const adjacent=[from,to].sort().join('\0');
    if((kind==='different-values'||kind==='same-value')&&!texts.has(from)&&!texts.has(to)&&!neighbors.has(adjacent)){
      limits.unscoped++;return;
    }
    if(!symmetric.has(kind))neighbors.add(adjacent);
    const key=[from,to,kind,at.line,otherLine,source].join('\0');
    if(pairs.size>=50000){limits.edges++;return;}
    pairs.set(key,{from,to,kind,at,...(otherLine?{otherLine}:{}),...(source?{source}:{})});
    involved.add(from);involved.add(to);
  }
  for(const e of topology.edges){
    if(e.status==='linked'&&!['script','execute'].includes(e.kind))
      connect(e.to,e.from,e.kind,{file:e.from,line:e.line});
  }
  for(const e of links)connect(e.to,e.from,'link',{file:e.from,line:e.line});
  signals(sources,texts,connect,note,limits);

  // A producer's inputs and outputs may be individually checked yet never
  // compared. Derive that obligation independently of the existing checks.
  const inputs=new Map(),descriptions=new Map();
  for(const e of pairs.values()){
    if(['link','mention'].includes(e.kind)&&!texts.has(e.from)){
      if(!descriptions.has(e.from))descriptions.set(e.from,new Map());
      descriptions.get(e.from).set(e.to,e.at);
    }
    if(e.kind!=='read')continue;
    if(!inputs.has(e.to))inputs.set(e.to,new Map());
    inputs.get(e.to).set(e.from,e.at);
  }
  for(const [source,docs] of descriptions){
    if(docs.size>8){limits.fanout++;note('shared-source',{file:source});continue;}
    for(const [a,left] of docs)for(const [b,right] of docs)
      if(a<b)connect(a,b,'shared-source',right,left.line,source);
  }
  for(const e of [...pairs.values()]){
    if(e.kind!=='write')continue;
    for(const [file,at] of inputs.get(e.from)||[]){
      if(pairs.size>=50000){limits.edges++;break;}
      connect(file,e.to,'transform',e.at,at.line);
    }
  }
  const isolated=[];
  for(const f of facts){
    if(!known(f.path)||involved.has(f.path))continue;
    if(checks.has(f.path)){
      if(!flows.has(f.path))note('detached-check',{file:f.path});
    }else isolated.push({file:f.path,referencedByCheck:observed.has(f.path)});
  }
  const inspections=[];
  for(const [subject,files] of observed)for(const [checker,line] of files){
    for(const workflow of flows.get(checker)||[undefined]){
      if(inspections.length>=50000){limits.observations++;break;}
      inspections.push({subject,checker,line,workflow});
    }
  }
  const rows=[];
  for(const pair of pairs.values()){
    const left=observed.get(pair.from),right=observed.get(pair.to);
    const sample=map=>{
      if(!map)return;
      const [file,line]=map.entries().next().value;
      return {file,line};
    };
    let evidence;
    if(left&&right){
      const smaller=left.size<right.size?left:right;
      for(const file of smaller.keys()){
        if(!left.has(file)||!right.has(file))continue;
        const workflow=flows.get(file)?.[0];
        evidence={file,lines:[left.get(file),right.get(file)],workflow};
        if(workflow)break;
      }
    }
    const gap=evidence?.workflow?'enforcement-unverified':evidence?'workflow-unseen':
      left&&right?'separate-checks':left||right?'one-sided':'check-unseen';
    rows.push({...pair,gap,evidence:evidence||{from:sample(left),to:sample(right)}});
  }
  rows.sort((a,b)=>priority(a.kind)-priority(b.kind));
  notes.sort((a,b)=>Number(a.kind==='detached-check')-Number(b.kind==='detached-check'));
  return {rows,notes,isolated,limits,inspections};
}

// Traverse dependency edges forward and shared assertions in both directions.
// Keep the predecessor, so a reviewer can reconstruct a route without
// enumerating all paths in cyclic or high fan-out graphs.
function impact(rows,changed) {
  const next=new Map();
  function add(a,b,e){
    if(!next.has(a))next.set(a,[]);
    next.get(a).push({file:b,via:a,kind:e.kind,at:e.at});
  }
  for(const e of rows)if(!terminal.has(e.kind))add(e.from,e.to,e);
  const visited=new Set(changed),queue=[...visited],affected=[];
  for(const file of queue){
    for(const step of next.get(file)||[]){
      if(visited.has(step.file))continue;
      visited.add(step.file);queue.push(step.file);affected.push(step);
    }
  }
  // Never use a coincidentally shared name as a bridge to unrelated subgraphs.
  const strong=new Set(visited);
  const registries=new Set();
  for(const e of rows){
    if(e.kind==='literal'&&strong.has(e.from)&&/\.(json|ya?ml|toml|ini|cfg)$/i.test(e.to))registries.add(e.to);
  }
  for(const e of rows){
    if(!terminal.has(e.kind))continue;
    const [via,file]=strong.has(e.from)?[e.from,e.to]:[e.to,e.from];
    if(strong.has(via)&&(via===e.from||symmetric.has(e.kind))&&!visited.has(file)){
      visited.add(file);affected.push({file,via,kind:e.kind,at:e.at,indirect:true});
    }
  }
  // One additional hop to documents about a registry. Never follow its other
  // data entries, unrelated strings, or the documents' navigation links.
  for(const e of rows){
    if(!registries.has(e.from)||!['mention','link'].includes(e.kind)||visited.has(e.to))continue;
    visited.add(e.to);affected.push({file:e.to,via:e.from,kind:e.kind,at:e.at,indirect:true});
  }
  return {visited,strong,affected,registries};
}

function report(topology,{focus='',offset=0,limit=20,changed=[],kind='',gap=''}={}){
  assert(typeof focus==='string'&&Number.isSafeInteger(offset)&&offset>=0&&Number.isSafeInteger(limit)&&limit>=1&&limit<=100,'범위·시작 위치·출력 수 확인 필요');
  assert(Array.isArray(changed)&&changed.length<=1000&&changed.every(p=>typeof p==='string'&&p.length>0&&p.length<400),'변경 경로 목록 확인 필요');
  assert(!kind||rank.includes(kind),'관계 유형 확인 필요');
  assert(!gap||['enforcement-unverified','workflow-unseen','separate-checks','one-sided','check-unseen'].includes(gap),'검증 공백 유형 확인 필요');
  const {rows,notes,isolated,limits,inspections}=topology.relations;
  const {visited,strong,affected,registries}=impact(rows,changed);
  const connected=new Set(rows.flatMap(r=>[r.from,r.to]));
  const checks=new Set(),subjects=new Set();
  const relevant=inspections.filter(({subject,checker,workflow})=>{
    connected.add(subject);connected.add(checker);
    if(workflow)connected.add(workflow.file);
    const reverse=strong.has(checker)||strong.has(workflow?.file);
    if(changed.length&&!visited.has(subject)&&!reverse)return false;
    if(reverse)subjects.add(subject);
    checks.add(checker);
    if(workflow)checks.add(workflow.file);
    return [subject,checker,workflow?.file].some(f=>f?.startsWith(focus));
  });
  const match=file=>file.startsWith(focus)&&(!changed.length||visited.has(file)||subjects.has(file)||checks.has(file));
  const selected=rows.filter(r=>(!kind||r.kind===kind)&&(!gap||r.gap===gap)&&
    (!changed.length||strong.has(r.from)||strong.has(r.to)||strong.has(r.at.file)||strong.has(r.source)||subjects.has(r.from)||subjects.has(r.to)||
      registries.has(r.from)&&['mention','link'].includes(r.kind))&&
    (match(r.from)||match(r.to)||match(r.at.file)||r.source&&match(r.source)));
  const gaps={},kinds={},noteKinds={};
  const boundaries=notes.filter(r=>match(r.file));
  for(const r of boundaries)noteKinds[r.kind]=(noteKinds[r.kind]||0)+1;
  for(const r of selected){
    gaps[r.gap]=(gaps[r.gap]||0)+1;
    kinds[r.kind]=(kinds[r.kind]||0)+1;
  }
  const result={scope:'static',status:'unverified',limits,
    truncated:topology.truncated||Object.values(limits).some(Boolean),
    excluded:topology.excluded,uncertain:topology.uncertain,
    unmapped:changed.map((f,i)=>connected.has(f)?null:i).filter(i=>i!==null),gaps,kinds,noteKinds,counts:{}};
  for(const [key,items] of Object.entries({candidates:selected,notes:boundaries,inspections:relevant,
    isolated:isolated.filter(r=>match(r.file)),affected:affected.filter(r=>match(r.file))})){
    result.counts[key]=items.length;
    result[key]=items.slice(offset,offset+limit);
  }
  return result;
}
module.exports={discover,report,impact};
