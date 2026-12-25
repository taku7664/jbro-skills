'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {render} = require('../skills/jbro-blog/scripts/render');
const {run} = require('../skills/jbro-blog/scripts/blog');

const paragraph = text => ({type:'p',text});
const draft = (...blocks) => ({title:'제목',blocks});
const sample = () => structuredClone(require('../skills/jbro-blog/templates/draft.json'));
const author = {id:'M1',kind:'author',title:'작성자의 메모',note:'3일간 수첩 사용'};
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
function workspace(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'jbro-blog-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const file = name => path.join(root,name);
  const put = (name,data) => {
    fs.writeFileSync(file(name),Buffer.isBuffer(data)?data:JSON.stringify(data));
    return file(name);
  };
  return {root,file,put,read:name=>fs.readFileSync(file(name),'utf8')};
}
const html = d => render(d).files.get('article.html');

test('붙여넣기용 본문에도 도입부, 구분선, 소제목과 목차가 함께 남는다', () => {
  const h = text => ({type:'h2',text});
  const d = {...draft({type:'lead',label:'제작 & 검수',text:['표정과 ',{type:'strong',text:'손'}]},
    h('첫 화면'),paragraph('설명'),{type:'divider'},h('다음 화면'),paragraph('끝')),layout:'journal',toc:true};
  const files=render(d).files, body=files.get('article.html');
  assert.ok(files.get('preview.html').includes(body.trim()));
  assert.match(body,/제작 &amp; 검수[\s\S]*표정과 <strong>손/);
  assert.equal(body.match(/<hr\b/g)?.length,2);
  assert.match(body,/<hr style="[^"]*border-top:/);
  assert.match(body,/<hr style="[^"]*margin:[^;"]+ !important/);
  assert.equal(body.match(/<h2 [^>]*padding-top:\.95em !important/g)?.length,2);
  assert.doesNotMatch(html(draft(h('첫 절'),paragraph('내용'))),/<h2 [^>]*padding-top/);
  assert.match(body,/<p style="margin:[^"]+ !important">설명/);
  assert.match(body,/<h2 id="jbro-section-2"[^>]*><span [^>]*>02<\/span>다음 화면/);
  assert.match(body,/href="#jbro-section-2">다음 화면</);
  assert.doesNotMatch(body,/<script|<style|<h1/);
  assert.match(html(draft(paragraph('도입'),h('본론'))),/<hr .*\n<h2 /);
  assert.doesNotMatch(html(draft(h('첫 절'),paragraph('내용'))),/<hr|>01<\/span>/);
  assert.doesNotMatch(html({...d,blocks:[paragraph('짧은 글')]}),/<hr/);
  assert.throws(()=>html({...d,layout:'<script>'}),/레이아웃/);
  assert.throws(()=>html(draft({type:'divider',style:'color:red'})),/미지원/);
  assert.throws(()=>html(draft({type:'lead',label:'개발',text:'직접 해봤더라고요.'})),/체험 근거/);
});

test('인용문 장식을 억제하고 본문 뒤에 태그를 한 번만 미리 보여 준다', () => {
  const d = {...draft({type:'quote',text:'인용 <내용>'}),alternatives:['가','나'],
    keywords:['자료'],tags:['개발일지','<script>'],summary:'설명'};
  const files = render(d).files, body = files.get('article.html'), preview = files.get('preview.html');
  assert.doesNotMatch(body,/jbro-tags|개발일지/);
  assert.match(body,/<blockquote class="jbro-quote"[^>]*>인용 &lt;내용&gt;/);
  assert.ok(preview.indexOf('class="jbro-tags"') > preview.indexOf('</blockquote>'));
  assert.equal(preview.match(/class="jbro-tag"/g)?.length,2);
  assert.match(preview,/&lt;script&gt;<\/span>/);
  assert.doesNotMatch(render(draft(paragraph('글'))).files.get('preview.html'),/jbro-tags/);
  const tpl = name => fs.readFileSync(path.join(__dirname,'../skills/jbro-blog/templates',name),'utf8');
  const css = tpl('tistory.css');
  for (const value of ['border-left:6px solid #bc9253','border-radius:0 14px 14px 0','background-image:none !important','text-align:left !important']) {
    for (const output of [body,css]) assert.ok(output.replaceAll(': ',':').includes(value),value);
  }
  assert.match(css,/\.contents_style blockquote:is\(\[data-ke-style="style1"\], \.jbro-quote\)/);
  assert.match(tpl('tistory.html'),/<s_tag_label>\s*<nav class="jbro-tags"[^>]*>\[##_tag_label_rep_##\]<\/nav>\s*<\/s_tag_label>/);
});

test('사진 설명은 원고별로 번호를 매기고 비교 사진과 영상의 순서를 구분한다', () => {
  const item = (id,video=false) => ({id,video,alt:id,caption:'<설명>',url:'https://example.org/'+id+(video?'.mp4':'.jpg')});
  const d = draft({type:'media',item:item('a')},{type:'media',item:item('b',true)},
    {type:'compare',items:[item('c'),item('d')]});
  const {files}=render(d);
  for (const name of ['article.html','preview.html']) {
    const s=files.get(name);
    assert.deepEqual(s.match(/(?:그림|영상) \d+/g),['그림 01','영상 01','그림 02','그림 03']);
    assert.match(s,/<figcaption [^>]*text-align:left[^>]*><span class="jbro-caption-label"/);
    assert.equal(s.match(/&lt;설명&gt;/g)?.length,4);
  }
  assert.doesNotMatch(files.get('image-guide.md'),/그림 01/);
  assert.match(html(draft({type:'media',item:item('first')})),/그림 01/);
});

test('본문과 미리보기의 범위, 문구, 한글과 코드 공백 보존', () => {
  const d = draft(paragraph('좋았지만, 빠른지는 모르겠어요. {{body}}'),
    {type:'code',text:'if (a < b) {\n  x = "&";\n}\n</code><script>bad()</script>'});
  d.title = '</title><script>bad()</script>';
  const {files,pending,links} = render(d);
  assert.deepEqual([...files.keys()],['article.html','preview.html']);
  assert.deepEqual([pending,links],[[],[]]);
  const body=files.get('article.html'), preview=files.get('preview.html');
  assert.equal(body.charCodeAt(0),0xfeff);
  assert.doesNotMatch(body,/<html|<head|<body|<h1|<script|<style/);
  assert.doesNotMatch(preview,/<script/);
  assert.ok(preview.includes(body.trim()));
  assert.ok(body.includes('좋았지만, 빠른지는 모르겠어요. {{body}}'));
  // Tistory otherwise guesses a language when returning from visual editing.
  assert.match(body, /<pre class="plaintext"[^>]*><code>if /);
  assert.ok(body.includes('if (a &lt; b) {\n  x = &quot;&amp;&quot;;\n}'));
});

test('게임 개발기와 단계별 안내를 섞어도 순서와 목차 대상이 보존된다', () => {
  const d = draft({type:'h2',text:'그림자가 두 개였어요'},
    {type:'p',text:['여기서 ',{type:'strong',text:'두 번째'},{type:'code',text:'<layer>'},'를 꺼요.']},
    {type:'h3',text:'그림자 확인'}, {type:'ol',items:['레이어 선택','그림자 숨기기']},
    {type:'h2',text:'그림자가 두 개였어요'}, {type:'flow',items:['선택','확인']},
    {type:'ul',items:['다른 환경은 미확인']}, {type:'quote',text:'확인 완료'},
    {type:'warning',title:'주의',text:'사본으로 작업해요.'});
  const s=html({...d,toc:true});
  for (const i of [1,2]) {
    assert.ok(s.includes('href="#jbro-section-'+i+'"'));
    assert.ok(s.includes('id="jbro-section-'+i+'"'));
  }
  assert.ok(s.includes('<strong>두 번째</strong><code>&lt;layer&gt;</code>'));
  assert.ok(s.includes('<ol><li>레이어 선택</li><li>그림자 숨기기</li></ol>'));
  assert.ok(s.includes('<ul><li>다른 환경은 미확인</li></ul>'));
  assert.match(s,/<blockquote[^>]*>확인 완료/);
  assert.throws(()=>html(draft(d.blocks[2])),/h2/);
});

test('실제 체험과 외부 출처를 구분하고 거짓 근거를 고친 뒤 정상 복귀', () => {
  const d=sample();
  const p = {...paragraph('제가 사흘간 직접 사용했어요.'),experience:true,refs:['R1']};
  d.blocks.push(p);
  assert.throws(()=>render(d),/체험 근거/);
  p.refs=['M1'];
  assert.throws(()=>render(d),/없는 근거/);
  d.sources.push(author);
  const {files}=render(d);
  assert.match(files.get('sources.md'),/M1.*작성자의 메모/);
  assert.doesNotMatch(files.get('article.html'),/작성자의 메모/);
  assert.match(files.get('article.html'),/<a href="https:\/\/www.w3.org\/WAI\/tutorials\/images\/complex\/"/);
  assert.match(files.get('metadata.md'),/검색어와 태그/);
  assert.throws(()=>html(draft(paragraph('일주일 써 보니 좋더라고요.'))),/체험/);
  assert.match(html(draft(paragraph('직접 사용해 보세요.'))),/사용해/);
  const spans=paragraph(['제가 ',{type:'strong',text:'직접 사용했어요.'}]);
  assert.throws(()=>html(draft(spans)),/체험/);
  const fake={...draft({...spans,refs:['M1']}),sources:[{...author,kind:'example'}]};
  assert.throws(()=>html(fake),/체험/);
  fake.blocks[0].text.unshift('가상 예시 · ');
  assert.ok(html(fake).includes('가상 예시'));
  d.sources.push(author);
  assert.throws(()=>render(d),/중복 근거/);
});

test('비교 실험의 수치와 단위를 보존하고 누락, 음수, 표 열 불일치 거부', () => {
  const chart={type:'chart',rows:[['첫 실행',8],['두 번째',6],['차이 없음',0]],unit:'초',caption:'실험용 예시',refs:['M1']};
  const table={type:'table',caption:'측정',columns:['방법','횟수'],rows:[['A',2]]};
  const d={...draft(chart,table),sources:[author]};
  const output=html(d);
  assert.match(output,/6 초/);
  assert.match(output,/차트 01/);
  for (const n of ['100','75','0']) assert.ok(output.includes('width:'+n+'.000%'));
  assert.match(output,/<th scope="col"[^>]*>방법/);
  assert.match(output,/white-space:nowrap">A<\/td>/);
  delete chart.refs;
  assert.throws(()=>html(d),/출처/);
  chart.refs=['M1'];
  chart.rows[0][1]=-1;
  assert.throws(()=>html(d),/막대/);
  chart.rows[0][1]=8;
  table.rows[0].pop();
  assert.throws(()=>html(d),/열 개수/);
  table.rows[0].push(2);
  assert.equal(html(d),output);
});

test('사진과 일러스트의 미확보, 업로드 대기, 공개 주소 반영을 각각 대조', t=>{
  const {file,put,read}=workspace(t);
  put('a.png',png);
  const left={id:'old',file:'a.png',alt:'접힌 우산',caption:'우산의 손잡이가 보여요.'};
  const right={id:'new',need:'같은 방향으로 펼친 모습',alt:'펼친 우산',caption:'천의 방향',generated:true};
  const input=put('input.json',draft({type:'compare',items:[left,right]}));
  const local=run(['build',input,file('local')]);
  assert.deepEqual(local.pending,['old','new']);
  assert.match(read('local/preview.html'),/assets\/old.png/);
  assert.match(read('local/preview.html'),/같은 방향/);
  assert.match(read('local/image-guide.md'),/AI 생성 예시/);
  assert.deepEqual(fs.readFileSync(file('local/assets/old.png')),png);
  const raw=read('local/article.html');
  assert.doesNotMatch(raw,/src=|assets\/|file:|a\.png/);
  assert.ok(raw.indexOf('jbro-media:old')<raw.indexOf('jbro-media:new'));
  const old='https://example.org/a.png?a=1&b=2', url='https://example.org/b.png';
  const map=put('map.json',{old,new:url});
  const opt=['--uploads',map,'--ready'];
  assert.throws(()=>run(['check',input,...opt]),/확인할 사항/);
  opt.push('--links',put('seen.json',{[old]:200,[url]:200}));
  run(['build',input,file('final'),...opt]);
  assert.match(read('final/article.html'),/a\.png\?a=1&amp;b=2/);
  assert.doesNotMatch(read('final/article.html'),/jbro-media:|assets\//);
  assert.match(read('final/article.html'),/alt="펼친 우산"/);
  assert.equal(read('local/article.html'),raw);
  put('map.json',{unknown:url});
  assert.throws(()=>run(['check',input,'--uploads',map]),/본문에 없는/);
});

test('원본 밖으로 나간 매체, 누락, 위장 파일과 같은 이름 거부', t=>{
  const {root,file,put}=workspace(t);
  fs.mkdirSync(file('work'));
  put('a.png',png);
  const item={id:'fig1',alt:'화면',caption:'메뉴',file:'../a.png'};
  const d=draft({type:'media',item});
  assert.throws(()=>render(d,file('work')),/폴더 밖/);
  item.file='missing.png';
  assert.throws(()=>render(d,root),/ENOENT/);
  item.file='bad.png';
  put(item.file,'data');
  assert.throws(()=>render(d,root),/형식 불일치/);
  item.file='a.png';
  d.blocks.push({type:'media',item:{...item,id:'Fig1'}});
  assert.throws(()=>render(d,root),/중복/);
  d.blocks.pop();
  item.alt='';
  assert.throws(()=>render(d,root),/대체 설명/);
});

test('유효한 동영상과 관련 글은 연결하고 잘못된 링크, 비공개 자료는 거부', () => {
  const video={type:'media',item:{video:true,url:'https://example.org/a.mp4',alt:'버튼을 누르는 손',id:'v',caption:'재생'}};
  const link={type:'link',text:'관련 글',url:'https://example.org/read'};
  const d=draft(video,link);
  assert.match(html(d),/<video controls/);
  for (const url of ['file:///docs','javascript:x','data:text/html,a','http://127.0.0.1/','http://192.168.1.1',
    'http://tools.internal','https://user:pass@example.org','https://example.org/?token=example']) {
    link.url=url;
    assert.throws(()=>html(d));
  }
  for (const value of ['api_key=EXAMPLE','test@example.org','010-1234-0000','C:\\Users\\someone\\folder',
    'F:\\private\\log.txt','내부 문서 https://team.internal/docs'])
    assert.throws(()=>html(draft(paragraph(value))),/공개|경로/);
});

test('공개 전 검사는 서식으로 나뉜 연락처, 코드, 일반 문장과 업로드 대응표도 본다', t=>{
  const {put,file}=workspace(t);
  const contact=[{type:'strong',text:'sample'},'@example.org'];
  const item={id:'still',need:'시험 화면',alt:'화면',caption:'예시'};
  const signed='https://media.example.org/still.png?X-Goog-Signature=EXAMPLE';
  for (const block of [
    {type:'code',text:JSON.stringify({api_key:'TEST_ONLY_FAKE_VALUE'})},
    paragraph(contact),{type:'ol',items:[contact]},
    paragraph('사내 환경 http://192.168.2.2/test'),
    {type:'media',item:{...item,url:signed}}
  ]) assert.throws(()=>html(draft(block)),/경로|연락처|공개|인증/);
  const input=put('draft.json',draft({type:'media',item}));
  const map=put('map.json',{still:signed});
  const args=['build',input,file('out'),'--uploads',map];
  assert.throws(()=>run(args),/인증 쿼리/);
  assert.equal(fs.existsSync(file('out')),false);
  put('map.json',{still:'https://media.example.org/still.png'});
  assert.deepEqual(run(args).pending,[]);
  assert.match(html(draft(paragraph([{type:'strong',text:'공개'},'용 예시']))),/공개/);
});

test('선정적인 제목, 빈 인사, 실제 확인표의 404는 준비 완료로 처리하지 않는다', t=>{
  const {file,put}=workspace(t), d=sample();
  const input=put('input.json',d), href=d.sources[0].url;
  const status=put('links.json',{[href]:404});
  const args=['build',input,file('output'),'--links',status,'--ready'];
  assert.throws(()=>run(args),/링크 응답/);
  put('links.json',{[href]:200});
  const bad={...d,title:'무조건 100% 성공',blocks:[paragraph('안녕하세요 여러분!'),...d.blocks]};
  put('input.json',bad);
  assert.equal(run(['check',input]).warnings.length,2);
  assert.throws(()=>run(args),/확인할 사항/);
  assert.equal(fs.existsSync(file('output')),false);
  put('input.json',d);
  run(args);
  assert.throws(()=>run(args),/EEXIST/);
  assert.throws(()=>run(['check',input,'--unknown']),/blog\.js/);
});

test('검수 시 사용자 변경, 누락, 추가 파일을 감지하고 읽기 전용으로 유지', t=>{
  const {put,file,read}=workspace(t);
  const input=put('d.json',draft(paragraph('원문이에요.')));
  const output=file('out'), verify=()=>run(['verify',input,output]);
  run(['build',input,output]);
  const old=read('out/article.html');
  fs.writeFileSync(file('out/article.html'),'사용자 수정');
  assert.throws(verify,/변경된 결과/);
  assert.equal(read('out/article.html'),'사용자 수정');
  fs.unlinkSync(file('out/article.html'));
  assert.throws(verify,/누락/);
  fs.writeFileSync(file('out/article.html'),old);
  put('out/personal.json','개인 기록');
  assert.throws(verify,/예상 밖/);
  fs.unlinkSync(file('out/personal.json'));
  assert.deepEqual(verify().pending,[]);
});

test('각 배포 폴더만으로 동일한 입력을 CLI에서 빌드한다', t=>{
  const {file,read}=workspace(t);
  const results=[];
  for (const [name,tree] of [['codex','skills/jbro-blog'],['claude','jbro/skills/blog']]) {
    const source=path.resolve(__dirname,'..',tree);
    for (const rel of fs.readdirSync(source,{recursive:true})) {
      const from=path.join(source,rel), to=file(path.join(name,rel));
      if (fs.statSync(from).isFile()) {
        fs.mkdirSync(path.dirname(to),{recursive:true});
        fs.writeFileSync(to,fs.readFileSync(from));
      }
    }
    const proc=spawnSync(process.execPath,['scripts/blog.js','build','templates/draft.json',file(name+'-result')],
      {cwd:file(name),encoding:'utf8'});
    assert.equal(proc.status,0,proc.stderr);
    results.push(JSON.parse(proc.stdout).files.map(p=>read(name+'-result/'+p)));
  }
  assert.ok(results[0].length>=4);
  assert.deepEqual(...results);
});
