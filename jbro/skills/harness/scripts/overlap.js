'use strict';
const {planTests}=require('./test-scope');
const {entry}=require('./reading');

// A written command can be an example or conditional. Static matches never authorize execution.
function testOverlap(data,scope){
  const mentions=[],unknown=[],matches=[],byKey=new Map();
  let limited=false;
  const index={fileIndex:new Map(data.facts.map(f=>[f.path,f])),sources:data.sources};
  function locate(file,line,environment,command){
    if(mentions.length>=200){limited=true;return;}
    const site={file,line,environment};
    mentions.push(site);
    const checks=[];
    if(!command.trim()||command.length>490){unknown.push(site);return;}
    const result=planTests(index,{intent:'question',revision:'discovery',required:[],
      lanes:[{environment,commands:[command]}]},row=>checks.push(row));
    if(result.issues.length)unknown.push(site);
    for(const {key,file:target,via} of checks){
      const other=byKey.get(key);
      if(!other){byKey.set(key,{...site,via});continue;}
      if(other.environment===environment)continue;
      if(matches.length>=500){limited=true;return;}
      matches.push({target,local:other,ci:{...site,via}});
    }
  }
  for(const {file} of scope.documents){
    if(!entry.test(file)&&!/(^|\/)(CONTRIBUTING|README|.*check.*|.*test.*|.*publish.*|.*draft.*)\.md$/i.test(file)&&
      !scope.actions.some(x=>x.file===file))continue;
    for(const [i,line] of data.texts.get(file).split('\n').entries()){
      for(const hit of line.matchAll(/\x60((?:node|npm|python3?|bash|sh|pwsh)\s+[^\x60\n]+)\x60/g))
        locate(file,i+1,'local',hit[1]);
    }
  }
  for(const [file,body] of data.sources){
    if(!/^\.github\/workflows\/.*\.ya?ml$/i.test(file))continue;
    const dynamic=/^\s*(?:-\s*)?working-directory:/m.test(body);
    for(const [i,line] of body.split('\n').entries()){
      const run=line.match(/^\s*(?:-\s*)?run:\s*(.*)$/);
      if(run)locate(file,i+1,'ci',dynamic?'?':run[1].trim().replace(/^(['"])(.*)\1$/,'$2')||'?');
    }
  }
  return {mentions,unknown,matches,limited};
}
module.exports={testOverlap};
