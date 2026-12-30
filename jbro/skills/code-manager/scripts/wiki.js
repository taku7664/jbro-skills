'use strict';

// @file wiki.js: 읽은 내용을 HTML 파일 하나로 만든다. 첫 장은 구조도, 나머지는 모듈과 클래스마다 한 장이다
const fs=require('node:fs');
const path=require('node:path');
const {layout,letters}=require('./layout');
const {plain,bare,last}=require('./words');
const {isInside}=require('./project');

const template=name=>fs.readFileSync(path.join(__dirname,'..','templates',name),'utf8');
const esc=text=>String(text).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const WORDS={event:'이벤트',var:'변수',func:'함수'};
const link=(key,inner,more='')=>`<a href="#${esc(encodeURI(key))}"${more}>${inner}</a>`;

// @func render: HTML 글을 돌려준다. problems가 있으면 구조도에 빨갛게 표시하고 고칠 것을 한 장으로 넣는다
function render(project,problems=[]){
  const {config,modules,units,links,flows}=project,map=layout(project);
  const byId=new Map(units.map(one=>[one.id,one])),mods=new Map(modules.map(one=>[one.id,one]));
  const byName=new Map(units.flatMap(one=>[last(one.name),bare(one.name),one.name,one.id].map(name=>[name,one])));
  const tone=new Map(map.lines.flat().flatMap(region=>region.ids.map(id=>[id,region.tone?'t'+((region.tone-1)%6+1):''])));
  const uses=new Map(),usedBy=new Map();
  for(const one of links){uses.set(one.from,[...uses.get(one.from)||[],one]);usedBy.set(one.to,[...usedBy.get(one.to)||[],one]);}
  const order=[...map.top.flat(),...map.lines.flat().flatMap(region=>region.rows.flat()),...map.bottom.flat()].map(one=>mods.get(one.id));
  const wrongUnits=new Set(problems.filter(one=>one.code==='uses').map(one=>one.key.slice(5)));

  // 같은 이름의 함수가 여럿이면 자리 이름에 번호를 붙인다.
  for(const unit of units){
    const seen=new Map();
    for(const member of unit.members){
      const times=(seen.get(member.name)||0)+1;
      seen.set(member.name,times);
      member.key=`c/${unit.id}/${member.name}${times>1?'~'+times:''}`;
    }
  }

  const groupsOf=module=>{
    const mine=units.filter(one=>one.module===module.id),listed=new Set();
    const groups=module.groups.map(({title,units:names})=>({title,units:names.map(name=>{
      const unit=byName.get(name);
      if(unit?.module===module.id){listed.add(unit);return unit;}
      return {id:name,planned:true};
    })}));
    const rest=mine.filter(one=>!listed.has(one));
    if(rest.length)groups.push({title:groups.length?'묶음에 없음':'',units:rest});
    return groups;
  };

  // 주석. 가리키는 이름이 있으면 링크로 만든다.
  const tell=(parts,unit)=>parts.map(part=>{
    if(part.text!==undefined)return esc(part.text);
    if(part.code!==undefined)return `<code>${esc(part.code)}</code>`;
    const name=bare(part.ref),cut=name.lastIndexOf('.'),inner=`<code>${esc(part.ref)}</code>`,known=byName.get(part.ref)||byName.get(name);
    if(known)return link('c/'+known.id,inner);
    if(mods.has(part.ref))return link('m/'+part.ref,inner);
    const owner=cut<0?unit:byName.get(name.slice(0,cut)),found=owner?.members.find(one=>last(one.name)===name.slice(cut+1));
    if(found)return link(found.key,inner);
    return inner;
  }).join('');

  // 구조도
  const names=module=>groupsOf(module).map(({title,units:list})=>`<div class="group">${title?`<h4>${esc(title)}</h4>`:''}<ul>${list.map(unit=>unit.planned
    ?`<li data-unit="${esc(unit.id)}" class="planned"><span class="one" title="아직 코드가 없다"><i class="n"></i><code>${esc(unit.id)}</code><span class="job">아직 만들지 않았다</span></span></li>`
    :`<li data-unit="${esc(unit.id)}">${link('c/'+unit.id,`<i class="n"></i><code>${esc(unit.id)}</code><span class="job">${esc(plain(unit.purpose))||'설명이 없다'}</span>`,` class="one" title="${esc(plain(unit.purpose))}"`)}</li>`).join('')}</ul></div>`).join('');
  const some=id=>{const {names:list,rest}=map.brief.get(id);return `<div class="group"><ul>${list.map(name=>{const unit=byId.get(name);return `<li data-unit="${esc(name)}"${unit?'':' class="planned"'}>${unit
    ?link('c/'+name,`<i class="n"></i><code>${esc(name)}</code><span class="job">${esc(plain(unit.purpose))||'설명이 없다'}</span>`,` class="one" title="${esc(plain(unit.purpose))}"`)
    :`<span class="one"><i class="n"></i><code>${esc(name)}</code><span class="job">아직 만들지 않았다</span></span>`}</li>`;}).join('')}<li class="rest">${link('m/'+id,`외 ${rest}개`,' class="one"')}</li></ul></div>`;};
  const card=({id},kind='')=>{
    const module=mods.get(id);
    return `<section class="card ${kind} ${module.planned?'soon':''}" data-module="${esc(id)}" style="flex-grow:${letters({names:map.names.get(id)})}"><div class="head"><h3>${link('m/'+id,`${esc(module.title)}<code>${esc(id)}</code>`)}${module.planned?'<em>만드는 중</em>':''}</h3>`+
      `<p class="does">${esc(module.does)||'하는 일이 적혀 있지 않다'}</p><p class="not">${esc(module.avoids)}</p></div><div class="names">${map.brief.has(id)?some(id):names(module)}</div>`+'</section>';
  };
  const band=(rows,kind)=>rows.map((row,i)=>`<div class="row band">${row.map(one=>card(one,kind==='top'&&!i&&row.length===1?'dark':kind==='bottom'?'base':'plain')).join('')}</div>`).join('');
  const region=one=>`<div class="region ${one.tone?'t'+((one.tone-1)%6+1):''}">${one.title&&!(one.ids.length===1&&mods.get(one.ids[0]).title===one.title)?`<h2>${esc(one.title)}</h2>`:''}${one.rows.map(row=>`<div class="row">${row.map(module=>card(module)).join('')}</div>`).join('')}</div>`;
  const regions=map.lines.map(line=>`<div class="regions" style="grid-template-columns:${line.map(one=>`minmax(0,${one.width}fr)`).join(' ')}">${line.map(region).join('')}</div>`).join('');
  const total=units.reduce((sum,one)=>sum+one.lines,0),states=new Set(map.arrows.map(one=>one.state)),hasPlans=states.has('planned')||modules.some(one=>one.planned);
  const views=[['glance','한눈에'],['jobs','맡은 일까지'],...flows.map((flow,i)=>['flow'+i,flow.title])];
  const legend=['<li><svg width="30" height="10"><path d="M0 5H22"/><path class="tip" d="M30 5l-9-4.5v9z"/></svg>쓰는 쪽에서 쓰이는 쪽으로. 아래는 위를 모른다</li>',
    map.arrows.length?'<li class="out"><svg width="30" height="10"><path d="M0 5H22"/><path class="tip" d="M30 5l-9-4.5v9z"/></svg>가리킨 모듈이 쓰는 것</li><li class="in"><svg width="30" height="10"><path d="M0 5H22"/><path class="tip" d="M30 5l-9-4.5v9z"/></svg>가리킨 모듈을 쓰는 곳</li>':'',
    map.arrows.some(one=>!one.shown)?'<li>다른 화살표로 이어지는 것은 줄였다. 모듈을 가리키면 전부 보인다</li>':'',
    hasPlans?'<li class="planned"><svg width="30" height="10"><path d="M0 5H30"/></svg>점선은 아직 만들지 않은 것</li>':'',
    states.has('wrong')?'<li class="wrong"><svg width="30" height="10"><path d="M0 5H30"/></svg>빨간 선은 적지 않은 연결</li>':'',
    states.has('back')?'<li class="wrong"><svg width="30" height="10"><path d="M0 5H30"/></svg>거꾸로 가는 연결. 끊으면 서로 물고 도는 것이 풀린다</li>':'',
    states.has('idle')?'<li class="idle"><svg width="30" height="10"><path d="M0 5H30"/></svg>흐린 선은 적었지만 아무도 안 쓰는 연결</li>':''].join('');
  const mapPage=`<article class="page" data-key="" data-title="구조도"><header class="top"><div><h1>${esc(config.title)} 구조도</h1><p>모듈 ${modules.length}개, 클래스와 파일 ${units.length}개, 코드 ${total.toLocaleString('ko')}줄. 이름을 누르면 안에 뭐가 있는지 나온다.${problems.length?` ${link('problems',`고칠 것 ${problems.length}개`,' class="alarm"')}`:''}</p></div>
<div class="views" role="group" aria-label="보는 방법">${views.map(([view,words])=>`<button type="button" data-view="${view}" aria-pressed="${view==='glance'}">${esc(words)}</button>`).join('')}</div></header>
<ul class="said" data-for="glance jobs">${legend}</ul>${flows.map((flow,i)=>`<ol class="said" data-for="flow${i}" hidden>${flow.steps.map((step,n)=>`<li data-units="${esc(JSON.stringify(step.units.map(name=>byName.get(name)?.id??name)))}"><i class="n">${n+1}</i><span>${esc(step.does)}</span></li>`).join('')}</ol>`).join('')}
<div class="wide"><div class="map glance${map.brief.size?' many':''}" style="max-width:${map.wide}px">${band(map.top,'top')}${regions}${band(map.bottom,'bottom')}<svg class="arrows" aria-hidden="true"></svg></div></div></article>`;

  // 모듈 한 장
  const ties=(id,forwards)=>{
    const rows=order.map(other=>{
      if(other.id===id)return '';
      const pairs=links.filter(one=>byId.get(forwards?one.from:one.to).module===id&&byId.get(forwards?one.to:one.from).module===other.id);
      if(!pairs.length)return '';
      const from=new Map();
      for(const one of pairs)from.set(one.from,[...from.get(one.from)||[],one]);
      const state=map.arrows.find(one=>one.from===(forwards?id:other.id)&&one.to===(forwards?other.id:id))?.state;
      return `<details><summary>${link('m/'+other.id,`${esc(other.title)}<code>${esc(other.id)}</code>`)}<span>클래스 ${from.size}개</span>${state==='wrong'?'<em class="alarm">적지 않은 연결</em>':''}</summary><ul>${[...from].map(([name,list])=>
        `<li>${link('c/'+name,esc(name))} → ${list.map(one=>link('c/'+one.to,esc(one.to),wrongUnits.has(one.from+'>'+one.to)?' class="alarm"':'')).join(', ')}</li>`).join('')}</ul></details>`;
    }).join('');
    return rows||'<p class="none">없음</p>';
  };
  const count=unit=>Object.keys(WORDS).map(kind=>[WORDS[kind],unit.members.filter(one=>one.kind===kind&&!isInside(one)).length]).filter(([,n])=>n).map(([words,n])=>`${words} ${n}`).join(', ');
  const modulePage=module=>`<article class="page ${tone.get(module.id)||''}" data-key="m/${esc(module.id)}" data-title="${esc(module.title)}" hidden><p class="crumb">${link('','구조도')}${module.area?' / '+esc(module.area):''}</p>
<h1>${esc(module.title)}<code>${esc(module.id)}</code>${module.planned?'<em>만드는 중</em>':''}</h1><p class="lead">${module.does?esc(module.does)+'.':'하는 일이 적혀 있지 않다.'} <span>${module.avoids?esc(module.avoids)+'.':''}</span></p><p class="about">${tell(module.about)}</p><p class="facts"><code>${esc(module.folder)}/</code></p>
<div class="ties"><section><h2>이 모듈을 쓰는 곳</h2>${ties(module.id,false)}</section><section><h2>이 모듈이 쓰는 것</h2>${ties(module.id,true)}</section></div>${groupsOf(module).map(({title,units:list})=>`<h2>${esc(title||'클래스')}</h2><ul class="classes">${list.map(unit=>unit.planned
    ?`<li class="planned"><code>${esc(unit.id)}</code><div><p>아직 만들지 않았다</p></div><span class="counts"></span></li>`
    :`<li>${link('c/'+unit.id,`<code>${esc(unit.id)}</code>`)}<div><strong>${tell(unit.purpose,unit)}</strong><p>${tell(unit.about,unit)}</p></div><span class="counts">${count(unit)}<br>${unit.lines}줄</span></li>`).join('')}</ul>`).join('')}</article>`;

  // 클래스 한 장
  const signature=(member,unit)=>{
    const said=member.head.plain,short=said.length>200?said.slice(0,196).trimEnd()+'…':said,name=last(member.name);
    let isDone=false;
    if(!member.isThere||!/^[\p{L}\p{N}_$]+$/u.test(name))return `<b>${esc(member.name)}</b>`;
    // 처음 나온 이름만 굵게 쓰고, 다른 클래스의 이름은 링크로 만든다.
    return short.split(/([\p{L}_$][\p{L}\p{N}_$]*)/u).map((word,i)=>{
      if(!(i%2))return esc(word);
      if(!isDone&&word===name){isDone=true;return `<b>${esc(word)}</b>`;}
      return byName.has(word)&&byName.get(word)!==unit&&byName.get(word).kind==='class'?link('c/'+byName.get(word).id,esc(word)):`<span class="value">${esc(word)}</span>`;
    }).join('');
  };
  const memberRow=(member,unit)=>`<details class="member" data-key="${esc(member.key)}"><summary><span class="sig">${signature(member,unit)}</span><span class="told">${tell(member.comment,unit)}</span></summary>${member.params.length?`<dl class="params">${member.params.map(one=>`<dt><code>${esc(one.name)}</code></dt><dd>${esc(one.comment)}</dd>`).join('')}</dl>`:''}<p class="where"><code>${esc(member.file)}:${member.line}</code></p></details>`;
  const neighbours=list=>{
    const rows=order.map(module=>{
      const mine=list.filter(id=>byId.get(id).module===module.id);
      return mine.length?`<li><span>${esc(module.title)}</span> ${mine.sort().map(id=>link('c/'+id,esc(id))).join(', ')}</li>`:'';
    }).join('');
    return rows||'<li class="none">없음</li>';
  };
  const unitPage=unit=>{
    const own=unit.members.filter(isInside),parts=[['event','생긴 일을 밖에 알린다'],['var',''],['func','']].map(([kind,note])=>[WORDS[kind],note,unit.members.filter(one=>one.kind===kind&&!isInside(one))]);
    const module=mods.get(unit.module);
    return `<article class="page ${tone.get(unit.module)||''}" data-key="c/${esc(unit.id)}" data-title="${esc(unit.id)}" hidden><p class="crumb">${link('','구조도')}${module?' / '+link('m/'+module.id,esc(module.title)):''}</p>
<h1 class="class">${esc(unit.id)}</h1><p class="lead">${tell(unit.purpose,unit)||'설명이 없다'}</p>${unit.avoids.length?`<p class="avoids"><b>하지 않는 일</b>${tell(unit.avoids,unit)}</p>`:''}${unit.about.length?`<p class="about">${tell(unit.about,unit)}</p>`:''}
<p class="facts"><code>${unit.files.map(esc).join(', ')}</code>${unit.kind==='file'?'<span>파일</span>':''}<span>${unit.lines}줄</span></p>
<div class="ties"><section><h2>쓰이는 곳</h2><ul>${neighbours((usedBy.get(unit.id)||[]).map(one=>one.from))}</ul></section><section><h2>쓰는 클래스</h2><ul>${neighbours((uses.get(unit.id)||[]).map(one=>one.to))}</ul></section></div>${parts.filter(([,,list])=>list.length).map(([title,note,list])=>
      `<section class="part"><h2>${esc(title)}<span>${list.length}</span></h2>${note?`<p>${esc(note)}</p>`:''}${list.map(one=>memberRow(one,unit)).join('')}</section>`).join('')}${own.length?
      `<details class="part own"><summary><h2>안에서만 쓰는 것<span>${own.length}</span></h2><p>밖에서 부르지 않는다</p></summary>${own.map(one=>memberRow(one,unit)).join('')}</details>`:''}</article>`;
  };
  const problemPage=problems.length?`<article class="page" data-key="problems" data-title="고칠 것" hidden><p class="crumb">${link('','구조도')}</p><h1>고칠 것 ${problems.length}개</h1><ul class="problems">${problems.map(one=>
    `<li><strong>${esc(one.message)}</strong><p>${esc(one.fix)}</p><code>${esc(one.file)}:${one.line}</code></li>`).join('')}</ul></article>`:'';

  // 왼쪽 목록과 찾기
  const tree=`<ul><li class="home">${link('','구조도')}</li>${problems.length?`<li class="home alarm">${link('problems',`고칠 것 ${problems.length}개`)}</li>`:''}${order.map(module=>`<li class="${tone.get(module.id)||''}" data-branch="${esc(module.id)}">${link('m/'+module.id,`${esc(module.title)}<code>${esc(module.id)}</code>`)}<ul>${groupsOf(module).flatMap(one=>one.units).filter(one=>!one.planned).map(unit=>`<li>${link('c/'+unit.id,esc(unit.id))}</li>`).join('')}</ul></li>`).join('')}</ul>`;
  const index=[...order.map(one=>[one.id,'m/'+one.id,'모듈',`${one.title}. ${one.does}`,'']),...units.map(one=>[one.id,'c/'+one.id,one.kind==='file'?'파일':'클래스',plain(one.purpose),'']),
    ...units.flatMap(unit=>unit.members.map(one=>[one.name,one.key,WORDS[one.kind],plain(one.comment),unit.id]))];
  const data={title:config.title,index,arrows:map.arrows,tones:Object.fromEntries(tone)};
  const today=new Date(),when=config.keepOutput?'':`<p class="when">${today.getFullYear()}년 ${today.getMonth()+1}월 ${today.getDate()}일 코드로 만듦</p>`;
  return `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><meta name="made-from" content="${project.stamp}"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(config.title)} 구조도</title><style>${template('page.css')}</style></head><body>
<nav aria-label="모듈과 클래스"><a class="name" href="#">${esc(config.title)}</a><label for="search">찾기</label><input id="search" type="search" placeholder="클래스, 함수, 설명" autocomplete="off">
<ul id="found" hidden></ul><div id="tree">${tree}</div>${when}</nav>
<main>${mapPage}${problemPage}${order.map(modulePage).join('')}${units.map(unitPage).join('')}</main>
<script type="application/json" id="data">${JSON.stringify(data).replace(/</g,'\\u003c')}</script><script>${template('page.js')}</script></body></html>
`;
}

module.exports={render};
