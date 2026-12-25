'use strict';

const {prepare,writeBundle,compareBundle} = require('./bundle');
const {requireThat} = require('./common');

const help = 'node scripts/blog.js check|build|verify INPUT.json [OUT] [--uploads MAP.json] [--links STATUS.json] [--ready]';
function run(args) {
  const [mode,input,...rest] = args;
  if (mode === '--help') return {usage:help};
  requireThat(['check','build','verify'].includes(mode) && input, help);
  const out = mode === 'check' ? undefined : rest.shift();
  requireThat(mode === 'check' || (out && !out.startsWith('--')),help);
  const options = {};
  while (rest.length) {
    const flag = rest.shift();
    requireThat(['--uploads','--links','--ready'].includes(flag) && !Object.hasOwn(options,flag.slice(2)),help);
    if (flag === '--ready') options.ready = true;
    else {
      requireThat(rest[0] && !rest[0].startsWith('--'),help);
      options[flag.slice(2)] = rest.shift();
    }
  }
  const {files,report} = prepare(input,options);
  if (options.ready) requireThat(!report.pending.length && !report.unchecked.length && !report.warnings.length,
    '확인할 사항이 남음 '+ JSON.stringify(report));
  if (mode === 'build') writeBundle(out,files);
  if (out) compareBundle(out,files);
  return {mode,...report};
}
if (require.main === module) {
  try { console.log(JSON.stringify(run(process.argv.slice(2)),null,2)); }
  catch (error) {
    console.error(error instanceof SyntaxError ? 'JSON 문법 확인 필요' : error.message);
    process.exitCode = 1;
  }
}
module.exports = {run};
