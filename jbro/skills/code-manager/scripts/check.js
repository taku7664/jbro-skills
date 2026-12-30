'use strict';

// 주석과 구조가 규격에 맞는지 본다. 파일을 쓰지 않는다.
const fs=require('node:fs');
const path=require('node:path');
const {arrowsOf,circles,backwards}=require('./graph');
const {every,plain}=require('./words');
const {hash}=require('./project');

const BASELINE='code-manager-baseline.json';
const SPEAKS={ko:/[가-힣]/,any:/\p{L}/u};

function check(project){
  const {config,reader,modules,units,flows}=project,found=[...project.problems],byId=new Map(units.map(one=>[one.id,one]));
  const add=(code,name,where,message,fix,source='')=>found.push({code,key:code+':'+name,file:where.file,line:where.line||1,message,fix,hash:source&&hash(source.replace(/\s+/g,'')).slice(0,12)});
  if(!Object.hasOwn(SPEAKS,config.commentsIn))throw Error(`code-manager.json의 commentsIn은 ${Object.keys(SPEAKS).join(', ')} 중 하나입니다.`);
  if(!modules.length&&!project.problems.some(one=>one.code==='module'))add('module','없음',{file:'code-manager.json'},'모듈이 하나도 없다',`폴더마다 ${reader.moduleFile}을 만든다`);

  // 1. 빠진 설명
  const told=parts=>{const text=plain(parts);return SPEAKS[config.commentsIn].test(text)&&!text.includes('TODO');};
  const lacks=parts=>plain(parts).trim()?config.commentsIn==='ko'?'설명이 한국어가 아니거나 TODO다':'설명에 글이 없거나 TODO다':'설명이 없다';
  for(const unit of units){
    if(!told(unit.purpose))add('comment',unit.id,{file:unit.file,line:unit.purposeLine||unit.line},`${unit.id}의 용도에 ${lacks(unit.purpose)}`,reader.howUnit,unit.members.map(one=>one.source).join('\n')||unit.id);
    // 큰 클래스는 일이 더 붙기 쉬워서 하지 않는 일까지 적는다. 값만 늘어놓은 enum은 뺀다.
    const isBig=config.bigClass&&unit.lines>=config.bigClass&&unit.kind!=='enum';
    if((isBig||unit.avoids.length)&&!told(unit.avoids))add('comment',unit.id+':하지 않는 일',{file:unit.file,line:unit.purposeLine||unit.line},
      plain(unit.avoids).trim()?`${unit.id}의 하지 않는 일에 ${lacks(unit.avoids)}`:`${unit.id}에 하지 않는 일이 없다 (코드 ${unit.lines}줄)`,reader.howAvoids,unit.members.map(one=>one.source).join('\n')||unit.id);
    for(const [place,member] of every(unit.members))
      if(member.needs&&!told(member.comment))add('comment',unit.id+'.'+place+(member.overload||''),{file:member.file||unit.file,line:member.line},`${unit.id}.${place}에 ${lacks(member.comment)}`,member.howTo||reader.howMember,member.source);
  }

  // 2. 없는 이름을 가리키는 설명. 엔진이나 라이브러리의 클래스는 코드에 나오면 있는 것으로 본다.
  let words;
  const known=name=>{
    if(!words){
      words=new Set(units.flatMap(unit=>[unit.extends,...unit.bases||[],...unit.members.flatMap(one=>one.code.match(/[\p{L}_][\p{L}\p{N}_]*/gu)||[])]));
      // 프로젝트의 변수나 메서드 이름은 클래스가 아니다. 어느 클래스 것인지 적어야 맞는지 볼 수 있다.
      for(const unit of units)for(const [,one] of every(unit.members))if(one.kind!=='class')words.delete(one.name);
    }
    return words.has(name);
  };
  const byName=new Map();
  for(const unit of units)for(const name of [unit.name,unit.id,unit.full])byName.set(name,unit);
  const member=(unit,name,kind)=>{
    for(let one=unit,i=0;one&&i<50;one=byName.get(one.extends),i++)
      for(const [place,member] of every(one.members))if((place===name||member.name===name)&&(!kind||member.kind===kind))return true;
    return false;
  };
  const exists=(part,unit)=>{
    if(!part.kind&&(byName.has(part.ref)||modules.some(one=>one.id===part.ref)))return true;
    const cut=part.ref.lastIndexOf('.'),owner=cut<0?unit:byName.get(part.ref.slice(0,cut)),name=part.ref.slice(cut+1);
    if(owner&&member(owner,name,part.kind))return true;
    return cut<0?!part.kind&&known(name):!owner&&known(part.ref.slice(0,cut).split('.').at(-1));
  };
  const look=(parts,where,name,unit,wants=[])=>{
    for(const part of parts)
      if(part.param!==undefined?!wants.includes(part.param):part.ref!==undefined&&!exists(part,unit))
        add('reference',name+'>'+(part.ref??part.param),where,`${name}의 설명이 없는 이름을 가리킨다: ${part.as||part.ref||part.param}`,'이름을 고치거나 지운다. 다른 클래스나 엔진 것이면 클래스 이름까지 적는다');
  };
  for(const module of modules)look(module.about,{file:module.file},module.id);
  for(const unit of units){
    look([...unit.purpose,...unit.avoids,...unit.about],{file:unit.file,line:unit.purposeLine||unit.line},unit.id,unit);
    for(const [place,one] of every(unit.members))look(one.comment,{file:one.file||unit.file,line:one.line},unit.id+'.'+place,unit,one.names);
  }

  // 3~6. 구조
  const ids=new Set(modules.map(one=>one.id));
  for(const module of modules){
    for(const other of module.uses)if(!ids.has(other))add('uses',module.id+'>'+other,module,`${module.id}의 @uses에 없는 모듈이 있다: ${other}`,`있는 모듈: ${[...ids].join(', ')}`);
    const mine=units.filter(one=>one.module===module.id),listed=module.groups.flatMap(one=>one.units);
    if(!mine.length&&!module.planned)add('missing',module.id,module,`${module.id}에 코드가 없다`,'아직 만들지 않았으면 @planned를 적는다');
    if(!listed.length)continue;
    for(const name of new Set(listed)){
      if(listed.filter(one=>one===name).length>1)add('group',module.id+':'+name,module,`${module.id}의 @group에 두 번 적은 클래스: ${name}`,'한 묶음에만 적는다');
      const unit=byName.get(name);
      if(unit?.module===module.id||!unit&&module.planned)continue;
      add('missing',module.id+':'+name,module,unit?`${module.id}의 @group에 적은 다른 모듈의 클래스: ${name}`:`${module.id}의 @group에 적었지만 코드가 없는 클래스: ${name}`,
        unit?`${unit.module}의 폴더 설명으로 옮긴다`:'이름을 고치거나 지운다. 아직 만들지 않았으면 @planned를 적는다');
    }
    for(const unit of mine)if(![unit.id,unit.name,unit.full].some(name=>listed.includes(name)))
      add('group',module.id+'>'+unit.id,{file:unit.file},`어느 묶음에도 없는 클래스: ${unit.id}`,`${module.file}의 @group에 넣는다`);
  }
  const arrows=arrowsOf(project);
  for(const arrow of arrows){
    const module=modules.find(one=>one.id===arrow.from);
    if(arrow.state==='idle')add('idle',arrow.from+'>'+arrow.to,module,`${arrow.from}의 @uses에 적었지만 아무도 안 쓰는 모듈: ${arrow.to}`,'지운다. 아직 만드는 중이면 @planned를 적는다');
    if(arrow.state==='wrong')for(const pair of arrow.pairs){
      const unit=byId.get(pair.from),one=unit.members.find(item=>pair.at.includes(item.name));
      add('uses',pair.from+'>'+pair.to,{file:one?.file||unit.file,line:one?.line||unit.baseLine||unit.line},
        `적지 않은 연결: ${pair.from} → ${pair.to} (${arrow.from}의 @uses에 없는 모듈: ${arrow.to})`,`연결을 없앤다. 구조를 바꾸기로 사용자와 정했을 때만 ${module.file}의 @uses에 적는다`);
    }
  }
  for(const group of circles([...ids],arrows))add('circle',[...group].sort().join('>'),modules.find(one=>one.id===group[0]),`모듈이 서로 물고 돈다: ${group.join(', ')}`,
    `가장 적게 끊으려면: ${backwards(group,arrows).map(one=>`${one.from} → ${one.to}${one.pairs.length?` (클래스 연결 ${one.pairs.length}개)`:''}`).join(', ')}`);
  const planned=new Set(modules.filter(one=>one.planned).flatMap(one=>one.groups.flatMap(group=>group.units)));
  for(const flow of flows)for(const step of flow.steps)for(const name of step.units)
    if(!byName.has(name)&&!planned.has(name))add('flow',flow.title+'>'+name,step,`흐름 "${flow.title}"에 없는 클래스가 있다: ${name}`,'이름을 고친다');

  // 8. 저장소에 넣어 둔 위키
  if(config.keepOutput){
    const file=path.join(project.root,config.output),made=fs.existsSync(file)&&fs.readFileSync(file,'utf8').match(/<meta name="made-from" content="(\w+)">/);
    if(!made||made[1]!==project.stamp)add('stale','output',{file:config.output},made?'위키가 코드보다 오래됐다':'위키가 없다','build로 다시 만든다');
  }
  const order=new Map(['unread','module','uses','circle','comment'].map((code,i)=>[code,i]));
  return found.sort((a,b)=>(order.get(a.code)??9)-(order.get(b.code)??9)||(a.file<b.file?-1:a.file>b.file?1:a.line-b.line));
}

// 이미 있는 프로젝트에서는 처음부터 있던 문제를 적어 두고 새로 생긴 것만 잡는다. 설명이 빠진 코드를 고치면 그때 다시 걸린다.
function readBaseline(root){
  const file=path.join(root,BASELINE);
  if(!fs.existsSync(file))return null;
  const items=JSON.parse(fs.readFileSync(file,'utf8')).items;
  if(!items||typeof items!=='object')throw Error(`${BASELINE}의 형식이 다릅니다.`);
  return new Map(Object.entries(items));
}

function split(problems,baseline){
  if(!baseline)return {fresh:problems,old:[],gone:[]};
  const isOld=one=>baseline.has(one.key)&&baseline.get(one.key)===(one.hash||'');
  const keys=new Set(problems.map(one=>one.key));
  return {fresh:problems.filter(one=>!isOld(one)),old:problems.filter(isOld),gone:[...baseline.keys()].filter(key=>!keys.has(key))};
}

module.exports={check,split,readBaseline,BASELINE};
