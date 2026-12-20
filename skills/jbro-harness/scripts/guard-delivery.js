'use strict';
// Only an opted-in project queries GitHub. Ambiguous transport never triggers a fallback duplicate.
function delivery(root,config){
  if(!config.github)return {timing:'finish'};
  const {repository,base}=config.github;
  const {execFileSync}=require('node:child_process');
  const env={...process.env,GH_PROMPT_DISABLED:'1',GH_NO_UPDATE_NOTIFIER:'1',GIT_OPTIONAL_LOCKS:'0',GIT_NO_LAZY_FETCH:'1'};
  const call=(exe,args)=>execFileSync(exe,args,{cwd:root,env,timeout:3500,windowsHide:true,
    encoding:'utf8',maxBuffer:1048576,stdio:['ignore','pipe','ignore']}).trim();
  const git=(...args)=>call('git',['--no-replace-objects','-c','core.fsmonitor=false',...args]);
  const api=url=>JSON.parse(call('gh',['api','--hostname','github.com','repos/'+repository+'/'+url]));
  try{
    const origin=git('remote','get-url','origin').replace(/\.git$/,'');
    if(!['https://github.com/','git@github.com:','ssh://git@github.com/'].some(s=>origin===s+repository))
      throw Error();
    const branch=git('symbolic-ref','--short','HEAD');
    const head=git('rev-parse','--verify','HEAD');
    if(!/^[a-f0-9]{40,64}$/.test(head))throw Error();
    const list=api('pulls?state=open&base='+encodeURIComponent(base)+'&head='+encodeURIComponent(repository.split('/')[0]+':'+branch));
    if(!Array.isArray(list))throw Error();
    if(!list.length)return {timing:'finish',head};
    const pr=list.find(x=>x.state==='open'&&x.head?.repo?.full_name===repository&&x.head.ref===branch&&
      x.base?.ref===base&&x.base?.repo?.full_name===repository);
    if(!pr)throw Error();
    if(pr.head.sha!==head)return {timing:'finish',head};
    const result=api('commits/'+head+'/check-runs?per_page=100');
    if(!Array.isArray(result.check_runs)||result.total_count!==result.check_runs.length)throw Error();
    return {timing:'pr-open',head,checks:result.check_runs};
  }catch{return {timing:'unknown'};}
}
module.exports={delivery};
