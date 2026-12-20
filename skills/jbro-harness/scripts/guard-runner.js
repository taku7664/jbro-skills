'use strict';
// No shell, no discovery command and no output bodies in the cache.
function execute(root,c,file,timeout){
  const {spawnSync}=require('node:child_process');
  const env={...process.env};
  for(const k of Object.keys(env))if(/^(?:NODE_OPTIONS|NODE_PATH|NODE_TEST_CONTEXT|NODE_V8_COVERAGE|NODE_COMPILE_CACHE|GIT_.*|GH_.*|.*(?:SECRET|TOKEN|PASSWORD|API_KEY))$/i.test(k))delete env[k];
  const args=c.runner==='probe'?[file]:['--test','--test-reporter=tap',file];
  const r=spawnSync(process.execPath,args,{cwd:root,env,stdio:['ignore','pipe','ignore'],encoding:'utf8',
    windowsHide:true,timeout,maxBuffer:1048576});
  if(r.error||r.status!==0)return r.error?.code==='ETIMEDOUT'?'timeout':'failed';
  if(c.runner==='probe'){
    try{
      const result=JSON.parse(r.stdout);
      return result.id===c.id&&result.status==='passed'?'passed':'unproven';
    }catch{return 'unproven';}
  }
  return /^# pass [1-9]\d*\s*$/m.test(r.stdout)&&['skipped','todo','cancelled','fail'].every(k=>
    new RegExp('^# '+k+' 0\\s*$','m').test(r.stdout))?'passed':'unproven';
}
module.exports={execute};
