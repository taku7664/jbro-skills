'use strict';

const {requireThat, list, string, keys, html, template, fill} = require('./common');
const {table,chart} = require('./graphics');
const {mediaManager} = require('./media');
const {editorial} = require('./editorial');

const fields = {
  lead:['label','text'],divider:[],
  p:['text'],h2:['text'],h3:['text'],strong:['text'],quote:['text'],code:['text'],
  link:['text','url'],tip:['title','text'],warning:['title','text'],
  ul:['items'],ol:['items'],flow:['items'],chart:['caption','rows','unit'],
  table:['caption','columns','rows'],media:['item'],compare:['items']
};

function render(draft, base, uploads = {}) {
  const parts = Object.fromEntries([...template('components.html').matchAll(/<template id="(\w+)">([\s\S]*?)<\/template>/g)]
    .map(m=>[m[1],m[2]]));
  const files = new Map(), headings = [];
  let charts = 0;
  const editor = editorial(draft, files);
  const media = mediaManager(base, uploads, files, parts, editor.link);
  const text = value => html(string(value,'본문 텍스트')).replace(/\r?\n/g,'<br>');
  function inline(value) {
    if (!Array.isArray(value)) return text(value);
    return list(value,'인라인').map(span=>{
      if (typeof span === 'string') return text(span);
      keys(span,['type','text','url'],'인라인');
      requireThat(['strong','link','code'].includes(span.type),'인라인 유형 확인');
      const content = text(span.text);
      if (span.type === 'code') return '<code>'+content+'</code>';
      if (span.type === 'strong') return fill(parts.strong,{text:content});
      return fill(parts.link,{url:html(editor.link(span.url)),text:content});
    }).join('');
  }
  function simple(b,previous) {
    const type = b.type;
    switch (type) {
      case 'lead': return fill(parts.lead,{label:text(b.label),text:inline(b.text)});
      case 'divider': return parts.divider;
      case 'h2': {
        const title = text(b.text);
        const id = 'jbro-section-'+(headings.length+1);
        headings.push(`<li><a href="#${id}">${title}</a></li>`);
        const rule = previous && previous !== 'divider' ? parts.divider+'\n' : '';
        const number = draft.layout === 'journal'
          ? fill(parts.number,{value:String(headings.length).padStart(2,'0')}) : '';
        const spacing = previous ? 'padding-top:.95em !important;' : '';
        return rule+fill(parts.h2,{id,text:title,number,spacing});
      }
      case 'h3': requireThat(headings.length,'하위 제목 앞에 h2 필요'); return fill(parts.h3,{text:text(b.text)});
      case 'p': return fill(parts.p,{text:inline(b.text)});
      case 'strong': case 'quote': return fill(parts[type],{text:text(b.text)});
      case 'code': return fill(parts.code,{text:html(string(b.text,'코드'))});
      case 'tip': case 'warning': return fill(parts.note,{
        color:type === 'tip' ? '#22776e' : '#bd6422', title:text(b.title),text:inline(b.text)});
      case 'link': return fill(parts.p,{text:fill(parts.link,{url:html(editor.link(b.url)),text:text(b.text)})});
      case 'ul': case 'ol': case 'flow': {
        const tag = type === 'ul' ? 'ul' : 'ol';
        const items = list(b.items,'항목').map(item=>fill(type==='flow'?parts.step:'<li>{{text}}</li>',{text:inline(item)}));
        return `<${tag}>${items.join('')}</${tag}>`;
      }
      case 'table': return table(b,parts);
      case 'chart': return chart(b,parts,++charts);
      default: throw new Error('블록 유형 확인');
    }
  }
  const blocks = draft.blocks.map((b,i)=>{
    requireThat(typeof b?.type === 'string' && Object.hasOwn(fields,b.type),'블록 유형 확인 '+(i+1));
    keys(b,['type','refs','experience',...fields[b.type]],'블록 '+(i+1));
    const cite = editor.cite(b,i+1);
    let pair;
    if (b.type === 'media') pair = media.render(b.item);
    else if (b.type === 'compare') {
      requireThat(list(b.items,'전후 비교').length === 2,'두 장 필요');
      const [left,right] = b.items.map(media.render);
      const both = k => fill(parts.compare,{left:left[k],right:right[k]});
      pair = {article:both('article'),preview:both('preview')};
    } else {
      const body = simple(b,draft.blocks[i-1]?.type);
      pair = {article:body,preview:body};
    }
    if (cite) for (const k of ['article','preview']) pair[k] += '\n<p>'+cite+'</p>';
    return pair;
  });
  const lang = draft.lang || 'ko';
  const toc = draft.toc && headings.length ? fill(parts.toc,{items:headings.join('')})+'\n' : '';
  const article = template('article.html');
  const body = k => fill(article,{lang,toc,body:blocks.map(b=>b[k]).join('\n')});
  // A fragment has no <head> to declare its encoding when opened directly.
  files.set('article.html','\uFEFF'+body('article')+'\n');
  // Local samples have no live tag URLs. Tistory inserts its own links in the skin.
  const tags = draft.tags ? '<div class="jbro-tags" aria-label="글 태그">'+
    draft.tags.map(tag=>'<span class="jbro-tag">'+html(tag.trim())+'</span>').join('')+'</div>' : '';
  files.set('preview.html',fill(template('preview.html'),{
    lang,title:html(draft.title),content:body('preview'),tags,skin:tags ? template('tistory.css') : ''
  })+'\n');
  const pending = media.finish();
  const checks = editor.finish();
  return {files,pending,...checks};
}
module.exports = {render};
