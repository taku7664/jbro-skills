'use strict';

const {requireThat, string} = require('./common');

// Offline checks only. A host name alone cannot establish permission to publish.
function publicURL(raw) {
  const fail = '공개 HTTP(S) 주소 필요';
  requireThat(/^https?:\/\/[^\s\\]+$/i.test(string(raw, 'URL')), fail);
  let url;
  try { url = new URL(raw); } catch { throw new Error(fail); }
  const host = url.hostname.replace(/\.$/, '');
  requireThat(!url.username && !url.password && host.includes('.') &&
    !/(^|\.)(local|internal|localhost|lan|corp|home|intranet)$|^\[|^(0|10|127|169\.254|192\.168|172\.(1[6-9]|2\d|3[01]))\./i.test(host), fail);
  for (const key of url.searchParams.keys())
    requireThat(!/^(token|access_token|auth|api[_-]?key|secret|password|x-(amz|goog)-signature|signature|sig)$/i.test(key),
      '인증 쿼리 제외');
  return url.href;
}

function checkText(text) {
  requireThat(!/(?:-----BEGIN [\w ]*PRIVATE KEY-----|(?:api[_-]?key|password|secret|access[_-]?token)["']?\s*[:=]\s*\S+|bearer\s+[\w.-]{8,}|gh[pousr]_\w{18,}|\/(?:Users|home)\/[^/]+\/|file:\/\/)/i.test(text),
    '비밀값 또는 개인 경로 의심. 공개용으로 치환 필요');
  requireThat(!/[\w.+-]+@[\w.-]+\.[a-z]{2,}|01[016789][ -]?\d{3,4}[ -]?\d{4}/i.test(text),
    '연락처 공개 범위 확인 후 익명화 필요');
  requireThat(!/(?:^|[\s"'(])[a-z]:[\\/]+/i.test(text),'공개할 수 없는 파일 경로');
  for (const [url] of text.matchAll(/https?:\/\/[^\s<>"'()]+/gi)) publicURL(url);
}

function checkContent(value) {
  if (typeof value === 'string') checkText(value);
  else if (value && typeof value === 'object') {
    for (const child of Object.values(value)) checkContent(child);
  }
}

// Inline formatting may split a single visible address across several text nodes.
function inlineText(value) {
  if (!Array.isArray(value)) return value || '';
  const text = value.map(part=>typeof part === 'string' ? part : part?.text).join('');
  checkText(text);
  return text;
}
module.exports = {publicURL,checkContent,inlineText};
