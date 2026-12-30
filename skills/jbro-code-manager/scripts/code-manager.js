'use strict';

// @file code-manager.js: 명령줄 입구. check, review, json은 아무 파일도 쓰지 않는다
// 실행 예시: node code-manager.js check 프로젝트폴더
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {load,writable,portable,decode}=require('./project');
const {check,coverage,split,readBaseline,BASELINE}=require('./check');
const {read}=require('./headers');
const {plain,parts}=require('./words');

const HELP=`사용법: node code-manager.js 명령 프로젝트폴더 [옵션]
  init      설정과 폴더 설명의 틀을 보여 준다. --write를 붙이면 만든다
            --roots 폴더,폴더  --modules 폴더,폴더
  check     규격에 맞는지 본다. 어긋나면 종료 코드 1. --all 전부 보기, --json
  build     구조도와 위키를 만든다
            설정 파일이 없는 작은 폴더면 check와 build에 --roots 폴더,폴더를 붙인다
  baseline  지금 있는 문제를 적어 두고 새로 생긴 것만 잡는다. --write를 붙이면 저장한다
  review    코드는 바뀌었는데 설명이 그대로인 곳을 찾는다. 뒤에 비교할 커밋을 적는다
  json      읽은 내용을 공통 형식으로 내보낸다`;

function options(args){
  const given={_:[]};
  for(let i=0;i<args.length;i++){
    if(!args[i].startsWith('--')){given._.push(args[i]);continue;}
    const [name,value]=args[i].slice(2).split('=');
    if(['write','all','json'].includes(name))given[name]=true;
    else if(['roots','modules'].includes(name))given[name]=value??args[++i];
    else throw Error(`모르는 옵션입니다. --${name}`);
  }
  return given;
}

const show=(problems,all)=>{
  const shown=all?problems:problems.slice(0,40);
  const lines=shown.map(one=>`${one.file}:${one.line} ${one.message}\n    고칠 방법: ${one.fix}`);
  if(shown.length<problems.length)lines.push(`외 ${problems.length-shown.length}개. --all로 전부 본다`);
  return lines.join('\n');
};

// 무엇을 어디까지 봤는지. 검사기가 없는 언어와 안 읽은 파일을 숨기지 않는다.
function scope({languages,others}){
  const bare=languages.filter(one=>!one.hasChecker).map(one=>one.title),lines=[`읽은 파일: ${languages.map(one=>`${one.title} ${one.files}개`).join(', ')||'없음'}${others.length?`. 모르는 확장자라 안 읽은 파일 ${others.length}개`:''}`];
  if(bare.length)lines.push(`검사기가 없는 언어: ${bare.join(', ')}. 헤더가 빠진 함수나 변수는 못 찾는다`);
  return lines.join('\n');
}

const rootsOf=given=>given.roots?given.roots.split(',').map(one=>one.trim()).filter(Boolean):null;

function runCheck(root,given){
  const project=load(root,{roots:rootsOf(given)}),problems=check(project),{fresh,old,gone}=split(problems,readBaseline(project.root)),seen=coverage(project);
  if(given.json){console.log(JSON.stringify({ok:!fresh.length,problems:fresh,known:old.length,solved:gone,unresolved:project.unresolved,...seen},null,1));return fresh.length?1:0;}
  const say=fresh.length?console.error:console.log,facts=[`모듈 ${project.modules.length}개`,`클래스와 파일 ${project.units.length}개`];
  if(fresh.length)say(show(fresh,given.all));
  if(given.all){
    for(const one of project.unresolved)say(`못 가린 연결: ${one.from}.${one.at}의 ${one.name}. 이 중 하나다: ${one.among.join(', ')}`);
    for(const one of seen.skipped)say(`읽지 않은 곳: ${one.file}:${one.line} ${one.why}`);
    if(seen.others.length)say(`안 읽은 파일: ${[...seen.others.reduce((all,file)=>all.set(path.posix.extname(file)||path.posix.basename(file),(all.get(path.posix.extname(file)||path.posix.basename(file))||0)+1),new Map())].map(([name,count])=>`${name} ${count}개`).join(', ')}`);
  }
  if(old.length)facts.push(`전부터 있던 문제 ${old.length}개`);
  if(project.unresolved.length)facts.push(`이름이 겹쳐 못 가린 연결 ${project.unresolved.length}개`);
  if(seen.skipped.length)facts.push(`읽지 않은 #else 갈래 ${seen.skipped.length}개`);
  if(gone.length)facts.push(`해결돼서 ${BASELINE}에서 뺄 수 있는 것 ${gone.length}개`);
  say(scope(seen));
  say(`${fresh.length?`고칠 것 ${fresh.length}개`:'규격에 맞음'} (${facts.join(', ')})`);
  return fresh.length?1:0;
}

function runBuild(root,given){
  const project=load(root,{roots:rootsOf(given)}),problems=check({...project,config:{...project.config,keepOutput:false}}),{fresh}=split(problems,readBaseline(project.root));
  const page=require('./wiki').render(project,fresh),file=writable(project.root,project.config.output);
  if(fs.existsSync(file)&&!/<meta name="made-from"/.test(fs.readFileSync(file,'utf8')))throw Error(`다른 파일이 있어서 덮어쓰지 않았습니다. ${project.config.output}`);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,page);
  console.log(`만든 파일: ${project.config.output} (모듈 ${project.modules.length}개, 클래스와 파일 ${project.units.length}개, ${Math.round(Buffer.byteLength(page)/1024)}KB)`);
  if(fresh.length)console.error(show(fresh)+`\n고칠 것 ${fresh.length}개. 구조도에 빨갛게 표시했다`);
  return fresh.length?1:0;
}

function runBaseline(root,given){
  const project=load(root),problems=check(project),before=readBaseline(project.root);
  const hard=problems.filter(one=>['unread','module','stale'].includes(one.code));
  if(hard.length)throw Error(`이것부터 고쳐야 저장할 수 있습니다.\n${show(hard)}`);
  // 한 번 만든 목록은 줄어들기만 한다.
  const items=Object.fromEntries((before?split(problems,before).old:problems).map(one=>[one.key,one.hash||'']).sort(([a],[b])=>a<b?-1:1));
  const count=Object.keys(items).length;
  if(!given.write){console.log(`${before?`${before.size}개에서 ${count}개로 줄인다`:`${count}개를 적어 둔다`}. 저장하려면 --write를 붙인다`);return 0;}
  fs.writeFileSync(writable(project.root,BASELINE),JSON.stringify({about:'전부터 있던 문제. 새로 더하지 않는다.',items},null,1)+'\n');
  console.log(`${BASELINE}에 ${count}개를 적었다`);
  return 0;
}

// 내용이 바뀌었는데 설명이 그대로면 틀린 설명일 수 있다. 실패가 아니라 다시 읽어 볼 목록이다.
function runReview(root,given){
  const project=load(root),base=given._[2];
  if(!base||base.startsWith('-'))throw Error('비교할 커밋을 적으세요. 예: review . main');
  const git=(args,encoding='utf8')=>execFileSync('git',['-C',project.root,...args],{encoding,maxBuffer:64*1024*1024,stdio:['ignore','pipe','pipe']});
  git(['rev-parse','--verify','--quiet',base+'^{commit}']);
  const prefix=git(['rev-parse','--show-prefix']).trim();
  const changed=new Set(git(['diff','--name-only','-z','--relative',base,'--','.']).split('\0').filter(Boolean));
  const rows=[],tight=text=>text.replace(/\s+/g,'');
  for(const [file,now] of project.reads){
    if(!changed.has(file))continue;
    let before;
    try{before=read(file,decode(git(['show',base+':'+prefix+file],'buffer')),now.lang);}catch{continue;}
    const olds=new Map(before.units.flatMap(unit=>unit.members.map(one=>[unit.name+'\0'+one.name,one])));
    for(const unit of project.units)for(const one of unit.members){
      const was=one.file===file&&olds.get(unit.name+'\0'+one.name);
      if(was&&was.comment&&plain(parts(was.comment))===plain(one.comment)&&tight(was.code)!==tight(one.code))rows.push(`${one.file}:${one.line} ${unit.id}.${one.name}: ${plain(one.comment)}`);
    }
  }
  console.log(rows.length?`코드가 바뀌었는데 설명은 그대로인 곳 ${rows.length}개. 설명이 아직 맞는지 읽어 본다\n${rows.join('\n')}`:'코드만 바뀌고 설명이 그대로인 곳이 없다');
  return 0;
}

// @func main: 명령 하나를 실행하고 종료 코드를 돌려준다. 0은 통과, 1은 고칠 것 있음, 2는 검사하지 못함이다
function main(args){
  if(['--help','-h','help'].includes(args[0])){console.log(HELP);return 0;}
  const given=options(args),[command,root]=given._;
  if(!command||!root){console.error(HELP);return 2;}
  if(command==='check')return runCheck(root,given);
  if(command==='build')return runBuild(root,given);
  if(command==='baseline')return runBaseline(root,given);
  if(command==='review')return runReview(root,given);
  if(command==='json'){console.log(JSON.stringify(portable(load(root)),null,1));return 0;}
  if(command==='init')return require('./init').init(root,given);
  console.error(HELP);
  return 2;
}

if(require.main===module){
  try{process.exitCode=main(process.argv.slice(2));}
  catch(error){console.error(error.message);process.exitCode=2;}
}
module.exports={main};
