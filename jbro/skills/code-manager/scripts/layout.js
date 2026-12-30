'use strict';

// @file layout.js: 구조도의 자리를 정한다. 쓰는 쪽이 위, 쓰이는 쪽이 아래다. 화살표의 길은 화면에서 상자를 재고 나서 정한다
const {arrowsOf,reduce,backwards,layersOf,reaches}=require('./graph');

const WIDE=1500,HEAD=140,LETTER=192,NARROW=250,PER_LINE=4,MANY=150,BRIEF=6,CARD=205;
// @func letters: 상자에 들어갈 이름의 글자 수. 너비를 나눌 때 쓴다
const letters=module=>Math.max(60,module.names.reduce((sum,name)=>sum+name.length+3,0));

// @func layout: 모듈마다 놓을 줄과 영역, 그릴 화살표를 정한다
function layout(project){
  const planned=new Map(project.modules.map(one=>[one.id,one.groups.flatMap(group=>group.units)]));
  const modules=project.modules.map(one=>({...one,names:[...new Set([...project.units.filter(unit=>unit.module===one.id).map(unit=>unit.id),...planned.get(one.id)])]}));
  const arrows=arrowsOf(project),said=arrows.filter(one=>one.declared),back=new Set(backwards(modules.map(one=>one.id),said)),meant=said.filter(one=>!back.has(one)),byId=new Map(modules.map(one=>[one.id,one]));
  const ids=modules.map(one=>one.id),height=layersOf(ids,meant),hasAreas=modules.some(one=>one.area);

  // 클래스가 많으면 모듈마다 밖과 많이 이어진 것만 보여 준다. 흐름에 나오는 클래스와 앞으로 만들 클래스는 남긴다.
  const brief=new Map();
  if(modules.reduce((sum,one)=>sum+one.names.length,0)>MANY){
    const home=new Map(project.units.map(one=>[one.id,one.module])),ties=new Map(),keep=new Set(project.flows.flatMap(flow=>flow.steps.flatMap(step=>step.units)));
    for(const {from,to} of project.links)if(home.get(from)!==home.get(to))for(const id of [from,to])ties.set(id,(ties.get(id)||0)+1);
    for(const module of modules){
      if(module.names.length<=BRIEF+2)continue;
      const must=id=>keep.has(id)||keep.has(id.split('.').at(-1))||!home.has(id);
      const some=[...module.names].sort((a,b)=>must(b)-must(a)||(ties.get(b)||0)-(ties.get(a)||0)||(a<b?-1:1)).slice(0,Math.max(BRIEF,module.names.filter(must).length));
      brief.set(module.id,{names:some,rest:module.names.length-some.length});
      module.names=some;
    }
  }
  const crowd=brief.size?new Set(modules.map(one=>one.area).filter(Boolean)).size>2?2:3:Infinity;

  // 영역이 없는 모듈은 영역보다 위나 아래에 넓게 놓는다. 위아래로 다 이어지면 이름 없는 영역이 된다.
  const inArea=ids.filter(id=>byId.get(id).area),top=[],bottom=[],areas=new Map();
  for(const module of modules){
    const above=inArea.some(id=>reaches(meant,module.id,id)),below=inArea.some(id=>reaches(meant,id,module.id));
    if(module.area)areas.set(module.area,[...areas.get(module.area)||[],module]);
    else if(!hasAreas)areas.set('',[...areas.get('')||[],module]);
    else if(above&&below)areas.set('\0'+module.id,[module]);
    else if(above||!below&&height.get(module.id)>0)top.push(module);
    else bottom.push(module);
  }
  const rowsOf=list=>{
    const inside=meant.filter(one=>list.some(m=>m.id===one.from)&&list.some(m=>m.id===one.to)),level=layersOf(list.map(one=>one.id),inside);
    const rows=[];
    for(const module of list)(rows[level.get(module.id)]??=[]).push(module);
    rows.reverse();
    // 한 줄에 너무 많으면 상자가 실처럼 좁아진다. 같은 높이끼리는 서로 안 이어져서 줄을 나눠도 된다.
    for(let i=0;i<rows.length;i++)if(rows[i].length>crowd)rows.splice(i,1,...Array.from({length:Math.ceil(rows[i].length/crowd)},(_,n)=>rows[i].slice(n*crowd,(n+1)*crowd)));
    // 위에 있는 상자 밑에 오도록 순서를 맞춘다.
    const place=new Map();
    rows.forEach((row,at)=>{
      const wish=module=>{const ups=inside.filter(one=>one.to===module.id&&place.has(one.from)).map(one=>place.get(one.from));return ups.length?ups.reduce((a,b)=>a+b)/ups.length:.5;};
      if(at)row.sort((a,b)=>wish(a)-wish(b)||(a.id<b.id?-1:1));
      else row.sort((a,b)=>letters(b)-letters(a)||(a.id<b.id?-1:1));
      row.forEach((module,i)=>place.set(module.id,(i+.5)/row.length));
    });
    return rows;
  };
  const byHeight=list=>{
    const rows=new Map();
    for(const module of list)rows.set(height.get(module.id),[...rows.get(height.get(module.id))||[],module]);
    return [...rows].sort(([a],[b])=>b-a).map(([,row])=>row.sort((a,b)=>letters(b)-letters(a)||(a.id<b.id?-1:1)));
  };
  const titles=[...areas.keys()].filter(Boolean).filter(name=>name[0]!=='\0').sort();
  let regions=[...areas].map(([title,list])=>({title:title[0]==='\0'?'':title,tone:titles.indexOf(title)+1,rows:rowsOf(list),ids:list.map(one=>one.id),size:list.reduce((sum,one)=>sum+letters(one),0)}));
  regions=beside(regions.sort((a,b)=>b.size-a.size||(a.title<b.title?-1:1)),arrows);
  regions.forEach((region,i)=>{if(region.title)region.tone=i+1;});
  const lines=[];
  for(let i=0;i<regions.length;i+=PER_LINE)lines.push(regions.slice(i,i+PER_LINE));
  for(const line of lines)share(line);
  const kept=new Set(reduce(meant));
  // 모듈이 적으면 좁게 그린다. 빈 상자가 옆으로 늘어지지 않는다.
  const wide=Math.min(1720,Math.round(880+1.5*modules.reduce((sum,one)=>sum+letters(one),0)));
  return {wide,brief,names:new Map(modules.map(one=>[one.id,one.names])),top:byHeight(top),lines,bottom:byHeight(bottom),height,
    arrows:arrows.map(one=>({from:one.from,to:one.to,state:back.has(one)&&one.state==='ok'?'back':one.state,shown:one.state==='wrong'||back.has(one)||kept.has(one),count:one.pairs.length}))};
}

// 서로 이어진 영역이 붙어 있게 놓는다. 이어진 것이 없으면 큰 것부터다.
function beside(regions,arrows){
  const home=new Map(regions.flatMap((region,i)=>region.ids.map(id=>[id,i])));
  const ties=arrows.map(one=>[home.get(one.from),home.get(one.to)]).filter(([a,b])=>a!==undefined&&b!==undefined&&a!==b);
  if(!ties.length||regions.length<3||regions.length>7)return regions;
  let best=null,least=Infinity;
  const visit=(order,left)=>{
    if(!left.length){
      const far=ties.reduce((sum,[a,b])=>sum+Math.abs(order.indexOf(a)-order.indexOf(b)),0);
      if(far<least){least=far;best=order;}
      return;
    }
    left.forEach((one,i)=>visit([...order,one],left.filter((_,j)=>j!==i)));
  };
  visit([],regions.map((_,i)=>i));
  return best.map(i=>regions[i]);
}

// 영역의 높이가 비슷해지도록 너비를 나눈다. 글자 수에서 높이를 어림한다.
function share(line){
  const need=(region,tall)=>Math.max(NARROW,CARD*Math.max(...region.rows.map(row=>row.length)),LETTER*region.size/Math.max(1,tall-region.rows.length*HEAD));
  let low=Math.max(...line.map(one=>one.rows.length))*HEAD,high=low+20000;
  for(let i=0;i<40;i++){
    const tall=(low+high)/2;
    if(line.reduce((sum,one)=>sum+need(one,tall),0)>WIDE)low=tall;else high=tall;
  }
  for(const region of line)region.width=Math.round(need(region,high));
}

module.exports={layout,letters};
