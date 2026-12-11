'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { inflateSync } = require('node:zlib');

const ui = path.join(__dirname, '..', 'electron', 'ui');
const read = name => fs.readFileSync(path.join(ui, name), 'utf8');
const html = read('index.html');
const stylesheet = read('styles.css');
const renderer = read('app.js');
const ids = ['main', 'farm-1', 'farm-2', 'farm-3'];

function preview(fetchResource) {
  const source = fs.readFileSync(path.join(__dirname, '..', 'field-station', 'preview-client.js'), 'utf8');
  return vm.runInNewContext(source + '\nwindow.fieldStationPreview', { structuredClone, window: {}, fetch: fetchResource });
}

test('the shell uses its own scripts, images, CSS and system fonts', () => {
  const refs = [
    ...Array.from(html.matchAll(/(?:src|href)="([^"]+)"/g), match => match[1]),
    ...Array.from(stylesheet.matchAll(/url\("([^"]+)"\)/g), match => match[1]),
  ];
  for (const ref of refs) {
    const relative = path.relative(ui, path.resolve(ui, ref));
    assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative), ref);
    assert.ok(fs.statSync(path.join(ui, relative)).isFile(), ref);
  }
  assert.match(html, /img-src 'self'/);
  assert.match(html, /connect-src 'self';/);
  assert.doesNotMatch(html, /preview-client|messages\.js/);
  assert.match(html, /font-src 'none'/);
  assert.doesNotMatch(renderer + html + stylesheet, /web[\\/]assets|getPokemonSprite|@font-face/);
  const pkg = require('../package.json');
  assert.equal(pkg.productName, 'PokeIdle Field Station');
  assert.equal(pkg.build.appId, 'io.github.soletherpy.pokeidlefarmmanager');
  assert.equal(pkg.build.linux.icon, 'electron/ui/assets/station.png');
  const root = path.join(__dirname, '..');
  const ico = fs.readFileSync(path.join(root, pkg.build.win.icon));
  assert.equal(ico.readUInt16LE(2), 1);
  const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => ico[6 + i * 16] || 256);
  assert.deepEqual(sizes, [16, 24, 32, 48, 64, 128, 256]);
  const icns = fs.readFileSync(path.join(root, pkg.build.mac.icon));
  assert.equal(icns.toString('ascii', 0, 4), 'icns');
  assert.equal(icns.readUInt32BE(4), icns.length);
  const icon = fs.readFileSync(path.join(ui, 'assets', 'station.png'));
  assert.equal(icon.readUInt32BE(16), 1024);
  assert.equal(icon.readUInt32BE(20), 1024);
  const signature = Buffer.from('89504e470d0a1a0a', 'hex');
  for (const name of fs.readdirSync(path.join(ui, 'assets'))) {
    const png = fs.readFileSync(path.join(ui, 'assets', name));
    assert.ok(png.subarray(0, 8).equals(signature), name);
    const data = [];
    for (let offset = 8; offset < png.length;) {
      const size = png.readUInt32BE(offset);
      if (png.toString('ascii', offset + 4, offset + 8) === 'IDAT') data.push(png.subarray(offset + 8, offset + 8 + size));
      offset += 12 + size;
    }
    const rowBytes = 1 + png.readUInt32BE(16) * 4;
    assert.equal(inflateSync(Buffer.concat(data)).length, rowBytes * png.readUInt32BE(20), name);
  }
  const portraits = ids.map(id => fs.readFileSync(path.join(ui, 'assets', id + '.png')));
  assert.equal(new Set(portraits.map(p => p.toString('base64'))).size, 4);
  for (const file of fs.readdirSync(ui).filter(f => f.endsWith('.js'))) new vm.Script(read(file), { filename: file });
});

test('all static controls and icon names resolve in each supported language', () => {
  const locales = Object.keys(JSON.parse(read('locales/index.json')));
  const keys = new Set(Array.from(html.matchAll(/data-i18n="([^"]+)"/g), m => m[1]));
  for (const [, pairs] of html.matchAll(/data-i18n-attr="([^"]+)"/g)) {
    for (const pair of pairs.split(';')) keys.add(pair.split(':')[1]);
  }
  for (const [, key] of renderer.matchAll(/\bt\(\s*'([\w.-]+)'\s*[,)]/g)) keys.add(key);
  for (const locale of locales) {
    const labels = JSON.parse(read('locales/' + locale + '.json'));
    for (const key of keys) assert.ok(labels[key], locale + ' is missing ' + key);
  }
  const icon = vm.runInNewContext(read('icons.js') + '\nstationGlyph', { document: { querySelectorAll: () => [] } });
  for (const [, name] of html.matchAll(/data-glyph="([^"]+)"/g)) assert.match(icon(name), /<path d=/, name);
  const idsInHtml = Array.from(html.matchAll(/\bid="([^"]+)"/g), m => m[1]);
  assert.equal(new Set(idsInHtml).size, idsInHtml.length, 'Duplicate control ID');
});

test('the local browser preview serves the production dashboard and all its translated messages', async (t) => {
  const { startPreview } = require('../field-station/preview.cjs');
  const { url, server } = await startPreview();
  t.after(() => new Promise(resolve => server.close(resolve)));
  const load = resource => fetch(new URL(resource, url));
  const page = await (await load('/')).text();
  const previewScript = '<script defer src="preview-client.js"></script>';
  assert.ok(page.includes(previewScript));
  assert.equal(page.replace(previewScript + '\n  ', ''), html);
  assert.equal(await (await load('app.js')).text(), renderer);
  const { names, bundles } = await preview(load).getLocales();
  assert.deepEqual(names, JSON.parse(read('locales/index.json')));
  for (const code of Object.keys(names)) assert.deepEqual(bundles[code], JSON.parse(read(`locales/${code}.json`)));
});

test('preview navigation and power controls maintain four separate sessions', async () => {
  const client = preview();
  const initial = await client.getState();
  assert.ok(ids.every(id => initial.slots[id].status === 'hibernated'));
  let state = await client.setViewMode('grid');
  assert.equal(state.slots.main.status, 'running');
  await client.startAllSlots();
  state = await client.slotAction('farm-1', 'toggle-mute');
  assert.equal(state.slots['farm-1'].muted, false);
  assert.equal(state.slots['farm-2'].muted, true);
  state = await client.hibernateFarmSlots();
  assert.ok(ids.slice(1).every(id => state.slots[id].status === 'hibernated'));
  assert.equal(state.slots.main.status, 'running');
  state = await client.setViewMode('farm-3');
  assert.equal(state.slots['farm-3'].activePokemon.name, 'Cavern Snail');
  assert.equal(state.activeSlot, 'farm-3');
  assert.ok(state.slots.main.sessionSummary.pokemonXp > 0);
});

test('preview settings can be edited, cancelled by the caller, and reset', async () => {
  const client = preview();
  const state = await client.getState();
  state.config.accounts[0].name = 'North plot';
  assert.equal((await client.getState()).config.accounts[0].name, 'Main');
  const saved = await client.saveConfig({ accounts: state.config.accounts, farmFpsCap: 30 });
  assert.equal(saved.config.accounts[0].name, 'North plot');
  assert.equal(saved.config.farmFpsCap, 30);
  const reset = await client.resetConfig();
  assert.equal(reset.config.accounts[0].name, 'Main');
  assert.equal(reset.config.farmFpsCap, 15);
});

test('Scout handles resting sessions, route ranking, filters, partners and bounty slots', async () => {
  const client = preview();
  const params = { slotId: 'main', rankingMode: 'xp', accessibleOnly: true, region: '' };
  assert.equal((await client.evaluateScout(params)).reason, 'not-started');
  await client.slotAction('main', 'start');
  const list = await client.getPokemonList('main');
  assert.equal(list.pokemonList[0].name, 'Mossback');
  const xp = await client.evaluateScout(params);
  assert.equal(xp.report.routes[0].title, 'Heather Ridge');
  const gold = await client.evaluateScout({ ...params, rankingMode: 'gold', includeBountyBoard: true });
  assert.equal(gold.report.routes[0].title, 'Brook Pass');
  assert.equal(gold.bountyBoard.slots.length, 2);
  const unlocked = await client.evaluateScout({ ...params, accessibleOnly: false, region: 'kanto' });
  assert.equal(unlocked.report.routes[0].title, 'Fogbank Trail');
  assert.ok(unlocked.report.routes.every(r => r.region === 'kanto'));
});

test('Scout ignores results from a previous account or a closed drawer and follows roster revisions', async () => {
  const lists = [], evaluations = [];
  const client = {
    getPokemonList() { const call = Promise.withResolvers(); lists.push(call); return call.promise; },
    evaluateScout() { const call = Promise.withResolvers(); evaluations.push(call); return call.promise; },
  };
  const headers = new Set(['view-name', 'client-version', 'client-edition']);
  const document = {
    getElementById: id => headers.has(id) ? {} : null, querySelectorAll: () => [], querySelector: () => null,
  };
  const appState = { slots: { main: { pokemonListRevision: 1 }, 'farm-1': { pokemonListRevision: 1 } } };
  const bootstrap = renderer.indexOf('  if (document.readyState');
  assert.ok(bootstrap > 0);
  const { scoutUi, toggleScoutDrawer } = vm.runInNewContext(renderer.slice(0, bootstrap) +
    'appState = window.state; return { scoutUi, toggleScoutDrawer }; })()', {
    window: { pokeidleClient: client, state: appState }, document, setTimeout, clearTimeout,
    requestAnimationFrame: () => 1, cancelAnimationFrame() {},
  });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  scoutUi.partnerLists.main = { revision: 1, pokemonList: [] };
  toggleScoutDrawer(true, 'main');
  toggleScoutDrawer(true, 'farm-1');
  evaluations[0].resolve({ ready: true, slotId: 'main' });
  await settle();
  assert.equal(scoutUi.result, null);
  assert.equal(scoutUi.loading, true);
  appState.slots['farm-1'].pokemonListRevision = 2;
  lists[0].resolve({ revision: 1, pokemonList: [] });
  await settle();
  assert.equal(lists.length, 2);
  lists[1].resolve({ revision: 2, pokemonList: [] });
  await settle();
  assert.equal(evaluations.length, 2);
  toggleScoutDrawer(false);
  evaluations[1].resolve({ ready: true, slotId: 'farm-1' });
  await settle();
  assert.equal(scoutUi.result, null);
});
