'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  app,
  BrowserWindow,
  WebContentsView,
  ipcMain,
  screen,
  session,
  shell,
} = require('electron');
const { autoUpdater } = require('electron-updater');

const pkg = require('../package.json');
const { startAutoUpdate } = require('./auto-update');
const {
  ACCOUNT_IDS,
  resolveAppDataDir,
  createConfigStore,
} = require('./config-store');
const { computeViewLayout } = require('./layout');
const {
  buildUserAgents,
  configureSessionUserAgent,
  attachWebContentsUserAgentPolicy,
} = require('./user-agent');
const {
  ELEMENT_TYPES,
  createPlayerStateStore,
  createFieldTelemetry,
  resolveActiveBountyEffects,
  bountyExtraSpawnCount,
  evaluateRoutes,
  evaluateBountyBoard,
} = require('./scout');

if (process.argv.includes('--version')) {
  process.stdout.write(`PokeIdle Farm Manager ${pkg.version}\n`);
  process.exit(0);
}

const IS_SMOKE_TEST = process.argv.includes('--smoke-test') || process.env.POKEIDLE_SMOKE_TEST === '1';
const APP_DATA_DIR = resolveAppDataDir();
const TELEMETRY_STORAGE_PATH = path.join(APP_DATA_DIR, 'field-telemetry.json');
app.setPath('userData', APP_DATA_DIR);

// Keep hidden windows active when minimized while preserving full site/OOPIF process isolation.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

const USER_AGENTS = buildUserAgents(app.userAgentFallback, process.versions.electron);
app.userAgentFallback = USER_AGENTS.electron;
const managedSlotSessions = new WeakSet();

const configStore = createConfigStore(APP_DATA_DIR);

let mainWindow = null;
let viewMode = 'dashboard';
let activeSlot = 'main';
let stageBounds = null;
let overlayOpen = false;
let statePushTimer = null;
let boundsSaveTimer = null;
let telemetrySaveTimer = null;

const sharedCatalog = {
  version: null,
  speciesMap: new Map(),
};

const slots = new Map();

function loadStoredTelemetrySnapshots() {
  if (!fs.existsSync(TELEMETRY_STORAGE_PATH)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(TELEMETRY_STORAGE_PATH, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function flushTelemetrySnapshots() {
  clearTimeout(telemetrySaveTimer);
  telemetrySaveTimer = null;
  try {
    const out = {};
    for (const [slotId, runtime] of slots.entries()) {
      out[slotId] = runtime.telemetry.toJSON();
    }
    const tmpPath = `${TELEMETRY_STORAGE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, `${JSON.stringify(out)}\n`, 'utf8');
    fs.renameSync(tmpPath, TELEMETRY_STORAGE_PATH);
  } catch {
    // Best-effort telemetry cache save.
  }
}

function scheduleTelemetrySave(delayMs = 2000) {
  if (telemetrySaveTimer) return;
  telemetrySaveTimer = setTimeout(flushTelemetrySnapshots, delayMs);
  telemetrySaveTimer.unref?.();
}

function computeSlotExtraSpawns(runtime) {
  if (!runtime?.player || !runtime?.welcome || !runtime.currentZone) return 0;
  const zone = (runtime.welcome.zones || []).find((z) => z && z.slug === runtime.currentZone);
  if (!zone || !Array.isArray(zone.spawns)) return 0;
  const effects = resolveActiveBountyEffects(runtime.player);
  if (effects.length === 0) return 0;
  let extras = 0;
  for (const entry of zone.spawns) {
    extras += bountyExtraSpawnCount(effects, Number(entry?.pokeId));
  }
  return Math.min(5, extras);
}

function partitionNameForSlot(slotId) {
  return `persist:pokeidle-${slotId}`;
}

function partitionDiskPath(slotId) {
  return path.join(APP_DATA_DIR, 'Partitions', `pokeidle-${slotId}`);
}

function gameOriginFromUrl(gameUrl) {
  try {
    return new URL(gameUrl).origin;
  } catch {
    return 'https://pokeidle.io';
  }
}

function createInitialSlotRuntime(slotId, config, initialTelemetry = null) {
  const isFarm = slotId !== 'main';
  return {
    id: slotId,
    view: null,
    attached: false,
    status: 'hibernated',
    muted: isFarm ? Boolean(config.muteFarmsByDefault) : false,
    url: config.gameUrl,
    pid: null,
    stateStore: createPlayerStateStore(),
    telemetry: createFieldTelemetry(initialTelemetry),
    welcome: null,
    player: null,
    currentZone: null,
  };
}

function initSlots() {
  const cfg = configStore.get();
  const telemetrySnapshots = loadStoredTelemetrySnapshots();
  for (const slotId of ACCOUNT_IDS) {
    slots.set(slotId, createInitialSlotRuntime(slotId, cfg, telemetrySnapshots[slotId] || null));
  }
}

function summarizePokemon(pk, activeId) {
  if (!pk || typeof pk !== 'object') return null;
  const ivTotal = pk.ivs && typeof pk.ivs === 'object'
    ? Object.values(pk.ivs).reduce((sum, v) => sum + (Number(v) || 0), 0)
    : null;
  return {
    id: pk.id,
    name: pk.name || pk.nome || `#${pk.speciesId || '?'}`,
    level: Number(pk.level) || 1,
    speciesId: pk.speciesId,
    powerTier: pk.powerTier ?? pk.potencia ?? 1,
    quality: Number.isFinite(Number(pk.quality ?? pk.qualidade)) ? Number(pk.quality ?? pk.qualidade) : null,
    ivTotal,
    active: pk.id === activeId,
  };
}

function collectMemorySnapshot() {
  const bySlot = Object.fromEntries(ACCOUNT_IDS.map((id) => [id, 0]));
  let totalKB = 0;
  let slotsKB = 0;

  const pidToSlot = new Map();
  for (const [slotId, runtime] of slots.entries()) {
    if (runtime.view && !runtime.view.webContents.isDestroyed()) {
      const pid = runtime.view.webContents.getOSProcessId();
      runtime.pid = pid || null;
      if (pid) pidToSlot.set(pid, slotId);
    } else {
      runtime.pid = null;
    }
  }

  try {
    const metrics = app.getAppMetrics();
    for (const proc of metrics) {
      const kb = Number(proc?.memory?.workingSetSize) || 0;
      totalKB += kb;
      const ownerSlot = pidToSlot.get(proc.pid);
      if (ownerSlot) {
        bySlot[ownerSlot] += Math.round(kb / 1024);
        slotsKB += kb;
      }
    }
  } catch {
    // Ignore if app metrics are unavailable during shutdown.
  }

  return {
    totalMB: Math.round(totalKB / 1024),
    sharedMB: Math.max(0, Math.round((totalKB - slotsKB) / 1024)),
    bySlot,
  };
}

function buildPublicState() {
  const config = configStore.get();
  const memory = collectMemorySnapshot();
  const slotsSnapshot = {};

  for (const slotId of ACCOUNT_IDS) {
    const runtime = slots.get(slotId);
    const player = runtime.player;
    const pokemons = Array.isArray(player?.pokemons) ? player.pokemons : [];
    const activePk = pokemons.find((p) => p.id === player?.activeId) || null;
    slotsSnapshot[slotId] = {
      id: slotId,
      status: runtime.status,
      muted: runtime.muted,
      url: runtime.url,
      connected: Boolean(runtime.welcome && runtime.player),
      trainerLevel: Number.isFinite(Number(player?.level)) ? Number(player.level) : null,
      activePokemon: summarizePokemon(activePk, player?.activeId),
      currentZone: runtime.currentZone,
      pokemonList: pokemons.map((p) => summarizePokemon(p, player?.activeId)).filter(Boolean),
    };
  }

  return {
    version: pkg.version,
    dataDirectory: APP_DATA_DIR,
    config,
    viewMode,
    activeSlot,
    catalogLoaded: sharedCatalog.speciesMap.size > 0,
    catalogSize: sharedCatalog.speciesMap.size,
    memory,
    slots: slotsSnapshot,
  };
}

function scheduleStateBroadcast(delayMs = 120) {
  if (statePushTimer) return;
  statePushTimer = setTimeout(() => {
    statePushTimer = null;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('client:state-changed', buildPublicState());
    }
  }, delayMs);
}

function applyFpsAndThrottlePolicy() {
  const cfg = configStore.get();
  for (const [slotId, runtime] of slots.entries()) {
    if (!runtime.view || runtime.view.webContents.isDestroyed()) continue;
    const wc = runtime.view.webContents;
    wc.setBackgroundThrottling(Boolean(cfg.lowRamMode));

    const isFarm = slotId !== 'main';
    if (viewMode === 'grid' && cfg.lowRamMode && isFarm) {
      wc.setFrameRate(cfg.farmFpsCap || 15);
    } else {
      wc.setFrameRate(60);
    }
  }
}

function syncViewsLayout() {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  const runningSlots = [];
  for (const [slotId, runtime] of slots.entries()) {
    if (runtime.view && !runtime.view.webContents.isDestroyed()) {
      runningSlots.push(slotId);
    }
  }

  const layout = computeViewLayout({
    viewMode,
    stageBounds,
    overlayOpen,
    runningSlots,
    gap: 4,
  });

  for (const slotId of ACCOUNT_IDS) {
    const runtime = slots.get(slotId);
    if (!runtime.view || runtime.view.webContents.isDestroyed()) continue;
    const plan = layout[slotId];
    if (plan.visible && plan.bounds) {
      if (!runtime.attached) {
        mainWindow.contentView.addChildView(runtime.view);
        runtime.attached = true;
      }
      runtime.view.setVisible(true);
      runtime.view.setBounds(plan.bounds);
    } else if (runtime.attached) {
      runtime.view.setVisible(false);
      mainWindow.contentView.removeChildView(runtime.view);
      runtime.attached = false;
    }
  }

  applyFpsAndThrottlePolicy();
}

function isAllowedAuthPopupUrl(urlString, gameOrigin) {
  try {
    const parsed = new URL(urlString);
    if (parsed.origin === gameOrigin) return true;
    const host = parsed.hostname.toLowerCase();
    return (
      host.endsWith('google.com') ||
      host.endsWith('googleusercontent.com') ||
      host.endsWith('gstatic.com') ||
      host.endsWith('discord.com') ||
      host.endsWith('discordapp.com') ||
      host.endsWith('cloudflare.com') ||
      host.endsWith('appleid.apple.com')
    );
  } catch {
    return false;
  }
}

function ensureSlotViewStarted(slotId) {
  if (!ACCOUNT_IDS.includes(slotId)) {
    throw new Error(`Unknown account slot: ${slotId}`);
  }
  const runtime = slots.get(slotId);
  if (runtime.view && !runtime.view.webContents.isDestroyed()) {
    return runtime;
  }

  const cfg = configStore.get();
  const partition = partitionNameForSlot(slotId);
  const slotSession = session.fromPartition(partition);
  managedSlotSessions.add(slotSession);
  configureSessionUserAgent(slotSession, USER_AGENTS);

  const gameOrigin = gameOriginFromUrl(cfg.gameUrl);
  const view = new WebContentsView({
    webPreferences: {
      partition,
      preload: path.join(__dirname, 'game-preload.js'),
      additionalArguments: [
        `--pokeidle-slot=${slotId}`,
        `--pokeidle-origin=${gameOrigin}`,
      ],
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: Boolean(cfg.lowRamMode),
      spellcheck: false,
    },
  });
  attachWebContentsUserAgentPolicy(view.webContents, USER_AGENTS);

  runtime.view = view;
  runtime.attached = false;
  runtime.status = 'loading';
  runtime.url = cfg.gameUrl;
  view.webContents.setAudioMuted(runtime.muted);

  view.webContents.setWindowOpenHandler(({ url }) => {
    if (!url || url === 'about:blank' || isAllowedAuthPopupUrl(url, gameOrigin)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 540,
          height: 700,
          parent: mainWindow || undefined,
          autoHideMenuBar: true,
          webPreferences: {
            partition,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        },
      };
    }
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  view.webContents.on('did-start-loading', () => {
    runtime.status = 'loading';
    scheduleStateBroadcast(80);
  });

  view.webContents.on('did-finish-load', () => {
    runtime.status = 'running';
    runtime.url = view.webContents.getURL() || cfg.gameUrl;
    view.webContents.setAudioMuted(runtime.muted);
    scheduleStateBroadcast(80);
  });

  view.webContents.on('did-stop-loading', () => {
    if (runtime.status === 'loading') {
      runtime.status = 'running';
      runtime.url = view.webContents.getURL() || cfg.gameUrl;
      scheduleStateBroadcast(80);
    }
  });

  view.webContents.on('did-fail-load', (_event, errorCode, _desc, _url, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return; // -3 is ERR_ABORTED on redirects
    runtime.status = 'running';
    scheduleStateBroadcast(120);
  });

  view.webContents.on('render-process-gone', () => {
    runtime.status = 'crashed';
    scheduleStateBroadcast(50);
  });

  view.webContents.loadURL(cfg.gameUrl).catch(() => {});
  syncViewsLayout();
  scheduleStateBroadcast(50);
  return runtime;
}

function hibernateSlot(slotId) {
  const runtime = slots.get(slotId);
  if (!runtime) return;
  runtime.telemetry.finalizeVisit(computeSlotExtraSpawns(runtime));
  scheduleTelemetrySave();
  if (runtime.view) {
    if (mainWindow && !mainWindow.isDestroyed() && runtime.attached) {
      try {
        mainWindow.contentView.removeChildView(runtime.view);
      } catch {}
    }
    if (!runtime.view.webContents.isDestroyed()) {
      runtime.view.webContents.close();
    }
  }
  runtime.view = null;
  runtime.attached = false;
  runtime.status = 'hibernated';
  runtime.pid = null;
  runtime.welcome = null;
  runtime.player = null;
  runtime.currentZone = null;
  runtime.stateStore = createPlayerStateStore();
  syncViewsLayout();
  scheduleStateBroadcast(40);
}

function normalizeWelcomeZone(rawZone) {
  if (!rawZone || typeof rawZone !== 'object') return null;
  const rawSpawns = Array.isArray(rawZone.spawns ?? rawZone.species ?? rawZone.especies)
    ? (rawZone.spawns ?? rawZone.species ?? rawZone.especies)
    : [];
  return {
    slug: rawZone.slug,
    name: rawZone.name ?? rawZone.nome ?? rawZone.slug ?? '',
    area: rawZone.area ?? null,
    region: rawZone.region ?? rawZone.regiao ?? null,
    level: Number(rawZone.level ?? rawZone.nivel) || 1,
    totalSpawns: rawZone.totalSpawns ?? null,
    spawns: rawSpawns.map((entry) => ({
      pokeId: Number(entry?.pokeId),
      weight: Number(entry?.weight ?? entry?.points ?? entry?.pontos) || 0,
    })),
  };
}

function handleGamePacket({ slotId, packetType, payload }) {
  const runtime = slots.get(slotId);
  if (!runtime || !payload || typeof payload !== 'object') return;

  if (packetType === 'welcome') {
    const rawZones = Array.isArray(payload.zones ?? payload.hunts)
      ? (payload.zones ?? payload.hunts)
      : [];
    runtime.welcome = {
      zones: rawZones.map(normalizeWelcomeZone).filter(Boolean),
      worldRules: {
        typeChart: payload.typeChart ?? payload.tabelaTipos,
        zoneTypeAmplification: payload.zoneTypeAmplification ?? payload.ampliacaoHunt,
        wildHpMultiplier: payload.wildHpMultiplier ?? payload.multHpSelvagem,
        wildDamageMultiplier: payload.wildDamageMultiplier ?? payload.multDanoSelvagem,
        boostTypes: payload.boostTypes ?? payload.tiposBoost,
        ballCatalog: payload.ballCatalog ?? payload.catalogoBolas,
        captureRules: payload.captureRules ?? payload.captura,
        shinyRate: payload.shinyRate ?? payload.chanceShiny,
        shinyLooks: payload.shinyLooks,
        bikes: payload.bikes ?? payload.bicicletas,
      },
    };
    const rawState = payload.state ?? payload.estado;
    if (rawState) {
      const prevExtras = computeSlotExtraSpawns(runtime);
      runtime.player = runtime.stateStore({ ...rawState, full: true });
      runtime.telemetry.setActivePartner(runtime.player?.activeId, prevExtras);
    }
    scheduleStateBroadcast(100);
    return;
  }

  if (packetType === 'estado') {
    const rawState = payload.state ?? payload.estado;
    if (rawState) {
      const prevLevel = runtime.player?.level;
      const prevActive = runtime.player?.activeId;
      const prevExtras = computeSlotExtraSpawns(runtime);
      runtime.player = runtime.stateStore(rawState);
      runtime.telemetry.setActivePartner(runtime.player?.activeId, prevExtras);
      if (runtime.player?.activeId !== prevActive) {
        scheduleTelemetrySave();
      }
      if (runtime.player?.level !== prevLevel || runtime.player?.activeId !== prevActive) {
        scheduleStateBroadcast(100);
      } else {
        scheduleStateBroadcast(1500);
      }
    }
    return;
  }

  if (packetType === 'campo.init') {
    runtime.telemetry.finalizeVisit(computeSlotExtraSpawns(runtime));
    runtime.currentZone = (payload.center || payload.centro)
      ? 'Pokemon Center'
      : payload.pvp
        ? 'PvP'
        : (payload.slug || null);
    runtime.telemetry.enterZone(payload);
    scheduleTelemetrySave();
    scheduleStateBroadcast(150);
    return;
  }

  if (packetType === 'campo') {
    runtime.telemetry.recordFieldTick(payload, computeSlotExtraSpawns(runtime));
  }
}

function evaluateSlotScout(params = {}) {
  const slotId = ACCOUNT_IDS.includes(params.slotId) ? params.slotId : activeSlot;
  const runtime = slots.get(slotId);

  if (!runtime || runtime.status === 'hibernated') {
    return { ready: false, reason: 'not-started', slotId, trainerLevel: null };
  }
  if (!runtime.welcome || !runtime.player) {
    return { ready: false, reason: 'waiting-game', slotId, trainerLevel: null };
  }
  if (sharedCatalog.speciesMap.size === 0) {
    return { ready: false, reason: 'catalog-loading', slotId, trainerLevel: runtime.player.level ?? null };
  }

  const pokemons = Array.isArray(runtime.player.pokemons) ? runtime.player.pokemons : [];
  const requestedId = params.partnerId ?? params.pokemonId;
  const targetPartner = (requestedId != null && requestedId !== ''
    ? pokemons.find((p) => String(p.id) === String(requestedId))
    : null) || pokemons.find((p) => p.id === runtime.player.activeId) || null;

  if (!targetPartner) {
    return {
      ready: false,
      reason: 'no-pokemon',
      slotId,
      trainerLevel: runtime.player.level ?? null,
    };
  }

  const rawDayType = runtime.player?.seasonalDay?.type ?? runtime.player?.diaSazonal?.tipo;
  const dailyElement = ELEMENT_TYPES.includes(rawDayType) ? rawDayType : null;

  const context = {
    speciesCatalog: sharedCatalog.speciesMap,
    zones: runtime.welcome.zones,
    worldRules: runtime.welcome.worldRules,
    player: runtime.player,
    fieldTelemetry: runtime.telemetry,
  };

  const preferences = {
    autoPotion: true,
    rankingMode: ['xp', 'gold', 'shiny', 'shards'].includes(params.rankingMode)
      ? params.rankingMode
      : 'xp',
    accessibleOnly: params.accessibleOnly !== false,
    region: typeof params.region === 'string' ? params.region : '',
    dailyElement,
  };

  try {
    const report = evaluateRoutes(targetPartner, context, preferences);
    const bountyBoard = evaluateBountyBoard(targetPartner, context, preferences);
    return {
      ready: true,
      slotId,
      catalogVersion: sharedCatalog.version,
      trainerLevel: runtime.player.level ?? null,
      report,
      bountyBoard,
    };
  } catch (err) {
    return {
      ready: false,
      reason: 'error',
      error: err?.message || String(err),
      slotId,
      trainerLevel: runtime.player.level ?? null,
    };
  }
}

function registerIpcHandlers() {
  ipcMain.handle('game:needs-catalog', () => sharedCatalog.speciesMap.size === 0);

  ipcMain.on('game:catalog', (_event, data) => {
    if (!data || !Array.isArray(data.species) || data.species.length === 0) return;
    sharedCatalog.version = data.version || 'live';
    sharedCatalog.speciesMap.clear();
    for (const sp of data.species) {
      if (sp && Number.isFinite(Number(sp.pokeId))) {
        sharedCatalog.speciesMap.set(Number(sp.pokeId), sp);
      }
    }
    scheduleStateBroadcast(80);
  });

  ipcMain.on('game:packet', (_event, packet) => {
    if (packet && typeof packet === 'object') {
      handleGamePacket(packet);
    }
  });

  ipcMain.handle('client:get-state', () => buildPublicState());

  ipcMain.handle('client:set-view-mode', (_event, mode) => {
    const allowed = new Set(['dashboard', 'grid', 'settings', ...ACCOUNT_IDS]);
    if (!allowed.has(mode)) {
      throw new Error(`Unsupported view mode: ${mode}`);
    }
    viewMode = mode;
    if (ACCOUNT_IDS.includes(mode)) {
      activeSlot = mode;
      ensureSlotViewStarted(mode);
    } else if (mode === 'grid') {
      const anyRunning = ACCOUNT_IDS.some((id) => {
        const rt = slots.get(id);
        return rt.view && !rt.view.webContents.isDestroyed();
      });
      if (!anyRunning) {
        ensureSlotViewStarted('main');
      }
    }
    syncViewsLayout();
    return buildPublicState();
  });

  ipcMain.handle('client:set-viewport-bounds', (_event, rect) => {
    stageBounds = rect;
    syncViewsLayout();
  });

  ipcMain.handle('client:set-overlay-open', (_event, open) => {
    overlayOpen = Boolean(open);
    syncViewsLayout();
  });

  ipcMain.handle('client:slot-action', async (_event, { slotId, action } = {}) => {
    if (!ACCOUNT_IDS.includes(slotId)) {
      throw new Error(`Unknown account slot: ${slotId}`);
    }
    const runtime = slots.get(slotId);
    if (action === 'start') {
      ensureSlotViewStarted(slotId);
    } else if (action === 'hibernate') {
      hibernateSlot(slotId);
    } else if (action === 'reload') {
      if (runtime.view && !runtime.view.webContents.isDestroyed()) {
        const cfg = configStore.get();
        const currentUrl = runtime.view.webContents.getURL();
        const onGameOrigin = currentUrl && gameOriginFromUrl(currentUrl) === gameOriginFromUrl(cfg.gameUrl);
        if (onGameOrigin) {
          runtime.view.webContents.reload();
        } else {
          runtime.view.webContents.loadURL(cfg.gameUrl).catch(() => {});
        }
      } else {
        ensureSlotViewStarted(slotId);
      }
    } else if (action === 'toggle-mute') {
      runtime.muted = !runtime.muted;
      if (runtime.view && !runtime.view.webContents.isDestroyed()) {
        runtime.view.webContents.setAudioMuted(runtime.muted);
      }
    } else if (action === 'clear-cache') {
      const slotSession = session.fromPartition(partitionNameForSlot(slotId));
      await slotSession.clearCache();
    } else {
      throw new Error(`Unsupported slot action: ${action}`);
    }
    syncViewsLayout();
    return buildPublicState();
  });

  ipcMain.handle('client:start-all-slots', () => {
    for (const slotId of ACCOUNT_IDS) {
      ensureSlotViewStarted(slotId);
    }
    syncViewsLayout();
    return buildPublicState();
  });

  ipcMain.handle('client:hibernate-farm-slots', () => {
    for (const slotId of ACCOUNT_IDS) {
      if (slotId !== 'main') {
        hibernateSlot(slotId);
      }
    }
    if (viewMode !== 'dashboard' && viewMode !== 'settings' && viewMode !== 'grid') {
      viewMode = 'main';
      activeSlot = 'main';
    }
    syncViewsLayout();
    return buildPublicState();
  });

  ipcMain.handle('client:save-config', (_event, partialConfig) => {
    const prevUrl = configStore.get().gameUrl;
    const updated = configStore.update(partialConfig);
    if (updated.gameUrl !== prevUrl) {
      for (const slotId of ACCOUNT_IDS) {
        const runtime = slots.get(slotId);
        runtime.url = updated.gameUrl;
        if (runtime.view && !runtime.view.webContents.isDestroyed()) {
          runtime.view.webContents.loadURL(updated.gameUrl).catch(() => {});
        }
      }
    }
    applyFpsAndThrottlePolicy();
    scheduleStateBroadcast(40);
    return buildPublicState();
  });

  ipcMain.handle('client:reset-config', () => {
    configStore.reset();
    applyFpsAndThrottlePolicy();
    scheduleStateBroadcast(40);
    return buildPublicState();
  });

  ipcMain.handle('client:open-path', async (_event, target) => {
    let dirPath = APP_DATA_DIR;
    if (ACCOUNT_IDS.includes(target)) {
      dirPath = partitionDiskPath(target);
      fs.mkdirSync(dirPath, { recursive: true });
    }
    await shell.openPath(dirPath);
  });

  ipcMain.handle('client:evaluate-scout', (_event, params) => evaluateSlotScout(params));
}

function resolveSafeWindowBounds(savedBounds = {}) {
  const width = savedBounds.width || 1440;
  const height = savedBounds.height || 900;
  if (!Number.isFinite(savedBounds.x) || !Number.isFinite(savedBounds.y)) {
    return { width, height };
  }
  try {
    const displays = screen.getAllDisplays();
    const visible = displays.some((d) => {
      const area = d.workArea || d.bounds;
      if (!area) return false;
      const overlapX = Math.min(savedBounds.x + width, area.x + area.width) - Math.max(savedBounds.x, area.x);
      const overlapY = Math.min(savedBounds.y + height, area.y + area.height) - Math.max(savedBounds.y, area.y);
      return overlapX >= 120 && overlapY >= 80;
    });
    if (visible) {
      return { width, height, x: savedBounds.x, y: savedBounds.y };
    }
  } catch {
    // Fall back to centered window when screen metrics are unavailable.
  }
  return { width, height };
}

async function runSmokeVerification() {
  const rendererErrors = [];
  mainWindow.webContents.on('console-message', (_event, level, message) => {
    if (level >= 3) rendererErrors.push(String(message));
  });
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    rendererErrors.push(`render-process-gone:${details?.reason || 'unknown'}`);
  });

  try {
    // Seed a synthetic species catalog + live game telemetry into 'main' slot for full Route Scout + Bounty E2E check
    sharedCatalog.version = 'smoke-test';
    sharedCatalog.speciesMap.clear();
    sharedCatalog.speciesMap.set(6, {
      pokeId: 6,
      name: 'Charizard',
      looktype: 106,
      type1: 'FIRE',
      type2: 'FLYING',
      baseHp: 78,
      baseAtk: 84,
      baseDef: 78,
      baseSpAtk: 109,
      baseSpDef: 85,
      baseSpeed: 100,
      priceNpc: 12000,
      huntLevel: 100,
      evolveLevel: 0,
      evolvesToId: 0,
      catchTier: 100,
      attacks: [
        { name: 'Flamethrower', type: 'FIRE', category: 'SPECIAL', power: 90, cooldownMs: 12000, learnLevel: 1 },
      ],
    });
    sharedCatalog.speciesMap.set(3, {
      pokeId: 3,
      name: 'Venusaur',
      looktype: 103,
      type1: 'GRASS',
      type2: 'POISON',
      baseHp: 80,
      baseAtk: 82,
      baseDef: 83,
      baseSpAtk: 100,
      baseSpDef: 100,
      baseSpeed: 80,
      priceNpc: 10000,
      huntLevel: 80,
      evolveLevel: 0,
      evolvesToId: 0,
      catchTier: 100,
      attacks: [
        { name: 'Vine Whip', type: 'GRASS', category: 'PHYSICAL', power: 45, cooldownMs: 10000, learnLevel: 1 },
      ],
    });

    const mainRt = slots.get('main');
    mainRt.status = 'running';
    const todayKey = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
    handleGamePacket({
      slotId: 'main',
      packetType: 'welcome',
      payload: {
        hunts: [
          { slug: 'viridian_grove', nome: 'Viridian Grove', area: 'kanto', nivel: 80, especies: [{ pokeId: 3, pontos: 10 }] },
        ],
        tabelaTipos: { FIRE: { GRASS: 2 }, GRASS: { FIRE: 0.5 } },
        ampliacaoHunt: 1.5,
        multHpSelvagem: 5,
        multDanoSelvagem: 1.8,
        catalogoBolas: [{ id: 1, nome: 'Ultra Ball', catchRate: 2, compravel: true }],
        estado: {
          level: 150,
          activeId: 'pk-char',
          pokemons: [
            {
              id: 'pk-char',
              speciesId: 6,
              nome: 'Charizard',
              level: 150,
              potencia: 2,
              quality: 1.125,
              ivs: { hp: 32, atk: 32, def: 32, spAtk: 32, spDef: 32, speed: 32 },
              stats: { hp: 450, atk: 500, def: 420, spAtk: 820, spDef: 440, speed: 480 },
            },
          ],
          automation: {
            prey: {
              dia: todayKey,
              cartelas: [{ lista: [3], pk: 3, bonus: 'dano', est: 4, n: [1, 0, 0] }, null],
            },
          },
        },
      },
    });
    handleGamePacket({
      slotId: 'main',
      packetType: 'campo.init',
      payload: { slug: 'viridian_grove', mapa: 'kanto_forest_1', mobs: [] },
    });

    const report = await mainWindow.webContents.executeJavaScript(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      for (let i = 0; i < 40; i += 1) {
        if (document.querySelectorAll('#dashboard-accounts .account-card').length === 4) break;
        await wait(50);
      }
      const state = await window.pokeidleClient.getState();
      const cardCount = document.querySelectorAll('#dashboard-accounts .account-card').length;
      const langSelect = document.getElementById('language');
      const langOptions = langSelect?.options?.length || 0;
      const brandText = document.querySelector('.brand-title')?.textContent?.trim() || '';

      // Open Route Scout drawer and verify live route cards + Bounty Board tab render
      document.getElementById('toggle-scout-drawer')?.click();
      for (let i = 0; i < 30; i += 1) {
        if (document.querySelector('.scout-featured-card')) break;
        await wait(50);
      }
      const scoutDrawerOpen = !document.getElementById('scout-drawer')?.hidden;
      const featuredRouteTitle = document.querySelector('.scout-featured-card .scout-featured-route-title')?.textContent?.trim() || '';
      const routeCards = document.querySelectorAll('.scout-route-list .scout-route-card').length;

      // Switch to Bounties tab
      document.querySelector('[data-scout-mode="bounties"]')?.click();
      for (let i = 0; i < 20; i += 1) {
        if (document.querySelector('.bounty-slot-card')) break;
        await wait(50);
      }
      const bountySlotsRendered = document.querySelectorAll('.bounty-slot-card').length;

      // Switch locale to pt-BR and back to en
      langSelect.value = 'pt-BR';
      langSelect.dispatchEvent(new Event('change'));
      await wait(100);
      const ptSettingsLabel = document.querySelector('[data-view="settings"] .nav-label')?.textContent?.trim() || '';
      langSelect.value = 'en';
      langSelect.dispatchEvent(new Event('change'));
      await wait(80);

      // Navigate to Settings panel
      document.querySelector('[data-view="settings"]')?.click();
      await wait(60);
      const settingsVisible = !document.getElementById('settings-panel')?.hidden;

      return {
        ok: Boolean(
          state &&
          cardCount === 4 &&
          langOptions >= 3 &&
          scoutDrawerOpen &&
          featuredRouteTitle.includes('Viridian Grove') &&
          routeCards === 1 &&
          bountySlotsRendered === 2 &&
          ptSettingsLabel.length > 0 &&
          settingsVisible
        ),
        version: state?.version,
        cardCount,
        langOptions,
        brandText,
        scoutDrawerOpen,
        featuredRouteTitle,
        routeCards,
        bountySlotsRendered,
        ptSettingsLabel,
        settingsVisible,
      };
    })()`);
    report.rendererErrors = rendererErrors;
    if (rendererErrors.length > 0) {
      report.ok = false;
    }
    process.stdout.write(`SMOKE_REPORT:${JSON.stringify(report)}\n`);
    process.exitCode = report && report.ok ? 0 : 1;
  } catch (err) {
    process.stderr.write(`SMOKE_ERROR:${err?.stack || err}\n`);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
}

function createMainWindow() {
  const cfg = configStore.get();
  const iconPath = path.join(__dirname, '..', 'web', 'assets', 'pokeidle', 'logo-bola-180.png');
  const safeBounds = resolveSafeWindowBounds(cfg.windowBounds);

  mainWindow = new BrowserWindow({
    ...safeBounds,
    minWidth: 960,
    minHeight: 620,
    show: !IS_SMOKE_TEST,
    title: 'PokeIdle Farm Manager',
    backgroundColor: '#11182b',
    autoHideMenuBar: true,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'shell-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  const persistBounds = () => {
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isMinimized() || mainWindow.isMaximized()) return;
    clearTimeout(boundsSaveTimer);
    boundsSaveTimer = setTimeout(() => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      try {
        configStore.update({ windowBounds: mainWindow.getBounds() });
      } catch {}
    }, 500);
  };

  mainWindow.on('resize', persistBounds);
  mainWindow.on('move', persistBounds);
  mainWindow.on('closed', () => {
    for (const slotId of ACCOUNT_IDS) {
      const rt = slots.get(slotId);
      if (rt?.view && !rt.view.webContents.isDestroyed()) {
        rt.view.webContents.close();
      }
    }
    mainWindow = null;
  });

  mainWindow.loadFile(path.join(__dirname, 'ui', 'index.html'));

  if (IS_SMOKE_TEST) {
    mainWindow.webContents.once('did-finish-load', () => {
      runSmokeVerification();
    });
  } else if (cfg.autoStartAll) {
    mainWindow.webContents.once('did-finish-load', () => {
      for (const slotId of ACCOUNT_IDS) {
        ensureSlotViewStarted(slotId);
      }
      scheduleStateBroadcast(100);
    });
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.on('web-contents-created', (_event, contents) => {
    try {
      if (contents && managedSlotSessions.has(contents.session)) {
        attachWebContentsUserAgentPolicy(contents, USER_AGENTS);
      }
    } catch {
      // Ignore destroyed or special DevTools contents.
    }
  });

  app.whenReady().then(() => {
    initSlots();
    registerIpcHandlers();
    createMainWindow();
    if (!IS_SMOKE_TEST) startAutoUpdate(app, autoUpdater);

    // Periodic memory monitor update every 5s when window is active.
    setInterval(() => {
      if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
        scheduleStateBroadcast(50);
      }
    }, 5000).unref();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });

  app.on('before-quit', () => {
    for (const runtime of slots.values()) {
      runtime.telemetry.finalizeVisit(computeSlotExtraSpawns(runtime));
    }
    flushTelemetrySnapshots();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
