'use strict';

const {requireThat, keys, string, list, identifier, fill, template, html} = require('./common');
const {publicURL,checkContent,inlineText} = require('./publication');

function editorial(draft, files) {
  keys(draft, ['title','alternatives','summary','keywords','tags','lang','toc','layout','sources','blocks'], '글');
  if ('layout' in draft) requireThat(['standard','journal'].includes(draft.layout),'레이아웃 확인');
  const title = string(draft.title,'제목');
  list(draft.blocks,'본문');
  if ('toc' in draft) requireThat(typeof draft.toc === 'boolean','목차 참거짓 필요');
  if ('lang' in draft) requireThat(/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(string(draft.lang,'언어')), '언어 코드 확인');
  const warnings = [], links = new Set(), used = new Map(), sources = new Map();
  checkContent(draft);
  function link(url) {
    const href = publicURL(url);
    links.add(href);
    return href;
  }
  if ('sources' in draft) for (const s of list(draft.sources, '근거')) {
    keys(s, ['id','kind','title','note','url'], '근거');
    const id = identifier(s.id);
    requireThat(!sources.has(id), '중복 근거 ' + id);
    requireThat(['author','project','web','observation','example'].includes(s.kind), '근거 유형 ' + id);
    string(s.title, '근거 제목'); string(s.note, '확인 위치와 근거 내용');
    sources.set(id, {...s, url:s.kind === 'web' || 'url' in s ? link(s.url) : ''});
  }
  function metadata() {
    if (!['alternatives','summary','tags','keywords'].some(k => k in draft)) return;
    const values = {title,summary:string(draft.summary,'요약')};
    for (const key of ['alternatives','tags','keywords']) {
      const items = list(draft[key],key).map(v => string(v,key).trim());
      requireThat(new Set(items).size === items.length, key+' 중복');
      if (key === 'alternatives') requireThat(items.length === 2 && !items.includes(title.trim()), '대표 외 제목 두 개 필요');
      values[key] = items.join(key === 'alternatives' ? '\n- ' : ', ');
    }
    files.set('metadata.md', fill(template('metadata.md'),values)+'\n');
  }
  metadata();
  for (const t of [title,...(draft.alternatives || [])])
    if (/무조건|100%|완벽한|절대 실패|세계 최초|역대급/.test(t)) warnings.push('과장 가능성이 있는 제목 검토');
  const anecdote = /(?:직접|제가|저는|일주일|한 달).{0,30}(?:썼|사용했|방문했|봤|보니|느꼈|샀)|더라고요/;
  const stale = /안녕하세요[ ,!]*여러분|끝까지 읽어|지금부터 알아|도움이 되셨다면|지금까지 알아/;
  function cite(block, position) {
    const refs = 'refs' in block ? list(block.refs,'근거 번호').map(id => {
      requireThat(sources.has(id), '없는 근거 번호 ' + id);
      if (!used.has(id)) used.set(id,new Set());
      used.get(id).add(position);
      return sources.get(id);
    }) : [];
    if (block.experience !== undefined) requireThat(typeof block.experience === 'boolean','experience 참거짓 필요');
    const prose = inlineText(block.text);
    if (['ol','ul','flow'].includes(block.type) && Array.isArray(block.items)) block.items.forEach(inlineText);
    if (block.experience || (['p','lead'].includes(block.type) && anecdote.test(prose))) {
      requireThat(refs.some(s=>s.kind === 'author' || (s.kind === 'example' && /가상|예시/.test(prose))),
        '체험 근거 확인 필요 ' + position);
    }
    if (block.type === 'p' && stale.test(prose)) warnings.push('상투적인 안내 문구 검토 ' + position);
    if (block.type === 'chart') requireThat(refs.length, '그래프 자료 출처 필요');
    return refs.filter(s=>s.url).map(s =>
      `<a href="${html(s.url)}" style="font-size:0.88em">${html(s.title)}</a>`).join(' · ');
  }
  function finish() {
    const notes = [];
    for (const [id,s] of sources) {
      requireThat(used.has(id), '본문에 연결되지 않은 근거 ' + id);
      notes.push(`## ${id} · ${s.title} (${s.kind})\n\n본문 블록 ${[...used.get(id)].join(', ')}\n\n${s.note}` + (s.url ? '\n\n'+s.url : ''));
    }
    if (notes.length) files.set('sources.md','# 근거와 확인 범위\n\n'+notes.join('\n\n')+'\n');
    return {warnings,links:[...links]};
  }
  return {link,cite,finish};
}
module.exports = {editorial};
