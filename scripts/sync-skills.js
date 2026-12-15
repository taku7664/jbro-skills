'use strict';

// The Claude plugin must work outside the source repository. Ship a checked copy.
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const src=path.join(root,'skills');
const twinPath=p=>p.replace(/^skills\/jbro-/,'jbro/skills/');
const claudeVersion=(p,s)=>p.endsWith('/SKILL.md') ? s.replace(/^name: jbro-/m,'name: ') : s;
function sync(apply) {
  const changed=[];
  const principles=require('../skills/jbro-harness/scripts/principles');
  const readme=path.join(root,'README.md');
  const current=fs.readFileSync(readme,'utf8');
  const next=principles.render(current,fs.readFileSync(path.join(src,'jbro-harness',principles.source),'utf8'));
  if(next!==current){
    changed.push('README.md');
    if(apply)fs.writeFileSync(readme,next);
  }
  function visit(name) {
    for(const item of fs.readdirSync(path.join(src,name),{withFileTypes:true})) {
      const rel=path.join(name,item.name);
      if(item.isDirectory()) {visit(rel);continue;}
      if(!item.isFile() || !/\.(md|js|json|html)$/.test(rel)) throw Error('배포 대상 확인: '+rel);
      const source='skills/'+rel.split(path.sep).join('/');
      if(!/^skills\/jbro-[a-z0-9-]+\//.test(source)) throw Error('스킬 이름 확인: '+source);
      const file=path.join(root,twinPath(source));
      const data=Buffer.from(claudeVersion(source,fs.readFileSync(path.join(src,rel),'utf8')));
      if(fs.existsSync(file) && fs.readFileSync(file).equals(data)) continue;
      changed.push(rel);
      if(apply) {
        fs.mkdirSync(path.dirname(file),{recursive:true});
        fs.writeFileSync(file,data);
      }
    }
  }
  visit('');
  return changed;
}
if(require.main===module) {
  const apply=process.argv[2]==='--write';
  const changed=sync(apply);
  console.log(JSON.stringify({apply,changed}));
  if(!apply && changed.length) process.exitCode=1;
}
module.exports={sync,twinPath,claudeVersion};
