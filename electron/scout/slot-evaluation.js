'use strict';

const { evaluateRoutes, evaluateBountyBoard } = require('./route-evaluator');

/**
 * Runs Route Scout (and optionally the Bounty Board) for a prepared slot request.
 * Shared by the main process (synchronous automation path) and the Scout worker thread.
 *
 * @param {object} request
 * @param {string} request.slotId
 * @param {string|null} request.catalogVersion
 * @param {number|null} request.trainerLevel
 * @param {object} request.partner Partner Pokemon from the player snapshot.
 * @param {object} request.context Route Scout context (catalog, zones, worldRules, player, telemetry).
 * @param {object} request.preferences Ranking preferences.
 * @param {boolean} [request.includeBountyBoard=true] The Bounty Board costs more than the route
 *   ranking itself; automation callers only need routes.
 */
function evaluatePreparedSlotScout(request) {
  const {
    slotId,
    catalogVersion,
    trainerLevel,
    partner,
    context,
    preferences,
    includeBountyBoard = true,
  } = request;
  try {
    const report = evaluateRoutes(partner, context, preferences);
    const bountyBoard = includeBountyBoard
      ? evaluateBountyBoard(partner, context, preferences)
      : null;
    return {
      ready: true,
      slotId,
      catalogVersion,
      trainerLevel,
      report,
      bountyBoard,
    };
  } catch (err) {
    return {
      ready: false,
      reason: 'error',
      error: err?.message || String(err),
      slotId,
      trainerLevel,
    };
  }
}

// Route fields rendered by the Route Scout drawer (electron/ui/app.js). Each report holds
// hundreds of routes with ~40 fields plus the raw zone spawn table; sending only these to
// the UI cuts the per-refresh IPC payload by roughly two thirds. If the drawer starts
// showing another route metric, add its field here.
const UI_ROUTE_FIELDS = Object.freeze([
  'slug',
  'title',
  'iconPokeId',
  'looktype',
  'level',
  'region',
  'accessible',
  'defeatable',
  'partnerXpPerHour',
  'trainerXpPerHour',
  'coinsPerHour',
  'clearsPerHour',
  'clearDurationSec',
  'faintsPerHour',
  'capturesPerHour',
  'shiniesPerHour',
  'shardsPerHour',
  'activeBounty',
  'betterDismounted',
]);

function withoutZone(route) {
  if (!route || typeof route !== 'object') return route;
  const slim = {};
  for (const field of UI_ROUTE_FIELDS) {
    if (route[field] !== undefined) slim[field] = route[field];
  }
  return slim;
}

function slimCandidate(candidate) {
  return candidate && { ...candidate, route: withoutZone(candidate.route) };
}

/**
 * Reduces a Scout result to what the dashboard renders: routes keep only UI_ROUTE_FIELDS
 * (dropping, among others, the raw zone objects with full spawn tables).
 */
function slimScoutResultForUi(result) {
  if (!result?.ready) return result;
  const report = result.report
    ? {
        ...result.report,
        routes: Array.isArray(result.report.routes) ? result.report.routes.map(withoutZone) : [],
        availableRegions: Array.isArray(result.report.availableRegions)
          ? result.report.availableRegions.map((region) => ({ ...region, topRoute: withoutZone(region.topRoute) }))
          : [],
      }
    : result.report;
  const bountyBoard = result.bountyBoard
    ? {
        ...result.bountyBoard,
        slots: (result.bountyBoard.slots ?? []).map((slot) => ({
          ...slot,
          benchmarkRoute: withoutZone(slot.benchmarkRoute),
          candidates: (slot.candidates ?? []).map(slimCandidate),
          alternativeCategories: (slot.alternativeCategories ?? []).map(alternative => ({
            ...alternative,
            topCandidate: slimCandidate(alternative.topCandidate),
          })),
        })),
      }
    : result.bountyBoard;
  return { ...result, report, bountyBoard };
}

module.exports = {
  evaluatePreparedSlotScout,
  slimScoutResultForUi,
};
