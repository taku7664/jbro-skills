'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {lab}=require('./harness-lab');
const path=require('node:path'),fs=require('node:fs');
const flow='skills/alpha/WORKFLOW.md',form='skills/alpha/forms/guide.md',step='skills/alpha/01-create.md';
const files={'skills/alpha/SKILL.md':'# Alpha\n[flow](WORKFLOW.md)',
  [flow]:'# Keep\n'+'always\n'.repeat(117)+'## Optional\n'+'aside\n'.repeat(100),
  [step]:'# First\n'+'do\n'.repeat(242),[form]:'# Form\n'+'value\n'.repeat(357)};
const objective={kind:'reduce-reading',id:'skills/alpha',required:[{file:flow,contains:'always'},{file:step,contains:'do'}]};
const move={kind:'move',from:form,to:'skills/alpha/forms/general.md'};
const split={kind:'split',from:flow,parts:[{heading:'Optional',to:'skills/alpha/extra.md'}]};
test('H02 count headings, keep input documents and explicit second readers',t=>{
  const {call,snapshot,write}=lab(t,{'ink/SKILL.md':'# Ink\n[steps](WORKFLOW.md)','ink-other/SKILL.md':'# Different',
    'ink/WORKFLOW.md':'# Steps\n필수 — [form](form.md)\n[step](01-start.md)',
    'ink/01-start.md':'# Start\n## Job\ncopy\n## Done','ink/form.md':'# Form\nOnly for save\none\ntwo\nthree'});
  const input={intent:'proposal',focus:'ink',principles:['P3'],conditional:[
    {from:'ink/WORKFLOW.md',to:'ink/form.md',when:'저장'}]};
  const before=snapshot(),r=call('audit',input);
  a.deepEqual(r.diagnostics.paths.map(p=>p.id),['ink']);
  a.equal(r.diagnostics.paths[0].uniqueLines,14);a.equal(r.projection[0].uniqueLines,9);
  a.equal(r.documents.find(d=>d.file==='ink/form.md').lines,5);
  a.deepEqual(snapshot(),before);
  write('ink/01-start.md','# Start\n## Job\n필수 — [form](form.md)\n## Done');
  a.equal(call('audit',input).projection[0].uniqueLines,14);
  a.throws(()=>call('audit',{...input,intent:'partial'}),/제안/);
});
function lineCount(root,file){return fs.readFileSync(path.join(root,file),'utf8').trimEnd().split('\n').length;}
test('D03 separate estimates, resume and observed re-reading',t=>{
  const {call}=lab(t,files);
  const readPaths=[{id:'with-form',initial:['skills/alpha/SKILL.md',flow],steps:[step,{files:[form,step]}],observed:[step,step]}];
  const [extended,base]=call('audit',{readPaths}).diagnostics.paths;
  a.equal(base.entryLines,221);a.equal(base.uniqueLines,464);a.equal(base.peakAddedLines,243);
  a.equal(base.separateLines,358);a.equal(base.stages[0].freshStartLines,464);
  a.equal(extended.uniqueLines,822);a.equal(extended.peakAddedLines,358);a.equal(extended.reusedLines,243);
  a.equal(extended.stages[1].freshStartLines,822);
  a.equal(extended.estimate,true);a.equal(extended.observed.rereadLines,243);a.equal(base.observed,undefined);
});
test('F02 G01 G02 proposal, movement and saving have distinct outcomes, restore bytes',t=>{
  for(const [input,status,expected] of [
    [{operations:[move]},'applied',464],[{operations:[move],objective},'unmet',464],
    [{operations:[split],objective},'reduced',364]
  ]){
    const {root,proof,call,snapshot,write}=lab(t,files);
    const original=snapshot(),p=call('propose',input);
    a.deepEqual(snapshot(),original);a.deepEqual(p.errors,[]);
    a.equal(p.outcome.conclusion,'proposal-only');
    const applied=call('refactor',input,p.digest,proof);
    a.equal(applied.outcome.conclusion,status);
    a.equal(applied.status==='failed',status==='unmet');
    a.equal(applied.outcome.fullDiagnosis,false);
    const op=input.operations[0];
    a.deepEqual(applied.changed.sort(),[op.from,op.to||op.parts[0].to].sort());
    a.equal([flow,step,'skills/alpha/SKILL.md'].reduce((n,f)=>n+lineCount(root,f),0),expected);
    if(input.objective)a.equal(applied.measurement.saved,464-expected);
    const args=[proof,path.basename(applied.backup),applied.backupHash];
    const preview=call('restore',{},...args);
    if(status==='unmet'){
      const raw=fs.readFileSync(path.join(root,move.to));
      write(move.to,'user');
      a.throws(()=>call('restore',{},...args,preview.digest),/후속 변경/);
      write(move.to,raw);
    }
    call('restore',{},...args,preview.digest);
    a.deepEqual(snapshot(),original);
  }
});
test('G01 G03 new readers, changed child commands and disappearing mandatory content block writes',t=>{
  const {call,proof,write,snapshot}=lab(t,{...files,'docs.js':'// docs','all.js':'// all'});
  const pkg=check=>write('package.json',JSON.stringify({scripts:{check:'npm run child',child:check}}));
  pkg('node docs.js');
  const input={operations:[move],testScope:{intent:'targeted',revision:'v1',
    required:[{id:'docs',environment:'pc',command:'node docs.js'}],lanes:[{environment:'pc',commands:['npm run check']}]}};
  const plan=call('propose',input);
  a.deepEqual(plan.errors,[]);
  const refuse=()=>{
    const before=snapshot();
    a.throws(()=>call('refactor',input,plan.digest,proof),/변경/);
    a.deepEqual(snapshot(),before);
  };
  pkg('node docs.js && node all.js');refuse();
  a.ok(call('propose',input).errors.some(e=>e.reason==='extra-test'));
  pkg('node docs.js');a.equal(call('propose',input).digest,plan.digest);
  write('new.md','[guide]('+form+')');refuse();
  const drop={operations:[split],objective:{...objective,required:[{file:flow,contains:'aside'}]}};
  a.ok(call('propose',drop).errors.some(e=>e.reason.includes('필수 본문')));
  a.throws(()=>call('propose',{...drop,afterReadPaths:[]}),/동일한 요청/);
});
