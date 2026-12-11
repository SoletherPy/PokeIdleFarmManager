'use strict';

function isAtPokemonCenter(player) {
  return Boolean(player?.noCentro && !player?.casa?.dentro);
}

function getTeamHealth(player) {
  if (!Array.isArray(player?.pokemons)) return null;
  let healthy = false;
  let incomplete = false;
  for (const pokemon of player.pokemons) {
    if (pokemon?.slot == null) continue;
    const hp = Number(pokemon.hp);
    const maxHp = Number(pokemon.maxHp);
    if (pokemon.hp == null || !Number.isFinite(hp) || !Number.isFinite(maxHp) || maxHp <= 0) {
      incomplete = true;
      continue;
    }
    if (hp < maxHp) return 'injured';
    healthy = true;
  }
  return healthy && !incomplete ? 'full' : null;
}

function teamNeedsHealing(player) {
  return getTeamHealth(player) === 'injured';
}

function isTeamWipeEvent(event) {
  const type = event?.k ?? event?.t;
  return (type === 'centro' && event.motivo === 'morte') ||
    (type === 'joy' && event.fala === 'nocaute');
}

function isHealConfirmationEvent(event) {
  const type = event?.k ?? event?.t;
  return type === 'curado' ||
    (type === 'joy' && (event.fala === 'curou' || event.fala === 'jaCurado'));
}

module.exports = {
  isAtPokemonCenter,
  getTeamHealth,
  teamNeedsHealing,
  isTeamWipeEvent,
  isHealConfirmationEvent,
};
