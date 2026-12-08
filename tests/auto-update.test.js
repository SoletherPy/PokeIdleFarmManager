'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startAutoUpdate } = require('../electron/auto-update');

test('automatic updates run only in supported packaged apps and report updater errors', async () => {
  const errors = [];
  let errorHandler;
  let checks = 0;
  const updater = {
    autoDownload: false,
    autoInstallOnAppQuit: false,
    on(eventName, handler) {
      assert.equal(eventName, 'error');
      errorHandler = handler;
    },
    checkForUpdatesAndNotify() {
      checks += 1;
      return Promise.reject(new Error('offline'));
    },
  };
  const logger = { error: (...args) => errors.push(args) };

  assert.equal(startAutoUpdate({ isPackaged: false }, updater, logger), false);
  assert.equal(startAutoUpdate({ isPackaged: true }, updater, logger, 'darwin'), false);
  assert.equal(checks, 0);

  assert.equal(startAutoUpdate({ isPackaged: true }, updater, logger, 'linux'), true);
  assert.equal(updater.autoDownload, true);
  assert.equal(updater.autoInstallOnAppQuit, true);
  assert.equal(checks, 1);
  await new Promise(setImmediate);
  assert.equal(typeof errorHandler, 'function');
  errorHandler(new Error('feed unavailable'));
  assert.equal(errors.length, 2);
  assert.match(errors[0][0], /Automatic update check failed/);
});

test('Windows release builds use the updater-compatible NSIS installer and GitHub Releases', () => {
  const pkg = require('../package.json');
  assert.equal(pkg.build.win.target, 'nsis');
  assert.equal(pkg.build.publish[0].provider, 'github');
  assert.equal(pkg.build.publish[0].releaseType, 'release');
  assert.equal(pkg.scripts['dist:win'].includes('--publish never'), true);
});

test('Linux AppImage and unsigned macOS DMG/ZIP targets are configured', () => {
  const pkg = require('../package.json');
  assert.equal(pkg.build.linux.target, 'AppImage');
  assert.equal(pkg.scripts['dist:linux'].includes('--publish never'), true);
  assert.deepEqual(pkg.build.mac.target, ['dmg', 'zip']);
  assert.equal(pkg.build.mac.identity, null);
  assert.equal(pkg.build.mac.notarize, false);
  assert.match(pkg.scripts['dist:mac'], /--x64\s+--arm64/);
});
