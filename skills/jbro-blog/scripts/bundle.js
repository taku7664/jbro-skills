'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {requireThat, readJSON, keys} = require('./common');
const {render} = require('./render');

function prepare(input, options = {}) {
  const {files, pending, warnings, links} = render(readJSON(input), path.dirname(path.resolve(input)),
    options.uploads ? readJSON(options.uploads) : {});
  const unchecked = new Set(links);
  if (options.links) {
    const checks = readJSON(options.links);
    keys(checks,links,'링크 확인표');
    for (const [href,status] of Object.entries(checks)) {
      requireThat(Number.isInteger(status) && status >= 200 && status < 300, '링크 응답 확인 필요 ' + href);
      unchecked.delete(href);
    }
  }
  return {files, report:{files:[...files.keys()],pending,warnings,unchecked:[...unchecked]}};
}

function writeBundle(folder, files) {
  const root = path.resolve(folder);
  fs.mkdirSync(path.dirname(root),{recursive:true});
  // Reserve a new directory. Do not merge a build with a user's existing files.
  fs.mkdirSync(root);
  if ([...files.keys()].some(name=>name.startsWith('assets/'))) fs.mkdirSync(path.join(root,'assets'));
  for (const [name,data] of files) fs.writeFileSync(path.join(root,name),data,{flag:'wx'});
}

function compareBundle(folder, files) {
  const root = path.resolve(folder);
  const actual = new Set();
  function visit(rel) {
    for (const file of fs.readdirSync(path.join(root,rel),{withFileTypes:true})) {
      const name = rel+file.name;
      if (file.isDirectory() && name === 'assets') visit('assets/');
      else {
        requireThat(file.isFile() && files.has(name), '예상 밖 파일 ' + name);
        actual.add(name);
      }
    }
  }
  visit('');
  for (const [name,expected] of files) {
    requireThat(actual.has(name),'파일 누락 '+name);
    requireThat(fs.readFileSync(path.join(root,name)).equals(Buffer.from(expected)), '변경된 결과 '+name);
  }
}
module.exports = {prepare,writeBundle,compareBundle};
