'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {workspace,input,decision}=require('./guard-lab');
const auto=(host,checks,options={})=>({id:host,kind:'agent',source:decision,host,automation:{checks,...options}});
const unit={id:'unit',file:'unit.test.cjs',inputs:['src'],environment:'pc'};
const other={id:'other',file:'other.test.cjs',inputs:['styles'],environment:'pc'};
const marker="const fs=require('node:fs');require('node:test')('fixture',()=>{fs.appendFileSync('ran','u');if(fs.readFileSync('src/a','utf8')==='bad')throw Error('fixture');});";
function fixture(t,extra={}){
  const box=workspace(t,{'src/a':'start','styles':'before','unit.test.cjs':marker,
    'other.test.cjs':"require('node:test')('fixture',()=>require('node:fs').appendFileSync('ran','o'));",...extra});
  const read=f=>fs.existsSync(path.join(box.root,f))?fs.readFileSync(path.join(box.root,f),'utf8'):'';
  function host(h='codex',id=h){
    const cfg=JSON.parse(read(h==='codex'?'.codex/hooks.json':'.claude/settings.json'));
    function fire(event,tool,data){
      const commands=cfg.hooks[event].flatMap(x=>x.hooks);
      a.equal(commands.length,1);
      const msg={tool_name:tool,hook_event_name:event,cwd:box.root,session_id:id,tool_input:data};
      const r=box.spawn(commands[0].command,[],{input:JSON.stringify(msg),shell:true});
      a.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);
    }
    function action(fn,tool='Edit',data={file_path:'src/a'}){
      const pre=fire('PreToolUse',tool,data);
      if(pre.hookSpecificOutput)return pre.hookSpecificOutput.permissionDecision;
      fn();a.deepEqual(fire('PostToolUse',tool,data),{});return 'allow';
    }
    return {action,stop:()=>fire('Stop'),edit:(s,f='src/a')=>action(()=>box.write(f,s),'Edit',{file_path:f}),
      shell:command=>action(()=>{},'Bash',{command})};
  }
  return {...box,host,read,ran:()=>read('ran'),cache:()=>JSON.parse(read('.jbro-harness/guard/runtime/automatic.json')).data};
}
test('automatic local selection, overlapping hosts, failed input, recovery, reuse, no test on a commit or question',t=>{
  const b=fixture(t),policy=input(auto('codex',[unit]),auto('claude',[unit]));
  const app=b.install(policy),x=b.host(),y=b.host('claude');
  a.deepEqual(x.stop(),{});a.equal(x.shell('git commit -m "test"'),'allow');a.deepEqual(x.stop(),{});
  x.edit('unrelated','styles');x.stop();a.equal(b.ran(),'');
  x.edit('first');y.edit('second');
  a.deepEqual(b.cache().sessions[Object.keys(b.cache().sessions)[0]].pending,['unit']);
  a.equal(b.ran(),'');
  a.match(x.stop().systemMessage,/passed/);y.stop();a.equal(b.ran(),'u');
  a.deepEqual(x.stop(),{});
  x.edit('bad');a.equal(x.stop().decision,'block');a.deepEqual(x.stop(),{});a.equal(b.ran(),'uu');
  y.edit('fixed');a.match(y.stop().systemMessage,/passed/);a.equal(b.ran(),'uuu');
  x.edit('second');x.stop();a.equal(b.ran(),'uuu');
  a.deepEqual(b.install(policy).changed,[]);
  b.restore(app);a.equal(fs.existsSync(path.join(b.root,'.jbro-harness')),false);
});
test('automatic shell controls, pinned executable, no hidden full suite or extra registration',t=>{
  const b=fixture(t);
  const policy=input(auto('claude',[unit,other]));
  const app=b.install(policy),x=b.host('claude');
  for(const cmd of ['node --test','npm run all','npm test','node unit.test.cjs','cd sub && pnpm run check','python -m pytest','dotnet test'])
    a.equal(x.shell(cmd),'deny',cmd);
  a.equal(x.shell('node --version'),'allow');
  a.equal(x.shell('Get-Content unit.test.cjs'),'allow');
  x.edit('one');x.edit('also','styles');a.match(x.stop().reason,/whole-suite-held/);a.equal(b.ran(),'');
  x.edit('two');a.match(x.stop().systemMessage,/passed/);a.equal(b.ran(),'u');
  x.edit("require('node:fs').appendFileSync('ran','unsafe')",'unit.test.cjs');
  a.match(x.stop().reason,/changed/);a.equal(b.ran(),'u');
  b.write('unit.test.cjs',marker);b.restore(app);
  const strict=b.install(input(auto('claude',[unit],{shell:'restricted'})));
  const h=b.host('claude');a.equal(h.shell('invoke-indirect-runner'),'deny');a.equal(h.shell('git status'),'allow');
  h.stop();b.restore(strict);
});
test('automatic safety rejects unknown executables, duplicate IDs, cross-host policy drift and unapproved suite definitions',t=>{
  const b=fixture(t),before=b.snapshot();
  for(const checks of [[unit,unit],[{...unit,file:'../unit.test.cjs'}],[{...unit,command:'npm test'}],
    [{...unit,file:'*.test.cjs'}],[{...unit,inputs:['.git']}],[{...unit,environment:'ci'}],[{...unit,file:'missing.test.js'}]])
    a.equal(b.plan(input(auto('codex',checks))).status,'failed');
  a.equal(b.plan(input(auto('codex',[unit]),auto('claude',[other]))).status,'failed');
  a.deepEqual(b.snapshot(),before);
  const app=b.install(input(auto('codex',[unit])));
  a.equal(b.plan(input(auto('claude',[other]))).status,'failed');
  a.equal(b.read('.claude/settings.json'),'');
  const h=b.host();h.edit('new');a.throws(()=>b.restore(app),/미종료/);h.stop();b.restore(app);
});
test('session exit code rejects a changed file without events, and never retries a failed test',t=>{
  const b=fixture(t);
  const app=b.install(input(auto('codex',[unit])));
  const h=b.host();
  // Use an isolated CLI double. It can change a file but never emits a hook event.
  const fake=path.join(b.proof,'codex.exe');
  fs.writeFileSync(fake,'fixture');
  const shim=path.join(b.proof,'host.cjs');
  fs.writeFileSync(shim,`const cp=require('node:child_process'),fs=require('node:fs');
    cp.spawnSync=(file,args)=>{
      if(args.length)fs.writeFileSync('src/a',args[0]);
      return {status:0};
    };`);
  function supervised(...args){
    return b.spawn(process.execPath,['--require',shim,'.jbro-harness/guard/codex.cjs','--session',fake,...args]);
  }
  a.equal(supervised().status,0);a.equal(supervised('missing').status,1);a.equal(b.ran(),'');
  h.edit('bad');a.equal(h.stop().decision,'block');a.equal(b.ran(),'u');
  b.write('src/a','baseline');a.equal(supervised('bad').status,1);a.equal(b.ran(),'u');
  h.edit('passed');h.stop();b.write('src/a','baseline');
  a.equal(supervised('passed').status,0);a.equal(b.ran(),'uu');
  a.equal(supervised('drift').status,1);a.equal(b.ran(),'uu');
  b.restore(app);
});
test('an existing review and a separate probe installation restore independently, unsupported outcomes stay unverified',t=>{
  const b=fixture(t,{'scoped.probe.cjs':"const fs=require('node:fs');fs.appendFileSync('ran','p');console.log(JSON.stringify({id:'probe',status:fs.readFileSync('styles','utf8')}));"});
  const first=b.install(input({kind:'agent',host:'codex',id:'notice',review:['styles'],source:decision}));
  const second=b.install(input(auto('claude',[{id:'probe',inputs:['styles'],environment:'pc',runner:'probe',file:'scoped.probe.cjs'}])));
  const h=b.host('claude');
  h.edit('skipped','styles');a.match(h.stop().reason,/unproven/);
  h.edit('passed','styles');a.match(h.stop().systemMessage,/passed/);
  a.equal(b.ran(),'pp');
  a.throws(()=>b.restore(first),/후속 연결/);
  b.restore(second);a.equal(b.read('.jbro-harness/guard/runtime/automatic.json'),'');
  b.restore(first);a.ok(!fs.existsSync(path.join(b.root,'.jbro-harness')));
});
test('automatic PR handoff uses current head, observes skips and resumes once on cancellation without a new edit',t=>{
  const b=fixture(t),repo='fixture/sample';
  b.init();b.git('remote','add','origin','https://github.com/'+repo+'.git');
  b.git('add','src','unit.test.cjs');b.git('commit','-qm','initial');
  const branch=b.git('branch','--show-current');
  const github={repository:repo,base:'release'},remote={...unit,environment:'portable',status:'Linux unit',appId:93};
  const app=b.install(input(auto('codex',[remote],{github})));
  // Replace just the external GitHub response in the event process. Git and generated hooks remain real.
  const fake=path.join(b.proof,'transport.cjs');
  fs.writeFileSync(fake,`const cp=require('node:child_process'),saved=cp.execFileSync;
    cp.execFileSync=(exe,args,opts)=>{
      if(exe!=='gh')return saved(exe,args,opts);
      const state=process.env.FIXTURE,head=process.env.REV;
      if(state==='unavailable')throw Error();
      const repo={full_name:'fixture/sample'};
      if(args.at(-1).includes('/pulls?'))return JSON.stringify(state==='closed'?[]:[{state:'open',
        head:{repo,ref:process.env.BRANCH,sha:head},base:{repo,ref:'release'}}]);
      return JSON.stringify({total_count:1,check_runs:[{head_sha:head,name:'Linux unit',app:{id:state==='wrong'?94:93},status:'completed',conclusion:state}]});
    };`);
  b.env.NODE_OPTIONS='--require "'+fake.replaceAll('\\','/')+'"';b.env.BRANCH=branch;
  const x=b.host();
  x.edit('pr');b.git('add','src');b.git('commit','-qm','pr');b.env.REV=b.git('rev-parse','HEAD');
  b.env.FIXTURE='skipped';a.match(x.stop().reason,/ci-unsuccessful/);a.equal(b.ran(),'');
  b.env.FIXTURE='wrong';x.shell('gh pr view');a.match(x.stop().reason,/ci-unconfirmed/);
  b.env.FIXTURE='unavailable';x.shell('gh pr view');a.match(x.stop().reason,/pr-unknown/);a.equal(b.ran(),'');
  b.env.FIXTURE='success';x.shell('gh pr view');a.match(x.stop().systemMessage,/ci-observed/);a.equal(b.ran(),'');
  b.env.FIXTURE='closed';x.shell('gh pr close');a.match(x.stop().systemMessage,/ci-observed/);a.equal(b.ran(),'');
  x.edit('pr2');b.git('add','src');b.git('commit','-qm','pr2');b.env.REV=b.git('rev-parse','HEAD');
  b.env.FIXTURE='skipped';a.match(x.stop().reason,/ci-unsuccessful/);
  b.env.FIXTURE='closed';x.shell('gh pr close');a.match(x.stop().systemMessage,/passed/);
  a.equal(b.ran(),'u');a.deepEqual(x.stop(),{});
  b.env.FIXTURE='success';x.edit('uncommitted');a.match(x.stop().systemMessage,/passed/);a.equal(b.ran(),'uu');
  delete b.env.NODE_OPTIONS;b.restore(app);
});
