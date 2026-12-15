'use strict';
const {paths}=require('./reading');
const {assert}=require('./design');
const {hash}=require('./files');

function measure(texts,{objective,readPaths}){
  const {kind,id,required}=objective;
  assert(kind==='reduce-reading'&&typeof id==='string'&&id.trim()&&Array.isArray(required)&&required.length&&
    required.every(item=>typeof item?.file==='string'&&typeof item.contains==='string'&&item.contains.trim()),
    '열람 절감 대상과 보존할 필수 본문 확인 필요');
  const matches=paths(texts,{readPaths}).filter(p=>p.id===id);
  if(matches.length!==1)return {id,missing:true};
  const {requiredFiles,uniqueLines,entryLines,peakAddedLines,stages,missing}=matches[0];
  return {id,estimate:true,uniqueLines,entryLines,peakAddedLines,stages:stages.map(s=>[s.file,s.freshStartLines]),
    inputs:requiredFiles.map(f=>[f,hash(texts.get(f))]),missing:!!missing.length||
      required.some(r=>!requiredFiles.includes(r.file)||!texts.get(r.file).includes(r.contains))};
}
function compare(before,after){
  const missing=before.missing||after.missing||before.inputs.some(([f])=>!after.inputs.some(([file])=>f===file))||
    JSON.stringify(before.stages.map(s=>s[0]))!==JSON.stringify(after.stages.map(s=>s[0]));
  const saved=missing?null:before.uniqueLines-after.uniqueLines;
  return {before,after,saved,status:missing?'unverified':saved>0?'reduced':'unmet'};
}
module.exports={measure,compare};
