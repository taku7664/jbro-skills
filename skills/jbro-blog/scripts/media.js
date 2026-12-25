'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {requireThat, keys, string, identifier, html, fill} = require('./common');

function localAsset(base, file, video, id) {
  const ext = path.extname(string(file, 'file')).toLowerCase();
  requireThat((video ? ['.mp4','.webm'] : ['.png','.jpg','.jpeg','.webp','.gif','.avif']).includes(ext),
    '지원하지 않는 매체 확장자 ' + id);
  const real = fs.realpathSync(path.resolve(base, file));
  const rel = path.relative(fs.realpathSync(base), real);
  requireThat(!path.isAbsolute(rel) && !rel.split(path.sep).includes('..') && fs.statSync(real).isFile(),
    '입력 폴더 밖의 매체 ' + id);
  const bytes = fs.readFileSync(real);
  const prefix = bytes.toString('latin1', 0, 12);
  const matches = {
    '.png': prefix.startsWith('\x89PNG\r\n\x1a\n'), '.jpg': prefix.startsWith('\xff\xd8\xff'),
    '.gif': /^GIF8[79]a/.test(prefix), '.webp': /^RIFF....WEBP/s.test(prefix),
    '.avif': /^....ftyp(avi[fs]|mif1)/s.test(prefix),
    '.mp4': prefix.slice(4,8) === 'ftyp', '.webm': prefix.startsWith('\x1aE\xdf\xa3')
  };
  requireThat(matches[ext === '.jpeg' ? '.jpg' : ext], '매체 형식 불일치 ' + id);
  return {name:'assets/' + id + ext, bytes};
}

function mediaManager(base, uploads, files, components, link) {
  const guide = [], pending = [], seen = new Set();
  let images = 0, videos = 0;
  keys(uploads, Object.keys(uploads || {}), '업로드 대응표');
  const unused = new Set(Object.keys(uploads));
  function render(item) {
    keys(item, ['id','file','url','need','alt','caption','video','generated'], '매체');
    const id = identifier(item.id);
    const key = id.toLowerCase();
    requireThat(!seen.has(key) && !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(id), '중복 또는 예약 매체 ID ' + id);
    seen.add(key);
    for (const flag of ['video','generated']) if (flag in item) requireThat(typeof item[flag] === 'boolean', flag+' 참거짓 필요');
    const alt = string(item.alt, '대체 설명 ' + id);
    const caption = (item.generated ? 'AI 생성 예시 · ' : '') + string(item.caption, '캡션 ' + id);
    const label = (item.video ? '영상 ' : '그림 ') + String(item.video ? ++videos : ++images).padStart(2,'0');
    const local = item.file === undefined ? null : localAsset(base, item.file, item.video, id);
    if (local) files.set(local.name, local.bytes);
    const src = unused.delete(id) ? link(uploads[id]) : item.url === undefined ? '' : link(item.url);
    if (!src) pending.push(id);
    const need = !local && !src ? string(item.need, '확보할 장면 ' + id) : '';
    const step = src ? '주소 연결' : local ? '업로드 필요' : '자료 필요';
    guide.push(`## ${id} · ${step}\n\n${local?.name || need || '온라인 자료'}\n\n대체 설명 — ${alt}\n\n캡션 — ${caption}`);
    function figure(url, preview) {
      if (!url && !preview) return `<!-- jbro-media:${id} -->`;
      const body = url ? fill(components[item.video ? 'video' : 'image'], {url:html(url),alt:html(alt)}) :
        fill(components.missing, {need:html(need)});
      return fill(components.figure, {body,label,caption:html(caption)});
    }
    return {article:figure(src,false), preview:figure(src || local?.name,true)};
  }
  function finish() {
    requireThat(!unused.size, '본문에 없는 매체 ID ' + [...unused].join(', '));
    if (guide.length) files.set('image-guide.md', '# 본문 순서와 매체 위치\n\n'+guide.join('\n\n')+'\n');
    return pending;
  }
  return {render, finish};
}
module.exports = {mediaManager};
