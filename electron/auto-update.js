'use strict';

// Farming sessions often run for days; without a periodic check an update published after
// startup would never be found until the app was restarted.
const DEFAULT_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

function startAutoUpdate(
  app,
  updater,
  logger = console,
  platform = process.platform,
  { checkIntervalMs = DEFAULT_CHECK_INTERVAL_MS } = {},
) {
  if (!app.isPackaged || platform === 'darwin') return false;

  const reportError = (error) => {
    logger.error('Automatic update check failed:', error);
  };

  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.on('error', reportError);

  let downloaded = false;
  if (typeof updater.once === 'function') {
    updater.once('update-downloaded', () => {
      downloaded = true;
    });
  }

  const check = () => {
    if (downloaded) return;
    try {
      const pending = updater.checkForUpdatesAndNotify();
      if (pending && typeof pending.catch === 'function') {
        pending.catch(reportError);
      }
    } catch (error) {
      reportError(error);
    }
  };

  check();
  if (Number.isFinite(checkIntervalMs) && checkIntervalMs > 0) {
    const timer = setInterval(check, checkIntervalMs);
    timer.unref?.();
  }

  return true;
}

module.exports = { DEFAULT_CHECK_INTERVAL_MS, startAutoUpdate };
