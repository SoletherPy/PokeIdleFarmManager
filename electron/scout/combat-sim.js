'use strict';

const {
  SAME_TYPE_MATCHUPS,
  BATTLE_CONSTANTS,
  PACING_MODEL,
  BASE_STAT_FIELDS,
} = require('./constants');
const { extractSpeciesTypes } = require('./state-store');

function computeRawTypeMultiplier(attackType, defenderTypeA, defenderTypeB, typeChart) {
  if (!attackType || !defenderTypeA) {
    return 1;
  }

  const attackerKey = String(attackType).toUpperCase();
  const chartRow = typeChart?.[attackerKey] ?? {};
  const uniqueDefenders = [];

  for (const rawDef of [defenderTypeA, defenderTypeB]) {
    if (!rawDef) {
      continue;
    }
    const defKey = String(rawDef).toUpperCase();
    if (!uniqueDefenders.includes(defKey)) {
      uniqueDefenders.push(defKey);
    }
  }

  let multiplier = 1;
  for (const defKey of uniqueDefenders) {
    if (attackerKey === defKey) {
      multiplier *= SAME_TYPE_MATCHUPS[attackerKey] ?? 1;
    } else {
      multiplier *= chartRow[defKey] ?? 1;
    }
  }
  return multiplier;
}

function amplifyWildTypeMultiplier(multiplier, amplification = 1.5) {
  if (multiplier === 0 || multiplier === 1) {
    return multiplier;
  }
  return multiplier > 1
    ? 1 + (multiplier - 1) * amplification
    : multiplier / amplification;
}

function createTypeMatchupLookup(worldRules) {
  const typeChart = worldRules?.typeChart ?? worldRules?.tabelaTipos ?? {};
  const amplification = worldRules?.zoneTypeAmplification
    ?? worldRules?.huntAmplification
    ?? worldRules?.ampliacaoHunt
    ?? 1.5;

  const memo = new Map();
  return (attackType, defenderTypeA, defenderTypeB) => {
    const cacheKey = `${attackType}|${defenderTypeA ?? ''}|${defenderTypeB ?? ''}`;
    let resolved = memo.get(cacheKey);
    if (resolved === undefined) {
      const raw = computeRawTypeMultiplier(attackType, defenderTypeA, defenderTypeB ?? null, typeChart);
      resolved = amplifyWildTypeMultiplier(raw, amplification);
      memo.set(cacheKey, resolved);
    }
    return resolved;
  };
}

function clampMovePower(rawPower) {
  const numeric = Number(rawPower);
  return Number.isFinite(numeric) && numeric > BATTLE_CONSTANTS.minimumMovePower
    ? numeric
    : BATTLE_CONSTANTS.minimumMovePower;
}

function deriveCooldownFromPowerMs(rawPower) {
  const power = clampMovePower(rawPower);
  const seconds = power <= 100
    ? 10 + ((power - 15) * 20) / 85
    : 30 + ((power - 100) * 30) / 500;
  return Math.round(seconds * 10) * 100;
}

function computeMaxSpeedDiscountPct(baseSpeed) {
  const speed = Math.max(0, Number(baseSpeed) || 0);
  const rawPct = speed <= 120
    ? speed / 20
    : 6 + (speed - 120) / 40;
  return Math.min(7, rawPct);
}

function normalizeSpeedIv(rawIv) {
  return Math.min(32, Math.max(1, Math.round(Number(rawIv) || 1)));
}

function applySpeedDiscountToCooldown(baseCooldownMs, baseSpeed, speedIv) {
  const cooldown = Math.max(0, Number(baseCooldownMs) || 0);
  if (cooldown <= 0) {
    return cooldown;
  }
  const discountPct = computeMaxSpeedDiscountPct(baseSpeed) * (normalizeSpeedIv(speedIv) / 32);
  return Math.round(cooldown * (1 - discountPct / 100));
}

function applySpeedIvFlatReduction(intervalMs, speedIv) {
  const reduced = intervalMs - normalizeSpeedIv(speedIv) * BATTLE_CONSTANTS.flatReductionPerSpeedIvMs;
  return Math.max(BATTLE_CONSTANTS.minFlatCooldownMs, reduced);
}

function buildPartnerMoveSet(partner, species) {
  const partnerLevel = partner?.level ?? 1;
  const speedIv = partner?.ivs?.speed;

  return (species?.attacks ?? [])
    .filter((move) => (move.learnLevel ?? 1) <= partnerLevel)
    .map((move) => {
      const baseCd = Number(move.cooldownMs) > 0
        ? Number(move.cooldownMs)
        : deriveCooldownFromPowerMs(move.power);

      return {
        ...move,
        type: move.type ? String(move.type).toUpperCase() : 'NORMAL',
        cooldownMs: applySpeedDiscountToCooldown(baseCd, species.baseSpeed, speedIv),
      };
    });
}

function calculateHitDamage(level, movePower, attackStat, defenseStat, hasStab, effectiveness) {
  const core = (((2 * level) / 5 + 2) * movePower * Math.max(1, attackStat) / Math.max(1, defenseStat)) / 50 + 2;
  const stabFactor = hasStab ? BATTLE_CONSTANTS.stabBonus : 1;
  return core * stabFactor * effectiveness * BATTLE_CONSTANTS.averageDamageRoll;
}

function computeWildBaseStats(species, zoneLevel, ivValue = BATTLE_CONSTANTS.averageWildIv) {
  const computed = {};
  for (const [statKey, speciesField] of Object.entries(BASE_STAT_FIELDS)) {
    computed[statKey] = (((species?.[speciesField] ?? 0) + 2 * ivValue) * zoneLevel) / 100;
  }
  return computed;
}

function sampleWildCombatHp(species, zoneLevel, wildHpMultiplier = 5) {
  const distribution = [];
  for (let sampleIdx = 0; sampleIdx < PACING_MODEL.wildHpSamples; sampleIdx += 1) {
    const iv = 1 + Math.floor((sampleIdx * 32) / PACING_MODEL.wildHpSamples + 0.5);
    const rawHp = (((species?.baseHp ?? 0) + 2 * iv) * zoneLevel) / 100;
    const combatHp = Math.max(
      BATTLE_CONSTANTS.minCombatHp,
      Math.round(rawHp * BATTLE_CONSTANTS.combatHpScale),
    ) * wildHpMultiplier;
    distribution.push(combatHp);
  }
  return distribution;
}

function pickBasicStrikeType(attackerTypes, matchupLookup, defenderTypes) {
  const primary = attackerTypes[0] || 'NORMAL';
  const secondary = attackerTypes[1];
  if (secondary && matchupLookup(primary, defenderTypes[0], defenderTypes[1]) === 0) {
    return secondary;
  }
  return primary;
}

function estimateIncomingWildThreat(species, zoneLevel, partner, matchupLookup, worldRules, modifierFactor) {
  const wildAttributes = computeWildBaseStats(species, zoneLevel);
  const partnerTypes = partner.types;
  const wildTypes = extractSpeciesTypes(species);
  const wildDamageScale = (
    worldRules?.wildDamageMultiplier ??
    worldRules?.multDanoSelvagem ??
    1.8
  ) * modifierFactor;

  const availableWildMoves = (species?.attacks ?? []).filter(
    (move) => (move.learnLevel ?? 1) <= zoneLevel,
  );

  const moveHits = availableWildMoves.map((move) => {
    const isPhysical = move.category !== 'SPECIAL';
    const moveType = move.type ? String(move.type).toUpperCase() : 'NORMAL';
    return calculateHitDamage(
      zoneLevel,
      clampMovePower(move.power),
      isPhysical ? wildAttributes.atk : wildAttributes.spAtk,
      isPhysical ? partner.stats.def : partner.stats.spDef,
      wildTypes.includes(moveType),
      matchupLookup(moveType, partnerTypes[0], partnerTypes[1]),
    );
  });

  const basicType = pickBasicStrikeType(wildTypes, matchupLookup, partnerTypes);
  const basicHit = calculateHitDamage(
    zoneLevel,
    BATTLE_CONSTANTS.basicStrikePower,
    wildAttributes.atk,
    partner.stats.def,
    true,
    matchupLookup(basicType, partnerTypes[0], partnerTypes[1]),
  );

  const weightedAverageHit = moveHits.length > 0
    ? (moveHits.reduce((sum, hit) => sum + hit, 0) / moveHits.length) * 0.92 + basicHit * 0.08
    : basicHit;

  return {
    incomingDps: (weightedAverageHit * wildDamageScale) / BATTLE_CONSTANTS.wildAttackIntervalSec,
    peakSingleHit: (Math.max(basicHit, ...moveHits) / BATTLE_CONSTANTS.averageDamageRoll) * wildDamageScale,
  };
}

function computeTravelSeconds(layoutSeconds, combatSeconds) {
  const maxShortening = Math.max(
    0,
    PACING_MODEL.travelFractionOfLayout * layoutSeconds - PACING_MODEL.minimumTravelSec,
  );
  return layoutSeconds - maxShortening * (1 - Math.exp(-combatSeconds / PACING_MODEL.travelDecayTauSec));
}

function simulateCombatSecondsPerDefeat(preparedMoves, basicStrike, globalGapSec, hpDistribution, travelSec) {
  const priorityIndices = preparedMoves
    .map((_, index) => index)
    .filter((index) => preparedMoves[index].damage > 0)
    .sort((left, right) => preparedMoves[right].damage - preparedMoves[left].damage);

  const moveReadyAt = preparedMoves.map(() => 0);
  let basicReadyAt = 0;
  let clockSec = 0;
  let totalCombatSec = 0;

  for (const targetHp of hpDistribution) {
    let accumulatedDamage = 0;
    const engagementStartSec = clockSec;
    let lastStrikeAtSec = clockSec;
    let strikeCount = 0;

    while (accumulatedDamage < targetHp) {
      strikeCount += 1;
      if (strikeCount > PACING_MODEL.maxStrikesPerDefeat) {
        return Infinity;
      }

      let readyMoveIdx = -1;
      for (const candidateIdx of priorityIndices) {
        if (moveReadyAt[candidateIdx] <= clockSec) {
          readyMoveIdx = candidateIdx;
          break;
        }
      }

      if (readyMoveIdx >= 0) {
        accumulatedDamage += preparedMoves[readyMoveIdx].damage;
        moveReadyAt[readyMoveIdx] = clockSec + preparedMoves[readyMoveIdx].cooldownSec;
        lastStrikeAtSec = clockSec;
        clockSec += globalGapSec;
      } else if (basicStrike.damage > 0 && basicReadyAt <= clockSec) {
        accumulatedDamage += basicStrike.damage;
        basicReadyAt = clockSec + basicStrike.cooldownSec;
        lastStrikeAtSec = clockSec;
        clockSec += globalGapSec;
      } else {
        let earliestReadySec = basicStrike.damage > 0 ? basicReadyAt : Infinity;
        for (const candidateIdx of priorityIndices) {
          if (moveReadyAt[candidateIdx] < earliestReadySec) {
            earliestReadySec = moveReadyAt[candidateIdx];
          }
        }
        if (!Number.isFinite(earliestReadySec)) {
          return Infinity;
        }
        clockSec = Math.max(clockSec, earliestReadySec);
      }
    }

    totalCombatSec += lastStrikeAtSec - engagementStartSec;
    clockSec = lastStrikeAtSec + travelSec;
  }

  return totalCombatSec / hpDistribution.length;
}

function blendExtraSpawnInterval(baseClearSec, extraSpawns, waveCount, combatSec, travelSec) {
  if (!(extraSpawns > 0) || !(waveCount > 0)) {
    return baseClearSec;
  }
  const marginalClearSec = Math.min(PACING_MODEL.extraSpawnTurnSec, travelSec) + combatSec;
  return (waveCount * baseClearSec + extraSpawns * marginalClearSec) / (waveCount + extraSpawns);
}

module.exports = {
  computeRawTypeMultiplier,
  amplifyWildTypeMultiplier,
  createTypeMatchupLookup,
  clampMovePower,
  deriveCooldownFromPowerMs,
  computeMaxSpeedDiscountPct,
  normalizeSpeedIv,
  applySpeedDiscountToCooldown,
  applySpeedIvFlatReduction,
  buildPartnerMoveSet,
  calculateHitDamage,
  computeWildBaseStats,
  sampleWildCombatHp,
  pickBasicStrikeType,
  estimateIncomingWildThreat,
  computeTravelSeconds,
  simulateCombatSecondsPerDefeat,
  blendExtraSpawnInterval,
};
