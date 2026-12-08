(() => {
  'use strict';

  const ACCOUNT_IDS = ['main', 'farm-1', 'farm-2', 'farm-3'];
  const STAGE_VIEWS = new Set([...ACCOUNT_IDS, 'grid']);
  const ALL_REGIONS = [
    { id: '', labelKey: 'scout.regionAll' },
    { id: 'kanto', label: 'Kanto' },
    { id: 'outland', label: 'Outland' },
    { id: 'johto', label: 'Johto' },
    { id: 'hoenn', label: 'Hoenn' },
    { id: 'sinnoh', label: 'Sinnoh' },
    { id: 'unova', label: 'Unova' },
    { id: 'kalos', label: 'Kalos' },
    { id: 'alola', label: 'Alola' },
    { id: 'galar', label: 'Galar' },
    { id: 'paldea', label: 'Paldea' },
  ];
  const REGION_LABELS = Object.fromEntries(
    ALL_REGIONS.filter((r) => r.id).map((r) => [r.id, r.label]),
  );

  const LOCALE_STORAGE_KEY = 'pokeidle-client-locale';
  const SCOUT_PREFS_KEY = 'pokeidle-client-scout-prefs';
  const ROWS_PER_PAGE = 25;

  // Safe fallback client when window.pokeidleClient is unavailable (e.g. standalone DOM inspection)
  function createFallbackClient() {
    const listeners = new Set();
    let fallbackState = {
      version: '0.2.0',
      dataDirectory: 'Local AppData / PokeIdleFarmManager',
      config: {
        gameUrl: 'https://pokeidle.io/app',
        autoStartAll: false,
        lowRamMode: true,
        farmFpsCap: 15,
        muteFarmsByDefault: true,
        accounts: [
          { id: 'main', name: 'Main', role: 'Main account' },
          { id: 'farm-1', name: 'Farm 1', role: 'Farm account 1' },
          { id: 'farm-2', name: 'Farm 2', role: 'Farm account 2' },
          { id: 'farm-3', name: 'Farm 3', role: 'Farm account 3' },
        ],
      },
      viewMode: 'dashboard',
      activeSlot: 'main',
      catalogLoaded: false,
      catalogSize: 0,
      memory: {
        totalMB: 0,
        sharedMB: 0,
        bySlot: { main: 0, 'farm-1': 0, 'farm-2': 0, 'farm-3': 0 },
      },
      slots: Object.fromEntries(
        ACCOUNT_IDS.map((id) => [
          id,
          {
            id,
            status: 'hibernated',
            muted: id !== 'main',
            url: 'https://pokeidle.io/app',
            connected: false,
            trainerLevel: null,
            activePokemon: null,
            currentZone: null,
            pokemonList: [],
          },
        ]),
      ),
    };

    const emit = () => {
      for (const fn of listeners) fn(fallbackState);
    };

    return {
      getState: async () => fallbackState,
      setViewMode: async (mode) => {
        fallbackState = {
          ...fallbackState,
          viewMode: mode,
          activeSlot: ACCOUNT_IDS.includes(mode) ? mode : fallbackState.activeSlot,
        };
        emit();
        return fallbackState;
      },
      setViewportBounds: async () => {},
      setOverlayOpen: async () => {},
      slotAction: async (slotId, action) => {
        const cur = fallbackState.slots[slotId];
        if (!cur) return fallbackState;
        const next = { ...cur };
        if (action === 'start' || action === 'reload') next.status = 'running';
        else if (action === 'hibernate') next.status = 'hibernated';
        else if (action === 'toggle-mute') next.muted = !next.muted;
        fallbackState = {
          ...fallbackState,
          slots: { ...fallbackState.slots, [slotId]: next },
        };
        emit();
        return fallbackState;
      },
      startAllSlots: async () => {
        const nextSlots = { ...fallbackState.slots };
        for (const id of ACCOUNT_IDS) nextSlots[id] = { ...nextSlots[id], status: 'running' };
        fallbackState = { ...fallbackState, slots: nextSlots };
        emit();
        return fallbackState;
      },
      hibernateFarmSlots: async () => {
        const nextSlots = { ...fallbackState.slots };
        for (const id of ACCOUNT_IDS) {
          if (id !== 'main') nextSlots[id] = { ...nextSlots[id], status: 'hibernated' };
        }
        fallbackState = { ...fallbackState, slots: nextSlots };
        emit();
        return fallbackState;
      },
      saveConfig: async (partial) => {
        fallbackState = {
          ...fallbackState,
          config: { ...fallbackState.config, ...(partial || {}) },
        };
        emit();
        return fallbackState;
      },
      resetConfig: async () => fallbackState,
      openPath: async () => {},
      evaluateScout: async ({ slotId }) => ({
        ready: false,
        reason: fallbackState.slots[slotId]?.status === 'hibernated' ? 'not-started' : 'waiting-game',
        slotId,
        trainerLevel: null,
      }),
      onStateChanged: (cb) => {
        if (typeof cb !== 'function') return () => {};
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
    };
  }

  const client = window.pokeidleClient || createFallbackClient();

  // ---- Application State --------------------------------------------------------------------
  let appState = null;
  let currentLocale = 'en';
  let availableLocales = { en: 'English', 'pt-BR': 'Português (Brasil)', es: 'Español' };
  let englishMessages = {};
  let messages = {};
  let toastTimer = null;

  let gridFocusedSlot = 'main';
  let settingsDirty = false;
  let lastSettingsSignature = '';
  let lastBoundsKey = '';
  let boundsRafId = 0;

  function loadStoredJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
    } catch {
      return fallback;
    }
  }

  function saveStoredJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore storage errors
    }
  }

  const storedScoutPrefs = loadStoredJson(SCOUT_PREFS_KEY, {
    mode: 'xp',
    unlockedOnly: true,
    region: '',
    wide: false,
  });

  const scoutUi = {
    open: false,
    wide: Boolean(storedScoutPrefs.wide),
    slotId: 'main',
    pinned: false,
    pokemonId: '',
    mode: ['xp', 'gold', 'shiny', 'shards', 'bounties'].includes(storedScoutPrefs.mode)
      ? storedScoutPrefs.mode
      : 'xp',
    unlockedOnly: storedScoutPrefs.unlockedOnly !== false,
    region: typeof storedScoutPrefs.region === 'string' ? storedScoutPrefs.region : '',
    visibleRows: ROWS_PER_PAGE,
    loading: false,
    result: null,
    reqSeq: 0,
    lastAutoSignature: '',
    debounceTimer: 0,
    catalogRetryTimer: 0,
    lastSelectSignature: '',
  };

  function persistScoutPrefs() {
    saveStoredJson(SCOUT_PREFS_KEY, {
      mode: scoutUi.mode,
      unlockedOnly: scoutUi.unlockedOnly,
      region: scoutUi.region,
      wide: scoutUi.wide,
    });
  }

  // ---- Localization & Formatting ------------------------------------------------------------
  function t(key, values = {}) {
    const template = messages[key] ?? englishMessages[key] ?? key;
    return String(template).replace(/\{(\w+)\}/g, (_, token) => (
      values[token] !== undefined && values[token] !== null ? String(values[token]) : `{${token}}`
    ));
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[ch]));
  }

  function formatInt(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '0';
    return new Intl.NumberFormat(currentLocale).format(Math.round(n));
  }

  function formatCompact(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '0';
    if (Math.abs(n) >= 10000) {
      return new Intl.NumberFormat(currentLocale, {
        notation: 'compact',
        maximumFractionDigits: 1,
      }).format(n);
    }
    return formatInt(n);
  }

  function formatSmallNumber(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '0';
    return new Intl.NumberFormat(currentLocale, {
      maximumSignificantDigits: 2,
    }).format(n);
  }

  function formatSmallPct(prob) {
    const n = Number(prob);
    if (!Number.isFinite(n)) return '0%';
    return `${new Intl.NumberFormat(currentLocale, { maximumSignificantDigits: 3 }).format(n * 100)}%`;
  }

  function formatSignedPct(ratio) {
    const n = Number(ratio);
    if (!Number.isFinite(n)) return '0%';
    const sign = n >= 0 ? '+' : '−';
    const abs = new Intl.NumberFormat(currentLocale, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(Math.abs(n * 100));
    return `${sign}${abs}%`;
  }

  function formatTtk(seconds) {
    const s = Number(seconds);
    if (!Number.isFinite(s) || s < 1) return '<1 s';
    if (s < 60) {
      return `${new Intl.NumberFormat(currentLocale, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }).format(s)} s`;
    }
    return `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
  }

  function formatEtaFromPerHour(perHour) {
    const rate = Number(perHour);
    if (!(rate > 0)) return '—';
    const hours = 1 / rate;
    if (hours < 1) return `${formatInt(Math.max(1, hours * 60))} min`;
    if (hours < 100) return `${formatInt(hours)} h`;
    return `${formatInt(hours / 24)} d`;
  }

  function regionDisplayName(regionId) {
    if (!regionId) return t('scout.regionAll');
    return REGION_LABELS[regionId] || (regionId.charAt(0).toUpperCase() + regionId.slice(1));
  }

  function typeDisplayName(rawType) {
    if (!rawType) return '';
    const s = String(rawType);
    return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
  }

  function slotDisplayName(slotId) {
    const accounts = appState?.config?.accounts || [];
    const entry = accounts.find((a) => a.id === slotId);
    const rawName = entry?.name || '';
    if (slotId === 'main' && (!rawName || rawName === 'Main')) {
      return t('account.defaultMain');
    }
    const farmMatch = slotId.match(/^farm-(\d)$/);
    if (farmMatch && (!rawName || rawName === `Farm ${farmMatch[1]}`)) {
      return t('account.defaultFarm', { number: farmMatch[1] });
    }
    return rawName || slotId;
  }

  function slotIconHtml(slotId, className = '') {
    const cls = className ? ` class="${className}"` : '';
    if (slotId === 'farm-3') {
      return `<svg${cls} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 20V10" stroke="#ffe9a3" stroke-width="2" stroke-linecap="round"></path>
        <path d="M12 13c-4.1 0-7-2.2-7-6.5 4.1 0 7 2.2 7 6.5Z" fill="#7ff069" stroke="#3b1722" stroke-width="1.5" stroke-linejoin="round"></path>
        <path d="M12 10c0-4 2.4-6.5 7-6.5 0 4.3-2.9 6.5-7 6.5Z" fill="#e7a86d" stroke="#3b1722" stroke-width="1.5" stroke-linejoin="round"></path>
        <path d="M8.5 20h7" stroke="#e7a86d" stroke-width="2" stroke-linecap="round"></path>
      </svg>`;
    }
    const file = slotId === 'main'
      ? 'logo-bola-180.png'
      : slotId === 'farm-2'
        ? 'menu-pokedex.png'
        : 'menu-mapa.png';
    return `<img${cls} src="../../web/assets/pokeidle/${file}" alt="">`;
  }

  function statusLabel(status) {
    if (status === 'running') return t('status.running');
    if (status === 'loading') return t('status.loading');
    if (status === 'crashed') return t('status.crashed');
    return t('status.hibernated');
  }

  function showToast(message, isError = false) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.className = `toast show${isError ? ' error' : ''}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.className = 'toast';
    }, 3600);
  }

  function applyStaticTranslations() {
    document.documentElement.lang = currentLocale;
    document.querySelectorAll('[data-i18n]').forEach((node) => {
      node.textContent = t(node.dataset.i18n);
    });
    document.querySelectorAll('[data-i18n-attr]').forEach((node) => {
      node.dataset.i18nAttr.split(';').forEach((pair) => {
        const [attr, key] = pair.split(':');
        if (attr && key) {
          node.setAttribute(attr.trim(), t(key.trim()));
        }
      });
    });
    // Localize FPS select options
    const fpsSelect = document.getElementById('farm-fps-cap');
    if (fpsSelect) {
      Array.from(fpsSelect.options).forEach((opt) => {
        opt.textContent = t('settings.fpsOption', { fps: opt.value });
      });
    }
  }

  async function setLocale(locale) {
    let target = Object.prototype.hasOwnProperty.call(availableLocales, locale) ? locale : 'en';
    let bundle = englishMessages;
    if (target !== 'en') {
      try {
        const res = await fetch(`locales/${encodeURIComponent(target)}.json`, { cache: 'no-cache' });
        if (!res.ok) throw new Error('Locale fetch failed');
        bundle = await res.json();
      } catch {
        target = 'en';
        bundle = englishMessages;
      }
    }
    currentLocale = target;
    messages = { ...englishMessages, ...bundle };
    const select = document.getElementById('language');
    if (select) select.value = target;
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, target);
    } catch {
      // Ignore storage errors
    }
    applyStaticTranslations();
    lastSettingsSignature = '';
    scoutUi.lastSelectSignature = '';
    renderAll();
  }

  // ---- Viewport Geometry Sync (Zero Z-Order Overlap) ----------------------------------------
  function syncViewportBounds(force = false) {
    const stageView = document.getElementById('stage-view');
    const viewportStage = document.getElementById('viewport-stage');
    const viewMode = appState?.viewMode || 'dashboard';

    let rect = { x: 0, y: 0, width: 0, height: 0 };
    if (STAGE_VIEWS.has(viewMode) && stageView && !stageView.hidden && viewportStage) {
      const r = viewportStage.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        rect = {
          x: Math.round(r.left),
          y: Math.round(r.top),
          width: Math.round(r.width),
          height: Math.round(r.height),
        };
      }
    }

    const key = `${rect.x},${rect.y},${rect.width},${rect.height}`;
    if (!force && key === lastBoundsKey) return;
    lastBoundsKey = key;
    Promise.resolve(client.setViewportBounds?.(rect)).catch(() => {});
  }

  function scheduleViewportBoundsSync(force = false) {
    cancelAnimationFrame(boundsRafId);
    boundsRafId = requestAnimationFrame(() => {
      syncViewportBounds(force);
    });
  }

  // ---- Modal <dialog> Overlay Management ----------------------------------------------------
  function syncOverlayFlag() {
    const anyOpen = document.querySelectorAll('dialog[open]').length > 0;
    Promise.resolve(client.setOverlayOpen?.(anyOpen)).catch(() => {});
    if (!anyOpen) {
      scheduleViewportBoundsSync(true);
    }
  }

  async function openModalDialog(dialogEl) {
    if (!dialogEl || dialogEl.open) return;
    try {
      await client.setOverlayOpen?.(true);
    } catch {
      // Ignore IPC errors
    }
    if (typeof dialogEl.showModal === 'function') {
      dialogEl.showModal();
    } else {
      dialogEl.setAttribute('open', '');
    }
  }

  function closeModalDialog(dialogEl) {
    if (!dialogEl || (!dialogEl.open && !dialogEl.hasAttribute('open'))) return;
    if (typeof dialogEl.close === 'function') {
      dialogEl.close();
    } else {
      dialogEl.removeAttribute('open');
      syncOverlayFlag();
    }
  }

  function wireDialogSafety(dialogEl) {
    if (!dialogEl) return;
    dialogEl.addEventListener('close', () => {
      syncOverlayFlag();
    });
    dialogEl.addEventListener('click', (event) => {
      if (event.target === dialogEl) {
        closeModalDialog(dialogEl);
      }
    });
  }

  // ---- Rendering: Topbar, Dashboard, Stage, Settings ----------------------------------------
  function slotSubtitleTooltip(slotId) {
    const name = slotDisplayName(slotId);
    const slot = appState?.slots?.[slotId];
    if (!slot) return name;
    const status = statusLabel(slot.status);
    const ram = appState?.memory?.bySlot?.[slotId] || 0;
    const ramPart = slot.status === 'hibernated' ? '' : ` · ${ram} MB`;
    if (slot.connected && slot.trainerLevel != null) {
      const pk = slot.activePokemon;
      const pkPart = pk
        ? t('dashboard.telemetrySynced', {
            trainerLv: formatInt(slot.trainerLevel),
            pokemon: pk.name,
            pokeLv: formatInt(pk.level),
          })
        : t('dashboard.telemetryNoActive', { trainerLv: formatInt(slot.trainerLevel) });
      const scoutPart = slot.currentZone ? ` · ${slot.currentZone}` : '';
      return `${name} (${status}${ramPart}) — ${pkPart}${scoutPart}`;
    }
    return `${name} (${status}${ramPart})`;
  }

  function currentQuickTargetSlot() {
    const mode = appState?.viewMode || 'dashboard';
    if (ACCOUNT_IDS.includes(mode)) return mode;
    if (mode === 'grid') return ACCOUNT_IDS.includes(gridFocusedSlot) ? gridFocusedSlot : 'main';
    return null;
  }

  function renderTopbar() {
    if (!appState) return;
    const viewMode = appState.viewMode || 'dashboard';

    // Nav tabs active state + labels + status dots + tooltips
    document.querySelectorAll('#topbar-nav [data-view]').forEach((btn) => {
      const isActive = btn.dataset.view === viewMode;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-current', isActive ? 'page' : 'false');
    });

    for (const slotId of ACCOUNT_IDS) {
      const slot = appState.slots?.[slotId];
      const name = slotDisplayName(slotId);
      document.querySelectorAll(`[data-slot-label="${slotId}"]`).forEach((el) => {
        el.textContent = name;
      });
      document.querySelectorAll(`[data-nav-dot="${slotId}"]`).forEach((dot) => {
        dot.className = `status-dot ${slot?.status || 'hibernated'}`;
      });
      const tabBtn = document.querySelector(`[data-slot-tab="${slotId}"]`);
      if (tabBtn) {
        tabBtn.title = slotSubtitleTooltip(slotId);
      }
    }

    // Live RAM pill
    const mem = appState.memory || { totalMB: 0, sharedMB: 0, bySlot: {} };
    const ramBadge = document.getElementById('ram-badge');
    if (ramBadge) {
      ramBadge.textContent = t('topbar.ramBadge', { mb: formatInt(mem.totalMB || 0) });
      const perSlotText = ACCOUNT_IDS
        .map((id) => `${slotDisplayName(id)}: ${formatInt(mem.bySlot?.[id] || 0)} MB`)
        .join(', ');
      ramBadge.title = t('topbar.ramTooltip', {
        total: formatInt(mem.totalMB || 0),
        shared: formatInt(mem.sharedMB || 0),
        slots: perSlotText,
      });
    }

    // Quick slot actions
    const quickWrap = document.getElementById('slot-quick-actions');
    const targetId = currentQuickTargetSlot();
    if (quickWrap) {
      if (!targetId) {
        quickWrap.hidden = true;
      } else {
        quickWrap.hidden = false;
        const slot = appState.slots?.[targetId];
        const slotName = slotDisplayName(targetId);
        const isHibernated = !slot || slot.status === 'hibernated';

        const reloadBtn = document.getElementById('quick-reload');
        const muteBtn = document.getElementById('quick-mute');
        const muteIcon = document.getElementById('quick-mute-icon');
        const hibBtn = document.getElementById('quick-hibernate');

        if (reloadBtn) {
          reloadBtn.disabled = isHibernated;
          reloadBtn.title = `${t('topbar.reload')} — ${slotName}`;
          reloadBtn.setAttribute('aria-label', reloadBtn.title);
        }
        if (muteBtn && muteIcon) {
          const muted = Boolean(slot?.muted);
          muteIcon.textContent = muted ? '🔇' : '🔊';
          const muteText = `${muted ? t('topbar.unmute') : t('topbar.mute')} — ${slotName}`;
          muteBtn.title = muteText;
          muteBtn.setAttribute('aria-label', muteText);
        }
        if (hibBtn) {
          const actionText = isHibernated ? t('topbar.start') : t('topbar.hibernate');
          hibBtn.textContent = viewMode === 'grid' ? `${actionText}: ${slotName}` : actionText;
          hibBtn.title = `${actionText} — ${slotName}`;
        }
      }
    }

    // Route Scout drawer toggle state
    const scoutToggle = document.getElementById('toggle-scout-drawer');
    if (scoutToggle) {
      scoutToggle.setAttribute('aria-expanded', String(scoutUi.open));
      scoutToggle.classList.toggle('active', scoutUi.open);
    }
  }

  function renderDashboard() {
    if (!appState) return;
    const slots = appState.slots || {};
    const mem = appState.memory || { totalMB: 0, sharedMB: 0, bySlot: {} };
    const cfg = appState.config || {};

    let activeCount = 0;
    let hibernatedCount = 0;
    let viewsMB = 0;

    for (const id of ACCOUNT_IDS) {
      const st = slots[id]?.status || 'hibernated';
      if (st === 'hibernated') hibernatedCount += 1;
      else activeCount += 1;
      viewsMB += Number(mem.bySlot?.[id]) || 0;
    }

    const activeEl = document.getElementById('summary-active-sessions');
    const activeSub = document.getElementById('summary-active-sub');
    if (activeEl) activeEl.textContent = `${activeCount} / 4`;
    if (activeSub) {
      activeSub.textContent = t('dashboard.summaryActiveSub', {
        running: activeCount,
        hibernated: hibernatedCount,
      });
    }

    const ramEl = document.getElementById('summary-total-ram');
    const ramSub = document.getElementById('summary-ram-sub');
    if (ramEl) ramEl.textContent = `${formatInt(mem.totalMB || 0)} MB`;
    if (ramSub) {
      ramSub.textContent = t('dashboard.summaryRamSub', {
        shared: formatInt(mem.sharedMB || 0),
        views: formatInt(viewsMB),
      });
    }

    const perfEl = document.getElementById('summary-perf-mode');
    const perfSub = document.getElementById('summary-perf-sub');
    const lowRam = cfg.lowRamMode !== false;
    if (perfEl) perfEl.textContent = lowRam ? t('dashboard.perfLowRam') : t('dashboard.perfFull');
    if (perfSub) {
      perfSub.textContent = lowRam
        ? t('dashboard.perfSubLow', { fps: cfg.farmFpsCap || 15 })
        : t('dashboard.perfSubFull');
    }

    const cardsHost = document.getElementById('dashboard-accounts');
    if (!cardsHost) return;

    cardsHost.innerHTML = ACCOUNT_IDS.map((slotId) => {
      const slot = slots[slotId] || { id: slotId, status: 'hibernated', muted: false };
      const name = slotDisplayName(slotId);
      const role = slotId === 'main' ? t('account.roleMain') : t('account.roleFarm');
      const status = slot.status || 'hibernated';
      const isHibernated = status === 'hibernated';
      const slotMb = Number(mem.bySlot?.[slotId]) || 0;
      const ramText = isHibernated
        ? t('dashboard.slotRamOff')
        : t('dashboard.slotRam', { mb: formatInt(slotMb) });

      let telemetryText;
      let synced = false;
      if (slot.connected && slot.trainerLevel != null) {
        synced = true;
        telemetryText = slot.activePokemon
          ? t('dashboard.telemetrySynced', {
              trainerLv: formatInt(slot.trainerLevel),
              pokemon: slot.activePokemon.name,
              pokeLv: formatInt(slot.activePokemon.level),
            })
          : t('dashboard.telemetryNoActive', {
              trainerLv: formatInt(slot.trainerLevel),
            });
      } else {
        telemetryText = t('dashboard.telemetryWaiting');
      }

      const scoutChip = synced && slot.currentZone
        ? `<span class="scout-slug-chip">${escapeHtml(t('dashboard.zoneChip', { zone: slot.currentZone }))}</span>`
        : '';

      const powerAction = isHibernated ? 'start' : 'hibernate';
      const powerLabel = isHibernated ? t('topbar.start') : t('topbar.hibernate');
      const muteLabel = slot.muted ? t('topbar.unmute') : t('topbar.mute');

      return `<article class="account-card" data-card-slot="${slotId}">
        <div class="account-card-top">
          <div class="badge-group">
            <span class="role-badge">${escapeHtml(role)}</span>
            <span class="status-badge ${status}">
              <span class="status-dot ${status}" aria-hidden="true"></span>
              ${escapeHtml(statusLabel(status))}
            </span>
          </div>
          <div class="badge-group">
            ${slot.muted ? `<span class="muted-badge">🔇 ${escapeHtml(t('status.mutedBadge'))}</span>` : ''}
            <span class="ram-slot-badge">${escapeHtml(ramText)}</span>
          </div>
        </div>
        <div class="account-title-row">
          ${slotIconHtml(slotId, 'account-avatar')}
          <strong>${escapeHtml(name)}</strong>
        </div>
        <div class="telemetry-strip${synced ? ' synced' : ''}">
          <span>${escapeHtml(telemetryText)}</span>
          ${scoutChip}
        </div>
        <div class="account-card-actions">
          <button class="compact-btn primary-btn" type="button" data-view="${slotId}">${escapeHtml(t('dashboard.openTab'))}</button>
          <button class="compact-btn secondary" type="button" data-slot-action="${powerAction}" data-slot-id="${slotId}">${escapeHtml(powerLabel)}</button>
          <button class="compact-btn secondary" type="button" data-slot-action="toggle-mute" data-slot-id="${slotId}">${escapeHtml(muteLabel)}</button>
          <button class="compact-btn secondary" type="button" data-slot-action="reload" data-slot-id="${slotId}"${isHibernated ? ' disabled' : ''}>${escapeHtml(t('topbar.reload'))}</button>
          <button class="scout-radar-btn" type="button" data-open-scout="${slotId}">
            <svg class="scout-radar-icon" viewBox="0 0 18 18" fill="none" aria-hidden="true">
              <circle cx="9" cy="9" r="6.5" stroke="currentColor" stroke-width="1.5" opacity="0.85"></circle>
              <circle cx="9" cy="9" r="2.2" fill="currentColor"></circle>
              <path d="M9 1.2v2.4M9 14.4v2.4M1.2 9h2.4M14.4 9h2.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"></path>
            </svg>
            <span>${escapeHtml(t('dashboard.scoutBtn'))}</span>
          </button>
        </div>
      </article>`;
    }).join('');
  }

  function renderSettings() {
    if (!appState?.config) return;
    const cfg = appState.config;
    const sig = JSON.stringify([currentLocale, cfg]);
    if (settingsDirty || sig === lastSettingsSignature) return;
    lastSettingsSignature = sig;

    const urlInput = document.getElementById('game-url');
    const autoStart = document.getElementById('auto-start-all');
    const lowRam = document.getElementById('low-ram-mode');
    const muteFarms = document.getElementById('mute-farms-default');
    const fpsSelect = document.getElementById('farm-fps-cap');

    if (urlInput) urlInput.value = cfg.gameUrl || 'https://pokeidle.io/app';
    if (autoStart) autoStart.checked = Boolean(cfg.autoStartAll);
    if (lowRam) lowRam.checked = cfg.lowRamMode !== false;
    if (muteFarms) muteFarms.checked = cfg.muteFarmsByDefault !== false;
    if (fpsSelect) {
      const val = String(cfg.farmFpsCap || 15);
      if (!Array.from(fpsSelect.options).some((o) => o.value === val)) {
        const opt = document.createElement('option');
        opt.value = val;
        opt.textContent = t('settings.fpsOption', { fps: val });
        fpsSelect.appendChild(opt);
      }
      fpsSelect.value = val;
    }

    const namesHost = document.getElementById('settings-account-names');
    if (namesHost) {
      namesHost.innerHTML = ACCOUNT_IDS.map((slotId, idx) => {
        const role = slotId === 'main'
          ? t('account.roleMain')
          : `${t('account.roleFarm')} ${idx}`;
        const val = slotDisplayName(slotId);
        return `<label class="field-label">
          <span class="name-field-head">${slotIconHtml(slotId)} ${escapeHtml(role)}</span>
          <input type="text" maxlength="80" data-account-name="${slotId}" value="${escapeHtml(val)}">
        </label>`;
      }).join('');
    }

    const partitionsHost = document.getElementById('settings-partitions');
    if (partitionsHost) {
      partitionsHost.innerHTML = ACCOUNT_IDS.map((slotId) => {
        const name = slotDisplayName(slotId);
        return `<div class="partition-item">
          <span class="partition-name">${slotIconHtml(slotId)} ${escapeHtml(name)}</span>
          <div class="partition-btns">
            <button class="compact-btn secondary" type="button" data-open-path="${slotId}">${escapeHtml(t('settings.partitionFolder'))}</button>
            <button class="compact-btn secondary" type="button" data-slot-action="clear-cache" data-slot-id="${slotId}">${escapeHtml(t('settings.clearCache'))}</button>
          </div>
        </div>`;
      }).join('');
    }
  }

  function buildStagePlaceholderHtml(slotId, isQuadrant) {
    const slot = appState?.slots?.[slotId] || { status: 'hibernated' };
    const status = slot.status || 'hibernated';
    const name = slotDisplayName(slotId);
    const quadClass = isQuadrant ? ' quadrant' : '';

    // When running, Electron positions the native WebContentsView directly over this rect.
    // Keeping an empty dark backdrop avoids visual clutter behind active views during window resize.
    if (status === 'running') {
      return `<div class="stage-placeholder${quadClass} active-behind" data-stage-slot="${slotId}"></div>`;
    }

    if (status === 'loading') {
      return `<div class="stage-placeholder${quadClass}" data-stage-slot="${slotId}">
        <div class="game-panel placeholder-card">
          ${slotIconHtml(slotId, 'placeholder-avatar')}
          <h3>${escapeHtml(name)}</h3>
          <div class="spinner" aria-hidden="true"></div>
          <p class="placeholder-status">${escapeHtml(t('stage.loadingTitle'))}</p>
          <p>${escapeHtml(t('stage.loadingDesc', { url: slot.url || appState?.config?.gameUrl || '' }))}</p>
        </div>
      </div>`;
    }

    if (status === 'crashed') {
      return `<div class="stage-placeholder${quadClass}" data-stage-slot="${slotId}">
        <div class="game-panel placeholder-card">
          ${slotIconHtml(slotId, 'placeholder-avatar')}
          <h3>${escapeHtml(name)}</h3>
          <p class="placeholder-status">${escapeHtml(t('stage.crashedTitle'))}</p>
          <p>${escapeHtml(t('stage.crashedDesc'))}</p>
          <div class="placeholder-actions">
            <button class="compact-btn primary-btn" type="button" data-slot-action="reload" data-slot-id="${slotId}">${escapeHtml(t('stage.restartBtn'))}</button>
          </div>
        </div>
      </div>`;
    }

    return `<div class="stage-placeholder${quadClass}" data-stage-slot="${slotId}">
      <div class="game-panel placeholder-card">
        ${slotIconHtml(slotId, 'placeholder-avatar')}
        <h3>${escapeHtml(name)}</h3>
        <p class="placeholder-status">${escapeHtml(t('stage.hibernatedTitle'))}</p>
        <p>${escapeHtml(t('stage.hibernatedDesc'))}</p>
        <div class="placeholder-actions">
          <button class="compact-btn primary-btn" type="button" data-slot-action="start" data-slot-id="${slotId}">${escapeHtml(t('stage.startBtn'))}</button>
        </div>
      </div>
    </div>`;
  }

  function renderStageAndPanels() {
    if (!appState) return;
    const viewMode = appState.viewMode || 'dashboard';
    const dashboardPanel = document.getElementById('dashboard-panel');
    const settingsPanel = document.getElementById('settings-panel');
    const stageView = document.getElementById('stage-view');
    const gridSubbar = document.getElementById('grid-subbar');
    const viewportStage = document.getElementById('viewport-stage');

    const isStage = STAGE_VIEWS.has(viewMode);
    if (dashboardPanel) dashboardPanel.hidden = viewMode !== 'dashboard';
    if (settingsPanel) settingsPanel.hidden = viewMode !== 'settings';
    if (stageView) stageView.hidden = !isStage;

    if (!isStage) {
      if (gridSubbar) gridSubbar.hidden = true;
      scheduleViewportBoundsSync();
      return;
    }

    const isGrid = viewMode === 'grid';
    if (gridSubbar) {
      gridSubbar.hidden = !isGrid;
      if (isGrid) {
        gridSubbar.innerHTML = `<div class="grid-subbar-slots">
          <span class="grid-bar-label">${escapeHtml(t('grid.focusHint'))}</span>
          ${ACCOUNT_IDS.map((slotId, idx) => {
            const slot = appState.slots?.[slotId];
            const st = slot?.status || 'hibernated';
            const isHib = st === 'hibernated';
            const focused = gridFocusedSlot === slotId;
            return `<div class="grid-slot-chip${focused ? ' focused' : ''}">
              <span class="status-dot ${st}" aria-hidden="true"></span>
              <button class="grid-chip-btn" type="button" data-grid-focus="${slotId}">[${idx + 1}: ${escapeHtml(slotDisplayName(slotId))}]</button>
              <button class="grid-mini-btn" type="button" data-view="${slotId}" title="${escapeHtml(t('grid.expandSlot'))}">↗</button>
              <button class="grid-mini-btn" type="button" data-slot-action="${isHib ? 'start' : 'hibernate'}" data-slot-id="${slotId}">${escapeHtml(isHib ? t('topbar.start') : '💤')}</button>
            </div>`;
          }).join('')}
        </div>
        <div class="grid-subbar-actions">
          <button class="grid-mini-btn" type="button" id="grid-start-all">${escapeHtml(t('dashboard.startAll'))}</button>
          <button class="grid-mini-btn" type="button" id="grid-hibernate-farms">${escapeHtml(t('topbar.hibernate'))} 1–3</button>
        </div>`;
      }
    }

    if (viewportStage) {
      viewportStage.classList.toggle('grid-mode', isGrid);
      if (isGrid) {
        viewportStage.innerHTML = ACCOUNT_IDS.map((id) => buildStagePlaceholderHtml(id, true)).join('');
      } else {
        viewportStage.innerHTML = buildStagePlaceholderHtml(viewMode, false);
      }
    }

    scheduleViewportBoundsSync();
  }

  function renderAboutMetadata() {
    if (!appState) return;
    const verEl = document.getElementById('about-version');
    const dirEl = document.getElementById('about-data-directory');
    if (verEl) verEl.textContent = appState.version || '—';
    if (dirEl) dirEl.textContent = appState.dataDirectory || '—';
  }

  // ---- Route Scout Drawer --------------------------------------------------------------------
  function computeScoutAutoSignature() {
    if (!appState) return '';
    const slot = appState.slots?.[scoutUi.slotId];
    return JSON.stringify([currentLocale, scoutUi.slotId, scoutUi.pokemonId, scoutUi.mode, scoutUi.unlockedOnly, scoutUi.region,
      appState.catalogLoaded, slot?.status, slot?.connected, slot?.trainerLevel, slot?.activePokemon?.id,
      slot?.activePokemon?.level, slot?.currentZone, slot?.pokemonList?.length]);
  }

  function bountyBonusLabel(category) {
    const keys = { damage: 'bounty.bonusDamage', defense: 'bounty.bonusDefense', capture: 'bounty.bonusCapture', spawn: 'bounty.bonusSpawn' };
    return t(keys[category] || 'bounty.bonusDamage');
  }

  function renderScoutHeaderAndControls() {
    const drawer = document.getElementById('scout-drawer');
    if (!drawer) return;
    drawer.hidden = !scoutUi.open;
    drawer.classList.toggle('wide', scoutUi.wide);

    const pinBtn = document.getElementById('scout-pin-slot');
    if (pinBtn) {
      pinBtn.setAttribute('aria-pressed', String(scoutUi.pinned));
      const label = scoutUi.pinned ? t('scout.unpinSlot') : t('scout.pinSlot');
      pinBtn.title = label;
      pinBtn.setAttribute('aria-label', label);
    }
    document.getElementById('scout-expand')?.setAttribute('aria-pressed', String(scoutUi.wide));

    const slotTabs = document.getElementById('scout-slot-tabs');
    if (slotTabs && appState) {
      slotTabs.innerHTML = ACCOUNT_IDS.map((slotId) => {
        const status = appState.slots?.[slotId]?.status || 'hibernated';
        const selected = scoutUi.slotId === slotId;
        return `<button class="scout-slot-tab${selected ? ' active' : ''}" type="button" role="tab" aria-selected="${selected}" data-scout-slot="${slotId}"><span class="status-dot ${status}" aria-hidden="true"></span><span>${escapeHtml(slotDisplayName(slotId))}</span></button>`;
      }).join('');
    }

    const slot = appState?.slots?.[scoutUi.slotId];
    const partners = Array.isArray(slot?.pokemonList) ? slot.pokemonList : [];
    const selector = document.getElementById('scout-pokemon-select');
    if (selector) {
      if (scoutUi.pokemonId && !partners.some((partner) => String(partner.id) === String(scoutUi.pokemonId))) scoutUi.pokemonId = '';
      if (partners.some((partner) => partner.active && String(partner.id) === String(scoutUi.pokemonId))) scoutUi.pokemonId = '';
      const signature = JSON.stringify([currentLocale, scoutUi.slotId, partners]);
      if (signature !== scoutUi.lastSelectSignature) {
        scoutUi.lastSelectSignature = signature;
        selector.disabled = partners.length === 0;
        selector.innerHTML = partners.length
          ? partners.slice().sort((a, b) => Number(b.active) - Number(a.active) || b.level - a.level).map((partner) => {
              const selectedId = partner.active ? '' : String(partner.id);
              const label = partner.active
                ? t('scout.activePartner', { name: partner.name, level: formatInt(partner.level) })
                : t('scout.partnerOption', { name: partner.name, level: formatInt(partner.level) });
              return `<option value="${escapeHtml(selectedId)}">${escapeHtml(label)}</option>`;
            }).join('')
          : `<option value="">${escapeHtml(t('scout.noPartnerOption'))}</option>`;
        if (!partners.some((partner) => partner.active) && !scoutUi.pokemonId && partners[0]) scoutUi.pokemonId = String(partners[0].id);
      }
      if (!selector.disabled) selector.value = scoutUi.pokemonId;
    }

    const trainerLevel = Number(scoutUi.result?.trainerLevel ?? slot?.trainerLevel ?? 0);
    const shardsTab = document.getElementById('scout-mode-shards');
    if (shardsTab) {
      shardsTab.disabled = Boolean(slot?.connected && trainerLevel < 5000);
      shardsTab.title = shardsTab.disabled ? t('scout.modeShardsLocked') : '';
    }
    document.querySelectorAll('#scout-mode-tabs [data-scout-mode]').forEach((tab) => {
      const selected = tab.dataset.scoutMode === scoutUi.mode;
      tab.classList.toggle('active', selected);
      tab.setAttribute('aria-selected', String(selected));
    });
    const accessibleOnly = document.getElementById('scout-accessible-only');
    if (accessibleOnly) accessibleOnly.checked = scoutUi.unlockedOnly;
    const filters = document.getElementById('scout-filters-row');
    if (filters) filters.hidden = scoutUi.mode === 'bounties';

    const regionHost = document.getElementById('scout-region-pills');
    if (regionHost) {
      const regions = scoutUi.result?.report?.availableRegions || [];
      regionHost.innerHTML = [{ id: '', label: t('scout.regionAll') }, ...regions.map((region) => ({ id: region.id, label: REGION_LABELS[region.id] || region.id }))]
        .map((region) => {
          const selected = scoutUi.region === region.id;
          return `<button class="scout-region-pill${selected ? ' active' : ''}" type="button" data-scout-region="${escapeHtml(region.id)}" aria-pressed="${selected}">${escapeHtml(region.label)}</button>`;
        }).join('');
    }
  }

  function renderScoutPartnerDetails(report) {
    const statsEl = document.getElementById('scout-stats-strip');
    const badgesEl = document.getElementById('scout-badges-strip');
    if (!statsEl || !badgesEl) return;
    const partner = report?.partner;
    if (!partner?.stats) {
      statsEl.hidden = true;
      badgesEl.hidden = true;
      return;
    }
    const statNames = [['hp', 'HP'], ['atk', 'ATK'], ['def', 'DEF'], ['spAtk', 'SP.ATK'], ['spDef', 'SP.DEF'], ['speed', 'SPD']];
    statsEl.hidden = false;
    statsEl.innerHTML = statNames.map(([key, label]) => `<div class="scout-stat-cell"><b>${label}</b><span>${escapeHtml(formatInt(partner.stats[key] || 0))}</span>${partner.ivs?.[key] != null ? `<i>IV ${escapeHtml(String(partner.ivs[key]))}</i>` : ''}</div>`).join('');
    const badges = [];
    if (report.bike) badges.push(`<span class="scout-mod-chip">${escapeHtml(t('scout.badgeBike', { name: report.bike.label, pct: Math.round(report.bike.speedBonus * 100) }))}</span>`);
    if (report.dailyElement) badges.push(`<span class="scout-mod-chip gold">${escapeHtml(t(report.underdogShield ? 'scout.badgeDayShield' : 'scout.badgeDay', { type: typeDisplayName(report.dailyElement) }))}</span>`);
    if (report.gymPodium) badges.push(`<span class="scout-mod-chip gold">${escapeHtml(t('scout.badgeGym', { place: report.gymPodium.rank, pct: report.gymPodium.bonusPct }))}</span>`);
    if (report.demoralized) badges.push(`<span class="scout-mod-chip warning">${escapeHtml(t('scout.badgeDemoralized'))}</span>`);
    if (report.hasAoeDisc) badges.push(`<span class="scout-mod-chip">${escapeHtml(t('scout.badgeAoe'))}</span>`);
    if (report.xpMultipliers) badges.push(`<span class="scout-mod-chip">${escapeHtml(t('scout.badgeXpSplit', { pk: Number(report.xpMultipliers.partner || 1).toFixed(2), tr: Number(report.xpMultipliers.trainer || 1).toFixed(2) }))}</span>`);
    badgesEl.hidden = badges.length === 0;
    badgesEl.innerHTML = badges.join('');
  }

  function routeValue(route, mode) {
    if (mode === 'gold') return route.coinsPerHour;
    if (mode === 'shiny') return route.shiniesPerHour;
    if (mode === 'shards') return route.shardsPerHour;
    return route.partnerXpPerHour;
  }

  function renderRouteCard(route, index, mode) {
    const metric = routeValue(route, mode);
    const modeKey = `scout.mode${mode[0].toUpperCase()}${mode.slice(1)}`;
    const modeLabel = t(modeKey);
    if (!route.defeatable) {
      return `<article class="scout-route-card${index === 0 ? ' top-route' : ''}">
        <div class="scout-route-rank">${index + 1}</div><div class="scout-route-content">
          <div class="scout-route-heading"><strong>${escapeHtml(route.title)}</strong><span>${escapeHtml(regionDisplayName(route.region))} · Lv ${escapeHtml(formatInt(route.level))}</span></div>
          <div class="scout-route-metrics"><span>${escapeHtml(t('scout.unbeatable'))}</span></div>
        </div></article>`;
    }
    const primary = mode === 'shiny' || mode === 'shards'
      ? formatEtaFromPerHour(metric)
      : `${formatCompact(metric)} ${modeLabel}/h`;
    const bounty = route.activeBounty ? `<span class="scout-bounty-chip">${escapeHtml(bountyBonusLabel(route.activeBounty.category))} ${'★'.repeat(route.activeBounty.stars)}</span>` : '';
    return `<article class="scout-route-card${index === 0 ? ' top-route' : ''}${!route.accessible ? ' locked-route' : ''}">
      <div class="scout-route-rank">${index + 1}</div><div class="scout-route-content">
        <div class="scout-route-heading"><strong>${escapeHtml(route.title)}</strong><span>${escapeHtml(regionDisplayName(route.region))} · Lv ${escapeHtml(formatInt(route.level))}</span></div>
        <div class="scout-route-metrics"><span class="scout-route-primary">${escapeHtml(primary)}</span>
          <span>${escapeHtml(t('scout.clearsRate', { val: formatSmallNumber(route.clearsPerHour) }))}</span>
          <span>${escapeHtml(t('scout.clearTime', { time: formatTtk(route.clearDurationSec) }))}</span>
          ${route.faintsPerHour > 0 ? `<span>${escapeHtml(t('scout.faintsRate', { val: formatSmallNumber(route.faintsPerHour) }))}</span>` : ''}${bounty}</div>
      </div></article>`;
  }

  function renderScoutRoutes(response) {
    const report = response.report;
    const routes = Array.isArray(report?.routes) ? report.routes : [];
    const top = routes[0];
    if (!top) return `<div class="scout-empty"><h3>${escapeHtml(t('scout.emptyNoRoutes'))}</h3></div>`;
    const shown = routes.slice(0, scoutUi.visibleRows);
    const mainMetric = routeValue(top, scoutUi.mode);
    const metricText = scoutUi.mode === 'shiny' || scoutUi.mode === 'shards'
      ? formatEtaFromPerHour(mainMetric)
      : `${formatCompact(mainMetric)} ${t(`scout.mode${scoutUi.mode[0].toUpperCase()}${scoutUi.mode.slice(1)}`)}/h`;
    const routeCards = shown.map((route, index) => renderRouteCard(route, index, scoutUi.mode)).join('');
    const remaining = routes.length - shown.length;
    return `<article class="scout-featured-card"><div class="scout-featured-ribbon">${escapeHtml(t('scout.bestRouteRibbon'))}</div>
      <div class="scout-featured-route-title">${escapeHtml(top.title)}</div><div class="scout-featured-meta">${escapeHtml(regionDisplayName(top.region))} · Lv ${escapeHtml(formatInt(top.level))}</div>
      <strong>${escapeHtml(metricText)}</strong><div class="scout-featured-sub">${escapeHtml(t('scout.clearsRate', { val: formatSmallNumber(top.clearsPerHour) }))} · ${escapeHtml(t('scout.partnerXpRate', { val: formatCompact(top.partnerXpPerHour) }))}</div></article>
      <div class="scout-route-list">${routeCards}</div>
      ${remaining > 0 ? `<button class="scout-show-more" id="scout-show-more" type="button">${escapeHtml(t('scout.showMore', { count: formatInt(remaining) }))}</button>` : ''}
      <p class="scout-footer-note">${escapeHtml(t('scout.footerSummary', { shown: formatInt(shown.length), total: formatInt(routes.length), ms: formatInt(report.computeTimeMs), level: formatInt(response.trainerLevel || 0) }))}<br>${escapeHtml(report.hasAoeDisc ? t('scout.footerAoeNote') : t('scout.footerStandardNote'))}</p>`;
  }

  function renderBountyBoard(response) {
    const slots = Array.isArray(response.bountyBoard?.slots) ? response.bountyBoard.slots : [];
    return slots.map((slot, index) => {
      const title = t('bounty.slotTitle', { num: index + 1 });
      if (slot.isLocked) return `<article class="bounty-slot-card"><h3>${escapeHtml(title)}</h3><p>${escapeHtml(t('bounty.slotLocked'))}</p></article>`;
      if (!slot.hasRoll) return `<article class="bounty-slot-card"><h3>${escapeHtml(title)}</h3><p>${escapeHtml(t('bounty.slotUnrolled'))}</p></article>`;
      const baseline = slot.benchmarkRoute ? `${slot.benchmarkRoute.title} · ${formatCompact(slot.benchmarkScore)}/h` : t('bounty.benchmarkNone');
      const candidates = slot.candidates.map((candidate) => {
        const status = !candidate.accessible ? t('bounty.candidateLocked', { level: candidate.zone?.level ?? '?' }) : t('bounty.candidateNever');
        return `<div class="bounty-candidate${candidate.outperformsBenchmark ? ' outperforms' : ''}${!candidate.accessible ? ' locked' : ''}">
          <div><strong>${escapeHtml(candidate.name)}</strong><small>${escapeHtml(candidate.zone?.title || status)}</small></div>
          <div class="bounty-candidate-score"><span>${escapeHtml(formatCompact(candidate.score))}/h</span>${candidate.isSelected ? `<em>${escapeHtml(t('bounty.selectedTag'))}</em>` : ''}</div></div>`;
      }).join('');
      const paths = slot.upgradePaths.map((path) => `${bountyBonusLabel(path.category)} ${'★'.repeat(path.stars)}`).join(' · ');
      return `<article class="bounty-slot-card"><div class="bounty-card-heading"><h3>${escapeHtml(title)}</h3><span>${escapeHtml(bountyBonusLabel(slot.category))} ${'★'.repeat(slot.stars)}${slot.bonusAmount ? ` +${escapeHtml(String(slot.bonusAmount))}` : ''}</span></div>
        <p class="bounty-benchmark"><b>${escapeHtml(t('bounty.benchmarkLabel'))}:</b> ${escapeHtml(baseline)}</p><div class="bounty-candidates">${candidates}</div>
        <p class="bounty-upgrades">${escapeHtml(paths ? t('bounty.upgradePaths', { paths }) : t('bounty.noUpgradePaths'))}</p></article>`;
    }).join('');
  }

  function renderScoutResults() {
    const body = document.getElementById('scout-results-body');
    if (!body) return;
    if (scoutUi.loading && !scoutUi.result) {
      body.innerHTML = '<div class="scout-empty"><div class="spinner" aria-hidden="true"></div></div>';
      return;
    }
    const response = scoutUi.result;
    const slot = appState?.slots?.[scoutUi.slotId];
    if (!response?.ready) {
      renderScoutPartnerDetails(null);
      const reason = response?.reason || (slot?.status === 'hibernated' ? 'not-started' : 'waiting-game');
      const emptyStates = { 'not-started': ['scout.emptyHibernatedTitle', 'scout.emptyHibernatedDesc'], 'waiting-game': ['scout.emptyWaitingTitle', 'scout.emptyWaitingDesc'], 'catalog-loading': ['scout.emptyCatalogTitle', 'scout.emptyCatalogDesc'], 'no-pokemon': ['scout.emptyNoPartnerTitle', 'scout.emptyNoPartnerDesc'] };
      const [titleKey, descriptionKey] = emptyStates[reason] || ['error.requestFailed', ''];
      const action = reason === 'not-started'
        ? `<button class="compact-btn primary-btn" type="button" data-slot-action="start" data-slot-id="${scoutUi.slotId}">${escapeHtml(t('topbar.start'))} — ${escapeHtml(slotDisplayName(scoutUi.slotId))}</button>`
        : reason === 'error' ? `<button class="compact-btn secondary" type="button" id="scout-retry-btn">${escapeHtml(t('scout.refresh'))}</button>` : '';
      body.innerHTML = `<div class="scout-empty"><h3>${escapeHtml(t(titleKey))}</h3>${descriptionKey ? `<p>${escapeHtml(t(descriptionKey))}</p>` : ''}${reason === 'error' && response?.error ? `<p>${escapeHtml(response.error)}</p>` : ''}${action}</div>`;
      return;
    }
    renderScoutPartnerDetails(response.report);
    body.innerHTML = scoutUi.mode === 'bounties' ? renderBountyBoard(response) : renderScoutRoutes(response);
  }

  async function runScoutCalculation() {
    if (!scoutUi.open) return;
    clearTimeout(scoutUi.catalogRetryTimer);
    const sequence = ++scoutUi.reqSeq;
    scoutUi.loading = true;
    if (!scoutUi.result) renderScoutResults();
    try {
      const response = await client.evaluateScout({
        slotId: scoutUi.slotId, partnerId: scoutUi.pokemonId || undefined,
        rankingMode: ['xp', 'gold', 'shiny', 'shards'].includes(scoutUi.mode) ? scoutUi.mode : 'xp',
        accessibleOnly: scoutUi.unlockedOnly, region: scoutUi.mode === 'bounties' ? '' : scoutUi.region,
      });
      if (sequence !== scoutUi.reqSeq) return;
      scoutUi.loading = false;
      scoutUi.result = response;
      renderScoutHeaderAndControls();
      renderScoutResults();
      if (!response?.ready && response?.reason === 'catalog-loading') scoutUi.catalogRetryTimer = setTimeout(() => {
        if (scoutUi.open) runScoutCalculation();
      }, 1200);
    } catch (error) {
      if (sequence !== scoutUi.reqSeq) return;
      scoutUi.loading = false;
      scoutUi.result = { ready: false, reason: 'error', error: error?.message || t('error.requestFailed') };
      renderScoutResults();
    }
  }

  function scheduleScoutRefresh(immediate = false) {
    if (!scoutUi.open) return;
    clearTimeout(scoutUi.debounceTimer);
    if (immediate) {
      scoutUi.lastAutoSignature = computeScoutAutoSignature();
      runScoutCalculation();
      return;
    }
    scoutUi.debounceTimer = setTimeout(() => {
      scoutUi.lastAutoSignature = computeScoutAutoSignature();
      runScoutCalculation();
    }, 140);
  }

  function toggleScoutDrawer(forceOpen, targetSlotId) {
    const nextOpen = typeof forceOpen === 'boolean' ? forceOpen : !scoutUi.open;
    if (targetSlotId && ACCOUNT_IDS.includes(targetSlotId)) {
      if (scoutUi.slotId !== targetSlotId) {
        scoutUi.slotId = targetSlotId; scoutUi.pokemonId = ''; scoutUi.visibleRows = ROWS_PER_PAGE; scoutUi.result = null;
      }
    } else if (nextOpen && !scoutUi.open && !scoutUi.pinned) {
      const candidate = ACCOUNT_IDS.includes(appState?.viewMode) ? appState.viewMode : (appState?.activeSlot || 'main');
      if (ACCOUNT_IDS.includes(candidate) && scoutUi.slotId !== candidate) {
        scoutUi.slotId = candidate; scoutUi.pokemonId = ''; scoutUi.visibleRows = ROWS_PER_PAGE; scoutUi.result = null;
      }
    }
    scoutUi.open = nextOpen;
    renderTopbar(); renderScoutHeaderAndControls(); scheduleViewportBoundsSync(true);
    if (scoutUi.open) scheduleScoutRefresh(true);
    else clearTimeout(scoutUi.catalogRetryTimer);
  }
  // ---- Master Render & State Updates --------------------------------------------------------
  function renderAll() {
    if (!appState) return;
    renderTopbar();
    renderDashboard();
    renderSettings();
    renderStageAndPanels();
    renderAboutMetadata();
    renderScoutHeaderAndControls();
    if (scoutUi.open) {
      const nextSig = computeScoutAutoSignature();
      if (nextSig !== scoutUi.lastAutoSignature) {
        scheduleScoutRefresh(false);
      } else {
        renderScoutResults();
      }
    }
  }

  function applyIncomingState(nextState) {
    if (!nextState || typeof nextState !== 'object') return;
    const prevView = appState?.viewMode;
    appState = nextState;

    if (ACCOUNT_IDS.includes(nextState.viewMode)) {
      gridFocusedSlot = nextState.viewMode;
      if (!scoutUi.pinned && nextState.viewMode !== prevView && scoutUi.slotId !== nextState.viewMode) {
        scoutUi.slotId = nextState.viewMode;
        scoutUi.pokemonId = '';
        scoutUi.visibleRows = ROWS_PER_PAGE;
        scoutUi.result = null;
      }
    }

    renderAll();
  }

  // ---- Actions & Event Wiring ---------------------------------------------------------------
  async function switchView(mode) {
    try {
      const nextState = await client.setViewMode(mode);
      applyIncomingState(nextState);
      scheduleViewportBoundsSync(true);
    } catch (err) {
      showToast(err?.message || t('error.requestFailed'), true);
    }
  }

  async function performSlotAction(slotId, action) {
    if (!ACCOUNT_IDS.includes(slotId)) return;
    try {
      const name = slotDisplayName(slotId);
      const nextState = await client.slotAction(slotId, action);
      applyIncomingState(nextState);
      scheduleViewportBoundsSync(true);
      if (action === 'start') showToast(t('toast.slotStarted', { name }));
      else if (action === 'hibernate') showToast(t('toast.slotHibernated', { name }));
      else if (action === 'reload') showToast(t('toast.slotReloaded', { name }));
      else if (action === 'clear-cache') showToast(t('toast.cacheCleared', { name }));
    } catch (err) {
      showToast(err?.message || t('error.requestFailed'), true);
    }
  }

  async function saveSettingsForm(event) {
    if (event) event.preventDefault();
    const urlInput = document.getElementById('game-url');
    const rawUrl = (urlInput?.value || '').trim();
    try {
      const parsed = new URL(rawUrl);
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Invalid protocol');
    } catch {
      showToast(t('error.invalidUrl'), true);
      urlInput?.focus();
      return;
    }

    const existingAccounts = appState?.config?.accounts || [];
    const accounts = ACCOUNT_IDS.map((slotId, idx) => {
      const existing = existingAccounts.find((a) => a.id === slotId) || {};
      const inputEl = document.querySelector(`input[data-account-name="${slotId}"]`);
      const entered = (inputEl?.value || '').trim();
      const localizedDefault = slotId === 'main'
        ? t('account.defaultMain')
        : t('account.defaultFarm', { number: idx });
      const canonicalDefault = slotId === 'main' ? 'Main' : `Farm ${idx}`;
      const finalName = !entered || entered === localizedDefault ? canonicalDefault : entered;
      return {
        id: slotId,
        name: finalName,
        role: existing.role || (slotId === 'main' ? 'Main account' : `Farm account ${idx}`),
      };
    });

    const payload = {
      gameUrl: rawUrl,
      autoStartAll: Boolean(document.getElementById('auto-start-all')?.checked),
      lowRamMode: Boolean(document.getElementById('low-ram-mode')?.checked),
      muteFarmsByDefault: Boolean(document.getElementById('mute-farms-default')?.checked),
      farmFpsCap: Number(document.getElementById('farm-fps-cap')?.value) || 15,
      accounts,
    };

    try {
      settingsDirty = false;
      lastSettingsSignature = '';
      const nextState = await client.saveConfig(payload);
      applyIncomingState(nextState);
      showToast(t('toast.settingsSaved'));
    } catch (err) {
      showToast(err?.message || t('error.requestFailed'), true);
    }
  }

  async function confirmResetSettings() {
    closeModalDialog(document.getElementById('reset-confirm-dialog'));
    try {
      settingsDirty = false;
      lastSettingsSignature = '';
      const nextState = await client.resetConfig();
      applyIncomingState(nextState);
      showToast(t('toast.settingsReset'));
    } catch (err) {
      showToast(err?.message || t('error.requestFailed'), true);
    }
  }

  function wireEvents() {
    const aboutDialog = document.getElementById('about-dialog');
    const resetDialog = document.getElementById('reset-confirm-dialog');
    wireDialogSafety(aboutDialog);
    wireDialogSafety(resetDialog);

    // ResizeObserver on #viewport-stage for exact native WebContentsView bounds
    const viewportStage = document.getElementById('viewport-stage');
    if (viewportStage && typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => {
        scheduleViewportBoundsSync();
      });
      ro.observe(viewportStage);
    }
    window.addEventListener('resize', () => scheduleViewportBoundsSync());

    // Language selector
    document.getElementById('language')?.addEventListener('change', (ev) => {
      setLocale(ev.target.value);
    });

    // Settings form dirty tracking & submit
    const settingsForm = document.getElementById('settings-form');
    settingsForm?.addEventListener('input', () => {
      settingsDirty = true;
    });
    settingsForm?.addEventListener('change', () => {
      settingsDirty = true;
    });
    settingsForm?.addEventListener('submit', saveSettingsForm);

    // Route Scout partner selection and route accessibility filter
    document.getElementById('scout-pokemon-select')?.addEventListener('change', (ev) => {
      scoutUi.pokemonId = ev.target.value;
      scoutUi.visibleRows = ROWS_PER_PAGE;
      scheduleScoutRefresh(true);
    });

    document.getElementById('scout-accessible-only')?.addEventListener('change', (ev) => {
      scoutUi.unlockedOnly = Boolean(ev.target.checked);
      scoutUi.visibleRows = ROWS_PER_PAGE;
      persistScoutPrefs();
      scheduleScoutRefresh(true);
    });

    // Delegated click handler across client controls
    document.addEventListener('click', async (event) => {
      const btn = event.target.closest('button');
      if (!btn || btn.disabled) return;

      // Navigation tabs & Open Tab buttons
      if (btn.dataset.view) {
        await switchView(btn.dataset.view);
        return;
      }

      // Dashboard & Stage slot actions
      if (btn.dataset.slotAction && btn.dataset.slotId) {
        await performSlotAction(btn.dataset.slotId, btn.dataset.slotAction);
        return;
      }

      // Open Route Scout for a specific account
      if (btn.dataset.openScout) {
        toggleScoutDrawer(true, btn.dataset.openScout);
        return;
      }

      // Open partition or data folder
      if (btn.dataset.openPath) {
        try {
          await client.openPath(btn.dataset.openPath);
          showToast(t('toast.folderOpened'));
        } catch (err) {
          showToast(err?.message || t('error.requestFailed'), true);
        }
        return;
      }

      // Grid sub-bar slot focus
      if (btn.dataset.gridFocus) {
        gridFocusedSlot = btn.dataset.gridFocus;
        renderTopbar();
        renderStageAndPanels();
        if (scoutUi.open && !scoutUi.pinned && scoutUi.slotId !== gridFocusedSlot) {
          scoutUi.slotId = gridFocusedSlot;
          scoutUi.pokemonId = '';
          scoutUi.visibleRows = ROWS_PER_PAGE;
          scoutUi.result = null;
          renderScoutHeaderAndControls();
          scheduleScoutRefresh(true);
        }
        return;
      }

      // Route Scout account tabs
      if (btn.dataset.scoutSlot) {
        if (scoutUi.slotId !== btn.dataset.scoutSlot) {
          scoutUi.slotId = btn.dataset.scoutSlot;
          scoutUi.pokemonId = '';
          scoutUi.visibleRows = ROWS_PER_PAGE;
          scoutUi.result = null;
          renderScoutHeaderAndControls();
          scheduleScoutRefresh(true);
        }
        return;
      }

      // Route Scout ranking mode
      if (btn.dataset.scoutMode) {
        const nextMode = btn.dataset.scoutMode;
        if (scoutUi.mode !== nextMode) {
          scoutUi.mode = nextMode;
          scoutUi.visibleRows = ROWS_PER_PAGE;
          persistScoutPrefs();
          renderScoutHeaderAndControls();
          scheduleScoutRefresh(true);
        }
        return;
      }

      // Route Scout region filter
      if (btn.dataset.scoutRegion !== undefined) {
        const nextRegion = btn.dataset.scoutRegion;
        if (scoutUi.region !== nextRegion) {
          scoutUi.region = nextRegion;
          scoutUi.visibleRows = ROWS_PER_PAGE;
          persistScoutPrefs();
          renderScoutHeaderAndControls();
          scheduleScoutRefresh(true);
        }
        return;
      }

      // Specific button IDs
      switch (btn.id) {
        case 'toggle-scout-drawer':
          toggleScoutDrawer();
          break;
        case 'scout-close':
          toggleScoutDrawer(false);
          break;
        case 'scout-expand':
          scoutUi.wide = !scoutUi.wide;
          persistScoutPrefs();
          renderScoutHeaderAndControls();
          scheduleViewportBoundsSync(true);
          break;
        case 'scout-pin-slot':
          scoutUi.pinned = !scoutUi.pinned;
          renderScoutHeaderAndControls();
          break;
        case 'scout-refresh':
        case 'scout-retry-btn':
          scheduleScoutRefresh(true);
          break;
        case 'scout-show-more':
          scoutUi.visibleRows += ROWS_PER_PAGE;
          renderScoutResults();
          break;
        case 'quick-reload': {
          const slotId = currentQuickTargetSlot();
          if (slotId) await performSlotAction(slotId, 'reload');
          break;
        }
        case 'quick-mute': {
          const slotId = currentQuickTargetSlot();
          if (slotId) await performSlotAction(slotId, 'toggle-mute');
          break;
        }
        case 'quick-hibernate': {
          const slotId = currentQuickTargetSlot();
          if (slotId) {
            const st = appState?.slots?.[slotId]?.status || 'hibernated';
            await performSlotAction(slotId, st === 'hibernated' ? 'start' : 'hibernate');
          }
          break;
        }
        case 'start-all-btn':
        case 'grid-start-all':
          try {
            const nextState = await client.startAllSlots();
            applyIncomingState(nextState);
            scheduleViewportBoundsSync(true);
            showToast(t('toast.startedAll'));
          } catch (err) {
            showToast(err?.message || t('error.requestFailed'), true);
          }
          break;
        case 'hibernate-farms-btn':
        case 'grid-hibernate-farms':
          try {
            const nextState = await client.hibernateFarmSlots();
            applyIncomingState(nextState);
            scheduleViewportBoundsSync(true);
            showToast(t('toast.hibernatedFarms'));
          } catch (err) {
            showToast(err?.message || t('error.requestFailed'), true);
          }
          break;
        case 'open-data-folder':
          try {
            await client.openPath('data');
            showToast(t('toast.folderOpened'));
          } catch (err) {
            showToast(err?.message || t('error.requestFailed'), true);
          }
          break;
        case 'reset-settings':
          await openModalDialog(resetDialog);
          break;
        case 'cancel-reset-btn':
          closeModalDialog(resetDialog);
          break;
        case 'confirm-reset-btn':
          await confirmResetSettings();
          break;
        case 'open-about':
          await openModalDialog(aboutDialog);
          break;
        case 'close-about':
          closeModalDialog(aboutDialog);
          break;
        default:
          break;
      }
    });
  }

  // ---- Initialization -----------------------------------------------------------------------
  async function init() {
    wireEvents();

    try {
      const idxRes = await fetch('locales/index.json', { cache: 'no-cache' });
      if (idxRes.ok) {
        availableLocales = await idxRes.json();
      }
    } catch {
      // Keep default availableLocales map
    }

    const langSelect = document.getElementById('language');
    if (langSelect) {
      langSelect.innerHTML = Object.entries(availableLocales)
        .map(([code, label]) => `<option value="${escapeHtml(code)}">${escapeHtml(label)}</option>`)
        .join('');
    }

    try {
      const enRes = await fetch('locales/en.json', { cache: 'no-cache' });
      if (enRes.ok) {
        englishMessages = await enRes.json();
      }
    } catch {
      englishMessages = {};
    }

    let preferred = 'en';
    try {
      const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
      if (saved && Object.prototype.hasOwnProperty.call(availableLocales, saved)) {
        preferred = saved;
      }
    } catch {
      // Default to English
    }
    await setLocale(preferred);

    client.onStateChanged?.((nextState) => {
      applyIncomingState(nextState);
    });

    try {
      const initialState = await client.getState();
      applyIncomingState(initialState);
      scheduleViewportBoundsSync(true);
    } catch (err) {
      showToast(err?.message || t('error.requestFailed'), true);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
