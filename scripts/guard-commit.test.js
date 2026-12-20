'use strict';
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict'),{test}=require('node:test');
const {workspace,commit,input}=require('./guard-lab');
const {scanIndex}=require('../skills/jbro-harness/scripts/guard-commit');
const marker='gh'+'p_'+'F'.repeat(36);
const assignment='api_key = "'+'synthetic'.repeat(3)+'"';
const privateHeader='-----BEGIN '+'PRIVATE KEY-----';
function attempts(t){
  const box=workspace(t);
  const {proof,spawn,env,git,write,root}=box;
  box.init();
  write('package.json',JSON.stringify({scripts:{test:'node trap.cjs',pretest:'node trap.cjs',check:'npm test',postcommit:'node trap.cjs'}}));
  write('trap.cjs',"require('node:fs').writeFileSync('unexpected-test','1')");
  const before=box.install(input(commit));
  function head(){return spawn('git',['rev-parse','--verify','HEAD']).stdout.trim();}
  let seq=0;
  function attempt(reason,...extra){
    const prior=head(),trace=path.join(proof,'trace-'+ ++seq);
    const cmd=['commit','-qm','fixture',...extra];
    const r=spawn('git',cmd,{env:{...env,GIT_TRACE2_EVENT:trace}});
    const raw=fs.readFileSync(trace,'utf8');
    const events=raw.trim().split(/\r?\n/).map(s=>JSON.parse(s));
    const log=r.stdout+r.stderr+raw;
    for(const f of [marker,assignment,privateHeader])a.equal(log.includes(f),false,'sensitive output');
    const children=events.filter(e=>e.event==='child_start');
    const hooks=children.filter(e=>e.hook_name==='pre-commit'||e.argv.some(v=>/hooks[\\/]pre-commit$/.test(v)));
    a.equal(hooks.length,extra.includes('--no-verify')?0:1);
    a.equal(children.some(e=>e.argv.some(v=>/(?:^|\s)(?:npm|pytest|jest|vitest|test|check|trap\.cjs)(?:\s|$)/.test(v))),false);
    a.equal(fs.existsSync(path.join(root,'unexpected-test')),false);
    if(reason){
      a.notEqual(r.status,0);a.equal(head(),prior);
      a.ok(r.stderr.includes('jbro-harness '+reason),r.stderr.slice(0,160));
    }else{
      a.equal(r.status,0,r.stderr);a.notEqual(head(),prior);
    }
  }
  return {...box,before,attempt};
}
test('C01 C04 C05 real Git hook sees first and partially staged content only',t=>{
  const {write,git,attempt,restore,before,root}=attempts(t);
  const f='문서 와 공백.txt';
  write(f,'plain');git('add','--',f);write(f,marker);attempt();
  a.equal(git('show','HEAD:'+f),'plain');
  git('add','--',f);write(f,'fixed');attempt('token');
  git('add','--',f);attempt();
  a.equal(git('show','HEAD:'+f),'fixed');
  restore(before);a.equal(fs.existsSync(path.join(root,'.git/hooks/pre-commit')),false);
});
test('C02 C05 first commit, amend, temporary index, rename, deletion and private-key block',t=>{
  const {write,git,attempt}=attempts(t);
  write('first',assignment);git('add','first');attempt('assignment');
  write('first','ok');git('add','first');attempt();
  write('first',assignment);git('add','first');attempt('assignment','--amend');
  write('first','fixed');git('add','first');attempt(null,'--amend');
  git('mv','first','바꾼 이름');attempt();
  write('바꾼 이름',privateHeader+'\nexample\n-----END PRIVATE KEY-----');
  attempt('private','--only','--','바꾼 이름');
  write('바꾼 이름','edited');attempt(null,'--only','--','바꾼 이름');
  git('rm','바꾼 이름');attempt();
});
test('C03 P04 unsupported binary, unavailable scanner, timeout and short input never pass',t=>{
  const {write,git,attempt,root}=attempts(t);
  write('raw.bin',Buffer.from([1,0,3]));git('add','raw.bin');attempt('unsupported-encoding');
  write('raw.bin','ok');git('add','raw.bin');attempt();
  const config={detectors:['token']};
  for(const [invoke,reason] of [
    [()=>({status:null,error:{code:'ETIMEDOUT'}}),'timeout'],
    [()=>({status:null,error:{code:'ENOENT'}}),'git-unavailable'],
    [()=>({status:0,stdout:Buffer.from('short')}),'truncated-index']
  ])a.deepEqual(scanIndex(config,invoke),{code:2,reason,pathHash:undefined});
  a.equal(scanIndex({detectors:['absent']}).reason,'detector-unavailable');
  const hook=path.join(root,'.git/hooks/pre-commit');
  const original=fs.readFileSync(hook,'utf8');
  fs.writeFileSync(hook,original.replace('"token"','"absent"'));
  write('raw.bin','ok again');git('add','raw.bin');attempt('detector-unavailable');
  fs.writeFileSync(hook,original);attempt();
});
test('C06 bypass is observable and never classified as protected',t=>{
  const {write,git,attempt}=attempts(t);
  write('demo',marker);git('add','demo');attempt('token');
  attempt(null,'--no-verify');
  write('demo','safe');git('add','demo');attempt();
});
