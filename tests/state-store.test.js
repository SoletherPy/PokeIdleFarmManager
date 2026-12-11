'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createPlayerStateStore } = require('../electron/scout/state-store');

test('player state store preserves the party array until its membership or a member changes', () => {
  const store = createPlayerStateStore();
  const firstPokemon = { id: 1, level: 10 };
  const secondPokemon = { id: 2, level: 8 };
  const initial = store({
    full: true,
    level: 20,
    pokemons: [firstPokemon, secondPokemon],
  });

  const scalarUpdate = store({ level: 21 });
  assert.strictEqual(scalarUpdate.pokemons, initial.pokemons);

  const memberUpdate = store({ updatedPokemons: [{ id: 2, level: 9 }] });
  assert.notStrictEqual(memberUpdate.pokemons, scalarUpdate.pokemons);
  assert.equal(memberUpdate.pokemons[1].level, 9);

  const removal = store({ removedPokemonIds: [1] });
  assert.notStrictEqual(removal.pokemons, memberUpdate.pokemons);
  assert.deepEqual(removal.pokemons.map((pokemon) => pokemon.id), [2]);
});
