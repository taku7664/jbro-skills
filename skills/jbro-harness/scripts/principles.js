'use strict';
const fs=require('node:fs');
const path=require('node:path');
const source='references/principles.md';
const count=7;
function parse(text){
  const lines=text?.replace(/\r\n/g,'\n').trim().split('\n')||[];
  const items=lines.slice(2);
  if(lines[0]!=='# 하네스 설계 철학'||lines[1]!==''||items.length!==count||
    items.some((s,i)=>!s.startsWith((i+1)+'. **')||!s.match(/\*\*.+?\*\* .+/))||
    new Set(items.map(s=>s.split('**')[1])).size!==count)throw Error('설계 철학의 원문과 원칙 ID 확인 필요');
  return items.map((line,i)=>({id:'P'+(i+1),text:line.slice(3)}));
}
function principles(){
  const file=path.join(__dirname,'..',source);
  if(!fs.existsSync(file)||!fs.lstatSync(file).isFile())throw Error('설계 철학 원본 누락 · '+source);
  return {source,items:parse(fs.readFileSync(file,'utf8'))};
}
function render(readme,raw){
  const items=parse(raw);
  const pattern=/^## 하네스 설계 철학\r?\n\r?\n(?:\d+\. [^\n]*\n)+/gm;
  if(readme.match(pattern)?.length!==1)throw Error('README 철학 절 경계 확인 필요');
  const nl=readme.includes('\r\n')?'\r\n':'\n';
  return readme.replace(pattern,()=>['## 하네스 설계 철학','',...items.map((p,i)=>(i+1)+'. '+p.text),''].join(nl));
}
module.exports={source,render,principles,parse};
