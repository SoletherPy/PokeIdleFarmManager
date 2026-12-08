'use strict';

const { ACCOUNT_IDS } = require('./config-store');

function normalizeRect(rect) {
  if (!rect || typeof rect !== 'object') return null;
  const x = Math.round(Number(rect.x) || 0);
  const y = Math.round(Number(rect.y) || 0);
  const width = Math.max(0, Math.round(Number(rect.width) || 0));
  const height = Math.max(0, Math.round(Number(rect.height) || 0));
  if (width < 20 || height < 20) return null;
  return { x, y, width, height };
}

function computeViewLayout({ viewMode, stageBounds, overlayOpen = false, runningSlots = [], gap = 4 }) {
  const hiddenLayout = Object.fromEntries(
    ACCOUNT_IDS.map((id) => [id, { visible: false, bounds: null }]),
  );

  if (overlayOpen) return hiddenLayout;
  const stage = normalizeRect(stageBounds);
  if (!stage) return hiddenLayout;

  const activeSet = runningSlots instanceof Set ? runningSlots : new Set(runningSlots);

  if (ACCOUNT_IDS.includes(viewMode)) {
    if (!activeSet.has(viewMode)) return hiddenLayout;
    return {
      ...hiddenLayout,
      [viewMode]: {
        visible: true,
        bounds: stage,
      },
    };
  }

  if (viewMode === 'grid') {
    const safeGap = Math.max(0, Math.min(24, Math.round(Number(gap) || 0)));
    const col1 = Math.max(1, Math.floor((stage.width - safeGap) / 2));
    const col2 = Math.max(1, stage.width - safeGap - col1);
    const row1 = Math.max(1, Math.floor((stage.height - safeGap) / 2));
    const row2 = Math.max(1, stage.height - safeGap - row1);

    const quadrants = {
      main: { x: stage.x, y: stage.y, width: col1, height: row1 },
      'farm-1': { x: stage.x + col1 + safeGap, y: stage.y, width: col2, height: row1 },
      'farm-2': { x: stage.x, y: stage.y + row1 + safeGap, width: col1, height: row2 },
      'farm-3': { x: stage.x + col1 + safeGap, y: stage.y + row1 + safeGap, width: col2, height: row2 },
    };

    const result = { ...hiddenLayout };
    for (const slotId of ACCOUNT_IDS) {
      if (activeSet.has(slotId)) {
        result[slotId] = {
          visible: true,
          bounds: quadrants[slotId],
        };
      }
    }
    return result;
  }

  return hiddenLayout;
}

module.exports = {
  normalizeRect,
  computeViewLayout,
};
