'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');

const { buildFrameRateThrottleScript } = require('../electron/frame-rate-throttle');

function createFrameRuntime(fpsCap) {
  let now = 0;
  let nextTimerId = 0;
  const timers = new Map();
  const setTimeoutMock = (callback, delay = 0) => {
    const id = ++nextTimerId;
    timers.set(id, { callback, dueAt: now + Math.max(0, Number(delay) || 0) });
    return id;
  };
  const clearTimeoutMock = (id) => timers.delete(id);
  const requestNativeFrame = (callback) => setTimeoutMock(() => callback(now), 16);
  const cancelNativeFrame = clearTimeoutMock;
  const window = {
    requestAnimationFrame: requestNativeFrame,
    cancelAnimationFrame: cancelNativeFrame,
  };

  vm.runInNewContext(buildFrameRateThrottleScript(fpsCap), {
    window,
    performance: { now: () => now },
    setTimeout: setTimeoutMock,
    clearTimeout: clearTimeoutMock,
  });

  function advance(milliseconds) {
    const target = now + milliseconds;
    while (true) {
      let nextId = null;
      let nextTimer = null;
      for (const [id, timer] of timers) {
        if (timer.dueAt <= target && (!nextTimer || timer.dueAt < nextTimer.dueAt)) {
          nextId = id;
          nextTimer = timer;
        }
      }
      if (!nextTimer) break;
      timers.delete(nextId);
      now = nextTimer.dueAt;
      nextTimer.callback();
    }
    now = target;
  }

  return { window, advance };
}

test('farm frame cap batches callbacks at the configured maximum and preserves cancellation', () => {
  const { window, advance } = createFrameRuntime(10);
  const timestamps = [];
  window.requestAnimationFrame((timestamp) => {
    timestamps.push(timestamp);
    window.requestAnimationFrame((nextTimestamp) => timestamps.push(nextTimestamp));
  });
  const cancelledId = window.requestAnimationFrame(() => timestamps.push(-1));
  window.cancelAnimationFrame(cancelledId);

  advance(115);
  assert.deepEqual(timestamps, []);
  advance(1);
  assert.deepEqual(timestamps, [116]);
  advance(115);
  assert.deepEqual(timestamps, [116]);
  advance(1);
  assert.deepEqual(timestamps, [116, 232]);
});

test('an uncapped profile keeps the native requestAnimationFrame untouched', () => {
  const { window } = createFrameRuntime(0);
  assert.equal(window.__pifmFrameRateThrottle, undefined);
  assert.equal(window.requestAnimationFrame.name, 'requestNativeFrame');
});

test('frame cap can return to native animation-frame timing without leaving capped requests pending', () => {
  const { window, advance } = createFrameRuntime(15);
  let timestamp = null;
  window.requestAnimationFrame((value) => {
    timestamp = value;
  });
  window.__pifmFrameRateThrottle.setFpsCap(0);

  advance(16);
  assert.equal(timestamp, 16);
});

test('removing the frame cap executes multiple queued callbacks exactly once', () => {
  const { window, advance } = createFrameRuntime(15);
  const timestamps = [];

  window.requestAnimationFrame((value) => timestamps.push(`A:${value}`));
  window.__pifmFrameRateThrottle.setFpsCap(0);
  window.requestAnimationFrame((value) => timestamps.push(`B:${value}`));

  advance(16);
  assert.deepEqual(timestamps, ['A:16', 'B:16']);
});
