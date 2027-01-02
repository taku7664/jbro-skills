'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {extract,parse,videoId,seconds,stamp,label,tracks,pick,cues,transcript}=require('../skills/jbro-youtube/scripts/extract');
const id='abcdefghij_',url='https://www.youtube.com/watch?v='+id;
const caption=(lang,extra='')=>[{ext:'json3',url:'https://example.test/c?lang='+lang+extra}];
const base={id,title:'제목',channel:'채널',upload_date:'20260102',duration:100,language:'en',live_status:'not_live',
  url:'https://signed.test/stream?sig=SECRET',width:1920,height:1080,http_headers:{'User-Agent':'agent'},formats:[],
  subtitles:{},automatic_captions:{'en-orig':caption('en'),en:caption('en'),ko:caption('en','&tlang=ko')}};

function sandbox(t) {
  const dir=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'youtube-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true}));
  return dir;
}
// 네트워크 없이 yt-dlp, ffmpeg, ffprobe의 파일 생성과 종료 상태만 흉내 낸다.
function tools({info=base,events=[{tStartMs:1000,dDurationMs:1000,segs:[{utf8:'hello'}]}],length=100,scenes=[],frame=()=>({code:0})}={}) {
  const calls=[];
  const run=async(command,args)=>{
    calls.push([command,...args]);
    const ok=(stdout='')=>({code:0,stdout,stderr:''});
    const target=()=>args[args.indexOf('-o')+1];
    if(command==='yt-dlp') {
      if(args.includes('-J')) return ok(JSON.stringify(info));
      if(args.includes('--skip-download'))
        fs.writeFileSync(target().replace('%(ext)s',args[args.indexOf('--sub-langs')+1]+'.json3'),JSON.stringify({events}));
      else fs.writeFileSync(target().replace('%(ext)s',args.includes('mp3') ? 'mp3' : args.includes('-x') ? 'm4a' : 'mp4'),'media');
      return ok();
    }
    if(command==='ffprobe') return ok(JSON.stringify({format:{duration:String(length)},
      streams:[{codec_type:'video',codec_name:'h264',width:1920,height:1080},{codec_type:'audio',codec_name:'aac'}]}));
    if(args.includes('null')) return ok(scenes.map(s=>'frame:0 pts:1 pts_time:'+s).join('\n'));
    const result={stdout:'',stderr:'',...frame(Number(args[args.indexOf('-ss')+1]))};
    if(!result.code && !result.empty) fs.writeFileSync(args.at(-1),'image');
    return result;
  };
  return {run,calls};
}

test('영상 하나의 유튜브 링크만 받고 주소를 다시 만든다',()=>{
  for(const ok of [url,url+'&list=PL1&t=3','https://youtu.be/'+id+'?t=3','https://m.youtube.com/shorts/'+id,
    'https://youtube.com/live/'+id,'https://www.youtube-nocookie.com/embed/'+id]) assert.equal(videoId(ok),id);
  for(const bad of ['abc','--exec=x','file:///'+id,'https://youtube.com/playlist?list=PL1','https://youtube.com/@name',
    'https://youtube.com.evil.test/watch?v='+id,'https://evil.test/watch?v='+id,url+'x','ftp://youtu.be/'+id])
    assert.throws(()=>videoId(bad),/유튜브/,bad);
});

test('시점을 읽고 표시하며 잘못된 형식은 거부한다',()=>{
  for(const [text,value] of [['83',83],['1:23',83],['75:30',4530],['1:02:03.5',3723.5],['0:00',0]]) assert.equal(seconds(text),value);
  for(const bad of ['','1:60','1:5','-1','1:2:3:4','1e3','1:00:5','a']) assert.throws(()=>seconds(bad),/시점/,bad);
  assert.equal(stamp(3723.5),'01-02-03.500');
  assert.equal(stamp(59.9996),'00-01-00');
  assert.equal(label(3723.5),'1:02:03');
  assert.equal(label(83),'1:23');
});

test('종류에 맞지 않거나 모순된 옵션은 실행 전에 거부한다',()=>{
  const bad=(args,pattern)=>assert.throws(()=>parse([args[0],url,...args.slice(1)]),pattern,args.join(' '));
  bad(['clip'],/사용법/);
  bad(['video'],/--out/);
  bad(['audio','--out','x','--height','720'],/사용법/);
  bad(['audio','--out','x','--format','wav'],/m4a/);
  bad(['frames','--out','x'],/하나만/);
  bad(['frames','--out','x','--at','1','--every','2'],/하나만/);
  bad(['frames','--out','x','--at','1','--range','0-2'],/함께/);
  bad(['frames','--out','x','--scene','1'],/0과 1/);
  bad(['frames','--out','x','--every','0'],/--every/);
  bad(['video','--out','x','--range','2:00-1:00'],/뒤여야/);
  bad(['video','--out','x','--range','1:00'],/구간/);
  bad(['video','--out','x','--height','1080,fps'],/--height/);
  bad(['transcript','--out','x','--lang','.*'],/언어/);
  assert.deepEqual(parse(['frames',url,'--out','x','--at','5, 1:00,5']).at,[5,60]);
});

test('제작자 자막을 우선하고 기계 번역은 원문으로 제시하지 않는다',()=>{
  assert.deepEqual(tracks(base),[{kind:'auto',key:'en-orig',lang:'en'}]);
  const info={...base,subtitles:{de:caption('de'),'en-US':caption('en-US'),live_chat:[{ext:'json'}]}};
  const all=tracks(info);
  assert.deepEqual(all.map(t=>t.lang),['de','en-US','en']);
  assert.equal(pick(all,undefined,'en').key,'en-US');
  assert.equal(pick(all,undefined,null).key,'en-US');
  assert.equal(pick(all,'de','en').key,'de');
  assert.equal(pick(all,'ko','en'),undefined);
  assert.equal(pick([],undefined,'en'),undefined);
});

test('대본은 자동 자막의 줄바꿈 이벤트를 빼고 챕터와 시점을 보존한다',()=>{
  const list=cues({events:[{tStartMs:0,dDurationMs:9},{tStartMs:1000,dDurationMs:2000,segs:[{utf8:'one'},{utf8:' two\nthree'}]},
    {tStartMs:2000,aAppend:1,segs:[{utf8:'\n'}]},{tStartMs:4000,dDurationMs:1000,segs:[{utf8:'<b>four'}]},
    {tStartMs:12000,dDurationMs:1000,segs:[{utf8:'after gap'}]},{tStartMs:61000,dDurationMs:1000,segs:[{utf8:'last'}]}]});
  assert.deepEqual(list.map(c=>c.text),['one two three','<b>four','after gap','last']);
  const text=transcript({...base,chapters:[{start_time:0,title:'처음'},{start_time:60,title:'끝\n# 가짜'}]},{lang:'en',kind:'auto'},list);
  assert.match(text,/- 게시일: 2026-01-02\n- 길이: 1:40\n- 자막: en \(자동 생성\)/);
  assert.match(text,/## 처음\n\n\[0:01\]\([^)]*&t=1s\) one two three &lt;b>four\n\n\[0:12\]/);
  assert.match(text,/## 끝 # 가짜\n\n\[1:01\]\([^)]*&t=61s\) last\n$/);
});

test('대본을 저장하고 기존 파일은 덮어쓰지 않는다',async t=>{
  const out=sandbox(t),{run}=tools();
  const result=await extract(['transcript',url,'--out',out],run);
  assert.equal(result.file,path.join(out,id,'transcript.en.md'));
  assert.deepEqual(result.subtitle,{lang:'en',kind:'auto'});
  fs.writeFileSync(result.file,'사용자 수정');
  await assert.rejects(extract(['transcript',url,'--out',out],run),/이미 있는/);
  assert.equal(fs.readFileSync(result.file,'utf8'),'사용자 수정');
  await assert.rejects(extract(['transcript',url,'--out',out,'--lang','ko'],run),/사용 가능: en\(auto\)/);
  await assert.rejects(extract(['transcript',url,'--out',out],tools({info:{...base,automatic_captions:{}}}).run),/자막이 없습니다/);
});

test('장면은 일부 실패와 한도 초과를 숨기지 않고 재생 주소를 노출하지 않는다',async t=>{
  const out=sandbox(t);
  const partial=tools({frame:time=>time===5 ? {code:1,stderr:base.url+' 403'} : time===9 ? {empty:true} : {code:0}});
  const result=await extract(['frames',url,'--out',out,'--at','1,5,9'],partial.run);
  assert.deepEqual(result.frames.map(f=>path.basename(f.file)),['00-00-01_1080p.jpg']);
  assert.deepEqual(result.failed.map(f=>f.time),['0:05','0:09']);
  assert.doesNotMatch(JSON.stringify(result),/SECRET/);

  const scene=await extract(['frames',url,'--out',out,'--scene','0.3','--range','0:10-0:50','--max','2'],
    tools({scenes:[5.5,20,30]}).run);
  assert.deepEqual(scene.frames.map(f=>path.basename(f.file)),['00-00-10_1080p.jpg','00-00-15.500_1080p.jpg']);
  assert.deepEqual(scene.truncated,{found:4,from:'0:30'});

  const again=await extract(['frames',url,'--out',out,'--every','30','--range','0:10-0:50'],tools().run);
  assert.deepEqual(again.frames.map(f=>[f.time,f.kept]),[['0:10',true],['0:40',undefined]]);
  await assert.rejects(extract(['frames',url,'--out',out,'--every','1'],tools().run),/100장/);
  await assert.rejects(extract(['frames',url,'--out',out,'--at','1:40'],tools().run),/벗어난/);
  await assert.rejects(extract(['frames',url,'--out',out,'--at','3'],tools({frame:()=>({code:1,stderr:base.url})}).run),
    error=>/저장하지 못/.test(error.message) && !/SECRET/.test(error.message));
});

test('영상과 음성은 받은 길이를 확인한 뒤에만 저장한다',async t=>{
  const out=sandbox(t);
  const clip=tools({length:30});
  const result=await extract(['video',url,'--out',out,'--range','0:10-0:40'],clip.run);
  assert.equal(path.basename(result.file),'video_00-00-10_00-00-40.mp4');
  assert.ok(clip.calls.some(c=>c.includes('*10-40')));
  await assert.rejects(extract(['audio',url,'--out',out],tools({length:30}).run),/다릅니다/);
  assert.equal(fs.existsSync(path.join(out,id,'audio.m4a')),false);
  assert.equal(path.basename((await extract(['audio',url,'--out',out,'--format','mp3'],tools().run)).file),'audio.mp3');
  for(const live_status of ['is_live','is_upcoming','post_live'])
    await assert.rejects(extract(['video',url,'--out',out],tools({info:{...base,live_status}}).run),/방송 중/);
});

test('도구가 없으면 다음 실행 방법을 찾고 실패 이유와 임시 파일 정리를 보장한다',async t=>{
  const out=sandbox(t),seen=[];
  const {run}=tools();
  const viaPython=(command,args)=>{
    seen.push(command);
    return command==='yt-dlp' ? {missing:true} : command==='python' ? run('yt-dlp',args) : run(command,args);
  };
  assert.equal((await extract(['info',url],viaPython)).source.title,'제목');
  assert.deepEqual(seen,['yt-dlp','python']);
  await assert.rejects(extract(['info',url],async()=>({missing:true})),/yt-dlp를 찾을 수/);
  await assert.rejects(extract(['info',url],async()=>({code:1,stdout:'',stderr:'WARNING: x\nERROR: Private video\n'})),/^Error: ERROR: Private video$/);
  await assert.rejects(extract(['info',url],async()=>({code:0,stdout:JSON.stringify({...base,id:'other'}),stderr:''})),/요청한 영상/);

  let temp;
  const broken=(command,args)=>{
    if(args.includes('--load-info-json')) {temp=path.dirname(args[args.indexOf('--load-info-json')+1]);return {code:1,stdout:'',stderr:'ERROR: 429'};}
    return run(command,args);
  };
  await assert.rejects(extract(['video',url,'--out',out],broken),/429/);
  assert.equal(fs.existsSync(temp),false);
  assert.deepEqual(fs.readdirSync(out),[]);
});

test('연결된 폴더를 따라가 저장하지 않는다',async t=>{
  const out=sandbox(t),other=sandbox(t);
  fs.symlinkSync(other,path.join(out,id),'junction');
  for(const args of [['transcript'],['audio'],['frames','--at','1']])
    await assert.rejects(extract([args[0],url,'--out',out,...args.slice(1)],tools().run),/일반 폴더/);
  assert.deepEqual(fs.readdirSync(other),[]);
});
