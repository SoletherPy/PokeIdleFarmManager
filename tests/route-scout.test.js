'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createFieldTelemetry,
  evaluateBountyBoard,
  evaluateRoutes,
  resolveCycleDateKey,
} = require('../electron/scout');

function createRouteFixture() {
  const speciesCatalog = new Map([
    [6, {
      pokeId: 6,
      name: 'Charizard',
      type1: 'FIRE',
      type2: 'FLYING',
      baseHp: 78,
      baseAtk: 84,
      baseDef: 78,
      baseSpAtk: 109,
      baseSpDef: 85,
      baseSpeed: 100,
      catchTier: 100,
      attacks: [
        { name: 'Flamethrower', type: 'FIRE', category: 'SPECIAL', power: 90, cooldownMs: 12000, learnLevel: 1 },
      ],
    }],
    [3, {
      pokeId: 3,
      name: 'Venusaur',
      type1: 'GRASS',
      type2: 'POISON',
      baseHp: 80,
      baseAtk: 82,
      baseDef: 83,
      baseSpAtk: 100,
      baseSpDef: 100,
      baseSpeed: 80,
      catchTier: 100,
      attacks: [
        { name: 'Vine Whip', type: 'GRASS', category: 'PHYSICAL', power: 45, cooldownMs: 10000, learnLevel: 1 },
      ],
    }],
  ]);
  const zone = {
    slug: 'viridian_grove',
    name: 'Viridian Grove',
    area: 'kanto',
    level: 80,
    spawns: [{ pokeId: 3, weight: 10 }],
  };
  const partner = {
    id: 'charizard-1',
    speciesId: 6,
    name: 'Charizard',
    level: 150,
    types: ['FIRE', 'FLYING'],
    stats: { hp: 450, atk: 500, def: 420, spAtk: 820, spDef: 440, speed: 480 },
    ivs: { hp: 32, atk: 32, def: 32, spAtk: 32, spDef: 32, speed: 32 },
  };
  const timestamp = Date.now();
  const player = {
    level: 150,
    automation: {
      bounties: {
        dateKey: resolveCycleDateKey(timestamp),
        slots: [{ candidateIds: [3], activeSpeciesId: 3, category: 'damage', stars: 4 }, null],
      },
    },
  };
  const context = {
    speciesCatalog,
    zones: [zone],
    worldRules: {
      typeChart: { FIRE: { GRASS: 2 }, GRASS: { FIRE: 0.5 } },
      wildHpMultiplier: 5,
      wildDamageMultiplier: 1.8,
    },
    player,
    timestamp,
  };
  return { context, partner, timestamp };
}

test('Route Scout ranks accessible zones and returns combat and reward metrics', () => {
  const { context, partner } = createRouteFixture();
  const report = evaluateRoutes(partner, context);

  assert.equal(report.routes.length, 1);
  assert.equal(report.routes[0].title, 'Viridian Grove');
  assert.equal(report.routes[0].accessible, true);
  assert.equal(report.routes[0].defeatable, true);
  assert.ok(report.routes[0].partnerXpPerHour > 0);
  assert.ok(report.routes[0].coinsPerHour > 0);
  assert.ok(report.routes[0].clearsPerHour > 0);
});

test('Bounty Board evaluates candidate targets against the standard route benchmark', () => {
  const { context, partner, timestamp } = createRouteFixture();
  const board = evaluateBountyBoard(partner, context, { timestamp });

  assert.equal(board.unlockedSlotCount, 1);
  assert.equal(board.slots.length, 2);
  assert.equal(board.slots[0].hasRoll, true);
  assert.equal(board.slots[0].candidates[0].name, 'Venusaur');
  assert.equal(board.slots[0].candidates[0].isSelected, true);
  assert.ok(board.slots[0].candidates[0].score > 0);
  assert.equal(board.slots[1].isLocked, true);
});

test('field telemetry restores sanitized zone layouts, waves, and measured pace', () => {
  const telemetry = createFieldTelemetry({
    zones: {
      viridian_grove: {
        layout: 'forest-map',
        wave: { count: 5, observedCount: 6, extraSpawns: 1 },
        pace: { 'charizard-1': { clears: 10, seconds: 3600 } },
      },
    },
  });

  assert.equal(telemetry.getZoneLayout('viridian_grove').layout, 'forest-map');
  assert.equal(telemetry.getZoneWaveCount('viridian_grove').count, 5);
  assert.equal(telemetry.getObservedClearsPerHour('viridian_grove', 'charizard-1'), 10);
  assert.equal(telemetry.toJSON().zones.viridian_grove.wave.extraSpawns, 1);
});
