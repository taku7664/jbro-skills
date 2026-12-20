'use strict';
const {assert}=require('./design');
const modes=['finish','pr-now','pr-open','commit','question'];
const text=v=>typeof v==='string'&&!!v.trim()&&v.length<500;

function timingFor(policy){
  const timing=policy.timing??(policy.intent==='question'?'question':'finish');
  assert(modes.includes(timing),'검사 시점 확인 필요');
  const remote=timing==='pr-now'||timing==='pr-open';
  const none=timing==='question'||timing==='commit'||policy.intent==='question';
  const required=policy.required.map(r=>r?.environment==='portable'?{...r,environment:remote?'ci':'pc'}:r);
  return {timing,remote,none,required};
}

function checkRange(policy,context,files,calls,add){
  const {remote,none,required}=context;
  if(none&&(required.length||calls.length||policy.lanes.some(l=>l.commands.length)))add('no-tests-at-this-event');
  if(!remote&&required.some(r=>r.environment==='ci'))add('ci-without-pr');
  const selected=new Set(calls.map(c=>c.file));
  const known=[...files].filter(f=>/(?:^|\/)(?:test_[^/]+\.py|[^/]+_test\.(?:py|go)|[^/]+\.(?:test|spec)\.[cm]?[jt]sx?)$/i.test(f));
  const all=known.length>1&&known.every(f=>selected.has(f));
  const broad=policy.scope==='full'||all||calls.some(c=>c.wide);
  if(broad){
    if(policy.intent!=='acceptance'||!text(policy.wholeSuite?.reason)||!text(policy.wholeSuite?.approval))
      add('whole-suite-review-required');
  }
  return broad?'full':'targeted';
}

function split(context,calls){
  const schedule=[],deferred=[],followUp=[];
  for(const c of calls){
    if(c.environment==='ci')deferred.push(c);
    else if(context.timing==='pr-open')followUp.push(c);
    else if(!context.none)schedule.push(c);
  }
  return {schedule,deferred,followUp};
}
module.exports={timingFor,checkRange,split};
