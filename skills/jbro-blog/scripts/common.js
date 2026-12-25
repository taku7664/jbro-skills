'use strict';

const fs = require('node:fs');
const path = require('node:path');

function requireThat(ok, why) {
  if (!ok) throw new Error(why);
}
function string(value, label) {
  requireThat(typeof value === 'string' && value.trim(), label + ' 문자열 필요');
  return value;
}
function list(value, label) {
  requireThat(Array.isArray(value) && value.length, label + ' 목록 필요');
  return value;
}
function keys(obj, allowed, label) {
  requireThat(obj && typeof obj === 'object' && !Array.isArray(obj), label + ' 객체 필요');
  for (const key of Object.keys(obj)) requireThat(allowed.includes(key), label + ' 미지원 항목 ' + key);
}
function readJSON(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}
function html(value) {
  const entities = {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'};
  return String(value).replace(/[&<>"']/g, ch => entities[ch]);
}
function template(name) {
  return fs.readFileSync(path.join(__dirname, '../templates', name), 'utf8').trim();
}
// Substitute exactly once. Article content may itself explain template syntax.
function fill(source, values) {
  return source.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    requireThat(Object.hasOwn(values, key), '양식 값 누락 ' + key);
    return values[key];
  });
}
function identifier(id) {
  requireThat(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(string(id,'ID')), 'ID는 영문 시작, 숫자, 밑줄, 하이픈 허용');
  return id;
}
module.exports = {requireThat, string, list, keys, readJSON, html, template, fill, identifier};
