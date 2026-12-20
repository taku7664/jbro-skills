'use strict';
const crypto=require('node:crypto');
const {assert}=require('./design');
const {safePart}=require('./files');
const name=s=>typeof s==='string'&&/^[A-Za-z0-9_.-]{1,96}$/.test(s);

function checkPolicy(rule){
  assert(name(rule.status)&&typeof rule.branch==='string'&&/^[a-zA-Z0-9_./-]+$/.test(rule.branch)&&
    Array.isArray(rule.required)&&rule.required.length,'병합 대상·필수 상태와 독립 검사 목록 필요');
  const seen=new Set(),ids=new Set();
  for(const r of rule.required){
    assert(r&&Object.keys(r).every(k=>['id','environment','issuer','publicKey','inputs','tool'].includes(k))&&
      [r.id,r.environment,r.issuer].every(name)&&Array.isArray(r.inputs)&&r.inputs.length&&
      [r.tool,...r.inputs].every(f=>typeof f==='string'&&f.split('/').every(safePart)),'검사 ID·담당 환경·발행자·입력 확인 필요');
    const key=r.environment+'/'+r.id;
    assert(!seen.has(key),'동일 환경의 중복 검사');
    assert(!ids.has(r.id),'같은 검사는 한 환경만 담당합니다.');
    ids.add(r.id);seen.add(key);
    try{
      assert(typeof r.publicKey==='string'&&r.publicKey.length<512&&
        /^-----BEGIN PUBLIC KEY-----\r?\n[A-Za-z0-9+/=]+\r?\n-----END PUBLIC KEY-----\r?\n?$/.test(r.publicKey)&&
        crypto.createPublicKey(r.publicKey).asymmetricKeyType==='ed25519','key');
    }catch{throw Error('발행자 Ed25519 공개키 확인 필요');}
  }
}

// The trusted job supplies the actual PR head separately. Read only Git object IDs at that head.
function aggregate(policy,revision,records,root,prepare=false){
  const crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
  const hash=s=>crypto.createHash('sha256').update(JSON.stringify(s)).digest('hex');
  const issues=[],requested=[],accepted=[];
  const fail=reason=>({status:'failed',issues:[{reason}],executed:false,server:'unverified'});
  if(!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(revision)||!Array.isArray(records))return fail('invalid-pr-input');
  const object=key=>execFileSync('git',['--no-replace-objects','rev-parse','--verify',key],{
    cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:10000,windowsHide:true,
    env:{...process.env,GIT_NO_LAZY_FETCH:'1'}}).trim();
  const expected=new Map();
  try{
    if(object(revision+'^{commit}')!==revision)return fail('unknown-pr-head');
    for(const c of policy.required){
      const key=c.environment+'/'+c.id;
      const inputs=hash([c.tool,...c.inputs].map(f=>[f,object(revision+':'+f)]));
      const fields=[hash(policy),key,c.issuer,revision,inputs];
      expected.set(key,{c,fields});
      requested.push({id:c.id,environment:c.environment,issuer:c.issuer,revision,inputs,policy:fields[0]});
    }
  }catch{return fail('missing-pr-input');}
  if(prepare===true)return {status:'planned',requested,executed:false,server:'unverified'};
  const seen=new Set();
  for(const r of records){
    const key=r?.environment+'/'+r?.id;
    const row=expected.get(key);
    if(!row||r.id!==row.c.id||r.environment!==row.c.environment){issues.push({reason:'unexpected-result'});continue;}
    if(seen.has(key)){issues.push({key,reason:'duplicate-result'});continue;}
    seen.add(key);
    const {c,fields}=row;
    if(r.issuer!==c.issuer){issues.push({key,reason:'unknown-issuer'});continue;}
    if(r.revision!==revision||r.inputs!==fields[4]||r.policy!==fields[0]){issues.push({key,reason:'stale-result'});continue;}
    if(r.status!=='passed'){issues.push({key,reason:'required-not-passed'});continue;}
    let verified=false;
    try{
      verified=/^[a-f0-9]{64}$/.test(r.proof)&&typeof r.signature==='string'&&crypto.verify(null,
        Buffer.from(JSON.stringify([...fields,r.status,r.proof])),c.publicKey,Buffer.from(r.signature,'base64'));
    }catch{ /* reject malformed evidence */ }
    if(!verified)issues.push({key,reason:'invalid-signature'});
    else accepted.push(key);
  }
  for(const key of expected.keys())if(!seen.has(key))issues.push({key,reason:'missing-result'});
  if(prepare==='pending'&&issues.every(i=>i.reason==='missing-result'))
    return {status:'planned',accepted,requested:requested.filter(x=>!seen.has(x.environment+'/'+x.id)),executed:false,server:'unverified'};
  return {status:issues.length?'failed':'verified',issues,accepted,revision,server:'unverified',executed:false};
}

function runtime(rule){
  const policy=JSON.stringify({branch:rule.branch,status:rule.status,required:rule.required});
  return "'use strict';\nconst aggregate="+aggregate.toString()+";\n"+
    "const policy="+policy+";\n"+
    "try{const mode=process.argv[3];if(mode&&!['--plan','--pending'].includes(mode))throw Error();\n"+
    "const r=aggregate(policy,process.argv[2],mode==='--plan'?[]:JSON.parse(require('node:fs').readFileSync(0,'utf8')),process.cwd(),mode==='--pending'?'pending':mode==='--plan');\n"+
    "console.log(JSON.stringify(r));if(r.status==='failed')process.exitCode=1;\n"+
    "}catch{console.error('invalid check evidence');process.exitCode=2;}\n";
}
module.exports={runtime,aggregate,checkPolicy};
