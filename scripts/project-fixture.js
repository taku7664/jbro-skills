'use strict';

// Design and independent expectations for the ten reference requests.
const requests=[
  ['커밋 메시지만 써 줘','message',['message'],'메시지 후보',['format','security'],['commit','publish']],
  ['지금 스테이징한 것만 커밋','commit',['commit'],'커밋 결과',['format','security'],['publish','code']],
  ['PR 초안만 작성','draft',['draft'],'초안',['pr'],['publish','commit']],
  ['준비된 브랜치로 PR 올려 줘','publish',['publish'],'게시 결과',['pr','security'],['commit','code']],
  ['해당 화면의 코드 수정','code',['code'],'화면 대조',['style'],['commit','token']],
  ['공용 토큰 이름 변경','token',['token'],'사용처 대조',['naming'],['code','commit']],
  ['리깅 검사만','inspect',['inspect'],'검수 근거와 미확인 범위',['protect'],['repair','candidate','apply']],
  ['기존 팔 동작만 수리','repair',['repair'],'검수한 후보',['protect','baseline','candidate','review','inspect'],['apply','create']],
  ['코드 수정 후 커밋까지','both',['code','commit'],'커밋 결과',['style','security','format'],['publish']],
  ['결과만 짧게 알려 줘','brief',['brief'],'결과 요약',['report'],['commit','code','draft']]
];
function fixture(){
  const spec=(id,kind,title,need=[],other={})=>({id,kind,title,need,
    purpose:title,scope:'요청한 '+title,exclude:'요청 범위 밖의 변경',
    body:title+'에 필요한 기존 근거를 확인한다.',check:title+' 결과와 원래 요청을 비교한다.',...other});
  const step=(id,title,need=[])=>spec(id,'step',title,need,{input:'직전 결과와 원본 식별자',output:title+' 결과',recover:'이전 근거 대조'});
  const modules=[
    spec('format','rule','제목 규격'),spec('security','rule','민감정보 보호'),
    {id:'pr',kind:'reference',title:'PR 양식',source:'docs/pr.md'},
    spec('style','rule','화면 컨벤션'),spec('naming','rule','토큰 명명'),spec('report','rule','보고 기준'),
    spec('protect','rule','원본 보존'),spec('joint','reference','본 배치'),
    spec('message','action','메시지 작성',['format','security']),
    spec('commit','action','스테이징 대상 커밋',['security','format']),
    spec('draft','action','초안 작성',['pr']),spec('publish','action','PR 게시',['security','pr']),
    spec('code','action','코드 수정',['style']),spec('token','action','토큰 변경',['naming']),
    spec('brief','action','결과 요약',['report']),
    spec('inspect','check','독립 검수',['protect'],{body:'후보가 없으면 현재 상태만 확인하고 후보 재검증은 미확인으로 남긴다.',related:['repair']}),
    spec('repair','workflow','팔 수리',['protect'],{steps:['baseline','candidate','review']}),
    step('baseline','대상 확인'),{...step('candidate','후보 제작'),optional:{bone:['joint']}},
    step('review','후보 검수',['inspect']),
    spec('apply','action','후보 반영',['inspect']),spec('create','action','새 리그 제작',['protect'])
  ];
  const routes=requests.map(([q,id,actions,stop])=>({id,actions:[...actions],stop,requests:[q]}));
  for(const [id,q] of [['apply','후보 반영'],['create','새 리그 제작']])
    routes.push({id,requests:[q],actions:[id],stop:q});
  return {modules,routes};
}
function trials() {
  return requests.map(([request,id,actions,stop,include,exclude])=>({request,expect:{
    include:[...include,...actions],exclude,stop,sequence:id==='repair'?['repair','baseline','candidate','review']:actions
  }}));
}
function evidenceFor(sequence) {
  return Object.fromEntries(sequence.map(id=>[id,{
    risk:'standard',oracle:'고정된 후보 수 사례',inputs:['docs/pr.md'],targets:['candidate'],
    checks:[{id:'count',target:'candidate',kind:'normal',expected:1}]
  }]));
}
function saveProof(write,stage,route,revision) {
  const file=stage.id+'.json';
  const data=JSON.stringify({version:1,route,revision,stage:stage.id,fingerprint:stage.fingerprint,
    results:[{id:'count',target:'candidate',kind:'normal',status:'PASS',actual:1}]});
  write(file,data);
  return {fingerprint:stage.fingerprint,proof:{file,hash:require('node:crypto').createHash('sha256').update(data).digest('hex')}};
}
module.exports={fixture,trials,evidenceFor,saveProof};
