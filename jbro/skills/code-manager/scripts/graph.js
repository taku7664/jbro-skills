'use strict';

// @file graph.js: 모듈 사이의 화살표를 다룬다

// @func arrowsOf: 코드에서 찾은 연결과 `@uses`에 적은 의도를 겹쳐 본다.
// ok 적은 대로 씀, planned 아직 안 만든 연결, idle 적었지만 아무도 안 씀, wrong 적지 않았는데 씀
function arrowsOf(project){
  const {modules,units,links}=project,byId=new Map(modules.map(one=>[one.id,one])),home=new Map(units.map(one=>[one.id,one.module]));
  const all=new Map(),at=(from,to)=>{
    const key=from+'\0'+to;
    if(!all.has(key))all.set(key,{from,to,declared:false,pairs:[]});
    return all.get(key);
  };
  for(const module of modules)for(const other of module.uses)if(byId.has(other)&&other!==module.id)at(module.id,other).declared=true;
  for(const link of links){
    const from=home.get(link.from),to=home.get(link.to);
    if(from&&to&&from!==to)at(from,to).pairs.push(link);
  }
  for(const arrow of all.values())
    arrow.state=arrow.pairs.length?arrow.declared?'ok':'wrong':byId.get(arrow.from).planned||byId.get(arrow.to).planned?'planned':'idle';
  return [...all.values()].sort((a,b)=>a.from+a.to<b.from+b.to?-1:1);
}

// @func reaches: 화살표를 따라가면 닿는지
const reaches=(arrows,from,to)=>{
  const seen=new Set([from]),todo=[from];
  while(todo.length){
    const here=todo.pop();
    for(const arrow of arrows)if(arrow.from===here&&!seen.has(arrow.to)){
      if(arrow.to===to)return true;
      seen.add(arrow.to);
      todo.push(arrow.to);
    }
  }
  return false;
};

// @func reduce: 다른 화살표로 이미 이어지는 것은 그리지 않는다. 하나씩 빼면서 보므로 순환이 있어도 길이 끊기지 않는다.
function reduce(arrows){
  let kept=[...arrows];
  for(const arrow of arrows){
    const rest=kept.filter(one=>one!==arrow);
    if(reaches(rest,arrow.from,arrow.to))kept=rest;
  }
  return kept;
}

// @func circles: 서로 물고 도는 모듈끼리 묶는다.
function circles(ids,arrows){
  const left=new Set(ids),found=[];
  for(const id of ids){
    if(!left.has(id))continue;
    const group=ids.filter(other=>other===id||reaches(arrows,id,other)&&reaches(arrows,other,id));
    group.forEach(one=>left.delete(one));
    if(group.length>1)found.push(group);
  }
  return found;
}

// @func backwards: 도는 모듈을 풀려면 끊어야 할 화살표. 이어진 클래스가 가장 적은 쪽을 거꾸로 가는 것으로 본다.
function backwards(ids,arrows){
  const found=[],weight=one=>Math.max(1,one.pairs?.length||0);
  for(const group of circles(ids,arrows)){
    const inside=arrows.filter(one=>group.includes(one.from)&&group.includes(one.to)),up=group.map(()=>[]);
    for(const one of inside)up[group.indexOf(one.from)].push([group.indexOf(one.to),weight(one)]);
    let order=[];
    if(group.length<=12){
      // 위에서부터 놓을 차례를 모두 따져 거꾸로 가는 양이 가장 적은 것을 고른다.
      const full=(1<<group.length)-1,least=new Array(full+1).fill(Infinity),last=new Array(full+1).fill(-1);
      least[0]=0;
      for(let set=0;set<full;set++)for(let next=0;next<group.length;next++){
        if(set>>next&1)continue;
        const sum=least[set]+up[next].reduce((all,[to,n])=>all+(set>>to&1?n:0),0),after=set|1<<next;
        if(sum<least[after]){least[after]=sum;last[after]=next;}
      }
      for(let set=full;set;set^=1<<last[set])order.unshift(group[last[set]]);
    }
    else{
      const left=[...group],pull=id=>inside.reduce((all,one)=>all+(left.includes(one.from)&&left.includes(one.to)?one.from===id?weight(one):one.to===id?-weight(one):0:0),0);
      while(left.length){const next=left.reduce((a,b)=>pull(b)>pull(a)?b:a);order.push(next);left.splice(left.indexOf(next),1);}
    }
    found.push(...inside.filter(one=>order.indexOf(one.from)>order.indexOf(one.to)));
  }
  return found;
}

// @func layersOf: 가장 긴 길로 높이를 정한다. 쓰는 쪽이 위, 쓰이는 쪽이 아래다. 도는 화살표를 뺀 뒤에 부른다.
function layersOf(ids,arrows){
  const height=new Map(),here=new Set(ids);
  const visit=id=>{
    if(!height.has(id)){
      height.set(id,0);
      const below=arrows.filter(one=>one.from===id&&here.has(one.to)).map(one=>visit(one.to));
      height.set(id,below.length?Math.max(...below)+1:0);
    }
    return height.get(id);
  };
  return new Map(ids.map(id=>[id,visit(id)]));
}

module.exports={arrowsOf,reduce,circles,backwards,layersOf,reaches};
