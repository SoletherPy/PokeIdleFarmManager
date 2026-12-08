'use strict';

function startAutoUpdate(app, updater, logger = console, platform = process.platform) {
  if (!app.isPackaged || platform === 'darwin') return false;

  const reportError = (error) => {
    logger.error('Automatic update check failed:', error);
  };

  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.on('error', reportError);

  try {
    const check = updater.checkForUpdatesAndNotify();
    if (check && typeof check.catch === 'function') {
      check.catch(reportError);
    }
  } catch (error) {
    reportError(error);
  }

  return true;
}

module.exports = { startAutoUpdate };
