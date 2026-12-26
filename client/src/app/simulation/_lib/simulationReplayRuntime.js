import { getRuleset } from '../../../utils/rulesets';
import { SIMULATION_ENGINE_VERSION } from '../_generated/simulationEngineVersion';
import { applyRegionDataToZones } from './lumiaRegionData';
import { buildBaseZoneGraph, buildHyperloopZoneGraph, getHyperloopZoneIds, isHyperloopTransit } from './mapGraphRuntime';
import { getForbiddenAddedZoneIdsForPhase, getForbiddenZoneIdsForPhase } from './forbiddenZoneRuntime';
import { buildCraftableItems, buildItemKeyById, buildItemMetaById, buildItemNameById } from './itemOptionsRuntime';
import { lockPreparedLateGrowthCatalog } from './lateGrowthTargetRuntime.js';
import { indexPreparedCraftables, registerPreparedRecipes } from './gearRecipeGuardRuntime.js';
import { GAMEPLAY_PERK_CODES, normalizeGameplayPerkCodes } from '../../../utils/gameplayPerks';
import { measureObserverWork } from './observerWorkMeasurementRuntime.js';
import { requestSimulationMainThreadYield } from './simulationCooperativeYieldRuntime.js';

export const REPLAY_SCHEMA = 'eternal-hunger.replay.v1';
const SETTINGS_KEYS = ['rulesetId', 'matchMode', 'statWeights', 'suddenDeathTurn', 'forbiddenZoneEnabled',
  'forbiddenZoneStartDay', 'forbiddenZoneStartPhase', 'forbiddenZoneDamageBase', 'battle', 'skills',
  'equipment', 'characterSkillsEnabled', 'weaponSkillCooldownSec', 'erMetaScale'];

// The same JSON-owned input feeds the original game and its replay. In
// particular, no reference to a mutable pregame actor or catalog escapes here.
export function cloneReplayData(value) {
  return JSON.parse(JSON.stringify(value));
}

export function resolveReplayMap(map, storage) {
  const result = cloneReplayData(map);
  if (!Object.hasOwn(result, 'mutantWildlifeSpawnZoneId')) {
    result.mutantWildlifeSpawnZoneId = '';
    try {
      const local = storage === undefined ? window.localStorage : storage;
      result.mutantWildlifeSpawnZoneId = String(local?.getItem(`eh_mutant_spawn_zone_${result._id || result.id}`) || '').trim();
    } catch { /* An empty override uses the normal spawn selection. */ }
  }
  if (!result.crateAllowDeny || typeof result.crateAllowDeny !== 'object' || Array.isArray(result.crateAllowDeny)) {
    result.crateAllowDeny = {};
    try {
      const local = storage === undefined ? window.localStorage : storage;
      const rules = JSON.parse(local?.getItem(`eh_map_zone_crate_rules_${result._id || result.id}`) || 'null');
      if (rules && typeof rules === 'object' && !Array.isArray(rules)) result.crateAllowDeny = rules;
    } catch { /* A missing legacy override means no denied crates. */ }
  }
  return result;
}

function getCapturedMapId(map) {
  const id = String(map?._id || map?.id || '');
  if (!id.trim()) throw new Error('경기에 사용할 지도를 확인할 수 없습니다. 시작 지도를 다시 선택해 주세요.');
  return id;
}

export function createSimulationRunInput(state, storage) {
  const settings = Object.fromEntries(SETTINGS_KEYS.filter((key) => state.settings?.[key] !== undefined)
    .map((key) => [key, state.settings[key]]));
  settings.simulationRuleset = getRuleset(settings.rulesetId, state.settings?.simulationRuleset);
  const input = cloneReplayData({ schema: REPLAY_SCHEMA, engineVersion: SIMULATION_ENGINE_VERSION,
    runSeed: String(state.runSeed || '').trim() || '0', settings,
    sponsorPerkSnapshot: state.sponsorPerkSnapshot || null,
    map: resolveReplayMap(state.activeMap, storage),
    publicItems: state.publicItems || [], kiosks: state.kiosks || [], droneOffers: state.droneOffers || [],
    initialFrame: { day: 0, phase: 'night', matchSec: 0, survivors: state.survivors || [], dead: state.dead || [],
      killCounts: state.killCounts || {}, assistCounts: state.assistCounts || {}, spawnState: state.spawnState || null },
  });
  const mapId = getCapturedMapId(input.map);
  for (const list of ['survivors', 'dead']) {
    input.initialFrame[list] = input.initialFrame[list].map((actor) => ({ ...actor, mapId }));
  }
  validateSimulationRunInput(input);
  return input;
}

export function validateSimulationRunInput(input) {
  if (input?.schema !== REPLAY_SCHEMA) throw new Error('시작 조건이 없는 이전 기록입니다.');
  if (input.engineVersion !== SIMULATION_ENGINE_VERSION) throw new Error('경기 규칙이 업데이트되어 이 기록의 동일 재경기를 실행할 수 없습니다.');
  const mapId = getCapturedMapId(input.map);
  const actors = input.initialFrame?.survivors;
  if (!Array.isArray(actors) || actors.length < 2 || actors.length > 24
    || new Set(actors.map((actor) => String(actor?._id || actor?.id || ''))).size !== actors.length
    || actors.some((actor) => !String(actor?._id || actor?.id || '') || !(Number(actor.hp) > 0))
    || input.initialFrame.day !== 0 || input.initialFrame.matchSec !== 0 || input.initialFrame.phase !== 'night'
    || !Array.isArray(input.map?.zones) || !input.map.zones.length
    || !input.settings?.simulationRuleset || !Array.isArray(input.publicItems)
    || !Array.isArray(input.kiosks) || !Array.isArray(input.droneOffers)) {
    throw new Error('저장된 경기 시작 조건이 손상되었습니다.');
  }
  const dead = input.initialFrame?.dead;
  if (!Array.isArray(dead) || [...actors, ...dead].some((actor) => {
    const actorMapId = String(actor?.mapId || '');
    return actorMapId && actorMapId !== mapId;
  })) throw new Error('참가자의 지도가 경기 지도와 다릅니다. 새 경기 설정에서 지도를 다시 선택해 주세요.');
  const sponsor = input.sponsorPerkSnapshot;
  if (sponsor != null) {
    const ids = sponsor && Array.isArray(sponsor.memberIds) ? sponsor.memberIds : null;
    const codes = sponsor && Array.isArray(sponsor.codes) ? sponsor.codes : null;
    const normalizedCodes = codes ? normalizeGameplayPerkCodes(codes, 'eternal-hunger') : [];
    const hasValidShape = sponsor && typeof sponsor === 'object' && !Array.isArray(sponsor)
      && sponsor.version === 1 && sponsor.gameSlug === 'eternal-hunger'
      && typeof sponsor.teamId === 'string' && typeof sponsor.teamName === 'string'
      && ids && ids.every((id) => typeof id === 'string' && id.trim())
      && new Set(ids).size === ids.length && codes
      && JSON.stringify(normalizedCodes) === JSON.stringify(codes);
    if (!hasValidShape) throw new Error('저장된 경기 후원 특전 정보가 손상되었습니다.');
    if (!codes.length) {
      if (sponsor.teamId || sponsor.teamName || ids.length) throw new Error('저장된 경기 후원 특전 정보가 손상되었습니다.');
    } else {
      const teamActors = actors.filter((actor) => String(actor.matchTeamId || actor.teamId || '') === sponsor.teamId);
      const teamActorIds = teamActors.map((actor) => String(actor._id || actor.id || '')).sort();
      if (!sponsor.teamId || !sponsor.teamName || !ids.length
        || JSON.stringify(teamActorIds) !== JSON.stringify([...ids].sort())
        || codes.includes(GAMEPLAY_PERK_CODES.START_SPONSOR)
          && teamActors.some((actor) => actor._gameplayPerks?.startSponsorCreditGranted !== true)
        || codes.includes(GAMEPLAY_PERK_CODES.PROCUREMENT_PARTNER)
          && teamActors.some((actor) => actor._gameplayPerks?.procurementPartnerApplied !== true)) {
        throw new Error('저장된 경기 후원 특전 정보가 손상되었습니다.');
      }
    }
  }
  return input;
}

export function validateSimulationReplayOutcome(record) {
  const events = record?.events;
  const finalFrame = record?.finalFrame;
  const ending = record?.summary?.ending;
  if (!Array.isArray(events) || !events.length || String(events.at(-1)?.kind || '') !== 'match_end'
    || !finalFrame || !Array.isArray(finalFrame.survivors) || !Array.isArray(finalFrame.dead)
    || !record?.random || typeof record.random !== 'object'
    || !ending || typeof ending !== 'object' || !String(ending.outcome || '').trim()
    || !Number.isFinite(Number(ending.atSec)) || Number(ending.atSec) < 0) {
    throw new Error('경기 결과 기록이 손상되었습니다.');
  }
  return record;
}

export function validateSimulationReplayRecord(record) {
  if (!record || record.schema !== REPLAY_SCHEMA || !String(record.id || '').trim()) {
    throw new Error('경기 기록을 찾을 수 없습니다.');
  }
  validateSimulationRunInput(record.input);
  validateSimulationReplayOutcome(record);
  return record;
}

// A replay preview needs an owned roster and catalogue, but no route graph,
// recipe indexes or phase helpers until the player starts the match.
export function prepareReplayPreview(input) {
  validateSimulationRunInput(input);
  const owned = cloneReplayData(input);
  const mapId = getCapturedMapId(owned.map);
  for (const actor of [...owned.initialFrame.survivors, ...owned.initialFrame.dead]) {
    if (!String(actor.mapId || '')) actor.mapId = mapId;
  }
  lockPreparedLateGrowthCatalog(owned.publicItems);
  return { ...owned.initialFrame, activeMap: owned.map, activeMapId: mapId,
    settings: owned.settings, runSeed: owned.runSeed, sponsorPerkSnapshot: owned.sponsorPerkSnapshot || null,
    publicItems: owned.publicItems, kiosks: owned.kiosks, droneOffers: owned.droneOffers };
}

export function prepareSimulationRunInput(input) {
  const owned = prepareReplayPreview(input);
  const activeMap = owned.activeMap;
  registerPreparedRecipes(owned.publicItems);
  const zones = applyRegionDataToZones(activeMap.zones);
  const baseGraph = buildBaseZoneGraph(activeMap, zones);
  const loops = getHyperloopZoneIds(activeMap, zones);
  const cache = {};
  const state = { ...owned, zones,
    zoneGraph: buildHyperloopZoneGraph(baseGraph, zones, loops),
    craftables: indexPreparedCraftables(buildCraftableItems(owned.publicItems)), itemKeyById: buildItemKeyById(owned.publicItems),
    itemMetaById: buildItemMetaById(owned.publicItems), itemNameById: buildItemNameById(owned.publicItems),
  };
  return { state, helpers: {
    getZoneName: (id) => zones.find((zone) => String(zone.zoneId) === String(id))?.name || id,
    isHyperloopTransit: (from, to) => isHyperloopTransit(baseGraph, loops, from, to),
    getForbiddenZoneIdsForPhase: (map, day, phase) => getForbiddenZoneIdsForPhase(map, day, phase, zones, owned.settings, cache),
    getForbiddenAddedZoneIdsForPhase: (map, day, phase) => getForbiddenAddedZoneIdsForPhase(map, day, phase, zones, owned.settings, cache),
  } };
}

// JSON is the replay format. Once the top-level wall-clock timestamp has
// been removed, identical JSON already proves equality. Keep the string
// private and only build event objects for storage or a detailed comparison.
function serializeRunEvents(events) {
  const rows = (events || []).map(({ ts, ...event }) => event);
  return { json: JSON.stringify(rows), count: rows.length };
}

export function semanticRunEvents(events) {
  return JSON.parse(serializeRunEvents(events).json);
}

function captureReplayState({ finalFrame, random, ending }) {
  return cloneReplayData({ finalFrame, random, summary: { ending } });
}

// Persistence still needs detached data synchronously before finishGame returns.
export function captureSimulationReplayResult(input) {
  return { events: semanticRunEvents(input.events), ...captureReplayState(input) };
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}

// Only used after both journals have been normalized through JSON. In that
// domain there are no undefined object values, sparse arrays, NaN or custom
// prototypes. Compare directly without sorting keys/building strings for every
// nested event object. Keep legacy canonical handling for non-journal fields.
function equalReplayJson(left, right) {
  if (left === right) return true;
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') return false;
  if (Array.isArray(left)) {
    return Array.isArray(right) && left.length === right.length
      && left.every((value, index) => equalReplayJson(value, right[index]));
  }
  if (Array.isArray(right)) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length
    && keys.every((key) => Object.hasOwn(right, key) && equalReplayJson(left[key], right[key]));
}

const JOURNAL_BATCH_SIZE = 128;
function compareJournalBatch(left, right, start, first) {
  const end = start + JOURNAL_BATCH_SIZE;
  const a = serializeRunEvents(left.slice(start, end));
  const b = serializeRunEvents(right.slice(start, end));
  // Validate both complete inputs even after locating the first difference.
  if (first !== -1 || a.json === b.json) return first;
  // Key order is not meaningful. Locate the first difference, including truncation.
  const expectedRows = JSON.parse(a.json);
  const actualRows = JSON.parse(b.json);
  for (let index = 0; index < Math.max(a.count, b.count); index += 1) {
    if (!equalReplayJson(expectedRows[index], actualRows[index])) return start + index;
  }
  return first;
}

export function firstJournalDifference(left = [], right = []) {
  let first = -1;
  for (let start = 0; start < Math.max(left.length, right.length); start += JOURNAL_BATCH_SIZE) {
    first = compareJournalBatch(left, right, start, first);
  }
  return first;
}

function compareNormalizedReplayResults(expected, actual) {
  const firstDifference = firstJournalDifference(expected.events, actual.events);
  return finishComparison(expected, actual, firstDifference);
}

function finishComparison(expected, actual, firstDifference, capturedJson = false) {
  // Only the private completed-run path guarantees a dense JSON snapshot.
  // The public comparison API still accepts sparse or pre-serialization data.
  const sameFinalState = (capturedJson && equalReplayJson(actual.finalFrame, expected.finalFrame))
    || canonical(expected.finalFrame) === canonical(actual.finalFrame);
  const sameRandom = canonical(expected.random) === canonical(actual.random);
  const expectedHasEnding = expected?.summary && Object.hasOwn(expected.summary, 'ending');
  const actualHasEnding = actual?.summary && Object.hasOwn(actual.summary, 'ending');
  const sameEnding = expectedHasEnding === actualHasEnding
    && (!expectedHasEnding || canonical(expected.summary.ending) === canonical(actual.summary.ending));
  return { matched: firstDifference === -1 && sameFinalState && sameRandom && sameEnding, firstDifference,
    expectedEvents: expected.events?.length || 0, actualEvents: actual.events?.length || 0, sameFinalState, sameRandom, sameEnding };
}

export function compareSimulationReplay(expected, actual) {
  return compareNormalizedReplayResults(expected, actual);
}

// Capture once, before the caller can change the finished match. Never cache
// the expected journal, which may be edited between comparisons.
export function captureAndCompareSimulationReplay(expected, input) {
  const actual = measureObserverWork('replay.captureResult', () => ({
    events: input.events, ...captureReplayState(input),
  }));
  return measureObserverWork('replay.compareResult', () => compareNormalizedReplayResults(expected, actual));
}

// The live journal owns detached, append-only event snapshots. Pin both lists
// before yielding, including the last event, and detach mutable terminal state.
// Storage and callers without that ownership guarantee keep the sync API.
export async function compareCompletedReplay(record, input, requestYield = requestSimulationMainThreadYield) {
  const { expected, actual } = measureObserverWork('replay.captureResult', () => ({
    expected: { ...record, events: (record.events ?? []).slice() },
    actual: { events: (input.events ?? []).slice(), ...captureReplayState(input) },
  }));
  const length = Math.max(expected.events.length, actual.events.length);
  let start = 0, first = -1;
  while (start < length) {
    const pause = requestYield();
    if (pause) await pause;
    measureObserverWork('replay.compareResult', () => {
      const deadline = performance.now() + 5;
      const limit = Math.min(length, start + 8 * JOURNAL_BATCH_SIZE);
      do {
        first = compareJournalBatch(expected.events, actual.events, start, first);
        start += JOURNAL_BATCH_SIZE;
      } while (start < limit && performance.now() < deadline);
    });
  }
  const pause = requestYield();
  if (pause) await pause;
  return measureObserverWork('replay.compareResult', () => finishComparison(expected, actual, first, true));
}
