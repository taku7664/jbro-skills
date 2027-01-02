'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const {run} = require('../skills/jbro-harness/scripts/project');
const root = fs.realpathSync(path.join(__dirname, '..'));

test('이 저장소의 규칙과 도구는 프로젝트 스킬 배포본에 포함하지 않는다', () => {
  const folders = dir => fs.readdirSync(path.join(root,dir),{withFileTypes:true})
    .filter(item => item.isDirectory()).map(item => item.name).sort();
  assert.deepEqual(folders('skills'),['jbro-blog','jbro-code-manager','jbro-harness','jbro-idea','jbro-plan','jbro-reference','jbro-youtube']);
  assert.deepEqual(folders('jbro/skills'),['blog','code-manager','harness','idea','plan','reference','youtube']);
  assert.equal(fs.existsSync(path.join(root,'claude/.claude-plugin/plugin.json')),false);
  assert.equal(require('../plugin.json').name,'jbro-skills');
  assert.equal(require('../.claude-plugin/marketplace.json').name,'jbro-skills');
  assert.equal(require('../plugin.json').extensions['com.openai'].onboardingSkill,
    './skills/jbro-harness/SKILL.md');
});

test('두 환경에서 저장소별 작업에 필요한 원본만 선택한다', () => {
  const cases = [
    ['스킬 수정', 'change', ['security']],
    ['스테이징한 것만 커밋', 'commit', ['security']],
    ['PR 초안만 작성', 'draft', ['pr-form']],
    ['PR 올려 줘', 'publish', ['draft','pr-form','security']],
    ['이슈 등록', 'issue', ['security']],
    ['결과만 짧게 알려 줘', 'report', ['briefing']],
  ];
  for (const environment of ['codex','claude']) {
    const context = {environment,cwd:'scripts'};
    const check = run(['check',root],context);
    assert.deepEqual(check.errors,[]);
    assert.deepEqual(check.warnings,[]);
    assert.equal(check.total,7);
    assert.equal(check.coverage.unverified,0);
    for (const [request,route,required] of cases) {
      const result = run(['simulate',root],{...context,request});
      assert.equal(result.status,'predicted');
      assert.equal(result.route,route);
      const actual = result.stages.flatMap(s=>s.documents.map(d=>d.id));
      assert.deepEqual(new Set(actual),new Set(['boundary',route,...required]));
      assert.deepEqual(result.auto,environment==='claude'?['CLAUDE.md','AGENTS.md']:['AGENTS.md']);
    }
  }
});
