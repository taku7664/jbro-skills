'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {workspace,input,decision}=require('./guard-lab');
function keys(){
  const {privateKey,publicKey}=crypto.generateKeyPairSync('ed25519');
  return {privateKey,publicKey:publicKey.export({type:'spki',format:'pem'})};
}
function fixture(t){
  const b=workspace(t,{'tool.cjs':'// scanner','lib/input':'sample'});
  b.init();b.git('add','.');b.git('commit','-qm','head');
  const head=b.git('rev-parse','HEAD');
  const pc=keys(),ci=keys();
  const required=[['desktop','pc',pc],['common','ci',ci]].map(([id,environment,key])=>({
    id,environment,publicKey:key.publicKey,issuer:environment+'-runner',tool:'tool.cjs',inputs:['lib/input']
  }));
  const rule={id:'integration',kind:'checks',branch:'main',status:'guard',source:decision,required};
  const verify=(records,revision=head,pending=false)=>{
    const cmd=['.jbro-harness/guard/checks.cjs',revision];
    if(!records)cmd.push('--plan');
    if(pending)cmd.push('--pending');
    const r=b.spawn(process.execPath,cmd,{input:JSON.stringify(records||[])});
    a.ok([0,1].includes(r.status),r.stderr);
    const report=JSON.parse(r.stdout);
    a.equal(r.status,report.status==='failed'?1:0);
    return report;
  };
  const sign=r=>{
    const proof=crypto.createHash('sha256').update('independent record for '+r.id).digest('hex');
    const message=[r.policy,r.environment+'/'+r.id,r.issuer,r.revision,r.inputs,'passed',proof];
    const signature=crypto.sign(null,Buffer.from(JSON.stringify(message)),r.environment==='pc'?pc.privateKey:ci.privateKey);
    return {...r,proof,status:'passed',signature:signature.toString('base64')};
  };
  return {b,head,rule,sign,verify};
}
test('I01 I02 I03 I04 PR aggregation requires authentic current results for each owner',t=>{
  const {b,rule,sign,verify,head}=fixture(t);
  const before=b.snapshot();
  a.equal(b.plan({rules:[rule]}).change.length,0);
  a.equal(b.plan(input({...rule,required:[...rule.required,{...rule.required[1],environment:'pc'}]})).status,'failed');
  const proposal=b.plan(input(rule));a.equal(proposal.rows[0].server,'unverified');
  const changed=b.install(input(rule));
  const plan=verify();
  a.deepEqual(plan.requested.map(x=>x.environment+'/'+x.id),['pc/desktop','ci/common']);
  const calls=[];
  function run(owner,receipts){
    return verify(receipts,head,true).requested.filter(r=>r.environment===owner).map(r=>{
      calls.push(owner+'/'+r.id);
      return sign(r);
    });
  }
  const [pc]=run('pc',[]);
  const [ci]=run('ci',[pc]);
  run('pc',[pc,ci]);run('ci',[pc,ci]);
  a.deepEqual(calls,['pc/desktop','ci/common']);
  a.deepEqual(verify([pc],head,true).requested.map(x=>x.id),['common']);
  a.equal(verify([{...pc,status:'skipped'}],head,true).status,'failed');
  a.deepEqual(verify([pc,ci],head,true).requested,[]);
  const normal=verify([pc,ci]);
  a.equal(normal.status,'verified');a.equal(normal.server,'unverified');
  for(const [records,reason] of [
    [[ci],'missing-result'],[[pc,ci,pc],'duplicate-result'],[[pc,{...ci,status:'skipped'}],'required-not-passed'],
    [[{...pc,status:'skipped'},{...ci,status:'skipped'}],'required-not-passed'],[[pc,{...ci,issuer:'other'}],'unknown-issuer'],
    [[pc,{...ci,signature:pc.signature}],'invalid-signature'],[[pc,{...ci,proof:'a'.repeat(64)}],'invalid-signature'],
    [[pc,{...ci,policy:'old'}],'stale-result'],[[pc,{...ci,inputs:'obsolete'}],'stale-result']
  ]){
    const r=verify(records);a.equal(r.status,'failed');a.equal(r.issues[0].reason,reason);
    a.deepEqual(verify([pc,ci]),normal);
  }
  b.write('lib/input','new');
  b.git('add','lib/input');b.git('commit','-qm','new head');
  const revision=b.git('rev-parse','HEAD');
  a.notEqual(revision,head);
  a.equal(verify([pc,ci],revision).issues[0].reason,'stale-result');
  a.equal(verify(verify(null,revision).requested.map(sign),revision).status,'verified');
  b.restore(changed);
  a.equal(fs.existsSync(path.join(b.root,'.jbro-harness')),false);
  a.equal(b.snapshot()['tool.cjs'],before['tool.cjs']);
});
