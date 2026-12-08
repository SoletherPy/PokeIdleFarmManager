'use strict';

const { ipcRenderer, webFrame } = require('electron');

function readArg(prefix) {
  const entry = process.argv.find((arg) => typeof arg === 'string' && arg.startsWith(prefix));
  return entry ? entry.slice(prefix.length) : '';
}

const slotId = readArg('--pokeidle-slot=') || 'main';
const expectedOrigin = readArg('--pokeidle-origin=') || 'https://pokeidle.io';

function shouldObserveCurrentOrigin() {
  try {
    return window.top === window && window.location.origin === expectedOrigin;
  } catch {
    return false;
  }
}

const channelSecret = `pifm_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;

function buildMainWorldObserverScript(secret) {
  return `(function () {
    'use strict';
    const SECRET = ${JSON.stringify(secret)};
    const OriginalWebSocket = window.WebSocket;
    if (typeof OriginalWebSocket !== 'function') return;

    function detectPacketType(raw) {
      if (typeof raw !== 'string') return null;
      const head = raw.slice(0, 48);
      if (head.includes('"t":"welcome"')) return 'welcome';
      if (head.includes('"t":"estado"')) return 'estado';
      if (head.includes('"t":"campo.init"')) return 'campo.init';
      if (head.includes('"t":"campo"')) return 'campo';
      return null;
    }

    function onSocketMessage(event) {
      const packetType = detectPacketType(event.data);
      if (!packetType) return;
      let parsed;
      try {
        parsed = JSON.parse(event.data);
      } catch {
        return;
      }
      window.postMessage({ __pifmSecret: SECRET, kind: 'ws-packet', packetType, payload: parsed }, window.location.origin);
    }

    let ObservedWebSocket;
    ObservedWebSocket = new Proxy(OriginalWebSocket, {
      construct(target, args, newTarget) {
        const ws = Reflect.construct(target, args, newTarget === ObservedWebSocket ? target : newTarget);
        try {
          const targetUrl = new URL(String(args[0]), window.location.href);
          if (targetUrl.host === window.location.host) {
            ws.addEventListener('message', onSocketMessage);
          }
        } catch {
          // Ignore malformed or non-standard URLs.
        }
        return ws;
      },
    });

    OriginalWebSocket.prototype.constructor = ObservedWebSocket;
    window.WebSocket = ObservedWebSocket;
  })();`;
}

function buildCatalogExtractorScript() {
  return `(async function () {
    'use strict';
    const origin = window.location.origin;
    const fetchJson = async (relPath, optional = false) => {
      try {
        const res = await fetch(origin + '/' + relPath, { cache: 'no-cache' });
        if (!res.ok) {
          if (optional) return null;
          throw new Error(relPath + ': HTTP ' + res.status);
        }
        return await res.json();
      } catch (err) {
        if (optional) return null;
        throw err;
      }
    };

    const safeImport = async (relPath) => {
      try {
        return await import(origin + '/' + relPath);
      } catch {
        return null;
      }
    };

    const versionLink = document.querySelector('link[href*="estilo.css?v="]');
    const version = versionLink?.getAttribute('href')?.split('v=')[1] || 'live';

    const [cr, novos, outlandNovos, formas, overrides] = await Promise.all([
      fetchJson('assets/creatures.json', false),
      fetchJson('assets/creatures-novos.json', true),
      fetchJson('assets/creatures-outland-novos.json', true),
      fetchJson('assets/creatures-formas.json', true),
      fetchJson('assets/creatures-audit-overrides.json', true),
    ]);

    const list = [...(cr?.creatures ?? [])];
    if (novos?.creatures?.length) list.push(...novos.creatures);
    if (outlandNovos?.creatures?.length) list.push(...outlandNovos.creatures);
    if (formas?.creatures?.length) list.push(...formas.creatures);

    const [outland, ajustes, planilhas, baseOutland, evolucoes, especiais, golpesOrre, megas] = await Promise.all([
      safeImport('shared/outland.mjs'),
      safeImport('shared/ajustes-especie-espelho.mjs'),
      safeImport('shared/golpes-planilhas.mjs'),
      safeImport('shared/herdar-base-outland.mjs'),
      safeImport('shared/evolucoes-cruzadas.mjs'),
      safeImport('shared/golpes-especiais.mjs'),
      safeImport('shared/herdar-golpes-orre.mjs'),
      safeImport('shared/megas.mjs'),
    ]);

    try { outland?.aplicarRemapOutlandLista?.(list); } catch {}

    for (const ov of overrides?.overrides ?? []) {
      const target = list.find((item) => item.pokeId === ov.pokeId);
      if (!target) continue;
      for (const statKey of ['baseHp', 'baseAtk', 'baseDef', 'baseSpAtk', 'baseSpDef', 'baseSpeed']) {
        if (typeof ov[statKey] === 'number') target[statKey] = ov[statKey];
      }
      if (Array.isArray(ov.attacks)) {
        target.attacks = ov.attacks.map((atk) => ({ ...atk }));
      }
    }

    try { ajustes?.aplicarAjustesTipos?.((id) => list.filter((c) => c.pokeId === id)); } catch {}
    try { planilhas?.aplicarGolpesDasPlanilhas?.((id) => list.filter((c) => c.pokeId === id)); } catch {}
    try { baseOutland?.herdarBaseOutland?.(list); } catch {}
    try { evolucoes?.aplicarCadeiasTruncadas?.(list); } catch {}
    try { evolucoes?.normalizarEvolveLevel600?.(list); } catch {}
    try { ajustes?.aplicarAjustesHuntLevel?.((id) => list.find((c) => c.pokeId === id)); } catch {}

    const speciesMap = new Map();
    for (const creature of list) {
      if (outland?.isEspelhoFantasmaPokeId?.(creature.pokeId)) continue;
      try { especiais?.injetarGolpesEspeciais?.(creature); } catch {}
      speciesMap.set(creature.pokeId, creature);
    }
    try { golpesOrre?.herdarGolpesOrre?.(list); } catch {}
    try {
      for (const mega of megas?.criarEspeciesMega?.(list) ?? []) {
        speciesMap.set(mega.pokeId, mega);
      }
    } catch {}

    const compactSpecies = [];
    for (const sp of speciesMap.values()) {
      compactSpecies.push({
        pokeId: sp.pokeId,
        name: sp.name,
        looktype: sp.looktype ?? null,
        type1: sp.type1 ?? null,
        type2: sp.type2 ?? null,
        baseHp: sp.baseHp ?? 0,
        baseAtk: sp.baseAtk ?? 0,
        baseDef: sp.baseDef ?? 0,
        baseSpAtk: sp.baseSpAtk ?? 0,
        baseSpDef: sp.baseSpDef ?? 0,
        baseSpeed: sp.baseSpeed ?? 0,
        priceNpc: sp.priceNpc ?? 0,
        huntLevel: sp.huntLevel ?? 1,
        evolveLevel: sp.evolveLevel ?? null,
        evolvesToId: sp.evolvesToId ?? 0,
        evolvesTo: sp.evolvesTo ?? null,
        catchTier: sp.tetoCaptura ?? sp.catchTier ?? null,
        attacks: Array.isArray(sp.attacks)
          ? sp.attacks.map((a) => ({
              name: a.name,
              type: a.type,
              category: a.category,
              power: a.power,
              cooldownMs: a.cooldownMs,
              learnLevel: a.learnLevel ?? 1,
            }))
          : [],
      });
    }

    return { version, species: compactSpecies };
  })();`;
}

let catalogSyncInFlight = false;
let catalogRetryCount = 0;
let catalogRetryTimer = null;

async function ensureCatalogSynced() {
  if (catalogSyncInFlight || !shouldObserveCurrentOrigin()) return;
  clearTimeout(catalogRetryTimer);
  catalogSyncInFlight = true;
  let synced = false;
  try {
    const needed = await ipcRenderer.invoke('game:needs-catalog');
    if (!needed) {
      synced = true;
      return;
    }
    const extracted = await webFrame.executeJavaScript(buildCatalogExtractorScript(), true);
    if (extracted && Array.isArray(extracted.species) && extracted.species.length > 0) {
      ipcRenderer.send('game:catalog', extracted);
      synced = true;
      catalogRetryCount = 0;
    }
  } catch {
    // Will retry below or on next welcome packet if page wasn't ready yet.
  } finally {
    catalogSyncInFlight = false;
    if (!synced && catalogRetryCount < 3) {
      catalogRetryCount += 1;
      catalogRetryTimer = setTimeout(() => {
        ensureCatalogSynced();
      }, 2000 * catalogRetryCount);
    }
  }
}

if (shouldObserveCurrentOrigin()) {
  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.__pifmSecret !== channelSecret || data.kind !== 'ws-packet') return;
    ipcRenderer.send('game:packet', {
      slotId,
      packetType: data.packetType,
      payload: data.payload,
    });
    if (data.packetType === 'welcome') {
      ensureCatalogSynced();
    }
  });

  webFrame.executeJavaScript(buildMainWorldObserverScript(channelSecret), true).catch(() => {});
}
