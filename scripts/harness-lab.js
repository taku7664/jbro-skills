'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createHash}=require('node:crypto');
const {run}=require('../skills/jbro-harness/scripts/project');
const sha=s=>createHash('sha256').update(s).digest('hex');
function lab(t,files={}){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'audit-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const root=path.join(dir,'repo'),proof=path.join(dir,'records');
  fs.mkdirSync(root);fs.mkdirSync(proof);
  function write(file,text,base=root){
    fs.mkdirSync(path.dirname(path.join(base,file)),{recursive:true});
    fs.writeFileSync(path.join(base,file),text);
  }
  for(const [file,text] of Object.entries(files))write(file,text);
  const snapshot=()=>Object.fromEntries(fs.readdirSync(root,{recursive:true}).sort().map(file=>{
    const name=path.join(root,file);
    return [file,fs.statSync(name).isFile()?sha(fs.readFileSync(name)):null];
  }));
  return {root,proof,write,snapshot,call:(cmd,data={},...args)=>run([cmd,root,...args],data)};
}
module.exports={lab,sha};
