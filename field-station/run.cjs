'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const project = path.resolve(__dirname, '..');

function launch(args, profile, reportPrefix) {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.POKEIDLE_SMOKE_TEST;
  if (profile) env.POKEIDLE_DATA_DIR = profile;
  const executable = require('electron');
  const electronArgs = process.platform === 'linux' && reportPrefix ? ['--no-sandbox', ...args] : args;
  if (!reportPrefix) {
    const result = spawnSync(executable, electronArgs, { cwd: project, env, stdio: 'inherit' });
    if (result.error) throw result.error;
    return result.status ?? 1;
  }
  const logPath = profile + '.log';
  const log = fs.openSync(logPath, 'w');
  let result;
  try {
    result = spawnSync(executable, electronArgs, {
      cwd: project, env, stdio: ['ignore', log, log], timeout: 60000,
    });
  } finally {
    fs.closeSync(log);
  }
  const output = fs.readFileSync(logPath, 'utf8').trim();
  const line = output.split(/\r?\n/).find(s => s.startsWith(reportPrefix));
  if (result.error || result.status !== 0 || !line || !JSON.parse(line.slice(reportPrefix.length)).ok) {
    throw new Error([result.error?.message, output, `Electron exited with ${result.status ?? result.signal}`]
      .filter(Boolean).join('\n'));
  }
  return 0;
}

function testUi() {
  const temp = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(temp, 'pifm-ui-'));
  try {
    launch([path.join(__dirname, 'preview-test.cjs')], path.join(root, 'preview'), 'PREVIEW_REPORT:');
    console.log('PASS  Browser preview, controls, translations, responsive layout and original artwork');
    launch(['.', '--smoke-test'], path.join(root, 'desktop'), 'SMOKE_REPORT:');
    console.log('PASS  Visible Field Station dashboard with the production Electron bridge, Scout and automation');
  } finally {
    const target = fs.realpathSync(root);
    if (path.dirname(target) === temp && path.basename(target).startsWith('pifm-ui-')) {
      fs.rmSync(target, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
    }
  }
}

try {
  if (process.argv.includes('--test')) testUi();
  else process.exitCode = launch(['.', ...process.argv.slice(2)]);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
