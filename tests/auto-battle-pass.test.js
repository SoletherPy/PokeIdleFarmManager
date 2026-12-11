'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  getPassDay,
  getDailyPassState,
  getNextAutoBattlePassRedeemAction,
  createAutoBattlePassState,
  chooseAutoBattlePassRedeemAction,
  reportAutoBattlePassSendResult,
  reportAutoBattlePassCompletion,
} = require('../electron/auto-battle-pass');

const DAY_MS = 24 * 60 * 60 * 1000;
const PASS_OFFSET_MS = 3 * 60 * 60 * 1000;
const nowOnPassDay = (day) => day * DAY_MS + PASS_OFFSET_MS + 1000;

test('Auto Redeem Pass follows the official daily boundary and only claims the current free reward', () => {
  const now = nowOnPassDay(200);
  assert.equal(getPassDay(now), 200);
  assert.deepEqual(
    getNextAutoBattlePassRedeemAction({
      level: 20,
      passe: { ultimo: 199, degrau: 8, vipAte: now + DAY_MS },
    }, now),
    {
      track: 'free',
      day: 200,
      step: 9,
      packet: { t: 'passe.resgatar' },
    },
  );
});

test('Auto Redeem Pass respects level eligibility, VIP ownership, and completed claims', () => {
  const now = nowOnPassDay(200);
  const claimedFree = { ultimo: 200, degrau: 9, ultimoVip: 199 };
  assert.equal(getNextAutoBattlePassRedeemAction({ level: 9, passe: {} }, now), null);
  assert.equal(getNextAutoBattlePassRedeemAction({
    level: 10,
    passe: { ...claimedFree, vipAte: now },
  }, now), null);
  assert.equal(getNextAutoBattlePassRedeemAction({
    level: 10,
    passe: { ...claimedFree, vipAte: now + DAY_MS },
  }, now).track, 'paid');
  assert.equal(getNextAutoBattlePassRedeemAction({
    admin: true,
    passe: { ultimo: 200, degrau: 9, ultimoVip: 200, vipAte: now + DAY_MS },
  }, now), null);
});

test('Auto Redeem Pass sends free then paid claims once, awaiting authoritative pass-state updates', () => {
  const now = nowOnPassDay(200);
  const state = createAutoBattlePassState({ enabled: true });
  const player = {
    level: 20,
    passe: { ultimo: 199, degrau: 6, ultimoVip: 199, vipAte: now + DAY_MS },
  };

  const free = chooseAutoBattlePassRedeemAction(state, player, now);
  assert.equal(free.track, 'free');
  assert.deepEqual(free.packet, { t: 'passe.resgatar' });
  assert.equal(chooseAutoBattlePassRedeemAction(state, player, now), null);
  assert.equal(reportAutoBattlePassSendResult(state, free.requestId, true), true);

  const freeCompletion = reportAutoBattlePassCompletion(state, {
    ...player,
    passe: { ...player.passe, ultimo: 200, degrau: 7 },
  });
  assert.deepEqual(freeCompletion, {
    requestId: free.requestId,
    track: 'free',
    day: 200,
    step: 7,
  });

  const paid = chooseAutoBattlePassRedeemAction(state, {
    ...player,
    passe: { ...player.passe, ultimo: 200, degrau: 7 },
  }, now);
  assert.equal(paid.track, 'paid');
  assert.equal(reportAutoBattlePassCompletion(state, {
    ...player,
    passe: { ...player.passe, ultimo: 200, degrau: 7, ultimoVip: 200 },
  }).track, 'paid');
  assert.equal(chooseAutoBattlePassRedeemAction(state, {
    ...player,
    passe: { ...player.passe, ultimo: 200, degrau: 7, ultimoVip: 200 },
  }, now), null);
});

test('failed packet sends release the pending claim so the same available reward can retry', () => {
  const now = nowOnPassDay(200);
  const state = createAutoBattlePassState({ enabled: true });
  const player = { level: 20, passe: {} };
  const failed = chooseAutoBattlePassRedeemAction(state, player, now);

  assert.equal(reportAutoBattlePassSendResult(state, failed.requestId, false), true);
  assert.equal(chooseAutoBattlePassRedeemAction(state, player, now).track, 'free');
  assert.equal(reportAutoBattlePassSendResult(state, failed.requestId, true), false);
});
