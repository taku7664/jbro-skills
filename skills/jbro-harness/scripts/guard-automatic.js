'use strict';
const {assert}=require('./design');
const {read,hash,safePart}=require('./files');
const {split}=require('./test-timing');
const {observe}=require('./guard-observe');
const {delivery}=require('./guard-delivery');
const {execute}=require('./guard-runner');
const {supervise}=require('./guard-session');

function compile(root,config,data){
  const fields=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>keys.includes(k));
  const file=f=>typeof f==='string'&&f.length<300&&f.split('/').every(safePart)&&
    !/^(?:\.jbro-harness\/guard|\.codex|\.claude)(?:\/|$)/i.test(f);
  assert(fields(config,['checks','github','shell'])&&Array.isArray(config.checks)&&config.checks.length>0&&
    config.checks.length<=50&&['restricted','detect'].includes(config.shell??'detect'),'자동 검사 범위·명령 제어 방식 확인 필요');
  const github=config.github;
  if(github!==undefined)assert(fields(github,['repository','base'])&&typeof github.repository==='string'&&
    /^[\w-]+\/[\w.-]+$/.test(github.repository)&&typeof github.base==='string'&&/^[\w./-]+$/.test(github.base),
    'GitHub 대상 저장소와 기준 브랜치 확인 필요');
  const ids=new Set(),files=new Set(),statuses=new Set();
  const checks=config.checks.map(c=>{
    assert(fields(c,['id','inputs','file','environment','status','runner','appId'])&&typeof c.id==='string'&&
      /^[a-z][a-z0-9_-]{0,63}$/.test(c.id)&&!Object.hasOwn(Object.prototype,c.id)&&!ids.has(c.id),'자동 검사 ID 누락·중복');
    ids.add(c.id);
    assert(Array.isArray(c.inputs)&&c.inputs.length>0&&c.inputs.length<=100&&c.inputs.every(file)&&
      new Set(c.inputs).size===c.inputs.length,'관찰할 입력 파일·디렉터리 확인 필요');
    assert(['pc','portable','ci'].includes(c.environment),'PC·공통·CI 담당 확인 필요');
    if(c.environment!=='pc'){
      assert(github&&typeof c.status==='string'&&/^[\w .()/-]{1,100}$/.test(c.status)&&c.status.trim(),'PR과 CI 검사 이름 필요');
      assert(Number.isSafeInteger(c.appId)&&c.appId>0&&!statuses.has(c.status),'신뢰할 발행 앱 ID와 고유한 검사 이름 필요');
      statuses.add(c.status);
    }else assert(c.status===undefined&&c.appId===undefined,'PC 전용은 CI 상태를 지정하지 않습니다.');
    if(c.environment==='ci'){
      assert(c.file===undefined&&c.runner===undefined,'CI 전용은 로컬 실행 금지');
      return c;
    }
    const runner=c.runner??'node-test';
    assert(file(c.file)&&!files.has(c.file.toLowerCase())&&
      (runner==='node-test'&&/\.(?:test|spec)\.[cm]?js$/.test(c.file)||
       runner==='probe'&&/\.probe\.[cm]?js$/.test(c.file)),'승인할 개별 검사 파일 누락·중복 또는 미지원 실행기');
    files.add(c.file.toLowerCase());
    const body=read(root,c.file);
    assert(body?.trim(),'자동 검사 파일 없음');
    return {...c,runner,pin:hash(body)};
  });
  const known=data.facts.filter(f=>/\.(?:test|spec)\.[cm]?js$/i.test(f.path)).map(f=>f.path);
  return {checks,github,shell:config.shell??'detect',known:known.length>1&&known.every(f=>files.has(f.toLowerCase()))?known:[],
    rootHash:hash(root),node:process.version};
}

function source(){
  return [split,delivery,execute,supervise,observe].map(f=>f.toString()).join('\n')+'\n';
}
module.exports={compile,source};
