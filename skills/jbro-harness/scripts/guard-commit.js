'use strict';
// This function is serialized into the local Git hook. Do not load code from the checkout.
function scanIndex(config,invoke) {
  const {spawnSync}=require('node:child_process'),fs=require('node:fs');
  const {createHash}=require('node:crypto');
  const sha=b=>createHash('sha256').update(b).digest('hex');
  const limit=8*1024*1024;
  const run=invoke||((args,opts)=>spawnSync('git',['--no-replace-objects','-c','core.fsmonitor=false',...args],opts));
  function git(args,maxBuffer){
    const r=run(args,{windowsHide:true,timeout:15000,maxBuffer,stdio:['ignore','pipe','ignore'],
      env:{...process.env,GIT_NO_LAZY_FETCH:'1',GIT_OPTIONAL_LOCKS:'0'}});
    if(r.error||r.status!==0||!Buffer.isBuffer(r.stdout))
      throw Error(r.error?.code==='ETIMEDOUT'?'timeout':'git-unavailable');
    return r.stdout;
  }
  let current;
  try {
    // A future linked worktree shares hooks but must never inherit this policy.
    if(config.rootHash&&sha(fs.realpathSync(process.cwd()))!==config.rootHash){
      if(sha(fs.realpathSync('.git'))===config.gitHash)throw Error('moved-root');
      if(fs.lstatSync('.git').isFile())return {code:0,scope:'other-worktree'};
      throw Error('root-mismatch');
    }
    const patterns={
      private:/-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/,
      token:/(?:\b(?:gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_[a-zA-Z0-9_]{35,}|sk-(?:proj-|ant-)?[a-zA-Z0-9_-]{20,}|AKIA[A-Z0-9]{16}|AIza[\w-]{35}|xox[baprs]-[\w-]{16,})|Bearer\s+[\w.-]{20,})/i,
      assignment:/(?:^|[\s"'_.-])(?:api[_-]?key|access[_-]?token|auth[_-]?token|token|client[_-]?secret|secret[_-]?key|password|passwd|secret)["']?\s*[:=]\s*["']?(?![$<{]|process\.env\b|os\.environ\b|REDACTED\b)[\w.+/=~-]{8,}/im
    };
    if(!config.detectors?.length||!config.detectors.every(k=>Object.hasOwn(patterns,k)))throw Error('detector-unavailable');
    const raw=git(['diff','--cached','--raw','-z','--no-abbrev','--no-renames','--no-ext-diff','--no-textconv','--'],16*1024*1024);
    const parts=raw.toString('latin1').split('\0');
    if(parts.pop()!==''||parts.length%2)throw Error('truncated-index');
    let checked=0;
    for(let i=0;i<parts.length;i+=2){
      const m=/^:\d{6} (\d{6}) [a-f0-9]{40,64} ([a-f0-9]{40,64}) ([ADMT])$/.exec(parts[i]);
      if(!m||!parts[i+1])throw Error('index-entry');
      if(m[3]==='D')continue;
      current=sha(Buffer.from(parts[i+1],'latin1')).slice(0,16);
      if(!/^(100644|100755|120000)$/.test(m[1]))throw Error('unsupported-mode');
      const size=Number(git(['cat-file','-s',m[2]],128).toString('ascii').trim());
      if(!Number.isSafeInteger(size)||size<0||size>limit)throw Error('size-limit');
      const blob=git(['cat-file','blob',m[2]],limit+1024);
      const oid=createHash(m[2].length===40?'sha1':'sha256').update('blob '+blob.length+'\0').update(blob).digest('hex');
      if(blob.length!==size||oid!==m[2])throw Error('truncated-blob');
      const text=blob.toString('utf8');
      if(text.includes('\0')||!Buffer.from(text).equals(blob))throw Error('unsupported-encoding');
      for(const id of config.detectors)if(patterns[id].test(text))
        return {code:1,reason:id,pathHash:current};
      checked++;
    }
    return {code:0,checked};
  }catch(e){
    const known=['timeout','git-unavailable','moved-root','root-mismatch','detector-unavailable','truncated-index',
      'index-entry','unsupported-mode','size-limit','truncated-blob','unsupported-encoding'];
    return {code:2,reason:known.includes(e.message)?e.message:'scanner-error',pathHash:current};
  }
}

function hook(root,detectors){
  const {hash}=require('./files'),path=require('node:path');
  const binary=process.execPath.replaceAll('\\','/').replaceAll("'","'\\''");
  const config={rootHash:hash(root),gitHash:hash(path.join(root,'.git')),detectors};
  return `#!/bin/sh
# jbro-harness managed index scan
unset NODE_OPTIONS NODE_PATH
exec '${binary}' - <<'JBRO_INDEX_SCAN'
'use strict';
const result=(${scanIndex.toString()})(${JSON.stringify(config)});
if(result.code)console.error('jbro-harness',result.reason,result.pathHash||'');
process.exitCode=result.code;
JBRO_INDEX_SCAN
`;
}
module.exports={scanIndex,hook};
