'use strict';

function buildFrameRateThrottleScript(fpsCap) {
  const cap = Number.isFinite(Number(fpsCap))
    ? Math.max(0, Math.min(60, Number(fpsCap)))
    : 0;
  return `(() => {
    const key = '__pifmFrameRateThrottle';
    const existing = window[key];
    if (existing) {
      existing.setFpsCap(${cap});
      return;
    }
    // Uncapped profiles (Main, or any profile outside Low-RAM grid mode) keep the native
    // requestAnimationFrame untouched: no per-frame wrapper overhead at all.
    if (${cap} <= 0) return;

    const nativeRequest = window.requestAnimationFrame.bind(window);
    const nativeCancel = window.cancelAnimationFrame.bind(window);
    const pending = new Map();
    let nextId = 1;
    let pendingCallbackCount = 0;
    let fpsCap = 0;
    let timer = null;
    let frameScheduled = false;
    let scheduledNativeId = null;
    let lastFrameTime = 0;

    function runPendingCallbacks(timestamp) {
      frameScheduled = false;
      timer = null;
      scheduledNativeId = null;
      lastFrameTime = timestamp;
      const callbacks = [];
      for (const [id, request] of pending) {
        if (typeof request.callback === 'function') {
          callbacks.push([id, request.callback]);
          pending.delete(id);
        }
      }
      pendingCallbackCount = 0;
      for (const [, callback] of callbacks) {
        try {
          callback(timestamp);
        } catch (error) {
          setTimeout(() => { throw error; }, 0);
        }
      }
      scheduleFrame();
    }

    function scheduleFrame() {
      if (frameScheduled || pendingCallbackCount === 0) {
        return;
      }
      frameScheduled = true;
      if (fpsCap <= 0) {
        scheduledNativeId = nativeRequest(runPendingCallbacks);
        return;
      }
      const minInterval = 1000 / fpsCap;
      const delay = Math.max(0, minInterval - (performance.now() - lastFrameTime));
      timer = setTimeout(() => {
        timer = null;
        scheduledNativeId = nativeRequest(runPendingCallbacks);
      }, delay);
    }

    function requestAnimationFrame(callback) {
      if (typeof callback !== 'function') {
        throw new TypeError('requestAnimationFrame callback must be a function');
      }
      const id = nextId++;
      if (fpsCap <= 0) {
        const request = { callback };
        const nativeId = nativeRequest((timestamp) => {
          if (pending.get(id) !== request) return;
          pending.delete(id);
          callback(timestamp);
        });
        request.nativeId = nativeId;
        pending.set(id, request);
      } else {
        pending.set(id, { callback });
        pendingCallbackCount += 1;
        scheduleFrame();
      }
      return id;
    }

    function cancelAnimationFrame(id) {
      const request = pending.get(id);
      if (!request) return;
      if (request.nativeId !== undefined) nativeCancel(request.nativeId);
      else pendingCallbackCount -= 1;
      pending.delete(id);
    }

    window[key] = {
      setFpsCap(nextCap) {
        const value = Number(nextCap);
        const nextFpsCap = Number.isFinite(value) ? Math.max(0, Math.min(60, value)) : 0;
        if (fpsCap === nextFpsCap) return;
        fpsCap = nextFpsCap;
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
          frameScheduled = false;
        }
        if (scheduledNativeId !== null) {
          nativeCancel(scheduledNativeId);
          scheduledNativeId = null;
          frameScheduled = false;
        }
        for (const [id, request] of pending) {
          if (request.nativeId !== undefined) {
            nativeCancel(request.nativeId);
            pending.set(id, { callback: request.callback });
            pendingCallbackCount += 1;
          }
        }
        scheduleFrame();
      },
    };
    window.requestAnimationFrame = requestAnimationFrame;
    window.cancelAnimationFrame = cancelAnimationFrame;
    window[key].setFpsCap(${cap});
  })();`;
}

module.exports = { buildFrameRateThrottleScript };
