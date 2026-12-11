'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT_DIR = path.join(__dirname, '..');
const { startAutoUpdate } = require('../electron/auto-update');
const { createConfigStore, normalizeClientConfig } = require('../electron/config-store');
const { createFileLogger, teeConsole } = require('../electron/logger');

test('automatic updates are re-checked periodically until an update has been downloaded', () => {
  const intervals = [];
  const originalSetInterval = global.setInterval;
  global.setInterval = (fn, ms) => {
    intervals.push({ fn, ms });
    return { unref() {} };
  };
  try {
    let checks = 0;
    const handlers = {};
    const updater = {
      on(eventName, handler) { handlers[eventName] = handler; },
      once(eventName, handler) { handlers[eventName] = handler; },
      checkForUpdatesAndNotify() {
        checks += 1;
        return Promise.resolve(null);
      },
    };
    assert.equal(startAutoUpdate({ isPackaged: true }, updater, { error() {} }, 'win32', { checkIntervalMs: 1000 }), true);
    assert.equal(checks, 1);
    assert.equal(intervals.length, 1);
    assert.equal(intervals[0].ms, 1000);
    intervals[0].fn();
    assert.equal(checks, 2);
    handlers['update-downloaded']();
    intervals[0].fn();
    assert.equal(checks, 2, 'no further checks once an update is waiting to be installed');
  } finally {
    global.setInterval = originalSetInterval;
  }
});

test('release artifact names are GitHub-safe so updater metadata matches the uploaded files', () => {
  const pkg = require('../package.json');
  const patterns = [
    pkg.build.win.artifactName,
    pkg.build.nsis.artifactName,
    pkg.build.linux.artifactName,
    pkg.build.mac.artifactName,
  ];
  for (const pattern of patterns) {
    assert.equal(typeof pattern, 'string');
    // GitHub renames assets containing spaces; latest*.yml would then point to a missing file.
    assert.doesNotMatch(pattern, /\s|\$\{productName\}/, pattern);
  }
  assert.equal(pkg.build.directories.output, 'dist');
});

test('the POSIX launcher keeps LF line endings', () => {
  const script = fs.readFileSync(path.join(ROOT_DIR, 'launch_client.sh'), 'utf8');
  assert.equal(script.includes('\r'), false, 'CRLF breaks "#!/usr/bin/env sh" and "set -eu" on Linux/macOS');
  const attributes = fs.readFileSync(path.join(ROOT_DIR, '.gitattributes'), 'utf8');
  assert.match(attributes, /^\*\.sh\s+text\s+eol=lf$/m);
});

test('an unreadable config file is preserved as a backup instead of being overwritten', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pifm-config-'));
  fs.writeFileSync(path.join(dir, 'client-config.json'), '{ "gameUrl": "https://pokeidle.io/app", ');
  const originalWarn = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args.join(' '));
  try {
    const store = createConfigStore(dir);
    assert.equal(store.get().gameUrl, 'https://pokeidle.io/app');
  } finally {
    console.warn = originalWarn;
  }
  const backups = fs.readdirSync(dir).filter((name) => name.startsWith('client-config.json.corrupt-'));
  assert.equal(backups.length, 1);
  assert.equal(warnings.length, 1);
});

test('partial account migrations only apply positional names to records without an ID', () => {
  const accounts = [{ id: 'farm-2', name: 'Orchard' }, { name: 'Legacy farm' }];
  for (const config of [normalizeClientConfig({ accounts }), normalizeClientConfig({}, { accounts })]) {
    assert.deepEqual(config.accounts.map(account => account.name), ['Main', 'Legacy farm', 'Orchard', 'Farm 3']);
  }
});

test('failed config updates and resets preserve the last committed configuration', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pifm-config-write-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = createConfigStore(dir);
  const saved = store.update({ autoStartAll: true });
  fs.mkdirSync(store.configPath + '.tmp');
  for (const change of [() => store.update({ gameUrl: 'https://example.invalid/' }), () => store.reset()]) {
    assert.throws(change);
    assert.deepEqual(store.get(), saved);
    assert.deepEqual(createConfigStore(dir).get(), saved);
  }
});

test('config read errors leave the original path intact', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pifm-config-read-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const invalidPath = path.join(dir, 'client-config.json');
  fs.mkdirSync(invalidPath);
  assert.throws(() => createConfigStore(dir), { code: 'EISDIR' });
  assert.deepEqual(fs.readdirSync(dir), ['client-config.json']);
});

test('a failed backup preserves the malformed JSON and reports the filesystem error', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pifm-config-backup-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  t.mock.method(Date, 'now', () => 42);
  const file = path.join(dir, 'client-config.json');
  fs.writeFileSync(file, '{incomplete');
  fs.mkdirSync(file + '.corrupt-42');
  assert.throws(() => createConfigStore(dir), error => error.syscall === 'rename');
  assert.equal(fs.readFileSync(file, 'utf8'), '{incomplete');
});

test('the file logger appends formatted lines, rotates large files at startup, and caps its size', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pifm-logs-'));
  const filePath = path.join(dir, 'main.log');
  fs.writeFileSync(filePath, 'x'.repeat(200));

  const logger = createFileLogger(dir, { maxBytes: 100 });
  assert.equal(fs.existsSync(`${filePath}.1`), true, 'an oversized previous log is rotated');

  const sink = { lines: [] };
  sink.warn = (...args) => sink.lines.push(args);
  teeConsole(logger, sink);
  sink.warn('[Test] value %d', 42);
  for (let i = 0; i < 20; i += 1) logger.write('info', ['filler line that grows the file']);
  logger.close();

  return new Promise((resolve) => setTimeout(resolve, 50)).then(() => {
    const content = fs.readFileSync(filePath, 'utf8');
    assert.match(content, /\[warn\] \[Test\] value 42/);
    assert.match(content, /Log size limit reached/);
    assert.ok(Buffer.byteLength(content) < 400);
    assert.equal(sink.lines.length, 1, 'the original console method still runs');
  });
});
