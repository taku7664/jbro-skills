'use strict';

// @file check.js: 헤더와 구조가 규격에 맞는지 본다
// 하지 않는 일: 파일을 쓰지 않는다. 설명이 맞는 말인지는 모른다.
const fs=require('node:fs');
const path=require('node:path');
const {arrowsOf,circles,backwards}=require('./graph');
const {nameOf,bare,last,plain}=require('./words');
const {checkerOf}=require('./checkers');
const {MODULE_FILE}=require('./modules');
const {hash}=require('./project');

// @var BASELINE: 처음부터 있던 문제를 적어 두는 파일 이름
const BASELINE='code-manager-baseline.json';
const SPEAKS={ko:/[가-힣]/,any:/\p{L}/u},KIND={file:'파일',class:'클래스',func:'함수',var:'변수',event:'이벤트'};
const same=(a,b)=>a.replace(/[_\-\s]/g,'').toLowerCase()===b.replace(/[_\-\s]/g,'').toLowerCase();

// @func check: 어긋난 곳을 모두 찾아 목록으로 돌려준다. 심한 것부터 나온다
// @param checkers: 언어의 검사기를 주는 함수. 시험에서 끄고 켤 때만 바꾼다
function check(project,{checkers=checkerOf}={}){
  const {config,modules,units,flows,reads}=project,found=[...project.problems],byId=new Map(units.map(one=>[one.id,one]));
  const add=(code,name,where,message,fix,source='')=>found.push({code,key:code+':'+name,file:where.file,line:where.line||1,message,fix,hash:source&&hash(source.replace(/\s+/g,'')).slice(0,12)});
  if(!Object.hasOwn(SPEAKS,config.commentsIn))throw Error(`code-manager.json의 commentsIn은 ${Object.keys(SPEAKS).join(', ')} 중 하나입니다.`);
  if(!modules.length&&!project.problems.some(one=>one.code==='module'))add('module','없음',{file:'code-manager.json'},'모듈이 하나도 없다',`폴더마다 ${MODULE_FILE}을 만든다`);
  const how=(file,kind,name)=>`바로 위에 "${reads.get(file).lang.line[0]} @${kind} ${name}: 설명"을 적는다`;

  // 1. 빠졌거나 코드와 어긋난 설명
  const told=pieces=>{const text=plain(pieces);return SPEAKS[config.commentsIn].test(text)&&!text.includes('TODO');};
  const lacks=pieces=>plain(pieces).trim()?config.commentsIn==='ko'?'설명이 한국어가 아니거나 TODO다':'설명에 글이 없거나 TODO다':'설명이 없다';
  for(const unit of units){
    const source=unit.spans.map(one=>one.code).join('\n')||unit.id,{text='',lang}=reads.get(unit.file)||{};
    if(!unit.isNameOnly&&!told(unit.purpose))add('comment',unit.id,unit,`${unit.id}에 ${lacks(unit.purpose)}`,`@${unit.kind} ${unit.name}: 뒤에 하는 일을 적는다`,source);
    // 큰 클래스는 일이 더 붙기 쉬워서 하지 않는 일까지 적는다.
    if((config.bigClass&&unit.lines>=config.bigClass||unit.avoids.length)&&!told(unit.avoids))add('comment',unit.id+':하지 않는 일',unit,
      plain(unit.avoids).trim()?`${unit.id}의 하지 않는 일에 ${lacks(unit.avoids)}`:`${unit.id}에 하지 않는 일이 없다 (코드 ${unit.lines}줄)`,'설명 아래에 "하지 않는 일: "로 시작하는 줄을 적는다',source);
    if(unit.kind==='file'){
      const name=path.posix.basename(unit.file);
      if(unit.name!==name&&unit.name!==nameOf(name))add('renamed',unit.file+':'+unit.name,unit,`파일 이름과 다르다: @file ${unit.name}`,`@file ${name}으로 고친다`);
    }
    // 고도처럼 클래스 이름이 코드에 안 나오는 파일은 파일 이름과 같아도 된다.
    else if(!unit.isThere&&!unit.isNameOnly&&!same(last(unit.name),nameOf(unit.file))&&!(lang?.scope==='script'&&new RegExp(`^class_name\\s+${last(unit.name)}\\b`,'mu').test(text)))
      add('renamed',unit.id,unit,`바로 아래 코드에 ${last(unit.name)}이 없다: @class ${unit.name}`,'클래스 이름이 바뀌었으면 헤더를 고치고, 헤더가 멀리 있으면 클래스 바로 위로 옮긴다');
    for(const one of unit.members){
      const name=unit.id+'.'+one.name;
      if(!told(one.comment))add('comment',name,one,`${name}에 ${lacks(one.comment)}`,`@${one.kind} ${one.name}: 뒤에 설명을 적는다`,one.code);
      if(!one.isThere)add('renamed',name,one,`바로 아래 코드에 ${last(one.name)}이 없다: @${one.kind} ${one.name}`,'이름이 바뀌었으면 헤더를 고치고, 없어졌으면 지운다. 헤더는 선언 바로 위에 둔다');
      for(const param of one.params){
        if(!SPEAKS[config.commentsIn].test(param.comment)||param.comment.includes('TODO'))add('comment',name+'>'+param.name,{file:one.file,line:param.line},`${name}의 @param ${param.name}에 설명이 없다`,'콜론 뒤에 설명을 적거나 줄을 지운다',one.code);
        if(one.isThere&&!new RegExp('(?<![\\p{L}\\p{N}_])'+param.name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?![\\p{L}\\p{N}_])','u').test(one.head.code))
          add('reference',name+'>'+param.name,{file:one.file,line:param.line},`${name}에 없는 매개변수를 설명한다: ${param.name}`,'이름을 고치거나 지운다');
      }
    }
  }
  for(const [file,read] of reads){
    const items=declared(file,read);
    if(!read.hasCode||read.units.length||read.stray.length||read.problems.length)continue;
    if(!items.some(one=>one.needs&&one.kinds[0]==='class'))add('bare',file,{file},`헤더가 하나도 없는 파일: ${file}`,`맨 위에 "${read.lang.line[0]} @file ${path.posix.basename(file)}: 하는 일"을 적거나 클래스에 @class를 단다`,read.code);
  }

  // 검사기가 있는 언어는 밖에서 쓰는 선언에 헤더가 빠졌는지까지 본다.
  function declared(file,read){
    const checker=checkers(read.lang.id);
    if(!checker)return [];
    let items;
    try{({items}=checker.find({...read,file}));}
    catch(error){add('unread',file,{file},`코드를 해석하지 못했다: ${error.message}`,'문법 오류인지 보고, 도구가 모르는 문법이면 알린다');return [];}
    const heads=units.flatMap(unit=>unit.spans.filter(one=>one.file===file).map(span=>({unit,span,kind:span.member?span.member.kind:unit.kind,name:last(span.member?span.member.name:unit.name)}))).filter(one=>one.kind!=='file');
    const isHome=(unit,owner)=>owner?last(unit.name)===last(owner):unit.kind==='file'||read.lang.scope==='flat'||read.lang.scope==='script'&&!bare(unit.name).includes('.');
    const faulty=new Set(read.problems.map(one=>one.name.split(':').at(-1)));
    items.forEach((item,i)=>{
      const name=last(item.name),full=(item.owner?item.owner+'.':'')+item.name,mine=heads.filter(one=>one.name===name),isUnit=item.kinds[0]==='class';
      // 헤더는 바로 아래 선언 하나의 것이다. 이름이 같은 다음 선언은 자기 헤더가 따로 있어야 한다.
      const near=mine.find(({span})=>span.from<=item.line&&item.line<=span.to&&items.find(one=>last(one.name)===name&&one.line>=span.from).owner===item.owner),any=near||mine.find(one=>isUnit?one.kind==='class':one.span.member&&isHome(one.unit,item.owner));
      if(!any){
        if(!item.needs||faulty.has(item.name)||item.isParam&&units.some(unit=>last(unit.name)===last(item.owner)&&unit.params.some(one=>one.name===item.name)))return;
        const twin=isUnit&&read.lang.id==='csharp'&&units.find(unit=>unit.name===item.name&&unit.file!==file);
        const to=items[i+1]?.line??Infinity;
        add('absent',file+':'+full,{file,line:item.line},`헤더가 없는 ${KIND[item.kinds[0]]}: ${full}`,
          twin?`나눠 적은 클래스면 바로 위에 "${read.lang.line[0]} @class ${item.name}"만 적는다. 설명은 ${twin.file}에 있다`:item.isParam?`${item.owner}의 @class 아래에 "${read.lang.line[0]} @param ${item.name}: 설명"을 적는다`:how(file,item.kinds[0],item.name),
          read.code.split('\n').slice(item.line-1,to-1).join('\n')||full);
        return;
      }
      if(!item.kinds.includes(any.kind))add('header',`${file}:${full}:종류`,{file,line:item.line},`${KIND[item.kinds[0]]}인데 @${any.kind}로 적었다: ${full}`,`@${item.kinds[0]} ${item.name}: 설명으로 고친다`);
      else if(near&&near.span.member&&!isHome(near.unit,item.owner))add('header',`${file}:${full}:주인`,{file,line:item.line},`${full}이 ${near.unit.id}에 속한 것으로 적혔다`,
        item.owner?`${item.owner}에 @class를 달거나 "@${near.kind} ${full}: 설명"으로 적는다`:`앞에 "@file ${path.posix.basename(file)}"을 적어 클래스 밖이라고 알린다`);
    });
    return items;
  }

  // 2. 없는 이름을 가리키는 설명. 엔진이나 라이브러리의 이름은 코드에 나오면 있는 것으로 본다.
  let words;
  const known=name=>{
    if(!words){
      words=new Set([...reads.values()].flatMap(one=>one.code.match(/[\p{L}_][\p{L}\p{N}_]*/gu)||[]));
      // 다른 클래스의 멤버면 어느 클래스 것인지 적어야 맞는지 볼 수 있다.
      for(const unit of units)for(const one of unit.members)words.delete(last(one.name));
    }
    return words.has(name);
  };
  const byName=new Map();
  for(const unit of units)for(const name of [last(unit.name),bare(unit.name),unit.name,unit.id])byName.set(name,unit);
  const has=(unit,name)=>unit.members.some(one=>one.name===name||last(one.name)===last(name))||unit.spans.some(one=>new RegExp('(?<![\\p{L}\\p{N}_])'+last(name)+'(?![\\p{L}\\p{N}_])','u').test(one.code));
  const exists=(ref,unit)=>{
    if(byName.has(ref)||byName.has(bare(ref))||modules.some(one=>one.id===ref))return true;
    const name=bare(ref),cut=name.lastIndexOf('.'),owner=cut<0?unit:byName.get(name.slice(0,cut));
    if(owner)return has(owner,name.slice(cut+1))||cut<0&&known(name);
    // 한글만 적은 [이름]은 그냥 글로 본다.
    return known(last(cut<0?name:name.slice(0,cut)))||!/[A-Za-z]/.test(ref);
  };
  const look=(pieces,where,name,unit)=>{
    for(const {ref,as} of pieces)if(ref!==undefined&&!exists(ref,unit))
      add('reference',name+'>'+ref,where,`${name}의 설명이 없는 이름을 가리킨다: ${as}`,'이름을 고치거나 지운다. 다른 클래스의 것이면 [클래스.이름]으로, 이름이 아니면 백틱으로 적는다');
  };
  for(const module of modules)look(module.about,{file:module.file},module.id);
  for(const unit of units){
    look([...unit.purpose,...unit.avoids,...unit.about],unit,unit.id,unit);
    for(const one of unit.members)look(one.comment,one,unit.id+'.'+one.name,unit);
  }

  // 3~6. 구조
  const ids=new Set(modules.map(one=>one.id));
  for(const module of modules){
    for(const other of module.uses)if(!ids.has(other))add('uses',module.id+'>'+other,module,`${module.id}의 @uses에 없는 모듈이 있다: ${other}`,`있는 모듈: ${[...ids].join(', ')}`);
    const mine=units.filter(one=>one.module===module.id),listed=module.groups.flatMap(one=>one.units);
    if(!mine.length&&!module.planned&&![...reads.values()].some(one=>one.module===module.id))add('missing',module.id,module,`${module.id}에 코드가 없다`,'아직 만들지 않았으면 @planned를 적는다');
    if(!listed.length)continue;
    for(const name of new Set(listed)){
      if(listed.filter(one=>one===name).length>1)add('group',module.id+':'+name,module,`${module.id}의 @group에 두 번 적은 클래스: ${name}`,'한 묶음에만 적는다');
      const unit=byName.get(name);
      if(unit?.module===module.id||!unit&&module.planned)continue;
      add('missing',module.id+':'+name,module,unit?`${module.id}의 @group에 적은 다른 모듈의 클래스: ${name}`:`${module.id}의 @group에 적었지만 헤더가 없는 클래스: ${name}`,
        unit?`${unit.module}의 폴더 설명으로 옮긴다`:'이름을 고치거나 지운다. 아직 만들지 않았으면 @planned를 적는다');
    }
    // 안쪽 클래스는 바깥 클래스와 같은 묶음으로 본다.
    const isListed=unit=>[unit.id,unit.name,bare(unit.name)].some(name=>listed.includes(name));
    for(const unit of mine)if(!isListed(unit)&&!(bare(unit.name).includes('.')&&unit.kind==='class'&&mine.some(one=>bare(one.name)===bare(unit.name).split('.')[0])))
      add('group',module.id+'>'+unit.id,unit,`어느 묶음에도 없는 클래스: ${unit.id}`,`${module.file}의 @group에 넣는다`);
  }
  const arrows=arrowsOf(project);
  for(const arrow of arrows){
    const module=modules.find(one=>one.id===arrow.from);
    if(arrow.state==='idle')add('idle',arrow.from+'>'+arrow.to,module,`${arrow.from}의 @uses에 적었지만 아무도 안 쓰는 모듈: ${arrow.to}`,'헤더를 안 단 클래스로 가는 연결은 안 보이니 헤더부터 단다. 그래도 안 쓰면 지운다. 아직 만드는 중이면 @planned를 적는다');
    if(arrow.state==='wrong')for(const pair of arrow.pairs){
      const unit=byId.get(pair.from),one=unit.members.find(item=>pair.at.includes(item.name));
      add('uses',pair.from+'>'+pair.to,one||unit,
        `적지 않은 연결: ${pair.from} → ${pair.to} (${arrow.from}의 @uses에 없는 모듈: ${arrow.to})`,`연결을 없앤다. 구조를 바꾸기로 사용자와 정했을 때만 ${module.file}의 @uses에 적는다`);
    }
  }
  for(const group of circles([...ids],arrows))add('circle',[...group].sort().join('>'),modules.find(one=>one.id===group[0]),`모듈이 서로 물고 돈다: ${group.join(', ')}`,
    `가장 적게 끊으려면: ${backwards(group,arrows).map(one=>`${one.from} → ${one.to}${one.pairs.length?` (클래스 연결 ${one.pairs.length}개)`:''}`).join(', ')}`);
  const planned=new Set(modules.filter(one=>one.planned).flatMap(one=>one.groups.flatMap(group=>group.units)));
  for(const flow of flows)for(const step of flow.steps)for(const name of step.units)
    if(!byName.has(name)&&!planned.has(name))add('flow',flow.title+'>'+name,step,`흐름 "${flow.title}"에 없는 클래스가 있다: ${name}`,'이름을 고친다');

  // 7. 저장소에 넣어 둔 위키
  if(config.keepOutput){
    const file=path.join(project.root,config.output),made=fs.existsSync(file)&&fs.readFileSync(file,'utf8').match(/<meta name="made-from" content="(\w+)">/);
    if(!made||made[1]!==project.stamp)add('stale','output',{file:config.output},made?'위키가 코드보다 오래됐다':'위키가 없다','build로 다시 만든다');
  }
  const order=new Map(['unread','module','header','renamed','uses','circle','bare','absent','comment'].map((code,i)=>[code,i])),seen=new Set();
  return found.filter(one=>!seen.has(one.key+one.file+one.line)&&seen.add(one.key+one.file+one.line))
    .sort((a,b)=>(order.get(a.code)??9)-(order.get(b.code)??9)||(a.file<b.file?-1:a.file>b.file?1:a.line-b.line));
}

// @func coverage: 언어마다 파일 수와 검사기가 있는지, 읽지 않은 파일 수를 돌려준다
function coverage(project,checkers=checkerOf){
  const all=new Map(),skipped=[];
  for(const [file,read] of project.reads){
    const one=all.get(read.lang.id)||{title:read.lang.title,files:0,hasChecker:!!checkers(read.lang.id)};
    one.files++;
    all.set(read.lang.id,one);
    try{skipped.push(...(checkers(read.lang.id)?.find({...read,file}).skipped||[]).map(({line,why})=>({file,line,why})));}catch{/* 못 읽은 파일은 check가 알린다 */}
  }
  return {languages:[...all.values()].sort((a,b)=>b.files-a.files),others:project.others,skipped};
}

// @func readBaseline: 처음부터 있던 문제 목록을 읽는다. 파일이 없으면 null이다
function readBaseline(root){
  const file=path.join(root,BASELINE);
  if(!fs.existsSync(file))return null;
  const items=JSON.parse(fs.readFileSync(file,'utf8')).items;
  if(!items||typeof items!=='object')throw Error(`${BASELINE}의 형식이 다릅니다.`);
  return new Map(Object.entries(items));
}

// @func split: 문제를 새로 생긴 것, 처음부터 있던 것, 해결된 것으로 나눈다. 설명이 빠진 코드를 고치면 새로 생긴 것으로 본다
function split(problems,baseline){
  if(!baseline)return {fresh:problems,old:[],gone:[]};
  const isOld=one=>baseline.has(one.key)&&baseline.get(one.key)===(one.hash||''),keys=new Set(problems.map(one=>one.key));
  return {fresh:problems.filter(one=>!isOld(one)),old:problems.filter(isOld),gone:[...baseline.keys()].filter(key=>!keys.has(key))};
}

module.exports={check,coverage,split,readBaseline,BASELINE};
