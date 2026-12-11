'use strict';

const fs = require('node:fs');
const path = require('node:path');
const util = require('node:util');

const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;
const LEVELS = ['log', 'info', 'warn', 'error'];

/**
 * Append-only log file for the main process, so users can attach logs to bug reports.
 *
 * - The previous file is rotated to `<name>.1` at startup once it exceeds `maxBytes`.
 * - Rotation never happens while the file is open (Windows cannot rename open files);
 *   instead, writing stops for the session after `2 * maxBytes`.
 * - Every failure is swallowed: logging must never take the app down.
 */
function createFileLogger(logDir, { fileName = 'main.log', maxBytes = DEFAULT_MAX_BYTES } = {}) {
  const filePath = path.join(logDir, fileName);
  let stream = null;
  let bytes = 0;
  let capped = false;

  try {
    fs.mkdirSync(logDir, { recursive: true });
    try {
      if (fs.statSync(filePath).size >= maxBytes) {
        fs.renameSync(filePath, `${filePath}.1`);
      }
    } catch {
      // No previous log, or it could not be rotated; keep appending.
    }
    try {
      bytes = fs.statSync(filePath).size;
    } catch {
      bytes = 0;
    }
    stream = fs.createWriteStream(filePath, { flags: 'a' });
    stream.on('error', () => {
      stream = null;
    });
  } catch {
    stream = null;
  }

  function write(level, args) {
    if (!stream || capped) return;
    let line;
    try {
      line = `${new Date().toISOString()} [${level}] ${util.format(...args)}\n`;
    } catch {
      return;
    }
    bytes += Buffer.byteLength(line);
    if (bytes > maxBytes * 2) {
      capped = true;
      stream.write(`${new Date().toISOString()} [warn] Log size limit reached; further messages are not saved this session.\n`);
      return;
    }
    stream.write(line);
  }

  function close() {
    try {
      stream?.end();
    } catch {
      // Ignore.
    }
    stream = null;
  }

  return { filePath, write, close };
}

/** Mirrors console output into the log file while keeping normal stdout/stderr output. */
function teeConsole(logger, target = console) {
  for (const level of LEVELS) {
    const original = typeof target[level] === 'function' ? target[level].bind(target) : null;
    if (!original) continue;
    target[level] = (...args) => {
      try {
        original(...args);
      } catch {
        // A closed stdout (e.g. launched without a terminal) must not break logging.
      }
      logger.write(level === 'log' ? 'info' : level, args);
    };
  }
}

module.exports = {
  createFileLogger,
  teeConsole,
};
