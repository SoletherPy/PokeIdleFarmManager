'use strict';

const ELEMENT_TYPES = Object.freeze([
  'NORMAL',
  'FIRE',
  'WATER',
  'GRASS',
  'ELECTRIC',
  'ICE',
  'FIGHTING',
  'POISON',
  'GROUND',
  'FLYING',
  'PSYCHIC',
  'BUG',
  'ROCK',
  'GHOST',
  'DRAGON',
  'DARK',
  'STEEL',
  'FAIRY',
]);

const REGION_CATALOG = Object.freeze([
  Object.freeze({ id: 'kanto', label: 'Kanto', area: 'kanto', generation: 'kanto' }),
  Object.freeze({ id: 'outland', label: 'Outland', area: 'outland', generation: null }),
  Object.freeze({ id: 'johto', label: 'Johto', area: 'kanto', generation: 'johto' }),
  Object.freeze({ id: 'hoenn', label: 'Hoenn', area: 'orre', generation: 'hoenn' }),
  Object.freeze({ id: 'sinnoh', label: 'Sinnoh', area: 'orre', generation: 'sinnoh' }),
  Object.freeze({ id: 'unova', label: 'Unova', area: 'orre', generation: 'unova' }),
  Object.freeze({ id: 'kalos', label: 'Kalos', area: 'orre', generation: 'kalos' }),
  Object.freeze({ id: 'alola', label: 'Alola', area: 'orre', generation: 'alola' }),
  Object.freeze({ id: 'galar', label: 'Galar', area: 'orre', generation: 'galar' }),
  Object.freeze({ id: 'paldea', label: 'Paldea', area: 'orre', generation: 'paldea' }),
]);

const NATIONAL_DEX_GENERATIONS = Object.freeze([
  Object.freeze([151, 'kanto']),
  Object.freeze([251, 'johto']),
  Object.freeze([386, 'hoenn']),
  Object.freeze([493, 'sinnoh']),
  Object.freeze([649, 'unova']),
  Object.freeze([721, 'kalos']),
  Object.freeze([809, 'alola']),
  Object.freeze([905, 'galar']),
  Object.freeze([1025, 'paldea']),
]);

const SAME_TYPE_MATCHUPS = Object.freeze({
  FIRE: 0.5,
  WATER: 0.5,
  ELECTRIC: 0.5,
  GRASS: 0.5,
  ICE: 0.5,
  POISON: 0.5,
  PSYCHIC: 0.5,
  DARK: 0.5,
  STEEL: 0.5,
  GHOST: 2,
  DRAGON: 2,
});

const BATTLE_CONSTANTS = Object.freeze({
  averageDamageRoll: 0.925,
  stabBonus: 1.5,
  partnerGlobalGapMs: 900,
  wildAttackIntervalSec: 1.4,
  basicStrikePower: 30,
  basicStrikeCooldownMs: 2000,
  minFlatCooldownMs: 400,
  flatReductionPerSpeedIvMs: 10,
  combatHpScale: 12,
  minCombatHp: 24,
  averageWildIv: 16,
  minimumMovePower: 15,
  defeatedCaptureBonus: 1.4,
});

const PACING_MODEL = Object.freeze({
  layoutVariance: 0.09,
  baselineSecondsPerClear: 3.41,
  trainerSecondsPerTile: 0.51,
  faintReturnTiles: 20.6,
  faintRecoverySec: 3,
  wildHpSamples: 32,
  maxStrikesPerDefeat: 4000,
  travelFractionOfLayout: 0.83,
  minimumTravelSec: 1.41,
  travelDecayTauSec: 2.8,
  aoeTargetsPerHit: 2,
  aoeTargetBounds: Object.freeze([1.5, 3]),
  defaultStationaryShare: 0.493,
  defaultWaveCount: 12,
  extraSpawnTurnSec: 0.5,
});

const GYM_RANK_BONUS_PCT = Object.freeze({
  1: 25,
  2: 10,
  3: 5,
});

const BIKE_TIER_ALIASES = Object.freeze({
  common: 'common',
  comum: 'common',
  uncommon: 'uncommon',
  incomum: 'uncommon',
  rare: 'rare',
  rara: 'rare',
  mythic: 'mythic',
  mitica: 'mythic',
  legendary: 'legendary',
  lendaria: 'legendary',
});

const BIKE_TIER_SPEEDS = Object.freeze({
  common: 1,
  uncommon: 1.2,
  rare: 1.6,
  mythic: 2,
  legendary: 2.5,
});

const BIKE_TIER_LABELS = Object.freeze({
  common: 'Common',
  uncommon: 'Uncommon',
  rare: 'Rare',
  mythic: 'Mythic',
  legendary: 'Legendary',
});

const BOUNTY_CATEGORIES = Object.freeze([
  'damage',
  'defense',
  'capture',
  'spawn',
]);

const BOUNTY_CATEGORY_ALIASES = Object.freeze({
  damage: 'damage',
  dano: 'damage',
  defense: 'defense',
  defesa: 'defense',
  capture: 'capture',
  captura: 'capture',
  spawn: 'spawn',
});

const BOUNTY_STAR_TABLES = Object.freeze({
  damage: Object.freeze([10, 20, 30, 40, 50]),
  defense: Object.freeze([10, 20, 30, 40, 50]),
  capture: Object.freeze([2, 4, 6, 8, 10]),
  spawn: Object.freeze([1, 2, 3, 4, 5]),
});

const MAX_EXTRA_SPAWNS = 5;

const BESTIARY_TIERS = Object.freeze([
  Object.freeze({ defeats: 25_000, basisPoints: 5 }),
  Object.freeze({ defeats: 50_000, basisPoints: 15 }),
  Object.freeze({ defeats: 100_000, basisPoints: 50 }),
]);

const EGG_SHARD_DROP_TABLE = Object.freeze({
  minLevel: 5000,
  shardsPerEgg: 10,
  hatchHours: 48,
  baseRate: 1 / 150_000,
  stepGrowth: 0.04,
  levelThresholds: Object.freeze([
    5000, 5400, 5900, 6400, 6950, 8000, 8600, 10000,
    11250, 12750, 14350, 16000, 20000, 21200, 25000, 26150,
    27500, 28950, 30450, 35150, 40000, 42800, 46150, 49650,
    53350, 64950, 75000, 84650, 95950, 108000, 120550, 160300,
  ]),
});

const CAPTURE_BRACKET_DIVISORS = Object.freeze({
  20: 2.8669,
  40: 3.5745,
  100: 4.4681,
});

const SPECIAL_RARITY_DEX_IDS = new Set([
  144, 145, 146, 150, 151,
  243, 244, 245, 249, 250, 251,
  377, 378, 379, 380, 381, 382, 383, 384, 385, 386,
  480, 481, 482, 483, 484, 485, 486, 487, 488, 489, 490, 491, 492, 493, 494,
  638, 639, 640, 641, 642, 643, 644, 645, 646, 647, 648, 649,
  716, 717, 718, 719, 720, 721,
  772, 773, 785, 786, 787, 788, 789, 790, 791, 792,
  793, 794, 795, 796, 797, 798, 799, 800, 801, 802,
  803, 804, 805, 806, 807, 808, 809,
  888, 889, 890, 891, 892, 893, 894, 895, 896, 897, 898, 905,
  1001, 1002, 1003, 1004, 1007, 1008, 1009, 1010,
  1014, 1015, 1016, 1017, 1020, 1021, 1022, 1023, 1024, 1025,
]);

const EXPERIENCE_SOURCE_LABELS = Object.freeze({
  vip: 'VIP',
  boostXp: 'XP Boost',
  boostPokexp: 'Partner XP Boost',
  guildBoost: 'Guild Boost',
  guild: 'Guild Rank',
  twitch: 'Twitch',
  kick: 'Kick',
  catchUp: 'Catch-up Boost',
  atrasados: 'Catch-up Boost',
  sacrifice: 'Sacrifice',
  sacrificio: 'Sacrifice',
  shinySacrifice: 'Shiny Sacrifice',
  sacrificioShiny: 'Shiny Sacrifice',
  event: 'Event',
  evento: 'Event',
  raid: 'Gigantamax Raid',
  other: 'Extra Bonus',
  outros: 'Extra Bonus',
});

const COIN_CURVE_EXPONENT = Math.log(6000 / 36) / Math.log(5000);
const COIN_CURVE = Object.freeze({
  exponent: COIN_CURVE_EXPONENT,
  capLevel: 25_000,
  capBaseCoins: Math.round(36 * (25_000 ** COIN_CURVE_EXPONENT)),
  highLevelExponent: 0.30,
  lootMultiplier: 1.15,
});

const CYCLE_TIME_SHIFT_MS = 3 * 3600_000 - 6 * 3600_000;

const RANKING_METRICS = Object.freeze({
  xp: 'partnerXpPerHour',
  gold: 'coinsPerHour',
  shiny: 'shiniesPerHour',
  shards: 'shardsPerHour',
});

const BASE_STAT_FIELDS = Object.freeze({
  hp: 'baseHp',
  atk: 'baseAtk',
  def: 'baseDef',
  spAtk: 'baseSpAtk',
  spDef: 'baseSpDef',
  speed: 'baseSpeed',
});

module.exports = {
  ELEMENT_TYPES,
  REGION_CATALOG,
  NATIONAL_DEX_GENERATIONS,
  SAME_TYPE_MATCHUPS,
  BATTLE_CONSTANTS,
  PACING_MODEL,
  GYM_RANK_BONUS_PCT,
  BIKE_TIER_ALIASES,
  BIKE_TIER_SPEEDS,
  BIKE_TIER_LABELS,
  BOUNTY_CATEGORIES,
  BOUNTY_CATEGORY_ALIASES,
  BOUNTY_STAR_TABLES,
  MAX_EXTRA_SPAWNS,
  BESTIARY_TIERS,
  EGG_SHARD_DROP_TABLE,
  CAPTURE_BRACKET_DIVISORS,
  SPECIAL_RARITY_DEX_IDS,
  EXPERIENCE_SOURCE_LABELS,
  COIN_CURVE,
  CYCLE_TIME_SHIFT_MS,
  RANKING_METRICS,
  BASE_STAT_FIELDS,
};
