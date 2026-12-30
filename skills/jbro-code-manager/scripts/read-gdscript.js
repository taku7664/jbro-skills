'use strict';

// GDScript 파일에서 클래스, 신호, 변수, 메서드와 그 위의 ## 주석을 읽는다.
const {nameOf,squeeze,scan,avoidsOf}=require('./words');

const W='[\\p{L}\\p{N}_]';
const STARTS=new RegExp(`^(?:@${W}+(?:\\([^)]*\\))?\\s+)*(static\\s+)?(signal|const|enum|var|func|class)\\b\\s*(${W}+)?`,'u');
const HEADER=/^(?:class_name\b|extends\b|@)/;
const ENGINE={
  _ready:'화면에 놓인 뒤 한 번 실행된다.',
  _enter_tree:'화면에 들어갈 때 실행된다.',
  _exit_tree:'화면에서 빠지거나 닫힐 때 실행된다.',
  _process:'매 프레임 실행된다.',
  _physics_process:'물리 계산을 할 때마다 실행된다.',
  _draw:'화면에 그릴 때 실행된다.',
  _input:'마우스나 키 입력이 들어올 때마다 실행된다.',
  _unhandled_input:'다른 곳에서 처리하지 않은 입력이 들어올 때 실행된다.',
  _shortcut_input:'단축키가 눌렸을 때 실행된다.',
  _gui_input:'이 부품 위에서 마우스를 움직이거나 누를 때 실행된다.',
  _notification:'창이 뒤로 가는 것처럼 엔진이 알려 줄 일이 생기면 실행된다.',
};
// 화면에 놓이지 않는 것은 _ready나 _process를 엔진이 부르지 않는다.
const NOT_ON_SCREEN=new Set(['Object','RefCounted','Reference','Resource']);
const KINDS={method:'func',member:'var',constant:'const',signal:'signal',enum:'enum'};
const REFERENCE=/\[code\](.*?)\[\/code\]|\[(method|member|constant|signal|enum|param) ([^\]\s]+)\]|\[(\p{Lu}[\p{L}\p{N}_]*)\]/gu;

// 문자열과 주석을 같은 길이의 빈칸으로 바꾼다. 괄호와 이름을 셀 때 섞이지 않는다.
function mask(text,keepStrings=false){
  return scan(text,(at,next)=>{
    if(text[at]==='#'){
      const end=text.indexOf('\n',at);
      return [end<0?text.length:end,true];
    }
    if(text[at]!=='"'&&text[at]!=="'")return null;
    const quote=text.startsWith(text[at].repeat(3),at)?text[at].repeat(3):text[at];
    let end=at+quote.length;
    while(end<text.length&&!text.startsWith(quote,end)){
      if(quote.length===1&&text[end]==='\n')break;
      end+=text[end]==='\\'?2:1;
    }
    return [Math.min(text.length,text.startsWith(quote,end)?end+quote.length:end),!keepStrings];
  });
}

const depthOf=code=>{let depth=0;for(const sign of code)depth+='([{'.includes(sign)?1:')]}'.includes(sign)?-1:0;return depth;};

// 주석 안에서 가리키는 이름. 위키에서는 링크가 되고 검사에서는 실제로 있는지 본다.
function parts(text){
  const found=[];
  let at=0;
  for(const match of text.matchAll(REFERENCE)){
    if(match.index>at)found.push({text:text.slice(at,match.index)});
    if(match[1]!==undefined)found.push({code:match[1]});
    else if(match[2]==='param')found.push({param:match[3],as:match[0]});
    else if(match[2])found.push({ref:match[3],kind:KINDS[match[2]],as:match[0]});
    else found.push({ref:match[4],as:match[0]});
    at=match.index+match[0].length;
  }
  if(at<text.length)found.push({text:text.slice(at)});
  return found;
}

function read(file,text){
  const lines=text.replace(/\n+$/,'').split('\n');
  const masked=mask(text).split('\n'),plain=mask(text,true).split('\n');
  const named=text.match(new RegExp(`^class_name\\s+(${W}+)`,'mu'));
  const base=text.match(/^(?:class_name\s+\S+\s+)?extends\s+([^\s#]+)/m);
  const [purpose,about,avoids]=top(lines);
  const unit={named:!!named,name:named?named[1]:nameOf(file),kind:'class',file,line:1,extends:base?base[1]:'RefCounted',
    purpose:parts(purpose),about:parts(about),avoids:parts(avoids),purposeLine:lines.findIndex(line=>!HEADER.test(line))+1||1,
    lines:lines.filter(line=>!line.trimStart().startsWith('##')).length,members:members(lines,masked,plain,0)};
  if(base)unit.baseLine=lines.findIndex(line=>/^(?:class_name\s+\S+\s+)?extends\s/.test(line))+1;
  return {units:[unit]};
}

// 맨 위 ## 주석의 첫 문단은 용도, `하지 않는 일:`은 따로, 나머지는 설명이다. 바로 아래에 변수가 붙어 있으면 그 변수의 주석이다.
function top(lines){
  let at=0;
  while(at<lines.length&&(HEADER.test(lines[at])||!lines[at].trim()))at++;
  let end=at;
  while(end<lines.length&&lines[end].startsWith('##'))end++;
  if(end===at||end<lines.length&&lines[end].trim()&&!HEADER.test(lines[end])&&!/^#(?!#)/.test(lines[end]))return ['','',''];
  const [text,avoids]=avoidsOf(lines.slice(at,end).map(line=>line.slice(2).trim()).join('\n')),[first,...rest]=text.split('\n\n');
  return [squeeze(first),squeeze(rest.join(' ')),avoids];
}

function members(lines,masked,plain,before){
  const found=[];
  for(let at=0;at<lines.length;at++){
    const start=masked[at].trim()&&lines[at].match(STARTS);
    if(!start)continue;
    let end=at+1,depth=depthOf(masked[at]);
    while(end<lines.length&&(depth>0||/^[\t ]\s*\S/.test(lines[end])||!lines[end].trim()&&goesOn(lines,end)))depth+=depthOf(masked[end++]);
    let above=at;
    while(above&&(lines[above-1].startsWith('#')||lines[above-1].startsWith('@')&&!STARTS.test(lines[above-1])))above--;
    const notes=lines.slice(above,at).filter(line=>line.startsWith('#')&&!line.startsWith('##'));
    let told=lines.slice(above,at).filter(line=>line.startsWith('##')).map(line=>line.slice(2).trim()).join(' ');
    const beside=lines[at].slice(plain[at].trimEnd().length).match(/^\s*##\s?(.*)$/);
    if(!told&&beside)told=beside[1].trim();
    const kind=start[2],head=headOf(kind,plain.slice(at,end),masked.slice(at,end));
    const name=start[3]||(lines.slice(at,end).join('\n').slice(5).match(/[\p{L}\p{N}_]+/u)||['enum'])[0]+'…';
    const member={kind,name,line:before+at+1,static:!!start[1],inside:name.startsWith('_')&&name!=='_init',
      comment:parts(squeeze(told)),source:[...notes,...lines.slice(at,end)].join('\n').trimEnd(),
      code:masked.slice(at,end).join('\n'),...shapeOf(kind,head),members:[]};
    if(kind==='class'){
      const inner=list=>list.slice(at+1,end).map(line=>line.replace(/^(?:\t| {4})/,''));
      const base=lines[at].match(/\bextends\s+([^\s:#]+)/)||inner(lines).map(line=>line.match(/^extends\s+([^\s#]+)/)).find(Boolean);
      member.extends=base?base[1]:'RefCounted';
      member.members=members(inner(lines),inner(masked),inner(plain),before+at+1);
    }
    found.push(member);
    at=end-1;
  }
  return found;
}

function goesOn(lines,at){
  while(at<lines.length&&!lines[at].trim())at++;
  return at<lines.length&&/^[\t ]/.test(lines[at]);
}

// 선언의 첫 줄. 괄호가 여러 줄에 걸치면 이어 붙이고, 메서드는 본문을 뗀다.
function headOf(kind,plain,masked){
  if(kind==='func'){
    const code=masked.join('\n'),text=plain.join('\n');
    let at=code.indexOf('('),depth=0;
    do{depth+=code[at]==='('?1:code[at]===')'?-1:0;at++;}while(depth&&at<code.length);
    const end=code.slice(at).search(/:|\n/);
    return squeeze(text.slice(0,end<0?text.length:at+end));
  }
  let whole=plain[0],depth=depthOf(masked[0]);
  for(let at=1;at<plain.length&&depth>0;at++){whole+=' '+plain[at].trim();depth+=depthOf(masked[at]);}
  return whole.trim().replace(/:$/,'').trim();
}

const splitWants=text=>{
  const list=[''];
  let depth=0;
  for(const sign of text){
    depth+='([{'.includes(sign)?1:')]}'.includes(sign)?-1:0;
    if(sign===','&&!depth)list.push('');else list[list.length-1]+=sign;
  }
  return list.map(one=>one.trim()).filter(Boolean);
};

function shapeOf(kind,head){
  if(kind==='func'||kind==='signal'){
    const open=head.indexOf('('),close=head.lastIndexOf(')');
    const wants=open<0?[]:splitWants(head.slice(open+1,close));
    const gives=head.slice(close+1).match(/->\s*(.+)$/);
    return {params:wants,names:wants.map(one=>one.match(/^[\p{L}\p{N}_]+/u)?.[0]),returns:gives&&gives[1]!=='void'?gives[1].trim():''};
  }
  if(kind==='enum')return {value:(head.match(/\{(.*)\}/)||['',''])[1].replace(/[\s,]+$/,'').trim()};
  if(kind==='class')return {};
  const found=head.match(/(?:var|const)\s+[\p{L}\p{N}_]+\s*(?::\s*([^=]+?))?\s*(?::?=\s*(.*))?$/u)||[];
  const type=(found[1]||'').trim(),value=(found[2]||'').trim();
  return {type:type||guess(value),value};
}

// :=로 적은 변수는 값에서 형을 읽는다. 모르면 비워 둔다.
function guess(value){
  if(!value)return '';
  for(const [sign,type] of [[/^-?\d+$/,'int'],[/^-?[\d.]+$/,'float'],[/^INF$/,'float'],[/^(?:true|false)$/,'bool'],
    [/^["']/,'String'],[/^&"/,'StringName'],[/^\{/,'Dictionary'],[/^\[/,'Array']])if(sign.test(value))return type;
  const made=value.match(/^(\p{Lu}[\p{L}\p{N}_]*)(?:\.new)?\(/u);
  return made?made[1]:'';
}

// 어떤 메서드를 엔진이 부르는지는 상속을 끝까지 따라가야 안다.
function settle(units,{keepInside}){
  const byName=new Map(units.map(unit=>[unit.name,unit]));
  const root=name=>{for(let i=0;i<50&&byName.has(name);i++)name=byName.get(name).extends;return name;};
  const visit=(list,base)=>{
    for(const member of list){
      member.note=member.name==='_init'?'만들 때 한 번 실행된다.':'';
      if(member.kind==='func'&&ENGINE[member.name]&&!NOT_ON_SCREEN.has(base)){member.note=ENGINE[member.name];member.byEngine=true;member.inside=false;}
      member.needs=!(member.kind==='func'&&member.name.startsWith('_'))&&(keepInside||!member.inside);
      visit(member.members,root(member.extends||''));
    }
  };
  for(const unit of units)visit(unit.members,root(unit.extends));
}

// 씬 안 노드를 부르는 표기(%이름, $가지/이름). 같은 이름의 클래스를 쓴다는 뜻이 아니다.
const NODE_PATH=/[%$][\p{L}_][\p{L}\p{N}_]*(?:\/%?[\p{L}\p{N}_]+)*/gu;
// 코드에 나온 이름으로 누가 누구를 쓰는지 찾는다. class_name은 프로젝트에서 하나뿐이라 이름만으로 정해진다.
function connect(units,{fileText}){
  const byName=new Map(units.filter(unit=>unit.named).map(unit=>[unit.name,unit])),byFile=new Map(units.map(unit=>[unit.file,unit]));
  const auto=(fileText('project.godot').split(/^\[autoload\]$/m)[1]||'').split(/^\[/m)[0];
  for(const [,name,file] of auto.matchAll(/^([\p{L}\p{N}_]+)="\*?res:\/\/(.+?)"/gmu))
    if(byFile.has(file)&&!byName.has(name))byName.set(name,byFile.get(file));
  const links=[];
  for(const unit of units){
    const add=(other,at)=>{if(other&&other!==unit)links.push({from:unit.id,to:other.id,at});};
    if(unit.baseLine)add(byName.get(unit.extends)||byFile.get(unit.extends.replace(/^["']res:\/\/|["']$/g,'')),'extends');
    for(const member of unit.members){
      const seen=new Set();
      for(const word of member.code.replace(NODE_PATH,' ').matchAll(/(?<![\p{L}\p{N}_.])[\p{L}_][\p{L}\p{N}_]*/gu))if(byName.has(word[0]))seen.add(byName.get(word[0]));
      for(const path of member.source.matchAll(/["']res:\/\/([^"'\n]+\.gd)["']/g))if(byFile.has(path[1]))seen.add(byFile.get(path[1]));
      for(const other of seen)add(other,member.name);
    }
  }
  return {links,unresolved:[]};
}

module.exports={
  id:'gdscript',extensions:['.gd'],moduleFile:'_module.gd',
  words:{signal:'신호',var:'변수',func:'메서드',const:'상수',enum:'enum',class:'작은 클래스'},
  engine:'엔진이 부르는 메서드',insideRule:'이름이 _로 시작한다. 밖에서 부르지 않는다',
  commentLine:line=>{const found=line.match(/^\s*##?\s?(.*)$/);return found?found[1].trimEnd():null;},
  tagLine:tag=>'# '+tag,docLine:line=>('## '+line).trimEnd(),
  highlight:{text:'"(?:\\\\.|[^"\\\\\\n])*"',comment:'#[^\\n]*',words:'func|var|const|static|signal|enum|class|extends|return|if|elif|else|for|in|while|match|and|or|not|await|as|is|self|super|true|false|null|pass|break|continue|assert|void|preload'},
  howUnit:'맨 위에 ##로 용도를 적고 한 줄 비운다',howMember:'바로 위에 ##로 설명을 적는다',
  howAvoids:'맨 위 설명에 "## 하지 않는 일: "로 시작하는 줄을 적는다',
  read,settle,connect,parts,mask,
};
