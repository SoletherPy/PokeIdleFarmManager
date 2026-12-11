'use strict';

const POKEIDLE_ASSET_ORIGIN = 'https://pokeidle.io';
const POKEIDLE_ASSET_PATH = '/assets/asset-packs/';
const SPRITE_ICON_CANVAS_SIZE = 64;

function resolvePokemonSpriteAssetUrl(assetPath) {
  if (typeof assetPath !== 'string' || !assetPath.trim()) {
    throw new TypeError('Invalid Pokemon sprite asset path');
  }
  const normalizedPath = assetPath.replace(/^\/assets-packs(?=\/|$)/, '/assets/asset-packs');
  const url = new URL(normalizedPath, `${POKEIDLE_ASSET_ORIGIN}/`);
  if (url.origin !== POKEIDLE_ASSET_ORIGIN || !url.pathname.startsWith(POKEIDLE_ASSET_PATH)) {
    throw new Error('Pokemon sprite asset URL is outside the official asset pack');
  }
  return url.href;
}

function createPokemonSpriteFrame(outfits, manifest, looktype) {
  const entry = outfits?.[String(looktype)];
  if (!entry || !manifest?.categories || !manifest?.assets) return null;

  const category = Object.values(manifest.categories).find((value) => Array.isArray(value?.pages));
  if (!category) return null;

  const framesByDirection = {};
  for (const [assetName, asset] of Object.entries(manifest.assets)) {
    const stem = assetName.split('/').pop().replace(/\.png$/i, '');
    const isMask = stem.endsWith('_template');
    const parts = (isMask ? stem.slice(0, -'_template'.length) : stem).split('_').map(Number);
    if (isMask || parts.length < 4 || !parts.every(Number.isFinite)) continue;

    const frame = asset.frames?.[0];
    if (
      !frame ||
      !Number.isFinite(frame.x) ||
      !Number.isFinite(frame.y) ||
      !Number.isFinite(frame.w) ||
      !Number.isFinite(frame.h) ||
      frame.w <= 0 ||
      frame.h <= 0
    ) {
      continue;
    }

    const frameNumber = parts[0];
    const direction = parts[3];
    if (frameNumber < 1 || direction < 1) continue;
    (framesByDirection[direction] ??= [])[frameNumber - 1] = {
      page: Number.isInteger(frame.page) ? frame.page : 0,
      x: frame.x,
      y: frame.y,
      width: frame.w,
      height: frame.h,
    };
  }

  for (const direction of Object.keys(framesByDirection)) {
    framesByDirection[direction] = framesByDirection[direction].filter(Boolean);
  }
  const frames = framesByDirection[3]?.length
    ? framesByDirection[3]
    : Object.keys(framesByDirection).sort((a, b) => Number(a) - Number(b))
      .map((direction) => framesByDirection[direction])
      .find((directionFrames) => directionFrames.length);
  const frame = frames?.[0];
  const page = frame && category.pages[frame.page];
  if (!page?.image) return null;
  const scale = Math.min(
    SPRITE_ICON_CANVAS_SIZE / frame.width,
    SPRITE_ICON_CANVAS_SIZE / frame.height,
    1,
  );
  const renderedWidth = Math.max(1, Math.round(frame.width * scale));
  const renderedHeight = Math.max(1, Math.round(frame.height * scale));

  return {
    imageUrl: resolvePokemonSpriteAssetUrl(page.image),
    x: frame.x,
    y: frame.y,
    width: frame.width,
    height: frame.height,
    frameScale: scale,
    canvasWidth: SPRITE_ICON_CANVAS_SIZE,
    canvasHeight: SPRITE_ICON_CANVAS_SIZE,
    canvasX: (SPRITE_ICON_CANVAS_SIZE - renderedWidth) >> 1,
    canvasY: SPRITE_ICON_CANVAS_SIZE - renderedHeight - 2,
  };
}

module.exports = {
  createPokemonSpriteFrame,
  resolvePokemonSpriteAssetUrl,
};
