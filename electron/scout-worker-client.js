'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_IDLE_SHUTDOWN_MS = 120_000;
const DEFAULT_JOB_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_FAILURES = 3;

function resolveScoutWorkerPath(baseDir = __dirname, exists = fs.existsSync) {
  const candidate = path.join(baseDir, 'scout', 'scout-worker.js');
  // Packaged builds keep electron/scout/** unpacked (see package.json "asarUnpack") because
  // worker threads load their entry script from the real file system.
  const unpacked = candidate.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
  if (unpacked !== candidate && exists(unpacked)) return unpacked;
  return candidate;
}

/**
 * Runs Route Scout jobs on a worker thread, one at a time, so the Electron main process
 * (which also routes input and compositing for every game view) never blocks on them.
 *
 * - The species catalog and each slot's zone data are sent once per revision.
 * - Queued jobs sharing a `coalesceKey` are replaced by newer ones (latest wins).
 * - The worker is terminated after an idle period to return its memory.
 * - Any worker failure falls back to `job.runSync()`, so results are always produced.
 */
function createScoutWorkerClient({
  logger = console,
  idleShutdownMs = DEFAULT_IDLE_SHUTDOWN_MS,
  jobTimeoutMs = DEFAULT_JOB_TIMEOUT_MS,
  maxFailures = DEFAULT_MAX_FAILURES,
  workerPath = resolveScoutWorkerPath(),
  WorkerImpl = null,
} = {}) {
  let worker = null;
  let disabled = false;
  let failures = 0;
  let inFlight = null;
  let nextJobId = 1;
  let idleTimer = null;
  let sentCatalogRevision = null;
  const sentWorldRevisions = new Map();
  const queue = [];

  function loadWorkerImpl() {
    if (WorkerImpl) return WorkerImpl;
    WorkerImpl = require('node:worker_threads').Worker;
    return WorkerImpl;
  }

  function resetWorkerState() {
    worker = null;
    sentCatalogRevision = null;
    sentWorldRevisions.clear();
  }

  function clearIdleTimer() {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  }

  function scheduleIdleShutdown() {
    clearIdleTimer();
    if (!worker || inFlight || queue.length) return;
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (!worker || inFlight || queue.length) return;
      const idleWorker = worker;
      resetWorkerState();
      idleWorker.__pifmStopping = true;
      idleWorker.terminate().catch(() => {});
    }, idleShutdownMs);
    idleTimer.unref?.();
  }

  function handleWorkerFailure(failedWorker, error) {
    if (failedWorker !== worker) return;
    failures += 1;
    logger.warn?.('[Route Scout] Worker thread failed; computing on the main process instead:', error);
    resetWorkerState();
    try {
      failedWorker.__pifmStopping = true;
      failedWorker.terminate().catch(() => {});
    } catch {
      // Already gone.
    }
    if (failures >= maxFailures) disabled = true;
    if (inFlight) {
      const entry = inFlight;
      inFlight = null;
      clearTimeout(entry.timer);
      finishWithFallback(entry);
    }
    pump();
  }

  function ensureWorker() {
    if (disabled) return null;
    if (worker) return worker;
    try {
      const Impl = loadWorkerImpl();
      const created = new Impl(workerPath);
      created.unref?.();
      created.on('message', (message) => handleWorkerMessage(created, message));
      created.on('error', (error) => handleWorkerFailure(created, error));
      created.on('exit', (code) => {
        if (created.__pifmStopping) return;
        handleWorkerFailure(created, new Error(`Route Scout worker exited with code ${code}`));
      });
      worker = created;
      return worker;
    } catch (error) {
      failures += 1;
      if (failures >= maxFailures) disabled = true;
      logger.warn?.('[Route Scout] Unable to start the worker thread:', error);
      resetWorkerState();
      return null;
    }
  }

  function finishWithFallback(entry) {
    let result;
    try {
      result = entry.job.runSync();
    } catch (error) {
      result = {
        ready: false,
        reason: 'error',
        error: error?.message || String(error),
        slotId: entry.job.request?.slotId,
      };
    }
    entry.resolve(result);
  }

  function handleWorkerMessage(sourceWorker, message) {
    if (sourceWorker !== worker || !inFlight || !message || message.id !== inFlight.id) return;
    const entry = inFlight;
    inFlight = null;
    clearTimeout(entry.timer);
    failures = 0;
    if (message.type === 'result') {
      entry.resolve(message.result);
    } else {
      logger.warn?.('[Route Scout] Worker rejected a job; computing on the main process instead:', message.error);
      // The worker may have lost its cached data; resend it with the next job.
      sentCatalogRevision = null;
      sentWorldRevisions.clear();
      finishWithFallback(entry);
    }
    pump();
  }

  function pump() {
    if (inFlight || queue.length === 0) {
      scheduleIdleShutdown();
      return;
    }
    clearIdleTimer();
    const entry = queue.shift();
    const activeWorker = ensureWorker();
    if (!activeWorker) {
      finishWithFallback(entry);
      // Continue asynchronously so a long queue never runs in one main-process task.
      setImmediate(pump);
      return;
    }

    const { job } = entry;
    try {
      if (sentCatalogRevision !== job.catalog.revision) {
        activeWorker.postMessage({
          type: 'catalog',
          revision: job.catalog.revision,
          version: job.catalog.version,
          species: job.catalog.getSpecies(),
        });
        sentCatalogRevision = job.catalog.revision;
      }
      const { world } = job;
      if (sentWorldRevisions.get(world.slotId) !== world.revision) {
        activeWorker.postMessage({
          type: 'world',
          slotId: world.slotId,
          revision: world.revision,
          zones: world.zones,
          worldRules: world.worldRules,
        });
        sentWorldRevisions.set(world.slotId, world.revision);
      }
      entry.id = nextJobId;
      nextJobId += 1;
      activeWorker.postMessage({
        type: 'evaluate',
        id: entry.id,
        request: {
          ...job.request,
          catalogRevision: job.catalog.revision,
          worldRevision: world.revision,
        },
      });
    } catch (error) {
      // Typically a DataCloneError; never retry the same payload on the worker.
      logger.warn?.('[Route Scout] Unable to send a job to the worker thread:', error);
      sentCatalogRevision = null;
      sentWorldRevisions.clear();
      finishWithFallback(entry);
      setImmediate(pump);
      return;
    }

    inFlight = entry;
    entry.timer = setTimeout(() => {
      handleWorkerFailure(activeWorker, new Error('Route Scout worker timed out'));
    }, jobTimeoutMs);
    entry.timer.unref?.();
  }

  function evaluate(job) {
    return new Promise((resolve) => {
      if (job.coalesceKey) {
        const index = queue.findIndex((queued) => queued.job.coalesceKey === job.coalesceKey);
        if (index !== -1) {
          const [superseded] = queue.splice(index, 1);
          superseded.resolve({
            ready: false,
            reason: 'superseded',
            slotId: superseded.job.request?.slotId,
          });
        }
      }
      queue.push({ job, resolve, id: null, timer: null });
      pump();
    });
  }

  function forgetWorld(slotId) {
    if (!sentWorldRevisions.has(slotId)) return;
    sentWorldRevisions.delete(slotId);
    try {
      worker?.postMessage({ type: 'forget-world', slotId });
    } catch {
      // Ignore; the worker will be refreshed on the next job.
    }
  }

  function dispose() {
    clearIdleTimer();
    const activeWorker = worker;
    resetWorkerState();
    disabled = true;
    if (activeWorker) {
      activeWorker.__pifmStopping = true;
      activeWorker.terminate().catch(() => {});
    }
    if (inFlight) {
      clearTimeout(inFlight.timer);
      inFlight.resolve({ ready: false, reason: 'superseded', slotId: inFlight.job.request?.slotId });
      inFlight = null;
    }
    for (const entry of queue.splice(0)) {
      entry.resolve({ ready: false, reason: 'superseded', slotId: entry.job.request?.slotId });
    }
  }

  return {
    evaluate,
    forgetWorld,
    dispose,
    get usingWorker() {
      return Boolean(worker) && !disabled;
    },
  };
}

module.exports = {
  resolveScoutWorkerPath,
  createScoutWorkerClient,
};
