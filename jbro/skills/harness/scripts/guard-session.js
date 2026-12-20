'use strict';
// For automation that needs the native process exit code to reflect a failed or missing Stop check.
function supervise(config,ctx,digest,cache,policy){
  const {child,root,target,sha}=ctx;
  const fs=require('node:fs'),path=require('node:path');
  const [executable,...args]=child.args;
  function fail(reason){console.error('jbro: '+reason);process.exitCode=1;}
  try{
    if(!executable||!path.isAbsolute(executable)||path.basename(executable).toLowerCase().replace(/\.exe$/,'')!==child.host||
      !fs.statSync(executable).isFile()||fs.realpathSync(process.cwd())!==root)
      return fail('check project root and host executable');
    const before=config.checks.map(digest);
    const session=require('node:child_process').spawnSync(executable,args,{cwd:root,stdio:'inherit',shell:false});
    if(session.status!==0){process.exitCode=session.status||1;return;}
    const after=config.checks.map(digest);
    if(after.every((v,i)=>v===before[i]))return;
    const record=JSON.parse(fs.readFileSync(target(cache),'utf8'));
    if(record.version!==1||record.policy!==policy||record.checksum!==sha(JSON.stringify(record.data)))
      return fail('unverified check record');
    for(const [i,c] of config.checks.entries()){
      if(before[i]===after[i])continue;
      const result=record.data.results[c.id];
      if(!result||result.fingerprint!==after[i]||!['passed','ci-observed'].includes(result.status)){
        fail(c.id+' · missing or unsuccessful result');continue;
      }
      if(result.status==='ci-observed'){
        const current=require('node:child_process').execFileSync('git',['rev-parse','--verify','HEAD'],
          {cwd:root,encoding:'utf8',timeout:3000,stdio:['ignore','pipe','ignore']}).trim();
        if(current!==record.data.remote?.[c.id]?.head)fail(c.id+' · revision changed');
      }
    }
  }catch{fail('unverified session');}
}
module.exports={supervise};
