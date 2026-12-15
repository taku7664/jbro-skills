'use strict';

const path=require('node:path').posix;
const assert=require('node:assert/strict');

const slug=title=>title.trim().toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu,'').replaceAll(' ','-');

// Keep offsets for section extraction and leave literal examples untouched.
function scan(text,visit) {
  let fence,offset=0,list=false;
  return text.split('\n').map((line,i)=>{
    const at=offset;
    offset+=line.length+1;
    const marker=line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if(fence) {
      if(marker && marker[1].startsWith(fence) && !marker[2].trim()) fence=null;
      return line;
    }
    if(marker) {fence=marker[1];return line;}
    const item=/^\s*(?:[-+*]|\d+[.)])\s+/.test(line);
    if(line.trim()&&!/^\s/.test(line))list=item;
    if(/^(?:    |\t)/.test(line)&&!list) return line;
    return visit(line,at,i+1);
  }).join('\n');
}

function headings(text) {
  const list=[];
  scan(text,(line,at,lineNo)=>{
    const match=line.match(/^ {0,3}(#{1,6})[ \t]+(.+?)\s*$/);
    if(match)list.push({level:match[1].length,title:match[2],key:slug(match[2]),at,line:lineNo});
    return line;
  });
  return list;
}

function decode(value) {
  try {return decodeURIComponent(value);} catch {return value;}
}

function rewrite(text,from,to,lookup) {
  const nextLinks=[];
  const result=scan(text,(line,at,lineNo)=>{
    // Inline links/images and Markdown link definitions. Preserve optional titles.
    return line.replace(/(`+)(.*?)\1|(\]\(\s*|^ {0,3}\[(?!\^)[^\]]+\]:[ \t]*)(<[^>\n]+>|[^\s)]+)/g,
      (whole,code,body,prefix,raw)=>{
        if(code) return whole;
        const value=raw.startsWith('<')?raw.slice(1,-1):raw;
        if(/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(value)) return whole;
        const [,name,query,fragment]=value.match(/^([^?#]*)(\?[^#]*)?(#.*)?$/);
        const rooted=name.startsWith('/');
        const old=rooted?path.normalize(decode(name.slice(1))):
          name?path.join(path.dirname(from),decode(name)):from;
        const anchor=fragment?decode(fragment.slice(1)):'';
        const target=lookup(old,anchor,lineNo);
        const changed=target!==old || path.dirname(from)!==path.dirname(to) || (!name && target!==to);
        if(!changed) return whole;
        assert(!target.startsWith('../') && !path.isAbsolute(target),'프로젝트 밖 참조 확인: '+from);
        const rel=target===to&&!name?'':(rooted?'/'+target:path.relative(path.dirname(to),target)).split('/').map(part=>
          part.replaceAll('%','%25').replaceAll(' ','%20').replaceAll('#','%23').replaceAll('?','%3F')).join('/');
        const updated=rel+(query||'')+(fragment||'');
        if(updated===value)return whole;
        nextLinks.push({file:to,line:lineNo,old,target,anchor});
        return prefix+(raw.startsWith('<')?'<'+updated+'>':updated);
      });
  });
  return {text:result,links:nextLinks};
}
function references(text,file,allTargets=false) {
  const refs=[];
  rewrite(text,file,file,(target,anchor,line)=>{
    if(allTargets||/\.md$/i.test(target)) refs.push({target,anchor,line});
    return target;
  });
  return refs;
}
function imports(text,file) {
  const out=[];
  if(!/(^|\/)CLAUDE\.md$/i.test(file))return out;
  scan(text,(line,at,n)=>{
    for(const m of line.replace(/\x60[^\x60]*\x60/g,'').matchAll(/(?:^|\s)@([^\s<>\x60]+\.md)(?=\s|$)/gi))
      out.push({target:path.join(path.dirname(file),m[1]),line:n,imported:true});
    return line;
  });
  return out;
}
module.exports={scan,headings,rewrite,slug,references,imports};
