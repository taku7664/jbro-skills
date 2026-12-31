'use strict';

// @file plan-leak.test.js: jbro-plan의 재는 도구를 시험하는 Python 파일을 저장소 시험에 넣는다
// 하지 않는 일: 도구를 직접 시험하지 않는다. 시험은 plan_leak/test_leak.py에 있다.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const {execFile} = require('node:child_process');
const python = process.platform === 'win32' ? 'python' : 'python3';

test('단계 밖의 파일을 열었는지 재는 도구', (t, done) => {
  execFile(python, ['-m', 'unittest', 'discover', '-s', path.join(__dirname, 'plan_leak')], {encoding:'utf8',windowsHide:true}, (error, out, err) => {
    try { assert.ok(!error, err); assert.match(err, /Ran [1-9]\d* tests/); done(); } catch (wrong) { done(wrong); }
  });
});
