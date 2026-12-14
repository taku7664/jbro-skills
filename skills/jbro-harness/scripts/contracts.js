'use strict';

const {read}=require('./files');
const {validatePolicy}=require('./evidence');
const {key,assert}=require('./design');
const contractFile='.jbro-harness/expectations.json';

// Contracts are authored independently of the route being checked.
function contracts(root,reader=read) {
  const raw=reader(root,contractFile);
  if(raw===null)return [];
  const cases=JSON.parse(raw);
  assert(Array.isArray(cases)&&cases.every(t=>t && typeof t.request==='string' && t.expect &&
    typeof t.expect.stop==='string' && ['include','exclude','sequence'].every(k=>Array.isArray(t.expect[k]))),
    '독립 검수 사례의 요청·필수·제외·순서·종료점 확인 필요');
  for(const t of cases){
    const e=t.expect;
    assert(t.request.trim()&&e.stop.trim()&&e.sequence.length&&['include','exclude','sequence'].every(k=>
      e[k].every(id=>typeof id==='string'&&id.trim())&&new Set(e[k]).size===e[k].length)&&
      !e.include.some(id=>e.exclude.includes(id)),'독립 검수 ID 중복·충돌 또는 빈 기준');
    validatePolicy(e);
  }
  return cases;
}
function boundaries(request,stages,modules) {
  const rules=[
    [/메시지\s*만|commit message only/i,/^(?:commit|push|publish)$|커밋 실행|커밋 수행|푸시 실행/i],
    [/초안\s*만|draft only/i,/^(?:publish|post|push)$|게시 실행|PR 게시/i],
    [/(?:검사|검수)\s*만|inspect only/i,/^(?:create|repair|apply|save|candidate)$|후보 제작|원본 반영/i]
  ];
  return stages.filter(({id})=>rules.some(([limit,action])=>limit.test(request) &&
    (action.test(id)||action.test(modules.get(id).title)))).map(s=>s.id);
}
function readingCost(stages,auto) {
  const seen=new Set(auto.keys());
  let lines=0,chars=0,repeated=0;
  const perStage=stages.map(stage=>{
    let added=0,addedChars=0,again=0;
    for(const doc of stage.documents) {
      if(seen.has(doc.file))again+=doc.lines;
      else {added+=doc.lines;addedChars+=doc.chars;seen.add(doc.file);}
    }
    lines+=added;chars+=addedChars;repeated+=again;
    return {id:stage.id,addedLines:added,addedChars,reusedLines:again,files:stage.documents.length};
  });
  return {perStage,lines,chars,repeated,estimate:true};
}
module.exports={contractFile,contracts,boundaries,readingCost};
