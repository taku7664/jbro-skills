'use strict';

const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {spawn}=require('node:child_process');
const {parseArgs}=require('node:util');

const usage=`사용법: node extract.js <종류> <유튜브 링크> [옵션]
  info
  transcript --out DIR [--lang ko]
  frames     --out DIR (--at 0:05,1:20 | --every 30 | --scene 0.3) [--range 1:00-2:00] [--height 1080] [--max 60]
  video      --out DIR [--range 1:00-2:00] [--height 1080]
  audio      --out DIR [--range 1:00-2:00] [--format m4a|mp3]`;
const allowed={
  info:[],
  transcript:['out','lang'],
  frames:['out','at','every','scene','range','height','max'],
  video:['out','range','height'],
  audio:['out','range','format'],
};

// 재생목록이나 다른 사이트 주소가 yt-dlp로 넘어가지 않도록 영상 ID만 꺼내 주소를 다시 만든다.
function videoId(input) {
  let url;
  try {url=new URL(input);} catch {throw Error('유튜브 영상 링크를 지정하세요.');}
  const host=url.hostname.replace(/^(?:www|m|music)\./,'');
  const [first,second]=url.pathname.split('/').filter(Boolean);
  let id;
  if(host==='youtu.be') id=first;
  else if(['youtube.com','youtube-nocookie.com'].includes(host))
    id=first==='watch' ? url.searchParams.get('v') : ['shorts','live','embed'].includes(first) ? second : undefined;
  if(!/^https?:$/.test(url.protocol) || !/^[\w-]{11}$/.test(id||''))
    throw Error('영상 하나를 가리키는 유튜브 링크가 필요합니다.');
  return id;
}

function seconds(text) {
  if(!/^(?:\d+:[0-5]?\d:[0-5]\d|\d+:[0-5]\d|\d+)(?:\.\d{1,3})?$/.test(text)) throw Error('시점 형식 확인: '+text);
  return text.split(':').reduce((sum,part)=>sum*60+Number(part),0);
}

function parts(sec) {
  const ms=Math.round(sec*1000);
  return [Math.floor(ms/3600000),Math.floor(ms/60000)%60,Math.floor(ms/1000)%60,ms%1000];
}
const two=n=>String(n).padStart(2,'0');
function label(sec) {
  const [h,m,s]=parts(sec);
  return h ? h+':'+two(m)+':'+two(s) : m+':'+two(s);
}
function stamp(sec) {
  const [h,m,s,ms]=parts(sec);
  return [h,m,s].map(two).join('-')+(ms ? '.'+String(ms).padStart(3,'0') : '');
}

function positive(text,name) {
  const n=Number(text);
  if(!(n>0) || !Number.isFinite(n)) throw Error(name+' 값 확인: '+text);
  return n;
}
function whole(text,name) {
  const n=positive(text,name);
  if(!Number.isInteger(n)) throw Error(name+' 값은 정수여야 합니다: '+text);
  return n;
}

function range(text) {
  const [from,to,...rest]=text.split('-');
  if(!from || !to || rest.length) throw Error('구간 형식 확인: '+text);
  const span={start:seconds(from),end:seconds(to)};
  if(span.end<=span.start) throw Error('구간의 끝은 시작보다 뒤여야 합니다: '+text);
  return span;
}

function parse(argv) {
  const [kind,link,...rest]=argv;
  if(!Object.hasOwn(allowed,kind||'') || !link) throw Error(usage);
  const options=Object.fromEntries(allowed[kind].map(name=>[name,{type:'string'}]));
  let values;
  try {({values}=parseArgs({args:rest,options}));} catch(error) {throw Error(error.message+'\n'+usage);}
  const request={kind,id:videoId(link)};
  if(kind==='info') return request;
  if(!values.out) throw Error('--out으로 저장할 폴더를 지정하세요.');
  request.out=path.resolve(values.out);
  if(values.lang!==undefined) {
    if(!/^[A-Za-z]{2,3}(?:-[\w-]+)?$/.test(values.lang)) throw Error('언어 코드 확인: '+values.lang);
    request.lang=values.lang;
  }
  if(values.range!==undefined) request.range=range(values.range);
  if(kind==='frames' || kind==='video') request.height=whole(values.height??'1080','--height');
  if(kind==='audio') {
    request.format=values.format??'m4a';
    if(!['m4a','mp3'].includes(request.format)) throw Error('--format은 m4a 또는 mp3입니다.');
  }
  if(kind==='frames') {
    if(['at','every','scene'].filter(name=>values[name]!==undefined).length!==1)
      throw Error('--at, --every, --scene 중 하나만 지정하세요.');
    if(values.at!==undefined) {
      if(request.range) throw Error('--at에는 --range를 함께 쓸 수 없습니다.');
      request.at=[...new Set(values.at.split(',').map(s=>seconds(s.trim())))].sort((a,b)=>a-b);
    }
    if(values.every!==undefined) request.every=positive(values.every,'--every');
    if(values.scene!==undefined) {
      request.scene=positive(values.scene,'--scene');
      if(request.scene>=1) throw Error('--scene은 0과 1 사이의 값입니다.');
    }
    request.max=whole(values.max??'60','--max');
  }
  return request;
}

function exec(command,args) {
  return new Promise((resolve,reject)=>{
    const child=spawn(command,args,{stdio:['ignore','pipe','pipe'],windowsHide:true});
    const out=[],err=[];
    child.stdout.on('data',data=>out.push(data));
    child.stderr.on('data',data=>err.push(data));
    child.on('error',error=>error.code==='ENOENT' ? resolve({missing:true}) : reject(error));
    child.on('close',code=>resolve({code,stdout:Buffer.concat(out).toString('utf8'),stderr:Buffer.concat(err).toString('utf8')}));
  });
}

const ytdlp=[['yt-dlp'],['python','-m','yt_dlp'],['python3','-m','yt_dlp']];
async function download(run,args) {
  const common=['--ignore-config','--no-playlist','--no-progress','--encoding','utf-8','--socket-timeout','15',
    '--retries','3','--js-runtimes','node:'+process.execPath];
  for(const [command,...prefix] of ytdlp) {
    const result=await run(command,[...prefix,...common,...args]);
    // Windows는 Python이 없어도 스토어 안내용 python 실행 파일이 있다.
    if(result.missing || result.code && /No module named|Python was not found/.test(result.stderr)) continue;
    if(result.code) {
      const errors=result.stderr.split(/\r?\n/).filter(line=>line.startsWith('ERROR:'));
      throw Error(errors.join('\n')||result.stderr.trim().split(/\r?\n/).slice(-3).join('\n'));
    }
    return result.stdout;
  }
  throw Error('yt-dlp를 찾을 수 없습니다.');
}
async function media(run,command,args) {
  const result=await run(command,args);
  if(result.missing) throw Error(command+'를 찾을 수 없습니다.');
  if(result.code) throw Error(command+' 실패: '+result.stderr.trim().split(/\r?\n/).slice(-3).join('\n'));
  return result.stdout;
}

const link=(id,sec)=>'https://www.youtube.com/watch?v='+id+(sec===undefined ? '' : '&t='+Math.floor(sec)+'s');
function source(info) {
  const day=/^(\d{4})(\d\d)(\d\d)$/.exec(info.upload_date||'');
  return {id:info.id,title:info.title,channel:info.channel||info.uploader||null,url:link(info.id),
    uploaded:day ? day.slice(1).join('-') : null,duration:info.duration??null,license:info.license||null};
}

// 기계 번역 자막(tlang)은 원문이 아니므로 목록에서 뺀다.
function tracks(info) {
  const list=(group,kind)=>Object.entries(info[group]||{}).flatMap(([key,formats])=>
    formats.some(f=>f.ext==='json3' && !/[?&]tlang=/.test(f.url||'')) ? [{kind,key,lang:key.replace(/-orig$/,'')}] : []);
  const auto=list('automatic_captions','auto');
  return [...list('subtitles','manual'),
    ...auto.filter(t=>t.key.endsWith('-orig') || !auto.some(o=>o.key===t.key+'-orig'))];
}
function pick(all,wanted,original) {
  const match=lang=>lang && all.find(t=>t.lang===lang || t.lang.startsWith(lang+'-'));
  if(wanted) return match(wanted);
  return match(original||all.find(t=>t.kind==='auto')?.lang) || all[0];
}

function cues(json) {
  return (json.events||[]).filter(e=>e.segs && !e.aAppend).map(e=>({
    start:(e.tStartMs||0)/1000,end:((e.tStartMs||0)+(e.dDurationMs||0))/1000,
    text:e.segs.map(s=>s.utf8||'').join('').replace(/[\s\u200b]+/g,' ').trim()
  })).filter(cue=>cue.text);
}
function transcript(info,track,list) {
  const plain=text=>String(text??'').replace(/\s+/g,' ').trim().replace(/</g,'&lt;');
  const from=source(info);
  const chapters=(info.chapters||[]).filter(c=>c.title);
  const lines=['# '+plain(from.title),'','- 원문: '+from.url,'- 채널: '+(plain(from.channel)||'미확인'),
    '- 게시일: '+(from.uploaded||'미확인'),'- 길이: '+(from.duration===null ? '미확인' : label(from.duration)),
    '- 자막: '+track.lang+(track.kind==='auto' ? ' (자동 생성)' : ' (제작자 제공)'),''];
  let next=0,open=null;
  const close=()=>{
    if(open) lines.push('['+label(open.start)+']('+link(info.id,open.start)+') '+plain(open.text.join(' ')),'');
    open=null;
  };
  for(const cue of list) {
    while(next<chapters.length && chapters[next].start_time<=cue.start) {
      close();
      lines.push('## '+plain(chapters[next++].title),'');
    }
    if(open && (cue.start-open.start>=20 || cue.start-open.end>=5)) close();
    open??={start:cue.start,text:[]};
    open.text.push(cue.text);
    open.end=cue.end;
  }
  close();
  return lines.join('\n').trimEnd()+'\n';
}

function folder(...names) {
  const dir=path.join(...names);
  const info=fs.lstatSync(dir,{throwIfNoEntry:false});
  if(info && !info.isDirectory()) throw Error('일반 폴더가 아닙니다: '+dir);
  return dir;
}
function absent(file) {
  if(fs.lstatSync(file,{throwIfNoEntry:false})) throw Error('이미 있는 파일입니다: '+file);
  return file;
}
function place(from,to) {
  fs.mkdirSync(path.dirname(to),{recursive:true});
  fs.copyFileSync(from,to,fs.constants.COPYFILE_EXCL);
  return to;
}

async function each(items,limit,work) {
  const results=[];
  let next=0;
  await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{
    while(next<items.length) {const i=next++;results[i]=await work(items[i],i);}
  }));
  return results;
}

async function sceneTimes(run,request,infoFile,temp,span) {
  // 전환 시점은 저화질로 찾고, 실제 이미지는 요청한 화질에서 해당 시점만 받는다.
  await download(run,['--load-info-json',infoFile,'-f','bv[protocol=https]/bv/b','-S','res:360,vcodec:h264',
    '-o',path.join(temp,'scan.%(ext)s')]);
  const scan=fs.readdirSync(temp).find(name=>name.startsWith('scan.'));
  if(!scan) throw Error('장면을 찾을 영상을 받지 못했습니다.');
  const log=await media(run,'ffmpeg',['-v','error','-nostdin','-ss',String(span.start),'-t',String(span.end-span.start),
    '-i',path.join(temp,scan),'-an','-vf',`select='gt(scene,${request.scene})',metadata=print:file=-`,'-f','null','-']);
  const found=[...log.matchAll(/pts_time:([\d.]+)/g)].map(m=>Math.round((span.start+Number(m[1]))*1000)/1000);
  return [...new Set([span.start,...found])].filter(t=>t<span.end);
}

async function frames(run,request,info,infoFile,temp,span) {
  let times=request.at,truncated;
  if(request.every) {
    const count=Math.ceil((span.end-span.start)/request.every);
    if(count>request.max) throw Error('이미지가 '+count+'장입니다. 간격이나 구간을 조정하거나 --max를 늘리세요.');
    times=Array.from({length:count},(_,i)=>Math.round((span.start+i*request.every)*1000)/1000);
  }
  if(request.scene) {
    times=await sceneTimes(run,request,infoFile,temp,span);
    if(times.length>request.max) {
      truncated={found:times.length,from:label(times[request.max])};
      times=times.slice(0,request.max);
    }
  }
  const dir=folder(request.out,info.id,'frames');
  const agent=info.http_headers?.['User-Agent'];
  const shots=await each(times,4,async(time,i)=>{
    const shot={time:label(time),url:link(info.id,time),file:path.join(dir,stamp(time)+'_'+info.height+'p.jpg')};
    if(fs.existsSync(shot.file)) return {...shot,kept:true};
    const temporary=path.join(temp,'frame-'+i+'.jpg');
    let reason='해당 시점에 화면이 없습니다.';
    for(let attempt=0;attempt<2;attempt++) {
      try {
        await media(run,'ffmpeg',['-v','error','-nostdin',...(agent ? ['-user_agent',agent] : []),'-ss',String(time),
          '-i',info.url,'-frames:v','1','-q:v','2','-y',temporary]);
        if(fs.existsSync(temporary)) {place(temporary,shot.file);return shot;}
        break;
      } catch(error) {
        // 서명된 재생 주소는 결과나 로그에 남기지 않는다.
        reason=error.message.replaceAll(info.url,'(재생 주소)');
      }
    }
    return {time:shot.time,url:shot.url,reason};
  });
  const saved=shots.filter(s=>s.file),failed=shots.filter(s=>!s.file);
  if(!saved.length) throw Error('장면을 저장하지 못했습니다. '+(failed[0]?.reason||''));
  return {width:info.width,height:info.height,frames:saved,...(failed.length && {failed}),...(truncated && {truncated})};
}

async function saveMedia(run,request,info,infoFile,temp) {
  const video=request.kind==='video';
  const extension=video ? 'mp4' : request.format;
  const suffix=request.range ? '_'+stamp(request.range.start)+'_'+stamp(request.range.end) : '';
  const file=absent(path.join(folder(request.out,info.id),request.kind+suffix+'.'+extension));
  const args=['--load-info-json',infoFile,'-o',path.join(temp,'media.%(ext)s')];
  if(video) args.push('-f','bv*+ba/b','-S',`res:${request.height},vcodec:h264,channels:2,acodec:m4a`,
    '--merge-output-format','mp4','--remux-video','mp4');
  else args.push('-f','ba/b','-S','channels:2,acodec:m4a','-x','--audio-format',extension);
  if(request.range) args.push('--download-sections','*'+request.range.start+'-'+request.range.end,'--force-keyframes-at-cuts');
  await download(run,args);
  const made=path.join(temp,'media.'+extension);
  if(!fs.existsSync(made)) throw Error('파일을 받지 못했습니다.');
  const probe=JSON.parse(await media(run,'ffprobe',['-v','error','-show_entries',
    'format=duration:stream=codec_type,codec_name,width,height','-of','json',made]));
  const length=Number(probe.format?.duration);
  const expected=request.range ? request.range.end-request.range.start : info.duration;
  if(!(Math.abs(length-expected)<=Math.max(2,expected*0.01)))
    throw Error('받은 길이('+length+'초)가 예상('+expected+'초)과 다릅니다.');
  const streams=probe.streams.filter(s=>['video','audio'].includes(s.codec_type));
  const picture=streams.find(s=>s.codec_type==='video');
  place(made,file);
  return {file,bytes:fs.statSync(file).size,duration:length,codecs:streams.map(s=>s.codec_name),
    ...(video && picture && {width:picture.width,height:picture.height})};
}

async function extract(argv,run=exec) {
  const request=parse(argv);
  const select=request.kind==='frames' ? ['-f','bv[protocol=https]/bv/b','-S',`res:${request.height},vcodec:h264`] : [];
  const raw=await download(run,['-J',...select,'--',link(request.id)]);
  const info=JSON.parse(raw);
  if(info?.id!==request.id) throw Error('요청한 영상의 정보를 받지 못했습니다.');
  const result={source:source(info)};
  const available=tracks(info);
  if(request.kind==='info') return {...result,status:info.live_status||null,
    chapters:(info.chapters||[]).map(c=>({time:label(c.start_time),title:c.title})),
    subtitles:available.map(({kind,lang})=>({lang,kind})),
    heights:[...new Set(info.formats.filter(f=>f.vcodec && f.vcodec!=='none' && f.height).map(f=>f.height))].sort((a,b)=>b-a)};

  if(['is_live','is_upcoming','post_live'].includes(info.live_status) || !info.duration)
    throw Error('방송 중이거나 처리 중인 영상입니다. 다시보기가 올라온 뒤 시도하세요.');
  const span=request.range||{start:0,end:info.duration};
  if(span.end>info.duration || request.at?.some(t=>t>=info.duration))
    throw Error('영상 길이('+label(info.duration)+')를 벗어난 시점입니다.');
  folder(request.out);
  folder(request.out,info.id);

  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'jbro-youtube-'));
  try {
    const infoFile=path.join(temp,'info.json');
    fs.writeFileSync(infoFile,raw);
    if(request.kind==='frames') return {...result,...await frames(run,request,info,infoFile,temp,span)};
    if(request.kind!=='transcript') return {...result,...await saveMedia(run,request,info,infoFile,temp)};

    const track=pick(available,request.lang,info.language);
    if(!track) throw Error(available.length ?
      request.lang+' 원문 자막이 없습니다. 사용 가능: '+available.map(t=>t.lang+'('+t.kind+')').join(', ') :
      '이 영상에는 자막이 없습니다.');
    const file=absent(path.join(request.out,info.id,'transcript.'+track.lang+'.md'));
    await download(run,['--load-info-json',infoFile,'--skip-download',track.kind==='auto' ? '--write-auto-subs' : '--write-subs',
      '--sub-langs',track.key,'--sub-format','json3','-o',path.join(temp,'caption.%(ext)s')]);
    const caption=path.join(temp,'caption.'+track.key+'.json3');
    if(!fs.existsSync(caption)) throw Error('자막 파일을 받지 못했습니다.');
    const list=cues(JSON.parse(fs.readFileSync(caption,'utf8')));
    if(!list.length) throw Error('자막에 내용이 없습니다.');
    const text=path.join(temp,'transcript.md');
    fs.writeFileSync(text,transcript(info,track,list));
    return {...result,file:place(text,file),subtitle:{lang:track.lang,kind:track.kind},
      cues:list.length,covered:[label(list[0].start),label(list.at(-1).end)]};
  } finally {
    fs.rmSync(temp,{recursive:true,force:true,maxRetries:3});
  }
}

if(require.main===module) extract(process.argv.slice(2)).then(result=>{
  console.log(JSON.stringify(result,null,2));
  if(result.failed) process.exitCode=1;
},error=>{
  console.error(error.message);
  process.exitCode=2;
});
module.exports={extract,parse,videoId,seconds,stamp,label,tracks,pick,cues,transcript};
