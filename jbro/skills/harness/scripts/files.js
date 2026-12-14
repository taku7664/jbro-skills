'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const hash = text => createHash('sha256').update(text).digest('hex');
const norm = text => text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trimEnd();
const size = text => ({lines:norm(text).split('\n').length, chars:norm(text).length});
const excluded = /^(?:\.git|\.svn|node_modules|dist|build|out|coverage|target|vendor|worktrees|\.cache|\.venv|library|temp|obj|bin|\.env.*|credentials.*|secret[s.]?.*|.*\.(pem|key|pfx|p12|bak)|id_(rsa|ed25519).*|병신일기\.md)$/i;

function rootAt(dir) {
  if (!dir || !path.isAbsolute(dir)) throw Error('절대 경로로 작업 루트를 지정하세요.');
  const root = fs.realpathSync(dir);
  if (!fs.statSync(root).isDirectory() || path.parse(root).root === root ||
      path.resolve(dir) !== root && path.relative(path.resolve(dir), root) !== '')
    throw Error('링크가 없는 실제 작업 폴더를 지정하세요.');
  return root;
}

function projectRoot(dir) {
  const root=rootAt(dir);
  const home=require('node:os').homedir();
  const profiles=[home,path.join(home,'.codex'),path.join(home,'.claude'),
    process.env.CODEX_HOME,process.env.CLAUDE_CONFIG_DIR];
  for(const profile of profiles) {
    if(!profile || !path.isAbsolute(profile)) continue;
    const actual=fs.existsSync(profile)?fs.realpathSync(profile):path.resolve(profile);
    if(path.relative(actual,root)==='') throw Error('개인 프로필을 프로젝트로 지정할 수 없습니다.');
  }
  return root;
}

function safePart(name) {
  return name && !excluded.test(name) && !/[\\/:*?"<>|\x00-\x1f]/.test(name) &&
    !/[. ]$/.test(name) && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name);
}

function resolveFile(root, name, directory=false) {
  if (typeof name !== 'string' || !name.split('/').every(safePart)) throw Error('허용되지 않은 경로');
  let cursor = root;
  const parts = name.split('/');
  for (const [i, part] of parts.entries()) {
    cursor = path.join(cursor,part);
    const info = fs.lstatSync(cursor,{throwIfNoEntry:false});
    if (!info) continue;
    if (info.isSymbolicLink() || (!directory && i === parts.length-1 ? !info.isFile() || info.nlink !== 1 :
        !info.isDirectory() || fs.existsSync(path.join(cursor,'.git'))))
      throw Error('연결·중첩 저장소·비정상 대상 거절: '+name);
  }
  return cursor;
}

function read(root,name) {
  const file = resolveFile(root,name);
  const info = fs.lstatSync(file,{throwIfNoEntry:false});
  if (!info) return null;
  if (info.size > 2*1024*1024) throw Error('파일 크기 확인 필요: '+name);
  const bytes = fs.readFileSync(file);
  const text = bytes.toString('utf8');
  if (text.includes('\0') || !Buffer.from(text).equals(bytes)) throw Error('UTF-8 확인 필요: '+name);
  return text;
}

// Stream media and other proof inputs without interpreting or returning their contents.
function fileHash(root,name,requireContent=false) {
  const file=resolveFile(root,name);
  const fd=fs.openSync(file,'r');
  try {
    const before=fs.fstatSync(fd,{bigint:true});
    if(requireContent&&before.size===0n)throw Error('빈 증거 원본');
    const digest=createHash('sha256');
    const buffer=Buffer.allocUnsafe(64*1024);
    for(let n;(n=fs.readSync(fd,buffer))>0;)digest.update(buffer.subarray(0,n));
    const after=fs.fstatSync(fd,{bigint:true});
    if(before.mtimeNs!==after.mtimeNs||before.size!==after.size)throw Error('증거 파일 변경');
    return digest.digest('hex');
  } finally {fs.closeSync(fd);}
}

module.exports = {fileHash,rootAt,projectRoot,safePart,resolveFile,read,hash,norm,size};
