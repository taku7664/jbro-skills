'use strict';

// 명령줄 입구. check와 review와 json은 아무 파일도 쓰지 않는다.
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {load,writable,portable}=require('./project');
const {check,split,readBaseline,BASELINE}=require('./check');
const {every,plain}=require('./words');

const HELP=`사용법: node code-manager.js 명령 프로젝트폴더 [옵션]
  init      설정과 폴더 설명의 틀을 보여 준다. --write를 붙이면 만든다
            --language gdscript|csharp  --roots 폴더,폴더  --modules 폴더,폴더
  check     규격에 맞는지 본다. 어긋나면 종료 코드 1. --all 전부 보기, --json
  build     구조도와 위키를 만든다
  baseline  지금 있는 문제를 적어 두고 새로 생긴 것만 잡는다. --write를 붙이면 저장한다
  review    메서드는 바뀌었는데 설명이 그대로인 곳을 찾는다. 뒤에 비교할 커밋을 적는다
  json      읽은 내용을 공통 형식으로 내보낸다`;

function options(args){
  const given={_:[]};
  for(let i=0;i<args.length;i++){
    if(!args[i].startsWith('--')){given._.push(args[i]);continue;}
    const [name,value]=args[i].slice(2).split('=');
    if(['write','all','json'].includes(name))given[name]=true;
    else if(['language','roots','modules'].includes(name))given[name]=value??args[++i];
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

function runCheck(root,given){
  const project=load(root),problems=check(project),{fresh,old,gone}=split(problems,readBaseline(project.root));
  if(given.json)console.log(JSON.stringify({ok:!fresh.length,problems:fresh,known:old.length,solved:gone,unresolved:project.unresolved,notRead:project.notRead},null,1));
  else{
    if(fresh.length)console.error(show(fresh,given.all));
    if(given.all)for(const one of project.unresolved)console.error(`못 가린 연결: ${one.from}.${one.at}의 ${one.name}. 이 중 하나다: ${one.among.join(', ')}`);
    if(given.all)for(const one of project.notRead)console.error(`읽지 않은 곳: ${one.file}:${one.line} ${one.why}`);
    const facts=[`모듈 ${project.modules.length}개`,`클래스 ${project.units.length}개`];
    if(old.length)facts.push(`전부터 있던 문제 ${old.length}개`);
    if(project.unresolved.length)facts.push(`이름이 겹쳐 못 가린 연결 ${project.unresolved.length}개`);
    if(project.notRead.length)facts.push(`읽지 않은 #else 갈래 ${project.notRead.length}개`);
    if(gone.length)facts.push(`해결돼서 ${BASELINE}에서 뺄 수 있는 것 ${gone.length}개`);
    (fresh.length?console.error:console.log)(`${fresh.length?`고칠 것 ${fresh.length}개`:'규격에 맞음'} (${facts.join(', ')})`);
  }
  return fresh.length?1:0;
}

function runBuild(root){
  const project=load(root),problems=check({...project,config:{...project.config,keepOutput:false}}),{fresh}=split(problems,readBaseline(project.root));
  const page=require('./wiki').render(project,fresh),file=writable(project.root,project.config.output);
  if(fs.existsSync(file)&&!/<meta name="made-from"/.test(fs.readFileSync(file,'utf8')))throw Error(`다른 파일이 있어서 덮어쓰지 않았습니다. ${project.config.output}`);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,page);
  console.log(`만든 파일: ${project.config.output} (모듈 ${project.modules.length}개, 클래스 ${project.units.length}개, ${Math.round(Buffer.byteLength(page)/1024)}KB)`);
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
  const git=args=>execFileSync('git',['-C',project.root,...args],{encoding:'utf8',maxBuffer:64*1024*1024,stdio:['ignore','pipe','pipe']});
  git(['rev-parse','--verify','--quiet',base+'^{commit}']);
  const prefix=git(['rev-parse','--show-prefix']).trim();
  const changed=new Set(git(['diff','--name-only','-z','--relative',base,'--','.']).split('\0').filter(Boolean));
  const rows=[],code=text=>project.reader.mask(text,true).replace(/\s+/g,'');
  for(const file of new Set(project.units.flatMap(one=>one.files))){
    if(!changed.has(file))continue;
    let before;
    try{before=project.reader.read(file,git(['show',base+':'+prefix+file]).replace(/\r\n?/g,'\n')).units;}catch{continue;}
    for(const old of before){
      const unit=project.units.find(one=>one.files.includes(file)&&one.name===old.name&&(one.space||'')===(old.space||''));
      if(!unit)continue;
      const olds=new Map([...every(old.members)].map(([place,one])=>[place+(one.overload||''),one]));
      for(const [place,one] of every(unit.members)){
        const was=olds.get(place+(one.overload||''));
        if(was&&one.kind!=='class'&&plain(one.comment)&&plain(was.comment)===plain(one.comment)&&code(was.source)!==code(one.source))
          rows.push(`${one.file||unit.file}:${one.line} ${unit.id}.${place}: ${plain(one.comment)}`);
      }
    }
  }
  console.log(rows.length?`코드가 바뀌었는데 설명은 그대로인 곳 ${rows.length}개. 설명이 아직 맞는지 읽어 본다\n${rows.join('\n')}`:'코드만 바뀌고 설명이 그대로인 곳이 없다');
  return 0;
}

function main(args){
  const given=options(args),[command,root]=given._;
  if(!command||!root){console.error(HELP);return 2;}
  if(command==='check')return runCheck(root,given);
  if(command==='build')return runBuild(root);
  if(command==='baseline')return runBaseline(root,given);
  if(command==='review')return runReview(root,given);
  if(command==='json'){console.log(JSON.stringify(portable(load(root)),null,1));return 0;}
  if(command==='init')return require('./init').init(root,given);
  console.error(HELP);
  return 2;
}

if(require.main===module){
  // 종료 코드 1은 규격이 안 맞음, 2는 검사를 하지 못함이다.
  try{process.exitCode=main(process.argv.slice(2));}
  catch(error){console.error(error.message);process.exitCode=2;}
}
module.exports={main};
