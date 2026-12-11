'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  isAtPokemonCenter,
  teamNeedsHealing,
  isTeamWipeEvent,
  isHealConfirmationEvent,
} = require('../electron/auto-heal');
const { firstTeamPokemon } = require('../electron/team');

test('Auto Heal follows the game’s Center state and ignores stale activity flags', () => {
  assert.equal(isAtPokemonCenter({ noCentro: true }), true);
  assert.equal(isAtPokemonCenter({ noCentro: true, casa: { dentro: 42 } }), false);
  assert.equal(isAtPokemonCenter({
    noCentro: true,
    boss: { arena: {} },
    mistico: { active: true },
    safari: { dentro: true },
  }), true);
  assert.equal(isAtPokemonCenter({ noCentro: false }), false);
});

test('Auto Heal detects injured team members but ignores healthy and boxed Pokemon', () => {
  assert.equal(teamNeedsHealing({
    pokemons: [
      { slot: 0, hp: 100, maxHp: 100 },
      { slot: null, hp: 0, maxHp: 100 },
    ],
  }), false);
  assert.equal(teamNeedsHealing({
    pokemons: [
      { slot: 0, hp: 0, maxHp: 100 },
    ],
  }), true);
  assert.equal(teamNeedsHealing({
    pokemons: [
      { slot: 0, hp: 40, maxHp: 100 },
    ],
  }), true);
});

test('Auto Heal selects the first occupied slot regardless of list order, level or active partner', () => {
  const player = {
    level: 40,
    activeId: 7,
    pokemons: [
      { id: 8, slot: 1, level: 42 },
      { id: 7, slot: 0, level: 20 },
      { id: 9, slot: null, level: 99 },
      { id: 10, slot: 2, level: 42 },
      { id: 11, slot: 3, level: 99 },
    ],
  };

  assert.equal(firstTeamPokemon(player).id, 7);
  assert.equal(firstTeamPokemon({
    ...player,
    pokemons: [...player.pokemons].reverse(),
  }).id, 7);
  assert.equal(firstTeamPokemon({
    pokemons: player.pokemons.filter((pokemon) => pokemon.slot !== 0),
  }).id, 8);
});

test('Auto Heal recognizes a wipe and distinguishes it from other Center visits', () => {
  assert.equal(isTeamWipeEvent({ k: 'centro', motivo: 'morte' }), true);
  assert.equal(isTeamWipeEvent({ t: 'joy', fala: 'nocaute' }), true);
  assert.equal(isTeamWipeEvent({ k: 'centro', motivo: 'vitoria' }), false);
  assert.equal(isTeamWipeEvent({ k: 'joy', fala: 'ola' }), false);
});

test('Auto Heal accepts both successful nurse responses as heal confirmations', () => {
  assert.equal(isHealConfirmationEvent({ k: 'curado' }), true);
  assert.equal(isHealConfirmationEvent({ k: 'joy', fala: 'jaCurado' }), true);
  assert.equal(isHealConfirmationEvent({ k: 'joy', fala: 'curou' }), true);
  assert.equal(isHealConfirmationEvent({ k: 'joy', fala: 'nocaute' }), false);
  assert.equal(isHealConfirmationEvent({ k: 'aviso', msg: 'centro.joyJaCurado1' }), false);
  assert.equal(isHealConfirmationEvent({ t: 'curado' }), true);
});
