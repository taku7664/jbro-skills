'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {lab,sha}=require('./harness-lab');
const {fixture}=require('./project-fixture');
const {parse,principles,render}=require('../skills/jbro-harness/scripts/principles');
const ids=['P1','P2','P3','P4','P5','P6','P7'];
const names=['ink','paper','wire','water','feed','export','canvas','_shared'];
function sample(t){
  const files={};
  for(const name of names){
    files[name+'/README.md']='# '+name;
    if(name!=='_shared')files[name+'/SKILL.md']='# setup';
  }
  return lab(t,{...files,'ink/forms/page.md':'# field','ink/01-start.md':'# 완료','_shared/scripts/run.js':'// test'});
}
test('B01 B02 independent ordinals, rendered section, duplicate replaced and restored',()=>{
  const text='# 하네스 설계 철학\n\n'+principles().items.map((p,i)=>i+1+'. '+p.text).join('\n');
  a.deepEqual(parse(text).map(i=>i.id),ids);
  const old='keep\n#'+text+'\nkeep-tail\n';
  a.equal(render(old,text),old);
  a.throws(()=>parse(text.replace('\n3.','\n2.')),/원칙 ID/);
  a.throws(()=>parse(text.split('\n7.')[0]),/원칙 ID/);
  a.deepEqual(parse(text).map(i=>i.id),ids);
});
test('C01 C02 eight independent folders and five stops before and after installation',t=>{
  const {call,write,snapshot,proof}=sample(t);
  for(const mode of ['existing','managed']){
    if(mode==='managed'){
      write('docs/pr.md','# PR');
      const spec=fixture(),p=call('preview',spec);
      call('apply',spec,p.digest,proof);
    }
    const before=snapshot();
    a.deepEqual(call('principles').items.map(x=>x.id),ids);
    for(const [intent,stop] of Object.entries({full:'diagnosis',partial:'limited',proposal:'proposal-only',apply:'approval-required'})){
      const r=call('audit',{intent,limit:100,...(intent==='partial'?{focus:'ink',principles:['P3']}:{})});
      a.equal(r.mode,mode);a.equal(r.stop,stop);a.equal(r.writable,false);
      a.deepEqual(r.matrix.map(x=>x.id),intent==='partial'?['P3']:ids);
      if(intent==='full'){
        a.deepEqual(r.groups.filter(g=>g.readme).map(g=>g.directory).sort(),names.slice().sort());
        a.equal(r.counts.skills,7);a.equal(r.counts.readmes,8);
        a.equal(r.actions.find(x=>x.file==='ink/01-start.md').criteria,null);
        a.ok(r.documents.some(x=>x.file==='ink/forms/page.md'));
      }
    }
    a.deepEqual(snapshot(),before);
    a.throws(()=>call('audit',{focus:'ink'}),/전체/);
    a.throws(()=>call('audit',{principles:['P2']}),/전체/);
  }
});
test('D01 D02 E01 E02 responsibility, source, size and concrete completion cues',t=>{
  const mixed='규칙은 반드시 지킨다.\n## 절차\n실행한다.';
  const long='한 번에 참조할 행\n'.repeat(600);
  const single='const list = [\n'+'1,\n'.repeat(2764)+'];';
  const coupled='const x=readFileSync(name);\nfetch(url);';
  const {call,write}=lab(t,{'a.md':mixed,'b.md':long,'AGENTS.md':'# base','CLAUDE.md':'@AGENTS.md\n',
    'single.js':single,'both.js':coupled+'\n// a'.repeat(2764),'short.js':coupled,'steps/demo.md':'# 완료'});
  const scan=()=>call('audit');
  const initial=scan();
  a.deepEqual(initial.scripts.map(x=>[x.lines,x.review]),[[2766,'coupled'],[2,'coupled'],[2766,'size']]);
  const issues=id=>initial.diagnostics.findings.find(x=>x.file===id).issues.join();
  a.match(issues('a.md'),/섞였/);a.doesNotMatch(issues('b.md'),/섞였/);
  write('a.md','# 새 제목\n'+mixed);
  a.match(scan().diagnostics.findings.find(x=>x.file==='a.md').issues.join(),/섞였/);
  write('a.md',mixed);
  a.deepEqual(initial.diagnostics.conflicts,[]);
  for(const copy of ['# base','# independent']){
    write('CLAUDE.md',copy);a.equal(scan().diagnostics.conflicts.length,1);
  }
  write('CLAUDE.md','@AGENTS.md\n');
  const criteria=r=>r.actions.find(x=>x.file==='steps/demo.md').criteria;
  a.equal(criteria(initial),null);
  write('steps/demo.md','# 완료\n입력과 출력이 일치하는지 확인한다.');
  a.equal(criteria(scan()),2);
  write('steps/demo.md','# 완료');
  a.deepEqual(scan(),initial);
});
test('F01 F03 full denominator, missing records, exclusions and dependency recheck',t=>{
  const {call,proof,write}=sample(t);
  const base=call('audit',{limit:100});
  const record=(p,patch={})=>{
    const file=p.id+'.json';
    const raw=JSON.stringify({id:p.id,digest:p.digest,targets:p.targets,status:'finding',source:'ink/01-start.md:1',
      observation:'완료 제목만 있음',counterexample:'빈 본문',next:'검수 절차 확인',...patch});
    write(file,raw,proof);return {id:p.id,file,hash:sha(raw)};
  };
  const refs=base.matrix.map(p=>record(p));
  const accept=(review=refs)=>call('accept',{review,limit:1},proof);
  const ok=accept();
  a.equal(ok.full,true);a.equal(ok.findings,7);a.equal(ok.outcome.conclusion,'reviewed-with-findings');
  for(const id of ids){
    const r=accept(refs.filter(x=>x.id!==id));
    a.deepEqual(r.errors,[{id,reason:'missing-principle'}]);
    a.deepEqual(accept(),ok);
  }
  a.equal(accept([refs[1],...refs.slice(1)]).errors[1].reason,'duplicate-principle');
  const first=base.matrix[0];
  for(const [patch,reason] of [[{targets:first.targets.slice(0,1)},'incomplete-targets'],
    [{targets:first.targets.filter(f=>!f.startsWith('_shared/'))},'incomplete-targets'],
    [{status:'excluded'},'unsupported-verdict'],[{digest:'earlier'},'stale-proof']]){
    a.equal(accept([record(first,patch),...refs.slice(1)]).errors[0].reason,reason);
    record(first);a.deepEqual(accept(),ok);
  }
  write('P2.json','{}',proof);a.equal(accept().errors[0].reason,'proof-changed');record(base.matrix[1]);
  write('_shared/scripts/run.js','// changed');
  a.deepEqual(accept().errors.map(x=>x.id),['P1','P5','P6','P7']);
  write('_shared/scripts/run.js','// test');a.deepEqual(accept(),ok);
});
