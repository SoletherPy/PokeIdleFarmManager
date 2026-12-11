'use strict';

const GOOGLE_SIGN_IN_HOSTS = new Set([
  'accounts.google.com',
  'accounts.youtube.com',
]);

const MAX_SIGN_IN_RESTARTS = 4;
const configuredSessions = new WeakSet();
const configuredContents = new WeakSet();

function stripAppToken(userAgent) {
  const raw = String(userAgent || '');
  if (!raw.includes('(KHTML, like Gecko)')) {
    return raw.trim();
  }
  return raw
    .replace(/(\(KHTML, like Gecko\))(?:\s+(?!Chrome\/)\S+)+(?=\s+Chrome\/)/, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function plainChromeUserAgent(userAgent) {
  return stripAppToken(userAgent)
    .replace(/\s+Electron\/\S+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function buildUserAgents(rawUserAgent, electronVersion = process.versions.electron) {
  const strippedApp = stripAppToken(rawUserAgent);
  const chrome = plainChromeUserAgent(strippedApp);
  let electron = strippedApp;
  if (!/\bElectron\/\S+/i.test(electron) && electronVersion) {
    electron = /\sSafari\//.test(chrome)
      ? chrome.replace(/\sSafari\//, ` Electron/${electronVersion} Safari/`)
      : `${chrome} Electron/${electronVersion}`.trim();
  }
  return Object.freeze({ chrome, electron });
}

function isHttpOrHttpsUrl(rawUrl) {
  try {
    const { protocol } = new URL(String(rawUrl));
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}

function isGoogleSignInUrl(rawUrl, extraHosts = null) {
  if (!rawUrl) return false;
  try {
    const { protocol, hostname } = new URL(String(rawUrl));
    if (protocol !== 'https:' && protocol !== 'http:') return false;
    const host = hostname.toLowerCase();
    if (GOOGLE_SIGN_IN_HOSTS.has(host) || host.endsWith('.accounts.google.com')) {
      return true;
    }
    if (extraHosts && extraHosts.has(host)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function userAgentForUrl(_rawUrl, agents) {
  return agents.electron;
}

function extractNavDetails(event, urlArg, isInPlaceArg, isMainFrameArg) {
  const url = typeof urlArg === 'string' ? urlArg : (typeof event?.url === 'string' ? event.url : '');
  const isMainFrame = typeof isMainFrameArg === 'boolean'
    ? isMainFrameArg
    : Boolean(event?.isMainFrame);
  const isSameDocument = typeof isInPlaceArg === 'boolean'
    ? isInPlaceArg
    : Boolean(event?.isSameDocument);
  return { url, isMainFrame, isSameDocument };
}

function configureSessionUserAgent(slotSession, agents) {
  if (!slotSession || configuredSessions.has(slotSession)) return;
  configuredSessions.add(slotSession);

  // Keep every session aligned with app.userAgentFallback (agents.electron) so
  // main frames, cross-site Turnstile OOPIFs (challenges.cloudflare.com),
  // blob:/service workers, and Google Sign-In (accounts.google.com) all observe
  // and transmit the exact same honest browser identity.
  if (slotSession.getUserAgent() !== agents.electron) {
    slotSession.setUserAgent(agents.electron);
  }
}

function attachWebContentsUserAgentPolicy(wc, agents) {
  if (!wc || configuredContents.has(wc)) return;
  configuredContents.add(wc);

  if (!wc.isDestroyed() && wc.getUserAgent() !== agents.electron) {
    wc.setUserAgent(agents.electron);
  }
}

module.exports = {
  GOOGLE_SIGN_IN_HOSTS,
  MAX_SIGN_IN_RESTARTS,
  stripAppToken,
  plainChromeUserAgent,
  buildUserAgents,
  isGoogleSignInUrl,
  userAgentForUrl,
  extractNavDetails,
  configureSessionUserAgent,
  attachWebContentsUserAgentPolicy,
};
