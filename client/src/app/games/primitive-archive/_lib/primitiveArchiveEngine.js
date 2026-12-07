import {
  BASE_LOG_LIMIT,
  ARCHIVE_LOG_LIMIT_BONUS,
  ARCHIVE_VICTORY_DAY,
  EQUIPMENT_SLOT_LABELS,
  EQUIPMENT_SLOTS,
  STUDENTS,
  DIALOGUES,
  ZONES,
  WORLD_REGIONS,
  IRRIGATION_PROJECT_ID,
  STONE_MONUMENT_PROJECT_ID,
  TRIBE_PROJECTS,
  TRIBE_JOBS,
  consumeTribeFood,
  tribeFoodStock,
  RIVAL_TRIBES,
  SEASONS,
  ITEMS,
  RECIPES,
  TECH_TREE,
  TECHNOLOGY_TREE,
  CIVIC_TREE,
  TECH_TIER_DEFS,
  CIVIC_TIER_DEFS,
  PERK_DEFS,
  WEATHER,
  DIFFICULTY_PRESETS,
  applyOwnedPerks,
  clamp,
  difficultyKey,
  difficultyPreset,
  emptyEquipmentSlots,
  initEquipmentForParty,
  initExplorationState,
  initDiplomacyState,
  initMetaState,
  initProjectState,
  initResearchState,
  initCivicState,
  initTribeState,
  makeParty,
  normalizeEquipment,
  normalizeExplorationState,
  normalizeDiplomacyState,
  normalizeProjectState,
  normalizeResearch,
  normalizeCivics,
  normalizeTribeState,
  difficultyRows,
  rollWeather,
  seasonForDay,
} from './primitiveArchiveData';
import { GAMEPLAY_PERK_CODES, normalizeGameplayPerkCodes } from '../../../../utils/gameplayPerks';
import { createFounderHistory, normalizeFounderHistory, recordFounderDeed, recordFounderDeath } from './primitiveArchiveFounders.js';
export { founderHistoryRows } from './primitiveArchiveFounders.js';
import { LINEAGE_RULES, createLineage, normalizeLineage, lineageSummary, prepareLineageSuccessor, retireLineageActor, tickLineageDay, tickLineageYear, lineageHousehold, settleLineageHousehold, observeLineageArrival, observeLineageDeaths } from './primitiveArchiveLineage.js';
import { createAncestralFaith, normalizeAncestralFaith, runAncestralRite, ancestralActionChanceBonus, ancestralStudyBonus, ancestralCareBonus, consumeAncestralFavor, ancestralFaithRows, studyContributionBonus, STUDY_BONUS_POINTS } from './primitiveArchiveAncestralFaith.js';
export { lineageSummary } from './primitiveArchiveLineage.js';
export { ancestralFaithRows, ancestralFaithSummary } from './primitiveArchiveAncestralFaith.js';
import { createProjectTradition, normalizeProjectTradition, reserveProjectTradition, projectTraditionBonus,
  settleProjectTradition, markProjectTraditionCompleted, projectTraditionReason, reserveProcessingTradition,
  processingTraditionBonus, settleProcessingTradition, processingTraditionReason,
  reserveEducationTradition, educationTraditionBonus, settleEducationTradition, educationTraditionReason } from './primitiveArchiveProjectTradition.js';
import { TRIBE_WORK_POLICIES, isValidTribeWorkPolicy, normalizeTribeWorkPolicy, tribeWorkPolicyDetails,
  prioritizeTribeWorkPolicy, irrigationGrainForFarmers } from './primitiveArchiveWorkPolicy.js';
import { ANNUAL_SUCCESSION_PREPARATION_YEARS, isAnnualMode, isValidAnnualCalendar, createAnnualCalendar, advanceAnnualCalendar,
  syncAnnualCalendarPeople, annualCensus, annualCalendarSummary } from './primitiveArchiveCalendar.js';
import { announceAnnualHarvestFailure, harvestGrainLossForFarmers, isAnnualHarvestFailureYear,
  isValidAnnualHarvestState, pendingAnnualHarvest } from './primitiveArchiveAnnualHarvest.js';
import { activeMonumentSuccessor, isValidMonumentLegacyState, monumentEvidence } from './primitiveArchiveMonument.js';
import { DEFAULT_TRIBE_PROCESSING_PLAN, isValidTribeProcessingPlan,
  normalizeTribeProcessingPlan } from './primitiveArchiveProcessing.js';
import { DEFAULT_TRIBE_EDUCATION_PLAN, isValidTribeEducationPlan,
  normalizeTribeEducationPlan } from './primitiveArchiveEducation.js';
import { normalizeAutoDayGoal } from './primitiveArchiveAutoDayGoals.js';
import { ANNUAL_GRAIN_TRADE_OFFER, ANNUAL_TRADE_JOBS, ANNUAL_TRADE_PROJECT_ID, annualGrainTradeReserve,
  annualTradeOffer, isValidAnnualTradeRouteState, projectAnnualTradeRoute, recordProjectTradeFunding } from './primitiveArchiveTradeRoute.js';
import { OUTPOST_CONSTRUCTION_COST, OUTPOST_DONOR_JOBS, OUTPOST_SITES, getOutpostSite,
  isAnnualOutpostUnlocked, isOutpostDonorJob, isValidAnnualOutpostState, planAnnualOutpost } from './primitiveArchiveOutpost.js';

export {
  GAME_SLUG,
  QUICK_SAVE_SLOT,
  SAVE_VERSION,
  BASE_LOG_LIMIT,
  ARCHIVE_LOG_LIMIT_BONUS,
  ARCHIVE_VICTORY_DAY,
  EQUIPMENT_SLOT_LABELS,
  EQUIPMENT_SLOTS,
  STUDENTS,
  DIALOGUES,
  ZONES,
  WORLD_REGIONS,
  TRIBE_PROJECTS,
  TRIBE_JOBS,
  RIVAL_TRIBES,
  SEASONS,
  ITEMS,
  RECIPES,
  TECH_TREE,
  TECHNOLOGY_TREE,
  CIVIC_TREE,
  TECH_TIER_DEFS,
  CIVIC_TIER_DEFS,
  PERK_DEFS,
  WEATHER,
  DIFFICULTY_PRESETS,
  clamp,
  difficultyRows,
  initExplorationState,
  initDiplomacyState,
  initProjectState,
  initResearchState,
  initCivicState,
  initTribeState,
  rollWeather,
  seasonForDay,
} from './primitiveArchiveData';

function perkLevel(meta, perkId) {
  return Math.max(0, Number(meta?.ownedPerks?.[perkId] || 0));
}

const SHOP_PERK_USE_LIMITS = Object.freeze({ carefulGather: 3, researchNotes: 10 });
const CAREFUL_GATHER_BASIC_RESOURCES = new Set(['wood', 'stone', 'fiber', 'berry', 'clay', 'herb', 'flint']);

function normalizedShopPerkUses(raw = {}) {
  return Object.fromEntries(Object.entries(SHOP_PERK_USE_LIMITS).map(([key, limit]) => {
    const value = raw?.[key];
    return [key, Number.isInteger(value) && value >= 0 && value <= limit ? value : limit];
  }));
}

function normalizeShopPerks(raw) {
  const valid = raw && typeof raw === 'object' && !Array.isArray(raw) && raw.version === 1;
  return {
    version: 1,
    codes: valid ? normalizeGameplayPerkCodes(raw.codes, 'primitive-archive') : [],
    uses: valid ? normalizedShopPerkUses(raw.uses) : { carefulGather: 0, researchNotes: 0 },
  };
}

function shopPerkHas(state, code) {
  return Array.isArray(state?.shopPerks?.codes) && state.shopPerks.codes.includes(code);
}

function spendShopPerkUse(state, key) {
  const uses = normalizedShopPerkUses(state?.shopPerks?.uses);
  const limit = SHOP_PERK_USE_LIMITS[key];
  if (!limit || uses[key] >= limit) return state;
  return { ...state, shopPerks: { ...normalizeShopPerks(state.shopPerks), uses: { ...uses, [key]: uses[key] + 1 } } };
}

const DEVELOPER_ACTION_IDS = ['gather', 'hunt', 'craft', 'logging', 'herbal', 'trap', 'farm', 'herd', 'fish', 'mine', 'quarry'];

// `used` stays true for the rest of a run once any developer adjustment has been
// active, so a run cannot switch the tools off just before settling and still
// earn perk points or a run record.
function normalizeDeveloperTools(value = {}) {
  const rawBonuses = value?.actionBonuses && typeof value.actionBonuses === 'object' ? value.actionBonuses : {};
  const actionBonuses = Object.fromEntries(DEVELOPER_ACTION_IDS.map((actionId) => [
    actionId,
    clamp(Number(rawBonuses[actionId] || 0), -0.5, 0.5),
  ]));
  const enabled = Boolean(value?.enabled);
  const guaranteedSuccess = Boolean(value?.guaranteedSuccess);
  const unlockSpecializedActions = Boolean(value?.unlockSpecializedActions);
  const adjusting = enabled && (
    guaranteedSuccess
    || unlockSpecializedActions
    || Object.values(actionBonuses).some((bonus) => bonus !== 0)
  );
  return {
    enabled,
    guaranteedSuccess,
    unlockSpecializedActions,
    actionBonuses,
    used: Boolean(value?.used) || adjusting,
  };
}

let fallbackRunSequence = 0;

function freshRunId() {
  const crypto = globalThis.crypto;
  if (typeof crypto?.randomUUID === 'function') return `pa-${crypto.randomUUID()}`;
  if (typeof crypto?.getRandomValues === 'function') {
    const entropy = crypto.getRandomValues(new Uint32Array(4));
    return `pa-${Array.from(entropy, (value) => value.toString(16).padStart(8, '0')).join('')}`;
  }
  fallbackRunSequence += 1;
  return `pa-${Date.now().toString(36)}-${fallbackRunSequence.toString(36)}`;
}

export function createNewState(options = {}) {
  return createInitialState(options);
}

function createInitialState(options = {}, weather) {
  const now = options.now || new Date().toISOString();
  const rng = options.rng || Math.random;
  const meta = initMetaState(options.meta);
  const difficulty = difficultyKey(options.difficulty);
  const preset = difficultyPreset(difficulty);
  const difficultyBrief = `난이도 ${preset.label} · AP ${preset.apMax} · 허기 ${Math.round(Number(preset.hungerMultiplier || 1) * 100)}% · 추위 ${Math.round(Number(preset.coldMultiplier || 1) * 100)}%${Number(preset.actionChanceBonus || 0) > 0 ? ` · 성공 +${Math.round(Number(preset.actionChanceBonus) * 100)}%p` : ''}`;
  const party = makeParty(options.founderIds);
  const inventory = Object.entries(preset.startInventory || {}).reduce((acc, [itemId, qty]) => ({
    ...acc,
    [itemId]: Math.max(0, Number(acc[itemId] || 0) + Number(qty || 0)),
  }), { wood: 2, stone: 2, fiber: 2, berry: 2 });
  const base = {
    runId: options.runId || freshRunId(),
    startedAt: now,
    updatedAt: now,
    difficulty,
    day: 1,
    ap: preset.apMax,
    apMax: preset.apMax,
    weather: weather || rollWeather(1, rng),
    party,
    inventory,
    equipment: initEquipmentForParty(party),
    camp: { fireLevel: 0, shelterLevel: 0, workbenchLevel: 0, archiveRoomLevel: 0, scribeDeskLevel: 0, libraryShelfLevel: 0, fuel: 0 },
    counters: { autoDays: 0, gather: 0, hunt: 0, craft: 0, logging: 0, herbal: 0, trap: 0, farm: 0, herd: 0, fish: 0, mine: 0, quarry: 0, survey: 0, patrol: 0, treatment: 0, festival: 0, season_plan: 0, drill: 0, debate: 0, irrigation: 0, kiln: 0, weave: 0, smelt: 0, forge: 0, mill: 0, market: 0, preserve: 0, road: 0, trade_route: 0, settlement: 0, voyage: 0, camp: 0, meals: 0, events: 0 },
    eventChains: [],
    exploration: initExplorationState(),
    projects: initProjectState(),
    tribe: initTribeState(),
    diplomacy: initDiplomacyState(),
    research: initResearchState(),
    civics: initCivicState(),
    meta,
    devTools: normalizeDeveloperTools(options.devTools),
    shopPerks: normalizeShopPerks({ version: 1, codes: options.shopPerkCodes, uses: { carefulGather: 0, researchNotes: 0 } }),
    log: [`Day 1: ${difficultyBrief} 규칙으로 원시 지대에 도착했습니다. 파티의 첫 목표는 식량과 캠프 확보입니다.`],
    ended: false,
    victory: false,
  };
  base.founderHistory = createFounderHistory({ party, day: base.day, runId: base.runId });
  base.lineage = createLineage({ party, day: base.day, runId: base.runId, mode: options.lineageMode || 'hybrid' });
  base.ancestralFaith = options.lineageMode === 'legacy'
    ? normalizeAncestralFaith(undefined, base) : createAncestralFaith(base);
  base.projectTradition = createProjectTradition(base);
  return applyOwnedPerks(base, meta);
}

export function normalizeState(value) {
  if (value && !isValidAnnualTradeRouteState(value)) throw new RangeError('Invalid annual trade route');
  if (value && Object.hasOwn(value, 'calendar') && !isValidAnnualCalendar(value.calendar, value)) throw new RangeError('Invalid annual calendar');
  if (value && !isValidAnnualHarvestState(value)) throw new RangeError('Invalid annual harvest record');
  if (value && !isValidAnnualOutpostState(value)) throw new RangeError('Invalid annual outpost');
  if (value && !isValidMonumentLegacyState(value)) throw new RangeError('Invalid monument legacy');
  const weather = value && typeof value === 'object' && value.weather && typeof value.weather === 'object'
    ? value.weather : undefined;
  const base = createInitialState({}, weather);
  if (!value || typeof value !== 'object') return base;
  let civics = normalizeCivics(value.civics, value.research);
  const normalizedResearch = normalizeResearch(value.research);
  let research = {
    ...normalizedResearch,
    completed: { ...normalizedResearch.completed, ...civics.completed },
  };
  ({ research, civics } = normalizeAcademicSelections(research, civics));
  const exploration = normalizeExplorationState(value.exploration);
  const projects = normalizeProjectState(value.projects);
  const tribe = normalizeTribeState(value.tribe);
  const normalizedDiplomacy = normalizeDiplomacyState(value.diplomacy);
  const diplomacy = {
    ...normalizedDiplomacy,
    contacts: Object.fromEntries(RIVAL_TRIBES.map((rival) => [rival.id, {
      ...normalizedDiplomacy.contacts[rival.id],
      known: Boolean(normalizedDiplomacy.contacts[rival.id]?.known || exploration.revealed?.[rival.homeRegionId]),
    }])),
  };
  const meta = initMetaState(value.meta);
  const difficulty = difficultyKey(value.difficulty || base.difficulty);
  const preset = difficultyPreset(difficulty);
  const party = (Array.isArray(value.party) && value.party.length ? value.party : base.party).map((member) => ({
    ...member,
    hp: clamp(Number(member.hp ?? 100), 0, 100),
    hunger: clamp(Number(member.hunger ?? 12), 0, 100),
    stamina: clamp(Number(member.stamina ?? 100), 0, 100),
    bodyTemp: clamp(Number(member.bodyTemp ?? 37), 25, 39),
  }));
  const camp = value.camp && typeof value.camp === 'object'
    ? {
      ...base.camp,
      ...value.camp,
      archiveRoomLevel: clamp(Number(value.camp.archiveRoomLevel || 0), 0, 1),
      scribeDeskLevel: clamp(Number(value.camp.scribeDeskLevel || 0), 0, 1),
      libraryShelfLevel: clamp(Number(value.camp.libraryShelfLevel || 0), 0, 1),
    }
    : base.camp;
  const founderHistory = normalizeFounderHistory(value.founderHistory, { party, day: value.day || base.day, runId: value.runId || base.runId });
  const lineage = normalizeLineage(value.lineage, { party, day: value.day || base.day, runId: value.runId || base.runId, calendar: value.calendar });
  const ancestralFaith = normalizeAncestralFaith(value.ancestralFaith, { ...value, party, founderHistory, lineage, day: value.day || base.day, runId: value.runId || base.runId });
  const projectTradition = normalizeProjectTradition(value.projectTradition, { ...value, party, founderHistory, lineage, ancestralFaith,
    day: value.day || base.day, runId: value.runId || base.runId });
  return {
    ...base,
    ...value,
    difficulty,
    ap: clamp(Number(value.ap ?? preset.apMax), 0, Math.max(1, Number(value.apMax || preset.apMax))),
    apMax: Math.max(1, Number(value.apMax || preset.apMax)),
    weather: value.weather && typeof value.weather === 'object' ? value.weather : base.weather,
    party,
    founderHistory,
    lineage,
    ancestralFaith,
    projectTradition,
    inventory: value.inventory && typeof value.inventory === 'object' ? value.inventory : base.inventory,
    equipment: normalizeEquipment(value.equipment, party),
    camp,
    counters: value.counters && typeof value.counters === 'object' ? { ...base.counters, ...value.counters } : base.counters,
    eventChains: normalizeEventChains(value.eventChains || base.eventChains, Number(value.day || base.day || 1)),
    exploration,
    projects,
    tribe,
    diplomacy,
    research,
    civics,
    meta,
    devTools: normalizeDeveloperTools(value.devTools),
    shopPerks: normalizeShopPerks(value.shopPerks),
    log: Array.isArray(value.log) ? value.log.slice(0, logCapacity({ ...base, ...value, camp })) : base.log,
    victory: Boolean(value.victory),
  };
}
const DEVELOPER_ACTION_LABELS = {
  gather: '\uCC44\uC9D1',
  hunt: '\uC0AC\uB0E5',
  craft: '\uC81C\uC791',
  logging: '\uBC8C\uBAA9',
  herbal: '\uC57D\uCD08 \uCC44\uC9D1',
  trap: '\uB36B \uC0AC\uB0E5',
  farm: '\uB18D\uC5C5',
  herd: '\uBAA9\uCD95',
  fish: '\uC5B4\uB85C',
  mine: '\uCC44\uAD11',
  quarry: '\uCC44\uC11D',
};

const DEVELOPER_ACTION_ICONS = {
  gather: 'primitive-gather',
  hunt: 'primitive-hunt',
  craft: 'primitive-craft',
  logging: 'primitive-logging',
  herbal: 'primitive-herbalism',
  trap: 'primitive-trapping',
  farm: 'primitive-farm',
  herd: 'primitive-herd',
  fish: 'primitive-fishing',
  mine: 'primitive-mining',
  quarry: 'primitive-quarry',
};

export function developerToolsSummary(state) {
  const devTools = normalizeDeveloperTools(state?.devTools);
  return {
    ...devTools,
    rows: DEVELOPER_ACTION_IDS.map((actionId) => ({
      id: actionId,
      label: DEVELOPER_ACTION_LABELS[actionId],
      action: DEVELOPER_ACTION_ICONS[actionId],
      value: Number(devTools.actionBonuses[actionId] || 0),
      valuePct: Math.round(Number(devTools.actionBonuses[actionId] || 0) * 100),
    })),
  };
}

export function updateDeveloperToolsAction(state, patch = {}) {
  const current = normalizeState(state);
  const devTools = normalizeDeveloperTools({
    ...current.devTools,
    ...patch,
    actionBonuses: { ...current.devTools.actionBonuses, ...(patch.actionBonuses || {}) },
  });
  return { ...current, devTools };
}
export function resetDeveloperToolsAction(state) {
  const current = normalizeState(state);
  return { ...current, devTools: normalizeDeveloperTools({ used: current.devTools.used }) };
}



export function getPartyCap(state) {
  const current = normalizeState(state);
  return 3
    + (hasTechPassive(current, 'PARTY_CAP_UP') ? 1 : 0)
    + (hasTechPassive(current, 'PARTY_CAP_UP_2') ? 1 : 0)
    + (hasTechPassive(current, 'CIVIC_LAW_PARTY_CAP_UP') ? 1 : 0)
    + (hasTechPassive(current, 'FEUDAL_PARTY_CAP_UP') ? 1 : 0)
    + (hasTechPassive(current, 'ESTATES_PARTY_CAP_UP') ? 1 : 0)
    + (hasTechPassive(current, 'STANDING_ARMY_PARTY_CAP_UP') ? 1 : 0)
    + (hasTechPassive(current, 'SOCIAL_CONTRACT_PARTY_CAP_UP') ? 1 : 0)
    + Math.ceil(passiveStackCount(current, 'MODERN_MILITARY_CIVIC_STACK') / 2);
}

function makePartyMember(student) {
  return {
    ...student,
    hp: 100,
    hunger: 12,
    stamina: 100,
    bodyTemp: 37,
  };
}

export function recruitablePartyRows(state) {
  const current = normalizeState(state);
  const joinedIds = new Set([...current.party.map((member) => member.id),
    ...(current.lineage?.mode === 'hybrid' ? current.lineage.members.map(member => member.actorId) : [])]);
  const partyCap = getPartyCap(current);
  return STUDENTS
    .filter((student) => !joinedIds.has(student.id))
    .map((student) => ({
      ...student,
      canRecruit: !current.ended && current.party.length < partyCap
        && (current.lineage.mode !== 'hybrid' || current.lineage.members.length + current.lineage.prepared.length < LINEAGE_RULES.memberLimit),
      partyCap,
      currentPartySize: current.party.length,
    }));
}

export function recruitPartyMemberAction(state, studentId = '') {
  const current = normalizeState(state);
  if (current.ended) return addLog(current, '종료된 런에는 대원을 합류시킬 수 없습니다. 새 런을 시작해 주세요.');
  const partyCap = getPartyCap(current);
  if (current.party.length >= partyCap) {
    return addLog(current, `파티 인원이 이미 최대입니다. (${current.party.length}/${partyCap})`);
  }
  if (current.lineage.mode === 'hybrid' && current.lineage.members.length + current.lineage.prepared.length >= LINEAGE_RULES.memberLimit) {
    return addLog(current, '생애 기록 정원에 도달하여 새 대원을 합류시킬 수 없습니다.');
  }

  const joinedIds = new Set([...current.party.map((member) => member.id),
    ...(current.lineage?.mode === 'hybrid' ? current.lineage.members.map(member => member.actorId) : [])]);
  const student = studentId
    ? STUDENTS.find((entry) => entry.id === studentId)
    : STUDENTS.find((entry) => !joinedIds.has(entry.id));
  if (!student) return addLog(current, '합류시킬 학생 후보가 없습니다.');
  if (joinedIds.has(student.id)) return addLog(current, `${topicParticle(student.name)} 이미 파티에 있습니다.`);

  const member = makePartyMember(student);
  const party = [...current.party, member];
  const next = observeLineageArrival({
    ...current,
    party,
    equipment: normalizeEquipment(current.equipment, party),
  }, member);
  return addLog({ ...next, founderHistory: normalizeFounderHistory(next.founderHistory, next) },
    `${member.name} 파티 합류. (파티 ${party.length}/${partyCap})`);
}

export function prepareSuccessorAction(state, actorId, options = {}) {
  const current = state;
  const result = prepareLineageSuccessor(current, actorId);
  if (!result.ok) return addLog(current, result.reason);
  const recorded = recordFounderDeed(result.state, { actorId, kind: 'project', success: true, target: 'successor_preparation' });
  return afterAction(addLog(recorded, result.message), actorId, 4, 1, options);
}

export function retireFounderAction(state, actorId) {
  const current = state;
  const result = retireLineageActor(current, actorId);
  return addLog(result.ok ? result.state : current, result.ok ? result.message : result.reason);
}

export function ancestralRiteAction(state, actorId, founderId, domain) {
  const current = state;
  const result = runAncestralRite(current, { actorId, founderId, domain });
  // The offering consumes real stock; it is not a free research/action turn.
  return addLog(result.ok ? result.state : current, result.ok ? result.message : result.reason);
}

export function itemName(id) {
  return ITEMS[id]?.name || id;
}

export function logCapacity(state) {
  return BASE_LOG_LIMIT
    + (Number(state?.camp?.archiveRoomLevel || 0) > 0 ? ARCHIVE_LOG_LIMIT_BONUS : 0)
    + (hasTechPassive(state, 'ARCHIVE_LOG_UP') ? 40 : 0)
    + (hasTechPassive(state, 'ARCHIVE_LOG_UP_2') ? 80 : 0)
    + (hasTechPassive(state, 'CHRONICLE_LOG_UP') ? 80 : 0)
    + (hasTechPassive(state, 'COPPERPLATE_CULTURE_UP') ? 80 : 0)
    + passiveStackCount(state, 'MODERN_MEDIA_TECH_STACK') * 20
    + passiveStackCount(state, 'MODERN_MEDIA_CIVIC_STACK') * 30;
}

export function addLog(state, message) {
  return {
    ...state,
    log: [`${isAnnualMode(state) ? `Year ${state.calendar.completedYears}` : `Day ${state.day}`}: ${message}`, ...state.log].slice(0, logCapacity(state)),
    updatedAt: new Date().toISOString(),
  };
}

function pickDialogue(actorId, action, result = 'success', rng = Math.random) {
  const pack = DIALOGUES[actorId] || DIALOGUES.shiroko;
  const entry = pack?.[action];
  const lines = Array.isArray(entry) ? entry : entry?.[result];
  if (!Array.isArray(lines) || !lines.length) return '';
  return lines[Math.floor(rng() * lines.length) % lines.length];
}

function addDialogueLog(state, actorId, action, result = 'success', rng = Math.random) {
  const actor = getActor(state, actorId);
  const line = pickDialogue(actorId, action, result, rng);
  if (!line) return state;
  return addLog(state, `${actor?.name || '학생'}: "${line}"`);
}

export function spendResources(inventory, requires) {
  const next = { ...inventory };
  Object.entries(requires).forEach(([id, qty]) => {
    next[id] = Math.max(0, Number(next[id] || 0) - Number(qty || 0));
  });
  return next;
}

export function addItems(inventory, entries) {
  const next = { ...inventory };
  entries.forEach(([id, qty]) => {
    if (!qty) return;
    next[id] = Number(next[id] || 0) + Number(qty || 0);
  });
  return next;
}

export function hasResources(inventory, requires) {
  return Object.entries(requires).every(([id, qty]) => Number(inventory[id] || 0) >= Number(qty || 0));
}

function materialRequirementRows(inventory = {}, requires = {}) {
  return Object.entries(requires).map(([id, required]) => {
    const current = Number(inventory[id] || 0);
    const target = Number(required || 0);
    return {
      id,
      name: itemName(id),
      current,
      required: target,
      met: current >= target,
    };
  });
}

function materialRequirementText(rows = []) {
  return rows.map((row) => `${row.name} ${row.current}/${row.required}`).join(' · ');
}

function getTech(techId) {
  return TECH_TREE.find((tech) => tech.id === techId) || null;
}

function getTechnology(techId) {
  return TECHNOLOGY_TREE.find((tech) => tech.id === techId) || null;
}

function getCivic(civicId) {
  return CIVIC_TREE.find((civic) => civic.id === civicId) || null;
}

function prereqsMet(research, tech) {
  return (tech?.prereqs || []).every((techId) => research.completed?.[techId]);
}

function missingPrereqNames(research, tech) {
  return (tech?.prereqs || [])
    .filter((techId) => !research.completed?.[techId])
    .map((techId) => getTech(techId)?.name || techId);
}

const RESEARCH_CAMP_LABELS = {
  fire: '모닥불',
  shelter: '대피소',
  workbench: '작업대',
  archive_room: '기록실',
  scribe_desk: '필사대',
  library_shelf: '서가',
};

const RESEARCH_ACTION_LABELS = {
  gather: '채집',
  hunt: '사냥',
  craft: '제작',
  camp: '캠프',
  rest: '휴식',
  eat: '식사',
  research: '연구',
  logging: '벌목',
  herbal: '약초 채집',
  trap: '덫 사냥',
  farm: '농업',
  herd: '목축',
  fish: '어로',
  mine: '채광',
  quarry: '채석',
  survey: '지도 답사',
  patrol: '순찰',
  treatment: '치료',
  festival: '축제',
  season_plan: '계절 대비',
  drill: '훈련 태세',
  debate: '학술 토론',
  irrigation: '관개 정비',
  kiln: '가마 굽기',
  weave: '방직',
  smelt: '제련',
  forge: '단조',
  mill: '제분',
  market: '시장 거래',
  preserve: '식량 보존',
  road: '도로 정비',
  trade_route: '교역로 개설',
  settlement: '정착지 확장',
  voyage: '항해 답사',
};

function recipeName(recipeId) {
  return RECIPES.find((recipe) => recipe.id === recipeId)?.name || recipeId;
}

function recipeUnlockTech(recipeId) {
  return TECH_TREE.find((tech) => (tech.unlocks?.recipes || []).includes(recipeId)) || null;
}

function canPrototypeRecipeForEureka(research, tech, recipeId) {
  const eureka = tech?.eureka || {};
  return eureka.type === 'recipeCraft'
    && eureka.recipeId === recipeId
    && prereqsMet(research, tech);
}

export function recipeUnlockInfo(state, recipeId) {
  const research = normalizeResearch(state?.research);
  const recipe = RECIPES.find((row) => row.id === recipeId) || null;
  if (!recipe) {
    return {
      recipe: null,
      unlocked: false,
      prototype: false,
      techId: '',
      techName: '',
      statusLabel: '알 수 없는 레시피',
      lockedReason: '선택한 제작 레시피를 찾을 수 없습니다.',
    };
  }

  const tech = recipeUnlockTech(recipe.id);
  if (!tech) {
    return {
      recipe,
      unlocked: true,
      prototype: false,
      techId: '',
      techName: '',
      statusLabel: '기본 제작',
      lockedReason: '',
    };
  }

  const completed = Boolean(research.completed?.[tech.id]);
  const prototype = !completed && canPrototypeRecipeForEureka(research, tech, recipe.id);
  const unlocked = completed || prototype;
  const missing = missingPrereqNames(research, tech);
  return {
    recipe,
    unlocked,
    prototype,
    techId: tech.id,
    techName: tech.name,
    statusLabel: completed ? `${tech.name} 완료` : prototype ? `${tech.name} 시제품` : `${tech.name} 필요`,
    lockedReason: unlocked
      ? ''
      : missing.length
        ? `${topicParticle(recipe.name)} ${tech.name} 연구 계열 제작물입니다. 먼저 선행 연구 ${objectParticle(missing.join(', '))} 완료하세요.`
        : `${topicParticle(recipe.name)} ${tech.name} 연구 완료 후 제작할 수 있습니다.`,
  };
}

export function recipeRows(state) {
  return RECIPES.map((recipe) => {
    const materialRows = materialRequirementRows(state?.inventory, recipe.requires);
    return {
      ...recipe,
      ...recipeUnlockInfo(state, recipe.id),
      materialRows,
      materialsReady: materialRows.every((row) => row.met),
      materialText: materialRequirementText(materialRows),
    };
  });
}

function passiveLabel(passiveId) {
  const labels = {
    GATHER_SUCCESS_UP: '채집 성공률',
    HUNT_SUCCESS_UP: '사냥 성공률',
    CRAFT_SUCCESS_UP: '제작 성공률',
    COOKING_RECOVERY_UP: '요리 회복',
    REST_HEAL_UP: '휴식 회복',
    RESEARCH_NOTE_UP: '일일 연구',
    HUNT_RISK_DOWN: '사냥 위험 감소',
    BOW_HUNT_UP: '활 사냥 보정',
    CAMP_SCORE_UP: '캠프 점수',
    PARTY_CAP_UP: '파티 정원',
    RESEARCH_POINT_BONUS: '연구 보너스',
    ARCHIVE_LOG_UP: '로그 저장량',
    BOOK_SYSTEM_UNLOCK: '책 시스템',
    BOOK_BONUS_UP: '책 보너스',
    RESEARCH_POINT_BONUS_2: '상위 연구 보너스',
    STORAGE_RATIONS_UP: '보존식 효율',
    ADVANCED_CRAFT_UP: '정밀 제작',
    OBSIDIAN_HUNT_UP: '흑요석 사냥',
    MEGAFAUNA_RISK_DOWN: '대형 사냥 위험 감소',
    TABLET_RESEARCH_UP: '기록판 연구',
    WEATHER_LORE_UP: '날씨 해석',
    CAMP_FUEL_SAVER: '연료 절약',
    COOKING_RECOVERY_UP_2: '화덕 조리 보너스',
    ZONE_SELECTION: '행동 구역 선택',
    WEATHER_FORECAST_UP: '날씨 예측',
    ADVANCED_CRAFT_UP_2: '상위 정밀 제작',
    MYSTIC_RECOVERY_UP: '의식 회복',
    HUNT_RISK_DOWN_2: '사냥 위험 추가 감소',
    STATE_RESEARCH_UP: '조직 연구',
    PARTY_CAP_UP_2: '파티 정원 추가',
    REST_HEAL_UP_2: '휴식 회복 추가',
    RESOURCE_YIELD_UP: '행동 수익 증가',
    ARCHIVE_LOG_UP_2: '역사 로그 확장',
    RESEARCH_POINT_BONUS_3: '수학 연구 보너스',
    EUREKA_BONUS_UP: '유레카 보너스 강화',
    CAMP_ACTION_STAMINA_DOWN: '캠프 행동 피로 감소',
    WEATHER_DAMAGE_DOWN: '날씨 피해 감소',
    RARE_YIELD_UP: '희귀 자원 발견',
    HUNT_RISK_DOWN_3: '사냥 위험 대폭 감소',
    WEATHER_LORE_UP_2: '천문 기후 보정',
    RARE_YIELD_UP_2: '희귀 자원 정밀 발견',
    FORECAST_DETAIL_UP: '기대수익 정밀도',
    HUNT_SUCCESS_UP_2: '사냥 성공률 추가',
    WEATHER_DAMAGE_DOWN_2: '날씨 피해 추가 감소',
    CAMP_SCORE_UP_2: '캠프 점수 추가',
    RIVER_YIELD_UP: '강가 수익 증가',
    RIVER_YIELD_UP_2: '강가 수익 추가 증가',
    SHIPBUILDING_RIVER_UP: '조선 강가 수익 증가',
    PLANT_YIELD_UP: '식물 자원 수익 증가',
    PLANT_YIELD_UP_2: '식물 자원 수익 추가 증가',
    ANIMAL_YIELD_UP: '동물 자원 수익 증가',
    MINERAL_YIELD_UP: '광물 발견 증가',
    ADVANCED_CRAFT_UP_3: '금속 정밀 제작',
    RESEARCH_POINT_BONUS_4: '고전 연구 보너스',
    INSPIRATION_BONUS_UP: '영감 보너스 강화',
    DRAMA_SCORE_UP: '드라마 기록 점수',
    ART_SCORE_UP: '미술 기록 점수',
    REST_HEAL_UP_3: '음악 휴식 회복',
    HUNT_SUCCESS_UP_3: '기마 사냥 성공률',
    IRON_CRAFT_UP: '철제 제작 성공률',
    RESOURCE_YIELD_UP_2: '화폐 자원 수익 증가',
    ROAD_RESOURCE_UP: '도로 운반 수익 증가',
    CLASSICAL_MEDICINE_UP: '고전 의학 회복 보너스',
    LEVER_CRAFT_UP: '지레 제작 보정',
    CROP_CALENDAR_YIELD_UP: '경작력 채집 보정',
    AQUEDUCT_RESOURCE_UP: '수도교 자원 수익 증가',
    QUENCHING_CRAFT_UP: '담금질 제작 보정',
    HULL_RIVER_UP: '선체 골조 수변 수익',
    SURGICAL_RECOVERY_UP: '외과 도구 회복 보너스',
    REPUBLIC_COUNCIL_CP_UP: '공화정 사회 제도 보너스',
    CIVIC_RITUAL_RECOVERY_UP: '시민 의례 회복 보너스',
    PUBLIC_DEBATE_INSPIRATION_UP: '공개 토론 영감 강화',
    ATHLETIC_MORALE_UP: '경기 제전 공동체 보너스',
    RHETORIC_CULTURE_UP: '수사학 문화 보너스',
    CIVIC_LAW_PARTY_CAP_UP: '시민법 파티 정원',
    IMPERIAL_ADMIN_AUTO_UP: '제국 행정 자동 연구 보너스',
    CLASSICAL_EDUCATION_RESEARCH_UP: '고전 교육 연구 보너스',
    THREE_FIELD_YIELD_UP: '삼포농법 수익 증가',
    BLOOMERY_CRAFT_UP: '괴철로 제작 보정',
    LATEEN_RIVER_UP: '삼각돛 수변 수익 증가',
    HERBAL_MEDICINE_UP: '약초 의학 회복',
    MONASTIC_RECOVERY_UP: '수도 규율 회복',
    FEUDAL_PARTY_CAP_UP: '봉건 파티 정원',
    EPIC_CULTURE_UP: '서사 문화 증가',
    HEAVY_PLOUGH_YIELD_UP: '중경 식물 수익 증가',
    STEEL_CRAFT_UP: '강철 도구 제작 보정',
    WATERMILL_RESEARCH_UP: '수차 연구 보너스',
    NAVIGATION_RIVER_UP: '항해 수변 수익 증가',
    SCHOLASTIC_RESEARCH_UP: '스콜라 연구 보너스',
    CHIVALRY_HUNT_UP: '기사도 사냥 보정',
    COURT_CULTURE_UP: '궁정 문화 증가',
    CROP_ROTATION_YIELD_UP: '윤작 식물 수익 증가',
    MECHANICAL_CLOCK_RESEARCH_UP: '시계 연구 보너스',
    MASONRY_WEATHER_DOWN: '석조 기후 피해 감소',
    CHAINMAIL_RISK_DOWN: '사슬 갑옷 부상 감소',
    CATHEDRAL_RESEARCH_UP: '성당 학교 연구 보너스',
    GUILD_YIELD_UP: '길드 자원 수익 증가',
    CHRONICLE_LOG_UP: '연대기 로그 확장',
    PAPER_RESEARCH_UP: '제지 연구 보너스',
    OPTICAL_SCIENCE_RARE_UP: '광학 희귀 발견 증가',
    WINDMILL_RESOURCE_UP: '풍차 자원 수익 증가',
    CASTLE_DEFENSE_UP: '성곽 방어 보정',
    NATURAL_PHILOSOPHY_EUREKA_UP: '자연 철학 유레카 강화',
    MILITARY_ORDER_RISK_DOWN: '기사단 부상 감소',
    SACRED_MUSIC_RECOVERY_UP: '성가 회복과 문화',
    PRINTING_RESEARCH_UP: '목판 인쇄 연구 보너스',
    MEDIEVAL_MEDICINE_UP: '중세 의학 회복',
    ADVANCED_METALLURGY_CRAFT_UP: '고급 제철 제작 보정',
    OCEAN_NAVIGATION_YIELD_UP: '원양 항해 수변 수익',
    UNIVERSITY_RESEARCH_UP: '대학 연구 보너스',
    URBAN_CAMP_SCORE_UP: '도시 캠프 점수',
    ROMANCE_INSPIRATION_UP: '기사 문학 영감 강화',
    MECHANICAL_ENGINEERING_UP: '기계 공학 제작·작업 보정',
    PLATE_ARMOR_RISK_DOWN: '판금 갑옷 부상 감소',
    DEEP_WATER_SHIPBUILDING_UP: '원양 조선 수변 수익',
    IMPROVED_AGRICULTURE_YIELD_UP: '개량 농업 수익 증가',
    HUMANISM_BREAKTHROUGH_UP: '인문주의 발견 보너스',
    ESTATES_PARTY_CAP_UP: '의회 파티 정원',
    CODIFIED_THEOLOGY_RECOVERY_UP: '교리 회복과 문화',
    MOVABLE_TYPE_RESEARCH_UP: '활판 인쇄 연구 보너스',
    GUNPOWDER_HUNT_UP: '화약 사냥 보정',
    ANATOMY_RECOVERY_UP: '해부학 회복 보너스',
    OCEANIC_MAP_RARE_UP: '대양 지도 희귀 발견',
    ARQUEBUS_HUNT_UP: '조총 사냥 보정',
    PRINT_WORKSHOP_RESEARCH_UP: '인쇄 공방 연구 보너스',
    BOTANY_GATHER_UP: '식물 분류 채집 보정',
    CELESTIAL_NAVIGATION_RARE_UP: '천문 항법 희귀 발견',
    TRACE_FORT_DAMAGE_DOWN: '성형 요새 피해 감소',
    MICROSCOPY_RARE_UP: '현미경 희귀 발견',
    DRAINAGE_RESOURCE_UP: '배수 펌프 자원 수익',
    NEW_CROP_YIELD_UP: '신작물 재배 수익',
    SCIENTIFIC_METHOD_EUREKA_UP: '과학적 방법 유레카 강화',
    GALLEON_RIVER_UP: '갤리온 수변 수익',
    FIELD_ARTILLERY_HUNT_UP: '야전 포병 사냥 보정',
    PHARMACOPOEIA_RECOVERY_UP: '약전 회복 보너스',
    STEAM_PUMP_RESOURCE_UP: '증기 펌프 자원 수익',
    PRECISION_CLOCK_RESEARCH_UP: '정밀 시계 연구 보너스',
    SEED_SELECTION_YIELD_UP: '종자 선별 수익',
    COPPERPLATE_CULTURE_UP: '동판 인쇄 문화 보너스',
    EARLY_STEAM_ENGINE_PRODUCTION_UP: '초기 증기기관 생산 보정',
    CLASSICAL_MECHANICS_RESEARCH_UP: '고전 역학 연구 보너스',
    SHIP_OF_LINE_DEFENSE_UP: '전열함 방어 보정',
    MODERN_AGRONOMY_YIELD_UP: '근대 농학 수익',
    REFORMATION_CULTURE_UP: '종교 개혁 문화 보너스',
    RENAISSANCE_HUMANISM_BREAKTHROUGH_UP: '르네상스 인문주의 발견 보너스',
    STANDING_ARMY_PARTY_CAP_UP: '상비군 파티 정원',
    EMPIRICISM_EUREKA_UP: '경험 철학 유레카 강화',
    PATRONAGE_CULTURE_UP: '후원 문화 보너스',
    TOLERANCE_RECOVERY_UP: '교파 공존 회복 보너스',
    BUREAUCRACY_AUTO_RESEARCH_UP: '관료제 자동 연구 보너스',
    MARITIME_LAW_RESOURCE_UP: '해양법 수변 수익',
    MILITARY_REVOLUTION_HUNT_UP: '군사 혁신 사냥 보정',
    SCIENTIFIC_SOCIETY_RESEARCH_UP: '과학 학회 연구 보너스',
    PUBLIC_SPHERE_INSPIRATION_UP: '공론장 영감 강화',
    POOR_RELIEF_RECOVERY_UP: '빈민 구휼 회복 보너스',
    ENLIGHTENED_THEOLOGY_CULTURE_UP: '계몽 신학 문화 보너스',
    SOCIAL_CONTRACT_PARTY_CAP_UP: '사회 계약 파티 정원',
    PROFESSIONAL_OFFICERS_RISK_DOWN: '직업 장교단 위험 감소',
    ENLIGHTENMENT_BREAKTHROUGH_UP: '계몽주의 발견 보너스',
    CONSTITUTIONAL_ASSEMBLY_SCORE_UP: '입헌 의회 기록 점수',
    PUBLIC_HEALTH_RECOVERY_UP: '공중 보건 회복 보너스',
    MODERN_ENGINEERING_TECH_STACK: '산업 공학 누적 보너스',
    MODERN_SCIENCE_TECH_STACK: '근대 과학 누적 보너스',
    MODERN_SURVIVAL_TECH_STACK: '근대 생존 기술 누적 보너스',
    MODERN_MILITARY_TECH_STACK: '근대 군사 기술 누적 보너스',
    MODERN_MEDIA_TECH_STACK: '근대 기록 기술 누적 보너스',
    MODERN_MEDICAL_TECH_STACK: '근대 의료 기술 누적 보너스',
    MODERN_ENGINEERING_CIVIC_STACK: '산업 제도 누적 보너스',
    MODERN_SCIENCE_CIVIC_STACK: '전문 학술 제도 누적 보너스',
    MODERN_SURVIVAL_CIVIC_STACK: '공공 생존 제도 누적 보너스',
    MODERN_MILITARY_CIVIC_STACK: '국민 군사 제도 누적 보너스',
    MODERN_MEDIA_CIVIC_STACK: '대중 문화 제도 누적 보너스',
    MODERN_FAITH_CIVIC_STACK: '인도주의 제도 누적 보너스',
  };
  return labels[passiveId] || passiveId.replaceAll('_', ' ');
}

function researchUnlockGroups(tech) {
  const unlocks = tech?.unlocks || {};
  const actions = (unlocks.actions || []).map((actionId) => RESEARCH_ACTION_LABELS[actionId] || actionId);
  const recipes = (unlocks.recipes || []).map(recipeName);
  const items = (unlocks.items || []).map(itemName);
  const camps = (unlocks.camp || []).map((campId) => RESEARCH_CAMP_LABELS[campId] || campId);
  const passives = (unlocks.passives || []).map(passiveLabel);
  return {
    actions,
    recipes,
    items,
    camps,
    passives,
    unlockText: [
      actions.length ? `행동 ${actions.join(', ')}` : '',
      recipes.length ? `제작 ${recipes.join(', ')}` : '',
      items.length ? `아이템 ${items.join(', ')}` : '',
      camps.length ? `시설 ${camps.join(', ')}` : '',
      passives.length ? `효과 ${passives.join(', ')}` : '',
    ].filter(Boolean).join(' · ') || '기본 연구 보너스',
  };
}

function availableTechNames(research, excludeTechId = '') {
  return TECHNOLOGY_TREE
    .filter((row) => row.id !== excludeTechId && !research.completed?.[row.id] && prereqsMet(research, row))
    .sort((a, b) => Number(a.tier || 1) - Number(b.tier || 1) || a.cost - b.cost)
    .map((row) => row.name);
}

function missingPrereqMessage(research, tech) {
  const missing = missingPrereqNames(research, tech);
  const available = availableTechNames(research, tech?.id);
  const nextStep = available.length
    ? ` 지금 진행 가능한 연구는 ${available.slice(0, 3).join(', ')}입니다.`
    : ' 현재 바로 진행 가능한 다른 연구가 없습니다. 완료한 연구와 목표 선택을 다시 확인하세요.';
  const eurekaNote = tech?.eureka
    ? ` 유레카(${tech.eureka.desc})는 연구 비용을 줄이는 단서이며, 선행 연구가 끝나야 적용됩니다.`
    : '';
  return `${tech.name} 연구는 아직 잠겨 있습니다. 먼저 필요한 선행 연구: ${missing.join(', ')}.${eurekaNote}${nextStep}`;
}

const RESEARCH_SYSTEM_REQUIREMENTS = [
  { id: 'fire', label: '모닥불 Lv.1', key: 'fireLevel', target: 1 },
  { id: 'shelter', label: '대피소 Lv.1', key: 'shelterLevel', target: 1 },
  { id: 'workbench', label: '작업대 Lv.1', key: 'workbenchLevel', target: 1 },
];

const RESEARCH_ACTION_TECH_IDS = [
  'GATHERING',
  'HUNTING',
];

export function researchSystemStatus(state) {
  const research = normalizeResearch(state?.research);
  const gateRows = RESEARCH_SYSTEM_REQUIREMENTS.map((requirement) => {
    const current = Math.max(0, Number(state?.camp?.[requirement.key] || 0));
    return {
      ...requirement,
      current,
      done: current >= requirement.target,
    };
  });
  const actionGateRows = RESEARCH_ACTION_TECH_IDS.map((techId) => {
    const tech = getTech(techId);
    return {
      id: techId,
      label: tech?.name || techId,
      done: Boolean(research.completed?.[techId]),
    };
  });
  const unlocked = gateRows.every((row) => row.done);
  const actionUnlocked = unlocked && actionGateRows.every((row) => row.done);
  const completed = gateRows.filter((row) => row.done).length;
  const actionCompleted = actionGateRows.filter((row) => row.done).length;
  return {
    unlocked,
    actionUnlocked,
    completed,
    total: gateRows.length,
    actionCompleted,
    actionTotal: actionGateRows.length,
    gateRows,
    actionGateRows,
    headline: unlocked ? '부족 연구 체계가 활성화되었습니다.' : `부족 발전 ${completed}/${gateRows.length}`,
    reason: unlocked
      ? '기술을 지정하면 매 행동 턴과 하루 시작에 연구 포인트가 누적됩니다.'
      : `연구 시작 조건: ${gateRows.filter((row) => !row.done).map((row) => row.label).join(', ')}`,
    actionReason: actionUnlocked
      ? '수동 연구 행동을 사용할 수 있습니다.'
      : `T1 기초 연구 완료 시 직접 연구 해금 ${actionCompleted}/${actionGateRows.length}: ${actionGateRows.filter((row) => !row.done).map((row) => row.label).join(', ') || '완료'}`,
  };
}

export function civicsSystemStatus(state) {
  const researchStatus = researchSystemStatus(state);
  const civics = normalizeCivics(state?.civics, state?.research);
  const research = normalizeResearch(state?.research);
  const available = CIVIC_TREE.filter((civic) => (
    !civics.completed?.[civic.id] && prereqsMet(research, civic)
  )).length;
  return {
    unlocked: researchStatus.unlocked,
    actionUnlocked: researchStatus.actionUnlocked,
    completed: researchStatus.completed,
    total: researchStatus.total,
    actionCompleted: researchStatus.actionCompleted,
    actionTotal: researchStatus.actionTotal,
    gateRows: researchStatus.gateRows,
    actionGateRows: researchStatus.actionGateRows,
    available,
    headline: researchStatus.unlocked ? '부족의 사회 제도 논의가 시작되었습니다.' : researchStatus.headline,
    reason: researchStatus.unlocked
      ? '사회 제도를 지정하면 매 행동 턴과 하루 시작에 문화 포인트가 누적됩니다.'
      : researchStatus.reason.replace('연구 시작 조건', '발전 시작 조건'),
    actionReason: researchStatus.actionUnlocked
      ? '부족 회의를 열어 선택한 사회 제도를 직접 추진할 수 있습니다.'
      : researchStatus.actionReason,
  };
}

// Row builders pass `normalized` so a whole tree shares one normalized research
// (and civics) object instead of rebuilding it for every row.
function breakthroughStatusForTech(state, tech, kind, normalized = null) {
  const trigger = tech?.[kind];
  const kindLabel = kind === 'inspiration' ? '영감' : '유레카';
  if (!trigger) {
    return {
      current: 0,
      target: 0,
      done: false,
      blocked: false,
      statusLabel: `${kindLabel} 없음`,
      note: `이 기술은 별도 ${kindLabel} 조건이 없습니다.`,
      missingPrereqs: [],
    };
  }
  const research = normalized?.research || normalizeResearch(state.research);
  const progress = researchTriggerProgress({ ...state, research }, trigger);
  const missingPrereqs = missingPrereqNames(research, tech);
  const completed = Boolean(research.completed?.[tech.id]);
  const breakthroughDone = Boolean(research[kind]?.[tech.id]);
  const blocked = progress.done && !completed && missingPrereqs.length > 0;
  let statusLabel = '진행 중';
  if (completed) statusLabel = '연구 완료';
  else if (breakthroughDone) statusLabel = `${kindLabel} 적용`;
  else if (blocked) statusLabel = '단서 확보 · 선행 연구 필요';
  else if (progress.done) statusLabel = '적용 대기';
  const note = blocked
    ? `조건은 충족했지만 ${missingPrereqs.join(', ')} 연구 완료 후 ${kindLabel} 보너스가 적용됩니다.`
    : trigger.desc || '';
  return {
    ...progress,
    blocked,
    statusLabel,
    note,
    missingPrereqs,
  };
}

function eurekaStatusForTech(state, tech, normalized = null) {
  return breakthroughStatusForTech(state, tech, 'eureka', normalized);
}

function nextAvailableTech(research) {
  return TECHNOLOGY_TREE
    .filter((tech) => !research.completed?.[tech.id] && prereqsMet(research, tech))
    .sort((a, b) => Number(a.tier || 1) - Number(b.tier || 1) || a.cost - b.cost)[0] || null;
}

function nextAvailableCivic(research, civics) {
  return CIVIC_TREE
    .filter((civic) => !civics.completed?.[civic.id] && prereqsMet(research, civic))
    .sort((a, b) => Number(a.tier || 1) - Number(b.tier || 1) || a.cost - b.cost)[0] || null;
}

function normalizeAcademicSelections(research, civics) {
  if (research.completed?.[research.selectedTechId]) {
    research = { ...research, selectedTechId: nextAvailableTech(research)?.id || research.selectedTechId };
  }
  if (civics.completed?.[civics.selectedCivicId]) {
    civics = { ...civics, selectedCivicId: nextAvailableCivic(research, civics)?.id || civics.selectedCivicId };
  }
  const selectedCivic = getCivic(civics.selectedCivicId);
  if (selectedCivic && !prereqsMet(research, selectedCivic)) {
    const availableCivic = nextAvailableCivic(research, civics);
    if (availableCivic) civics = { ...civics, selectedCivicId: availableCivic.id };
  }
  return { research, civics };
}

function withNormalizedAcademicSelections(state) {
  // Reconcile only after the existing academic stages. Earlier selection would
  // change which target receives later RP/CP within this same action.
  const { research, civics } = normalizeAcademicSelections(state.research, state.civics);
  return research === state.research && civics === state.civics ? state : { ...state, research, civics };
}

function civicInspirationStatus(state, civic, normalized = null) {
  const trigger = civic?.inspiration;
  if (!trigger) {
    return {
      current: 0,
      target: 0,
      done: false,
      blocked: false,
      statusLabel: '영감 없음',
      note: '이 사회 제도는 별도 영감 조건이 없습니다.',
      missingPrereqs: [],
    };
  }
  const research = normalized?.research || normalizeResearch(state.research);
  const civics = normalized?.civics || normalizeCivics(state.civics, research);
  const progress = researchTriggerProgress({ ...state, research }, trigger);
  const missingPrereqs = missingPrereqNames(research, civic);
  const completed = Boolean(civics.completed?.[civic.id]);
  const inspirationDone = Boolean(civics.inspiration?.[civic.id]);
  const blocked = progress.done && !completed && missingPrereqs.length > 0;
  let statusLabel = '진행 중';
  if (completed) statusLabel = '제도 확립';
  else if (inspirationDone) statusLabel = '영감 적용';
  else if (blocked) statusLabel = '영감 확보 · 선행 발전 필요';
  else if (progress.done) statusLabel = '적용 대기';
  return {
    ...progress,
    blocked,
    statusLabel,
    note: blocked
      ? `조건은 충족했지만 ${missingPrereqs.join(', ')} 완료 후 영감 보너스가 적용됩니다.`
      : trigger.desc || '',
    missingPrereqs,
  };
}

function hasTechPassive(state, passiveId) {
  return passiveStackCount(state, passiveId) > 0;
}

// passiveId -> ids of every advancement that grants it (TECH_TREE never changes at runtime).
const PASSIVE_SOURCE_IDS = TECH_TREE.reduce((index, tech) => {
  for (const passiveId of tech.unlocks?.passives || []) {
    if (!index.has(passiveId)) index.set(passiveId, []);
    const sources = index.get(passiveId);
    if (!sources.includes(tech.id)) sources.push(tech.id);
  }
  return index;
}, new Map());

export function passiveStackCount(state, passiveId) {
  const sourceIds = PASSIVE_SOURCE_IDS.get(passiveId);
  if (!sourceIds) return 0;
  // Same object normalizeResearch would return for `completed`, without copying
  // the rest of the research state for every passive lookup.
  const rawCompleted = state?.research?.completed;
  const completed = rawCompleted && typeof rawCompleted === 'object' ? rawCompleted : {};
  return sourceIds.reduce((count, techId) => (completed?.[techId] ? count + 1 : count), 0);
}

function getProject(projectId) {
  return TRIBE_PROJECTS.find((project) => project.id === projectId) || null;
}

export function hasCompletedProject(state, projectId) {
  return Boolean(normalizeProjectState(state?.projects).completed?.[projectId]);
}

function projectPrereqsMet(state, project) {
  if (project?.annualOnly && !isAnnualMode(state)) return false;
  const research = normalizeResearch(state?.research);
  return (project?.prereqs || []).every((techId) => Boolean(research.completed?.[techId]));
}

function nextAvailableProjectId(state, completed = normalizeProjectState(state?.projects).completed) {
  return TRIBE_PROJECTS.find((project) => !completed?.[project.id] && projectPrereqsMet(state, project))?.id || '';
}

function finishMonumentTask(state, kind, target) {
  const entry = state.monumentLegacy;
  if (!entry || entry.completedYear !== null || entry.targetId !== target.id || monumentEvidence(entry.deed)?.kind !== kind
    || (kind === 'research' && entry.directResearchPoints <= 0)) return state;
  return addLog({ ...state, monumentLegacy: { ...entry, completedYear: state.calendar.completedYears } },
    `석조 기념물 전승 과제 완수: ${target.name}.`);
}

function completeProjectIfReady(state, project, source = '') {
  const projectState = normalizeProjectState(state.projects);
  if (!project || projectState.completed?.[project.id]) return state;
  if (Number(projectState.progress?.[project.id] || 0) < Number(project.work || 0)) return state;
  const completed = { ...projectState.completed, [project.id]: true };
  const rewardEntries = Object.entries(project.reward || {});
  const funding = projectState.tradeFunding?.[project.id];
  const next = {
    ...state,
    inventory: addItems(state.inventory, rewardEntries),
    projects: {
      ...projectState,
      completed,
      ...(funding ? { tradeFunding: { ...projectState.tradeFunding,
        [project.id]: { ...funding, completedYear: state.calendar.completedYears } } } : {}),
      selectedProjectId: nextAvailableProjectId(state, completed),
      lastCompletedId: project.id,
      completionSerial: Number(projectState.completionSerial || 0) + 1,
    },
  };
  const logged = addLog(
    markProjectTraditionCompleted(next, project.id),
    `부족 프로젝트 완성${source ? ` (${source})` : ''}: ${project.name}. ${project.effectText}${rewardEntries.length ? ` · ${formatGains(rewardEntries)}` : ''}.`,
  );
  return finishMonumentTask(logged, 'project', project);
}

export function projectRows(state) {
  const current = normalizeState(state);
  return projectRowsForNormalizedState(current);
}

function projectRowsForNormalizedState(current) {
  const projects = normalizeProjectState(current.projects);
  return TRIBE_PROJECTS.filter(project => !project.annualOnly || isAnnualMode(current)).map((project) => {
    const completed = Boolean(projects.completed?.[project.id]);
    const progress = Math.min(project.work, Math.max(0, Number(projects.progress?.[project.id] || 0)));
    const committed = Boolean(projects.resourceCommitted?.[project.id]);
    const missingPrereqs = (project.prereqs || [])
      .filter((techId) => !current.research.completed?.[techId])
      .map((techId) => getTech(techId)?.name || techId);
    const available = !completed && missingPrereqs.length === 0;
    const hasCost = committed || hasResources(current.inventory, project.cost || {});
    return {
      ...project,
      effectText: isAnnualMode(current) && project.id === IRRIGATION_PROJECT_ID
        ? '완공 이듬해부터 농경대 인원의 절반만큼 곡물 추가(올림)' : project.effectText,
      completed,
      progress,
      progressPct: Math.round((progress / Math.max(1, project.work)) * 100),
      committed,
      selected: projects.selectedProjectId === project.id,
      available,
      hasCost,
      canWork: available && hasCost,
      ...(projects.tradeFunding?.[project.id] ? { tradeFunding: projects.tradeFunding[project.id] } : {}),
      missingPrereqs,
      costText: formatRequires(project.cost || {}),
      statusLabel: completed
        ? '완성'
        : committed
          ? '건설 중'
          : available
            ? hasCost ? '착수 가능' : '재료 부족'
            : '기술 잠김',
    };
  });
}

function annualIrrigationActive(state) {
  return isAnnualMode(state) && Boolean(state.projects?.completed?.[IRRIGATION_PROJECT_ID]);
}

function tribeProductionForDay(assignments, day, state = null) {
  const jobActive = (jobId) => {
    const job = TRIBE_JOBS.find((row) => row.id === jobId);
    return !job?.techId || !state || Boolean(state.research?.completed?.[job.techId]);
  };
  const foragers = Math.max(0, Number(assignments?.forager || 0));
  const hunters = Math.max(0, Number(assignments?.hunter || 0));
  const loggers = jobActive('logger') ? Math.max(0, Number(assignments?.logger || 0)) : 0;
  const herbalists = jobActive('herbalist') ? Math.max(0, Number(assignments?.herbalist || 0)) : 0;
  const trappers = jobActive('trapper') ? Math.max(0, Number(assignments?.trapper || 0)) : 0;
  const farmers = jobActive('farmer') ? Math.max(0, Number(assignments?.farmer || 0)) : 0;
  const irrigationGrain = annualIrrigationActive(state) ? irrigationGrainForFarmers(farmers) : 0;
  const harvestGrainLoss = isAnnualHarvestFailureYear(state, day) ? harvestGrainLossForFarmers(farmers) : 0;
  const herders = jobActive('herder') ? Math.max(0, Number(assignments?.herder || 0)) : 0;
  const fishers = jobActive('fisher') ? Math.max(0, Number(assignments?.fisher || 0)) : 0;
  const miners = jobActive('miner') ? Math.max(0, Number(assignments?.miner || 0)) : 0;
  const quarrymen = jobActive('quarryman') ? Math.max(0, Number(assignments?.quarryman || 0)) : 0;
  const today = Math.max(1, Number(day || 1));
  const entries = {
    wood: Math.ceil(foragers / 2) + loggers,
    fiber: (foragers >= 2 && today % 2 === 0 ? Math.floor(foragers / 2) : 0)
      + (loggers >= 2 && today % 3 === 0 ? Math.floor(loggers / 2) : 0),
    berry: Math.ceil(foragers / 2) + (herbalists >= 2 && today % 2 === 0 ? Math.floor(herbalists / 2) : 0),
    resin: loggers > 0 && today % 2 === 0 ? Math.ceil(loggers / 2) : 0,
    grain: farmers + irrigationGrain - harvestGrainLoss,
    herb: (farmers >= 2 && today % 3 === 0 ? Math.floor(farmers / 2) : 0) + Math.ceil(herbalists / 2),
    fish: Math.ceil(fishers / 2),
    bone: fishers >= 2 && today % 3 === 0 ? Math.floor(fishers / 2) : 0,
    milk: Math.ceil(herders / 2),
    meat: Math.floor(hunters / 2)
      + (hunters % 2 > 0 && today % 2 === 0 ? 1 : 0)
      + Math.ceil(trappers / 2)
      + (herders >= 2 && today % 2 === 0 ? Math.floor(herders / 2) : 0),
    hide: Math.floor(hunters / 2)
      + (hunters % 2 > 0 && today % 3 === 0 ? 1 : 0)
      + (trappers >= 2 && today % 2 === 0 ? Math.floor(trappers / 2) : 0)
      + (herders >= 2 && today % 3 === 0 ? Math.floor(herders / 2) : 0),
    sinew: trappers >= 2 && today % 3 === 0 ? Math.floor(trappers / 2) : 0,
    stone: Math.ceil(miners / 2) + quarrymen,
    metal_ore: isAnnualMode(state) ? miners : 0,
    clay: quarrymen > 0 && today % 2 === 0 ? Math.ceil(quarrymen / 2) : 0,
    flint: (miners >= 2 && today % 2 === 0 ? Math.floor(miners / 2) : 0)
      + (quarrymen >= 2 && today % 3 === 0 ? Math.floor(quarrymen / 2) : 0),
    obsidian_shard: miners >= 3 && today % 4 === 0 ? 1 : 0,
  };
  const gains = Object.fromEntries(Object.entries(entries).filter(([, qty]) => qty > 0));
  return { gains, irrigationGrain, harvestGrainLoss };
}

function annualCommunitySupplySources(state) {
  return TRIBE_JOBS.flatMap(job => {
    const completed = job.techId ? { ...state.research.completed, [job.techId]: true } : state.research.completed;
    // Three workers at the common 12-period boundary expose every existing
    // periodic job output. Only resource IDs are advertised, never these quantities.
    const { gains } = tribeProductionForDay({ [job.id]: 3 }, 12, { ...state, research: { ...state.research, completed } });
    const resourceIds = Object.keys(gains);
    return resourceIds.length ? [{ id: job.id, label: job.name, resourceIds,
      researchRequirements: productionGuideResearchRequirements(state, ['SETTLEMENT', job.techId].filter(Boolean)) }] : [];
  });
}

function growthTargetForPopulation(population) {
  return 5 + Math.max(1, Number(population || 1));
}

export function tribeCapacity(state) {
  return clamp(
    4
      + Number(state?.camp?.shelterLevel || 0) * 2
      + (state?.research?.completed?.SETTLEMENT ? 2 : 0)
      + (state?.research?.completed?.STATE_WORKFORCE ? 2 : 0)
      + (state?.research?.completed?.EARLY_EMPIRE ? 2 : 0)
      + Number(normalizeTribeState(state?.tribe).settlementLevel || 0) * 2,
    4,
    24,
  );
}

function productionPeriod(state, offset = 0) {
  return (isAnnualMode(state) ? state.calendar.completedYears : Number(state.day || 1)) + offset;
}

function productionReceiptPeriod(state) {
  return isAnnualMode(state) && state.calendar.completedYears > 0
    && state.tribe?.lastProduction?.day === state.calendar.lastSettledDay
    ? `${state.calendar.completedYears}년차` : `${state.tribe?.lastProduction?.day}일차`;
}

function communityFoodNeed(state) {
  return isAnnualMode(state) ? annualCensus(state).foodNeed
    : Math.ceil(Number(state.tribe.population || 0) / 4) + lineageHousehold(state).extraRations;
}

function forecastTribeFood(state, assignments = state.tribe.assignments, includeParty = false, firstOffset = 1) {
  // Current stock and job yields only: future actions, population/technology
  // changes and unearned project rewards are not promised in this forecast.
  const need = communityFoodNeed(state);
  const party = includeParty && !isAnnualMode(state) ? livingParty(state) : [];
  const nightlyHunger = isAnnualMode(state) ? 0 : Math.round(8 * difficultyPreset(state).hungerMultiplier);
  let inventory = { ...state.inventory };
  const days = [];
  for (let offset = 1; offset <= 2; offset += 1) {
    const day = productionPeriod(state, offset + firstOffset - 1);
    const { gains } = tribeProductionForDay(assignments, day, state);
    const stock = tribeFoodStock(inventory);
    const produced = tribeFoodStock(gains);
    const availableInventory = addItems(inventory, Object.entries(gains));
    const food = consumeTribeFood(availableInventory, need);
    inventory = food.inventory;
    // Automatic workers share these supplies with the student party. Count
    // only the nutrition of real food left after whole-item tribe rations;
    // do not promise cooking, future expeditions, medicine or new technology.
    const partyNeed = party.reduce((sum, member) => sum + Math.max(
      0, Number(member.hunger || 0) + nightlyHunger * offset - 45,
    ), 0);
    const partyNutrition = includeParty && !isAnnualMode(state) ? FOOD_RECOVERY_IDS.reduce((sum, itemId) => (
      sum + Number(inventory[itemId] || 0) * foodNutritionValue(state, itemId)
    ), 0) : 0;
    days.push({
      day,
      stock,
      produced,
      available: stock + produced,
      need,
      provided: food.provided,
      shortage: food.shortage,
      reserve: tribeFoodStock(inventory),
      spent: food.spent,
      ...(includeParty ? { partyNeed, partyNutrition, partyShortage: Math.max(0, partyNeed - partyNutrition) } : {}),
    });
  }
  return {
    days,
    totalShortage: days.reduce((sum, row) => sum + row.shortage, 0),
    ...(includeParty ? { partyShortage: days.reduce((sum, row) => sum + row.partyShortage, 0) } : {}),
  };
}

export function tribeSummary(state) {
  const current = normalizeState(state);
  const jobEditBlockedReason = current.ended ? '종료된 런에서는 직업 배치를 변경할 수 없습니다.' : '';
  const tribe = normalizeTribeState(current.tribe);
  const processing = tribeProcessingSummaryFor(current, tribe);
  const education = tribeEducationSummaryFor(current, tribe);
  const assigned = Object.values(tribe.assignments).reduce((sum, count) => sum + Number(count || 0), 0);
  const unassigned = Math.max(0, tribe.population - assigned);
  const capacity = tribeCapacity(current);
  const growthTarget = growthTargetForPopulation(tribe.population);
  const selectedProject = projectRows(current).find((project) => project.selected && !project.completed);
  const researchStatus = researchSystemStatus(current);
  const nextDay = productionPeriod(current, 1);
  const { gains: nextProduction } = tribeProductionForDay(tribe.assignments, nextDay, current);
  const jobs = TRIBE_JOBS.map((job) => {
    const count = Number(tribe.assignments[job.id] || 0);
    const unlockTech = job.techId ? getTechnology(job.techId) || getCivic(job.techId) : null;
    const unlocked = !job.techId || Boolean(current.research.completed?.[job.techId]);
    const lockedReason = unlocked ? '' : `${unlockTech?.name || job.techId} 연구 필요`;
    let dailyText = job.outputText;
    if (!['builder', 'scholar', 'artisan'].includes(job.id) && unlocked) {
      const { gains } = tribeProductionForDay({ [job.id]: count }, nextDay, current);
      dailyText = formatGains(Object.entries(gains));
    }
    if (job.id === 'builder') {
      dailyText = selectedProject
        ? selectedProject.committed || selectedProject.hasCost
          ? `${selectedProject.name} +${count} 작업/${isAnnualMode(current) ? '년' : '일'}`
          : `${selectedProject.name} 자재 부족`
        : '진행할 프로젝트 없음';
    }
    if (job.id === 'scholar') dailyText = researchStatus.unlocked
      ? `일반 연구 최대 +${education.generalScholars}RP/${isAnnualMode(current) ? '년' : '일'}${education.teachers ? ` · 교원 ${education.teachers}명 별도 운영` : ''}` : '연구 체계 잠김';
    if (job.id === 'artisan') dailyText = processing.statusText;
    if (!unlocked) dailyText = lockedReason;
    return {
      ...job,
      count,
      autoCount: tribe.autoAssignments[job.id],
      manualCount: count - tribe.autoAssignments[job.id],
      unlocked,
      lockedReason,
      canAdd: !current.ended && unlocked && unassigned > 0,
      canRemove: !current.ended && count > 0,
      dailyText,
      outputText: isAnnualMode(current) ? dailyText : job.outputText,
    };
  });
  return {
    ...tribe,
    workPolicy: tribeWorkPolicySummary(current, tribe),
    processing,
    education,
    assigned,
    unassigned,
    capacity,
    atCapacity: tribe.population >= capacity,
    growthTarget,
    growthPct: Math.min(100, Math.round((tribe.growthProgress / Math.max(1, growthTarget)) * 100)),
    foodNeed: communityFoodNeed(current),
    foodStock: tribeFoodStock(current.inventory),
    foodForecast: forecastTribeFood(current),
    jobEditBlockedReason,
    jobs,
    nextProduction,
    nextProductionText: formatGains(Object.entries(nextProduction)),
    lastProductionText: Number(tribe.productionSerial || 0) > 0
      ? formatGains(Object.entries(tribe.lastProduction?.gains || {}))
      : isAnnualMode(current) ? '아직 연간 정산 전' : '아직 일일 정산 전',
  };
}

function tribeWorkPolicyUnlocked(state) {
  if (isAnnualMode(state)) return true;
  // STATE_WORKFORCE is a civic. Old saves may still carry its authoritative
  // completion in the legacy research map, which normalizeCivics already reads.
  return Boolean(normalizeCivics(state.civics, state.research).completed?.STATE_WORKFORCE);
}

function tribeWorkPolicyTargets(state) {
  const projects = normalizeProjectState(state.projects);
  const project = TRIBE_PROJECTS.find(row => row.id === projects.selectedProjectId);
  const canBuild = project && !projects.completed?.[project.id] && projectPrereqsMet(state, project)
    && (projects.resourceCommitted?.[project.id] || hasResources(state.inventory, project.cost || {}));
  const research = normalizeResearch(state.research);
  const selected = getTechnology(research.selectedTechId);
  const tech = researchSystemStatus(state).unlocked
    ? selected && !research.completed?.[selected.id] && prereqsMet(research, selected) ? selected : nextAvailableTech(research)
    : null;
  return { projectRemaining: canBuild ? Math.max(0, project.work - Number(projects.progress?.[project.id] || 0)) : 0,
    researchRemaining: tech ? Math.max(0, tech.cost - Number(research.progress?.[tech.id] || 0)) : 0 };
}

function tribeWorkPolicySummary(state, tribe) {
  const id = normalizeTribeWorkPolicy(tribe.workPolicy);
  const unlocked = tribeWorkPolicyUnlocked(state);
  let applicationBlockedReason = '';
  if (unlocked && !state.ended && id !== 'balanced') {
    const assigned = Object.values(tribe.assignments).reduce((sum, count) => sum + Number(count || 0), 0);
    const movable = Math.max(0, tribe.population - assigned)
      + Object.values(tribe.autoAssignments).reduce((sum, count) => sum + Number(count || 0), 0);
    const stored = forecastTribeFood(state, Object.fromEntries(TRIBE_JOBS.map(job => [job.id, 0])), true);
    const reserveNeed = communityFoodNeed(state) * 2;
    const targets = tribeWorkPolicyTargets(state);
    const safeSpecialization = stored.totalShortage <= 0 && stored.partyShortage <= 0
      && (isAnnualMode(state) || stored.days[1].reserve >= reserveNeed);
    applicationBlockedReason = !movable ? '이동할 자동·미배치 일손이 없어 현재 수동 배치를 유지합니다.'
      : !safeSpecialization
        ? '기존 비축의 식량 안전이 부족하여 기존 식량 우선 배치를 적용합니다.'
        : id === 'construction' && targets.projectRemaining <= 0 ? '실제 자재와 남은 작업이 있는 유효한 선택 사업이 없어 기존 배치를 적용합니다.'
          : id === 'research' && targets.researchRemaining <= 0 ? '남은 RP가 있는 유효한 목표 기술이 없어 기존 배치를 적용합니다.' : '';
  }
  return tribeWorkPolicyDetails({ id, unlocked, ended: state.ended, applicationBlockedReason });
}

export function changeTribeWorkPolicyAction(state, policyId) {
  if (state.ended) return addLog(state, '종료된 런에서는 운영 방침을 변경할 수 없습니다.');
  if (typeof policyId !== 'string' || !isValidTribeWorkPolicy(policyId)) return addLog(state, '지원하지 않는 운영 방침입니다.');
  const currentId = normalizeTribeWorkPolicy(state.tribe?.workPolicy);
  if (currentId === policyId) return addLog(state, '현재 선택한 운영 방침입니다.');
  if (policyId !== 'balanced' && !tribeWorkPolicyUnlocked(state)) {
    return addLog(state, '사회 제도 「국가 노동력」을 먼저 확립해야 합니다.');
  }
  const details = tribeWorkPolicyDetails({ id: policyId, unlocked: true, ended: false });
  return addLog({ ...state, tribe: { ...state.tribe, workPolicy: policyId } },
    `공동체 운영 방침: ${details.label}. ${isAnnualMode(state) ? '다음 1년 운영' : '다음 자동 운영 또는 다음 아침 재배치'}부터 적용하며, 실제 일손·식량 안전·자재·남은 필요량을 사용합니다.`);
}

function adjustedTribeJob(tribe, jobId, direction) {
  return { ...tribe,
    assignments: { ...tribe.assignments, [jobId]: Math.max(0, Number(tribe.assignments[jobId] || 0) + direction) },
    autoAssignments: { ...tribe.autoAssignments, [jobId]: 0 },
    assignmentSerial: Number(tribe.assignmentSerial || 0) + 1 };
}

export function adjustTribeJobAction(state, jobId, delta) {
  const current = normalizeState(state);
  if (current.ended) return current;
  const job = TRIBE_JOBS.find((row) => row.id === jobId);
  if (!job || !Number.isFinite(Number(delta)) || Number(delta) === 0) return current;
  const unlocked = !job.techId || Boolean(current.research.completed?.[job.techId]);
  if (Number(delta) > 0 && !unlocked) return addLog(current, `${getTechnology(job.techId)?.name || job.techId} 연구가 필요합니다.`);
  const tribe = normalizeTribeState(current.tribe);
  const assigned = Object.values(tribe.assignments).reduce((sum, count) => sum + Number(count || 0), 0);
  const direction = Number(delta) > 0 ? 1 : -1;
  if (direction > 0 && assigned >= tribe.population) return addLog(current, '배치할 수 있는 미배치 부족원이 없습니다.');
  if (direction < 0 && Number(tribe.assignments[job.id] || 0) <= 0) return addLog(current, `${job.name}에서 뺄 부족원이 없습니다.`);
  const nextCount = Math.max(0, Number(tribe.assignments[job.id] || 0) + direction);
  return addLog({
    ...current,
    tribe: adjustedTribeJob(tribe, job.id, direction),
  }, `${job.name} 배치 ${direction > 0 ? '+' : '-'}1. 현재 ${nextCount}명입니다.`);
}

function workerTransferReason(state, fromJobId, toJobId) {
  if (!state || typeof state !== 'object' || state.ended) return '종료되었거나 유효하지 않은 공동체입니다.';
  if (!Array.isArray(state.party) || !state.party.some(actor => Number.isFinite(actor?.hp) && actor.hp > 0)) return '운영할 생존 대원이 없습니다.';
  if (!Number.isSafeInteger(state.day) || state.day < 1 || !Number.isFinite(state.ap)
    || !Number.isSafeInteger(state.day + 1)) return '현재 공동체 시각이나 행동력이 유효하지 않습니다.';
  if (Object.hasOwn(state, 'calendar') && (!isValidAnnualCalendar(state.calendar, state)
    || !Number.isSafeInteger(state.calendar?.completedYears + 1))) return '현재 연간 달력이 유효하지 않습니다.';
  if (!state.inventory || typeof state.inventory !== 'object'
    || Object.values(state.inventory).some(value => !Number.isFinite(value) || value < 0)) return '현재 자원 재고가 유효하지 않습니다.';
  const tribe = state.tribe;
  if (!Number.isSafeInteger(tribe?.population) || tribe.population < 1 || tribe.population > 24) return '일손 인구가 유효하지 않습니다.';
  let assigned = 0;
  for (const job of TRIBE_JOBS) {
    const count = tribe.assignments?.[job.id];
    const auto = tribe.autoAssignments?.[job.id] ?? 0;
    if (!Number.isSafeInteger(count) || count < 0 || !Number.isSafeInteger(auto) || auto < 0 || auto > count) return '현재 일손 배치 수량이 유효하지 않습니다.';
    assigned += count;
  }
  if (assigned > tribe.population) return '현재 일손 배치가 인구를 초과합니다.';
  const target = TRIBE_JOBS.find(job => job.id === toJobId);
  if (!target || (fromJobId !== 'unassigned' && !TRIBE_JOBS.some(job => job.id === fromJobId))) return '지원하지 않는 직업입니다.';
  if (fromJobId === toJobId) return '서로 다른 출발지와 도착지를 선택하세요.';
  if (target.techId && !state.research?.completed?.[target.techId]) return '도착 직업의 선행 연구가 필요합니다.';
  if (fromJobId === 'unassigned' ? assigned >= tribe.population : tribe.assignments[fromJobId] < 1) return '옮길 실제 일손이 없습니다.';
  return '';
}

function transferredTribeWorker(state, fromJobId, toJobId) {
  const original = state.tribe;
  let tribe = fromJobId === 'unassigned' ? original : adjustedTribeJob(original, fromJobId, -1);
  tribe = adjustedTribeJob(tribe, toJobId, 1);
  return { ...state, tribe: { ...tribe, assignmentSerial: Number(original.assignmentSerial || 0) + 1 } };
}

export function transferTribeWorkerAction(state, fromJobId, toJobId) {
  if (workerTransferReason(state, fromJobId, toJobId)) return state;
  const next = transferredTribeWorker(state, fromJobId, toJobId);
  const source = TRIBE_JOBS.find(job => job.id === fromJobId)?.name || '미배치 일손';
  const target = TRIBE_JOBS.find(job => job.id === toJobId).name;
  return addLog(next, `일손 이동: ${source} 1명 → ${target}. 편집한 직업의 배치를 수동으로 유지합니다.`);
}

export function annualWorkPolicyComparison(state) {
  const reason = !isAnnualMode(state) ? '연간 공동체 운영에서 비교할 수 있습니다.'
    : !isValidAnnualCalendar(state.calendar, state) ? '유효한 연간 달력이 필요합니다.'
      : state.ended || !livingParty(state).length ? '운영 가능한 생존 공동체가 필요합니다.'
        : Object.values(state.inventory || {}).some(value => !Number.isFinite(value) || value < 0)
          ? '비축 수량을 확인해야 합니다.' : '';
  const result = { available: !reason, reason, periodLabel: `${Number(state?.calendar?.completedYears || 0) + 1}년차`,
    assumptions: ['같은 비축과 수동 배치를 유지하고 다음 연도의 실제 자동 배치·공동 정산을 비교합니다.',
      '시설 자동 연구·제도와 세대 인계는 제외합니다. 전망은 실행이나 장기 성과 보장이 아닙니다.'], policies: [], warnings: [] };
  if (reason) return result;
  for (const { id, label } of TRIBE_WORK_POLICIES) {
    const input = { ...state, tribe: { ...state.tribe, workPolicy: id } };
    const next = settleTribeDay(prepareAnnualWorkforce(input, 'settlement', true), true);
    const receipt = next.tribe.lastProduction;
    const values = [
      ['foodProduction', '생산 식량', '단위', tribeFoodStock(receipt.gains)],
      ['foodAvailable', '시작 비축 + 직업 생산 식량', '단위', tribeFoodStock(state.inventory) + tribeFoodStock(receipt.gains)],
      ['foodStock', '정산 후 식량', '단위', tribeFoodStock(next.inventory)],
      ['shortage', '배식 부족', '단위', receipt.shortage],
      ['projectWork', '실제 사업 작업', '작업', receipt.projectWork],
      ['researchPoints', '실제 기록대 연구', 'RP', receipt.researchPoints],
    ];
    if (state.annualTradeRoute) values.push(['tradeWorkers', '연간 교역에 쓴 일손', '명', receipt.tradeRoute?.workers || 0]);
    for (const [resourceId, quantity] of Object.entries(receipt.gains || {})) {
      values.push([`production:${resourceId}`, `${itemName(resourceId)} 생산`, '개', quantity]);
    }
    for (const [resourceId, quantity] of Object.entries(next.inventory || {})) {
      values.push([`stock:${resourceId}`, `${itemName(resourceId)} 정산 후`, '개', quantity]);
    }
    result.policies.push({ id, label, assignments: { ...receipt.assignments }, receipt,
      inventory: { ...next.inventory }, rows: values.map(([key, name, unit, value]) => ({ id: key, label: name, unit, value: Number(value || 0) })) });
  }
  const keys = new Map(result.policies.flatMap(policy => policy.rows.map(row => [row.id, row])));
  const baseline = new Map(result.policies[0].rows.map(row => [row.id, row.value]));
  for (const policy of result.policies) {
    const own = new Map(policy.rows.map(row => [row.id, row.value]));
    policy.rows = [...keys.values()].map(row => {
      const value = own.get(row.id) || 0;
      return { ...row, value, delta: value - (baseline.get(row.id) || 0) };
    });
  }
  if (result.policies.slice(1).every(policy => policy.rows.every(row => row.delta === 0))) {
    result.warnings.push('이번 정산의 산출은 같습니다. 안전 비축·고정 수동 배치·해금과 목표의 남은 작업 조건 때문에 자동 일손을 바꿀 여지가 없을 수 있습니다.');
  }
  return result;
}

export function workerAllocationComparison(state, options = {}) {
  const validOptions = options !== null && typeof options === 'object' && !Array.isArray(options);
  const { fromJobId = 'unassigned', toJobId = '' } = validOptions ? options : {};
  const mode = isAnnualMode(state) ? 'annual' : 'daily';
  const periodLabel = mode === 'annual' ? `${Number(state?.calendar?.completedYears || 0) + 1}년차` : `${Number(state?.day || 1) + 1}일차`;
  const jobs = TRIBE_JOBS.map(job => ({ id: job.id, name: job.name,
    count: Number.isSafeInteger(state?.tribe?.assignments?.[job.id]) ? state.tribe.assignments[job.id] : 0,
    unlocked: !job.techId || Boolean(state?.research?.completed?.[job.techId]) }));
  const irrigation = annualIrrigationActive(state)
    ? { canMoveFarmer: jobs.some(job => job.id === 'farmer' && job.unlocked && job.count > 0) } : null;
  const assumptions = mode === 'annual'
    ? ['다음 연간 달력과 전체 인구 조사 후 실제 자동 일손 재배치를 반영합니다.', '생산·사업 자재와 완성 보상·교육·연구·배식·성장·가공을 같은 순서로 비교합니다. 시설 자동 연구·제도와 연간 세대 인계는 제외합니다.']
    : ['현재 생존자와 후계·은퇴 가구를 고정하고 실제 자동 배치와 현재 비축의 저녁 배식·연료 보충 뒤 다음 아침 경제를 비교합니다.', '미래 밤 피해·사망·새 날씨·후계 인계·시설 자동 연구와 제도는 제외합니다. 공동 정산 안의 성장과 가구 배식 결과는 포함합니다.'];
  const reason = !validOptions ? '일손 비교 요청이 유효하지 않습니다.' : workerTransferReason(state, fromJobId, toJobId);
  const base = { available: !reason, reason, mode, periodLabel, assumptions, jobs, irrigation, fromJobId, toJobId, before: null, after: null, rows: [], warnings: [] };
  if (reason) return base;
  const prepare = (input) => {
    if (mode === 'annual') return prepareAnnualWorkforce(input, 'settlement', true);
    const assigned = autoAssignTribeWorkers(input, 'settlement', 1, true);
    return { ...settlementEveningPlan(assigned).state, day: input.day + 1 };
  };
  const project = (input) => {
    const prepared = prepare(input);
    const next = settleTribeDay(prepared, true);
    const receipt = next.tribe.lastProduction;
    const selectedProject = TRIBE_PROJECTS.find(row => row.id === prepared.projects.selectedProjectId);
    const projectSpent = receipt.projectStarted ? { ...selectedProject?.cost } : {};
    const projectReward = selectedProject && !prepared.projects.completed?.[selectedProject.id]
      && next.projects.completed?.[selectedProject.id] ? { ...selectedProject.reward } : {};
    return { assignments: { ...prepared.tribe.assignments }, inventory: { ...next.inventory },
      population: next.tribe.population, morale: next.tribe.morale, growthProgress: next.tribe.growthProgress,
      projectProgress: { ...next.projects.progress }, researchProgress: { ...next.research.progress },
      civicsProgress: { ...next.civics.progress }, projectSpent, projectReward,
      receipt, foodStock: tribeFoodStock(next.inventory) };
  };
  const before = project(state);
  const after = project(transferredTribeWorker(state, fromJobId, toJobId));
  const rows = [];
  const append = (id, group, label, unit, beforeValue, afterValue, always = false) => {
    const first = Number(beforeValue ?? 0);
    const second = Number(afterValue ?? 0);
    if (!Number.isFinite(first) || !Number.isFinite(second) || !Number.isFinite(second - first)) return;
    if (always || first || second) rows.push({ id, group, label, unit, before: first, after: second, delta: second - first });
  };
  for (const id of new Set([...Object.keys(before.receipt.gains), ...Object.keys(after.receipt.gains)])) {
    append(`production:${id}`, 'production', itemName(id), '개', before.receipt.gains[id], after.receipt.gains[id]);
  }
  if (irrigation) append('irrigationGrain', 'production', '관개로 늘어난 곡물', '개', before.receipt.irrigationGrain, after.receipt.irrigationGrain, true);
  for (const id of new Set([...Object.keys(before.inventory), ...Object.keys(after.inventory)])) {
    append(`resource:${id}`, 'resources', itemName(id), '개', before.inventory[id], after.inventory[id]);
  }
  for (const [field, label] of [['projectSpent', '사업 착수 소비'], ['projectReward', '사업 완성 보상']]) {
    for (const id of new Set([...Object.keys(before[field]), ...Object.keys(after[field])])) {
      append(`${field}:${id}`, 'operations', `${label} · ${itemName(id)}`, '개', before[field][id], after[field][id]);
    }
  }
  for (const [field, label] of [['spent', '가공 소비'], ['gains', '가공 산출']]) {
    const first = before.receipt.processing?.[field] || {};
    const second = after.receipt.processing?.[field] || {};
    for (const id of new Set([...Object.keys(first), ...Object.keys(second)])) {
      append(`processing:${field}:${id}`, 'operations', `${label} · ${itemName(id)}`, '개', first[id], second[id]);
    }
  }
  const metrics = [
    ['foodNeed', '공동 배식 필요', '단위'], ['foodProvided', '실제 공동 배식', '단위'], ['shortage', '공동 배식 부족', '단위'],
    ['projectBaseWork', '사업 기본 작업', '작업'], ['projectTraditionWork', '사업 전승 작업', '작업'], ['projectWork', '사업 실제 작업', '작업'],
    ['researchRequested', '기록대 요청 연구', 'RP'], ['researchPoints', '기록대 실제 연구', 'RP'],
  ];
  for (const [id, label, unit] of metrics) append(id, 'operations', label, unit, before.receipt[id], after.receipt[id], true);
  append('foodStock', 'operations', '정산 후 식량 비축', '단위', before.foodStock, after.foodStock, true);
  append('teachers', 'operations', '실제 교원', '명', before.receipt.education?.teachers, after.receipt.education?.teachers, true);
  append('paperSpent', 'operations', '교육 종이 소비', '장', before.receipt.education?.spent?.paper, after.receipt.education?.spent?.paper, true);
  append('educationPoints', 'operations', '공교육 실제 진척', 'CP', before.receipt.education?.appliedPoints, after.receipt.education?.appliedPoints, true);
  append('processingBatches', 'operations', '실제 가공', '묶음', before.receipt.processing?.batches, after.receipt.processing?.batches, true);
  for (const key of ['population', 'morale', 'growthProgress']) append(key, 'operations', { population: '정산 후 일손 인구', morale: '정산 후 사기', growthProgress: '정산 후 성장 진척' }[key], key === 'population' ? '명' : '점', before[key], after[key], true);
  const warnings = [];
  if (before.receipt.shortage || after.receipt.shortage) warnings.push('공동 배식 부족이 있는 비교안은 실제 사기·성장·가구에 불이익을 줍니다.');
  const focusRows = irrigation && fromJobId === 'farmer' && toJobId === 'builder'
    ? ['production:grain', 'irrigationGrain', 'foodStock', 'shortage', 'projectWork']
      .map(id => rows.find(row => row.id === id)).filter(Boolean)
    : [];
  const orderedRows = focusRows.length ? [...focusRows, ...rows.filter(row => !focusRows.includes(row))] : rows;
  return { ...base, before, after, rows: orderedRows, warnings };
}

function relationStatus(value) {
  const relation = Number(value || 0);
  if (relation <= -40) return { label: '적대', tone: 'hostile' };
  if (relation < 0) return { label: '경계', tone: 'wary' };
  if (relation < 20) return { label: '중립', tone: 'neutral' };
  if (relation < 50) return { label: '우호', tone: 'friendly' };
  return { label: '동맹', tone: 'allied' };
}

function diplomacyActor(state, actorId = '') {
  const requested = String(actorId || '').trim();
  const actor = requested
    ? state.party.find((member) => member.id === requested)
    : state.party.find((member) => Number(member.hp || 0) > 0);
  return actor && Number(actor.hp || 0) > 0 ? actor : null;
}

function exchangeTechnology(state) {
  const research = normalizeResearch(state.research);
  const selected = getTechnology(research.selectedTechId);
  return selected && !research.completed?.[selected.id] && prereqsMet(research, selected)
    ? selected
    : nextAvailableTech(research);
}

export function rivalTribeRows(state, actorId = '') {
  const current = normalizeState(state);
  const diplomacy = normalizeDiplomacyState(current.diplomacy);
  const researchStatus = researchSystemStatus(current);
  const actor = diplomacyActor(current, actorId);
  const exchangeTech = exchangeTechnology(current);
  return RIVAL_TRIBES.map((rival) => {
    const contact = diplomacy.contacts[rival.id];
    const relation = relationStatus(contact.relation);
    const actedToday = Number(contact.lastActionDay || 0) === Number(current.day || 1);
    const commonReady = contact.known && !current.ended && Number(current.ap || 0) > 0 && !actedToday && Boolean(actor);
    const routeCharges = tradeRouteCharges(current);
    const tradeCost = effectiveTradeCost(rival.tradeCost, routeCharges > 0);
    return {
      ...rival,
      ...contact,
      relationLabel: relation.label,
      relationTone: relation.tone,
      relationPct: clamp((Number(contact.relation || 0) + 100) / 2, 0, 100),
      actedToday,
      actorId: actor?.id || '',
      actorName: actor?.name || '',
      canAct: commonReady,
      statusText: !contact.known
        ? '미접촉'
        : current.ended
          ? '경기 종료'
          : actedToday
            ? '오늘 교섭 완료'
            : Number(current.ap || 0) <= 0
              ? '행동력 부족'
              : !actor ? '살아 있는 교섭 대원을 선택해야 합니다.' : '교섭 가능',
      tradeCostText: formatRequires(tradeCost),
      baseTradeCostText: formatRequires(rival.tradeCost),
      tradeRewardText: formatGains(Object.entries(rival.tradeReward)),
      tradeRouteActive: routeCharges > 0,
      tradeRouteCharges: routeCharges,
      giftCostText: formatRequires(rival.giftCost),
      exchangeCostText: formatRequires(rival.exchangeCost),
      exchangeBlockedReason: !researchStatus.unlocked
        ? '연구 체계가 아직 열리지 않아 지식을 기록할 수 없습니다.'
        : !exchangeTech ? '교류로 진행할 연구가 없습니다.' : '',
      canTrade: commonReady && hasResources(current.inventory, tradeCost),
      canGift: commonReady && hasResources(current.inventory, rival.giftCost),
      canExchange: commonReady
        && Number(contact.relation || 0) >= 20
        && researchStatus.unlocked
        && Boolean(exchangeTech)
        && hasResources(current.inventory, rival.exchangeCost),
      canRaid: !isAnnualMode(current) && commonReady && Boolean(current.research.completed?.HUNTING),
      raidBlockedReason: isAnnualMode(current) ? '개인 원정 전투는 일일 운영에서만 실행합니다.' : '',
    };
  });
}

export function contactRivalTribeForRegion(state, regionId) {
  const rival = RIVAL_TRIBES.find((row) => row.homeRegionId === regionId);
  if (!rival) return state;
  const diplomacy = normalizeDiplomacyState(state.diplomacy);
  const contact = diplomacy.contacts[rival.id];
  if (contact?.known) return state;
  return addLog({
    ...state,
    diplomacy: {
      ...diplomacy,
      contacts: {
        ...diplomacy.contacts,
        [rival.id]: { ...contact, known: true },
      },
      lastContactId: rival.id,
      contactSerial: Number(diplomacy.contactSerial || 0) + 1,
    },
  }, `경쟁 부족 접촉: ${rival.name}. ${rival.greeting}`);
}

export function runDiplomacyAction(state, actorId, rivalId, actionId, options = {}) {
  if (isAnnualMode(state) && actionId === 'raid') return state;
  const current = normalizeState(state);
  if (current.ended || Number(current.ap || 0) <= 0) return addLog(current, '외교 행동에 사용할 행동력이 부족합니다.');
  const rival = RIVAL_TRIBES.find((row) => row.id === rivalId);
  const row = rivalTribeRows(current, actorId).find((item) => item.id === rivalId);
  if (!rival || !row?.known) return addLog(current, '아직 접촉하지 않은 부족입니다.');
  if (row.actedToday) return addLog(current, `${rival.name}과(와)는 오늘 이미 교섭했습니다.`);
  if (!['trade', 'gift', 'exchange', 'raid'].includes(actionId)) return current;

  const actor = diplomacyActor(current, actorId);
  if (!actor) return addLog(current, '살아 있는 교섭 대원을 선택해야 합니다.');
  const diplomacy = normalizeDiplomacyState(current.diplomacy);
  const contact = diplomacy.contacts[rival.id];
  const activeTradeRouteCharges = tradeRouteCharges(current);
  const tradeRouteApplied = actionId === 'trade' && activeTradeRouteCharges > 0;
  const tradeCost = effectiveTradeCost(rival.tradeCost, tradeRouteApplied);
  let next = current;
  let relationDelta = 0;
  let trustDelta = 0;
  let tradesDelta = 0;
  let staminaCost = 7;
  let outcome = '';
  let deedSucceeded = actionId !== 'raid';

  if (actionId === 'trade') {
    if (!hasResources(next.inventory, tradeCost)) return addLog(next, `교역 자원이 부족합니다. 필요: ${formatRequires(tradeCost)}.`);
    const rewardEntries = Object.entries(rival.tradeReward).map(([itemId, qty], index) => [
      itemId,
      Number(qty || 0) + (index === 0 && next.research.completed?.FOREIGN_TRADE ? 1 : 0),
    ]);
    next = {
      ...next,
      inventory: addItems(spendResources(next.inventory, tradeCost), rewardEntries),
    };
    relationDelta = 6 + (tradeRouteApplied ? TRADE_ROUTE_RELATION_BONUS : 0);
    trustDelta = 2;
    tradesDelta = 1;
    outcome = `${rival.name} 교역: ${formatRequires(tradeCost)} 제공 · ${formatGains(rewardEntries)}${tradeRouteApplied ? ` · 교역로 효과 관계 +${TRADE_ROUTE_RELATION_BONUS}, 남은 교역 ${activeTradeRouteCharges - 1}/${TRADE_ROUTE_MAX_CHARGES}` : ''}.`;
  }

  if (actionId === 'gift') {
    if (!hasResources(next.inventory, rival.giftCost)) return addLog(next, `선물 자원이 부족합니다. 필요: ${formatRequires(rival.giftCost)}.`);
    next = { ...next, inventory: spendResources(next.inventory, rival.giftCost) };
    relationDelta = 12;
    trustDelta = 4;
    staminaCost = 5;
    outcome = `${rival.name}에 ${objectParticle(formatRequires(rival.giftCost))} 선물했습니다. 관계 +${relationDelta}.`;
  }

  if (actionId === 'exchange') {
    if (Number(contact.relation || 0) < 20) return addLog(next, '지식 교류는 관계 20 이상의 우호 부족과만 가능합니다.');
    if (!researchSystemStatus(next).unlocked) return addLog(next, '연구 체계가 아직 열리지 않아 지식을 기록할 수 없습니다.');
    if (!hasResources(next.inventory, rival.exchangeCost)) return addLog(next, `지식 교류 자원이 부족합니다. 필요: ${formatRequires(rival.exchangeCost)}.`);
    const tech = exchangeTechnology(next);
    if (!tech) return addLog(next, '교류로 진행할 연구가 없습니다.');
    next = { ...next, inventory: spendResources(next.inventory, rival.exchangeCost) };
    next = addResearchProgress(next, tech.id, rival.exchangePoints, `${rival.name} 지식 교류`);
    relationDelta = 5;
    trustDelta = 3;
    staminaCost = 6;
    outcome = `${rival.name}과(와) ${tech.name} 지식을 교류했습니다. +${rival.exchangePoints}RP.`;
  }

  if (actionId === 'raid') {
    if (!next.research.completed?.HUNTING) return addLog(next, '약탈을 시도하려면 수렵 연구가 필요합니다.');
    const huntSkill = Number(actor?.stats?.hunt || 5);
    const successChance = clamp(0.34 + huntSkill * 0.035, 0.42, 0.78);
    const success = (options.rng || Math.random)() < successChance;
    relationDelta = success ? -26 : -18;
    trustDelta = success ? -12 : -8;
    staminaCost = success ? 14 : 18;
    if (success) {
      deedSucceeded = true;
      const rewards = Object.entries(rival.raidReward);
      next = { ...next, inventory: addItems(next.inventory, rewards) };
      outcome = `${rival.name} 약탈 성공: ${formatGains(rewards)} · 관계 ${relationDelta}.`;
    } else {
      next = updateActorAfterActionDamage(next, actor.id,
        { hp: clamp(Number(actor.hp || 0) - 14, 0, 100) }, 14, '약탈 반격');
      outcome = `${rival.name} 약탈 실패: ${actor?.name || '대원'} HP -14 · 관계 ${relationDelta}.`;
    }
  }

  const nextContact = {
    ...contact,
    known: true,
    relation: clamp(Number(contact.relation || 0) + relationDelta, -100, 100),
    trust: clamp(Number(contact.trust || 0) + trustDelta, 0, 100),
    trades: Number(contact.trades || 0) + tradesDelta,
    lastActionDay: Number(current.day || 1),
  };
  next = {
    ...next,
    diplomacy: {
      ...diplomacy,
      contacts: { ...diplomacy.contacts, [rival.id]: nextContact },
      actionSerial: Number(diplomacy.actionSerial || 0) + 1,
      tradeRouteCharges: tradeRouteApplied ? activeTradeRouteCharges - 1 : activeTradeRouteCharges,
      lastOutcome: outcome,
    },
  };
  next = recordFounderDeed(next, { actorId: actor.id, kind: 'diplomacy', success: deedSucceeded, target: `${rival.id}:${actionId}` });
  next = addLog(next, outcome);
  return afterAction(next, actor.id, staminaCost, 2, options);
}

export function selectProjectAction(state, projectId) {
  const current = normalizeState(state);
  const row = projectRows(current).find((project) => project.id === projectId);
  if (!row) return current;
  if (row.completed) return addLog(current, `${topicParticle(row.name)} 이미 완성된 프로젝트입니다.`);
  if (!row.available) return addLog(current, `${row.name} 착수에 필요한 기술: ${row.missingPrereqs.join(', ') || '없음'}.`);
  return addLog({
    ...current,
    projects: { ...current.projects, selectedProjectId: row.id },
  }, `부족 프로젝트 목표를 ${directionParticle(row.name)} 지정했습니다.`);
}

export function projectTraditionSummary(state, actorId = '') {
  const annualMode = isAnnualMode(state);
  const nextSettlement = annualMode ? '다음 연간 정산' : '다음 아침';
  const duePeriod = day => annualMode && day > state.calendar.startedDay ? `정착 ${day - state.calendar.startedDay}년` : `${day}일차 아침`;
  const tradition = normalizeProjectTradition(state.projectTradition, state);
  const faith = normalizeAncestralFaith(state.ancestralFaith, state);
  const projects = normalizeProjectState(state.projects);
  const tribe = normalizeTribeState(state.tribe);
  const project = TRIBE_PROJECTS.find(row => row.id === projects.selectedProjectId);
  const actor = actorId ? livingActorForAction(state, actorId) : state.party.find(row => Number(row.hp || 0) > 0);
  const sourceId = faith.active?.founderId || tradition.pending?.founderId || '';
  const source = sourceId ? ancestralFaithRows(state).find(row => row.founderId === sourceId) : null;
  const builders = Number(tribe.assignments.builder || 0);
  const progress = Number(projects.progress?.[project?.id] || 0);
  const remainingWork = Math.max(0, Number(project?.work || 0) - progress);
  const baseWork = Math.min(builders, remainingWork);
  const enabled = tradition.origin === 'new_run';
  const reason = state.ended ? '종료된 런에서는 전승 사업을 예약할 수 없습니다.'
    : !enabled ? '이전 저장은 전승 사업을 새로 활성화하지 않습니다. 기존 진행과 사업은 유지합니다.'
      : !actor ? '현재 활동 중인 생존 대원을 선택해야 합니다.'
        : Number(state.ap || 0) < 1 ? '예약에 AP를 소비하지 않지만, 활동할 행동력 1 이상이 남아 있어야 합니다.'
          : tradition.pending ? tradition.pending.kind === 'processing'
            ? '이미 다음 아침의 가공 전승이 예약되어 있습니다. 사업과 가공은 하루 한 건을 함께 사용합니다.'
            : '이미 다음 아침의 전승 사업이 예약되어 있습니다. 선택을 바꿔도 예약을 옮기거나 환급하지 않습니다.'
            : tradition.lastReservedDay === state.day ? '전승 사업은 하루 한 건만 예약할 수 있습니다.'
              : faith.origin !== 'new_run' || faith.active?.domain !== 'craft' || !(faith.active.remaining >= 1)
                ? `${annualMode ? '올해' : '오늘'} 유효한 제작·건설 가르침 또는 가호의 남은 사용권 1회가 필요합니다.`
                : !source || source.status === 'unconfirmed' ? '전승 제공자의 실제 생애와 기여를 확인할 수 없습니다.'
                  : !project ? '현재 선택된 공동 사업이 없습니다.'
                    : projects.completed?.[project.id] ? '현재 선택한 사업은 이미 완성되었습니다.'
                      : !projectPrereqsMet(state, project) ? '현재 선택한 사업의 선행 연구가 필요합니다.'
                        : builders < 1 ? '현재 배치에 실제 건설대 일손이 1명 이상 필요합니다.'
                          : !projects.resourceCommitted?.[project.id] && !hasResources(state.inventory, project.cost || {})
                            ? '현재 선택한 사업에 투입할 실제 착수 자재가 부족합니다.'
                            : remainingWork <= baseWork ? '남은 작업을 기본 건설대 작업만으로 채울 수 있어 추가 전승 작업을 예약하지 않습니다.' : '';
  const nameOf = id => state.founderHistory?.members?.find(row => row.actorId === id)?.name || id;
  const projectNameOf = id => TRIBE_PROJECTS.find(row => row.id === id)?.name || '선택된 사업 없음';
  const pending = tradition.pending;
  const receipt = tradition.lastSettlement;
  const processingNameOf = id => CIVILIZATION_ACTION_DEFS.find(row => row.id === id)?.label || '가공 계획 없음';
  return { enabled, canReserve: !reason, reason,
    costText: '제작·건설 전승 사용권 1회 · AP/ST 소모 0 · 보유 AP 1 이상 필요 · 기존 사업 자재와 실제 건설대 일손 별도',
    effectText: '바로 다음 아침, 같은 사업의 실제 기본 건설 작업이 있을 때만 남은 필요량 안에서 작업 최대 +1. 하루 한 건이며 선택 변경·일손 0·자재 부족·완성 시 만료합니다. 이월·환급·추가 완성 보상은 없습니다.',
    summaryText: state.ended ? '런이 종료되어 예약된 추가 전승 작업은 실행되지 않습니다.'
      : pending?.kind === 'education' ? `${nameOf(pending.founderId)}의 전승을 ${getCivic(pending.civicId)?.name || '공교육'}의 ${duePeriod(pending.dueDay)} 교육에 예약했습니다.`
        : pending?.kind === 'processing' ? `${nameOf(pending.founderId)}의 전승을 ${processingNameOf(pending.actionId)}의 ${duePeriod(pending.dueDay)} 가공에 예약했습니다.`
        : pending ? `${nameOf(pending.founderId)}의 전승을 ${projectNameOf(pending.projectId)}의 ${duePeriod(pending.dueDay)} 공동 작업에 예약했습니다.`
      : reason || `${source.name}의 제작·건설 사용권 1회를 ${project.name}의 ${nextSettlement} 공동 작업에 맡길 수 있습니다.`,
    evidenceText: source ? `${source.name}의 실제 제작 ${Number(source.tallies.craft || 0)}회 · 캠프 관리 ${Number(source.tallies.camp || 0)}회 · 공동 사업 ${Number(source.tallies.project || 0)}회가 제작·건설 전승의 근거입니다. 살아 있는 인물은 가르침, 확인된 사망자는 가호로 이어집니다.`
      : '실제 제작·캠프 관리·공동 사업 기여가 합계 3회 이상인 창건자의 당일 제작·건설 전승이 필요합니다.',
    pending: pending ? { ...pending } : null,
    pendingText: pending?.kind === 'education'
      ? `${pending.dueDay}일차 아침 공교육 전승이 예약되어 있어 사업 전승을 함께 예약할 수 없습니다.`
      : pending?.kind === 'processing'
      ? `${state.ended ? '런 종료로 예약 실행 안 됨. ' : ''}${pending.reservedDay}일차 예약 · ${pending.dueDay}일차 아침 · ${processingNameOf(pending.actionId)} 목표 ${pending.targetStock}개 · ${nameOf(pending.founderId)} · 추가 가공 최대 1묶음. 사업과 가공의 예약은 하루 한 건을 공유합니다.`
      : pending ? `${state.ended ? '런 종료로 추가 작업은 실행되지 않습니다. ' : ''}${pending.reservedDay}일차 예약 · ${pending.dueDay}일차 아침 · ${projectNameOf(pending.projectId)} · ${nameOf(pending.founderId)} · 추가 작업 최대 1. 현재 사업 선택을 바꿔도 예약 대상은 바뀌지 않습니다.` : '',
    lastSettlement: receipt ? { ...receipt } : null,
    lastSettlementText: receipt?.kind === 'education'
      ? `${receipt.day}일차 공교육 · ${nameOf(receipt.founderId)} · ${educationTraditionReason(receipt.reason)}`
      : receipt?.kind === 'processing'
      ? `${receipt.day}일차 아침 · ${processingNameOf(receipt.actionId)} · ${nameOf(receipt.founderId)} · ${processingTraditionReason(receipt.reason)}`
      : receipt ? `${receipt.day}일차 아침 · 예약 ${projectNameOf(receipt.reservedProjectId)} · 실제 정산 ${projectNameOf(receipt.projectId)} · ${nameOf(receipt.founderId)} · 기본 작업 ${receipt.baseWork} + 전승 ${receipt.bonusWork} · 진행 ${receipt.progressBefore} → ${receipt.progressAfter}. ${projectTraditionReason(receipt.reason)}` : '',
    records: tradition.records.map(row => ({ ...row, projectName: projectNameOf(row.projectId), founderName: nameOf(row.founderId),
      text: `${projectNameOf(row.projectId)} · ${nameOf(row.founderId)}의 실제 공동 작업 전승 ${row.appliedWork} · ${row.firstDay}~${row.lastDay}일차 적용${row.completedDay ? ` · ${row.completedDay}일차 완성` : ' · 사업 진행 중'}` })),
    selectedProjectId: project?.id || '', selectedProjectName: project?.name || '',
    founderId: source?.founderId || '', founderName: source?.name || '',
    availableCharges: faith.active?.domain === 'craft' ? faith.active.remaining : 0,
    baseWork, remainingWork, bonusWork: reason ? 0 : 1 };
}

export function reserveProjectTraditionAction(state, actorId) {
  const summary = projectTraditionSummary(state, actorId || '');
  if (!livingActorForAction(state, actorId)) return addLog(state, '현재 활동 중인 생존 대원을 선택해야 합니다.');
  if (!summary.canReserve) return addLog(state, summary.reason);
  const reserved = reserveProjectTradition(consumeAncestralFavor(state, 'craft', { attempted: true }),
    { projectId: summary.selectedProjectId, founderId: summary.founderId });
  return addLog(reserved, `${summary.founderName}의 제작·건설 전승 1회를 ${summary.selectedProjectName}의 ${state.day + 1}일차 아침 실제 공동 작업에 예약했습니다. AP·ST·시간은 소비하지 않습니다.`);
}

export function processingTraditionSummary(state, actorId = '') {
  const tradition = normalizeProjectTradition(state.projectTradition, state);
  const faith = normalizeAncestralFaith(state.ancestralFaith, state);
  const calculation = tribeProcessingCalculation(state);
  const { plan, profile, workers, batches, materialBatches, neededBatches, safeStockBatches } = calculation;
  const actor = actorId ? livingActorForAction(state, actorId) : state.party.find(row => Number(row.hp || 0) > 0);
  const pending = tradition.pending;
  const receipt = tradition.lastSettlement;
  const sourceId = faith.active?.founderId || pending?.founderId || (receipt?.kind === 'processing' ? receipt.founderId : '') || '';
  const source = sourceId ? ancestralFaithRows(state).find(row => row.founderId === sourceId) : null;
  const enabled = tradition.origin === 'new_run';
  const reason = state.ended ? '종료된 런에서는 가공 전승을 예약할 수 없습니다.'
    : !enabled ? '이전 저장은 가공 전승을 새로 활성화하지 않습니다. 기존 생산과 기록은 유지합니다.'
      : !actor ? '현재 활동 중인 생존 대원을 선택해야 합니다.'
        : Number(state.ap || 0) < 1 ? '예약에 AP를 소비하지 않지만, 활동할 행동력 1 이상이 남아 있어야 합니다.'
          : pending ? '이미 다음 아침의 전승 투자가 예약되어 있습니다. 사업과 가공은 하루 한 건을 함께 사용합니다.'
            : tradition.lastReservedDay === state.day ? '사업과 가공 전승은 하루 한 건만 예약할 수 있습니다.'
              : faith.origin !== 'new_run' || faith.active?.domain !== 'craft' || !(faith.active.remaining >= 1)
                ? '오늘 유효한 제작·건설 가르침 또는 가호의 남은 사용권 1회가 필요합니다.'
                : !source || source.status === 'unconfirmed' ? '전승 제공자의 실제 생애와 기여를 확인할 수 없습니다.'
                  : calculation.blockedReason ? calculation.blockedReason
                    : batches < 1 || workers < 1 ? '실제 가공대 일손과 기본 가공 1묶음 이상이 필요합니다.'
                      : neededBatches <= batches ? '기본 가공만으로 목표 재고에 도달하여 추가 전승 묶음을 예약하지 않습니다.'
                        : materialBatches <= batches ? '기본 가공 뒤 추가 1묶음에 지불할 실제 재료가 부족합니다.'
                          : safeStockBatches <= batches ? '추가 묶음이 안전한 재고 수량 한도를 넘습니다.' : '';
  const nameOf = id => state.founderHistory?.members?.find(row => row.actorId === id)?.name || id;
  const actionNameOf = id => CIVILIZATION_ACTION_DEFS.find(row => row.id === id)?.label || '가공 계획 없음';
  const processingPending = pending?.kind === 'processing' ? pending : null;
  const processingReceipt = receipt?.kind === 'processing' ? receipt : null;
  const pendingText = processingPending
    ? `${state.ended ? '런 종료로 예약 실행 안 됨. ' : ''}${processingPending.reservedDay}일차 예약 · ${processingPending.dueDay}일차 아침 · ${actionNameOf(processingPending.actionId)} 목표 ${processingPending.targetStock}개 · ${nameOf(processingPending.founderId)} · 실제 기본 가공과 별도 재료 지불이 있을 때 추가 최대 1묶음. 대상 변경 시 이월·환급하지 않습니다.`
    : pending?.kind === 'education' ? `${pending.dueDay}일차 아침 공교육 전승이 예약되어 있어 가공 전승을 함께 예약할 수 없습니다.`
      : pending ? `${pending.dueDay}일차 아침의 ${TRIBE_PROJECTS.find(row => row.id === pending.projectId)?.name || '공동 사업'} 전승이 예약되어 있어 가공 전승을 함께 예약할 수 없습니다.` : '';
  const lastSettlementText = processingReceipt
    ? `${processingReceipt.day}일차 아침 · 예약 ${actionNameOf(processingReceipt.reservedActionId)} 목표 ${processingReceipt.reservedTargetStock}개 · ${nameOf(processingReceipt.founderId)} · 기본 ${processingReceipt.baseBatches} + 전승 ${processingReceipt.bonusBatches}묶음 · 재고 ${processingReceipt.stockBefore ?? '확인 불가'} → ${processingReceipt.stockAfter ?? '확인 불가'}. ${processingTraditionReason(processingReceipt.reason)}`
    : receipt?.kind === 'education' ? '직전 전승 정산은 공교육 기록입니다. 가공 실기여로 합산하지 않습니다.'
      : receipt ? '직전 전승 정산은 공동 사업 기록입니다. 가공 실기여로 합산하지 않습니다.' : '';
  return { enabled, canReserve: !reason, reason,
    costText: '기존 제작·건설 전승 사용권 1회 · 예약 시 정확히 1회 소모 · AP/ST 소모 0 · 보유 AP 1 이상 · 추가 묶음 재료 전액 별도',
    effectText: '같은 공정과 목표의 바로 다음 아침 실제 기본 가공이 1묶음 이상일 때만 남은 목표·실제 재료·수량 한도 안에서 추가 최대 1묶음. 사업과 하루 한 건을 공유하며 실패 시 이월·환급하지 않습니다.',
    evidenceText: source ? `${source.name}의 실제 제작 ${Number(source.tallies.craft || 0)}회 · 캠프 관리 ${Number(source.tallies.camp || 0)}회 · 공동 사업 ${Number(source.tallies.project || 0)}회가 제작·건설 전승의 근거입니다. ${source.status === 'deceased' ? '확인된 사망자의 가호' : '살아 있는 인물의 가르침'}도 같은 1묶음 한도를 사용합니다.`
      : '실제 제작·캠프 관리·공동 사업 기여가 합계 3회 이상인 창건자의 당일 제작·건설 전승이 필요합니다.',
    summaryText: state.ended ? '런 종료로 남은 예약은 실행되지 않습니다. 실제 아침 정산이 없으면 새 정산 기록을 만들지 않습니다.'
      : pendingText || reason || `${source.name}의 사용권 1회를 ${profile.label}의 다음 아침 추가 가공에 투자할 수 있습니다.`,
    pending: pending ? { ...pending } : null, pendingText, lastSettlement: processingReceipt ? { ...processingReceipt } : null,
    lastSettlementText, records: (tradition.processingRecords || []).map(row => ({ ...row,
      text: `${actionNameOf(row.actionId)} · ${nameOf(row.founderId)}의 실제 추가 가공 ${row.appliedBatches}묶음 · ${row.firstDay}~${row.lastDay}일차 적용` })),
    selectedActionId: plan.actionId, selectedActionName: profile?.label || '가공 계획 없음', selectedTargetStock: plan.targetStock,
    founderId: source?.founderId || '', founderName: source?.name || '',
    modeLabel: source ? source.status === 'deceased' ? '시조신의 가호' : source.status === 'unconfirmed' ? '제공 인물 확인 불가' : '생전 가르침' : '',
    executorName: actor?.name || '',
    availableCharges: faith.active?.domain === 'craft' ? faith.active.remaining : 0,
    workers, baseBatches: batches, bonusBatches: reason ? 0 : 1 };
}

export function reserveProcessingTraditionAction(state, actorId) {
  const summary = processingTraditionSummary(state, actorId || '');
  if (!livingActorForAction(state, actorId)) return addLog(state, '현재 활동 중인 생존 대원을 선택해야 합니다.');
  if (!summary.canReserve) return addLog(state, summary.reason);
  const reserved = reserveProcessingTradition(consumeAncestralFavor(state, 'craft', { attempted: true }),
    { actionId: summary.selectedActionId, targetStock: summary.selectedTargetStock, founderId: summary.founderId });
  return addLog(reserved, `${summary.founderName}의 제작·건설 전승 1회를 ${summary.selectedActionName} 목표 ${summary.selectedTargetStock}개의 ${state.day + 1}일차 아침 가공에 예약했습니다. 추가 묶음의 실제 재료는 별도로 지불합니다.`);
}

export function projectActionEstimate(state, actorId, projectId = '') {
  const current = normalizeState(state);
  const actor = getActor(current, actorId);
  const project = getProject(projectId || current.projects.selectedProjectId);
  const campSkill = Number(actor?.stats?.camp || 5);
  const work = clamp(1 + Math.floor(campSkill / 5) + Number(current.camp.workbenchLevel || 0), 1, 4);
  const staminaCost = isAnnualMode(current) ? 0 : Math.max(6, 18 - Math.floor(campSkill / 2) - Number(current.camp.workbenchLevel || 0) * 2);
  return {
    project,
    work,
    staminaCost,
  };
}

export function runProjectAction(state, actorId, projectId = '', options = {}) {
  const current = normalizeState(state);
  if (current.ended || Number(current.ap || 0) <= 0) return addLog(current, '프로젝트 작업에 사용할 행동력이 부족합니다.');
  const actor = livingActorForAction(current, actorId);
  if (!actor) return addLog(current, '살아 있는 대원을 선택해야 프로젝트 작업을 진행할 수 있습니다.');
  const targetId = projectId || current.projects.selectedProjectId || nextAvailableProjectId(current);
  const row = projectRows(current).find((project) => project.id === targetId);
  if (!row) return addLog(current, '진행할 부족 프로젝트가 없습니다.');
  if (row.completed) return addLog(current, `${topicParticle(row.name)} 이미 완성됐습니다.`);
  if (!row.available) return addLog(current, `${row.name} 착수에 필요한 기술: ${row.missingPrereqs.join(', ') || '없음'}.`);
  if (!row.committed && !hasResources(current.inventory, row.cost || {})) {
    return addLog(current, `${row.name} 착수 재료가 부족합니다. 필요: ${row.costText}.`);
  }

  const estimate = projectActionEstimate(current, actorId, row.id);
  const projectState = normalizeProjectState(current.projects);
  let next = {
    ...current,
    inventory: row.committed ? { ...current.inventory } : spendResources(current.inventory, row.cost || {}),
    projects: {
      ...projectState,
      selectedProjectId: row.id,
      resourceCommitted: { ...projectState.resourceCommitted, [row.id]: true },
      progress: {
        ...projectState.progress,
        [row.id]: Math.min(row.work, Number(projectState.progress?.[row.id] || 0) + estimate.work),
      },
    },
    counters: { ...current.counters, camp: Number(current.counters?.camp || 0) + 1 },
  };
  const progress = Number(next.projects.progress?.[row.id] || 0);
  if (!row.committed) next = addLog(next, `${row.name} 착수. ${objectParticle(row.costText)} 공동 자재로 투입했습니다.`);
  next = addLog(next, `${actor.name}의 프로젝트 작업: ${row.name} +${estimate.work} (${progress}/${row.work}).`);

  next = recordFounderDeed(next, { actorId, kind: 'project', success: true, target: row.id });
  if (progress >= row.work) next = completeProjectIfReady(next, row);

  next = recordResearchEvent(next, { kind: 'camp', campKind: 'project' });
  return afterAction(next, actorId, estimate.staminaCost, 3, options);
}

export function canSelectActionZone(state) {
  if (isAnnualMode(state)) return false;
  return hasTechPassive(state, 'ZONE_SELECTION');
}

function getRegion(regionId) {
  return WORLD_REGIONS.find((region) => region.id === regionId) || null;
}

export function regionRows(state) {
  const current = normalizeState(state);
  const exploration = normalizeExplorationState(current.exploration);
  const selectionUnlocked = canSelectActionZone(current);
  return WORLD_REGIONS.map((region) => {
    const zone = ZONES.find((row) => row.id === region.zoneId) || ZONES[0];
    const revealed = Boolean(exploration.revealed?.[region.id]);
    return {
      ...region,
      zone,
      zoneName: zone.name,
      revealed,
      visits: Number(exploration.visits?.[region.id] || 0),
      selected: exploration.selectedRegionId === region.id,
      selectable: selectionUnlocked && revealed && !region.safe,
      recentlyDiscovered: exploration.lastDiscoveredId === region.id && Number(exploration.discoverySerial || 0) > 0,
      dangerLabel: region.danger <= 1 ? '안전' : region.danger <= 3 ? '주의' : '위험',
      yieldPct: Math.round(Number(region.yieldBonus || 0) * 100),
      rarePct: Math.round(Number(region.rareBonus || 0) * 100),
    };
  });
}

export function explorationSummary(state) {
  const rows = regionRows(state);
  const revealedRows = rows.filter((region) => region.revealed);
  const selected = rows.find((region) => region.selected && region.revealed && !region.safe)
    || revealedRows.find((region) => !region.safe)
    || rows[0];
  return {
    rows,
    selected,
    revealed: revealedRows.length,
    total: rows.length,
    frontier: rows.filter((region) => !region.revealed && region.neighbors.some((neighborId) => rows.find((row) => row.id === neighborId)?.revealed)).length,
    selectionUnlocked: canSelectActionZone(state),
    label: `${revealedRows.length}/${rows.length} 지역 발견`,
  };
}

export function selectRegionAction(state, regionId) {
  const current = normalizeState(state);
  if (!canSelectActionZone(current)) return addLog(current, '지도 제작 연구를 완료하면 행동 지역을 지정할 수 있습니다.');
  const region = regionRows(current).find((row) => row.id === regionId);
  if (!region?.revealed || region.safe) return addLog(current, '아직 행동 지역으로 지정할 수 없는 곳입니다.');
  return addLog({
    ...current,
    exploration: { ...current.exploration, selectedRegionId: region.id },
  }, `행동 지역을 ${directionParticle(region.name)} 지정했습니다.`);
}

export function civilizationMilestoneRows(state) {
  const current = normalizeState(state);
  const season = isAnnualMode(current)
    ? { id: 'annual', name: '연간 공동체 운영', note: '공동체 생산과 배식을 한 해씩 정산하고, 예고된 흉작은 해당 연도의 곡물 수확에 반영합니다.' }
    : seasonForDay(current.day);
  const eraOrder = ['PRIMITIVE', 'NEOLITHIC', 'ANCIENT', 'CLASSICAL', 'MEDIEVAL', 'EARLY_MODERN', 'MODERN_EARLY', 'MODERN_LATE'];
  const eraLabels = { PRIMITIVE: '원시', NEOLITHIC: '신석기', ANCIENT: '고대', CLASSICAL: '고전', MEDIEVAL: '중세', EARLY_MODERN: '근세', MODERN_EARLY: '전기 근대', MODERN_LATE: '후기 근대' };
  const completedEras = TECH_TREE
    .filter((tech) => current.research.completed?.[tech.id])
    .map((tech) => tech.era);
  const eraId = eraOrder.reduce((latest, era) => (completedEras.includes(era) ? era : latest), 'PRIMITIVE');
  const selectedTech = getTechnology(current.research.selectedTechId);
  const researchProgress = Number(current.research.progress?.[selectedTech?.id] || 0);
  const civicSummary = civicsSummary(current);
  const selectedCivic = civicSummary.selected;
  const projects = projectRows(current);
  const selectedProject = projects.find((project) => project.selected && !project.completed)
    || projects.find((project) => project.available && !project.completed);
  const exploration = explorationSummary(current);
  return {
    season,
    eraId,
    eraLabel: eraLabels[eraId] || eraId,
    rows: [
      {
        id: 'season', action: 'season', label: `${season.name} ${season.dayInSeason}/${season.length}일`,
        value: season.daysRemaining ? `${season.daysRemaining}일 후 계절 전환` : '다음 날 계절 전환', detail: season.note,
      },
      {
        id: 'research', action: 'research', label: selectedTech?.name || '연구 목표 없음',
        value: selectedTech ? `${Math.max(0, Number(selectedTech.cost || 0) - researchProgress)} RP 남음` : '목표를 지정하세요',
        detail: selectedTech ? `현재 ${researchProgress}/${selectedTech.cost}` : '부족 발전 후 연구가 해금됩니다.',
      },
      {
        id: 'civics', action: 'policy', label: selectedCivic?.name || '사회 제도 목표 없음',
        value: selectedCivic ? `${Math.max(0, Number(selectedCivic.cost || 0) - Number(selectedCivic.progress || 0))} CP 남음` : '목표를 지정하세요',
        detail: selectedCivic ? `영감 ${selectedCivic.inspirationStatus?.current || 0}/${selectedCivic.inspirationStatus?.target || 0}` : '부족 발전 후 사회 제도가 해금됩니다.',
      },
      {
        id: 'project', action: 'project', label: selectedProject?.name || '다음 부족 프로젝트',
        value: selectedProject ? `${Math.max(0, selectedProject.work - selectedProject.progress)} 작업 남음` : '진행 가능한 사업 없음',
        detail: selectedProject?.effectText || '연구를 진행해 새 공동 사업을 해금하세요.',
      },
      {
        id: 'exploration', action: 'discover', label: '세계 탐사', value: exploration.label,
        detail: exploration.frontier ? `인접한 미탐사 지역 ${exploration.frontier}곳` : '현재 확인 가능한 경계를 모두 조사했습니다.',
      },
    ],
  };
}

function hasTechCampUnlock(state, campId) {
  const research = normalizeResearch(state.research);
  return TECH_TREE.some((tech) => research.completed?.[tech.id] && (tech.unlocks?.camp || []).includes(campId));
}

function bookSystemActive(state) {
  return hasTechPassive(state, 'BOOK_SYSTEM_UNLOCK');
}

function bookCraftChanceBonus(state) {
  if (!bookSystemActive(state) || Number(state.inventory?.book_craft_guide || 0) <= 0) return 0;
  return 0.04 + Number(state.camp?.libraryShelfLevel || 0) * 0.02 + (hasTechPassive(state, 'BOOK_BONUS_UP') ? 0.01 : 0);
}

function bookCampStaminaReduction(state) {
  if (!bookSystemActive(state) || Number(state.inventory?.book_camp_manual || 0) <= 0) return 0;
  return 2 + Number(state.camp?.libraryShelfLevel || 0) + (hasTechPassive(state, 'BOOK_BONUS_UP') ? 1 : 0);
}

function bookResearchBonus(state) {
  if (!bookSystemActive(state)) return 0;
  const books = Number(state.inventory?.book_craft_guide || 0) + Number(state.inventory?.book_camp_manual || 0);
  const tablets = hasTechPassive(state, 'TABLET_RESEARCH_UP') ? Number(state.inventory?.clay_tablet || 0) : 0;
  return Math.min(4, books + tablets);
}

function completeTechIfReady(state, techId) {
  const research = normalizeResearch(state.research);
  const tech = getTechnology(techId);
  if (!tech || research.completed[tech.id]) return state;
  const progress = Number(research.progress[tech.id] || 0);
  if (progress < tech.cost) return state;
  const actionWasUnlocked = researchSystemStatus(state).actionUnlocked;
  const unlockGroups = researchUnlockGroups(tech);
  const nextResearch = {
    ...research,
    progress: { ...research.progress, [tech.id]: tech.cost },
    completed: { ...research.completed, [tech.id]: true },
    lastCompletedTechId: tech.id,
    lastCompletedTechName: tech.name,
    lastUnlockText: unlockGroups.unlockText,
    lastUnlockedActions: unlockGroups.actions,
    completionSerial: Number(research.completionSerial || 0) + 1,
  };
  if (nextResearch.selectedTechId === tech.id) {
    nextResearch.selectedTechId = nextAvailableTech(nextResearch)?.id || tech.id;
  }
  let next = addLog({ ...state, research: nextResearch }, `연구 완료: ${tech.name}`);
  if (!actionWasUnlocked && researchSystemStatus(next).actionUnlocked) {
    next = addLog(next, '연구 행동 해금: 기초 학문과 건설 기술이 갖춰져 이제 부족원이 직접 연구할 수 있습니다.');
  }
  return finishMonumentTask(applyResearchBreakthroughs(next), 'research', tech);
}

function addResearchProgress(state, techId, points, source = '연구', options = {}) {
  if (!researchSystemStatus(state).unlocked) return state;
  const research = normalizeResearch(state.research);
  const tech = getTechnology(techId);
  if (!tech) return state;
  if (research.completed[tech.id]) return state;
  if (!prereqsMet(research, tech)) return addLog({ ...state, research }, missingPrereqMessage(research, tech));
  const previousPoints = Number(research.progress[tech.id] || 0);
  const progress = Math.min(tech.cost, previousPoints + Math.max(0, Math.floor(points)));
  let next = {
    ...state,
    research: {
      ...research,
      progress: { ...research.progress, [tech.id]: progress },
    },
  };
  const entry = state.monumentLegacy;
  if (progress > previousPoints && entry && entry.completedYear === null && entry.targetId === tech.id
    && options.contributorId === entry.successorId && monumentEvidence(entry.deed)?.kind === 'research') {
    const directResearchPoints = Math.min(progress, entry.directResearchPoints + (progress - previousPoints));
    next = { ...next, monumentLegacy: { ...entry, directResearchPoints } };
  }
  const withLog = options.silent
    ? next
    : addLog(next, `${source}: ${tech.name} +${Math.max(0, Math.floor(points))}RP (${progress}/${tech.cost})`);
  return completeTechIfReady(withLog, tech.id);
}

function completeCivicIfReady(state, civicId) {
  const research = normalizeResearch(state.research);
  const civics = normalizeCivics(state.civics, research);
  const civic = getCivic(civicId);
  if (!civic || civics.completed?.[civic.id]) return state;
  const progress = Number(civics.progress?.[civic.id] || 0);
  if (progress < civic.cost) return state;
  const unlockGroups = researchUnlockGroups(civic);
  const nextCivics = {
    ...civics,
    progress: { ...civics.progress, [civic.id]: civic.cost },
    completed: { ...civics.completed, [civic.id]: true },
    lastCompletedCivicId: civic.id,
    lastCompletedCivicName: civic.name,
    lastUnlockText: unlockGroups.unlockText,
    lastUnlockedActions: unlockGroups.actions,
    completionSerial: Number(civics.completionSerial || 0) + 1,
  };
  if (nextCivics.selectedCivicId === civic.id) {
    nextCivics.selectedCivicId = nextAvailableCivic(
      { ...research, completed: { ...research.completed, [civic.id]: true } },
      nextCivics,
    )?.id || civic.id;
  }
  const nextResearch = {
    ...research,
    completed: { ...research.completed, [civic.id]: true },
  };
  const next = addLog(
    { ...state, research: nextResearch, civics: nextCivics },
    `사회 제도 확립: ${civic.name}`,
  );
  return applyResearchBreakthroughs(next);
}

function addCivicProgress(state, civicId, points, source = '문화', options = {}) {
  if (!civicsSystemStatus(state).unlocked) return state;
  const research = normalizeResearch(state.research);
  const civics = normalizeCivics(state.civics, research);
  const civic = getCivic(civicId);
  if (!civic || civics.completed?.[civic.id]) return state;
  if (!prereqsMet(research, civic)) return addLog(state, missingPrereqMessage(research, civic));
  const gain = Math.max(0, Math.floor(points));
  const progress = Math.min(civic.cost, Number(civics.progress?.[civic.id] || 0) + gain);
  const next = {
    ...state,
    civics: {
      ...civics,
      progress: { ...civics.progress, [civic.id]: progress },
    },
  };
  const withLog = options.silent
    ? next
    : addLog(next, `${source}: ${civic.name} +${gain}CP (${progress}/${civic.cost})`);
  return completeCivicIfReady(withLog, civic.id);
}

function researchTriggerProgress(state, trigger) {
  const research = normalizeResearch(state.research);
  const counters = research.counters || {};
  const target = Math.max(1, Number(trigger?.count || 1));
  let current = 0;
  if (trigger.type === 'actionSuccess') current = Number(counters.actionSuccess?.[trigger.action] || 0);
  if (trigger.type === 'actionFail') current = Number(counters.actionFail?.[trigger.action] || 0);
  if (trigger.type === 'recipeCraft') current = Number(counters.recipeCraft?.[trigger.recipeId] || 0);
  if (trigger.type === 'campAction') current = Number(counters.campAction?.[trigger.kind] || 0);
  if (trigger.type === 'haveItem') current = Number(state.inventory?.[trigger.itemId] || 0);
  if (trigger.type === 'surviveDays') current = Number(state.day || 1);
  if (trigger.type === 'campLevel') current = Number(state.camp?.[trigger.key] || 0);
  if (trigger.type === 'weatherSeen') current = Number(counters.weatherSeen?.[trigger.weatherId] || 0);
  if (trigger.type === 'weatherTypes') {
    current = Object.values(counters.weatherSeen || {}).filter((value) => Number(value || 0) > 0).length;
  }
  if (trigger.type === 'campFireDays') current = Number(counters.campFireDays || 0);
  return {
    current,
    target,
    done: current >= target,
  };
}

function applyResearchBreakthrough(state, kind) {
  const status = researchSystemStatus(state);
  if (!status.unlocked) return state;
  const kindLabel = kind === 'inspiration' ? '영감' : '유레카';
  let next = { ...state, research: normalizeResearch(state.research) };
  for (const tech of TECHNOLOGY_TREE) {
    const trigger = tech[kind];
    if (!trigger || next.research[kind]?.[tech.id] || next.research.completed[tech.id]) continue;
    if (!researchTriggerProgress(next, trigger).done) continue;
    if (!prereqsMet(next.research, tech)) continue;
    const eurekaMultiplier = kind === 'eureka'
      ? (hasTechPassive(next, 'EUREKA_BONUS_UP') ? 1.2 : 1)
        * (hasTechPassive(next, 'NATURAL_PHILOSOPHY_EUREKA_UP') ? 1.15 : 1)
        * (hasTechPassive(next, 'HUMANISM_BREAKTHROUGH_UP') ? 1.1 : 1)
        * (hasTechPassive(next, 'RENAISSANCE_HUMANISM_BREAKTHROUGH_UP') ? 1.1 : 1)
        * (hasTechPassive(next, 'EMPIRICISM_EUREKA_UP') ? 1.15 : 1)
        * (hasTechPassive(next, 'SCIENTIFIC_METHOD_EUREKA_UP') ? 1.15 : 1)
        * (hasTechPassive(next, 'ENLIGHTENMENT_BREAKTHROUGH_UP') ? 1.1 : 1)
        * (1 + passiveStackCount(next, 'MODERN_SCIENCE_TECH_STACK') * 0.03)
        * (1 + passiveStackCount(next, 'MODERN_SCIENCE_CIVIC_STACK') * 0.03)
      : 1;
    const inspirationMultiplier = kind === 'inspiration'
      ? (hasTechPassive(next, 'INSPIRATION_BONUS_UP') ? 1.25 : 1)
        * (hasTechPassive(next, 'ROMANCE_INSPIRATION_UP') ? 1.15 : 1)
        * (hasTechPassive(next, 'HUMANISM_BREAKTHROUGH_UP') ? 1.1 : 1)
        * (hasTechPassive(next, 'RENAISSANCE_HUMANISM_BREAKTHROUGH_UP') ? 1.1 : 1)
        * (hasTechPassive(next, 'PUBLIC_DEBATE_INSPIRATION_UP') ? 1.15 : 1)
        * (hasTechPassive(next, 'PUBLIC_SPHERE_INSPIRATION_UP') ? 1.15 : 1)
        * (hasTechPassive(next, 'ENLIGHTENMENT_BREAKTHROUGH_UP') ? 1.1 : 1)
        * (1 + passiveStackCount(next, 'MODERN_MEDIA_CIVIC_STACK') * 0.04)
        * (1 + passiveStackCount(next, 'MODERN_FAITH_CIVIC_STACK') * 0.03)
      : 1;
    const bonus = Math.ceil(tech.cost * Number(trigger.bonusPct || 0) * eurekaMultiplier * inspirationMultiplier);
    next = {
      ...next,
      research: {
        ...next.research,
        [kind]: { ...next.research[kind], [tech.id]: true },
      },
    };
    next = addLog(next, `${kindLabel}: ${tech.name} (${trigger.desc})`);
    next = addResearchProgress(next, tech.id, bonus, kindLabel);
  }
  return next;
}

function applyCivicInspirations(state) {
  const status = civicsSystemStatus(state);
  if (!status.unlocked) return state;
  let next = {
    ...state,
    research: normalizeResearch(state.research),
    civics: normalizeCivics(state.civics, state.research),
  };
  for (const civic of CIVIC_TREE) {
    const trigger = civic.inspiration;
    if (!trigger || next.civics.inspiration?.[civic.id] || next.civics.completed?.[civic.id]) continue;
    if (!researchTriggerProgress(next, trigger).done) continue;
    if (!prereqsMet(next.research, civic)) continue;
    const multiplier = (hasTechPassive(next, 'INSPIRATION_BONUS_UP') ? 1.25 : 1)
      * (hasTechPassive(next, 'ROMANCE_INSPIRATION_UP') ? 1.15 : 1)
      * (hasTechPassive(next, 'HUMANISM_BREAKTHROUGH_UP') ? 1.1 : 1)
      * (hasTechPassive(next, 'RENAISSANCE_HUMANISM_BREAKTHROUGH_UP') ? 1.1 : 1)
      * (hasTechPassive(next, 'PUBLIC_SPHERE_INSPIRATION_UP') ? 1.15 : 1)
      * (hasTechPassive(next, 'ENLIGHTENMENT_BREAKTHROUGH_UP') ? 1.1 : 1)
      * (1 + passiveStackCount(next, 'MODERN_MEDIA_CIVIC_STACK') * 0.04)
      * (1 + passiveStackCount(next, 'MODERN_FAITH_CIVIC_STACK') * 0.03);
    const bonus = Math.ceil(civic.cost * Number(trigger.bonusPct || 0) * multiplier);
    next = {
      ...next,
      civics: {
        ...next.civics,
        inspiration: { ...next.civics.inspiration, [civic.id]: true },
      },
    };
    next = addLog(next, `영감: ${civic.name} (${trigger.desc})`);
    next = addCivicProgress(next, civic.id, bonus, '영감');
  }
  return next;
}

function applyResearchBreakthroughs(state) {
  return applyCivicInspirations(applyResearchBreakthrough(state, 'eureka'));
}

function recordResearchEvent(state, event) {
  const research = normalizeResearch(state.research);
  const counters = {
    ...research.counters,
    actionSuccess: { ...research.counters.actionSuccess },
    actionFail: { ...research.counters.actionFail },
    recipeCraft: { ...research.counters.recipeCraft },
    campAction: { ...research.counters.campAction },
    weatherSeen: { ...research.counters.weatherSeen },
    campFireDays: Math.max(0, Number(research.counters.campFireDays || 0)),
  };
  if (event.kind === 'action') {
    const bucket = event.ok ? counters.actionSuccess : counters.actionFail;
    bucket[event.action] = Number(bucket[event.action] || 0) + 1;
  }
  if (event.kind === 'recipe' && event.ok) counters.recipeCraft[event.recipeId] = Number(counters.recipeCraft[event.recipeId] || 0) + 1;
  if (event.kind === 'camp') counters.campAction[event.campKind] = Number(counters.campAction[event.campKind] || 0) + 1;
  if (event.kind === 'day') {
    counters.weatherSeen[event.weatherId] = Number(counters.weatherSeen[event.weatherId] || 0) + 1;
    if (event.fireKept) counters.campFireDays = Number(counters.campFireDays || 0) + 1;
  }
  return applyResearchBreakthroughs({ ...state, research: { ...research, counters } });
}

function autoResearchForDay(state) {
  if (!researchSystemStatus(state).unlocked) return state;
  const research = normalizeResearch(state.research);
  const techId = research.selectedTechId || nextAvailableTech(research)?.id;
  if (!techId) return state;
  const points = clamp(
    2
    + Number(state.camp.workbenchLevel || 0)
    + Number(state.camp.archiveRoomLevel || 0)
    + Number(state.camp.scribeDeskLevel || 0)
    + Number(state.camp.libraryShelfLevel || 0)
    + (hasTechPassive(state, 'RESEARCH_NOTE_UP') ? 1 : 0)
    + (hasTechPassive(state, 'RESEARCH_POINT_BONUS') ? 1 : 0)
    + (hasTechPassive(state, 'RESEARCH_POINT_BONUS_2') ? 1 : 0)
    + (hasTechPassive(state, 'RESEARCH_POINT_BONUS_3') ? 2 : 0)
    + (hasTechPassive(state, 'RESEARCH_POINT_BONUS_4') ? 2 : 0)
    + (hasTechPassive(state, 'STATE_RESEARCH_UP') ? 1 : 0)
    + (hasTechPassive(state, 'CLASSICAL_EDUCATION_RESEARCH_UP') ? 2 : 0)
    + (hasTechPassive(state, 'IMPERIAL_ADMIN_AUTO_UP') ? 1 : 0)
    + (hasTechPassive(state, 'WATERMILL_RESEARCH_UP') ? 1 : 0)
    + (hasTechPassive(state, 'MECHANICAL_CLOCK_RESEARCH_UP') ? 2 : 0)
    + (hasTechPassive(state, 'PAPER_RESEARCH_UP') ? 2 : 0)
    + (hasTechPassive(state, 'PRINTING_RESEARCH_UP') ? 2 : 0)
    + (hasTechPassive(state, 'SCHOLASTIC_RESEARCH_UP') ? 2 : 0)
    + (hasTechPassive(state, 'CATHEDRAL_RESEARCH_UP') ? 1 : 0)
    + (hasTechPassive(state, 'UNIVERSITY_RESEARCH_UP') ? 3 : 0)
    + (hasTechPassive(state, 'MOVABLE_TYPE_RESEARCH_UP') ? 2 : 0)
    + (hasTechPassive(state, 'PRINT_WORKSHOP_RESEARCH_UP') ? 2 : 0)
    + (hasTechPassive(state, 'BUREAUCRACY_AUTO_RESEARCH_UP') ? 2 : 0)
    + (hasTechPassive(state, 'SCIENTIFIC_SOCIETY_RESEARCH_UP') ? 3 : 0)
    + (hasTechPassive(state, 'PRECISION_CLOCK_RESEARCH_UP') ? 2 : 0)
    + (hasTechPassive(state, 'CLASSICAL_MECHANICS_RESEARCH_UP') ? 3 : 0)
    + passiveStackCount(state, 'MODERN_SCIENCE_TECH_STACK')
    + passiveStackCount(state, 'MODERN_SCIENCE_CIVIC_STACK')
    + Math.floor(passiveStackCount(state, 'MODERN_MEDIA_TECH_STACK') / 2)
    + (hasCompletedProject(state, 'council-fire') ? 1 : 0)
    + bookResearchBonus(state),
    2,
    36
  );
  return addResearchProgress({ ...state, research }, techId, points, isAnnualMode(state) ? '연간 시설 연구' : '일일 연구');
}

function autoResearchForTurn(state) {
  if (!researchSystemStatus(state).unlocked) return state;
  const research = normalizeResearch(state.research);
  const techId = research.selectedTechId || nextAvailableTech(research)?.id;
  if (!techId) return state;
  const points = 1
    + (hasTechPassive(state, 'RESEARCH_POINT_BONUS_4') ? 1 : 0)
    + (hasTechPassive(state, 'IMPERIAL_ADMIN_AUTO_UP') ? 1 : 0)
    + (hasTechPassive(state, 'PRINTING_RESEARCH_UP') ? 1 : 0)
    + (hasTechPassive(state, 'UNIVERSITY_RESEARCH_UP') ? 1 : 0)
    + (hasTechPassive(state, 'MOVABLE_TYPE_RESEARCH_UP') ? 1 : 0)
    + (hasTechPassive(state, 'BUREAUCRACY_AUTO_RESEARCH_UP') ? 1 : 0)
    + (hasTechPassive(state, 'SCIENTIFIC_SOCIETY_RESEARCH_UP') ? 1 : 0)
    + (hasTechPassive(state, 'PRECISION_CLOCK_RESEARCH_UP') ? 1 : 0)
    + (hasTechPassive(state, 'CLASSICAL_MECHANICS_RESEARCH_UP') ? 1 : 0)
    + Math.ceil(passiveStackCount(state, 'MODERN_SCIENCE_TECH_STACK') / 2)
    + Math.ceil(passiveStackCount(state, 'MODERN_SCIENCE_CIVIC_STACK') / 2)
    + (hasCompletedProject(state, 'council-fire') ? 1 : 0);
  return addResearchProgress({ ...state, research }, techId, points, '턴 연구', { silent: true });
}

function activeCivicForState(state) {
  const research = normalizeResearch(state.research);
  const civics = normalizeCivics(state.civics, research);
  const selected = getCivic(civics.selectedCivicId);
  if (selected && !civics.completed?.[selected.id] && prereqsMet(research, selected)) return selected;
  return nextAvailableCivic(research, civics);
}

function debateTargetsForState(state) {
  if (!researchSystemStatus(state).unlocked) return { technology: null, civic: null };
  return { technology: exchangeTechnology(state), civic: activeCivicForState(state) };
}

function autoCivicsForDay(state) {
  if (!civicsSystemStatus(state).unlocked) return state;
  const civic = activeCivicForState(state);
  if (!civic) return state;
  const morale = Number(normalizeTribeState(state.tribe).morale || 0);
  const points = clamp(
    1
      + Number(state.camp.archiveRoomLevel || 0)
      + Number(state.camp.scribeDeskLevel || 0)
      + Number(state.camp.libraryShelfLevel || 0)
      + (morale >= 60 ? 1 : 0)
      + (hasCompletedProject(state, 'council-fire') ? 1 : 0)
      + (hasTechPassive(state, 'DRAMA_SCORE_UP') ? 1 : 0)
      + (hasTechPassive(state, 'REPUBLIC_COUNCIL_CP_UP') ? 1 : 0)
      + (hasTechPassive(state, 'ATHLETIC_MORALE_UP') ? 1 : 0)
      + (hasTechPassive(state, 'RHETORIC_CULTURE_UP') ? 1 : 0)
      + (hasTechPassive(state, 'IMPERIAL_ADMIN_AUTO_UP') ? 1 : 0)
      + (hasTechPassive(state, 'EPIC_CULTURE_UP') ? 1 : 0)
      + (hasTechPassive(state, 'COURT_CULTURE_UP') ? 1 : 0)
      + (hasTechPassive(state, 'SACRED_MUSIC_RECOVERY_UP') ? 1 : 0)
      + (hasTechPassive(state, 'CODIFIED_THEOLOGY_RECOVERY_UP') ? 1 : 0)
      + (hasTechPassive(state, 'REFORMATION_CULTURE_UP') ? 1 : 0)
      + (hasTechPassive(state, 'PATRONAGE_CULTURE_UP') ? 1 : 0)
      + (hasTechPassive(state, 'BUREAUCRACY_AUTO_RESEARCH_UP') ? 1 : 0)
      + (hasTechPassive(state, 'COPPERPLATE_CULTURE_UP') ? 1 : 0)
      + (hasTechPassive(state, 'ENLIGHTENED_THEOLOGY_CULTURE_UP') ? 1 : 0)
      + (hasTechPassive(state, 'CONSTITUTIONAL_ASSEMBLY_SCORE_UP') ? 1 : 0)
      + passiveStackCount(state, 'MODERN_MEDIA_CIVIC_STACK')
      + passiveStackCount(state, 'MODERN_FAITH_CIVIC_STACK')
      + Math.floor(passiveStackCount(state, 'MODERN_MEDIA_TECH_STACK') / 2),
    1,
    18,
  );
  return addCivicProgress(state, civic.id, points, '일일 문화');
}

function autoCivicsForTurn(state) {
  if (!civicsSystemStatus(state).unlocked) return state;
  const civic = activeCivicForState(state);
  if (!civic) return state;
  const points = 1
    + (hasCompletedProject(state, 'council-fire') ? 1 : 0)
    + (hasTechPassive(state, 'IMPERIAL_ADMIN_AUTO_UP') ? 1 : 0)
    + (hasTechPassive(state, 'PUBLIC_SPHERE_INSPIRATION_UP') ? 1 : 0)
    + Math.ceil(passiveStackCount(state, 'MODERN_MEDIA_CIVIC_STACK') / 2)
    + Math.ceil(passiveStackCount(state, 'MODERN_FAITH_CIVIC_STACK') / 2);
  return addCivicProgress(state, civic.id, points, '턴 문화', { silent: true });
}

export function inventoryWeight(inventory) {
  return Object.entries(inventory).reduce((sum, [id, qty]) => sum + Number(qty || 0) * Number(ITEMS[id]?.weight || 1), 0);
}

function equipmentWeight(equipment = {}) {
  return Object.values(equipment).reduce((sum, slots) => (
    sum + Object.values(slots || {}).reduce((slotSum, itemId) => (
      slotSum + (itemId ? Number(ITEMS[itemId]?.weight || 0) : 0)
    ), 0)
  ), 0);
}

export function totalCarryWeight(state) {
  const current = normalizeState(state);
  return inventoryWeight(current.inventory) + equipmentWeight(current.equipment);
}

function equipmentBonus(state, actorId, bucket, key) {
  const slots = normalizeEquipment(state.equipment, state.party)[actorId] || {};
  return Object.values(slots).reduce((sum, itemId) => (
    sum + Number(ITEMS[itemId]?.[bucket]?.[key] || 0)
  ), 0);
}

function actorInsulation(state, actorId) {
  const slots = normalizeEquipment(state.equipment, state.party)[actorId] || {};
  return Object.values(slots).reduce((sum, itemId) => sum + Number(ITEMS[itemId]?.insulation || 0), 0);
}

export function partyInsulation(state) {
  const current = normalizeState(state);
  if (!current.party.length) return 0;
  const total = current.party.reduce((sum, member) => sum + actorInsulation(current, member.id), 0);
  return Math.round((total / current.party.length) * 10) / 10;
}

function isEquipped(state, actorId, itemId) {
  return Object.values(normalizeEquipment(state.equipment, state.party)[actorId] || {}).includes(itemId);
}

export function equipmentRows(state, actorId) {
  const current = normalizeState(state);
  const equipment = normalizeEquipment(current.equipment, current.party);
  const slots = equipment[actorId] || emptyEquipmentSlots();
  return EQUIPMENT_SLOTS.map((slot) => {
    const itemId = slots[slot];
    const item = ITEMS[itemId];
    return {
      slot,
      label: EQUIPMENT_SLOT_LABELS[slot],
      itemId: itemId || '',
      itemName: item?.name || '없음',
      insulation: Number(item?.insulation || 0),
      successText: item?.successAdd ? Object.entries(item.successAdd).map(([key, value]) => `${key}+${Math.round(Number(value) * 100)}%`).join(', ') : '',
    };
  });
}

export function equipmentChoicesForSlot(state, actorId, slot) {
  const current = normalizeState(state);
  const equipped = normalizeEquipment(current.equipment, current.party)[actorId]?.[slot] || '';
  const inventoryChoices = Object.entries(current.inventory)
    .filter(([itemId, qty]) => Number(qty || 0) > 0 && ITEMS[itemId]?.type === 'equip' && ITEMS[itemId]?.slot === slot)
    .map(([itemId, qty]) => ({
      itemId,
      name: ITEMS[itemId].name,
      qty: Number(qty || 0),
    }));
  const equippedChoice = equipped && !inventoryChoices.some((item) => item.itemId === equipped)
    ? [{ itemId: equipped, name: ITEMS[equipped]?.name || equipped, qty: 0 }]
    : [];
  return [{ itemId: '', name: '없음', qty: 0 }, ...equippedChoice, ...inventoryChoices];
}

export function equipmentInventoryRows(state) {
  const current = normalizeState(state);
  return Object.entries(current.inventory)
    .filter(([itemId, qty]) => Number(qty || 0) > 0 && ITEMS[itemId]?.type === 'equip')
    .map(([itemId, qty]) => ({
      itemId,
      name: ITEMS[itemId].name,
      slot: ITEMS[itemId].slot,
      slotLabel: EQUIPMENT_SLOT_LABELS[ITEMS[itemId].slot] || ITEMS[itemId].slot,
      qty: Number(qty || 0),
    }))
    .sort((a, b) => a.slotLabel.localeCompare(b.slotLabel, 'ko-KR') || a.name.localeCompare(b.name, 'ko-KR'));
}

export function setEquipmentSlotAction(state, actorId, slot, nextItemId) {
  const current = normalizeState(state);
  if (current.ended) return addLog(current, '종료된 런의 장비는 변경할 수 없습니다.');
  const actor = getActor(current, actorId);
  if (!actor) return current;
  if (!EQUIPMENT_SLOTS.includes(slot)) return addLog(current, '장비 슬롯을 찾을 수 없습니다.');
  const nextItem = nextItemId ? ITEMS[nextItemId] : null;
  if (nextItemId && (!nextItem || nextItem.type !== 'equip' || nextItem.slot !== slot)) {
    return addLog(current, '해당 슬롯에 장착할 수 없는 장비입니다.');
  }

  const equipment = normalizeEquipment(current.equipment, current.party);
  const previousItemId = equipment[actorId]?.[slot] || '';
  if (previousItemId === nextItemId) return current;
  if (nextItemId && Number(current.inventory[nextItemId] || 0) <= 0) {
    return addLog(current, `${nextItem.name} 보유 수량이 없습니다.`);
  }
  const inventory = { ...current.inventory };
  if (previousItemId) inventory[previousItemId] = Number(inventory[previousItemId] || 0) + 1;
  if (nextItemId) inventory[nextItemId] = Math.max(0, Number(inventory[nextItemId] || 0) - 1);

  const next = {
    ...current,
    inventory,
    equipment: {
      ...equipment,
      [actorId]: {
        ...(equipment[actorId] || emptyEquipmentSlots()),
        [slot]: nextItemId || null,
      },
    },
  };
  return addLog(next, `${actor.name} 장비 변경: ${EQUIPMENT_SLOT_LABELS[slot]} = ${nextItemId ? ITEMS[nextItemId].name : '없음'}`);
}

function buildEquipmentPool(state) {
  const pool = { ...state.inventory };
  const equipment = normalizeEquipment(state.equipment, state.party);
  Object.values(equipment).forEach((slots) => {
    Object.values(slots || {}).forEach((itemId) => {
      if (!itemId) return;
      pool[itemId] = Number(pool[itemId] || 0) + 1;
    });
  });
  return pool;
}

function preferredActionForRole(role) {
  if (role === '사냥') return 'hunt';
  if (role === '제작') return 'craft';
  return 'gather';
}

function equipmentScoreFor(actor, itemId, mode, weather) {
  const item = ITEMS[itemId];
  if (!item || item.type !== 'equip') return -Infinity;
  const weatherCold = Math.max(0, Number(weather?.cold || 0));
  const weatherWeight = mode === 'weather' ? 9 + weatherCold * 0.35 : 3 + weatherCold * 0.12;
  let score = Number(item.insulation || 0) * weatherWeight;
  const preferredAction = preferredActionForRole(actor?.role);

  Object.entries(item.successAdd || {}).forEach(([action, value]) => {
    const actionWeight = action === preferredAction
      ? mode === 'weather' ? 80 : 150
      : mode === 'weather' ? 55 : 65;
    score += Number(value || 0) * actionWeight;
  });

  Object.entries(item.staminaAdd || {}).forEach(([action, value]) => {
    const staminaWeight = action === preferredAction ? 8 : action === 'rest' ? 5 : 6;
    score += -Number(value || 0) * staminaWeight;
  });

  score -= Number(item.weight || 0) * (mode === 'weather' ? 0.3 : 0.2);
  return score;
}

function bestEquipmentForSlot(state, pool, actor, slot, mode) {
  let bestId = '';
  let bestScore = 0;
  Object.entries(pool).forEach(([itemId, qty]) => {
    if (Number(qty || 0) <= 0) return;
    const item = ITEMS[itemId];
    if (!item || item.type !== 'equip' || item.slot !== slot) return;
    const score = equipmentScoreFor(actor, itemId, mode, state.weather);
    if (score > bestScore) {
      bestId = itemId;
      bestScore = score;
    }
  });
  return bestId;
}

function countEquipmentChanges(before, after, party) {
  return party.reduce((sum, member) => {
    const prev = before[member.id] || emptyEquipmentSlots();
    const next = after[member.id] || emptyEquipmentSlots();
    return sum + EQUIPMENT_SLOTS.filter((slot) => (prev[slot] || '') !== (next[slot] || '')).length;
  }, 0);
}

export function autoEquipAction(state, mode = 'role') {
  const current = normalizeState(state);
  if (current.ended) return addLog(current, '종료된 런의 장비는 변경할 수 없습니다.');
  const safeMode = mode === 'weather' ? 'weather' : 'role';
  const before = normalizeEquipment(current.equipment, current.party);
  const pool = buildEquipmentPool(current);
  const equipment = {};

  current.party.forEach((actor) => {
    equipment[actor.id] = emptyEquipmentSlots();
  });
  livingParty(current).forEach((actor) => {
    EQUIPMENT_SLOTS.forEach((slot) => {
      const itemId = bestEquipmentForSlot(current, pool, actor, slot, safeMode);
      if (!itemId) return;
      equipment[actor.id][slot] = itemId;
      pool[itemId] = Math.max(0, Number(pool[itemId] || 0) - 1);
    });
  });

  const inventory = Object.fromEntries(Object.entries(pool).filter(([, qty]) => Number(qty || 0) > 0));
  const changed = countEquipmentChanges(before, equipment, current.party);
  const modeLabel = safeMode === 'weather' ? '날씨' : '역할';
  return addLog({ ...current, inventory, equipment }, `장비 자동 장착 완료(${modeLabel} 모드). 변경 슬롯 ${changed}개.`);
}

export function clearAllEquipmentAction(state) {
  const current = normalizeState(state);
  if (current.ended) return addLog(current, '종료된 런의 장비는 변경할 수 없습니다.');
  const pool = buildEquipmentPool(current);
  const equipment = Object.fromEntries(current.party.map((member) => [member.id, emptyEquipmentSlots()]));
  const inventory = Object.fromEntries(Object.entries(pool).filter(([, qty]) => Number(qty || 0) > 0));
  return addLog({ ...current, inventory, equipment }, '모든 학생의 장비를 해제했습니다.');
}

export function averageParty(state, key) {
  if (!state.party.length) return 0;
  return Math.round(state.party.reduce((sum, member) => sum + Number(member[key] || 0), 0) / state.party.length);
}

export function hasLivingPartyMember(state) {
  return state.party.some((member) => Number(member.hp || 0) > 0);
}

export function averageBodyTemp(state) {
  if (!state.party.length) return 0;
  const avg = state.party.reduce((sum, member) => sum + Number(member.bodyTemp ?? 37), 0) / state.party.length;
  return Math.round(avg * 10) / 10;
}

export function getActor(state, actorId) {
  return state.party.find((member) => member.id === actorId) || state.party[0];
}

function livingActorForAction(state, actorId) {
  return state.party.find((member) => member.id === actorId && Number(member.hp || 0) > 0) || null;
}

export function updateActor(state, actorId, patch) {
  return {
    ...state,
    party: state.party.map((member) => member.id === actorId ? { ...member, ...patch } : member),
  };
}

function updateActorAfterActionDamage(state, actorId, patch, damage, reason) {
  const before = getActor(state, actorId);
  const hpBefore = Number(before?.hp || 0);
  const next = updateActor(state, actorId, patch);
  const after = getActor(next, actorId);
  if (hpBefore <= 0 || Number(after?.hp || 0) > 0) return next;
  const record = {
    day: Number(state.day || 1),
    source: 'action',
    hpBefore,
    damage: Math.max(0, Number(damage || 0)),
    coldDamage: 0,
    hungerDamage: 0,
    hypothermiaDamage: 0,
    reason,
  };
  return observeLineageDeaths(recordFounderDeath(addLog({
    ...next,
    party: next.party.map((member) => member.id === actorId ? { ...member, deathRecord: record } : member),
  }, `사망: ${after?.name || actorId} HP ${hpBefore}→${Number(after?.hp || 0)} · 원인 ${reason} (피해 ${record.damage}).`), actorId, record));
}

function withEventCounter(state) {
  return {
    ...state,
    counters: {
      ...state.counters,
      events: Number(state.counters?.events || 0) + 1,
    },
  };
}

function addEventLog(state, message) {
  return addLog(withEventCounter(state), `탐험 사건: ${message}`);
}

const RARE_RESOURCE_IDS = ['obsidian_shard', 'dino_hide', 'dino_bone', 'mutant_gland', 'rune_shard'];

const EVENT_CHAIN_TTL_DAYS = 3;
const EVENT_CHAIN_DEFS = {
  obsidian_vein: {
    title: '흑요석 광맥 추적',
    detail: '동굴 벽면에서 이어지는 검은 광맥 흔적입니다. 바로 따라가면 흑요석을 안정적으로 회수할 수 있습니다.',
    action: 'gather',
    actionLabel: '광맥 회수',
    costText: 'AP 1 · 채집',
    rewardText: '흑요석/부싯돌',
    rewards: [['obsidian_shard', 2], ['flint', 1]],
    baseChance: 0.5,
    staminaCost: 13,
    hungerAdd: 3,
    failDamage: 4,
    failStamina: 8,
  },
  megafauna_tracks: {
    title: '거대동물 이동로 추적',
    detail: '초원에 남은 큰 발자국이 한 방향으로 이어집니다. 추적에 성공하면 가죽과 뼈를 크게 확보합니다.',
    action: 'hunt',
    actionLabel: '이동로 매복',
    costText: 'AP 1 · 사냥',
    rewardText: '공룡 가죽/뼈',
    rewards: [['dino_hide', 1], ['dino_bone', 2], ['meat', 2]],
    baseChance: 0.43,
    staminaCost: 20,
    hungerAdd: 5,
    failDamage: 11,
    failStamina: 11,
  },
  rune_cache: {
    title: '룬 조각 은닉처',
    detail: '빛나는 파편이 일정한 간격으로 묻혀 있습니다. 조심스럽게 회수하면 연구와 기록 점수가 크게 오릅니다.',
    action: 'gather',
    actionLabel: '은닉처 회수',
    costText: 'AP 1 · 정밀 채집',
    rewardText: '룬/점토/수지',
    rewards: [['rune_shard', 1], ['clay', 1], ['resin', 1]],
    baseChance: 0.46,
    staminaCost: 14,
    hungerAdd: 4,
    failDamage: 5,
    failStamina: 9,
  },
  mutant_nest: {
    title: '돌연변이 둥지 소탕',
    detail: '동굴 안쪽에서 이상한 체액과 뼛조각이 이어집니다. 위험하지만 점액과 이빨을 대량 확보할 수 있습니다.',
    action: 'hunt',
    actionLabel: '둥지 소탕',
    costText: 'AP 1 · 위험 사냥',
    rewardText: '점액/이빨/뼈',
    rewards: [['mutant_gland', 1], ['tooth', 2], ['bone', 2]],
    baseChance: 0.4,
    staminaCost: 22,
    hungerAdd: 5,
    failDamage: 13,
    failStamina: 12,
  },
};

function normalizeEventChains(chains, currentDay = 1) {
  const day = Math.max(1, Number(currentDay || 1));
  return (Array.isArray(chains) ? chains : [])
    .map((chain, index) => {
      const kind = String(chain?.kind || '');
      const def = EVENT_CHAIN_DEFS[kind];
      if (!def) return null;
      const startedDay = Math.max(1, Number(chain?.startedDay || day));
      return {
        id: String(chain?.id || `event-chain-${kind}-${startedDay}-${index}`),
        kind,
        zoneId: String(chain?.zoneId || ''),
        source: String(chain?.source || ''),
        startedDay,
        expiresDay: Math.max(startedDay, Number(chain?.expiresDay || startedDay + EVENT_CHAIN_TTL_DAYS)),
        resolved: Boolean(chain?.resolved),
        resolvedDay: Number(chain?.resolvedDay || 0),
        ...(typeof chain?.ok === 'boolean' ? { ok: chain.ok } : {}),
      };
    })
    .filter(Boolean)
    .slice(0, 12);
}

function activeEventChains(state) {
  const currentDay = Math.max(1, Number(state?.day || 1));
  return normalizeEventChains(state?.eventChains, currentDay)
    .filter((chain) => !chain.resolved && Number(chain.expiresDay || 0) >= currentDay);
}

function eventChainKindFromRewards(rewards, action = '', zoneId = '') {
  const ids = new Set((Array.isArray(rewards) ? rewards : []).map(([id]) => String(id || '')));
  if (ids.has('rune_shard')) return 'rune_cache';
  if (ids.has('mutant_gland')) return 'mutant_nest';
  if (ids.has('dino_hide') || ids.has('dino_bone')) return 'megafauna_tracks';
  if (ids.has('obsidian_shard')) return 'obsidian_vein';
  if (String(zoneId) === 'plains' && action === 'hunt') return 'megafauna_tracks';
  if (String(zoneId) === 'cave' && action === 'gather') return 'obsidian_vein';
  return '';
}

function openEventChain(state, kind, params = {}) {
  const def = EVENT_CHAIN_DEFS[kind];
  if (!def) return { state, added: false, chain: null };
  const day = Math.max(1, Number(state?.day || 1));
  const chains = normalizeEventChains(state?.eventChains, day);
  const zoneId = String(params.zoneId || '');
  const existing = chains.find((chain) => (
    !chain.resolved
    && chain.kind === kind
    && String(chain.zoneId || '') === zoneId
    && Number(chain.expiresDay || 0) >= day
  ));
  if (existing) return { state: { ...state, eventChains: chains }, added: false, chain: existing };

  const chain = {
    id: `event-chain-${kind}-${zoneId || 'field'}-${day}-${chains.length}`,
    kind,
    zoneId,
    source: String(params.source || ''),
    startedDay: day,
    expiresDay: day + EVENT_CHAIN_TTL_DAYS,
    resolved: false,
    resolvedDay: 0,
  };
  return {
    state: { ...state, eventChains: [chain, ...chains].slice(0, 12) },
    added: true,
    chain,
  };
}

function openEventChainFromRewards(state, rewards, context = {}) {
  const kind = eventChainKindFromRewards(rewards, context.action, context.zoneId);
  if (!kind) return { state, text: '' };
  const opened = openEventChain(state, kind, { zoneId: context.zoneId, source: context.action });
  const def = EVENT_CHAIN_DEFS[kind];
  return {
    state: opened.state,
    text: opened.added && def ? ` 이어지는 단서: ${def.title}.` : '',
  };
}

function resolveEventChain(state, chainId, ok) {
  const day = Math.max(1, Number(state?.day || 1));
  return {
    ...state,
    eventChains: normalizeEventChains(state?.eventChains, day).map((chain) => (
      String(chain.id) === String(chainId)
        ? { ...chain, resolved: true, resolvedDay: day, ok: Boolean(ok) }
        : chain
    )),
  };
}

export function eventChainRows(state, actorId = '') {
  if (isAnnualMode(state)) return [];
  const current = normalizeState(state);
  return activeEventChains(current).map((chain) => {
    const def = EVENT_CHAIN_DEFS[chain.kind] || {};
    const actingActorId = recoveryActionActorId(current, actorId, def.action || 'gather');
    const actor = getActor(current, actingActorId);
    const hp = Number(actor?.hp || 0);
    const stamina = Number(actor?.stamina || 0);
    const chance = actionChance(current, actingActorId, def.action || 'gather', Number(def.baseChance || 0.45));
    const daysLeft = Math.max(0, Number(chain.expiresDay || 0) - Number(current.day || 1));
    return {
      ...chain,
      title: def.title || chain.kind,
      detail: def.detail || '',
      actionLabel: def.actionLabel || '대응',
      costText: `${def.costText || 'AP 1'} · ${Math.round(chance * 100)}%`,
      rewardText: def.rewardText || '',
      actorId: actingActorId,
      actorName: actor?.name || '',
      chance,
      daysLeft,
      stageLabel: daysLeft > 0 ? `${daysLeft}일 남음` : '오늘 만료',
      enabled: !current.ended && Number(current.ap || 0) > 0 && hp > 0 && stamina >= 12,
    };
  });
}

function stripExplorationEventLine(line) {
  return String(line || '')
    .replace(/^Day\s+\d+:\s*/i, '')
    .replace(/^탐험 사건:\s*/, '')
    .trim();
}

function explorationEventRowsFromLog(state, limit = 3) {
  return (Array.isArray(state?.log) ? state.log : [])
    .filter((line) => String(line || '').includes('탐험 사건:'))
    .slice(0, Math.max(0, Number(limit || 0)))
    .map((line, index) => {
      const day = String(line || '').match(/^Day\s+(\d+):/i)?.[1] || '';
      const summary = stripExplorationEventLine(line);
      const firstSentence = summary.split('.').map((part) => part.trim()).filter(Boolean)[0] || summary;
      return {
        id: `event-${day || 'n'}-${index}-${summary.slice(0, 12)}`,
        day,
        title: firstSentence,
        summary,
      };
    });
}

function rareResourceRows(state) {
  return RARE_RESOURCE_IDS.map((id) => ({
    id,
    name: itemName(id),
    qty: Number(state?.inventory?.[id] || 0),
  }));
}

function rareResourceLabel(rows) {
  const owned = (Array.isArray(rows) ? rows : [])
    .filter((row) => Number(row.qty || 0) > 0)
    .map((row) => `${row.name} ${row.qty}`);
  return owned.length ? owned.join(' / ') : '희귀 재료 없음';
}

function explorationEventPressure(state) {
  const rows = rareResourceRows(state);
  const rareTotal = rows.reduce((sum, row) => sum + Number(row.qty || 0), 0);
  const eventCount = Number(state?.counters?.events || 0);
  const activeChains = activeEventChains(state);
  const resolvedChains = normalizeEventChains(state?.eventChains, Number(state?.day || 1))
    .filter((chain) => chain.resolved).length;
  const recentEvents = explorationEventRowsFromLog(state, 3);
  const eventPct = Math.min(100, Math.round(eventCount * 12 + rareTotal * 8 + activeChains.length * 6 + resolvedChains * 5));
  const advice = [];

  if (Number(state?.day || 1) >= 5 && eventCount < 2) {
    advice.push('후반 장비 소재를 위해 동굴/초원 사건을 더 노리세요');
  }
  if (Number(state?.day || 1) >= 6 && rareTotal < 2) {
    advice.push('흑요석·공룡 소재·룬 파편 확보가 늦습니다');
  }
  if (Number(state?.inventory?.dino_hide || 0) > 0 || Number(state?.inventory?.obsidian_shard || 0) > 0) {
    advice.push('희귀 소재 장비 제작으로 사냥/추위 압박을 낮추세요');
  }
  if (activeChains.length) {
    advice.push(`활성 탐험 단서 ${activeChains.length}개 대응`);
  }
  if (livingPartyVitals(state).hp < 70 && Number(state?.inventory?.herb_tonic || 0) > 0) {
    advice.push('약초 달임으로 부상 회복 후 메가파우나를 노리세요');
  }

  return {
    eventCount,
    eventPct,
    activeChains,
    resolvedChains,
    recentEvents,
    rareResources: rows,
    rareTotal,
    rareLabel: rareResourceLabel(rows),
    eventLabel: `${eventCount}회 · 희귀 ${rareTotal}개`,
    advice,
  };
}

const FOOD_RECOVERY_IDS = ['packed_ration', 'milled_grain', 'cooked_meat', 'jerky', 'fish', 'meat', 'grain', 'milk', 'berry'];

function foodNutritionValue(state, foodId) {
  const food = ITEMS[foodId] || {};
  const cooked = ['packed_ration', 'cooked_meat', 'jerky'].includes(foodId);
  return Number(food.nutrition || 0)
    + (foodId === 'packed_ration' && hasTechPassive(state, 'STORAGE_RATIONS_UP') ? 6 : 0)
    + (cooked && hasTechPassive(state, 'COOKING_RECOVERY_UP') ? 4 : 0)
    + (cooked && hasTechPassive(state, 'COOKING_RECOVERY_UP_2') ? 4 : 0)
    + (hasCompletedProject(state, 'drying-rack') ? 2 : 0);
}

function medicineResearchHealBonus(state) {
  return (hasTechPassive(state, 'MYSTIC_RECOVERY_UP') ? 4 : 0)
    + (hasTechPassive(state, 'HERBAL_MEDICINE_UP') ? 4 : 0)
    + (hasTechPassive(state, 'MEDIEVAL_MEDICINE_UP') ? 6 : 0)
    + (hasTechPassive(state, 'ANATOMY_RECOVERY_UP') ? 3 : 0)
    + (hasTechPassive(state, 'PHARMACOPOEIA_RECOVERY_UP') ? 6 : 0)
    + (hasTechPassive(state, 'PUBLIC_HEALTH_RECOVERY_UP') ? 5 : 0);
}

function foodHealValue(state, foodId) {
  return Number(ITEMS[foodId]?.heal || 0)
    + (foodId === 'herb_tonic' ? medicineResearchHealBonus(state) : 0);
}

function restHealValue(state) {
  return 4
    + (hasTechPassive(state, 'REST_HEAL_UP') ? 4 : 0)
    + (hasTechPassive(state, 'REST_HEAL_UP_2') ? 4 : 0)
    + (hasTechPassive(state, 'REST_HEAL_UP_3') ? 5 : 0)
    + (hasTechPassive(state, 'CLASSICAL_MEDICINE_UP') ? 4 : 0)
    + (hasTechPassive(state, 'CIVIC_RITUAL_RECOVERY_UP') ? 4 : 0)
    + (hasTechPassive(state, 'SURGICAL_RECOVERY_UP') ? 5 : 0)
    + (hasTechPassive(state, 'HERBAL_MEDICINE_UP') ? 4 : 0)
    + (hasTechPassive(state, 'MONASTIC_RECOVERY_UP') ? 4 : 0)
    + (hasTechPassive(state, 'SACRED_MUSIC_RECOVERY_UP') ? 5 : 0)
    + (hasTechPassive(state, 'MEDIEVAL_MEDICINE_UP') ? 7 : 0)
    + (hasTechPassive(state, 'CODIFIED_THEOLOGY_RECOVERY_UP') ? 6 : 0)
    + (hasTechPassive(state, 'ANATOMY_RECOVERY_UP') ? 5 : 0)
    + (hasTechPassive(state, 'PHARMACOPOEIA_RECOVERY_UP') ? 6 : 0)
    + (hasTechPassive(state, 'TOLERANCE_RECOVERY_UP') ? 4 : 0)
    + (hasTechPassive(state, 'POOR_RELIEF_RECOVERY_UP') ? 5 : 0)
    + (hasTechPassive(state, 'ENLIGHTENED_THEOLOGY_CULTURE_UP') ? 4 : 0)
    + (hasTechPassive(state, 'PUBLIC_HEALTH_RECOVERY_UP') ? 8 : 0)
    + passiveStackCount(state, 'MODERN_MEDICAL_TECH_STACK') * 2
    + passiveStackCount(state, 'MODERN_SURVIVAL_TECH_STACK')
    + passiveStackCount(state, 'MODERN_FAITH_CIVIC_STACK') * 2;
}
const RARE_GEAR_RECIPE_PRIORITY = [
  'dino_scale_vest',
  'obsidian_blade',
  'weather_totem',
  'fur_coat',
  'fur_pants',
  'fur_hat',
  'fur_boots',
  'hunter_talisman',
];

function foodUnitCount(state) {
  return FOOD_RECOVERY_IDS
    .reduce((sum, id) => sum + Number(state?.inventory?.[id] || 0), 0);
}

function pickBestRareGearRecipe(state) {
  return RARE_GEAR_RECIPE_PRIORITY
    .map((id) => RECIPES.find((recipe) => recipe.id === id))
    .find((recipe) => recipe && recipeUnlockInfo(state, recipe.id).unlocked && hasResources(state.inventory, recipe.requires))
    || null;
}

function hasAnyEquipInPool(state) {
  return Object.entries(buildEquipmentPool(state))
    .some(([itemId, qty]) => Number(qty || 0) > 0 && ITEMS[itemId]?.type === 'equip');
}

function bestLivingActorFor(state, action = 'gather') {
  return pickActorForAuto(state, action);
}

function rareTrackingPlan(state, pressure = explorationEventPressure(state)) {
  const needsObsidian = pressure.rareTotal < 2 || Number(state.inventory.obsidian_shard || 0) < 1;
  const action = needsObsidian ? 'gather' : 'hunt';
  const zoneId = needsObsidian ? 'cave' : 'plains';
  const zoneName = needsObsidian ? '동굴' : '초원';
  const actionLabel = `${zoneName} ${needsObsidian ? '채집' : '사냥'}`;
  const region = revealedActionRegions(state).find((entry) => entry.zoneId === zoneId);
  const blockedReason = !canSelectActionZone(state)
    ? `${actionLabel}을 지정하려면 지도 제작 연구가 필요합니다. 연구 전에는 행동 지역을 지정할 수 없습니다.`
    : !region
      ? `${zoneName} 지역을 먼저 발견해야 ${actionLabel}을 실행할 수 있습니다. 지도 답사나 일반 탐험으로 지역을 발견하세요.`
      : '';
  return {
    action,
    region,
    actionLabel,
    title: needsObsidian ? '희귀 흔적 추적' : '메가파우나 추적',
    blockedReason,
    detail: blockedReason || `${region.name}에서 ${needsObsidian ? '채집으로 희귀 자원 사건' : '사냥으로 대형 사냥감 부산물'}을 노립니다. 사건 발생은 보장되지 않으며, HP와 스태미나가 낮으면 먼저 회복하세요.`,
  };
}

export function recoveryChoiceRows(state, actorId = '') {
  if (isAnnualMode(state)) return [];
  const current = normalizeState(state);
  const eventPressure = explorationEventPressure(current);
  const living = livingParty(current);
  const livingAverage = (key, fallback = 0) => living.length
    ? living.reduce((sum, member) => sum + Number(member[key] || 0), 0) / living.length
    : fallback;
  const hp = livingAverage('hp');
  const recoveryHp = living.length ? Math.min(...living.map((member) => Number(member.hp || 0))) : 100;
  const recoveryHunger = living.length ? Math.max(...living.map((member) => Number(member.hunger || 0))) : 0;
  const stamina = livingAverage('stamina');
  const bodyTemp = living.length
    ? living.reduce((sum, member) => sum + Number(member.bodyTemp ?? 37), 0) / living.length
    : 37;
  const foodUnits = foodUnitCount(current);
  const partySize = living.length;
  const bestRareRecipe = pickBestRareGearRecipe(current);
  const hasTonic = Number(current.inventory.herb_tonic || 0) > 0;
  const canBrewTonic = recipeUnlockInfo(current, 'herb_tonic').unlocked && hasResources(current.inventory, { herb: 2, berry: 1 });
  const canFeed = FOOD_RECOVERY_IDS.some((id) => Number(current.inventory[id] || 0) > 0);
  const mealTargets = recoveryFoodPlan(current, actorId);
  const tonicHeal = hasTonic ? 14 + medicineResearchHealBonus(current) : 8;
  const tonicStamina = hasTonic ? 5 : 3;
  const tonicWarmth = hasTonic ? 0.3 : 0.18;
  const tonicHasBenefit = tonicActionHasUsefulRecovery(current, actorId, tonicHeal, tonicStamina, tonicWarmth);
  const canWarm = Number(current.inventory.wood || 0) > 0 || Number(current.camp.fuel || 0) > 0;
  const canGear = Boolean(bestRareRecipe) || hasAnyEquipInPool(current);
  const canTrack = Number(current.ap || 0) > 0 && hp >= 45 && stamina >= 30;
  const tracking = rareTrackingPlan(current, eventPressure);
  const rows = [
    {
      id: 'field_tonic',
      tone: recoveryHp < 55 ? 'danger' : 'normal',
      title: hasTonic ? '응급 처치' : '현장 약초 처치',
      detail: hasTonic
        ? `약초 달임 1개로 생존 대원의 HP 최대 +${tonicHeal}, ST 최대 +${tonicStamina}, 체온 최대 +${tonicWarmth}을 회복합니다.`
        : `약초 2개와 베리 1개로 생존 대원의 HP 최대 +${tonicHeal}, ST 최대 +${tonicStamina}, 체온 최대 +${tonicWarmth}을 회복합니다.`,
      costText: hasTonic ? '약초 달임 1' : '약초 2 · 베리 1',
      enabled: tonicHasBenefit && (recoveryHp < 78 || eventPressure.eventCount > 0) && (hasTonic || canBrewTonic),
      priority: tonicHasBenefit ? Math.max(0, 80 - recoveryHp) + eventPressure.eventCount * 4 + (hasTonic ? 8 : 0) : 0,
    },
    {
      id: 'ration_break',
      tone: recoveryHunger > 65 ? 'danger' : 'normal',
      title: '비상 배식',
      detail: '굶주린 위독 대원을 먼저, 그 외에는 허기 순으로 배식합니다. 보존식/구운 고기/육포를 우선 사용합니다.',
      costText: `식량 ${mealTargets.length}개`,
      enabled: mealTargets.length > 0 && (recoveryHunger >= 42 || foodUnits <= partySize + 1) && canFeed,
      priority: mealTargets.length ? recoveryHunger + Math.max(0, partySize + 2 - foodUnits) * 10 : 0,
    },
    {
      id: 'warm_watch',
      tone: bodyTemp < 35.5 ? 'danger' : 'normal',
      title: '온기 확보',
      detail: '나무나 연료를 써서 체온과 스태미나를 보정하고 다음 사냥 피해를 버틸 여유를 만듭니다.',
      costText: Number(current.inventory.wood || 0) > 0 ? '나무 1' : '연료 1',
      enabled: (bodyTemp < 36.4 || Number(current.weather?.cold || 0) >= 8 || Number(current.camp.fuel || 0) <= 1) && canWarm,
      priority: Math.max(0, 37 - bodyTemp) * 18 + Number(current.weather?.cold || 0),
    },
    {
      id: 'rare_gear',
      tone: bestRareRecipe ? 'normal' : 'low',
      title: bestRareRecipe ? '희귀 장비 제작' : '위험 장비 정비',
      detail: bestRareRecipe
        ? `${bestRareRecipe.name} 제작 재료가 준비됐습니다. 제작 후 장비를 자동 정비합니다.`
        : '보유 장비를 역할/날씨 기준으로 다시 배치해 희귀 자원 회수와 대형 사냥 리스크를 낮춥니다.',
      costText: bestRareRecipe ? formatRequires(bestRareRecipe.requires) : '보유 장비 재배치',
      enabled: canGear && (eventPressure.rareTotal > 0 || Number(current.day || 1) >= 5 || Number(current.weather?.cold || 0) >= 8),
      priority: eventPressure.rareTotal * 16 + (bestRareRecipe ? 24 : 4) + Number(current.weather?.cold || 0),
    },
    {
      id: 'risk_track',
      tone: eventPressure.rareTotal < 2 && Number(current.day || 1) >= 6 ? 'danger' : 'normal',
      title: tracking.title,
      detail: tracking.detail,
      costText: `AP 1 · ${tracking.actionLabel}`,
      enabled: canTrack && !tracking.blockedReason && (Number(current.day || 1) >= 5 || eventPressure.eventCount < 2 || eventPressure.rareTotal < 2),
      priority: (Number(current.day || 1) >= 6 ? 18 : 0) + Math.max(0, 2 - eventPressure.rareTotal) * 14 + Math.max(0, 2 - eventPressure.eventCount) * 8,
    },
  ];

  return rows
    .filter((row) => row.enabled || row.priority > 0)
    .sort((a, b) => Number(b.enabled) - Number(a.enabled) || b.priority - a.priority)
    .slice(0, 5);
}

function recoveryActionActorId(state, actorId = '', action = 'gather') {
  const requested = String(actorId || '').trim();
  const requestedActor = state.party.find((member) => member.id === requested);
  if (requestedActor && Number(requestedActor.hp || 0) > 0) return requested;
  return bestLivingActorFor(state, action);
}

function updateLivingParty(state, mapper) {
  return {
    ...state,
    party: state.party.map((member) => (
      Number(member.hp || 0) > 0 ? mapper(member) : member
    )),
  };
}

function finishRecoveryAction(state, actorId, options = {}, actionOptions = {}) {
  return afterAction(
    state,
    recoveryActionActorId(state, actorId, options.action || 'gather'),
    Math.max(0, Number(options.staminaCost || 0)),
    Math.max(0, Number(options.hungerAdd || 0)),
    { ...actionOptions, warmthAdd: Number(options.warmthAdd || 0) },
  );
}

function consumeRecoveryFood(inventory, state, requestedFoodId = '') {
  const next = { ...inventory };
  const foodId = requestedFoodId
    ? (Number(next[requestedFoodId] || 0) > 0 ? requestedFoodId : '')
    : FOOD_RECOVERY_IDS.find((id) => Number(next[id] || 0) > 0);
  if (!foodId) return null;
  next[foodId] = Math.max(0, Number(next[foodId] || 0) - 1);
  const nutrition = foodNutritionValue(state, foodId);
  const warmth = foodId === 'cooked_meat' ? 0.45 : foodId === 'packed_ration' ? 0.18 : 0;
  return {
    foodId,
    inventory: next,
    heal: foodHealValue(state, foodId),
    nutrition,
    warmth,
  };
}

function mealRecoveryFields(member, { nutrition, heal, warmth }) {
  return {
    hunger: clamp(Number(member.hunger || 0) - nutrition, 0, 100),
    hp: clamp(Number(member.hp || 0) + heal, 0, 100),
    bodyTemp: clamp(Number(member.bodyTemp ?? 37) + warmth, 25, 39),
  };
}

function hasRecoveryBenefit(member, { nutrition = 0, heal = 0, stamina = 0, warmth = 0 } = {}) {
  return (Number(member.hunger || 0) > 0 && nutrition > 0)
    || (Number(member.hp || 0) < 100 && heal > 0)
    || (Number(member.stamina || 0) < 100 && stamina > 0)
    || (Number(member.bodyTemp ?? 37) < 37 && warmth > 0);
}

function tonicActionHasUsefulRecovery(state, actorId, heal, staminaGain, warmthGain) {
  const actionActorId = recoveryActionActorId(state, actorId, 'craft');
  if (!actionActorId) return false;
  return livingParty(state).some((member) => {
    const hpBefore = Number(member.hp || 0);
    const staminaBefore = Number(member.stamina || 0);
    const bodyTempBefore = Number(member.bodyTemp ?? 37);
    const hpAfter = clamp(hpBefore + heal, 0, 100);
    const staminaAfterTonic = clamp(staminaBefore + staminaGain, 0, 100);
    const isActionActor = member.id === actionActorId;
    const staminaAfter = isActionActor ? clamp(staminaAfterTonic - 4, 0, 100) : staminaAfterTonic;
    const bodyTempAfterTonic = clamp(bodyTempBefore + warmthGain, 25, 39);
    const bodyTempAfter = isActionActor
      ? clamp(bodyTempAfterTonic + actionBodyTempDelta(state, actionActorId), 25, 39)
      : bodyTempAfterTonic;
    return hpAfter > hpBefore
      || staminaAfter > staminaBefore
      || (bodyTempBefore < 37 && bodyTempAfter > bodyTempBefore);
  });
}

function recoveryFoodHasUsefulEffect(state, member, consumed, actionActorId) {
  if (hasRecoveryBenefit(member, { nutrition: consumed.nutrition, heal: consumed.heal })) return true;
  const bodyTempBefore = Number(member.bodyTemp ?? 37);
  if (bodyTempBefore >= 37) return false;
  const bodyTempAfterMeal = clamp(bodyTempBefore + consumed.warmth, 25, 39);
  const bodyTempAfter = member.id === actionActorId
    ? clamp(bodyTempAfterMeal + actionBodyTempDelta(state, actionActorId), 25, 39)
    : bodyTempAfterMeal;
  return bodyTempAfter > bodyTempBefore;
}

function individualFoodWarmth(foodId) {
  return foodId === 'cooked_meat' ? 1.1 : foodId === 'packed_ration' ? 0.4 : foodId === 'herb_tonic' ? 0.8 : 0;
}

export function runRecoveryChoiceAction(state, actorId, choiceId, options = {}) {
  if (isAnnualMode(state)) return state;
  const current = normalizeState(state);
  if (current.ended || Number(current.ap || 0) <= 0) return addLog(current, '대응 행동을 실행할 AP가 부족합니다.');
  const id = String(choiceId || '');

  if (id === 'field_tonic') {
    const hasTonic = Number(current.inventory.herb_tonic || 0) > 0;
    const canBrewTonic = recipeUnlockInfo(current, 'herb_tonic').unlocked && hasResources(current.inventory, { herb: 2, berry: 1 });
    if (!hasTonic && !canBrewTonic) return addLog(current, '응급 처치에 필요한 약초 달임이나 약초/베리가 부족합니다.');
    const heal = hasTonic ? 14 + medicineResearchHealBonus(current) : 8;
    const staminaGain = hasTonic ? 5 : 3;
    const warmthGain = hasTonic ? 0.3 : 0.18;
    const actionActorId = recoveryActionActorId(current, actorId, 'craft');
    const hasUsefulTarget = tonicActionHasUsefulRecovery(current, actionActorId, heal, staminaGain, warmthGain);
    if (!hasUsefulTarget) return addLog(current, '응급 처치로 회복할 생존 대원이 없습니다.');
    const inventory = hasTonic
      ? spendResources(current.inventory, { herb_tonic: 1 })
      : spendResources(current.inventory, { herb: 2, berry: 1 });
    let next = updateLivingParty({ ...current, inventory }, (member) => ({
      ...member,
      hp: clamp(Number(member.hp || 0) + heal, 0, 100),
      stamina: clamp(Number(member.stamina || 0) + staminaGain, 0, 100),
      bodyTemp: clamp(Number(member.bodyTemp ?? 37) + (hasTonic ? 0.3 : 0.18), 25, 39),
    }));
    next = addLog(next, `${hasTonic ? '약초 달임' : '현장 약초 처치'} 회복량(행동 비용 전): 생존 대원별 HP 최대 +${heal}, ST 최대 +${staminaGain}, 체온 최대 +${warmthGain}.`);
    next = recordFounderDeed(next, { actorId: actionActorId, kind: 'recovery', success: true, target: id });
    return finishRecoveryAction(next, actionActorId, { action: 'craft', staminaCost: 4, hungerAdd: 1 }, options);
  }

  if (id === 'ration_break') {
    const actionActorId = recoveryActionActorId(current, actorId, 'camp');
    const plan = recoveryFoodPlan(current, actionActorId);
    let inventory = { ...current.inventory };
    const updates = {};
    const used = [];
    plan.forEach(({ member, foodId }) => {
      const consumed = consumeRecoveryFood(inventory, current, foodId);
      if (!consumed) return;
      inventory = consumed.inventory;
      used.push(consumed.foodId);
      updates[member.id] = {
        ...member,
        ...mealRecoveryFields(member, consumed),
      };
    });
    if (!used.length) return addLog(current, '비상 배식에 사용할 식량이 없습니다.');
    let next = {
      ...current,
      inventory,
      counters: { ...current.counters, meals: Number(current.counters?.meals || 0) + used.length },
      party: current.party.map((member) => updates[member.id] || member),
    };
    const names = used.map(itemName).join(', ');
    const priority = foodRecoveryPriorityText(plan[0]?.member);
    next = addLog(next, `비상 배식 완료: ${names}. ${priority || '허기가 높은 팀원부터'} ${used.length}명에게 배분했습니다.`);
    next = recordFounderDeed(next, { actorId: actionActorId, kind: 'recovery', success: true, target: id });
    return finishRecoveryAction(next, actionActorId, { action: 'camp', staminaCost: 3, hungerAdd: 0 }, options);
  }

  if (id === 'warm_watch') {
    const hasWood = Number(current.inventory.wood || 0) > 0;
    const hasFuel = Number(current.camp.fuel || 0) > 0;
    if (!hasWood && !hasFuel) return addLog(current, '온기를 확보할 나무나 연료가 부족합니다.');
    let next = hasWood
      ? {
        ...current,
        inventory: spendResources(current.inventory, { wood: 1 }),
        camp: { ...current.camp, fuel: Number(current.camp.fuel || 0) + 1 },
      }
      : {
        ...current,
        camp: { ...current.camp, fuel: Math.max(0, Number(current.camp.fuel || 0) - 1) },
      };
    const tempGain = hasWood ? 0.45 : 0.75;
    const staminaGain = hasWood ? 6 : 8;
    next = updateLivingParty(next, (member) => ({
      ...member,
      stamina: clamp(Number(member.stamina || 0) + staminaGain, 0, 100),
      bodyTemp: clamp(Number(member.bodyTemp ?? 37) + tempGain, 25, 39),
    }));
    next = addLog(next, `${hasWood ? '나무 1개를 쪼개 연료를 보강' : '비축 연료 1개를 사용'}했습니다. 전원 체온 +${tempGain.toFixed(1)}, ST +${staminaGain}.`);
    next = recordFounderDeed(next, { actorId: recoveryActionActorId(next, actorId, 'camp'), kind: 'recovery', success: true, target: id });
    return finishRecoveryAction(next, actorId, { action: 'camp', staminaCost: 2, hungerAdd: 1, warmthAdd: 0.15 }, options);
  }

  if (id === 'rare_gear') {
    const recipe = pickBestRareGearRecipe(current);
    if (recipe) {
      const craftActorId = recoveryActionActorId(current, actorId, 'craft');
      const crafted = runCraftAction(current, craftActorId, recipe.id, options);
      if (crafted.ended) return crafted;
      return autoEquipAction(crafted, Number(crafted.weather?.cold || 0) >= 5 ? 'weather' : 'role');
    }
    if (hasAnyEquipInPool(current)) {
      return autoEquipAction(current, Number(current.weather?.cold || 0) >= 5 ? 'weather' : 'role');
    }
    return addLog(current, '정비할 희귀 장비나 보유 장비가 없습니다.');
  }

  if (id === 'risk_track') {
    const tracking = rareTrackingPlan(current);
    if (tracking.blockedReason) return addLog(current, tracking.blockedReason);
    const trackingActorId = recoveryActionActorId(current, actorId, tracking.action);
    return tracking.action === 'gather'
      ? runGatherAction(current, trackingActorId, tracking.region.id, options)
      : runHuntAction(current, trackingActorId, tracking.region.id, options);
  }

  return addLog(current, '대응 선택지를 찾을 수 없습니다.');
}

export function runEventChainAction(state, actorId, chainId, options = {}) {
  if (isAnnualMode(state)) return state;
  const current = normalizeState(state);
  if (current.ended || Number(current.ap || 0) <= 0) return addLog(current, '대응을 실행할 AP가 부족합니다.');

  const row = eventChainRows(current, actorId).find((entry) => String(entry.id) === String(chainId));
  if (!row) return addLog(current, '대응 가능한 탐험 단서를 찾을 수 없습니다.');
  if (!row.enabled) return addLog(current, `${row.title} 대응 조건이 부족합니다. AP, HP, 스태미나를 먼저 회복하세요.`);

  const def = EVENT_CHAIN_DEFS[row.kind] || {};
  const action = def.action || 'gather';
  const actingActorId = row.actorId;
  const actor = getActor(current, actingActorId);
  const rng = options.rng || Math.random;
  const ok = rng() < Number(row.chance || 0);
  let next = consumeAncestralFavor(resolveEventChain(current, row.id, ok), action, { attempted: true });

  if (ok) {
    next = {
      ...next,
      inventory: addItems(next.inventory, def.rewards || []),
    };
    next = recordFounderDeed(next, { actorId: actingActorId, kind: ['gather', 'hunt', 'craft'].includes(action) ? action : 'specialized', success: true, target: row.kind, gains: def.rewards || [] });
    next = addEventLog(next, `${actor?.name || '파티'}가 ${row.title} 대응에 성공했습니다. ${formatGains(def.rewards || [])}.`);
  } else {
    const target = getActor(next, actingActorId);
    const damage = eventRiskDamage(next, actingActorId, Number(def.failDamage || 6), action);
    const staminaLoss = Math.max(4, Number(def.failStamina || 8) - (hasEventSupportGear(next, actingActorId, action) ? 2 : 0));
    next = updateActorAfterActionDamage(next, actingActorId, {
      hp: clamp(Number(target.hp || 0) - damage, 0, 100),
      stamina: clamp(Number(target.stamina || 0) - staminaLoss, 0, 100),
    }, damage, '탐험 중 피해');
    next = addEventLog(next, `${actor?.name || '파티'}가 ${row.title} 대응에 실패했습니다. HP -${damage}, 스태미나 -${staminaLoss}.`);
  }

  return afterAction(
    recordResearchEvent(next, { kind: 'action', action, ok }),
    actingActorId,
    Math.max(1, Number(def.staminaCost || 14)),
    Math.max(1, Number(def.hungerAdd || 3)),
    options,
  );
}

function hasKoreanFinalConsonant(text) {
  const char = String(text || '').trim().slice(-1);
  if ('013678'.includes(char)) return true;
  if ('2459'.includes(char)) return false;
  const code = char.charCodeAt(0);
  if (code < 0xAC00 || code > 0xD7A3) return false;
  return (code - 0xAC00) % 28 !== 0;
}

export function objectParticle(text) {
  return `${text}${hasKoreanFinalConsonant(text) ? '을' : '를'}`;
}

export function subjectParticle(text) {
  return `${text}${hasKoreanFinalConsonant(text) ? '이' : '가'}`;
}

export function topicParticle(text) {
  return `${text}${hasKoreanFinalConsonant(text) ? '은' : '는'}`;
}

export function directionParticle(text) {
  const value = String(text || '');
  const char = value.trim().slice(-1);
  const code = char.charCodeAt(0);
  const finalIndex = code >= 0xAC00 && code <= 0xD7A3 ? (code - 0xAC00) % 28 : 0;
  return `${value}${!finalIndex || finalIndex === 8 ? '로' : '으로'}`;
}

function hasEventSupportGear(state, actorId, action) {
  if (action === 'hunt') {
    return ['bow', 'spear', 'atlatl', 'obsidian_blade', 'hunter_talisman']
      .some((itemId) => isEquipped(state, actorId, itemId));
  }
  if (action === 'gather') {
    return ['stone_axe', 'bone_pick', 'flint_knife', 'gatherer_charm']
      .some((itemId) => isEquipped(state, actorId, itemId));
  }
  return false;
}

function eventRiskDamage(state, actorId, base, action = '') {
  let damage = Number(base || 0);
  if (action === 'hunt' && hasTechPassive(state, 'MEGAFAUNA_RISK_DOWN')) damage -= 3;
  if (action === 'hunt' && hasTechPassive(state, 'HUNT_RISK_DOWN')) damage -= 2;
  if (action === 'hunt' && hasTechPassive(state, 'HUNT_RISK_DOWN_2')) damage -= 2;
  if (action === 'hunt' && hasTechPassive(state, 'HUNT_RISK_DOWN_3')) damage -= 3;
  if (action === 'hunt' && hasTechPassive(state, 'CHAINMAIL_RISK_DOWN')) damage -= 2;
  if (action === 'hunt' && hasTechPassive(state, 'MILITARY_ORDER_RISK_DOWN')) damage -= 2;
  if (action === 'hunt' && hasTechPassive(state, 'CASTLE_DEFENSE_UP')) damage -= 2;
  if (action === 'hunt' && hasTechPassive(state, 'PLATE_ARMOR_RISK_DOWN')) damage -= 4;
  if (action === 'hunt' && hasTechPassive(state, 'TRACE_FORT_DAMAGE_DOWN')) damage -= 2;
  if (action === 'hunt' && hasTechPassive(state, 'PROFESSIONAL_OFFICERS_RISK_DOWN')) damage -= 3;
  if (action === 'hunt' && hasTechPassive(state, 'SHIP_OF_LINE_DEFENSE_UP')) damage -= 3;
  if (action === 'hunt') {
    damage -= Math.ceil((
      passiveStackCount(state, 'MODERN_MILITARY_TECH_STACK')
      + passiveStackCount(state, 'MODERN_MILITARY_CIVIC_STACK')
    ) / 2);
  }
  if (hasEventSupportGear(state, actorId, action)) damage -= 2;
  if (Number(state.exploration?.patrolCharges || 0) > 0) damage -= 4;
  if (action === 'hunt' && drillCharges(state) > 0) damage -= DRILL_DAMAGE_REDUCTION;
  return Math.max(1, Math.round(damage));
}

export function huntFailureDamage(state) {
  let damage = 11;
  if (hasTechPassive(state, 'MEGAFAUNA_RISK_DOWN')) damage -= 3;
  if (hasTechPassive(state, 'HUNT_RISK_DOWN')) damage -= 2;
  if (hasTechPassive(state, 'HUNT_RISK_DOWN_2')) damage -= 2;
  if (hasTechPassive(state, 'HUNT_RISK_DOWN_3')) damage -= 3;
  if (hasTechPassive(state, 'CHAINMAIL_RISK_DOWN')) damage -= 2;
  if (hasTechPassive(state, 'MILITARY_ORDER_RISK_DOWN')) damage -= 2;
  if (hasTechPassive(state, 'CASTLE_DEFENSE_UP')) damage -= 2;
  if (hasTechPassive(state, 'PLATE_ARMOR_RISK_DOWN')) damage -= 4;
  if (hasTechPassive(state, 'TRACE_FORT_DAMAGE_DOWN')) damage -= 2;
  if (hasTechPassive(state, 'PROFESSIONAL_OFFICERS_RISK_DOWN')) damage -= 3;
  if (hasTechPassive(state, 'SHIP_OF_LINE_DEFENSE_UP')) damage -= 3;
  damage -= Math.ceil((
    passiveStackCount(state, 'MODERN_MILITARY_TECH_STACK')
    + passiveStackCount(state, 'MODERN_MILITARY_CIVIC_STACK')
  ) / 2);
  if (hasCompletedProject(state, 'palisade')) damage -= 2;
  if (Number(state.exploration?.patrolCharges || 0) > 0) damage -= 4;
  if (drillCharges(state) > 0) damage -= DRILL_DAMAGE_REDUCTION;
  return Math.max(2, damage);
}

function chooseWeightedEvent(rng, events) {
  const rows = events.filter(Boolean);
  const total = rows.reduce((sum, event) => sum + Math.max(0.01, Number(event.weight || 1)), 0);
  let roll = rng() * total;
  for (const event of rows) {
    roll -= Math.max(0.01, Number(event.weight || 1));
    if (roll <= 0) return event;
  }
  return rows[0] || null;
}

function zoneGatherEvents(zoneId, state) {
  const late = Number(state.day || 1) >= 6;
  if (zoneId === 'river') {
    return [
      { weight: 3, title: '점토 퇴적층', rewards: [['clay', 2], ['herb', 1]], note: '진흙 아래에 보존 상태가 좋은 점토층을 찾았습니다.' },
      { weight: 1.4, title: '강가 수지 표본', rewards: [['resin', 1], ['clay', 1]], note: '젖은 나무껍질 사이에서 굳은 수지를 떼어냈습니다.' },
    ];
  }
  if (zoneId === 'cave') {
    return [
      { weight: 2.4, title: '검은 유리맥', rewards: [['obsidian_shard', late ? 2 : 1], ['flint', 1]], staminaLoss: 2, note: '동굴 벽 안쪽의 검은 유리맥을 조심스럽게 떼어냈습니다.' },
      { weight: 1.2, title: '마른 뼈층', rewards: [['bone', 2], ['tooth', 1]], note: '오래된 짐승 뼈가 쌓인 층을 발견했습니다.' },
    ];
  }
  if (zoneId === 'plains') {
    return [
      { weight: 2.2, title: '거대 발자국', rewards: [['dino_bone', 1], ['fiber', 1]], staminaLoss: 2, note: '초원에 깊게 남은 발자국 주변에서 공룡 뼈 조각을 찾았습니다.' },
      { weight: 1.8, title: '숨은 베리 군락', rewards: [['berry', 2], ['herb', 1]], note: '풀숲 안쪽에서 먹을 수 있는 베리 군락을 발견했습니다.' },
      late ? { weight: 0.7, title: '룬 파편 반짝임', rewards: [['rune_shard', 1]], note: '해질녘 풀밭 사이에서 이상한 빛을 내는 파편을 주웠습니다.' } : null,
    ];
  }
  return [
    { weight: 2.6, title: '수지 고목', rewards: [['resin', 1], ['wood', 1]], note: '오래된 나무에서 접착에 쓸 수 있는 수지를 얻었습니다.' },
    { weight: 1.6, title: '버섯 그늘', rewards: [['berry', 1], ['herb', 1]], note: '그늘진 나무뿌리 아래에서 약초와 식량을 챙겼습니다.' },
  ];
}

function zoneHuntEvents(zoneId, state) {
  const late = Number(state.day || 1) >= 6;
  if (zoneId === 'plains') {
    return [
      { weight: late ? 2.4 : 1.4, title: '메가파우나 몰이', rewards: [['meat', 3], ['dino_hide', 1], ['dino_bone', 1]], damage: 8, staminaLoss: 4, note: '큰 사냥감을 몰아붙여 귀한 부산물을 확보했습니다.' },
      { weight: 1.8, title: '빠른 초식동물', rewards: [['meat', 2], ['hide', 1], ['sinew', 1]], damage: 3, note: '무리에서 떨어진 초식동물을 짧게 제압했습니다.' },
      late ? { weight: 0.55, title: '룬이 박힌 뼈', rewards: [['rune_shard', 1], ['dino_bone', 1]], damage: 5, note: '이상한 문양이 남은 뼈 조각을 회수했습니다.' } : null,
    ];
  }
  if (zoneId === 'cave') {
    return [
      { weight: 2.1, title: '동굴 포식자 둥지', rewards: [['bone', 2], ['tooth', 1], ['mutant_gland', 1]], damage: 9, staminaLoss: 3, note: '동굴 깊은 곳의 포식자 둥지를 정리했습니다.' },
      { weight: 1.3, title: '낡은 사냥 흔적', rewards: [['hide', 1], ['sinew', 1], ['obsidian_shard', 1]], damage: 4, note: '이전 사냥 흔적에서 쓸 수 있는 재료를 회수했습니다.' },
    ];
  }
  if (zoneId === 'river') {
    return [
      { weight: 2.4, title: '강변 사냥', rewards: [['meat', 2], ['bone', 1]], damage: 2, note: '물을 마시러 온 작은 짐승을 포착했습니다.' },
      { weight: 1.1, title: '젖은 발자국 추적', rewards: [['tooth', 1], ['sinew', 1]], damage: 3, note: '젖은 발자국을 따라가 사냥 부산물을 챙겼습니다.' },
    ];
  }
  return [
    { weight: 2.6, title: '숲속 매복', rewards: [['meat', 1], ['hide', 1], ['sinew', 1]], damage: 3, note: '나무 사이에서 짧은 매복 사냥에 성공했습니다.' },
    { weight: 1.2, title: '날카로운 이빨', rewards: [['tooth', 1], ['hide', 1]], damage: 5, note: '위험한 짐승을 가까스로 제압하고 이빨을 회수했습니다.' },
  ];
}

function fallbackZoneEventReward(zoneId, action) {
  if (action === 'gather') {
    if (zoneId === 'river') return [['herb', 1], ['clay', 1]];
    if (zoneId === 'cave') return [['flint', 1], ['obsidian_shard', 1]];
    if (zoneId === 'plains') return [['berry', 1], ['fiber', 1]];
    return [['resin', 1], ['berry', 1]];
  }
  if (zoneId === 'plains' || zoneId === 'cave') return [['dino_hide', 1], ['dino_bone', 1]];
  return [['tooth', 1], ['sinew', 1]];
}

function applyExplorationEvent(state, { actorId, action, zoneId = '', ok = true, recipe = null, rng = Math.random } = {}) {
  const chance = ok ? 0.12 : 0.08;
  if (rng() > chance) return state;
  const actor = getActor(state, actorId);
  let next = state;

  if (action === 'gather') {
    if (ok) {
      const event = chooseWeightedEvent(rng, zoneGatherEvents(zoneId, next)) || {};
      const rewards = (event.rewards || fallbackZoneEventReward(zoneId, 'gather')).filter(([, qty]) => qty > 0);
      next = { ...next, inventory: addItems(next.inventory, rewards) };
      const chainResult = openEventChainFromRewards(next, rewards, { action: 'gather', zoneId });
      next = chainResult.state;
      if (Number(event.staminaLoss || 0) > 0) {
        const target = getActor(next, actorId);
        next = updateActor(next, actorId, {
          stamina: clamp(Number(target.stamina || 0) - Number(event.staminaLoss || 0), 0, 100),
        });
      }
      const costText = Number(event.staminaLoss || 0) > 0 ? `, 스태미나 -${Number(event.staminaLoss || 0)}` : '';
      const title = event.title || '숨겨진 흔적';
      return addEventLog(next, `${actor.name} 학생이 ${objectParticle(title)} 발견했습니다. ${event.note || '쓸 만한 단서를 챙겼습니다.'} ${formatGains(rewards)}${costText}.${chainResult.text}`);
    }
    const baseDamage = zoneId === 'cave' ? 4 : zoneId === 'river' ? 2 : 3;
    const damage = eventRiskDamage(next, actorId, baseDamage, 'gather');
    next = updateActorAfterActionDamage(next, actorId,
      { hp: clamp(Number(actor.hp || 0) - damage, 0, 100) }, damage, '탐험 중 피해');
    const failNote = zoneId === 'cave'
      ? '낙석을 피해 물러났습니다'
      : zoneId === 'river'
        ? '진흙에 발이 빠져 몸을 부딪쳤습니다'
        : '가시덤불에 긁혔습니다';
    return addEventLog(next, `${actor.name} 학생이 ${failNote}. HP -${damage}.`);
  }

  if (action === 'hunt') {
    if (ok) {
      const event = chooseWeightedEvent(rng, zoneHuntEvents(zoneId, next)) || {};
      const rewards = event.rewards || fallbackZoneEventReward(zoneId, 'hunt');
      const damage = eventRiskDamage(next, actorId, Number(event.damage || 4), 'hunt');
      const staminaLoss = Math.max(0, Number(event.staminaLoss || 0) - (hasEventSupportGear(next, actorId, 'hunt') ? 1 : 0));
      next = {
        ...next,
        inventory: addItems(next.inventory, rewards),
      };
      const chainResult = openEventChainFromRewards(next, rewards, { action: 'hunt', zoneId });
      next = chainResult.state;
      next = updateActorAfterActionDamage(next, actorId, {
        hp: clamp(Number(actor.hp || 0) - damage, 0, 100),
        stamina: clamp(Number(actor.stamina || 0) - staminaLoss, 0, 100),
      }, damage, '사냥 중 피해');
      const costText = [
        `HP -${damage}`,
        staminaLoss > 0 ? `스태미나 -${staminaLoss}` : '',
      ].filter(Boolean).join(', ');
      const title = event.title || '큰 사냥감의 흔적';
      return addEventLog(next, `${actor.name} 학생이 ${objectParticle(title)} 확보했습니다. ${event.note || '사냥 부산물을 챙겼습니다.'} ${formatGains(rewards)}, ${costText}.${chainResult.text}`);
    }
    const damage = eventRiskDamage(next, actorId, zoneId === 'plains' || zoneId === 'cave' ? 7 : 5, 'hunt');
    const staminaLoss = zoneId === 'plains' || zoneId === 'cave' ? 7 : 6;
    next = updateActorAfterActionDamage(next, actorId, {
      hp: clamp(Number(actor.hp || 0) - damage, 0, 100),
      stamina: clamp(Number(actor.stamina || 0) - staminaLoss, 0, 100),
    }, damage, '사냥 반격');
    const failName = zoneId === 'plains'
      ? '대형 짐승의 돌진'
      : zoneId === 'cave'
        ? '동굴 포식자의 반격'
        : '포식자의 추격';
    return addEventLog(next, `${actor.name} 학생이 ${failName}을 피해 달아났습니다. HP -${damage}, 스태미나 -${staminaLoss}.`);
  }

  if (action === 'craft') {
    if (!ok) return addEventLog(next, `${actor.name} 학생이 실패 원인을 기록했습니다. 다음 제작 판단에 도움이 됩니다.`);
    const [rewardId] = Object.keys(recipe?.reward || {});
    if (!rewardId) return state;
    next = { ...next, inventory: addItems(next.inventory, [[rewardId, 1]]) };
    return addEventLog(next, `${actor.name}의 정교한 마감으로 ${objectParticle(itemName(rewardId))} 추가로 얻었습니다.`);
  }

  if (action === 'camp') {
    next = {
      ...next,
      camp: { ...next.camp, fuel: Number(next.camp.fuel || 0) + 1 },
      party: next.party.map((member) => ({
        ...member,
        stamina: clamp(Number(member.stamina || 0) + 3, 0, 100),
      })),
    };
    return addEventLog(next, '캠프 동선이 안정됐습니다. 연료 +1, 전원 스태미나 +3.');
  }

  return state;
}

export function actionChance(state, actorId, action, base = 0.55, options = {}) {
  const actor = getActor(state, actorId);
  const stat = Number(actor?.stats?.[action] || 5);
  const weather = Number(state.weather?.actionMod || 0);
  const camp = action === 'craft' ? Number(state.camp.workbenchLevel || 0) * 0.04 : 0;
  const book = action === 'craft' ? bookCraftChanceBonus(state) : 0;
  const equipment = equipmentBonus(state, actorId, 'successAdd', action);
  const season = seasonForDay(state.day);
  const seasonBonus = action === 'gather'
    ? Number(season.gatherMod || 0)
    : action === 'hunt'
      ? Number(season.huntMod || 0)
      : 0;
  const projectBonus = action === 'gather' && hasCompletedProject(state, IRRIGATION_PROJECT_ID) ? 0.05 : 0;
  const preset = difficultyPreset(state);
  const devTools = normalizeDeveloperTools(state?.devTools);
  if (devTools.enabled && devTools.guaranteedSuccess) return 1;
  const developerBonus = devTools.enabled && options.includeDeveloperBonus !== false
    ? Number(devTools.actionBonuses[action] || 0)
    : 0;
  const difficultyBonus = Number(preset.actionChanceBonus || 0);
  const researchBonus =
    (action === 'gather' && hasTechPassive(state, 'GATHER_SUCCESS_UP') ? 0.06 : 0)
    + (action === 'hunt' && hasTechPassive(state, 'HUNT_SUCCESS_UP') ? 0.06 : 0)
    + (action === 'hunt' && isEquipped(state, actorId, 'bow') && hasTechPassive(state, 'BOW_HUNT_UP') ? 0.06 : 0)
    + (action === 'hunt' && hasTechPassive(state, 'OBSIDIAN_HUNT_UP') ? 0.04 : 0)
    + (action === 'hunt' && hasTechPassive(state, 'HUNT_SUCCESS_UP_2') ? 0.06 : 0)
    + (action === 'hunt' && hasTechPassive(state, 'ANIMAL_YIELD_UP') ? 0.04 : 0)
    + (action === 'hunt' && drillCharges(state) > 0 ? DRILL_CHANCE_BONUS : 0)
    + (action === 'hunt' && hasTechPassive(state, 'HUNT_SUCCESS_UP_3') ? 0.08 : 0)
    + (action === 'hunt' && hasTechPassive(state, 'CHIVALRY_HUNT_UP') ? 0.05 : 0)
    + (action === 'hunt' && hasTechPassive(state, 'GUNPOWDER_HUNT_UP') ? 0.03 : 0)
    + (action === 'hunt' && hasTechPassive(state, 'ARQUEBUS_HUNT_UP') ? 0.05 : 0)
    + (action === 'hunt' && hasTechPassive(state, 'FIELD_ARTILLERY_HUNT_UP') ? 0.04 : 0)
    + (action === 'hunt' && hasTechPassive(state, 'MILITARY_REVOLUTION_HUNT_UP') ? 0.04 : 0)
    + (action === 'gather' && hasTechPassive(state, 'PLANT_YIELD_UP') ? 0.04 : 0)
    + (action === 'gather' && hasTechPassive(state, 'PLANT_YIELD_UP_2') ? 0.04 : 0)
    + (action === 'gather' && hasTechPassive(state, 'CROP_CALENDAR_YIELD_UP') ? 0.04 : 0)
    + (action === 'gather' && hasTechPassive(state, 'THREE_FIELD_YIELD_UP') ? 0.04 : 0)
    + (action === 'gather' && hasTechPassive(state, 'HEAVY_PLOUGH_YIELD_UP') ? 0.04 : 0)
    + (action === 'gather' && hasTechPassive(state, 'CROP_ROTATION_YIELD_UP') ? 0.05 : 0)
    + (action === 'gather' && hasTechPassive(state, 'IMPROVED_AGRICULTURE_YIELD_UP') ? 0.06 : 0)
    + (action === 'gather' && hasTechPassive(state, 'BOTANY_GATHER_UP') ? 0.04 : 0)
    + (action === 'gather' && hasTechPassive(state, 'NEW_CROP_YIELD_UP') ? 0.05 : 0)
    + (action === 'gather' && hasTechPassive(state, 'SEED_SELECTION_YIELD_UP') ? 0.05 : 0)
    + (action === 'gather' && hasTechPassive(state, 'MODERN_AGRONOMY_YIELD_UP') ? 0.06 : 0)
    + (action === 'craft' && hasTechPassive(state, 'CRAFT_SUCCESS_UP') ? 0.06 : 0)
    + (action === 'craft' && hasTechPassive(state, 'ADVANCED_CRAFT_UP') ? 0.04 : 0)
    + (action === 'craft' && hasTechPassive(state, 'ADVANCED_CRAFT_UP_2') ? 0.04 : 0)
    + (action === 'craft' && hasTechPassive(state, 'ADVANCED_CRAFT_UP_3') ? 0.05 : 0)
    + (action === 'craft' && hasTechPassive(state, 'IRON_CRAFT_UP') ? 0.06 : 0)
    + (action === 'craft' && hasTechPassive(state, 'LEVER_CRAFT_UP') ? 0.04 : 0)
    + (action === 'craft' && hasTechPassive(state, 'QUENCHING_CRAFT_UP') ? 0.05 : 0)
    + (action === 'craft' && hasTechPassive(state, 'BLOOMERY_CRAFT_UP') ? 0.04 : 0)
    + (action === 'craft' && hasTechPassive(state, 'STEEL_CRAFT_UP') ? 0.05 : 0)
    + (action === 'craft' && hasTechPassive(state, 'ADVANCED_METALLURGY_CRAFT_UP') ? 0.06 : 0)
    + (action === 'craft' && hasTechPassive(state, 'MECHANICAL_ENGINEERING_UP') ? 0.06 : 0)
    + (action === 'craft' && hasTechPassive(state, 'EARLY_STEAM_ENGINE_PRODUCTION_UP') ? 0.06 : 0)
    + (action === 'gather' ? (
      passiveStackCount(state, 'MODERN_SURVIVAL_TECH_STACK')
      + passiveStackCount(state, 'MODERN_SURVIVAL_CIVIC_STACK')
    ) * 0.01 : 0)
    + (action === 'hunt' ? (
      passiveStackCount(state, 'MODERN_MILITARY_TECH_STACK')
      + passiveStackCount(state, 'MODERN_MILITARY_CIVIC_STACK')
    ) * 0.01 : 0)
    + (action === 'craft' ? (
      passiveStackCount(state, 'MODERN_ENGINEERING_TECH_STACK')
      + passiveStackCount(state, 'MODERN_ENGINEERING_CIVIC_STACK')
    ) * 0.01 : 0);
  return clamp(
    base + stat * 0.025 + weather + camp + book + equipment + seasonBonus + projectBonus + researchBonus + difficultyBonus + developerBonus
      + ancestralActionChanceBonus(state, action),
    Number(preset.actionChanceFloor ?? 0.08),
    Number(preset.actionChanceCap ?? 0.95),
  );
}

function staminaCostWithEquipment(state, actorId, action, baseCost) {
  return Math.max(1, Math.round(Number(baseCost || 0) + equipmentBonus(state, actorId, 'staminaAdd', action)));
}

export function campFireActive(state) {
  return Number(state.camp?.fireLevel || 0) > 0 && Number(state.camp?.fuel || 0) > 0;
}

function actionBodyTempDelta(state, actorId, warmthAdd = 0) {
  const weatherCold = Number(state.weather?.cold || 0);
  const fireWarmth = campFireActive(state) ? Number(state.camp.fireLevel || 0) * 0.65 : 0;
  const personalWarmth = actorInsulation(state, actorId) * 1.25 + fireWarmth;
  const coldPressure = Math.max(0, weatherCold - personalWarmth);
  const heatPressure = state.weather?.id === 'heat' ? 0.16 : 0;
  return warmthAdd - coldPressure * 0.035 + heatPressure;
}

export function afterAction(state, actorId, staminaCost, hungerAdd = 3, options = {}) {
  if (isAnnualMode(state)) return withNormalizedAcademicSelections({ ...state, ap: Math.max(0, Number(state.ap || 0) - 1) });
  const actor = getActor(state, actorId);
  const bodyTemp = clamp(
    Number(actor.bodyTemp ?? 37) + actionBodyTempDelta(state, actorId, Number(options.warmthAdd || 0)),
    25,
    39,
  );
  let next = updateActor(state, actorId, {
    stamina: clamp(Number(actor.stamina || 0) - staminaCost, 0, 100),
    hunger: clamp(Number(actor.hunger || 0) + hungerAdd, 0, 100),
    bodyTemp,
  });
  next.ap = Math.max(0, Number(next.ap || 0) - 1);
  next = autoResearchForTurn(next);
  next = autoCivicsForTurn(next);
  if (next.ap <= 0 && !next.ended) next = advanceDay(next, options);
  return withNormalizedAcademicSelections(next);
}

function settleTribeDay(state, preview = false) {
  const configuredTribe = normalizeTribeState(state.tribe);
  const period = productionPeriod(state);
  const trade = isAnnualMode(state) && state.annualTradeRoute
    ? projectAnnualTradeRoute({ ...state, tribe: configuredTribe }, period) : null;
  const availableWorkers = trade?.canOperate ? trade.assignments : configuredTribe.assignments;
  const outpost = isAnnualMode(state) && state.annualOutpost
    ? planAnnualOutpost(state.annualOutpost, availableWorkers, period) : null;
  const assignments = outpost?.assignments ?? availableWorkers;
  const tribe = assignments === configuredTribe.assignments ? configuredTribe : { ...configuredTribe, assignments };
  if (trade?.canOperate) state = { ...state, inventory: trade.inventory };
  // Production uses the projects that were complete before this year's construction.
  const { gains, irrigationGrain, harvestGrainLoss } = tribeProductionForDay(tribe.assignments, period, state);
  const deliveries = Object.entries(outpost?.receipt.received ?? {});
  let next = { ...state, inventory: addItems(state.inventory, [...Object.entries(gains), ...deliveries]) };
  let projectWork = 0;
  let projectBaseWork = 0;
  let projectTraditionWork = 0;
  let projectName = '';
  let projectStarted = false;
  const builders = Number(tribe.assignments.builder || 0);
  const selectedAtStart = (preview ? projectRowsForNormalizedState(next) : projectRows(next)).find((project) => project.selected);
  const selectedProject = selectedAtStart && !selectedAtStart.completed ? selectedAtStart : null;
  const progressBefore = Number(selectedAtStart?.progress || 0);
  let committedAtSettlement = Boolean(selectedAtStart?.committed);
  if (builders > 0 && selectedProject?.available) {
    const projectState = normalizeProjectState(next.projects);
    let committed = Boolean(projectState.resourceCommitted?.[selectedProject.id]);
    if (!committed && hasResources(next.inventory, selectedProject.cost || {})) {
      const tradeFunding = recordProjectTradeFunding(next, selectedProject, trade?.receipt, builders);
      next = {
        ...next,
        inventory: spendResources(next.inventory, selectedProject.cost || {}),
        projects: {
          ...projectState,
          resourceCommitted: { ...projectState.resourceCommitted, [selectedProject.id]: true },
          ...(tradeFunding ? { tradeFunding } : {}),
        },
      };
      committed = true;
      committedAtSettlement = true;
      projectStarted = true;
      next = addLog(next, `건설대가 ${selectedProject.name} 자재를 자동 투입했습니다. ${selectedProject.costText}.`);
    }
    if (committed) {
      const currentProjects = normalizeProjectState(next.projects);
      projectBaseWork = Math.min(
        builders,
        Math.max(0, Number(selectedProject.work || 0) - Number(currentProjects.progress?.[selectedProject.id] || 0)),
      );
      projectTraditionWork = projectTraditionBonus(next, { projectId: selectedProject.id, baseWork: projectBaseWork,
        progressBefore, work: selectedProject.work });
      projectWork = projectBaseWork + projectTraditionWork;
      projectName = selectedProject.name;
      next = {
        ...next,
        projects: {
          ...currentProjects,
          progress: {
            ...currentProjects.progress,
            [selectedProject.id]: Math.min(
              selectedProject.work,
              Number(currentProjects.progress?.[selectedProject.id] || 0) + projectWork,
            ),
          },
        },
      };
      next = settleProjectTradition(next, { projectId: selectedProject.id, completed: false, available: true,
        builders, committed, baseWork: projectBaseWork, bonusWork: projectTraditionWork,
        progressBefore, progressAfter: Number(next.projects.progress[selectedProject.id] || 0) });
      next = completeProjectIfReady(next, selectedProject, '건설대');
    }
  }
  next = settleProjectTradition(next, { projectId: selectedAtStart?.id || '', completed: Boolean(selectedAtStart?.completed),
    available: Boolean(selectedAtStart?.available), builders, committed: committedAtSettlement,
    baseWork: projectBaseWork, bonusWork: projectTraditionWork, progressBefore,
    progressAfter: Number(next.projects.progress?.[selectedAtStart?.id] || 0) });

  const educationResult = settleTribeEducation(next, tribe);
  next = educationResult.state;
  const scholars = Number(tribe.assignments.scholar || 0) - educationResult.teachers;
  let researchPoints = 0;
  let researchRequested = 0;
  if (scholars > 0 && researchSystemStatus(next).unlocked) {
    const research = normalizeResearch(next.research);
    const selected = getTechnology(research.selectedTechId);
    const tech = selected && !research.completed?.[selected.id] && prereqsMet(research, selected)
      ? selected
      : nextAvailableTech(research);
    if (tech) {
      researchRequested = scholars;
      const progressBefore = Number(research.progress?.[tech.id] || 0);
      next = addResearchProgress(next, tech.id, researchRequested, '기록대 연구', { silent: true });
      researchPoints = Math.max(0, Number(next.research.progress?.[tech.id] || 0) - progressBefore);
    }
  }

  const foodNeed = isAnnualMode(state) ? state.calendar.lastCensus.foodNeed
    : Math.ceil(tribe.population / 4) + lineageHousehold(next).extraRations;
  const food = consumeTribeFood(next.inventory, foodNeed);
  const fullyFed = food.shortage <= 0;
  const moraleDelta = fullyFed ? (tribeFoodStock(food.inventory) >= foodNeed ? 2 : 1) : -10;
  const morale = clamp(Number(tribe.morale || 0) + moraleDelta, 0, 100);
  const growthTarget = growthTargetForPopulation(tribe.population);
  const capacity = tribeCapacity(next);
  const growthGain = fullyFed ? 1 + (morale >= 65 ? 1 : 0) : -2;
  let growthProgress = Math.max(0, Number(tribe.growthProgress || 0) + growthGain);
  let population = tribe.population;
  let grew = false;
  if (population < capacity && growthProgress >= growthTarget) {
    growthProgress -= growthTarget;
    population += 1;
    grew = true;
  } else if (population >= capacity) {
    growthProgress = Math.min(growthProgress, Math.max(0, growthTarget - 1));
  }

  const nextTribe = {
    ...tribe,
    assignments: configuredTribe.assignments,
    population,
    morale,
    growthProgress,
    lastGrowthDay: grew ? Number(next.day || 1) : tribe.lastGrowthDay,
    lastProduction: {
      day: Number(next.day || 1),
      workPolicy: tribe.workPolicy,
      assignments: { ...tribe.assignments },
      ...(trade?.receipt ? { tradeRoute: trade.receipt } : {}),
      ...(outpost ? { outpost: outpost.receipt } : {}),
      ...(irrigationGrain > 0 ? { irrigationGrain } : {}),
      ...(harvestGrainLoss > 0 ? { harvestGrainLoss } : {}),
      gains,
      foodNeed,
      foodProvided: food.provided,
      foodSpent: food.spent,
      shortage: food.shortage,
      projectWork,
      projectBaseWork,
      projectTraditionWork,
      projectName,
      projectStarted,
      researchPoints,
      researchRequested,
      ...(educationResult.receipt ? { education: educationResult.receipt } : {}),
    },
    productionSerial: Number(tribe.productionSerial || 0) + 1,
    growthSerial: Number(tribe.growthSerial || 0) + (grew ? 1 : 0),
  };
  next = { ...next, inventory: food.inventory, tribe: nextTribe };
  if (!isAnnualMode(next)) next = settleLineageHousehold(next, food.shortage);
  next = settleTribeProcessing(next);
  const projectText = projectWork > 0 ? ` · 건설 ${projectName} +${projectWork}` : '';
  const researchText = researchPoints > 0 ? ` · 연구 +${researchPoints}RP` : '';
  const educationText = educationResult.receipt
    ? ` · 공교육 ${educationResult.receipt.teachers}명 · 종이 ${educationResult.receipt.spent.paper || 0}장 · 사회 제도 +${educationResult.receipt.appliedPoints}CP` : '';
  const processingReceipt = next.tribe.lastProduction.processing;
  const processingText = processingReceipt ? ` · 공동체 가공 ${processingReceipt.batches}묶음 (${processingReceipt.reason})` : '';
  const outpostText = deliveries.length ? ` · ${getOutpostSite(outpost.receipt.regionId).name} 거점 반입 ${formatGains(deliveries)}` : '';
  next = addLog(
    next,
    `${isAnnualMode(state) ? '공동체 연간' : '부족 일일'} 정산: ${formatGains(Object.entries(gains))}${outpostText} · 식량 ${food.provided}/${foodNeed}${projectText}${researchText}${educationText}${processingText} · 사기 ${morale}.`,
  );
  if (!fullyFed) next = addLog(next, `부족 식량 부족: ${food.shortage}단위가 모자라 사기와 성장도가 감소했습니다.`);
  if (grew) next = addLog(next, `부족 성장: 새 부족원이 합류했습니다. 인구 ${population}/${capacity}.`);
  return next;
}

function nightColdExposure(state, member) {
  const preset = difficultyPreset(state);
  const fireActive = campFireActive(state);
  const fireWarmth = fireActive ? Number(state.camp.fireLevel || 0) * 4 : 0;
  // Camp heat is shared; worn clothing protects only its actual wearer.
  const warmth = fireWarmth + Number(state.camp.shelterLevel || 0) * 3 + actorInsulation(state, member.id) * 2;
  const weatherLoreMul = (hasTechPassive(state, 'WEATHER_FORECAST_UP') ? 0.95 : 1)
    * (hasTechPassive(state, 'WEATHER_LORE_UP') ? 0.9 : 1)
    * (hasTechPassive(state, 'WEATHER_DAMAGE_DOWN') ? 0.9 : 1)
    * (hasTechPassive(state, 'WEATHER_LORE_UP_2') ? 0.88 : 1)
    * (hasTechPassive(state, 'WEATHER_DAMAGE_DOWN_2') ? 0.82 : 1)
    * (hasTechPassive(state, 'MASONRY_WEATHER_DOWN') ? 0.92 : 1)
    * (hasTechPassive(state, 'CASTLE_DEFENSE_UP') ? 0.9 : 1)
    * (hasTechPassive(state, 'TRACE_FORT_DAMAGE_DOWN') ? 0.9 : 1)
    * (hasTechPassive(state, 'SHIP_OF_LINE_DEFENSE_UP') ? 0.85 : 1)
    * (hasTechPassive(state, 'PUBLIC_HEALTH_RECOVERY_UP') ? 0.9 : 1)
    * Math.max(0.7, 1
      - passiveStackCount(state, 'MODERN_MEDICAL_TECH_STACK') * 0.04
      - passiveStackCount(state, 'MODERN_SURVIVAL_CIVIC_STACK') * 0.02)
    * (hasCompletedProject(state, 'palisade') ? 0.85 : 1)
    * (seasonPlanCharges(state) > 0 ? SEASON_PLAN_WEATHER_MULTIPLIER : 1);
  const coldDamage = Math.round(Math.max(0, Number(state.weather?.cold || 0) - warmth) * preset.coldMultiplier * weatherLoreMul);
  return { warmth, coldDamage };
}

function nightBodyTemperature(state, member, exposure = nightColdExposure(state, member)) {
  const recovery = exposure.warmth >= Number(state.weather?.cold || 0) ? 0.65 : 0;
  return clamp(
    Number(member.bodyTemp ?? 37) - exposure.coldDamage * 0.24 - (state.weather?.id === 'snow' ? 0.35 : 0) + recovery,
    25,
    39,
  );
}

function nightSurvivalProjection(state, member, exposure = nightColdExposure(state, member)) {
  const hunger = clamp(Number(member.hunger || 0)
    + Math.round(8 * difficultyPreset(state).hungerMultiplier) + Math.floor(exposure.coldDamage / 3), 0, 100);
  const hungerDamage = hunger >= 90 ? 10 : hunger >= 75 ? 4 : 0;
  const bodyTemp = nightBodyTemperature(state, member, exposure);
  const hypothermiaDamage = bodyTemp < 31 ? 18 : bodyTemp < 34.5 ? 7 : 0;
  const damage = exposure.coldDamage + hungerDamage + hypothermiaDamage;
  return { hp: clamp(Number(member.hp || 0) - damage, 0, 100), hunger, bodyTemp,
    damage, coldDamage: exposure.coldDamage, hungerDamage, hypothermiaDamage };
}

function nightDeathReason(projection) {
  return [
    projection.hypothermiaDamage > 0 ? '저체온' : '',
    projection.hungerDamage > 0 ? '허기' : '',
    projection.coldDamage > 0 ? '추위' : '',
  ].filter(Boolean).join('·');
}

function settlementEveningPlan(state) {
  const unlocked = Boolean(state.research?.completed?.SETTLEMENT && state.research?.completed?.FOOD_STORAGE);
  const result = { state, unlocked, meals: [], foodSpent: {}, woodSpent: 0, fuelAdded: 0 };
  if (!unlocked || state.ended || !livingParty(state).length) return result;

  // Residents maintain existing supplies; neither tomorrow's production nor
  // free meals/fuel are borrowed. Manual party actions keep their normal cost.
  let next = state;
  if (autoNightNeedsFire(next) && Number(next.camp.fuel || 0) <= 0 && Number(next.inventory.wood || 0) >= 1) {
    next = {
      ...next,
      inventory: spendResources(next.inventory, { wood: 1 }),
      camp: { ...next.camp, fuel: Number(next.camp.fuel || 0) + 2 },
    };
    result.woodSpent = 1;
    result.fuelAdded = 2;
  }

  const reserve = Math.ceil(Number(next.tribe.population || 0) / 4) + lineageHousehold(next).extraRations;
  const targets = livingParty(next).slice().sort((a, b) => Number(b.hunger || 0) - Number(a.hunger || 0)
    || Number(a.hp || 0) - Number(b.hp || 0));
  const updates = new Map();
  for (const target of targets) {
    let member = target;
    if (nightSurvivalProjection(next, member).hunger <= 60) continue;
    const used = [];
    while (nightSurvivalProjection(next, member).hunger > 45) {
      const deficit = nightSurvivalProjection(next, member).hunger - 45;
      const foods = FOOD_RECOVERY_IDS.filter((foodId) => Number(next.inventory[foodId] || 0) >= 1
        && foodNutritionValue(next, foodId) > 0
        && tribeFoodStock(spendResources(next.inventory, { [foodId]: 1 })) >= reserve);
      // Prefer a small sufficient portion, otherwise the most nutritious real
      // portion. Keep the next tribe ration intact and medicine out of meals.
      foods.sort((a, b) => {
        const aValue = foodNutritionValue(next, a);
        const bValue = foodNutritionValue(next, b);
        return (aValue >= deficit ? 0 : 1) - (bValue >= deficit ? 0 : 1)
          || (aValue >= deficit && bValue >= deficit ? aValue - bValue : bValue - aValue);
      });
      const foodId = foods[0];
      if (!foodId) break;
      next = { ...next, inventory: spendResources(next.inventory, { [foodId]: 1 }) };
      member = { ...member, ...mealRecoveryFields(member, {
        nutrition: foodNutritionValue(next, foodId), heal: foodHealValue(next, foodId),
        warmth: foodId === 'cooked_meat' ? 0.45 : foodId === 'packed_ration' ? 0.18 : 0,
      }) };
      used.push(foodId);
      result.foodSpent[foodId] = Number(result.foodSpent[foodId] || 0) + 1;
    }
    if (used.length) {
      updates.set(member.id, member);
      result.meals.push({ id: member.id, name: member.name, items: used });
    }
  }
  if (updates.size || result.woodSpent) {
    const count = result.meals.reduce((sum, row) => sum + row.items.length, 0);
    next = { ...next, party: next.party.map((member) => updates.get(member.id) || member),
      counters: { ...next.counters, meals: Number(next.counters.meals || 0) + count } };
  }
  return { ...result, state: next };
}

export function survivalSupplySummary(state) {
  if (isAnnualMode(state)) return annualOperationsSummary(state);
  const current = normalizeState(state);
  const plan = settlementEveningPlan(current);
  const rationNeed = Math.ceil(Number(current.tribe.population || 0) / 4) + lineageHousehold(current).extraRations;
  const afterRation = consumeTribeFood(current.inventory, rationNeed);
  const partyNeed = livingParty(current).reduce((sum, member) => {
    const hunger = nightSurvivalProjection(current, member).hunger;
    return sum + (hunger > 60 ? hunger - 45 : 0);
  }, 0);
  const partyNutrition = FOOD_RECOVERY_IDS.reduce((sum, id) => sum
    + Number(afterRation.inventory[id] || 0) * foodNutritionValue(current, id), 0);
  const forecast = forecastTribeFood(plan.state, current.tribe.assignments, true);
  const fuelNeeded = autoNightNeedsFire(current) && Number(current.camp.fuel || 0) <= 0;
  const foodShortage = Math.max(0, partyNeed - partyNutrition);
  const rationShortage = Math.max(0, rationNeed - tribeFoodStock(current.inventory));
  const pendingMeals = livingParty(plan.state).filter((member) => nightSurvivalProjection(plan.state, member).hunger > 60).length;
  return {
    rationNeed, rationStock: tribeFoodStock(current.inventory), rationShortage, partyNeed, partyNutrition, foodShortage,
    forecast, fuelNeeded, fuelShortage: fuelNeeded && Number(current.inventory.wood || 0) < 1,
    careUnlocked: plan.unlocked, careActive: plan.unlocked && !current.ended,
    peopleFed: plan.meals.length, foodSpent: plan.foodSpent, fuelAdded: plan.fuelAdded,
    woodSpent: plan.woodSpent, pendingMeals,
    reserveText: `부족 배식 하루 ${rationNeed} / 재고 ${tribeFoodStock(current.inventory)}단위 · 대원 저녁 필요 영양 ${partyNeed} / 부족 몫을 뺀 비축 영양 ${partyNutrition}.`,
    careText: current.ended ? '' : plan.unlocked
      ? `정착지 관리(AP 0): ${plan.meals.length}명 배식${Object.keys(plan.foodSpent).length ? ` (${Object.entries(plan.foodSpent).map(([id, count]) => `${itemName(id)} ${count}개`).join(', ')} 소비)` : ''} · ${plan.fuelAdded ? `나무 ${plan.woodSpent}개 → 연료 +${plan.fuelAdded}` : '연료 추가 보충 없음'}. 실제 비축분만 사용합니다.${pendingMeals ? ` ${pendingMeals}명은 식량이 부족합니다.` : ''}`
      : '정착: 남는 일손 자동 배치 · 식량 저장: 비축분으로 저녁 배식·연료 보충(AP 0).',
  };
}

export function settlementOperationsSummary(state, annual) {
  if (isAnnualMode(state)) return annualOperationsSummary(state, annual);
  // Use the existing pure settlement calculations without constructing the
  // full normalized run for this read.
  const current = { ...state, day: Math.max(1, Number(state.day || 1)),
    tribe: normalizeTribeState(state.tribe), research: normalizeResearch(state.research),
    projects: normalizeProjectState(state.projects), inventory: state.inventory || {},
    party: state.party || [], camp: { fireLevel: 0, shelterLevel: 0, fuel: 0, ...state.camp },
    weather: state.weather || { cold: 0, temp: 15 } };
  const enabled = Boolean(current.research.completed?.SETTLEMENT);
  const ended = Boolean(current.ended);
  const household = lineageHousehold(current);
  const need = Math.ceil(current.tribe.population / 4) + household.extraRations;
  const stock = tribeFoodStock(current.inventory);
  const evening = settlementEveningPlan(current);
  const afterEvening = evening.state;
  const fuelUsed = !ended && campFireActive(afterEvening)
    && !(hasTechPassive(afterEvening, 'CAMP_FUEL_SAVER') && current.day % 2 === 1) ? 1 : 0;
  const { gains } = tribeProductionForDay(current.tribe.assignments, current.day + 1, current);
  const nextFood = consumeTribeFood(addItems(afterEvening.inventory, Object.entries(gains)), need);
  const pending = livingParty(afterEvening).filter(member => nightSurvivalProjection(afterEvening, member).hunger > 60).length;
  const issues = [];
  if (ended) issues.push({ id: 'ended', text: '종료된 런이므로 다음 저녁 관리와 아침 정산은 실행되지 않습니다.', tabId: 'actions' });
  else {
    if (!enabled) issues.push({ id: 'settlement', text: '정착 연구가 완료되면 남는 일손을 자동으로 배치할 수 있습니다.', tabId: 'tribe' });
    else if (!evening.unlocked) issues.push({ id: 'food-storage', text: '식량 저장 연구가 필요하여 저녁 자동 배식·연료 보충을 사용할 수 없습니다.', tabId: 'tribe' });
    if (pending) issues.push({ id: 'party-food', text: `저녁 관리 뒤에도 ${pending}명의 밤 허기가 60을 넘을 전망입니다. 실제 식량과 개인 식사를 확인하세요.`, tabId: 'actions' });
    if (nextFood.shortage > 0) issues.push({ id: 'ration', text: `현재 배치를 고정하면 다음 아침 부족·가구 배식이 ${nextFood.shortage}단위 부족합니다.`, tabId: 'tribe' });
    if (autoNightNeedsFire(afterEvening) && !campFireActive(afterEvening)) issues.push({ id: 'fuel', text: '현재 저녁 관리로 밤에 필요한 모닥불 연료를 확보하지 못합니다.', tabId: 'camp' });
  }
  const receipt = current.tribe.lastProduction;
  const consumptionText = spent => Object.entries(spent || {}).filter(([, count]) => Number(count) > 0)
    .map(([id, count]) => `${itemName(id)} ${count}개`).join(' · ') || '없음';
  const actualText = current.tribe.productionSerial > 0
    ? `${Number.isInteger(receipt.day) && receipt.day >= 1 ? `${receipt.day}일차` : '정산 일차 미기록'} · 생산 ${formatGains(Object.entries(receipt.gains || {}))} · 부족·가구 배식 ${Number(receipt.foodProvided || 0)}/${Number(receipt.foodNeed || 0)}단위 (소비 ${consumptionText(receipt.foodSpent)}, 부족 ${Number(receipt.shortage || 0)}단위) · 건설 ${receipt.projectWork ? `${receipt.projectName} +${receipt.projectWork}` : '없음'} · ${Object.hasOwn(receipt, 'researchRequested') ? `기록대 실제 적용 +${Number(receipt.researchPoints || 0)}RP` : '기록대 실제 적용 RP 미기록(이전 영수증)'}. 시설 자동 연구·회의와 저녁 관리 내역은 이 영수증에 포함되지 않습니다.`
    : '아직 실제 아침 정산 영수증이 없습니다.';
  const rows = [
    { id: 'stock', title: '현재 부족·가구 비축', text: `일손 ${current.tribe.population}명 · 준비 후계·생존 은퇴자 ${household.count}명 · 공동 배식 필요 ${need}단위 · 현재 식량 ${stock}단위 · 나무 ${Number(current.inventory.wood || 0)}개 · 연료 ${Number(current.camp.fuel || 0)}. 식량 단위와 대원 허기를 줄이는 영양은 다른 값입니다.` },
    { id: 'evening', title: '오늘 저녁(예상)', text: ended ? '런 종료로 실행되지 않습니다.'
      : `${evening.unlocked ? `대원 ${evening.meals.length}명 배식 · 음식 소비 ${consumptionText(evening.foodSpent)} · 나무 ${evening.woodSpent}개 소비 → 연료 +${evening.fuelAdded}` : '정착·식량 저장이 필요하여 자동 배식·연료 보충 없음'} · 관리 뒤 식량 ${tribeFoodStock(afterEvening.inventory)}단위 · 나무 ${Number(afterEvening.inventory.wood || 0)}개 · 연료 ${Number(afterEvening.camp.fuel || 0)} → 야영 소비 ${fuelUsed} 후 ${Math.max(0, Number(afterEvening.camp.fuel || 0) - fuelUsed)}. 현재 비축분만 사용하며 공동 배식 필요량 ${need}단위 아래로 줄이는 추가 배식은 하지 않습니다.` },
    { id: 'morning', title: '다음 아침(현재 배치 고정 전망)', text: ended ? '런 종료로 실행되지 않습니다.'
      : `${current.day + 1}일차 · 저녁 관리 뒤 식량 ${tribeFoodStock(afterEvening.inventory)} + 직업 생산 ${tribeFoodStock(gains)}단위 (${formatGains(Object.entries(gains))}) · 부족·가구 필요 ${need} / 제공 ${nextFood.provided} / 부족 ${nextFood.shortage}단위 · 배식 후 공동 비축 ${tribeFoodStock(nextFood.inventory)}단위. 파티의 다음 저녁 식사까지 마친 잔여량은 아닙니다. 자동 재배치·인구 성장·생애 전환·사업 자재와 완성 보상은 포함하지 않습니다.` },
    { id: 'receipt', title: '최근 아침(실제)', text: actualText },
  ];
  const assigned = Object.values(current.tribe.assignments).reduce((sum, count) => sum + Number(count || 0), 0);
  const unassigned = Math.max(0, current.tribe.population - assigned);
  const source = unassigned > 0 ? null : TRIBE_JOBS.find(job => Number(current.tribe.assignments[job.id] || 0) > 0
    && tribeFoodStock(tribeProductionForDay({ [job.id]: current.tribe.assignments[job.id] }, current.day + 1, current).gains) > 0);
  const workerReason = !unassigned && !source ? '이동할 미배치 일손이나 내일 식량을 실제 생산하는 직업의 일손이 없습니다.' : '';
  const project = TRIBE_PROJECTS.find(row => row.id === current.projects.selectedProjectId && !current.projects.completed?.[row.id]);
  const projectReason = !project ? '선택한 미완성 공동 프로젝트가 없습니다.'
    : !projectPrereqsMet(current, project) ? '선택한 공동 프로젝트의 선행 연구가 필요합니다.'
      : !current.projects.resourceCommitted?.[project.id] && !hasResources(current.inventory, project.cost || {}) ? '선택한 공동 프로젝트의 실제 착수 자재가 부족합니다.' : '';
  const research = current.research;
  const selected = getTechnology(research.selectedTechId);
  const tech = selected && !research.completed?.[selected.id] && prereqsMet(research, selected) ? selected : nextAvailableTech(research);
  const investments = ['builder', 'scholar'].map(id => {
    const targetReason = id === 'builder' ? projectReason : !researchSystemStatus(current).unlocked
      ? '모닥불·대피소·작업대를 갖춰 연구 체계를 먼저 열어야 합니다.' : !tech ? '진행할 수 있는 미완료 목표 기술이 없습니다.' : '';
    const reason = ended ? '종료된 런입니다.' : !enabled ? '정착 연구가 필요합니다.' : targetReason || workerReason;
    const assignments = { ...current.tribe.assignments };
    if (source) assignments[source.id] -= 1;
    if (unassigned || source) assignments[id] += 1;
    const changed = tribeFoodStock(tribeProductionForDay(assignments, current.day + 1, current).gains);
    const effect = id === 'builder' ? project ? `${project.name} 작업 최대 +1` : '공동 프로젝트 작업 +1'
      : tech ? `${tech.name} 연구 최대 +1RP(남은 필요량까지)` : '목표 기술 연구 +1RP';
    return { id, title: id === 'builder' ? '건설대에 일손 1명 투자' : '기록대에 일손 1명 투자', available: !reason, reason,
      text: workerReason ? workerReason : `${unassigned ? '실제 미배치 일손' : source.name} 1명을 옮기는 가정 · 다음 아침 식량 생산 ${tribeFoodStock(gains)} → ${changed}단위 · ${effect}. 홀짝 주기와 인원 반올림을 반영하며 실제 배치는 바꾸지 않습니다.` };
  });
  return { enabled, ended, day: current.day, tone: issues.length ? 'warning' : 'ready',
    summaryText: ended ? '종료된 문명의 마지막 정산 기록입니다.' : !enabled ? '정착 연구가 완료되면 남는 일손을 자동으로 배치할 수 있습니다.'
      : `현재 배치 · 다음 식량 생산 ${tribeFoodStock(gains)} / 공동 배식 ${need}단위${evening.meals.length ? ` · 저녁 추가 배식 ${evening.meals.length}명` : ''}${evening.fuelAdded ? ` · 연료 보충 +${evening.fuelAdded}` : ''}`,
    timingText: '현재 비축 → 오늘 저녁 관리 → 밤 생존·연료 소비 → 다음 아침 직업 생산·건설·연구 → 부족·가구 배식 순서입니다.',
    issues, rows, investments };
}

export function nightSurvivalRows(state) {
  if (isAnnualMode(state)) return [];
  const current = normalizeState(state);
  if (current.ended) return [];
  const prepared = settlementEveningPlan(current).state;
  return livingParty(prepared).map((member) => {
    const exposure = nightColdExposure(prepared, member);
    return {
      id: member.id,
      name: member.name,
      currentHp: Number(getActor(current, member.id).hp || 0),
      insulation: actorInsulation(prepared, member.id),
      warmth: exposure.warmth,
      ...nightSurvivalProjection(prepared, member, exposure),
    };
  });
}

function annualActionStamp(state) {
  return { runId: state.runId, day: state.day, ap: state.ap, updatedAt: state.updatedAt,
    completedYears: state.calendar?.completedYears ?? null };
}

function annualStampMatches(state, expected) {
  return Boolean(expected) && ['runId', 'day', 'ap', 'updatedAt', 'completedYears']
    .every(key => Object.hasOwn(expected, key) && expected[key] === annualActionStamp(state)[key]);
}

function annualStartRequirements(state) {
  return [
    { id: 'SETTLEMENT', kind: 'research', label: '정착 연구', done: Boolean(state.research?.completed?.SETTLEMENT) },
    { id: 'FOOD_STORAGE', kind: 'research', label: '식량 저장 연구', done: Boolean(state.research?.completed?.FOOD_STORAGE) },
    { id: 'shelter', kind: 'camp', label: '대피소 Lv.1', done: Number(state.camp?.shelterLevel || 0) >= 1 },
    { id: 'workforce', kind: 'tribe', label: '공동체 일손 1명', done: Number(state.tribe?.population || 0) >= 1 },
  ];
}

function annualStartReason(state, requirements = annualStartRequirements(state)) {
  return state.ended ? '종료된 문명입니다.'
    : !livingParty(state).length ? '문명을 운영할 활동 인물이 없습니다.'
      : requirements.some((row) => row.kind === 'research' && !row.done)
        ? '정착과 식량 저장 연구가 필요합니다.'
        : requirements.some((row) => !row.done) ? '거처와 공동체 일손이 필요합니다.' : '';
}

function prepareAnnualWorkforce(state, source, preview = false) {
  const advanced = { ...state, day: state.day + 1, calendar: advanceAnnualCalendar(state) };
  return autoAssignTribeWorkers(advanced, source, 0, preview);
}

function harvestYearOutcome(settled) {
  const receipt = settled.tribe.lastProduction;
  return { grain: receipt.gains.grain || 0, loss: receipt.harvestGrainLoss || 0,
    irrigationGrain: receipt.irrigationGrain || 0, foodStock: tribeFoodStock(settled.inventory), shortage: receipt.shortage,
    projectName: receipt.projectName, projectWork: receipt.projectWork, trade: receipt.tradeRoute || null };
}

function annualHarvestPlan(state, prepared, settled) {
  const failure = pendingAnnualHarvest(state);
  if (!failure) return null;
  const thisYear = failure.year === prepared.calendar.completedYears;
  const next = thisYear ? null : finishSettlementYear(state, settled, 'settlement', true);
  const failureSettlement = thisYear ? settled : !next.ended && livingParty(next).length
    ? settleTribeDay(prepareAnnualWorkforce(next, 'settlement', true), true) : null;
  return { year: failure.year, thisYear, pauseGrainTrade: failure.pauseGrainTrade,
    canChooseTrade: state.annualTradeRoute?.offerId === ANNUAL_GRAIN_TRADE_OFFER.id,
    outlook: failureSettlement ? harvestYearOutcome(failureSettlement) : null };
}

function annualPlan(state, lineage) {
  const prepared = prepareAnnualWorkforce(state, 'settlement', true);
  const settled = settleTribeDay(prepared, true);
  const census = prepared.calendar.lastCensus;
  const receipt = settled.tribe.lastProduction;
  const { assignments, gains: production, foodNeed, foodProvided, shortage } = receipt;
  const education = receipt.education;
  const irrigation = annualIrrigationActive(state)
    ? { grain: production.grain || 0, extraGrain: receipt.irrigationGrain || 0 } : null;
  return { census, assignments, production,
    irrigation, harvest: annualHarvestPlan(state, prepared, settled),
    productionText: formatGains(Object.entries(production)), foodNeed: census.foodNeed,
    foodStock: tribeFoodStock(state.inventory), producedFood: tribeFoodStock(production),
    provided: foodProvided, shortage, remainingFood: tribeFoodStock(settled.inventory),
    educationText: education?.reason || (education ? `공교육 +${education.appliedPoints}CP` : '설정한 공교육이 없습니다.'),
    investmentText: `건설대 ${assignments.builder || 0}명 · 기록대 ${assignments.scholar || 0}명. 사업 작업 +${receipt.projectWork} · 기록대 연구 +${receipt.researchPoints}RP.`,
    successionText: lineage.rows.filter(row => row.warning).length
      ? '활동 20년 이상인 인물이 있습니다. 후계 준비와 실제 인계를 확인하세요.' : '후계 준비·은퇴와 관찰 생애는 연간 기록을 따릅니다.',
    note: `현재 운영 방침으로 배식 ${foodProvided}/${foodNeed}단위를 전망합니다. 교역·사업 보상·가공도 정산 순서대로 반영합니다.` };
}

export function annualTradeRouteSummary(state) {
  const workforce = isAnnualMode(state) && !state.ended && state.projects?.completed?.[ANNUAL_TRADE_PROJECT_ID]
    ? autoAssignTribeWorkers(state, 'settlement', 1, true) : state;
  const projection = projectAnnualTradeRoute(workforce);
  const project = isAnnualMode(state) ? projectRowsForNormalizedState(state).find(row => row.selected && !row.completed) : null;
  const materials = project && !project.committed ? Object.entries(project.cost).map(([id, required]) => {
    const stock = Number(state.inventory?.[id] || 0);
    return { id, name: itemName(id), stock, required, missing: Math.max(0, required - stock) };
  }) : [];
  const suppliedMaterials = (cost, reward) => materials.flatMap(material => {
    const net = (reward[material.id] || 0) - (cost[material.id] || 0);
    const amount = Math.min(material.missing, net);
    return amount > 0 ? [{ id: material.id, name: material.name, amount }] : [];
  });
  const rivals = RIVAL_TRIBES.filter(row => state.diplomacy?.contacts?.[row.id]?.known).map(row => ({
    id: row.id, name: row.name, costText: formatRequires(row.tradeCost),
    rewardText: formatGains(Object.entries(row.tradeReward)), canPay: hasResources(state.inventory, row.tradeCost),
    supplies: suppliedMaterials(row.tradeCost, row.tradeReward),
  }));
  const grainRival = rivals.find(row => row.id === ANNUAL_GRAIN_TRADE_OFFER.rivalId);
  const grainOffer = projection.unlocked && !state.ended && grainRival ? {
    id: ANNUAL_GRAIN_TRADE_OFFER.id, rivalId: grainRival.id, rivalName: grainRival.name,
    costText: formatRequires(ANNUAL_GRAIN_TRADE_OFFER.cost),
    rewardText: formatGains(Object.entries(ANNUAL_GRAIN_TRADE_OFFER.reward)),
    supplies: suppliedMaterials(ANNUAL_GRAIN_TRADE_OFFER.cost, ANNUAL_GRAIN_TRADE_OFFER.reward),
    reserve: annualGrainTradeReserve(workforce),
  } : null;
  return { unlocked: projection.unlocked, configured: projection.configured,
    rivalId: state.annualTradeRoute?.rivalId || '', fromJobId: state.annualTradeRoute?.fromJobId || 'builder',
    offerId: projection.offer?.id || '', grainOffer,
    canOperate: projection.canOperate, reason: projection.reason,
    project: project ? { id: project.id, name: project.name, available: project.available, committed: project.committed,
      missingPrereqs: project.missingPrereqs, remainingWork: project.work - project.progress, materials } : null,
    rivals,
    jobs: ANNUAL_TRADE_JOBS.map(row => ({ ...row, workers: Number(workforce.tribe?.assignments?.[row.id] || 0) })),
    costText: projection.offer ? formatRequires(projection.offer.cost) : '',
    rewardText: projection.offer ? formatGains(Object.entries(projection.offer.reward)) : '',
    lastReceipt: state.tribe?.lastProduction?.tradeRoute || null,
    lastReceiptRivalName: RIVAL_TRIBES.find(row => row.id === state.tribe?.lastProduction?.tradeRoute?.rivalId)?.name || '',
    lastReceiptJobName: ANNUAL_TRADE_JOBS.find(row => row.id === state.tribe?.lastProduction?.tradeRoute?.fromJobId)?.name || '',
    lastReceiptCostText: formatRequires(state.tribe?.lastProduction?.tradeRoute?.spent || {}),
    lastReceiptRewardText: formatGains(Object.entries(state.tribe?.lastProduction?.tradeRoute?.received || {})) };
}

export function configureAnnualTradeRouteAction(state, { rivalId, fromJobId, offerId = '' } = {}) {
  if (state.ended || !isAnnualMode(state)) return state;
  if (rivalId === '') {
    if (!state.annualTradeRoute) return state;
    const next = { ...state }; delete next.annualTradeRoute;
    return addLog(next, '연간 교역로 운영을 해제했습니다.');
  }
  const offer = annualTradeOffer(RIVAL_TRIBES.find(row => row.id === rivalId), offerId);
  if (!projectAnnualTradeRoute(state).unlocked || !ANNUAL_TRADE_JOBS.some(row => row.id === fromJobId)
    || !offer || !state.diplomacy?.contacts?.[rivalId]?.known) return state;
  if (state.annualTradeRoute?.rivalId === rivalId && state.annualTradeRoute?.fromJobId === fromJobId
    && (state.annualTradeRoute.offerId || '') === offer.id) return state;
  const annualTradeRoute = { version: 1, rivalId, fromJobId, ...(offer.id ? { offerId: offer.id } : {}) };
  return addLog({ ...state, annualTradeRoute }, offer.id
    ? '연간 곡물 교역을 설정했습니다. 두 해치 배식분을 남길 수 있는 해에 교역합니다.'
    : '연간 교역로를 설정했습니다. 다음 1년 운영에서 실제 자재와 일손이 있을 때만 교역합니다.');
}

export function setAnnualHarvestTradePauseAction(state, pauseGrainTrade) {
  const failure = pendingAnnualHarvest(state);
  if (state.ended || !failure || typeof pauseGrainTrade !== 'boolean' || pauseGrainTrade === failure.pauseGrainTrade
    || state.annualTradeRoute?.offerId !== ANNUAL_GRAIN_TRADE_OFFER.id) return state;
  return addLog({ ...state, annualHarvestFailure: { ...failure, pauseGrainTrade } }, pauseGrainTrade
    ? `정착 ${failure.year}년 곡물 교역을 쉬고 식량을 비축합니다.`
    : `정착 ${failure.year}년에도 배식 안전 기준을 지키며 곡물 교역을 이어갑니다.`);
}

function withAnnualOutpost(state, regionId, fromJobId) {
  if (state.annualOutpost) return { ...state, annualOutpost: { ...state.annualOutpost, fromJobId } };
  return { ...state, inventory: spendResources(state.inventory, OUTPOST_CONSTRUCTION_COST), annualOutpost: {
    version: 1, regionId, fromJobId, builtYear: state.calendar.completedYears, paid: { ...OUTPOST_CONSTRUCTION_COST },
  } };
}

export function configureAnnualOutpostAction(state, request) {
  if (!request || state.ended || !livingParty(state).length || !isAnnualOutpostUnlocked(state)) return state;
  const { regionId, fromJobId } = request;
  const site = getOutpostSite(regionId);
  if (!site || state.exploration?.revealed?.[regionId] !== true) return state;
  const current = state.annualOutpost;
  if (current) {
    if (regionId !== current.regionId || fromJobId === current.fromJobId
      || (fromJobId !== '' && !isOutpostDonorJob(fromJobId))) return state;
    const job = OUTPOST_DONOR_JOBS.find(row => row.id === fromJobId);
    return addLog(withAnnualOutpost(state, regionId, fromJobId), job
      ? `${site.name} 거점에 다음 정산부터 ${job.name} 일손 1명을 배정했습니다.` : `${site.name} 거점 운영을 쉬기로 했습니다.`);
  }
  if (!isOutpostDonorJob(fromJobId) || !hasResources(state.inventory, OUTPOST_CONSTRUCTION_COST)) return state;
  const job = OUTPOST_DONOR_JOBS.find(row => row.id === fromJobId);
  return addLog(withAnnualOutpost(state, regionId, fromJobId),
    `${site.name} 지방 거점을 건설했습니다. ${formatRequires(OUTPOST_CONSTRUCTION_COST)} 투입 · 다음 정산부터 ${job.name} 일손 1명 배정.`);
}

function outpostYearProduction(state) {
  return settleTribeDay(prepareAnnualWorkforce(state, 'settlement', true), true).tribe.lastProduction;
}

export function annualOutpostSummary(state) {
  if (!isAnnualMode(state)) return null;
  const current = state.annualOutpost ?? null;
  const unlocked = isAnnualOutpostUnlocked(state);
  const cost = materialRequirementRows(state.inventory, OUTPOST_CONSTRUCTION_COST);
  const canPlan = unlocked && !state.ended && livingParty(state).length > 0
    && (current || cost.every(item => item.met));
  const baseline = canPlan ? outpostYearProduction(current ? withAnnualOutpost(state, current.regionId, '') : state) : null;
  const sites = OUTPOST_SITES.filter(site => !current || current.regionId === site.regionId).map(site => {
    const revealed = state.exploration?.revealed?.[site.regionId] === true;
    const operations = baseline && revealed ? OUTPOST_DONOR_JOBS.map(job => {
      const plan = outpostYearProduction(withAnnualOutpost(state, site.regionId, job.id));
      return { fromJobId: job.id, jobName: job.name, receipt: plan.outpost,
        receivedText: formatGains(Object.entries(plan.outpost.received)),
        previousWorkers: baseline.assignments[job.id], availableWorkers: plan.assignments[job.id],
        projectWork: [baseline.projectWork, plan.projectWork], researchPoints: [baseline.researchPoints, plan.researchPoints],
        educationPoints: [baseline.education?.appliedPoints || 0, plan.education?.appliedPoints || 0] };
    }) : [];
    return { regionId: site.regionId, name: site.name, stockText: formatGains(Object.entries(site.yield)), revealed, operations };
  });
  const receipt = state.tribe?.lastProduction?.outpost ?? null;
  return { current, unlocked, ended: state.ended, cost, costText: formatRequires(OUTPOST_CONSTRUCTION_COST),
    tradeFirst: Boolean(state.annualTradeRoute), sites, receipt,
    receiptJobName: OUTPOST_DONOR_JOBS.find(job => job.id === receipt?.fromJobId)?.name || '',
    receiptText: receipt ? formatGains(Object.entries(receipt.received)) : '' };
}

export function annualSettlementSummary(state) {
  const annualMode = isAnnualMode(state);
  const calendar = annualCalendarSummary(state);
  const startRequirements = annualMode ? [] : annualStartRequirements(state);
  const startReason = annualMode ? '이미 연간 운영 중입니다.' : annualStartReason(state, startRequirements);
  const advanceReason = !annualMode ? '먼저 연간 운영으로 전환해야 합니다.'
    : state.ended ? '종료된 문명입니다.' : !livingParty(state).length ? '문명을 운영할 활동 인물이 없습니다.'
      : !calendar.enabled || !Number.isSafeInteger(calendar.year) || !Number.isSafeInteger(state.day + 1) ? '연간 달력을 확인해야 합니다.' : '';
  const lineage = calendar.enabled ? lineageSummary(state) : null;
  return { ...calendar, mode: annualMode ? 'annual' : 'daily', annualMode,
    startRequirements,
    canStart: !startReason, startReason, canAdvance: !advanceReason, advanceReason,
    plan: !advanceReason ? annualPlan(state, lineage) : null, lastReceipt: calendar.receipt,
    workPolicy: TRIBE_WORK_POLICIES.find(policy => policy.id === (state.tribe?.workPolicy || 'balanced')),
    handovers: lineage ? annualHandoverRows(state, lineage) : [],
    timingText: `${state.annualTradeRoute ? '시작 비축과 일손 확인 → 가능한 연간 교역 및 일손 1명 전용 → ' : ''}${state.annualOutpost ? '지방 거점 일손 배정·자재 반입 → ' : ''}직업 생산 → 건설·전승 → 공교육 → 기록대 연구 → 전체 인구 배식 → 가공 → 시설 자동 연구·사회 제도 → 세대 인계 순서로 한 해를 정산합니다.` };
}

function annualOperationsSummary(state, summary = annualSettlementSummary(state)) {
  const { plan, lastReceipt, census } = summary;
  const issues = plan?.shortage > 0 ? [{ id: 'ration', tabId: 'tribe',
    text: `다음 연간 배식이 ${plan.shortage}단위 부족할 전망입니다. 1년 운영을 선택하면 사기와 성장 감소를 반영해 정산합니다.` }] : [];
  return { enabled: true, ended: state.ended, day: state.day, tone: issues.length ? 'warning' : 'ready',
    summaryText: plan ? `다음 한 해 생산 ${plan.producedFood} / 전체 인구 배식 ${plan.foodNeed}단위` : summary.advanceReason,
    timingText: summary.timingText, issues, investments: [],
    rows: [...(census ? [{ id: 'stock', title: '전체 공동체 비축', text: `작업자 ${census.workers}명 · 준비 후계 ${census.prepared}명 · 은퇴자 ${census.retired}명 · 활동 인물 ${census.active}명 · 식량 ${tribeFoodStock(state.inventory)}단위` }] : []),
      ...(plan ? [{ id: 'annual', title: '다음 한 해 전망', text: `${plan.productionText} · 배식 ${plan.provided}/${plan.foodNeed} · 부족 ${plan.shortage}단위` }] : []),
      { id: 'receipt', title: '최근 연간 정산', text: lastReceipt
        ? `${state.calendar.completedYears}년차 · ${formatGains(Object.entries(lastReceipt.gains || {}))} · 배식 ${lastReceipt.foodProvided}/${lastReceipt.foodNeed} · 부족 ${lastReceipt.shortage}` : '아직 연간 정산 기록이 없습니다.' }] };
}

export function startAnnualSettlementAction(state, expected, { observedLifetimeYears = 60 } = {}) {
  if (!annualStampMatches(state, expected) || state.calendar !== undefined || annualStartReason(state)
    || ![60, 80, null].includes(observedLifetimeYears)) return state;
  return addLog({ ...state, calendar: createAnnualCalendar(state, { observedLifetimeYears }) },
    '연간 공동체 운영으로 전환했습니다. 한 번의 운영은 한 해이며 기존 일일 기록과 인물의 신체 상태를 보존합니다.');
}

function annualWorkPolicyMetrics(settled) {
  const { gains, shortage, projectWork, researchPoints } = settled.tribe.lastProduction;
  return { foodProduction: tribeFoodStock(gains), foodStock: tribeFoodStock(settled.inventory),
    shortage, projectWork, researchPoints, gains: { ...gains } };
}

function finishSettlementYear(previous, settled, source, preview = false) {
  let next = settled;
  if (!preview) {
    const receipt = settled.tribe.lastProduction;
    const actual = annualWorkPolicyMetrics(settled);
    const balanced = receipt.workPolicy === 'balanced' ? actual : annualWorkPolicyMetrics(settleTribeDay(
      prepareAnnualWorkforce({ ...previous, tribe: { ...previous.tribe, workPolicy: 'balanced' } }, source, true), true));
    const policyComparison = { version: 1, foodProduction: actual.foodProduction, foodStock: actual.foodStock, balanced };
    next = { ...settled, tribe: { ...settled.tribe, lastProduction: { ...receipt, policyComparison } } };
  }
  next = autoCivicsForDay(autoResearchForDay(next));
  next = tickLineageYear(next);
  next = syncAnnualCalendarPeople({ ...next, ap: next.apMax });
  next = withNormalizedAcademicSelections(next);
  const trade = next.tribe.lastProduction.tradeRoute;
  if (trade?.offerId === ANNUAL_GRAIN_TRADE_OFFER.id && trade.status === 'applied') {
    const announced = announceAnnualHarvestFailure(next);
    if (announced !== next) next = preview ? announced
      : addLog(announced, `정착 ${announced.annualHarvestFailure.year}년 흉작 예고. 그 전에 한 해 동안 대응을 준비할 수 있습니다.`);
  }
  return preview ? next : addLog(next, `공동체 ${next.calendar.completedYears}년차 운영 완료. 실제 생산·건설·교육·연구·배식·가공과 세대 기록을 정산했습니다.`);
}

function canSettleAnnualYear(state, expected) {
  return isAnnualMode(state) && annualStampMatches(state, expected) && !state.ended && livingParty(state).length > 0;
}

export function runSettlementYearAction(state, expected, options = {}) {
  if (!canSettleAnnualYear(state, expected)) return state;
  const source = options.autoWorkforce ? 'auto' : 'settlement';
  return finishSettlementYear(state, settleTribeDay(prepareAnnualWorkforce(state, source)), source);
}

const PROJECT_TRADE_FORECAST_YEARS = 5;

function selectedTradeProject(state, rivalId) {
  if (!isAnnualMode(state) || state.ended || !isValidAnnualCalendar(state.calendar, state)
    || !projectAnnualTradeRoute(state).unlocked || !RIVAL_TRIBES.some(row => row.id === rivalId)
    || state.diplomacy?.contacts?.[rivalId]?.known !== true) return null;
  return projectRowsForNormalizedState(state).find(row => row.selected && row.available);
}

function forecastAnnualTradeProjects(state, projectId, choices, harvestYear) {
  const branches = choices.map(({ id, label, state: initial }) => ({ id, label,
    state: initial, startedYear: null, completedYear: null,
    researchPoints: 0, stoneReceived: 0, firstReceipt: null, harvest: null }));
  const preparationYears = harvestYear ? harvestYear - state.calendar.completedYears - 1 : 0;
  const limit = PROJECT_TRADE_FORECAST_YEARS + preparationYears;
  let years = 0;
  let stop = null;
  while (years < limit) {
    const year = state.calendar.completedYears + years + 1;
    if (!Number.isSafeInteger(year) || branches.some(branch => branch.state.ended || !livingParty(branch.state).length
      || !Number.isSafeInteger(branch.state.day + 1))) {
      stop = { kind: 'ended', year };
      break;
    }
    const settlements = branches.map(branch => settleTribeDay(prepareAnnualWorkforce(branch.state, 'settlement', true), true));
    if (year === harvestYear) branches.forEach((branch, index) => { branch.harvest = harvestYearOutcome(settlements[index]); });
    const shortages = settlements.flatMap((settled, index) => settled.tribe.lastProduction.shortage > 0
      ? [{ job: branches[index].label, amount: settled.tribe.lastProduction.shortage }] : []);
    if (shortages.length) {
      stop = { kind: 'food', year, shortages };
      break;
    }
    for (const [index, branch] of branches.entries()) {
      const settled = settlements[index];
      const receipt = settled.tribe.lastProduction;
      branch.firstReceipt ||= { tradeRoute: receipt.tradeRoute, builders: receipt.assignments.builder || 0,
        projectWork: receipt.projectWork, researchPoints: receipt.researchPoints };
      branch.researchPoints += receipt.researchPoints;
      branch.stoneReceived += receipt.tradeRoute?.received?.stone || 0;
      if (!branch.state.projects.resourceCommitted?.[projectId] && settled.projects.resourceCommitted?.[projectId]) branch.startedYear = year;
      if (settled.projects.completed?.[projectId]) branch.completedYear ??= year;
      branch.state = finishSettlementYear(branch.state, settled, 'settlement', true);
    }
    years++;
  }
  return { limit, years, stop, branches };
}

export function annualProjectTradeComparison(state, rivalId) {
  const project = selectedTradeProject(state, rivalId);
  if (!project) return null;
  const { branches, ...timeline } = forecastAnnualTradeProjects(state, project.id, ANNUAL_TRADE_JOBS.map(job => ({
    id: job.id, label: job.name, state: configureAnnualTradeRouteAction(state, { rivalId, fromJobId: job.id }),
  })));
  return { ...timeline, projectId: project.id, rivalId,
    options: branches.map(branch => ({ jobId: branch.id, jobName: branch.label,
      completedYear: branch.completedYear, researchPoints: branch.researchPoints, firstReceipt: branch.firstReceipt,
      progress: Number(branch.state.projects.progress?.[project.id] || 0),
      funding: branch.state.projects.tradeFunding?.[project.id] || null })) };
}

export function annualGrainTradeComparison(state, fromJobId) {
  const { id: offerId, rivalId } = ANNUAL_GRAIN_TRADE_OFFER;
  const job = ANNUAL_TRADE_JOBS.find(row => row.id === fromJobId);
  const project = job && selectedTradeProject(state, rivalId);
  if (!project) return null;
  const { branches, ...timeline } = forecastAnnualTradeProjects(state, project.id, [
    { id: 'reserve', label: '비축 유지', state: configureAnnualTradeRouteAction(state, { rivalId: '' }) },
    { id: 'grain', label: `곡물 교역 · ${job.name}`, state: configureAnnualTradeRouteAction(state, { rivalId, fromJobId, offerId }) },
  ]);
  return { ...timeline, kind: 'grain', projectId: project.id, projectName: project.name, alreadyStarted: project.committed,
    rivalId, fromJobId,
    options: branches.map(branch => ({ id: branch.id, label: branch.label,
      foodStock: tribeFoodStock(branch.state.inventory), stoneReceived: branch.stoneReceived,
      startedYear: branch.startedYear, completedYear: branch.completedYear,
      progress: Number(branch.state.projects.progress?.[project.id] || 0),
      firstTrade: branch.firstReceipt?.tradeRoute || null })) };
}

export function annualHarvestResponseComparison(state) {
  const failure = pendingAnnualHarvest(state);
  if (!failure || state.ended || !isValidAnnualCalendar(state.calendar, state)
    || state.annualTradeRoute?.offerId !== ANNUAL_GRAIN_TRADE_OFFER.id) return null;
  const project = selectedTradeProject(state, ANNUAL_GRAIN_TRADE_OFFER.rivalId);
  const { branches, ...timeline } = forecastAnnualTradeProjects(state, project?.id, [
    { id: 'pause', label: '흉작 해 교역 쉬기', state: setAnnualHarvestTradePauseAction(state, true) },
    { id: 'trade', label: '곡물 교역 계속', state: setAnnualHarvestTradePauseAction(state, false) },
  ], failure.year);
  return { ...timeline, year: failure.year, projectName: project?.name || '', alreadyStarted: Boolean(project?.committed),
    options: branches.map(branch => ({ id: branch.id, label: branch.label, harvest: branch.harvest,
      startedYear: branch.startedYear, completedYear: branch.completedYear })) };
}

function annualHandoverRows(state, lineage) {
  const members = new Map(lineage.rows.map(row => [row.actorId, row]));
  const handovers = lineage.rows.flatMap(row => {
    const heir = members.get(row.successorId);
    if (!heir || heir.enteredDay <= state.calendar.startedDay) return [];
    return [{ actorId: row.actorId, name: row.name, successorName: heir.name,
      year: heir.enteredDay - state.calendar.startedDay }];
  });
  const recentYear = Math.max(0, ...handovers.map(row => row.year));
  return handovers.filter(row => row.year === recentYear);
}

export const ANNUAL_OPERATION_LIMIT = 5;

export function runSettlementYearsAction(state, expected) {
  const records = [];
  if (!canSettleAnnualYear(state, expected)) return { state, records, stops: [] };
  let current = state;
  let lineage = lineageSummary(current);
  for (let step = 0; step < ANNUAL_OPERATION_LIMIT; step++) {
    const year = current.calendar.completedYears + 1;
    if (isAnnualHarvestFailureYear(current, year)) return { state: current, records, stops: [{ kind: 'harvest', year }] };
    const due = lineage.rows.filter(row => row.warning && !row.successorId
      && row.annual.serviceYears === ANNUAL_SUCCESSION_PREPARATION_YEARS);
    if (due.length) return { state: current, records, stops: [{ kind: 'succession', year: year - 1, people: due }] };
    const settled = settleTribeDay(prepareAnnualWorkforce(current, 'settlement'));
    const { foodNeed, foodProvided, shortage } = settled.tribe.lastProduction;
    // Keep the current year intact if the actual economy would leave a ration unpaid.
    if (shortage > 0) return { state: current, records, stops: [{ kind: 'food', year, foodNeed, foodProvided, shortage }] };
    const next = finishSettlementYear(current, settled, 'settlement');
    records.push({ year, receipt: next.tribe.lastProduction });
    const stops = [];
    if (!current.annualHarvestFailure && next.annualHarvestFailure) stops.push({ kind: 'harvest-warning', year: next.annualHarvestFailure.year });
    const projects = TRIBE_PROJECTS.filter(project => next.projects?.completed?.[project.id] && !current.projects?.completed?.[project.id]);
    if (projects.length) stops.push({ kind: 'project', year, projects: projects.map(({ id, name }) => ({ id, name })) });
    const nextLineage = lineageSummary(next);
    const previouslyReady = new Set(lineage.rows.filter(row => row.canPrepare).map(row => row.actorId));
    const ready = nextLineage.rows.filter(row => row.warning && !row.successorId
      && (row.annual.serviceYears === ANNUAL_SUCCESSION_PREPARATION_YEARS || (row.canPrepare && !previouslyReady.has(row.actorId))));
    if (ready.length) stops.push({ kind: 'succession', year, people: ready });
    const handovers = annualHandoverRows(next, nextLineage).filter(row => row.year === year);
    if (handovers.length) stops.push({ kind: 'handover', year, people: handovers });
    if (next.ended) stops.push({ kind: 'ended', year });
    if (stops.length) return { state: next, records, stops };
    current = next;
    lineage = nextLineage;
  }
  return { state: current, records, stops: [{ kind: 'limit', year: current.calendar.completedYears }] };
}

// Advance the existing settlement boundary without inventing personal actions.
export function settlementDayStatus(state) {
  const reason = state.ended ? '종료된 런입니다.'
    : !livingParty(state).length ? '운영을 이어갈 생존 대원이 없습니다.'
      : !state.research?.completed?.SETTLEMENT || !state.research?.completed?.FOOD_STORAGE
        ? '정착과 식량 저장 연구가 필요합니다.'
        : Number(state.camp?.shelterLevel || 0) < 1 || Number(state.tribe?.population || 0) < 1
          || Number(state.tribe?.morale || 0) <= 0 ? '거처와 활동 가능한 공동체가 필요합니다.'
          : !Number.isFinite(state.ap) || state.ap <= 0 ? '포기할 개인 행동력이 없습니다.' : '';
  return { enabled: !reason, reason };
}

export function runSettlementDayAction(state, expected, options = {}) {
  if (isAnnualMode(state)) return runSettlementYearAction(state, expected, options);
  if (!expected || expected.runId !== state.runId || expected.day !== state.day
    || expected.ap !== state.ap || expected.updatedAt !== state.updatedAt
    || !settlementDayStatus(state).enabled) return state;
  const current = state;
  return advanceDay(addLog({ ...current, ap: 0 },
    `정착 운영으로 하루 진행: 남은 개인 AP ${current.ap} 포기. 개인 행동 없이 실제 비축으로 밤을 정산합니다.`), options);
}

export function advanceDay(state, options = {}) {
  if (isAnnualMode(state)) return runSettlementYearAction(state, annualActionStamp(state), options);
  if (state.ended) return state;
  state = { ...state, founderHistory: normalizeFounderHistory(state.founderHistory, state),
    lineage: normalizeLineage(state.lineage, state) };
  // Party meals, crafting and discoveries can change the shared stock after
  // the morning plan. Re-plan automatic workers and allocate unassigned
  // settlers after SETTLEMENT, while preserving every explicitly manual job.
  const settlementWorkforce = Boolean(state.research?.completed?.SETTLEMENT);
  const assignWorkforce = !state.ended && (options.autoWorkforce || settlementWorkforce);
  const current = assignWorkforce
    ? autoAssignTribeWorkers(state, options.autoWorkforce ? 'auto' : 'settlement')
    : state;
  return settleNextDay(current, options);
}

function settleNextDay(state, options) {
  const evening = settlementEveningPlan(state);
  state = evening.state;
  const preset = difficultyPreset(state);
  const weather = rollWeather(state.day + 1, options.rng || Math.random);
  const fireActive = campFireActive(state);
  const fuelSaverNight = hasTechPassive(state, 'CAMP_FUEL_SAVER') && Number(state.day || 1) % 2 === 1;
  const fuelUsed = fireActive && !fuelSaverNight ? 1 : 0;
  const nightDeaths = [];
  const party = state.party.map((member) => {
    const projection = nightSurvivalProjection(state, member);
    const { hp, hunger, bodyTemp } = projection;
    const hpBefore = Number(member.hp || 0);
    const deathRecord = hpBefore > 0 && hp <= 0 ? {
      day: Number(state.day || 1),
      source: 'night',
      hpBefore,
      damage: projection.damage,
      coldDamage: projection.coldDamage,
      hungerDamage: projection.hungerDamage,
      hypothermiaDamage: projection.hypothermiaDamage,
      reason: nightDeathReason(projection),
    } : null;
    if (deathRecord) nightDeaths.push({ id: member.id, name: member.name || member.id, hpBefore, record: deathRecord });
    const shelterRecovery = (34 + Number(state.camp.shelterLevel || 0) * 8) * preset.staminaRecoveryMultiplier;
    return {
      ...member,
      ...(deathRecord ? { deathRecord } : {}),
      stamina: clamp(Number(member.stamina || 0) + shelterRecovery, 0, 100),
      hunger,
      bodyTemp,
      hp,
    };
  });
  const ended = party.every((member) => Number(member.hp || 0) <= 0);
  let next = {
    ...state,
    day: state.day + 1,
    ap: state.apMax,
    weather,
    party,
    camp: { ...state.camp, fuel: Math.max(0, Number(state.camp.fuel || 0) - fuelUsed) },
    exploration: {
      ...state.exploration,
      seasonPlanCharges: Math.max(0, seasonPlanCharges(state) - (seasonPlanCharges(state) > 0 ? 1 : 0)),
    },
    ended,
  };
  for (const death of nightDeaths) next = recordFounderDeath(next, death.id, death.record);
  next = observeLineageDeaths(next);
  next = tickLineageDay(next);
  const tempNote = `평균 체온 ${averageBodyTemp(next).toFixed(1)}도`;
  const note = next.ended
    ? '파티가 더 이상 움직일 수 없습니다. 런을 종료하고 기록을 남기세요.'
    : `새로운 날입니다. 날씨: ${weather.name}, ${weather.temp}도 · ${tempNote}`;
  let logged = addLog(next, fuelUsed ? `${note} 모닥불 연료를 1 소비했습니다.` : note);
  if (evening.meals.length || evening.woodSpent) {
    const meals = evening.meals.map((row) => `${row.name} ${row.items.map(itemName).join('·')}`).join(', ');
    logged = addLog(logged, `정착지 저녁 관리: ${meals ? `배식 ${meals}` : '추가 배식 없음'}${evening.woodSpent ? ` · 나무 ${evening.woodSpent} 소비, 연료 +${evening.fuelAdded}` : ''}. 실제 비축분 사용 · AP 소모 없음.`);
  }
  if (Number(state.camp.fireLevel || 0) > 0 && !fireActive) {
    logged = addLog(logged, '모닥불 연료가 없어 모닥불 보온 없이 밤을 보냈습니다. 대피소와 보온 장비만 추위를 막았습니다.');
  }
  if (seasonPlanCharges(state) > 0) {
    logged = addLog(logged, `계절 대비 계획 적용. 야영 추위 피해 ${Math.round((1 - SEASON_PLAN_WEATHER_MULTIPLIER) * 100)}% 감소 · 남은 대비 ${seasonPlanCharges(state) - 1}/${SEASON_PLAN_MAX_CHARGES}.`);
  }
  for (const death of nightDeaths) {
    const causes = [
      death.record.hypothermiaDamage > 0 ? `저체온 ${death.record.hypothermiaDamage}` : '',
      death.record.hungerDamage > 0 ? `허기 ${death.record.hungerDamage}` : '',
      death.record.coldDamage > 0 ? `추위 ${death.record.coldDamage}` : '',
    ].filter(Boolean).join(' · ');
    logged = addLog(logged, `사망: ${death.name} HP ${death.hpBefore}→0 · 원인 ${causes}.`);
  }
  const previousSeason = seasonForDay(state.day);
  const currentSeason = seasonForDay(next.day);
  if (previousSeason.id !== currentSeason.id) {
    logged = addLog(logged, `계절 전환: ${currentSeason.name}. ${currentSeason.note}`);
  }
  logged = settleTribeDay(logged);
  return withNormalizedAcademicSelections(recordResearchEvent(
    autoCivicsForDay(autoResearchForDay(logged)),
    { kind: 'day', weatherId: weather.id, fireKept: fireActive },
  ));
}

export function selectTechAction(state, techId) {
  const current = normalizeState(state);
  const researchStatus = researchSystemStatus(current);
  if (!researchStatus.unlocked) return addLog(current, researchStatus.reason);
  const tech = getTechnology(techId);
  if (!tech) return current;
  if (current.research.completed[tech.id]) return addLog(current, `${topicParticle(tech.name)} 이미 완료된 연구입니다.`);
  if (!prereqsMet(current.research, tech)) return addLog(current, missingPrereqMessage(current.research, tech));
  return addLog({
    ...current,
    research: { ...current.research, selectedTechId: tech.id },
  }, `연구 목표를 ${directionParticle(tech.name)} 변경했습니다.`);
}

export function monumentLegacySummary(state) {
  if (!isAnnualMode(state) || !state.projects?.completed?.[STONE_MONUMENT_PROJECT_ID]) return null;
  const entry = state.monumentLegacy;
  const founders = state.founderHistory?.foundersKnown ? state.founderHistory.members.filter(member => member.isFounder) : [];
  const successors = state.party.filter(actor => activeMonumentSuccessor(state, actor.id))
    .map(actor => ({ id: actor.id, name: actor.name }));
  const deedDate = day => day > state.calendar.startedDay ? `정착 ${day - state.calendar.startedDay}년` : `${day}일차`;
  const evidence = entry ? monumentEvidence(entry.deed) : null;
  const researchStatus = researchSystemStatus(state);
  const projects = projectRowsForNormalizedState(state);
  const targetProject = evidence?.kind === 'project' ? projects.find(row => row.id === entry.targetId) : null;
  const targetTech = evidence?.kind === 'research' ? getTechnology(entry.targetId) : null;
  const assignee = entry ? successors.find(person => person.id === entry.successorId) : null;
  const done = Boolean(entry && entry.completedYear !== null);
  const canRetask = Boolean(targetTech && !done && entry.directResearchPoints === 0
    && (state.research.completed?.[targetTech.id] || !assignee));
  const canAssign = !state.ended && (!entry || canRetask);
  const deeds = !entry ? founders.flatMap(founder => founder.recentDeeds.flatMap((deed, index) => {
    const option = monumentEvidence(deed);
    return option ? [{ ...option, id: JSON.stringify([founder.actorId, index, deed.day, deed.kind, deed.target]),
      founderId: founder.actorId, founderName: founder.name, date: deedDate(deed.day), deed }] : [];
  })) : [];
  const projectTargets = canAssign && !entry ? projects.filter(row => row.available).map(row => ({
    id: row.id, label: row.name, detail: row.committed ? `자재 투입 완료 · ${row.progress}/${row.work} 작업` : `착수 자재 ${row.costText}`,
  })) : [];
  const researchTargets = canAssign && researchStatus.actionUnlocked ? TECHNOLOGY_TREE
    .filter(tech => !state.research.completed?.[tech.id] && prereqsMet(state.research, tech))
    .map(tech => ({ id: tech.id, label: tech.name, detail: `${state.research.progress?.[tech.id] || 0}/${tech.cost} RP` })) : [];
  const techDone = Boolean(targetTech && state.research.completed?.[targetTech.id]);
  const record = entry ? {
    ...entry, kind: evidence?.kind, deedLabel: evidence?.label, deedDate: deedDate(entry.deed.day),
    founderName: founders.find(founder => founder.actorId === entry.founderId)?.name,
    successorName: assignee?.name || state.founderHistory.members.find(member => member.actorId === entry.successorId)?.name,
    targetName: targetProject?.name || targetTech?.name, targetSelected: Boolean(targetProject?.selected),
    materialPaid: Boolean(targetProject?.committed), targetDone: Boolean(targetProject?.completed || techDone),
    progress: targetProject?.progress ?? Number(state.research.progress?.[entry.targetId] || 0),
    total: targetProject?.work ?? targetTech?.cost,
    canStudy: !state.ended && !done && Boolean(targetTech && !techDone && assignee
      && state.ap > 0 && researchStatus.actionUnlocked && prereqsMet(state.research, targetTech)),
  } : null;
  return { deeds, successors, targets: { project: projectTargets, research: researchTargets },
    record, canAssign, canRetask, ended: state.ended };
}

export function assignMonumentLegacyAction(state, request) {
  if (!request || typeof request !== 'object') return state;
  const summary = monumentLegacySummary(state);
  if (!summary?.canAssign || !summary.successors.some(row => row.id === request.successorId)) return state;
  const prior = state.monumentLegacy;
  const selected = prior ? { ...monumentEvidence(prior.deed), founderId: prior.founderId, deed: prior.deed }
    : summary.deeds.find(row => row.id === request.deedId);
  if (!selected || !summary.targets[selected.kind]?.some(row => row.id === request.targetId)) return state;
  const { founderId, deed } = selected;
  const { targetId, successorId } = request;
  const next = selected.kind === 'project' ? selectProjectAction(state, targetId) : selectTechAction(state, targetId);
  const monumentLegacy = {
    version: 1, founderId, deed: { ...deed, gains: deed.gains.map(row => [...row]) }, successorId,
    assignedYear: state.calendar.completedYears, targetId, directResearchPoints: 0, completedYear: null,
  };
  return addLog({ ...next, monumentLegacy }, prior ? '기념물의 연구 과제 담당과 목표를 다시 지정했습니다.'
    : '석조 기념물에 시조의 업적을 새기고 후계자에게 전승 과제를 맡겼습니다.');
}

export function runMonumentResearchAction(state, options = {}) {
  const record = monumentLegacySummary(state)?.record;
  if (!record?.canStudy) return state;
  const ready = state.research.selectedTechId === record.targetId ? state : selectTechAction(state, record.targetId);
  return runResearchAction(ready, record.successorId, options);
}

export function researchActionEstimate(state, actorId) {
  const current = normalizeState(state);
  const researchStatus = researchSystemStatus(current);
  const actor = getActor(current, actorId);
  const archiveStudy = Number(current.camp.scribeDeskLevel || 0)
    + Number(current.camp.libraryShelfLevel || 0)
    + bookResearchBonus(current);
  return {
    unlocked: researchStatus.actionUnlocked,
    lockedReason: researchStatus.actionReason,
    points: 3
      + Math.floor(Number(actor?.stats?.craft || 5) / 3)
      + Number(current.camp.workbenchLevel || 0)
      + archiveStudy
      + (hasTechPassive(current, 'STATE_RESEARCH_UP') ? 1 : 0),
    staminaCost: isAnnualMode(current) ? 0 : Math.max(5, 14 - Number(current.camp.workbenchLevel || 0) * 2 - Number(current.camp.scribeDeskLevel || 0)),
  };
}

export function runResearchAction(state, actorId, options = {}) {
  const current = normalizeState(state);
  if (current.ended || Number(current.ap || 0) <= 0) return addLog(current, '연구할 행동력이 부족합니다.');
  const actor = livingActorForAction(current, actorId);
  if (!actor) return addLog(current, '살아 있는 대원을 선택해야 연구를 진행할 수 있습니다.');
  const researchStatus = researchSystemStatus(current);
  if (!researchStatus.unlocked) return addLog(current, researchStatus.reason);
  if (!researchStatus.actionUnlocked) return addLog(current, researchStatus.actionReason);
  const techId = current.research.selectedTechId || nextAvailableTech(current.research)?.id;
  const tech = getTechnology(techId);
  if (!tech) return addLog(current, '연구 가능한 기술이 없습니다.');
  if (current.research.completed[tech.id]) return addLog(current, `${topicParticle(tech.name)} 이미 완료된 연구입니다.`);
  if (!prereqsMet(current.research, tech)) return addLog(current, missingPrereqMessage(current.research, tech));
  const { points, staminaCost } = researchActionEstimate(current, actorId);
  let researched = addResearchProgress(current, tech.id, points, `${actor.name} 연구`, { contributorId: actorId });
  const notesCanImproveResult = shopPerkHas(current, GAMEPLAY_PERK_CODES.RESEARCH_NOTES)
    && Number(current.shopPerks?.uses?.researchNotes || 0) < SHOP_PERK_USE_LIMITS.researchNotes
    && !researched.research.completed?.[tech.id]
    && Number(researched.research.progress?.[tech.id] || 0) < tech.cost;
  if (notesCanImproveResult) {
    researched = spendShopPerkUse(researched, 'researchNotes');
    researched = addResearchProgress(researched, tech.id, 1, '연구 기록법');
  }
  const remainingNeed = Math.max(0, tech.cost - Number(current.research.progress?.[tech.id] || 0));
  const baseContribution = Math.max(0, Number(researched.research.progress?.[tech.id] || 0) - Number(current.research.progress?.[tech.id] || 0));
  const ancestralBonus = ancestralStudyBonus(current, baseContribution, remainingNeed);
  if (ancestralBonus > 0) {
    researched = consumeAncestralFavor(addResearchProgress(researched, tech.id, ancestralBonus, '선조의 연구 전승'), 'study', { attempted: true });
  }
  researched = recordFounderDeed(researched, { actorId, kind: 'research_contribution', success: true, target: tech.id });
  const withDialogue = addDialogueLog(researched, actorId, 'research', 'success', options.rng || Math.random);
  return afterAction(withDialogue, actorId, staminaCost, 2, options);
}

export function selectCivicAction(state, civicId) {
  const current = normalizeState(state);
  const systemStatus = civicsSystemStatus(current);
  if (!systemStatus.unlocked) return addLog(current, systemStatus.reason);
  const civic = getCivic(civicId);
  if (!civic) return current;
  if (current.civics.completed?.[civic.id]) return addLog(current, `${topicParticle(civic.name)} 이미 확립된 사회 제도입니다.`);
  if (!prereqsMet(current.research, civic)) {
    const missing = missingPrereqNames(current.research, civic);
    return addLog(current, `${civic.name} 제도는 아직 잠겨 있습니다. 필요한 선행 발전: ${missing.join(', ') || '없음'}.`);
  }
  return addLog({
    ...current,
    civics: { ...current.civics, selectedCivicId: civic.id },
  }, `사회 제도 목표를 ${directionParticle(civic.name)} 변경했습니다.`);
}

export function civicActionEstimate(state, actorId) {
  const current = normalizeState(state);
  const systemStatus = civicsSystemStatus(current);
  const actor = getActor(current, actorId);
  const morale = Number(normalizeTribeState(current.tribe).morale || 0);
  return {
    unlocked: systemStatus.actionUnlocked,
    lockedReason: systemStatus.actionReason,
    points: 3
      + Math.floor(Number(actor?.stats?.craft || 5) / 4)
      + Number(current.camp.archiveRoomLevel || 0)
      + Number(current.camp.scribeDeskLevel || 0)
      + (morale >= 60 ? 1 : 0)
      + (hasCompletedProject(current, 'council-fire') ? 1 : 0),
    staminaCost: isAnnualMode(current) ? 0 : Math.max(5, 12 - Number(current.camp.shelterLevel || 0) - Number(current.camp.scribeDeskLevel || 0)),
  };
}

export function runCivicAction(state, actorId, options = {}) {
  const current = normalizeState(state);
  if (current.ended || Number(current.ap || 0) <= 0) return addLog(current, '부족 회의를 열 행동력이 부족합니다.');
  const actor = livingActorForAction(current, actorId);
  if (!actor) return addLog(current, '살아 있는 대원을 선택해야 부족 회의를 진행할 수 있습니다.');
  const systemStatus = civicsSystemStatus(current);
  if (!systemStatus.unlocked) return addLog(current, systemStatus.reason);
  if (!systemStatus.actionUnlocked) return addLog(current, systemStatus.actionReason);
  const civic = activeCivicForState(current);
  if (!civic) return addLog(current, '추진 가능한 사회 제도가 없습니다.');
  if (!prereqsMet(current.research, civic)) {
    const missing = missingPrereqNames(current.research, civic);
    return addLog(current, `${civic.name} 제도의 선행 발전이 필요합니다: ${missing.join(', ') || '없음'}.`);
  }
  const { points, staminaCost } = civicActionEstimate(current, actorId);
  let advanced = addCivicProgress(current, civic.id, points, `${actor.name} 부족 회의`);
  const remainingNeed = Math.max(0, civic.cost - Number(current.civics.progress?.[civic.id] || 0));
  const baseContribution = Math.max(0, Number(advanced.civics.progress?.[civic.id] || 0) - Number(current.civics.progress?.[civic.id] || 0));
  const ancestralBonus = ancestralStudyBonus(current, baseContribution, remainingNeed);
  if (ancestralBonus > 0) {
    advanced = consumeAncestralFavor(addCivicProgress(advanced, civic.id, ancestralBonus, '선조의 제도 전승'), 'study', { attempted: true });
  }
  advanced = recordFounderDeed(advanced, { actorId, kind: 'civic_contribution', success: true, target: civic.id });
  const withDialogue = addDialogueLog(advanced, actorId, 'research', 'success', options.rng || Math.random);
  return afterAction(withDialogue, actorId, staminaCost, 2, options);
}

export function buyPerkAction(state, perkId) {
  const current = normalizeState(state);
  const perk = PERK_DEFS.find((item) => item.id === perkId);
  if (!perk) return current;
  const level = perkLevel(current.meta, perk.id);
  if (level >= perk.maxLevel) return addLog(current, '이미 최대 레벨인 특전입니다.');
  if (Number(current.meta.perkPoints || 0) < perk.cost) return addLog(current, '특전 포인트가 부족합니다.');
  return addLog({
    ...current,
    meta: {
      ...current.meta,
      perkPoints: Number(current.meta.perkPoints || 0) - perk.cost,
      ownedPerks: { ...current.meta.ownedPerks, [perk.id]: level + 1 },
    },
  }, `${perk.name} 특전을 구매했습니다. 다음 탐험부터 적용됩니다.`);
}

const DEVELOPER_RUN_SETTLEMENT_NOTE = '개발자 보정을 사용한 런이라 특전과 누적 점수에 반영하지 않았습니다.';

export function settleRunAction(state) {
  const current = normalizeState(state);
  if (current.meta.lastSettledRunId === current.runId) return addLog(current, '이미 정산한 런입니다.');
  const score = scoreState(current);
  const adjusted = current.devTools.used;
  const award = adjusted ? 0 : Math.max(1, Math.floor(score / 850));
  return addLog({
    ...current,
    ended: true,
    meta: {
      ...current.meta,
      perkPoints: Number(current.meta.perkPoints || 0) + award,
      lifetimeScore: Number(current.meta.lifetimeScore || 0) + (adjusted ? 0 : score),
      runsCompleted: Number(current.meta.runsCompleted || 0) + 1,
      lastAward: award,
      lastSettledRunId: current.runId,
    },
  }, adjusted
    ? `런 정산 완료. 점수 ${score.toLocaleString('ko-KR')} / ${DEVELOPER_RUN_SETTLEMENT_NOTE}`
    : `런 정산 완료. 점수 ${score.toLocaleString('ko-KR')} / 특전 +${award}`);
}

export function completeArchiveAction(state) {
  const current = normalizeState(state);
  if (current.victory) return addLog(current, '이미 아카이브를 완성한 런입니다.');
  const victory = archiveVictorySummary(current);
  if (!victory.canComplete) {
    const pending = victory.rows.filter((row) => !row.done).map((row) => row.label).join(', ');
    return addLog(current, `아카이브 완성 조건이 부족합니다. 남은 목표: ${pending || '없음'}.`);
  }
  const nextForScore = { ...current, victory: true };
  const score = scoreState(nextForScore);
  const adjusted = current.devTools.used;
  const award = adjusted ? 0 : Math.max(3, Math.floor(score / 700));
  return addLog({
    ...nextForScore,
    ended: true,
    meta: {
      ...current.meta,
      perkPoints: Number(current.meta.perkPoints || 0) + award,
      lifetimeScore: Number(current.meta.lifetimeScore || 0) + (adjusted ? 0 : score),
      runsCompleted: Number(current.meta.runsCompleted || 0) + 1,
      lastAward: award,
      lastSettledRunId: current.runId,
    },
  }, adjusted
    ? `아카이브 완성. 점수 ${score.toLocaleString('ko-KR')} / ${DEVELOPER_RUN_SETTLEMENT_NOTE}`
    : `아카이브 완성. 점수 ${score.toLocaleString('ko-KR')} / 특전 +${award}`);
}

export function startNewRunFromMeta(state, options = {}) {
  const current = normalizeState(state);
  // A new run keeps the developer's slider values for convenience but starts with
  // the tools off and a clean record flag.
  return createNewState({
    ...options,
    meta: current.meta,
    devTools: { ...current.devTools, enabled: false, used: false },
  });
}

// Which advancements list a given id as a prerequisite, in tree order.
function followersIn(tree) {
  const index = new Map();
  for (const candidate of tree) {
    for (const prereqId of new Set(candidate.prereqs || [])) {
      if (!index.has(prereqId)) index.set(prereqId, []);
      index.get(prereqId).push(candidate);
    }
  }
  return index;
}
const TECHNOLOGY_FOLLOWER_ROWS = followersIn(TECHNOLOGY_TREE);
const TECHNOLOGY_FOLLOWERS = new Map([...TECHNOLOGY_FOLLOWER_ROWS].map(([id, rows]) => [id, rows.map((row) => row.id)]));
const CIVIC_FOLLOWERS_OF = followersIn(CIVIC_TREE);

export function techRows(state) {
  const current = normalizeState(state);
  const systemStatus = researchSystemStatus(current);
  const normalized = { research: normalizeResearch(current.research) };
  return TECHNOLOGY_TREE.map((tech) => {
    const progress = Math.min(tech.cost, Number(current.research.progress?.[tech.id] || 0));
    const completed = Boolean(current.research.completed?.[tech.id]);
    const available = systemStatus.unlocked && !completed && prereqsMet(current.research, tech);
    const eurekaStatus = eurekaStatusForTech(current, tech, normalized);
    const nextTechIds = TECHNOLOGY_FOLLOWERS.get(tech.id) || [];
    const nextCrossTrackRows = (CIVIC_FOLLOWERS_OF.get(tech.id) || [])
      .map((candidate) => ({
        id: candidate.id,
        name: candidate.name,
        completed: Boolean(current.research.completed?.[candidate.id]),
        track: 'civics',
      }));
    return {
      ...tech,
      progress,
      completed,
      available,
      selected: current.research.selectedTechId === tech.id,
      eurekaDone: Boolean(current.research.eureka?.[tech.id]),
      eurekaStatus,
      nextTechIds,
      nextCrossTrackRows,
      prereqRows: (tech.prereqs || []).map((techId) => ({
        id: techId,
        name: getTech(techId)?.name || techId,
        completed: Boolean(current.research.completed?.[techId]),
      })),
      missingPrereqs: missingPrereqNames(current.research, tech),
      progressPct: Math.round((progress / tech.cost) * 100),
    };
  }).sort((a, b) => (
    Number(a.tier || 1) - Number(b.tier || 1)
      || String(a.tags?.[0] || '').localeCompare(String(b.tags?.[0] || ''))
      || a.name.localeCompare(b.name, 'ko-KR')
  ));
}

export function civicRows(state) {
  const current = normalizeState(state);
  const systemStatus = civicsSystemStatus(current);
  const civics = normalizeCivics(current.civics, current.research);
  const inspirationResearch = normalizeResearch(current.research);
  const normalized = { research: inspirationResearch, civics: normalizeCivics(current.civics, inspirationResearch) };
  return CIVIC_TREE.map((civic) => {
    const progress = Math.min(civic.cost, Number(civics.progress?.[civic.id] || 0));
    const completed = Boolean(civics.completed?.[civic.id]);
    const available = systemStatus.unlocked && !completed && prereqsMet(current.research, civic);
    const inspirationStatus = civicInspirationStatus(current, civic, normalized);
    const nextTechIds = (CIVIC_FOLLOWERS_OF.get(civic.id) || []).map((candidate) => candidate.id);
    const nextCrossTrackRows = (TECHNOLOGY_FOLLOWER_ROWS.get(civic.id) || [])
      .map((candidate) => ({
        id: candidate.id,
        name: candidate.name,
        completed: Boolean(current.research.completed?.[candidate.id]),
        track: 'technology',
      }));
    return {
      ...civic,
      progress,
      completed,
      available,
      selected: civics.selectedCivicId === civic.id,
      inspirationDone: Boolean(civics.inspiration?.[civic.id]),
      inspirationStatus,
      nextTechIds,
      nextCrossTrackRows,
      prereqRows: (civic.prereqs || []).map((techId) => ({
        id: techId,
        name: getTech(techId)?.name || techId,
        completed: Boolean(current.research.completed?.[techId]),
      })),
      missingPrereqs: missingPrereqNames(current.research, civic),
      progressPct: Math.round((progress / civic.cost) * 100),
    };
  }).sort((a, b) => (
    Number(a.tier || 1) - Number(b.tier || 1)
      || String(a.tags?.[0] || '').localeCompare(String(b.tags?.[0] || ''))
      || a.name.localeCompare(b.name, 'ko-KR')
  ));
}

export function researchInspirationRows(state) {
  const current = normalizeState(state);
  const normalized = { research: normalizeResearch(current.research) };
  return TECHNOLOGY_TREE
    .flatMap((tech) => ['eureka'].flatMap((kind) => {
      const trigger = tech[kind];
      if (!trigger) return [];
      const status = breakthroughStatusForTech(current, tech, kind, normalized);
      const breakthroughDone = Boolean(current.research[kind]?.[tech.id]);
      return [{
        id: `${kind}-${tech.id}`,
        kind,
        kindLabel: kind === 'inspiration' ? '영감' : '유레카',
        techId: tech.id,
        techName: tech.name,
        desc: trigger.desc || '',
        completed: Boolean(current.research.completed?.[tech.id]),
        breakthroughDone,
        eurekaDone: breakthroughDone,
        available: researchSystemStatus(current).unlocked && prereqsMet(current.research, tech),
        blocked: status.blocked,
        statusLabel: status.statusLabel,
        note: status.note,
        missingPrereqs: status.missingPrereqs,
        current: status.current,
        target: status.target,
        progressPct: Math.round((Math.min(status.current, status.target) / status.target) * 100),
      }];
    }))
    .sort((a, b) => (
      Number(a.completed) - Number(b.completed)
      || Number(b.available) - Number(a.available)
      || Number(a.breakthroughDone) - Number(b.breakthroughDone)
      || b.progressPct - a.progressPct
      || a.techName.localeCompare(b.techName, 'ko-KR')
    ));
}

function researchEurekaActionText(tech, status) {
  const trigger = tech.eureka;
  if (!trigger) return '유레카 조건 없음. 연구 행동으로 바로 진행하세요.';
  if (status.done) return status.blocked ? '단서는 확보했습니다. 선행 연구를 먼저 완료하세요.' : '유레카 단서 확보 완료.';
  const remain = Math.max(0, Number(status.target || 0) - Number(status.current || 0));
  if (trigger.type === 'actionSuccess') return `${RESEARCH_ACTION_LABELS[trigger.action] || trigger.action} 성공 ${remain}회 필요`;
  if (trigger.type === 'actionFail') return `${RESEARCH_ACTION_LABELS[trigger.action] || trigger.action} 실패 ${remain}회 필요`;
  if (trigger.type === 'recipeCraft') return `${recipeName(trigger.recipeId)} 제작 ${remain}회 필요`;
  if (trigger.type === 'haveItem') return `${itemName(trigger.itemId)} ${remain}개 더 확보`;
  if (trigger.type === 'campAction') return `캠프 ${RESEARCH_ACTION_LABELS[trigger.kind] || trigger.kind} 행동 ${remain}회 필요`;
  if (trigger.type === 'weatherTypes') return `새 날씨 관찰 ${remain}종 필요`;
  if (trigger.type === 'surviveDays') return `${remain}일 더 생존`;
  if (trigger.type === 'campLevel') return `${RESEARCH_CAMP_LABELS[trigger.key?.replace('Level', '')] || trigger.key || '캠프'} Lv.${trigger.count} 달성 필요`;
  if (trigger.type === 'campFireDays') return `모닥불 유지 밤 ${remain}회 필요`;
  return trigger.desc || '유레카 조건을 진행하세요.';
}

function ancientResearchPressure(state, tech) {
  const current = normalizeState(state);
  if (tech?.era !== 'ANCIENT' || current.research.completed?.[tech.id]) {
    return { bonus: 0, reasons: [] };
  }

  const reasons = [];
  let bonus = 0;
  const day = Number(current.day || 1);
  const { hp, hunger, bodyTemp } = livingPartyVitals(current);
  const foodUnits = foodUnitCount(current);
  const alive = Math.max(1, current.party.filter((member) => Number(member.hp || 0) > 0).length);
  const weatherSeen = Object.values(current.research?.counters?.weatherSeen || {})
    .filter((value) => Number(value || 0) > 0).length;

  if (tech.id === 'FOOD_STORAGE' && (hunger >= 48 || foodUnits <= alive * 2 || day >= 7)) {
    bonus += 18;
    reasons.push('식량 압박');
  }
  if (tech.id === 'WRITING' && (Number(current.camp.archiveRoomLevel || 0) > 0 || day >= 7)) {
    bonus += 12;
    reasons.push('기록 시설 연계');
  }
  if (tech.id === 'BOOKCRAFT' && Number(current.inventory?.clay || 0) >= 2) {
    bonus += 10;
    reasons.push('책 재료 확보');
  }
  if (tech.id === 'LIBRARY' && (Number(current.inventory?.book_camp_manual || 0) > 0 || Number(current.camp.scribeDeskLevel || 0) > 0)) {
    bonus += 14;
    reasons.push('상위 연구 가속');
  }
  if (tech.id === 'ADVANCED_CARVING' && Number(current.counters?.craft || 0) >= 4) {
    bonus += 10;
    reasons.push('제작 루프 강화');
  }
  if (tech.id === 'OBSIDIAN_KNAPPING' && Number(current.inventory?.obsidian_shard || 0) > 0) {
    bonus += 16;
    reasons.push('희귀 재료 활용');
  }
  if (tech.id === 'MEGAFAUNA_HIDE' && (Number(current.inventory?.dino_hide || 0) > 0 || hp < 62)) {
    bonus += 16;
    reasons.push(hp < 62 ? '대형 사냥 위험 완화' : '공룡 가죽 활용');
  }
  if (tech.id === 'CLAY_TABLETS' && Number(current.inventory?.clay || 0) >= 3) {
    bonus += 12;
    reasons.push('기록판 재료 확보');
  }
  if (tech.id === 'WEATHER_LORE' && (bodyTemp <= 35.8 || Number(current.weather?.cold || 0) >= 8 || weatherSeen >= 3)) {
    bonus += 15;
    reasons.push('날씨 대응');
  }

  return {
    bonus,
    reasons,
  };
}

export function researchPlannerRows(state) {
  const systemStatus = researchSystemStatus(state);
  const rows = techRows(state);
  return rows.map((tech) => {
    const unlockGroups = researchUnlockGroups(tech);
    const eurekaTarget = Math.max(0, Number(tech.eurekaStatus?.target || 0));
    const eurekaCurrent = Math.min(eurekaTarget, Math.max(0, Number(tech.eurekaStatus?.current || 0)));
    const eurekaPct = eurekaTarget ? Math.round((eurekaCurrent / eurekaTarget) * 100) : 0;
    const inspirationTarget = Math.max(0, Number(tech.inspirationStatus?.target || 0));
    const inspirationCurrent = Math.min(inspirationTarget, Math.max(0, Number(tech.inspirationStatus?.current || 0)));
    const inspirationPct = inspirationTarget ? Math.round((inspirationCurrent / inspirationTarget) * 100) : 0;
    const missing = tech.missingPrereqs || [];
    const pressure = ancientResearchPressure(state, tech);
    const priorityScore = tech.completed
      ? -1000
      : Math.round(
        (tech.selected ? 70 : 0)
        + (tech.available ? 55 : 0)
        + (tech.eurekaDone ? 24 : eurekaPct * 0.22)
        + (tech.inspirationDone ? 16 : inspirationPct * 0.14)
        + Number(tech.progressPct || 0) * 0.35
        + unlockGroups.actions.length * 12
        + unlockGroups.recipes.length * 8
        + unlockGroups.camps.length * 10
        + unlockGroups.passives.length * 4
        + pressure.bonus
        - missing.length * 18,
      );
    const nextAction = tech.completed
      ? '완료된 연구입니다. 후속 연구를 선택하세요.'
      : !tech.available
        ? missing.length
          ? `${missing.join(', ')} 연구를 먼저 완료하세요. ${researchEurekaActionText(tech, tech.eurekaStatus)}`
          : researchEurekaActionText(tech, tech.eurekaStatus)
        : !systemStatus.actionUnlocked
          ? `${researchEurekaActionText(tech, tech.eurekaStatus)} 지정 목표에는 매 행동 턴과 하루 시작에 자동 RP가 누적됩니다.`
          : tech.eurekaDone
            ? '유레카가 적용됐습니다. 연구 실행으로 마무리하세요.'
            : researchEurekaActionText(tech, tech.eurekaStatus);
    return {
      ...tech,
      ...unlockGroups,
      eurekaCurrent,
      eurekaTarget,
      eurekaPct,
      eurekaText: tech.eureka?.desc || '유레카 없음',
      inspirationCurrent,
      inspirationTarget,
      inspirationPct,
      inspirationText: tech.inspiration?.desc || '영감 없음',
      nextAction,
      blockerText: !systemStatus.unlocked
        ? systemStatus.reason
        : missing.length
          ? `선행: ${missing.join(', ')}`
          : '선행 조건 충족',
      pressureBonus: pressure.bonus,
      pressureReasons: pressure.reasons,
      pressureLabel: pressure.reasons.length ? `후반 보정 +${pressure.bonus}: ${pressure.reasons.join(', ')}` : '후반 보정 없음',
      priorityScore,
      priorityLabel: tech.completed
        ? '완료'
        : tech.selected
          ? '선택 목표'
          : tech.available
            ? '진행 가능'
            : tech.eurekaStatus?.blocked
              ? '단서 확보'
              : '잠김',
    };
  }).sort((a, b) => (
    b.priorityScore - a.priorityScore
      || Number(b.available) - Number(a.available)
      || Number(a.completed) - Number(b.completed)
      || Number(a.tier || 1) - Number(b.tier || 1)
      || a.cost - b.cost
      || a.name.localeCompare(b.name, 'ko-KR')
  ));
}

export function civicsInspirationRows(state) {
  const current = normalizeState(state);
  const civics = normalizeCivics(current.civics, current.research);
  const inspirationResearch = normalizeResearch(current.research);
  const normalized = { research: inspirationResearch, civics: normalizeCivics(current.civics, inspirationResearch) };
  return CIVIC_TREE.flatMap((civic) => {
    const trigger = civic.inspiration;
    if (!trigger) return [];
    const status = civicInspirationStatus(current, civic, normalized);
    const inspirationDone = Boolean(civics.inspiration?.[civic.id]);
    return [{
      id: `inspiration-${civic.id}`,
      kind: 'inspiration',
      kindLabel: '영감',
      techId: civic.id,
      techName: civic.name,
      desc: trigger.desc || '',
      completed: Boolean(civics.completed?.[civic.id]),
      breakthroughDone: inspirationDone,
      inspirationDone,
      available: civicsSystemStatus(current).unlocked && prereqsMet(current.research, civic),
      blocked: status.blocked,
      statusLabel: status.statusLabel,
      note: status.note,
      missingPrereqs: status.missingPrereqs,
      current: status.current,
      target: status.target,
      progressPct: status.target ? Math.round((Math.min(status.current, status.target) / status.target) * 100) : 0,
    }];
  }).sort((a, b) => (
    Number(a.completed) - Number(b.completed)
      || Number(b.available) - Number(a.available)
      || Number(a.breakthroughDone) - Number(b.breakthroughDone)
      || b.progressPct - a.progressPct
      || a.techName.localeCompare(b.techName, 'ko-KR')
  ));
}

export function civicsPlannerRows(state) {
  const systemStatus = civicsSystemStatus(state);
  return civicRows(state).map((civic) => {
    const unlockGroups = researchUnlockGroups(civic);
    const target = Math.max(0, Number(civic.inspirationStatus?.target || 0));
    const current = Math.min(target, Math.max(0, Number(civic.inspirationStatus?.current || 0)));
    const inspirationPct = target ? Math.round((current / target) * 100) : 0;
    const missing = civic.missingPrereqs || [];
    const priorityScore = civic.completed
      ? -1000
      : Math.round(
        (civic.selected ? 72 : 0)
          + (civic.available ? 56 : 0)
          + (civic.inspirationDone ? 30 : inspirationPct * 0.3)
          + Number(civic.progressPct || 0) * 0.38
          + unlockGroups.actions.length * 12
          + unlockGroups.recipes.length * 8
          + unlockGroups.camps.length * 10
          + unlockGroups.passives.length * 5
          - missing.length * 18,
      );
    const nextAction = civic.completed
      ? '확립된 사회 제도입니다. 다음 제도를 선택하세요.'
      : !civic.available
        ? `${objectParticle(missing.join(', ') || '부족 발전')} 먼저 완료하세요. 영감: ${civic.inspiration?.desc || '없음'}.`
        : !systemStatus.actionUnlocked
          ? `영감 조건을 진행하면서 자동 CP를 축적하세요. ${systemStatus.actionReason}`
          : civic.inspirationDone
            ? '영감이 적용됐습니다. 부족 회의로 제도를 확립하세요.'
            : `영감 조건: ${civic.inspiration?.desc || '없음'}. 부족 회의로도 직접 추진할 수 있습니다.`;
    return {
      ...civic,
      ...unlockGroups,
      inspirationCurrent: current,
      inspirationTarget: target,
      inspirationPct,
      inspirationText: civic.inspiration?.desc || '영감 없음',
      nextAction,
      blockerText: !systemStatus.unlocked
        ? systemStatus.reason
        : missing.length
          ? `선행 발전: ${missing.join(', ')}`
          : '선행 조건 충족',
      priorityScore,
      priorityLabel: civic.completed
        ? '확립'
        : civic.selected
          ? '선택 목표'
          : civic.available
            ? '추진 가능'
            : civic.inspirationStatus?.blocked
              ? '영감 확보'
              : '잠김',
    };
  }).sort((a, b) => (
    b.priorityScore - a.priorityScore
      || Number(b.available) - Number(a.available)
      || Number(a.completed) - Number(b.completed)
      || Number(a.tier || 1) - Number(b.tier || 1)
      || a.cost - b.cost
      || a.name.localeCompare(b.name, 'ko-KR')
  ));
}

export function perkRows(state) {
  const current = normalizeState(state);
  return PERK_DEFS.map((perk) => {
    const level = perkLevel(current.meta, perk.id);
    return {
      ...perk,
      level,
      maxed: level >= perk.maxLevel,
      canBuy: level < perk.maxLevel && Number(current.meta.perkPoints || 0) >= perk.cost,
    };
  });
}

export function researchSummary(state) {
  const current = normalizeState(state);
  const systemStatus = researchSystemStatus(current);
  const rows = techRows(current);
  const selected = rows.find((tech) => tech.selected) || rows.find((tech) => tech.available) || rows[0];
  const archiveRows = rows.filter((tech) => tech.archiveRequired);
  return {
    completed: rows.filter((tech) => tech.completed).length,
    total: rows.length,
    archiveCompleted: archiveRows.filter((tech) => tech.completed).length,
    archiveTotal: archiveRows.length,
    selected,
    available: rows.filter((tech) => tech.available).length,
    unlocked: systemStatus.unlocked,
    actionUnlocked: systemStatus.actionUnlocked,
    gateCompleted: systemStatus.completed,
    gateTotal: systemStatus.total,
    actionCompleted: systemStatus.actionCompleted,
    actionTotal: systemStatus.actionTotal,
    gateRows: systemStatus.gateRows,
    actionGateRows: systemStatus.actionGateRows,
    headline: systemStatus.headline,
    reason: systemStatus.reason,
    actionReason: systemStatus.actionReason,
  };
}

export function civicsSummary(state) {
  const current = normalizeState(state);
  const systemStatus = civicsSystemStatus(current);
  const rows = civicRows(current);
  const selected = rows.find((civic) => civic.selected) || rows.find((civic) => civic.available) || rows[0];
  const archiveRows = rows.filter((civic) => civic.archiveRequired);
  return {
    completed: rows.filter((civic) => civic.completed).length,
    total: rows.length,
    archiveCompleted: archiveRows.filter((civic) => civic.completed).length,
    archiveTotal: archiveRows.length,
    selected,
    available: rows.filter((civic) => civic.available).length,
    unlocked: systemStatus.unlocked,
    actionUnlocked: systemStatus.actionUnlocked,
    gateCompleted: systemStatus.completed,
    gateTotal: systemStatus.total,
    actionCompleted: systemStatus.actionCompleted,
    actionTotal: systemStatus.actionTotal,
    gateRows: systemStatus.gateRows,
    actionGateRows: systemStatus.actionGateRows,
    headline: systemStatus.headline,
    reason: systemStatus.reason,
    actionReason: systemStatus.actionReason,
  };
}

export function archiveObjectiveRows(state) {
  const current = normalizeState(state);
  const research = researchSummary(current);
  const civics = civicsSummary(current);
  const alive = current.party.filter((member) => Number(member.hp || 0) > 0).length;
  const books = Number(current.inventory.book_craft_guide || 0) + Number(current.inventory.book_camp_manual || 0);
  const facilities = Number(current.camp.archiveRoomLevel || 0)
    + Number(current.camp.scribeDeskLevel || 0)
    + Number(current.camp.libraryShelfLevel || 0);
  return [
    {
      id: 'survive',
      label: '생존일',
      current: current.day,
      target: ARCHIVE_VICTORY_DAY,
      done: current.day >= ARCHIVE_VICTORY_DAY,
    },
    {
      id: 'research',
      label: '핵심 발전',
      current: research.archiveCompleted + civics.archiveCompleted,
      target: research.archiveTotal + civics.archiveTotal,
      done: research.archiveCompleted + civics.archiveCompleted >= research.archiveTotal + civics.archiveTotal,
    },
    {
      id: 'facilities',
      label: '기록 시설',
      current: facilities,
      target: 3,
      done: facilities >= 3,
    },
    {
      id: 'books',
      label: '책',
      current: books,
      target: 2,
      done: Number(current.inventory.book_craft_guide || 0) > 0 && Number(current.inventory.book_camp_manual || 0) > 0,
    },
    {
      id: 'survivors',
      label: '생존 파티',
      current: alive,
      target: 3,
      done: alive >= 3,
    },
  ];
}

export function archiveVictorySummary(state) {
  const current = normalizeState(state);
  const rows = archiveObjectiveRows(current);
  const completed = rows.filter((row) => row.done).length;
  return {
    rows,
    completed,
    total: rows.length,
    canComplete: completed === rows.length && !current.ended,
    victory: Boolean(current.victory),
    label: current.victory ? '아카이브 완성' : `${completed}/${rows.length}`,
  };
}

export function runRecordStatus(state) {
  const current = normalizeState(state);
  const survivors = current.party.filter((member) => Number(member.hp || 0) > 0).length;

  if (current.devTools.used) {
    return {
      canRecord: false,
      result: current.ended && current.victory ? 'clear' : survivors === 0 ? 'fail' : 'none',
      reason: '개발자 보정을 사용한 런은 전적에 남기지 않습니다.',
      label: '기록 제외',
    };
  }

  if (current.ended && current.victory) {
    return {
      canRecord: true,
      result: 'clear',
      reason: '아카이브 완성 기록을 저장할 수 있습니다.',
      label: '아카이브 완성',
    };
  }

  if (survivors === 0) {
    return {
      canRecord: true,
      result: 'fail',
      reason: '파티가 전멸했습니다. 실패 기록을 저장할 수 있습니다.',
      label: '실패',
    };
  }

  if (current.ended) {
    return {
      canRecord: true,
      result: 'none',
      reason: '미완성 런의 정산 기록을 저장할 수 있습니다.',
      label: '미완성 정산',
    };
  }

  const victory = archiveVictorySummary(current);
  return {
    canRecord: false,
    result: 'none',
    reason: victory.canComplete
      ? '기록하려면 먼저 아카이브 완성을 선택하세요.'
      : '기록하려면 먼저 런 정산을 선택하세요.',
    label: '진행 중',
  };
}

export function scoreState(state) {
  const hp = averageParty(state, 'hp');
  const hunger = averageParty(state, 'hunger');
  const research = researchSummary(state);
  const civics = civicsSummary(state);
  const tribe = normalizeTribeState(state.tribe);
  const diplomacy = normalizeDiplomacyState(state.diplomacy);
  const knownContacts = Object.values(diplomacy.contacts).filter((contact) => contact.known).length;
  const positiveRelations = Object.values(diplomacy.contacts).reduce(
    (sum, contact) => sum + (contact.known ? Math.max(0, Number(contact.relation || 0)) : 0),
    0,
  );
  const preset = difficultyPreset(state);
  const equipmentCount = Object.values(normalizeEquipment(state.equipment, state.party)).reduce((sum, slots) => (
    sum + Object.values(slots || {}).filter(Boolean).length
  ), 0);
  return Math.max(0, Math.round(
    (state.day * 120
    + Number(state.counters.gather || 0) * 18
    + Number(state.counters.hunt || 0) * 48
    + Number(state.counters.craft || 0) * 34
    + Number(state.camp.fireLevel || 0) * 80
    + Number(state.camp.shelterLevel || 0) * 90
    + Number(state.camp.workbenchLevel || 0) * 70
    + Number(state.camp.archiveRoomLevel || 0) * 95
    + Number(state.camp.scribeDeskLevel || 0) * 90
    + Number(state.camp.libraryShelfLevel || 0) * 105
    + research.completed * 120
    + civics.completed * 130
    + (hasTechPassive(state, 'CAMP_SCORE_UP') ? 150 : 0)
    + (hasTechPassive(state, 'CAMP_SCORE_UP_2') ? 300 : 0)
    + (hasTechPassive(state, 'DRAMA_SCORE_UP') ? 180 : 0)
    + (hasTechPassive(state, 'ART_SCORE_UP') ? 180 : 0)
    + (hasTechPassive(state, 'EPIC_CULTURE_UP') ? 220 : 0)
    + (hasTechPassive(state, 'COURT_CULTURE_UP') ? 220 : 0)
    + (hasTechPassive(state, 'CHRONICLE_LOG_UP') ? 260 : 0)
    + (hasTechPassive(state, 'URBAN_CAMP_SCORE_UP') ? 350 : 0)
    + (hasTechPassive(state, 'HUMANISM_BREAKTHROUGH_UP') ? 280 : 0)
    + (hasTechPassive(state, 'PATRONAGE_CULTURE_UP') ? 250 : 0)
    + (hasTechPassive(state, 'COPPERPLATE_CULTURE_UP') ? 280 : 0)
    + (hasTechPassive(state, 'CONSTITUTIONAL_ASSEMBLY_SCORE_UP') ? 500 : 0)
    + passiveStackCount(state, 'MODERN_ENGINEERING_TECH_STACK') * 90
    + passiveStackCount(state, 'MODERN_SCIENCE_TECH_STACK') * 100
    + passiveStackCount(state, 'MODERN_SURVIVAL_TECH_STACK') * 90
    + passiveStackCount(state, 'MODERN_MILITARY_TECH_STACK') * 100
    + passiveStackCount(state, 'MODERN_MEDIA_TECH_STACK') * 100
    + passiveStackCount(state, 'MODERN_MEDICAL_TECH_STACK') * 100
    + passiveStackCount(state, 'MODERN_ENGINEERING_CIVIC_STACK') * 110
    + passiveStackCount(state, 'MODERN_SCIENCE_CIVIC_STACK') * 110
    + passiveStackCount(state, 'MODERN_SURVIVAL_CIVIC_STACK') * 110
    + passiveStackCount(state, 'MODERN_MILITARY_CIVIC_STACK') * 120
    + passiveStackCount(state, 'MODERN_MEDIA_CIVIC_STACK') * 120
    + passiveStackCount(state, 'MODERN_FAITH_CIVIC_STACK') * 120
    + (hasCompletedProject(state, STONE_MONUMENT_PROJECT_ID) ? 400 : 0)
    + Math.max(0, Number(tribe.population || 4) - 4) * 90
    + knownContacts * 120
    + positiveRelations * 2
    + equipmentCount * 45
    + partyInsulation(state) * 35
    + (state.victory ? 700 : 0)
    + hp * 2
    + (100 - hunger))
    * preset.scoreMultiplier
  ));
}

export function getPlayTimeSec(state) {
  const start = new Date(state.startedAt || '').getTime();
  if (!Number.isFinite(start)) return 0;
  return Math.max(0, Math.floor((Date.now() - start) / 1000));
}

export function recentExplorationEvents(state, limit = 4) {
  return explorationEventRowsFromLog(normalizeState(state), limit);
}

export function summaryForState(state) {
  const preset = difficultyPreset(state);
  const victory = archiveVictorySummary(state);
  const archiveReport = archiveCompletionReportForState(state);
  return {
    day: state.day,
    difficulty: preset.label,
    hp: averageParty(state, 'hp'),
    hunger: averageParty(state, 'hunger'),
    bodyTemp: averageBodyTemp(state),
    ap: state.ap,
    camp: `불 ${state.camp.fireLevel} / 대피소 ${state.camp.shelterLevel} / 작업대 ${state.camp.workbenchLevel} / 기록실 ${state.camp.archiveRoomLevel || 0} / 필사대 ${state.camp.scribeDeskLevel || 0} / 서가 ${state.camp.libraryShelfLevel || 0}`,
    research: `${researchSummary(state).completed}/${TECHNOLOGY_TREE.length}`,
    civics: `${civicsSummary(state).completed}/${CIVIC_TREE.length}`,
    objectives: `${victory.completed}/${victory.total}`,
    victory: victory.victory,
    perkPoints: Number(state.meta?.perkPoints || 0),
    weight: totalCarryWeight(state),
    insulation: partyInsulation(state),
    score: scoreState(state),
    archiveReport: archiveReport.recordSummary,
  };
}

export function getRunProgressReport(state, actorId = '') {
  const current = normalizeState(state);
  const victory = archiveVictorySummary(current);
  const research = researchSummary(current);
  const civics = civicsSummary(current);
  const { hp, hunger, stamina, bodyTemp, count: partySize } = livingPartyVitals(current);
  const foodUnits = foodUnitCount(current);
  const fuel = Number(current.camp.fuel || 0);
  const weight = totalCarryWeight(current);
  const insulation = partyInsulation(current);
  const eventPressure = explorationEventPressure(current);
  const pendingObjectives = victory.rows.filter((row) => !row.done);
  const objectivePct = victory.total ? Math.round((victory.completed / victory.total) * 100) : 0;
  const daysLeft = Math.max(0, ARCHIVE_VICTORY_DAY - Number(current.day || 1));
  let riskScore = 0;
  if (hp < 55) riskScore += 3;
  else if (hp < 75) riskScore += 1;
  if (hunger > 70) riskScore += 3;
  else if (hunger > 45) riskScore += 1;
  if (stamina < 35) riskScore += 2;
  else if (stamina < 55) riskScore += 1;
  if (bodyTemp < 35.6 || bodyTemp > 38.5) riskScore += 2;
  if (foodUnits <= partySize) riskScore += 2;
  if (fuel <= 1 && current.weather.temp <= 8) riskScore += 2;
  if (current.ap <= 1 && pendingObjectives.length >= 3) riskScore += 1;

  const riskLevel = riskScore >= 7 ? '위험' : riskScore >= 4 ? '주의' : '안정';
  const riskTone = riskScore >= 7 ? 'danger' : riskScore >= 4 ? 'warning' : 'stable';
  const blockers = [];
  if (foodUnits <= partySize) blockers.push(`식량 ${foodUnits}개`);
  if (fuel <= 1) blockers.push(`연료 ${fuel}`);
  if (research.selected && !research.selected.completed) {
    blockers.push(`연구 ${research.selected.name} ${research.selected.progress}/${research.selected.cost}`);
  }
  if (civics.selected && !civics.selected.completed) {
    blockers.push(`사회 제도 ${civics.selected.name} ${civics.selected.progress}/${civics.selected.cost}`);
  }
  if (weight >= 24) blockers.push(`무게 ${weight}`);
  if (insulation < Math.max(2, Math.ceil((12 - current.weather.temp) / 3))) blockers.push(`보온 ${insulation}`);
  if (Number(current.day || 1) >= 5 && eventPressure.eventCount < 2) blockers.push(`탐험 사건 ${eventPressure.eventCount}회`);
  if (Number(current.day || 1) >= 6 && eventPressure.rareTotal < 2) blockers.push(`희귀 재료 ${eventPressure.rareTotal}개`);

  const recommendations = [];
  if (hp < 70 && Number(current.inventory?.herb_tonic || 0) > 0) recommendations.push('약초 달임으로 부상 회복');
  else if (hp < 70 && Number(current.inventory?.herb || 0) >= 2 && Number(current.inventory?.berry || 0) >= 1) recommendations.push('약초 달임 제작 후 회복');
  if (hp < 65 || stamina < 45) recommendations.push('파티 회복을 위해 휴식 우선');
  if (foodUnits <= partySize + 1) recommendations.push('식량 확보를 위해 채집/사냥 우선');
  if (fuel <= 1 || bodyTemp < 36) recommendations.push('연료 확보 후 모닥불 유지');
  if (research.available && research.selected && !research.selected.completed) recommendations.push(`${research.selected.name} 연구 진행`);
  if (civics.available && civics.selected && !civics.selected.completed) recommendations.push(`${civics.selected.name} 사회 제도 추진`);
  if (pendingObjectives.some((row) => row.id === 'facilities')) recommendations.push('기록 시설 제작 재료 확보');
  if (pendingObjectives.some((row) => row.id === 'books')) recommendations.push('책 제작 루트 점검');
  recommendations.push(...eventPressure.advice);
  if (!recommendations.length) recommendations.push(victory.canComplete ? '아카이브 완성 가능' : '현재 운영 유지');

  return {
    objectivePct,
    objectiveLabel: `${victory.completed}/${victory.total}`,
    daysLeft,
    riskLevel,
    riskTone,
    riskScore,
    foodUnits,
    eventCount: eventPressure.eventCount,
    eventLabel: eventPressure.eventLabel,
    eventPct: eventPressure.eventPct,
    fuel,
    insulation,
    rareResourceLabel: eventPressure.rareLabel,
    rareResourceTotal: eventPressure.rareTotal,
    activeEventChains: eventChainRows(current, actorId),
    recoveryChoices: recoveryChoiceRows(current, actorId),
    recentEvents: eventPressure.recentEvents,
    weight,
    pendingObjectives: pendingObjectives.map((row) => row.label),
    blockers: blockers.slice(0, 5),
    recommendations: [...new Set(recommendations)].slice(0, 4),
    headline: victory.victory
      ? '아카이브가 완성된 런입니다.'
      : victory.canComplete
        ? '목표 조건이 모두 충족됐습니다. 아카이브 완성을 누르세요.'
        : `${daysLeft}일 생존 목표까지 남았고, 현재 위험도는 ${riskLevel}입니다.`,
  };
}

function archiveReportStatus(done, victory, ended) {
  if (victory) return '완성';
  if (ended) return done ? '정산 완료' : '미완성';
  return done ? '완성 가능' : '진행 중';
}

export function archiveCompletionReportForState(state) {
  const current = normalizeState(state);
  const victory = archiveVictorySummary(current);
  const research = researchSummary(current);
  const civics = civicsSummary(current);
  const objectives = archiveObjectiveRows(current);
  const hp = averageParty(current, 'hp');
  const hunger = averageParty(current, 'hunger');
  const stamina = averageParty(current, 'stamina');
  const score = scoreState(current);
  const facilities = Number(current.camp.archiveRoomLevel || 0)
    + Number(current.camp.scribeDeskLevel || 0)
    + Number(current.camp.libraryShelfLevel || 0);
  const books = Number(current.inventory.book_craft_guide || 0) + Number(current.inventory.book_camp_manual || 0);
  const equipmentCount = equipmentInventoryRows(current).reduce((sum, row) => sum + Number(row.qty || 0), 0);
  const eventPressure = explorationEventPressure(current);
  const objectivePct = victory.total ? Math.round((victory.completed / victory.total) * 100) : 0;
  const advancementTotal = research.total + civics.total;
  const advancementCompleted = research.completed + civics.completed;
  const researchPct = advancementTotal ? Math.round((advancementCompleted / advancementTotal) * 100) : 0;
  const survivalPct = Math.min(100, Math.round((Number(current.day || 1) / ARCHIVE_VICTORY_DAY) * 100));
  const stabilityPct = Math.round(clamp((hp * 0.45) + ((100 - hunger) * 0.25) + (stamina * 0.2) + Math.min(10, partyInsulation(current) * 2), 0, 100));
  const archiveScore = Math.round(clamp(
    objectivePct * 0.32
      + researchPct * 0.21
      + survivalPct * 0.17
      + stabilityPct * 0.13
      + Math.min(100, facilities * 30 + books * 5) * 0.08
      + eventPressure.eventPct * 0.05
      + Math.min(100, score / 28) * 0.04,
    0,
    100,
  ));
  const grade = archiveScore >= 95 ? 'S'
    : archiveScore >= 85 ? 'A'
      : archiveScore >= 70 ? 'B'
        : archiveScore >= 50 ? 'C'
          : 'D';
  const chapters = [
    {
      id: 'survival',
      title: '생존 기록',
      pct: survivalPct,
      status: archiveReportStatus(current.day >= ARCHIVE_VICTORY_DAY, victory.victory, current.ended),
      detail: `Day ${current.day}, 생존 파티 ${current.party.filter((member) => Number(member.hp || 0) > 0).length}/${current.party.length}, 평균 체온 ${averageBodyTemp(current).toFixed(1)}도입니다.`,
    },
    {
      id: 'research',
      title: '기술과 사회 제도',
      pct: researchPct,
      status: archiveReportStatus(advancementCompleted >= advancementTotal, victory.victory, current.ended),
      detail: `기술 ${research.completed}/${research.total}, 사회 제도 ${civics.completed}/${civics.total}, 현재 목표는 ${research.selected?.name || '없음'} / ${civics.selected?.name || '없음'}입니다.`,
    },
    {
      id: 'facilities',
      title: '기록 시설',
      pct: Math.min(100, Math.round((facilities / 3) * 100)),
      status: archiveReportStatus(facilities >= 3, victory.victory, current.ended),
      detail: `기록실 Lv.${Number(current.camp.archiveRoomLevel || 0)}, 필사대 Lv.${Number(current.camp.scribeDeskLevel || 0)}, 서가 Lv.${Number(current.camp.libraryShelfLevel || 0)}입니다.`,
    },
    {
      id: 'books',
      title: '문자/책 보존',
      pct: Math.min(100, Math.round((books / 2) * 100)),
      status: archiveReportStatus(books >= 2, victory.victory, current.ended),
      detail: `제작 안내서 ${Number(current.inventory.book_craft_guide || 0)}권, 야영 매뉴얼 ${Number(current.inventory.book_camp_manual || 0)}권입니다.`,
    },
    {
      id: 'exploration_events',
      title: '탐험 사건과 희귀 소재',
      pct: eventPressure.eventPct,
      status: archiveReportStatus(eventPressure.eventPct >= 60, victory.victory, current.ended),
      detail: `탐험 사건 ${eventPressure.eventCount}회, ${eventPressure.rareLabel}. 최근 기록은 ${eventPressure.recentEvents[0]?.title || '아직 없습니다'}.`,
    },
    {
      id: 'party',
      title: '파티와 장비',
      pct: stabilityPct,
      status: archiveReportStatus(stabilityPct >= 70, victory.victory, current.ended),
      detail: `평균 HP ${hp}, 허기 ${hunger}, 스태미나 ${stamina}, 보온 ${partyInsulation(current)}, 장비 ${equipmentCount}개입니다.`,
    },
  ];
  const handoff = [];
  if (!victory.victory && victory.canComplete) handoff.push('아카이브 완성을 눌러 완성 기록서를 확정하세요.');
  if (!victory.canComplete && !current.ended) {
    const pending = objectives.filter((row) => !row.done).map((row) => row.label);
    handoff.push(`남은 목표: ${pending.join(', ') || '없음'}`);
  }
  if (current.ended && !victory.victory) handoff.push('정산된 미완성 런입니다. 특전으로 다음 런을 강화하세요.');
  if (victory.victory) handoff.push('완성 런입니다. 전적 기록 후 새 런에서 특전을 이어받으세요.');
  if (Number(current.meta?.perkPoints || 0) > 0) handoff.push(`사용 가능 특전 ${Number(current.meta.perkPoints || 0)}pt가 있습니다.`);

  return {
    status: victory.victory ? 'complete' : current.ended ? 'settled' : victory.canComplete ? 'ready' : 'active',
    title: victory.victory ? '문명 아카이브 완성본' : victory.canComplete ? '완성 대기 기록서' : current.ended ? '탐험 정산 기록서' : '탐험 진행 기록서',
    grade,
    archiveScore,
    objectivePct,
    score,
    chapters,
    handoff: handoff.slice(0, 4),
    recordSummary: {
      day: current.day,
      grade,
      archiveScore,
      objectivePct,
      researchPct,
      eventCount: eventPressure.eventCount,
      eventPct: eventPressure.eventPct,
      rareResourceTotal: eventPressure.rareTotal,
      survivalPct,
      stabilityPct,
      victory: victory.victory,
      score,
    },
  };
}

export function formatRequires(requires) {
  return Object.entries(requires).map(([id, qty]) => `${itemName(id)} ${qty}`).join(', ');
}

const BASE_CAMP_ACTION_DEFS = [
  { id: 'fuel', action: 'fuel', label: '연료 넣기', cost: { wood: 1 } },
  { id: 'fire', action: 'camp', label: '모닥불 강화', cost: { wood: 2, stone: 2 }, levelKey: 'fireLevel', maxLevel: 3 },
  { id: 'shelter', action: 'camp', label: '대피소 강화', cost: { wood: 3, fiber: 2, hide: 1 }, levelKey: 'shelterLevel', maxLevel: 3 },
  { id: 'workbench', action: 'craft', label: '작업대 제작', cost: { wood: 4, stone: 2 }, levelKey: 'workbenchLevel', maxLevel: 2 },
  { id: 'cook', action: 'consume', label: '고기 굽기', cost: { meat: 1 }, requiresFire: true, fuelCost: 1 },
];

export function campActionRows(state) {
  const current = normalizeState(state);
  return BASE_CAMP_ACTION_DEFS.filter(definition => !isAnnualMode(current) || !['fuel', 'fire', 'cook'].includes(definition.id)).map((definition) => {
    const materialRows = materialRequirementRows(current.inventory, definition.cost);
    if (definition.fuelCost) {
      const fuel = Number(current.camp.fuel || 0);
      materialRows.push({
        id: 'camp_fuel',
        name: '연료',
        current: fuel,
        required: definition.fuelCost,
        met: fuel >= definition.fuelCost,
      });
    }
    const level = definition.levelKey ? Number(current.camp[definition.levelKey] || 0) : 0;
    const maxed = Boolean(definition.maxLevel && level >= definition.maxLevel);
    const fireReady = !definition.requiresFire || Number(current.camp.fireLevel || 0) > 0;
    const materialsReady = materialRows.every((row) => row.met);
    const missing = materialRows.filter((row) => !row.met).map((row) => row.name);
    const reason = maxed
      ? `최대 Lv.${definition.maxLevel} 달성`
      : !fireReady
        ? '모닥불을 먼저 강화해야 합니다.'
        : missing.length
          ? `${missing.join(', ')} 부족`
          : '제작 가능';
    return {
      ...definition,
      level,
      maxed,
      fireReady,
      materialRows,
      materialText: materialRequirementText(materialRows),
      materialsReady,
      enabled: !maxed && fireReady && materialsReady && (!isAnnualMode(current) || (!current.ended && current.ap > 0)),
      reason,
    };
  });
}

export function campFacilityRows(state) {
  const current = normalizeState(state);
  const facilities = [
    {
      id: 'archive_room',
      action: 'archive',
      name: '기록실',
      desc: `로그 저장량 ${BASE_LOG_LIMIT} -> ${BASE_LOG_LIMIT + ARCHIVE_LOG_LIMIT_BONUS}, 일일 연구 +1`,
      level: Number(current.camp.archiveRoomLevel || 0),
      maxLevel: 1,
      cost: { wood: 5, stone: 3, fiber: 3, hide: 1 },
      unlocked: hasTechCampUnlock(current, 'archive_room'),
      buildLabel: '기록실 짓기',
      maxedLabel: '기록실 완성',
      lockedLabel: '기록실 잠김 · 기록 보관 연구 필요',
    },
    {
      id: 'scribe_desk',
      action: 'scribe',
      name: '필사대',
      desc: '일일 연구 +1, 연구 행동 피로 -1',
      level: Number(current.camp.scribeDeskLevel || 0),
      maxLevel: 1,
      cost: { wood: 2, stone: 2, clay: 2, fiber: 2 },
      unlocked: hasTechCampUnlock(current, 'scribe_desk'),
      buildLabel: '필사대 만들기',
      maxedLabel: '필사대 완성',
      lockedLabel: '필사대 잠김 · 문자 연구 필요',
    },
    {
      id: 'library_shelf',
      action: 'library',
      name: '서가',
      desc: '일일 연구 +1, 책 보너스 강화, 기록 점수 증가',
      level: Number(current.camp.libraryShelfLevel || 0),
      maxLevel: 1,
      cost: { wood: 4, fiber: 4, resin: 2, clay: 2 },
      unlocked: hasTechCampUnlock(current, 'library_shelf'),
      buildLabel: '서가 세우기',
      maxedLabel: '서가 완성',
      lockedLabel: '서가 잠김 · 서가 정리 연구 필요',
    },
  ];
  return facilities.map((facility) => {
    const maxed = facility.level >= facility.maxLevel;
    const materialRows = materialRequirementRows(current.inventory, facility.cost);
    const materialsReady = materialRows.every((row) => row.met);
    return {
      ...facility,
      desc: isAnnualMode(current) ? facility.desc.replace('일일', '연간') : facility.desc,
      maxed,
      materialRows,
      materialsReady,
      materialText: materialRequirementText(materialRows),
      costText: formatRequires(facility.cost),
      enabled: facility.unlocked && !maxed && materialsReady && (!isAnnualMode(current) || (!current.ended && current.ap > 0)),
      reason: maxed
        ? facility.maxedLabel
        : !facility.unlocked
          ? facility.lockedLabel
          : materialsReady
            ? '제작 가능'
            : `${materialRows.filter((row) => !row.met).map((row) => row.name).join(', ')} 부족`,
      buttonLabel: maxed
        ? facility.maxedLabel
        : facility.unlocked
          ? facility.buildLabel
          : facility.lockedLabel,
    };
  });
}

export function formatGains(entries) {
  if (!entries.length) return '획득 없음';
  return entries.map(([id, qty]) => `${itemName(id)} +${qty}`).join(', ');
}

function zoneEntryChance(state, chance = 1, context = {}) {
  const baseChance = Number(chance || 1);
  if (baseChance >= 1) return 1;
  const region = context.region || getRegion(context.regionId);
  return clamp(
    baseChance
      + (hasTechPassive(state, 'RARE_YIELD_UP') ? 0.06 : 0)
      + (hasTechPassive(state, 'RARE_YIELD_UP_2') ? 0.08 : 0)
      + (hasTechPassive(state, 'OPTICAL_SCIENCE_RARE_UP') ? 0.08 : 0)
      + (hasTechPassive(state, 'ADVANCED_METALLURGY_CRAFT_UP') ? 0.03 : 0)
      + (hasTechPassive(state, 'OCEANIC_MAP_RARE_UP') ? 0.08 : 0)
      + (hasTechPassive(state, 'CELESTIAL_NAVIGATION_RARE_UP') ? 0.08 : 0)
      + (hasTechPassive(state, 'MICROSCOPY_RARE_UP') ? 0.08 : 0)
      + Number(region?.rareBonus || 0)
      + (context.zoneId === 'cave' && hasTechPassive(state, 'MINERAL_YIELD_UP') ? 0.08 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'RIVER_YIELD_UP') ? 0.05 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'RIVER_YIELD_UP_2') ? 0.06 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'SHIPBUILDING_RIVER_UP') ? 0.07 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'HULL_RIVER_UP') ? 0.06 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'LATEEN_RIVER_UP') ? 0.04 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'NAVIGATION_RIVER_UP') ? 0.06 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'OCEAN_NAVIGATION_YIELD_UP') ? 0.08 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'DEEP_WATER_SHIPBUILDING_UP') ? 0.1 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'MARITIME_LAW_RESOURCE_UP') ? 0.06 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'GALLEON_RIVER_UP') ? 0.08 : 0),
    0,
    1,
  );
}

function zoneBonusQuantityChance(state, context = {}) {
  const region = context.region || getRegion(context.regionId);
  return clamp(
    0.18
      + Number(region?.yieldBonus || 0)
      + (hasTechPassive(state, 'RESOURCE_YIELD_UP') ? 0.12 : 0)
      + (hasTechPassive(state, 'RESOURCE_YIELD_UP_2') ? 0.14 : 0)
      + (hasTechPassive(state, 'ROAD_RESOURCE_UP') ? 0.08 : 0)
      + (hasTechPassive(state, 'AQUEDUCT_RESOURCE_UP') ? 0.1 : 0)
      + (hasTechPassive(state, 'GUILD_YIELD_UP') ? 0.1 : 0)
      + (hasTechPassive(state, 'WINDMILL_RESOURCE_UP') ? 0.1 : 0)
      + (hasTechPassive(state, 'DRAINAGE_RESOURCE_UP') ? 0.1 : 0)
      + (hasTechPassive(state, 'STEAM_PUMP_RESOURCE_UP') ? 0.12 : 0)
      + (hasTechPassive(state, 'EARLY_STEAM_ENGINE_PRODUCTION_UP') ? 0.12 : 0)
      + passiveStackCount(state, 'MODERN_ENGINEERING_TECH_STACK') * 0.03
      + passiveStackCount(state, 'MODERN_ENGINEERING_CIVIC_STACK') * 0.02
      + (context.action === 'gather' && hasTechPassive(state, 'PLANT_YIELD_UP') ? 0.08 : 0)
      + (context.action === 'gather' && hasTechPassive(state, 'PLANT_YIELD_UP_2') ? 0.1 : 0)
      + (context.action === 'gather' && hasTechPassive(state, 'CROP_CALENDAR_YIELD_UP') ? 0.08 : 0)
      + (context.action === 'gather' && hasTechPassive(state, 'THREE_FIELD_YIELD_UP') ? 0.08 : 0)
      + (context.action === 'gather' && hasTechPassive(state, 'HEAVY_PLOUGH_YIELD_UP') ? 0.08 : 0)
      + (context.action === 'gather' && hasTechPassive(state, 'CROP_ROTATION_YIELD_UP') ? 0.1 : 0)
      + (context.action === 'gather' && hasTechPassive(state, 'IMPROVED_AGRICULTURE_YIELD_UP') ? 0.14 : 0)
      + (context.action === 'gather' && hasTechPassive(state, 'BOTANY_GATHER_UP') ? 0.08 : 0)
      + (context.action === 'gather' && hasTechPassive(state, 'NEW_CROP_YIELD_UP') ? 0.1 : 0)
      + (context.action === 'gather' && hasTechPassive(state, 'SEED_SELECTION_YIELD_UP') ? 0.12 : 0)
      + (context.action === 'gather' && hasTechPassive(state, 'MODERN_AGRONOMY_YIELD_UP') ? 0.15 : 0)
      + (context.action === 'gather' ? (
        passiveStackCount(state, 'MODERN_SURVIVAL_TECH_STACK')
        + passiveStackCount(state, 'MODERN_SURVIVAL_CIVIC_STACK')
      ) * 0.03 : 0)
      + (context.action === 'gather' && hasCompletedProject(state, IRRIGATION_PROJECT_ID) ? 0.12 : 0)
      + (context.action === 'hunt' && hasTechPassive(state, 'ANIMAL_YIELD_UP') ? 0.1 : 0)
      + (context.action === 'hunt' ? (
        passiveStackCount(state, 'MODERN_MILITARY_TECH_STACK')
        + passiveStackCount(state, 'MODERN_MILITARY_CIVIC_STACK')
      ) * 0.02 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'RIVER_YIELD_UP') ? 0.08 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'RIVER_YIELD_UP_2') ? 0.1 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'SHIPBUILDING_RIVER_UP') ? 0.12 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'HULL_RIVER_UP') ? 0.1 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'LATEEN_RIVER_UP') ? 0.06 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'NAVIGATION_RIVER_UP') ? 0.08 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'OCEAN_NAVIGATION_YIELD_UP') ? 0.1 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'DEEP_WATER_SHIPBUILDING_UP') ? 0.14 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'OCEANIC_MAP_RARE_UP') ? 0.08 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'CELESTIAL_NAVIGATION_RARE_UP') ? 0.08 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'MARITIME_LAW_RESOURCE_UP') ? 0.1 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'GALLEON_RIVER_UP') ? 0.12 : 0),
    0,
    0.9,
  );
}

function revealedActionRegions(state) {
  const exploration = normalizeExplorationState(state?.exploration);
  return WORLD_REGIONS.filter((region) => exploration.revealed?.[region.id] && !region.safe);
}

function resolveActionRegion(state, requestedRegionId, rng = Math.random) {
  const revealed = revealedActionRegions(state);
  const fallback = revealed[0] || WORLD_REGIONS.find((region) => !region.safe) || WORLD_REGIONS[0];
  if (canSelectActionZone(state)) {
    const requested = revealed.find((region) => region.id === requestedRegionId)
      || revealed.find((region) => region.zoneId === requestedRegionId)
      || revealed.find((region) => region.id === state.exploration?.selectedRegionId);
    return requested || fallback;
  }
  const index = Math.min(revealed.length - 1, Math.floor(clamp(Number(rng()), 0, 0.999999) * revealed.length));
  return revealed[index] || fallback;
}

function actionChanceForRegion(state, actorId, action, region) {
  const base = actionChance(state, actorId, action, action === 'hunt' ? 0.42 : 0.5);
  const preset = difficultyPreset(state);
  return clamp(
    base - Number(region?.danger || 0) * 0.012,
    Number(preset.actionChanceFloor ?? 0.08),
    Number(preset.actionChanceCap ?? 0.95),
  );
}

function regionalActionChanceForNormalizedState(current, actorId, action, requestedRegionId = '') {
  const regions = canSelectActionZone(current)
    ? [resolveActionRegion(current, requestedRegionId, () => 0)]
    : revealedActionRegions(current);
  if (!regions.length) return actionChance(current, actorId, action, action === 'hunt' ? 0.42 : 0.5);
  return regions.reduce((sum, region) => sum + actionChanceForRegion(current, actorId, action, region), 0) / regions.length;
}

export function regionalActionChance(state, actorId, action, requestedRegionId = '') {
  return regionalActionChanceForNormalizedState(
    normalizeState(state),
    actorId,
    action,
    requestedRegionId,
  );
}

function discoverRegionAfterAction(state, region, ok, rng = Math.random) {
  const exploration = normalizeExplorationState(state.exploration);
  let next = {
    ...state,
    exploration: {
      ...exploration,
      visits: {
        ...exploration.visits,
        [region.id]: Number(exploration.visits?.[region.id] || 0) + 1,
      },
    },
  };
  const directCandidates = (region.neighbors || [])
    .map((regionId) => getRegion(regionId))
    .filter((candidate) => candidate && !exploration.revealed?.[candidate.id]);
  const frontierCandidates = WORLD_REGIONS.filter((candidate) => (
    !exploration.revealed?.[candidate.id]
    && candidate.neighbors.some((neighborId) => exploration.revealed?.[neighborId])
  ));
  const candidates = directCandidates.length ? directCandidates : frontierCandidates;
  if (!candidates.length) return next;
  const discoveryChance = clamp(
    (ok ? 0.28 : 0.08)
      + (hasCompletedProject(state, 'trail-markers') ? 0.18 : 0)
      + (canSelectActionZone(state) ? 0.06 : 0),
    0,
    0.72,
  );
  if (rng() >= discoveryChance) return next;
  const index = Math.min(candidates.length - 1, Math.floor(clamp(Number(rng()), 0, 0.999999) * candidates.length));
  const discovered = candidates[index];
  const rewards = discovered.discoveryReward || [];
  next = {
    ...next,
    inventory: addItems(next.inventory, rewards),
    exploration: {
      ...next.exploration,
      revealed: { ...next.exploration.revealed, [discovered.id]: true },
      lastDiscoveredId: discovered.id,
      discoverySerial: Number(next.exploration.discoverySerial || 0) + 1,
    },
  };
  next = addLog(next, `새 지역 발견: ${discovered.name}. ${discovered.landmark}${rewards.length ? ` · 발견 보상 ${formatGains(rewards)}` : ''}.`);
  return contactRivalTribeForRegion(next, discovered.id);
}

function rollZoneGains(state, entries, rng = Math.random, context = {}) {
  const bonusChance = zoneBonusQuantityChance(state, context);
  return entries.reduce((gains, [id, qty, chance = 1]) => {
    if (rng() > zoneEntryChance(state, chance, context)) return gains;
    gains.push([id, qty + (rng() < bonusChance ? 1 : 0)]);
    return gains;
  }, []);
}

function expectedZoneGains(state, action, actorId, requestedRegionId) {
  const regions = canSelectActionZone(state)
    ? [resolveActionRegion(state, requestedRegionId, () => 0)]
    : revealedActionRegions(state);
  const totals = {};
  const regionWeight = regions.length ? 1 / regions.length : 1;
  regions.forEach((region) => {
    const zone = ZONES.find((row) => row.id === region.zoneId) || ZONES[0];
    const successChance = actionChanceForRegion(state, actorId, action, region);
    const context = { action, zoneId: zone.id, regionId: region.id, region };
    const bonusChance = zoneBonusQuantityChance(state, context);
    (zone[action] || []).forEach(([itemId, qty, chance = 1]) => {
      const expected = successChance * regionWeight * zoneEntryChance(state, chance, context) * (Number(qty || 0) + bonusChance);
      totals[itemId] = Number(totals[itemId] || 0) + expected;
    });
  });
  return Object.entries(totals)
    .map(([itemId, expected]) => ({ itemId, name: itemName(itemId), expected }))
    .sort((a, b) => b.expected - a.expected || a.name.localeCompare(b.name, 'ko-KR'));
}

function expectedGainText(rows, detailed = false) {
  if (!rows.length) return '기대 획득 없음';
  const digits = detailed ? 2 : 1;
  return `1회 평균: ${rows.slice(0, 5).map((row) => `${row.name} ${row.expected.toFixed(digits)}개`).join(' · ')}`;
}

const SPECIALIZED_ACTION_DEFS = [
  {
    id: 'logging', label: '\uBC8C\uBAA9', icon: 'primitive-logging', techId: 'STONE_TOOLS', skill: 'gather', baseChance: 0.72,
    staminaCost: 14, hungerAdd: 2, zoneIds: ['forest'], zoneId: 'forest',
    gains: [['wood', 3], ['resin', 1, 0.5], ['fiber', 1, 0.35]],
  },
  {
    id: 'herbal', label: '\uC57D\uCD08 \uCC44\uC9D1', icon: 'primitive-herbalism', techId: 'HERBALISM', skill: 'gather', baseChance: 0.66,
    staminaCost: 13, hungerAdd: 2, zoneIds: ['forest', 'river'], zoneId: 'forest',
    gains: [['herb', 2], ['berry', 1, 0.55], ['resin', 1, 0.22]],
  },
  {
    id: 'fish', label: '\uC5B4\uB85C', icon: 'primitive-fishing', techId: 'FISHING', skill: 'gather', baseChance: 0.62,
    staminaCost: 16, hungerAdd: 3, zoneIds: ['river'], zoneId: 'river',
    gains: [['fish', 2], ['bone', 1, 0.2]],
  },
  {
    id: 'trap', label: '\uB36B \uC0AC\uB0E5', icon: 'primitive-trapping', techId: 'TRAPPING', skill: 'hunt', baseChance: 0.7,
    staminaCost: 15, hungerAdd: 3, zoneIds: ['forest', 'plains'], zoneId: 'forest',
    gains: [['meat', 2], ['hide', 1, 0.6], ['sinew', 1, 0.25], ['bone', 1, 0.25]],
  },
  {
    id: 'farm', label: '\uB18D\uC5C5', icon: 'primitive-farm', techId: 'AGRICULTURE', skill: 'gather', baseChance: 0.68,
    staminaCost: 15, hungerAdd: 3, zoneIds: [], zoneId: 'plains',
    gains: [['grain', 2], ['berry', 1, 0.65], ['herb', 1, 0.25]],
  },
  {
    id: 'herd', label: '\uBAA9\uCD95', icon: 'primitive-herd', techId: 'ANIMAL_HUSBANDRY', skill: 'hunt', baseChance: 0.66,
    staminaCost: 18, hungerAdd: 3, zoneIds: [], zoneId: 'plains',
    gains: [['milk', 2], ['meat', 1, 0.45], ['hide', 1, 0.28]],
  },
  {
    id: 'mine', label: '\uCC44\uAD11', icon: 'primitive-mining', techId: 'MINING', skill: 'gather', baseChance: 0.56,
    staminaCost: 22, hungerAdd: 4, zoneIds: ['cave'], zoneId: 'cave',
    gains: [['stone', 3], ['flint', 1, 0.7], ['metal_ore', 1, 0.38], ['obsidian_shard', 1, 0.22]],
  },
  {
    id: 'quarry', label: '\uCC44\uC11D', icon: 'primitive-quarry', techId: 'EARLY_CONSTRUCTION', skill: 'gather', baseChance: 0.62,
    staminaCost: 19, hungerAdd: 3, zoneIds: ['cave', 'plains'], zoneId: 'cave',
    gains: [['stone', 4], ['clay', 1, 0.65], ['flint', 1, 0.35]],
  },
];

function resolveSpecializedActionRegion(state, profile, requestedRegionId = '') {
  const devTools = normalizeDeveloperTools(state?.devTools);
  if (!profile.zoneIds.length) return getRegion('camp-heart');
  const revealed = revealedActionRegions(state).filter((region) => profile.zoneIds.includes(region.zoneId));
  const previewRegions = devTools.enabled && devTools.unlockSpecializedActions
    ? WORLD_REGIONS.filter((region) => profile.zoneIds.includes(region.zoneId) && !region.safe)
    : [];
  const candidates = revealed.length ? revealed : previewRegions;
  return candidates.find((region) => region.id === requestedRegionId)
    || candidates.find((region) => region.id === state.exploration?.selectedRegionId)
    || candidates[0]
    || null;
}

const SEASON_PLAN_MAX_CHARGES = 3;
const SEASON_PLAN_WEATHER_MULTIPLIER = 0.7;
const SEASON_PLAN_ACTION_COST = { fiber: 1, berry: 1 };
const DRILL_MAX_CHARGES = 3;
const DRILL_CHANCE_BONUS = 0.1;
const DRILL_DAMAGE_REDUCTION = 3;
const DRILL_FOOD_COST = 2;
const DEBATE_RESEARCH_POINTS = 5;
const DEBATE_CIVIC_POINTS = 3;
const IRRIGATION_MAX_CHARGES = 3;
const IRRIGATION_CHANCE_BONUS = 0.12;
const IRRIGATION_ACTION_COST = { wood: 2, clay: 1 };
const FOOD_PRESERVATION_COST = { meat: 2, resin: 1, berry: 1, herb: 1 };
const FOOD_PRESERVATION_REWARD = [['packed_ration', 1]];
const PRODUCTION_ACTION_RECIPES = {
  ...Object.fromEntries(['twine', 'book_craft_guide', 'book_camp_manual'].map(id => {
    const recipe = RECIPES.find(row => row.id === id);
    return [`annual_${id}`, { context: recipe.name, cost: recipe.requires,
      reward: Object.entries(recipe.reward) }];
  })),
  kiln: { context: '점토를 굽는 가마', cost: { clay: 2, wood: 1 }, reward: [['pottery', 2]] },
  weave: { context: '섬유를 엮는 베틀', cost: { fiber: 3 }, reward: [['woven_cloth', 1]] },
  smelt: { context: '광석을 녹이는 제련로', cost: { metal_ore: 2, wood: 2 }, reward: [['metal_ingot', 1]] },
  forge: { context: '주괴를 두드리는 단조장', cost: { metal_ingot: 1, wood: 1 }, reward: [['metal_tools', 1]] },
  mill: { context: '곡물을 가는 수차 제분소', cost: { grain: 3 }, reward: [['milled_grain', 2]] },
  paper: { context: '나무와 섬유를 종이로 만드는 제지소', cost: { wood: 1, fiber: 1 }, reward: [['paper', 2]] },
  preserve: { context: '식량을 보존하는 가공대', cost: FOOD_PRESERVATION_COST, reward: FOOD_PRESERVATION_REWARD },
};
const MARKET_EXPORTS = [
  { itemId: 'pottery', qty: 2, rewardQty: 3 },
  { itemId: 'woven_cloth', qty: 2, rewardQty: 3 },
  { itemId: 'metal_ingot', qty: 1, rewardQty: 4 },
  { itemId: 'packed_ration', qty: 1, rewardQty: 3 },
  { itemId: 'resin', qty: 2, rewardQty: 3 },
  { itemId: 'hide', qty: 2, rewardQty: 3 },
];
const MARKET_IMPORTS = ['wood', 'stone', 'fiber', 'clay', 'grain', 'herb'];
const ROAD_MAX_CHARGES = 4;
const ROAD_STAMINA_REDUCTION = 4;
const ROAD_ACTION_COST = { stone: 3, wood: 2 };
const TRADE_ROUTE_MAX_CHARGES = 3;
const TRADE_ROUTE_RELATION_BONUS = 3;
const TRADE_ROUTE_ACTION_COST = { wood: 2, stone: 1, resin: 1 };
const SETTLEMENT_MAX_LEVEL = 3;
const VOYAGE_ACTION_COST = { wood: 2, fiber: 2 };
const VOYAGE_REWARD = [['fish', 2], ['clay', 1]];

function seasonPlanCharges(state) {
  return Math.min(SEASON_PLAN_MAX_CHARGES, Math.max(0, Number(state.exploration?.seasonPlanCharges || 0)));
}

function drillCharges(state) {
  return Math.min(DRILL_MAX_CHARGES, Math.max(0, Number(state.exploration?.drillCharges || 0)));
}

function irrigationCharges(state) {
  return Math.min(IRRIGATION_MAX_CHARGES, Math.max(0, Number(state.exploration?.irrigationCharges || 0)));
}

function roadCharges(state) {
  return Math.min(ROAD_MAX_CHARGES, Math.max(0, Number(state.exploration?.roadCharges || 0)));
}

function tradeRouteCharges(state) {
  return Math.min(TRADE_ROUTE_MAX_CHARGES, Math.max(0, Number(state.diplomacy?.tradeRouteCharges || 0)));
}

function settlementActionCost(level = 0) {
  const safeLevel = Math.min(SETTLEMENT_MAX_LEVEL - 1, Math.max(0, Number(level || 0)));
  return {
    wood: 4 + safeLevel * 2,
    stone: 3 + safeLevel * 2,
    fiber: 2 + safeLevel,
  };
}

function marketExchangeOffer(state) {
  const inventory = state?.inventory || {};
  const exportOffer = MARKET_EXPORTS
    .map((offer, index) => ({
      ...offer,
      index,
      stock: Number(inventory[offer.itemId] || 0),
      surplus: Number(inventory[offer.itemId] || 0) / Math.max(1, Number(offer.qty || 1)),
    }))
    .filter((offer) => offer.stock >= offer.qty)
    .sort((a, b) => b.surplus - a.surplus || a.index - b.index)[0];
  if (!exportOffer) return null;
  const importItemId = MARKET_IMPORTS
    .map((itemId, index) => ({ itemId, index, stock: Number(inventory[itemId] || 0) }))
    .sort((a, b) => a.stock - b.stock || a.index - b.index)[0]?.itemId;
  if (!importItemId) return null;
  return {
    cost: { [exportOffer.itemId]: exportOffer.qty },
    reward: [[importItemId, exportOffer.rewardQty]],
    sourceItemId: exportOffer.itemId,
    targetItemId: importItemId,
  };
}

function effectiveTradeCost(cost, routeActive = false) {
  const entries = Object.entries(cost || {});
  if (!routeActive || !entries.length) return { ...(cost || {}) };
  return Object.fromEntries(entries.map(([itemId, qty], index) => [
    itemId,
    Math.max(0, Number(qty || 0) - (index === 0 ? 1 : 0)),
  ]).filter(([, qty]) => qty > 0));
}

function fieldActionStaminaCost(state, actorId, action, baseCost) {
  const equippedCost = staminaCostWithEquipment(state, actorId, action, baseCost);
  return roadCharges(state) > 0 ? Math.max(1, equippedCost - ROAD_STAMINA_REDUCTION) : equippedCost;
}

function specializedActionGains(state, profile) {
  if (profile.id !== 'farm' || irrigationCharges(state) <= 0) return profile.gains;
  return profile.gains.map(([itemId, qty, entryChance]) => (
    itemId === 'grain' ? [itemId, Number(qty || 0) + 1, entryChance] : [itemId, qty, entryChance]
  ));
}

function specializedActionChance(state, actorId, profile, region) {
  const devTools = normalizeDeveloperTools(state?.devTools);
  if (devTools.enabled && devTools.guaranteedSuccess) return 1;
  const baseChance = actionChance(
    state,
    actorId,
    profile.skill,
    profile.baseChance,
    { includeDeveloperBonus: false },
  );
  const exactBonus = devTools.enabled ? Number(devTools.actionBonuses[profile.id] || 0) : 0;
  const preset = difficultyPreset(state);
  const irrigationBonus = profile.id === 'farm' && irrigationCharges(state) > 0 ? IRRIGATION_CHANCE_BONUS : 0;
  return clamp(
    baseChance + exactBonus + irrigationBonus - Number(region?.danger || 0) * 0.008,
    Number(preset.actionChanceFloor ?? 0.08),
    Number(preset.actionChanceCap ?? 0.95),
  );
}

function specializedExpectedGains(state, profile, chance, region) {
  if (!region) return [];
  const context = { action: profile.skill, zoneId: region.zoneId || profile.zoneId, regionId: region.id, region };
  const bonusChance = zoneBonusQuantityChance(state, context);
  return specializedActionGains(state, profile).map(([itemId, qty, entryChance = 1]) => ({
    itemId,
    name: itemName(itemId),
    expected: chance * zoneEntryChance(state, entryChance, context) * (Number(qty || 0) + bonusChance),
  }));
}

export function specializedActionRows(state, actorId, requestedRegionId = '') {
  if (isAnnualMode(state)) return [];
  const current = normalizeState(state);
  const devTools = normalizeDeveloperTools(current.devTools);
  const previewUnlocked = devTools.enabled && devTools.unlockSpecializedActions;
  const precise = hasTechPassive(current, 'FORECAST_DETAIL_UP');
  return SPECIALIZED_ACTION_DEFS.map((profile) => {
    const technology = getTechnology(profile.techId);
    const technologyComplete = Boolean(current.research.completed?.[profile.techId]);
    const unlocked = technologyComplete || previewUnlocked;
    const region = resolveSpecializedActionRegion(current, profile, requestedRegionId);
    const chance = unlocked && region ? specializedActionChance(current, actorId, profile, region) : 0;
    const gains = specializedExpectedGains(current, profile, chance, region);
    const baseLocation = profile.zoneIds.length ? region?.name || '\uD574\uB2F9 \uC9C0\uD615 \uBBF8\uBC1C\uACAC' : '\uC815\uCC29\uC9C0 \uC0DD\uC0B0 \uAD6C\uC5ED';
    const location = profile.id === 'farm' && irrigationCharges(current) > 0
      ? `${baseLocation} · 관개 ${irrigationCharges(current)}회`
      : baseLocation;
    const lockedReason = !unlocked
      ? `${technology?.name || profile.techId} \uC5F0\uAD6C \uD544\uC694`
      : !region
        ? `${profile.zoneIds.join('/')} \uC9C0\uC5ED \uBC1C\uACAC \uD544\uC694`
        : '';
    return {
      ...profile,
      available: unlocked && Boolean(region),
      chance,
      chancePct: Math.round(chance * 100),
      context: location,
      cost: `AP 1 \u00B7 ST ${profile.zoneIds.length
        ? fieldActionStaminaCost(current, actorId, profile.skill, profile.staminaCost)
        : staminaCostWithEquipment(current, actorId, profile.skill, profile.staminaCost)}`,
      devPreview: previewUnlocked && !technologyComplete,
      lockedReason,
      outcome: unlocked && region ? expectedGainText(gains, precise) : lockedReason,
      technologyComplete,
      technologyName: technology?.name || profile.techId,
      unlocked,
    };
  });
}

const ANNUAL_INACTIVE_UTILITY_ACTIONS = new Set(['patrol', 'drill', 'treatment', 'season_plan', 'irrigation', 'road']);

const CIVILIZATION_ACTION_DEFS = [
  { id: 'annual_twine', label: '끈 공동 제작', icon: 'primitive-weave', techId: 'CORDAGE', annualOnly: true, processingOnly: true },
  { id: 'annual_book_craft_guide', label: '제작 안내서 공동 제작', icon: 'primitive-paper', techId: 'BOOKCRAFT', annualOnly: true, processingOnly: true },
  { id: 'annual_book_camp_manual', label: '캠프 운영서 공동 제작', icon: 'primitive-paper', techId: 'BOOKCRAFT', annualOnly: true, processingOnly: true },
  { id: 'survey', label: '지도 답사', icon: 'primitive-survey', techId: 'CARTOGRAPHY', staminaCost: 18, hungerAdd: 3 },
  { id: 'patrol', label: '순찰', icon: 'primitive-patrol', techId: 'MILITARY_TRADITION', staminaCost: 14, hungerAdd: 3 },
  { id: 'drill', label: '훈련 태세', icon: 'primitive-drill', techId: 'MILITARY_TRAINING', staminaCost: 18, hungerAdd: 3 },
  { id: 'treatment', label: '치료', icon: 'primitive-treatment', techId: 'MEDICAL_CORPUS', staminaCost: 8, hungerAdd: 1 },
  { id: 'festival', label: '축제', icon: 'primitive-festival', techId: 'DRAMA', staminaCost: 10, hungerAdd: 2 },
  { id: 'season_plan', label: '계절 대비', icon: 'primitive-season-plan', techId: 'CALENDAR', staminaCost: 10, hungerAdd: 2 },
  { id: 'debate', label: '학술 토론', icon: 'primitive-debate', techId: 'BASIC_PHILOSOPHY', staminaCost: 12, hungerAdd: 2 },
  { id: 'irrigation', label: '관개 정비', icon: 'primitive-irrigation', techId: 'IRRIGATION', staminaCost: 16, hungerAdd: 2 },
  { id: 'kiln', label: '가마 굽기', icon: 'primitive-kiln', techId: 'POTTERY', staminaCost: 12, hungerAdd: 2 },
  { id: 'weave', label: '방직', icon: 'primitive-weave', techId: 'CORDAGE', staminaCost: 12, hungerAdd: 2 },
  { id: 'smelt', label: '제련', icon: 'primitive-smelt', techId: 'BRONZE_WORKING', staminaCost: 18, hungerAdd: 3 },
  { id: 'forge', label: '단조', icon: 'primitive-forge', techId: 'EARLY_IRONWORKING', staminaCost: 18, hungerAdd: 3 },
  { id: 'mill', label: '제분', icon: 'primitive-mill', techId: 'WATERMILL', staminaCost: 12, hungerAdd: 2 },
  { id: 'paper', label: '제지', icon: 'primitive-paper', techId: 'PAPERMAKING', staminaCost: 12, hungerAdd: 2 },
  { id: 'preserve', label: '식량 보존', icon: 'primitive-preserve', techId: 'FOOD_STORAGE', staminaCost: 14, hungerAdd: 2 },
  { id: 'road', label: '도로 정비', icon: 'primitive-road', techId: 'ROAD_BUILDING', staminaCost: 18, hungerAdd: 3 },
  { id: 'trade_route', label: '교역로 개설', icon: 'primitive-trade-route', techId: 'EARLY_CURRENCY', staminaCost: 14, hungerAdd: 2 },
  { id: 'market', label: '시장 거래', icon: 'primitive-market', techId: 'EARLY_CURRENCY', staminaCost: 10, hungerAdd: 1 },
  { id: 'settlement', label: '정착지 확장', icon: 'primitive-settlement', techId: 'SETTLEMENT', staminaCost: 20, hungerAdd: 3 },
  { id: 'voyage', label: '항해 답사', icon: 'primitive-voyage', techId: 'BASIC_SAILING', staminaCost: 20, hungerAdd: 4 },
];

function processingPlanFor(state) {
  return Object.hasOwn(state.tribe || {}, 'processingPlan')
    ? normalizeTribeProcessingPlan(state.tribe.processingPlan) : DEFAULT_TRIBE_PROCESSING_PLAN;
}

function paperInventoryQuantity(inventory) {
  const quantity = Object.hasOwn(inventory || {}, 'paper') ? inventory.paper : 0;
  return typeof quantity === 'number' && Number.isFinite(quantity)
    && quantity >= 0 && quantity <= Number.MAX_SAFE_INTEGER ? quantity : null;
}

function processingInventoryQuantity(inventory, itemId) {
  // Paper is a new resource with no legacy string/boolean stock format.
  if (itemId === 'paper') return paperInventoryQuantity(inventory);
  const quantity = Number(inventory?.[itemId] ?? 0);
  return Number.isFinite(quantity) && quantity >= 0 && quantity <= Number.MAX_SAFE_INTEGER ? quantity : null;
}

function productionGuideInventoryQuantity(inventory, itemId) {
  const quantity = Object.hasOwn(inventory || {}, itemId) ? inventory[itemId] : 0;
  return typeof quantity === 'number' && Number.isFinite(quantity)
    && quantity >= 0 && quantity <= Number.MAX_SAFE_INTEGER ? quantity : null;
}

function productionGuideMaterialRows(state, cost) {
  return Object.entries(cost).map(([id, required]) => {
    const current = productionGuideInventoryQuantity(state.inventory, id);
    return { id, name: itemName(id), current, required, met: current !== null && current >= required };
  });
}

function productionGuideResearchRequirements(state, technologyIds) {
  return [...new Set(technologyIds)].map(technologyId => ({ technologyId,
    name: getTechnology(technologyId)?.name || technologyId,
    completed: Boolean(state.research?.completed?.[technologyId]) }));
}

function educationPlanFor(state) {
  return Object.hasOwn(state.tribe || {}, 'educationPlan')
    ? normalizeTribeEducationPlan(state.tribe.educationPlan) : DEFAULT_TRIBE_EDUCATION_PLAN;
}

function tribeEducationUnlocked(state) {
  return Boolean(normalizeCivics(state.civics, state.research).completed.PUBLIC_EDUCATION);
}

function tribeEducationCalculation(state, tribe) {
  const plan = educationPlanFor(state);
  const scholars = Number(tribe.assignments.scholar || 0);
  const paperStock = paperInventoryQuantity(state.inventory);
  const unlocked = tribeEducationUnlocked(state);
  const civic = civicsSystemStatus(state).unlocked ? activeCivicForState(state) : null;
  const civics = normalizeCivics(state.civics, state.research);
  const progressBefore = civic ? Number(civics.progress[civic.id] || 0) : 0;
  const remaining = civic ? Math.max(0, civic.cost - progressBefore) : 0;
  const blockedReason = state.ended ? '종료된 문명에서는 공교육을 운영하지 않습니다.'
    : !plan.teachers ? '공교육 계획이 꺼져 있습니다.'
      : !unlocked ? '사회 제도 「공교육」을 완료해야 운영할 수 있습니다.'
        : !scholars ? '직접 배치한 기록대 일손이 없습니다.'
          : !civic || !remaining ? '진행 가능한 미완료 사회 제도가 없습니다.'
            : paperStock === null ? '종이 재고 수량을 확인할 수 없어 수업을 중단했습니다.'
              : paperStock < 1 ? '종이가 부족합니다. 가공대의 제지 계획과 나무·섬유 비축을 확인하세요.' : '';
  const teachers = blockedReason ? 0
    : Math.min(plan.teachers, scholars, Math.floor(paperStock), Math.ceil(remaining / 2));
  const requestedPoints = teachers * 2;
  const expectedPoints = Math.min(remaining, requestedPoints);
  const generalScholars = scholars - teachers;
  const statusText = blockedReason || `교원 ${teachers}명 · 종이 ${teachers}장으로 ${civic.name} 최대 +${expectedPoints}CP. 일반 연구 일손 ${generalScholars}명. 목표 잔여 진척·종이·실제 인원 안에서 운영합니다.`;
  return { plan, scholars, paperStock, unlocked, civic, progressBefore, teachers, generalScholars,
    requestedPoints, expectedPoints, blockedReason, statusText };
}

export function configureTribeEducationAction(state, plan) {
  if (state.ended || !isValidTribeEducationPlan(plan)
    || (plan.teachers > 0 && !tribeEducationUnlocked(state))) return state;
  if (educationPlanFor(state).teachers === plan.teachers) return state;
  const selected = normalizeTribeEducationPlan(plan);
  return addLog({ ...state, tribe: { ...state.tribe, educationPlan: selected } }, selected.teachers
    ? `공교육 계획: 기록대 중 교원 최대 ${selected.teachers}명. 다음 아침 기존 종이를 소비해 사회 제도를 연구하며, 수업에 참여한 인원은 일반 기술 연구에서 제외됩니다.`
    : '공교육 계획을 껐습니다. 기록대 배치는 그대로 유지합니다.');
}

export function tribeEducationSummary(state) {
  return tribeEducationSummaryFor(state, normalizeTribeState(state.tribe));
}

export function educationTraditionSummary(state, actorId = '') {
  const tradition = normalizeProjectTradition(state.projectTradition, state);
  const faith = normalizeAncestralFaith(state.ancestralFaith, state);
  const calculation = tribeEducationCalculation(state, normalizeTribeState(state.tribe));
  const { plan, civic, teachers, progressBefore, expectedPoints } = calculation;
  const actor = actorId ? livingActorForAction(state, actorId) : state.party.find(row => Number(row.hp || 0) > 0);
  const pending = tradition.pending;
  const receipt = tradition.lastSettlement;
  const sourceId = faith.active?.founderId || pending?.founderId || (receipt?.kind === 'education' ? receipt.founderId : '') || '';
  const source = sourceId ? ancestralFaithRows(state).find(row => row.founderId === sourceId) : null;
  const enabled = tradition.origin === 'new_run';
  const bonusPoints = civic ? studyContributionBonus(expectedPoints, Math.max(0, civic.cost - progressBefore)) : 0;
  const reason = state.ended ? '종료된 런에서는 교육 전승을 예약할 수 없습니다.'
    : !enabled ? '이전 저장은 교육 전승을 새로 활성화하지 않습니다. 기존 교육과 기록은 유지합니다.'
      : !actor ? '현재 활동 중인 생존 대원을 선택해야 합니다.'
        : Number(state.ap || 0) < 1 ? '예약은 AP를 소비하지 않지만 활동할 행동력 1 이상이 필요합니다.'
          : pending ? '이미 다음 아침의 전승이 예약되어 있습니다. 사업·가공·교육은 하루 한 건을 공유합니다.'
            : tradition.lastReservedDay === state.day ? '사업·가공·교육 전승은 하루 한 건만 예약할 수 있습니다.'
              : faith.origin !== 'new_run' || faith.active?.domain !== 'study' || !(faith.active.remaining >= 1)
                ? '오늘 유효한 연구·회의 가르침 또는 가호의 남은 사용권 1회가 필요합니다.'
                : !source || source.status === 'unconfirmed' ? '전승 제공자의 실제 생애와 기여를 확인할 수 없습니다.'
                  : calculation.blockedReason ? calculation.blockedReason
                    : teachers < 1 || expectedPoints <= 0 ? '실제 교원·기존 종이와 기본 수업 진척이 필요합니다.'
                      : bonusPoints <= 0 ? '기본 수업만으로 대상 제도가 완성되어 추가 전승을 예약하지 않습니다.' : '';
  const nameOf = id => state.founderHistory?.members?.find(row => row.actorId === id)?.name || id;
  const educationPending = pending?.kind === 'education' ? pending : null;
  const educationReceipt = receipt?.kind === 'education' ? receipt : null;
  const pendingText = educationPending
    ? `${educationPending.reservedDay}일차 예약 · ${educationPending.dueDay}일차 아침 · ${getCivic(educationPending.civicId)?.name || educationPending.civicId} · 교원 상한 ${educationPending.teachers}명 · ${nameOf(educationPending.founderId)}. 사용권은 이미 소비했으며 실제 기본 수업 뒤에만 남은 필요량 안에서 전승을 적용합니다. 취소·조건 변경·미실행은 이월·환급하지 않습니다.`
    : pending ? `${pending.dueDay}일차 아침의 다른 전승이 예약되어 있어 교육 전승을 함께 예약할 수 없습니다.` : '';
  const lastSettlementText = educationReceipt
    ? `${educationReceipt.day}일차 교육 전승 · ${getCivic(educationReceipt.civicId || educationReceipt.reservedCivicId)?.name || '대상 없음'} · ${nameOf(educationReceipt.founderId)} · 실제 교원 ${educationReceipt.teachers}명 · 종이 ${educationReceipt.paperSpent}장 · 기본 ${educationReceipt.basePoints} + 전승 ${educationReceipt.bonusPoints}CP. ${educationTraditionReason(educationReceipt.reason)}`
    : receipt ? '직전 전승 정산은 다른 공동 작업입니다. 교육 실기여로 합산하지 않습니다.' : '';
  return { enabled, canReserve: !reason, canCancel: Boolean(!state.ended && actor && state.ap >= 1
      && educationPending && educationPending.reservedDay === state.day), reason,
    costText: '기존 연구·회의 전승 사용권 1회 · 예약 시 선소비 · AP/ST·재료·시간 소모 0 · 보유 AP 1 이상',
    effectText: '바로 다음 아침 같은 교원 상한·같은 제도의 실제 기본 수업 뒤에만 기존 전승 최대 +2CP. 교원마다 지급하지 않으며 다른 제도로 넘기지 않습니다. 사업·가공과 하루 한 건을 공유하고 취소·만료는 무환급입니다.',
    evidenceText: source ? `${source.name}의 실제 연구·회의·외교·공동 운영 기여가 전승의 근거입니다. ${source.status === 'deceased' ? '확인된 사망자의 가호' : '살아 있는 인물의 가르침'}도 같은 한도를 사용합니다.`
      : '실제 연구·회의·외교·공동 운영 공로를 가진 창건자의 당일 연구·회의 전승이 필요합니다.',
    summaryText: state.ended ? '런 종료로 예약을 실행하지 않습니다. 실제 정산 없이 성과를 만들지 않습니다.' : pendingText || reason || '기존 사용권 1회를 다음 아침의 실제 공교육에 예약할 수 있습니다.',
    pending: pending ? { ...pending } : null, pendingText, lastSettlement: educationReceipt ? { ...educationReceipt } : null,
    lastSettlementText, records: (tradition.educationRecords || []).map(row => ({ ...row,
      text: `${getCivic(row.civicId)?.name || row.civicId} · ${nameOf(row.founderId)} · 실제 적용 ${row.applications}회 / 전승 ${row.appliedPoints}CP · ${row.firstDay}~${row.lastDay}일차` })),
    selectedCivicId: civic?.id || '', selectedCivicName: civic?.name || '', selectedTeachers: plan.teachers,
    founderId: source?.founderId || '', founderName: source?.name || '',
    modeLabel: source ? source.status === 'deceased' ? '시조신의 가호' : source.status === 'unconfirmed' ? '제공 인물 확인 불가' : '생전 가르침' : '',
    executorName: actor?.name || '', availableCharges: faith.active?.domain === 'study' ? faith.active.remaining : 0,
    teachers, basePoints: expectedPoints, bonusPoints: reason ? 0 : bonusPoints };
}

export function reserveEducationTraditionAction(state, actorId) {
  const summary = educationTraditionSummary(state, actorId || '');
  if (!livingActorForAction(state, actorId)) return addLog(state, '현재 활동 중인 생존 대원을 선택해야 합니다.');
  if (!summary.canReserve) return addLog(state, summary.reason);
  const paid = consumeAncestralFavor(state, 'study', { attempted: true });
  const reserved = reserveEducationTradition(paid,
    { civicId: summary.selectedCivicId, teachers: summary.selectedTeachers, founderId: summary.founderId });
  if (reserved === paid) return state;
  return addLog(reserved, `${summary.founderName}의 연구·회의 전승 1회를 ${summary.selectedCivicName} 공교육의 ${state.day + 1}일차 아침에 예약했습니다. 사용권은 선소비하며 실제 기본 수업에만 전승을 적용합니다. 취소·만료는 무환급입니다.`);
}

export function cancelEducationTraditionAction(state, actorId) {
  const summary = educationTraditionSummary(state, actorId || '');
  if (!livingActorForAction(state, actorId) || !summary.canCancel) return state;
  return addLog(settleEducationTradition(state, { cancelled: true }),
    '교육 전승 예약을 취소했습니다. 사용권과 오늘의 예약 기회는 환급하지 않습니다. AP·ST·재료·시간은 추가 소비하지 않습니다.');
}

function tribeEducationSummaryFor(state, tribe) {
  const calculation = tribeEducationCalculation(state, tribe);
  const { plan, scholars, paperStock, unlocked, civic, teachers, generalScholars,
    requestedPoints, expectedPoints, blockedReason, statusText } = calculation;
  const receipt = tribe.lastProduction?.education || null;
  const receiptText = receipt
    ? `${productionReceiptPeriod(state)} 공교육 · 교원 ${receipt.teachers}/${receipt.teachersRequested}명 · 종이 ${receipt.spent.paper || 0}장 소비 · ${getCivic(receipt.civicId)?.name || '대상 없음'} 실제 +${receipt.appliedPoints}CP · 일반 연구 일손 ${receipt.generalScholars}명 · ${receipt.reason}`
    : '이전 공교육 정산 미기록';
  return { plan: { ...plan }, unlocked, canConfigure: !state.ended, scholars, teachers, generalScholars,
    paperStock, requestedPoints, expectedPoints, civicId: civic?.id || '', civicName: civic?.name || '',
    materialRows: [{ id: 'paper', name: itemName('paper'), current: productionGuideInventoryQuantity(state.inventory, 'paper'),
      required: null, supplyOnly: true }], researchRequirements: [],
    blockedReason, statusText, receipt, receiptText,
    timingText: isAnnualMode(state)
      ? '현재 배치와 기존 종이만의 연간 전망입니다. 다음 연간 정산의 건설 후 일반 기록대 연구 전에, 실제 교원 1명이 종이 1장을 소비해 최대 2CP를 생산합니다. 뒤에 가공한 종이는 다음 연간 운영부터 쓰며 개인 AP·ST는 소비하지 않습니다.'
      : '현재 배치와 기존 종이 비축만으로 계산한 전망입니다. 다음 아침 건설 후, 일반 기록대 연구 전에 실제로 정산합니다. 교원 1명은 종이 1장을 소비해 최대 2CP를 생산하며, 남은 진척만 적용합니다. 같은 아침 뒤에 가공한 종이는 다음 날부터 사용합니다. 개인 AP·ST는 소비하지 않습니다.' };
}

function settleTribeEducation(state, tribe) {
  const calculation = tribeEducationCalculation(state, tribe);
  const { plan, scholars, paperStock, civic, progressBefore, teachers, requestedPoints } = calculation;
  // Disabled plans preserve the old labor allocation and do not invent history.
  const pending = state.projectTradition?.pending?.kind === 'education' ? state.projectTradition.pending : null;
  if (!plan.teachers) return { state: pending ? settleEducationTradition(state) : state, teachers: 0, receipt: null };
  let next = teachers ? addCivicProgress(state, civic.id, requestedPoints, '공교육', { silent: true }) : state;
  const baseAfter = civic ? Number(normalizeCivics(next.civics, next.research).progress[civic.id] || 0) : 0;
  const basePoints = Math.max(0, baseAfter - progressBefore);
  const actualTeachers = basePoints > 0 ? teachers : 0;
  if (actualTeachers) next = { ...next, inventory: { ...next.inventory, paper: paperStock - actualTeachers } };
  const traditionArgs = { civicId: civic?.id || '', teachersRequested: plan.teachers, teachers: actualTeachers,
    paperSpent: actualTeachers, basePoints, progressBefore, remainingNeed: civic ? Math.max(0, civic.cost - progressBefore) : 0 };
  const eligibleBonus = pending ? educationTraditionBonus(next, traditionArgs) : 0;
  if (eligibleBonus > 0) next = addCivicProgress(next, civic.id, STUDY_BONUS_POINTS, '선조의 공교육 전승', { silent: true });
  const progressAfter = civic ? Number(normalizeCivics(next.civics, next.research).progress[civic.id] || 0) : 0;
  const bonusPoints = Math.max(0, progressAfter - baseAfter);
  const appliedPoints = Math.max(0, progressAfter - progressBefore);
  if (pending) next = settleEducationTradition(next, { ...traditionArgs, bonusPoints, progressAfter });
  const receipt = { teachersRequested: plan.teachers, scholarsAvailable: scholars,
    teachers: actualTeachers, generalScholars: scholars - actualTeachers, civicId: civic?.id || '',
    progressBefore, progressAfter, requestedPoints: actualTeachers ? requestedPoints + bonusPoints : 0, appliedPoints,
    paperBefore: paperStock, paperAfter: actualTeachers ? paperStock - actualTeachers : paperStock,
    spent: actualTeachers ? { paper: actualTeachers } : {},
    reason: actualTeachers ? calculation.statusText
      : calculation.blockedReason || '실제 진척을 적용하지 못해 종이를 소비하지 않고 기록대 일손을 일반 연구로 돌렸습니다.',
    ...(pending ? { basePoints, traditionPoints: bonusPoints, traditionFounderId: pending.founderId } : {}) };
  return { state: next, teachers: actualTeachers, receipt };
}

// Preview current stock only. The same calculation runs on the actual stock
// remaining after all existing morning work and communal/household meals.
function tribeProcessingCalculation(state, tribe = normalizeTribeState(state.tribe)) {
  const plan = processingPlanFor(state);
  const workers = Number(tribe.assignments.artisan || 0);
  const recipe = PRODUCTION_ACTION_RECIPES[plan.actionId];
  const profile = CIVILIZATION_ACTION_DEFS.find(row => row.id === plan.actionId);
  const outputItemId = recipe?.reward[0]?.[0] || '';
  const outputQuantity = Number(recipe?.reward[0]?.[1] || 0);
  const currentStock = processingInventoryQuantity(state.inventory, outputItemId);
  const materials = recipe ? Object.fromEntries(Object.keys(recipe.cost).map(id =>
    [id, processingInventoryQuantity(state.inventory, id)])) : {};
  const invalidMaterial = Object.keys(materials).find(id => materials[id] === null);
  const blockedReason = state.ended ? '종료된 문명에서는 공동체 가공을 실행하지 않습니다.'
    : !recipe ? '가공 계획이 꺼져 있습니다.'
      : profile?.annualOnly && !isAnnualMode(state) ? '연간 공동체 운영에서만 실행할 수 있는 가공입니다.'
      : currentStock === null ? `${itemName(outputItemId)} 재고 수량을 확인할 수 없어 가공을 중단했습니다.`
        : invalidMaterial ? `${itemName(invalidMaterial)} 재료 재고 수량이 유효하지 않아 가공을 중단했습니다.`
      : !state.research?.completed?.SETTLEMENT ? '정착 연구가 필요합니다.'
        : !state.research?.completed?.[profile.techId] ? `${getTechnology(profile.techId)?.name || profile.techId} 연구가 필요합니다.`
          : workers <= 0 ? '직접 배치한 가공대 일손이 없습니다.'
            : currentStock >= plan.targetStock ? '목표 재고에 도달했습니다.' : '';
  const materialBatches = recipe && !invalidMaterial ? Math.min(...Object.entries(recipe.cost).map(([id, quantity]) =>
    Math.floor(materials[id] / quantity))) : 0;
  const neededBatches = outputQuantity > 0 && currentStock !== null ? Math.max(0, Math.ceil((plan.targetStock - currentStock) / outputQuantity)) : 0;
  const safeStockBatches = outputQuantity > 0 && currentStock !== null ? Math.max(0, Math.floor((Number.MAX_SAFE_INTEGER - currentStock) / outputQuantity)) : 0;
  const batches = blockedReason ? 0 : Math.max(0, Math.min(workers, materialBatches, neededBatches, safeStockBatches));
  const stockAfter = currentStock + batches * outputQuantity;
  let reason = blockedReason;
  if (!reason && stockAfter >= plan.targetStock) {
    const rounded = stockAfter > plan.targetStock ? `, 묶음 생산으로 ${stockAfter - plan.targetStock}개 초과` : '';
    reason = `${batches}묶음 생산. 목표 ${plan.targetStock}개 도달: ${currentStock}→${stockAfter}개${rounded}.`;
  }
  if (!reason) {
    const limits = [];
    const constrained = Object.entries(recipe.cost).filter(([id, quantity]) =>
      materials[id] - quantity * batches < quantity);
    if (constrained.length) limits.push(`재료 부족: ${constrained.map(([id, quantity]) =>
      `${itemName(id)} 잔여 ${materials[id] - quantity * batches}개(다음 묶음 ${quantity}개 필요)`).join(', ')}`);
    if (batches === workers) limits.push(`${isAnnualMode(state) ? '연간' : '하루'} 일손 한도: 가공대 ${workers}명 × 1묶음`);
    if (batches === safeStockBatches) limits.push('안전한 재고 수량 한도로 추가 묶음 중단');
    reason = `${batches}묶음 생산. ${limits.join(' · ')}.`;
  }
  return { plan, workers, recipe, profile, outputItemId, outputQuantity, currentStock, batches, reason, blockedReason,
    available: Boolean(recipe && (!profile?.annualOnly || isAnnualMode(state))
      && state.research?.completed?.SETTLEMENT && state.research?.completed?.[profile.techId]),
    quantityValid: currentStock !== null && !invalidMaterial, materialBatches, neededBatches, safeStockBatches };
}

export function configureTribeProcessAction(state, plan) {
  if (state.ended || !isValidTribeProcessingPlan(plan)) return state;
  const current = processingPlanFor(state);
  if (current.actionId === plan.actionId && current.targetStock === plan.targetStock) return state;
  const selected = normalizeTribeProcessingPlan(plan);
  const label = CIVILIZATION_ACTION_DEFS.find(row => row.id === selected.actionId)?.label;
  return addLog({ ...state, tribe: { ...state.tribe, processingPlan: selected } }, selected.actionId
    ? `공동체 가공 계획: ${label} · 목표 재고 ${selected.targetStock}개. 직접 배치한 가공대가 다음 아침 실제 재료로 집행합니다.`
    : '공동체 가공 계획을 껐습니다. 가공대 수동 배치는 그대로 유지합니다.');
}

export function tribeProcessingSummary(state) {
  return tribeProcessingSummaryFor(state, normalizeTribeState(state.tribe));
}

function tribeProcessingSummaryFor(state, tribe) {
  const calculation = tribeProcessingCalculation(state, tribe);
  const { plan, workers, recipe, currentStock, batches, outputQuantity, reason } = calculation;
  const options = CIVILIZATION_ACTION_DEFS.filter(row => PRODUCTION_ACTION_RECIPES[row.id]
    && (!row.annualOnly || isAnnualMode(state))).map(profile => {
    const actual = PRODUCTION_ACTION_RECIPES[profile.id];
    const unlocked = Boolean(state.research?.completed?.SETTLEMENT && state.research?.completed?.[profile.techId]);
    return { id: profile.id, label: profile.label, unlocked,
      lockedReason: unlocked ? '' : !state.research?.completed?.SETTLEMENT ? '정착 연구가 필요합니다.'
        : `${getTechnology(profile.techId)?.name || profile.techId} 연구가 필요합니다.`,
      costText: formatRequires(actual.cost), outputText: formatGains(actual.reward),
      materialRows: productionGuideMaterialRows(state, actual.cost),
      researchRequirements: productionGuideResearchRequirements(state, ['SETTLEMENT', profile.techId]),
      outputItemId: actual.reward[0][0], outputQuantity: actual.reward[0][1] };
  });
  const selected = options.find(option => option.id === plan.actionId);
  const acquisitionActions = isAnnualMode(state) ? [] : SPECIALIZED_ACTION_DEFS.map(profile => ({ id: profile.id, label: profile.label,
    zoneIds: [...profile.zoneIds], gains: profile.gains.map(gain => [...gain]),
    researchRequirements: productionGuideResearchRequirements(state, [profile.techId]) }));
  const receipt = state.tribe?.lastProduction?.processing || null;
  const receiptProfile = receipt ? CIVILIZATION_ACTION_DEFS.find(row => row.id === receipt.actionId) : null;
  const receiptText = receipt
    ? `${productionReceiptPeriod(state)} ${receiptProfile?.label || '공동체 가공'} · 가공대 ${receipt.workers}명 · ${receipt.batches}묶음${receipt.bonusBatches ? ` (기본 ${receipt.batches - receipt.bonusBatches} + 전승 ${receipt.bonusBatches})` : ''} · 투입 ${formatRequires(receipt.spent)} · 산출 ${formatGains(Object.entries(receipt.gains))} · ${receipt.reason}`
    : '이전 가공 정산 미기록';
  return { plan: { ...plan }, options, workers, currentStock,
    materialRows: selected?.materialRows || [], researchRequirements: selected?.researchRequirements || [], acquisitionActions,
    costText: recipe ? formatRequires(recipe.cost) : '', outputText: recipe ? formatGains(recipe.reward) : '',
    expectedBatches: batches, expectedOutput: batches * outputQuantity,
    canConfigure: !state.ended, blockedReason: batches > 0 ? '' : reason, statusText: reason,
    timingText: isAnnualMode(state)
      ? '현재 실제 재고만의 연간 가공 전망입니다. 다음 연간 생산·건설·교육·연구·전체 인구 배식 뒤 가공대 1명당 최대 1묶음을 집행합니다. 전승 추가 1묶음도 재료 전액을 소비하며 개인 AP·ST는 쓰지 않습니다.'
      : '현재 재고만의 미리보기입니다. 다음 아침 원재료 생산·건설·연구·공동체와 가구 배식 후 남은 실제 재료로 집행합니다. 가공대 1명당 하루 최대 1묶음이며, 전승 예약은 추가 재료를 전액 지불해 최대 1묶음을 더 생산합니다. 묶음 생산으로 목표를 조금 넘을 수 있습니다. 개인 AP·ST를 쓰지 않습니다.',
    receipt, receiptText,
    ...(isAnnualMode(state) ? { annualMode: true, communitySources: annualCommunitySupplySources(state) } : {}) };
}

function settleTribeProcessing(state) {
  const calculation = tribeProcessingCalculation(state);
  const { plan, workers, recipe, currentStock, batches: baseBatches, outputItemId } = calculation;
  const hasProcessingReservation = state.projectTradition?.pending?.kind === 'processing';
  const traditionArgs = { actionId: plan.actionId, targetStock: plan.targetStock, workers, baseBatches,
    available: calculation.available, quantityValid: calculation.quantityValid,
    materialBatches: calculation.materialBatches, neededBatches: calculation.neededBatches, safeStockBatches: calculation.safeStockBatches };
  // Off plans preserve the old economy and do not fabricate historic receipts.
  if (!plan.actionId) return hasProcessingReservation ? settleProcessingTradition(state, traditionArgs) : state;
  const bonusBatches = !hasProcessingReservation || calculation.blockedReason ? 0 : processingTraditionBonus(state, traditionArgs);
  const batches = baseBatches + bonusBatches;
  const spent = batches ? Object.fromEntries(Object.entries(recipe.cost).map(([id, count]) => [id, count * batches])) : {};
  const gains = batches ? Object.fromEntries(recipe.reward.map(([id, count]) => [id, count * batches])) : {};
  const inventory = batches ? addItems(spendResources(state.inventory, spent), Object.entries(gains)) : state.inventory;
  const stockAfter = processingInventoryQuantity(inventory, outputItemId);
  const reason = bonusBatches ? `${batches}묶음 생산: 기본 ${baseBatches} + 전승 1. 추가 재료를 전액 지불했습니다. ${stockAfter >= plan.targetStock ? `목표 ${plan.targetStock}개에 도달했습니다.` : isAnnualMode(state) ? '연간 기본 작업과 예약 전승 1회 한도입니다.' : '하루 기본 작업과 예약 전승 1회 한도입니다.'}` : calculation.reason;
  const processing = { actionId: plan.actionId, targetStock: plan.targetStock, workers, batches,
    stockBefore: currentStock, stockAfter, spent, gains, reason, ...(bonusBatches ? { bonusBatches } : {}) };
  const next = { ...state, inventory, tribe: { ...state.tribe,
    lastProduction: { ...state.tribe.lastProduction, processing } } };
  return hasProcessingReservation ? settleProcessingTradition(next, { ...traditionArgs, bonusBatches, batches,
    stockBefore: currentStock, stockAfter, spent, gains }) : next;
}

function surveyCandidates(state) {
  const exploration = normalizeExplorationState(state.exploration);
  const selected = getRegion(exploration.selectedRegionId) || getRegion('camp-heart');
  const direct = (selected?.neighbors || [])
    .map((regionId) => getRegion(regionId))
    .filter((region) => region && !exploration.revealed?.[region.id]);
  if (direct.length) return direct;
  return WORLD_REGIONS.filter((region) => (
    !exploration.revealed?.[region.id]
    && region.neighbors.some((neighborId) => exploration.revealed?.[neighborId])
  ));
}

function voyageCandidates(state) {
  const exploration = normalizeExplorationState(state.exploration);
  const reachableIds = new Set(
    WORLD_REGIONS
      .filter((region) => region.zoneId === 'river' && exploration.revealed?.[region.id])
      .flatMap((region) => region.neighbors || []),
  );
  return WORLD_REGIONS.filter((region) => reachableIds.has(region.id) && !exploration.revealed?.[region.id]);
}

function consumePatrolCharge(state) {
  const exploration = normalizeExplorationState(state.exploration);
  if (Number(exploration.patrolCharges || 0) <= 0) return state;
  return {
    ...state,
    exploration: { ...exploration, patrolCharges: Math.max(0, Number(exploration.patrolCharges || 0) - 1) },
  };
}

function consumeDrillCharge(state) {
  const exploration = normalizeExplorationState(state.exploration);
  if (Number(exploration.drillCharges || 0) <= 0) return state;
  return {
    ...state,
    exploration: { ...exploration, drillCharges: Math.max(0, Number(exploration.drillCharges || 0) - 1) },
  };
}

function consumeIrrigationCharge(state) {
  const exploration = normalizeExplorationState(state.exploration);
  if (Number(exploration.irrigationCharges || 0) <= 0) return state;
  return {
    ...state,
    exploration: { ...exploration, irrigationCharges: Math.max(0, Number(exploration.irrigationCharges || 0) - 1) },
  };
}

function consumeRoadCharge(state) {
  const exploration = normalizeExplorationState(state.exploration);
  if (Number(exploration.roadCharges || 0) <= 0) return state;
  return {
    ...state,
    exploration: { ...exploration, roadCharges: Math.max(0, Number(exploration.roadCharges || 0) - 1) },
  };
}

export function utilityActionRows(state, actorId) {
  const current = normalizeState(state);
  const actor = getActor(current, actorId);
  const previewUnlocked = current.devTools.enabled && current.devTools.unlockSpecializedActions;
  const candidates = surveyCandidates(current);
  const voyageTargets = voyageCandidates(current);
  const foodStock = tribeFoodStock(current.inventory);
  const patrolCharges = Number(current.exploration.patrolCharges || 0);
  const activeIrrigationCharges = irrigationCharges(current);
  const activeSeasonPlanCharges = seasonPlanCharges(current);
  const activeDrillCharges = drillCharges(current);
  const activeRoadCharges = roadCharges(current);
  const activeTradeRouteCharges = tradeRouteCharges(current);
  const settlementLevel = Math.min(SETTLEMENT_MAX_LEVEL, Math.max(0, Number(current.tribe.settlementLevel || 0)));
  const civic = activeCivicForState(current);
  const { technology: selectedTechnology, civic: debateCivic } = debateTargetsForState(current);
  const marketOffer = marketExchangeOffer(current);

  return CIVILIZATION_ACTION_DEFS.filter(profile => !profile.processingOnly
    && (!isAnnualMode(current) || !ANNUAL_INACTIVE_UTILITY_ACTIONS.has(profile.id))).map((profile) => {
    const technology = getTechnology(profile.techId) || getCivic(profile.techId);
    const technologyComplete = Boolean(current.research.completed?.[profile.techId]);
    const unlocked = technologyComplete || previewUnlocked;
    let requirementMet = true;
    let lockedReason = '';
    let context = technology?.name || profile.techId;
    let outcome = '';
    let materialText = '';

    // 수동 식량 보존은 기존 표시와 전용 행동 경로를 유지한다.
    const productionRecipe = profile.id === 'preserve' ? null : PRODUCTION_ACTION_RECIPES[profile.id];
    if (productionRecipe) {
      const materialsReady = hasResources(current.inventory, productionRecipe.cost);
      const outputItemId = productionRecipe.reward[0]?.[0] || '';
      requirementMet = materialsReady;
      lockedReason = materialsReady ? '' : `재료 부족: ${formatRequires(productionRecipe.cost)}`;
      context = `${productionRecipe.context} · ${itemName(outputItemId)} ${Number(current.inventory[outputItemId] || 0)}개 보유`;
      outcome = `${formatGains(productionRecipe.reward)} 생산`;
      materialText = formatRequires(productionRecipe.cost);
    } else if (profile.id === 'settlement') {
      const cost = settlementActionCost(settlementLevel);
      const materialsReady = hasResources(current.inventory, cost);
      requirementMet = settlementLevel < SETTLEMENT_MAX_LEVEL && materialsReady;
      lockedReason = settlementLevel >= SETTLEMENT_MAX_LEVEL
        ? '정착지가 이미 최대 단계입니다.'
        : !materialsReady
          ? `재료 부족: ${formatRequires(cost)}`
          : '';
      context = `정착지 Lv.${settlementLevel}/${SETTLEMENT_MAX_LEVEL} · 수용력 ${tribeCapacity(current)}명`;
      outcome = `정착지 Lv.${Math.min(SETTLEMENT_MAX_LEVEL, settlementLevel + 1)} · 부족 수용력 +2 · 사기 +4`;
      materialText = formatRequires(cost);
    } else if (profile.id === 'voyage') {
      const materialsReady = hasResources(current.inventory, VOYAGE_ACTION_COST);
      requirementMet = voyageTargets.length > 0 && materialsReady;
      lockedReason = voyageTargets.length <= 0
        ? '발견 가능한 물길 인접 지역이 없습니다.'
        : !materialsReady
          ? `재료 부족: ${formatRequires(VOYAGE_ACTION_COST)}`
          : '';
      context = `${voyageTargets.length}개 물길 인접 미답 지역`;
      outcome = `미답 지역 1곳 발견 · ${formatGains(VOYAGE_REWARD)} · 발견 보상`;
      materialText = formatRequires(VOYAGE_ACTION_COST);
    } else if (profile.id === 'survey') {
      requirementMet = candidates.length > 0;
      lockedReason = requirementMet ? '' : '모든 접경 지역을 발견했습니다.';
      context = `${candidates.length}개 접경 후보`;
      outcome = requirementMet ? '미탐사 지역 1곳 발견 · 발견 보상 획득' : lockedReason;
    } else if (profile.id === 'patrol') {
      requirementMet = patrolCharges < 2;
      lockedReason = requirementMet ? '' : '경계 태세가 이미 최대입니다.';
      context = `경계 태세 ${patrolCharges}/2`;
      outcome = '다음 현장 행동 2회 · 피해 -4';
    } else if (profile.id === 'drill') {
      requirementMet = activeDrillCharges < DRILL_MAX_CHARGES && foodStock >= DRILL_FOOD_COST;
      lockedReason = activeDrillCharges >= DRILL_MAX_CHARGES
        ? '훈련 태세가 이미 최대입니다.'
        : foodStock < DRILL_FOOD_COST
          ? `식량 ${DRILL_FOOD_COST}단위가 필요합니다.`
          : '';
      context = `훈련 태세 ${activeDrillCharges}/${DRILL_MAX_CHARGES}`;
      outcome = `다음 사냥 계열 ${DRILL_MAX_CHARGES}회 · 성공률 +${Math.round(DRILL_CHANCE_BONUS * 100)}%p · 피해 -${DRILL_DAMAGE_REDUCTION}`;
      materialText = `식량 ${DRILL_FOOD_COST}`;
    } else if (profile.id === 'treatment') {
      const needsCare = Number(actor?.hp || 0) < 100 || Number(actor?.bodyTemp ?? 37) < 36.8;
      const hasHerb = Number(current.inventory.herb || 0) >= 1;
      requirementMet = needsCare && hasHerb;
      lockedReason = !needsCare ? '선택 대원에게 치료가 필요하지 않습니다.' : !hasHerb ? '약초 1개가 필요합니다.' : '';
      context = actor?.name || '선택 대원';
      outcome = 'HP +24 · 체온 +0.4도';
      materialText = '약초 1';
    } else if (profile.id === 'festival') {
      requirementMet = foodStock >= 3;
      lockedReason = requirementMet ? '' : '식량 3단위가 필요합니다.';
      context = civic ? `목표 제도 ${civic.name}` : '공동체 결속';
      outcome = `부족 사기 +14${civic ? ' · 목표 제도 +5CP' : ''}`;
      materialText = '식량 3';
    } else if (profile.id === 'season_plan') {
      const materialsReady = hasResources(current.inventory, SEASON_PLAN_ACTION_COST);
      requirementMet = activeSeasonPlanCharges < SEASON_PLAN_MAX_CHARGES && materialsReady;
      lockedReason = activeSeasonPlanCharges >= SEASON_PLAN_MAX_CHARGES
        ? '계절 대비가 이미 최대입니다.'
        : !materialsReady
          ? `재료 부족: ${formatRequires(SEASON_PLAN_ACTION_COST)}`
          : '';
      context = `계절 대비 ${activeSeasonPlanCharges}/${SEASON_PLAN_MAX_CHARGES}`;
      outcome = `다음 야영 ${SEASON_PLAN_MAX_CHARGES}회 · 추위 피해 ${Math.round((1 - SEASON_PLAN_WEATHER_MULTIPLIER) * 100)}% 감소`;
      materialText = formatRequires(SEASON_PLAN_ACTION_COST);
    } else if (profile.id === 'debate') {
      requirementMet = Boolean(selectedTechnology || debateCivic);
      lockedReason = requirementMet ? '' : '진행할 기술 또는 사회 제도가 없습니다.';
      context = [selectedTechnology?.name, debateCivic?.name].filter(Boolean).join(' · ') || '연구 목표 없음';
      outcome = `기술 +${selectedTechnology ? DEBATE_RESEARCH_POINTS : 0}RP · 사회 제도 +${debateCivic ? DEBATE_CIVIC_POINTS : 0}CP`;
    } else if (profile.id === 'irrigation') {
      const materialsReady = hasResources(current.inventory, IRRIGATION_ACTION_COST);
      requirementMet = activeIrrigationCharges < IRRIGATION_MAX_CHARGES && materialsReady;
      lockedReason = activeIrrigationCharges >= IRRIGATION_MAX_CHARGES
        ? '관개 효과가 이미 최대입니다.'
        : !materialsReady
          ? `재료 부족: ${formatRequires(IRRIGATION_ACTION_COST)}`
          : '';
      context = `관개 효과 ${activeIrrigationCharges}/${IRRIGATION_MAX_CHARGES}`;
      outcome = `다음 농업 ${IRRIGATION_MAX_CHARGES}회 · 성공률 +${Math.round(IRRIGATION_CHANCE_BONUS * 100)}%p · 곡물 +1`;
      materialText = formatRequires(IRRIGATION_ACTION_COST);
    } else if (profile.id === 'preserve') {
      const materialsReady = hasResources(current.inventory, FOOD_PRESERVATION_COST);
      requirementMet = materialsReady;
      lockedReason = materialsReady ? '' : `재료 부족: ${formatRequires(FOOD_PRESERVATION_COST)}`;
      context = `보존식 ${Number(current.inventory.packed_ration || 0)}개 보유`;
      outcome = `${itemName('packed_ration')} 1 · 허기 -${foodNutritionValue(current, 'packed_ration')}`;
      materialText = formatRequires(FOOD_PRESERVATION_COST);
    } else if (profile.id === 'road') {
      const materialsReady = hasResources(current.inventory, ROAD_ACTION_COST);
      requirementMet = activeRoadCharges < ROAD_MAX_CHARGES && materialsReady;
      lockedReason = activeRoadCharges >= ROAD_MAX_CHARGES
        ? '도로 효과가 이미 최대입니다.'
        : !materialsReady
          ? `재료 부족: ${formatRequires(ROAD_ACTION_COST)}`
          : '';
      context = `정비된 도로 ${activeRoadCharges}/${ROAD_MAX_CHARGES}`;
      outcome = `다음 현장 행동 ${ROAD_MAX_CHARGES}회 · ST -${ROAD_STAMINA_REDUCTION}`;
      materialText = formatRequires(ROAD_ACTION_COST);
    } else if (profile.id === 'market') {
      requirementMet = Boolean(marketOffer);
      lockedReason = marketOffer ? '' : '교환 가능한 잉여품이 없습니다. 토기·직물·금속 주괴·보존식·수지·가죽을 준비하세요.';
      context = marketOffer
        ? `${formatRequires(marketOffer.cost)} → ${formatGains(marketOffer.reward)}`
        : '잉여 생산품을 부족한 기초 자원으로 교환';
      outcome = marketOffer ? `즉시 ${formatGains(marketOffer.reward)} 획득` : lockedReason;
      materialText = marketOffer ? `제공 ${formatRequires(marketOffer.cost)}` : '';
    } else if (profile.id === 'trade_route') {
      const materialsReady = hasResources(current.inventory, TRADE_ROUTE_ACTION_COST);
      requirementMet = activeTradeRouteCharges < TRADE_ROUTE_MAX_CHARGES && materialsReady;
      lockedReason = activeTradeRouteCharges >= TRADE_ROUTE_MAX_CHARGES
        ? '교역로 효과가 이미 최대입니다.'
        : !materialsReady
          ? `재료 부족: ${formatRequires(TRADE_ROUTE_ACTION_COST)}`
          : '';
      context = `교역로 효과 ${activeTradeRouteCharges}/${TRADE_ROUTE_MAX_CHARGES}`;
      outcome = `다음 성공 교역 ${TRADE_ROUTE_MAX_CHARGES}회 · 첫 요구 자원 -1 · 관계 +${TRADE_ROUTE_RELATION_BONUS}`;
      materialText = formatRequires(TRADE_ROUTE_ACTION_COST);
    }

    if (!unlocked) lockedReason = `${technology?.name || profile.techId} 연구 필요`;
    return {
      ...profile,
      available: unlocked && requirementMet && (!isAnnualMode(current) || (!current.ended && current.ap > 0)),
      context,
      staminaCost: isAnnualMode(current) ? 0 : profile.staminaCost,
      hungerAdd: isAnnualMode(current) ? 0 : profile.hungerAdd,
      cost: `AP 1 · ST ${isAnnualMode(current) ? 0 : profile.staminaCost}${materialText ? ` · ${materialText}` : ''}`,
      lockedReason,
      outcome,
      technologyComplete,
      technologyName: technology?.name || profile.techId,
      unlocked,
    };
  });
}

export function runUtilityAction(state, actorId, actionId, options = {}) {
  if (isAnnualMode(state) && ANNUAL_INACTIVE_UTILITY_ACTIONS.has(actionId)) return state;
  if (!livingActorForAction(state, actorId)) {
    return addLog(state, '활동 중인 생존 대원만 문명 운영 행동을 할 수 있습니다.');
  }
  const current = normalizeState(state);
  if (current.ended || Number(current.ap || 0) <= 0) return addLog(current, '행동할 AP가 부족합니다.');
  const profile = CIVILIZATION_ACTION_DEFS.find((row) => row.id === actionId);
  if (!profile) return addLog(current, '알 수 없는 문명 운영 행동입니다.');
  const row = utilityActionRows(current, actorId).find((candidate) => candidate.id === actionId);
  if (!row?.available) return addLog(current, `${profile.label}: ${row?.lockedReason || '해금 조건 부족'}.`);

  const rng = options.rng || Math.random;
  const actor = getActor(current, actorId);
  let next = current;
  // 공동 가공은 같은 재료 정의를 공유하되 수동 행동의 기존 처리를 대체하지 않는다.
  const productionRecipe = profile.id === 'preserve' ? null : PRODUCTION_ACTION_RECIPES[profile.id];
  if (productionRecipe) {
    next = {
      ...next,
      inventory: addItems(spendResources(next.inventory, productionRecipe.cost), productionRecipe.reward),
    };
    next = addLog(next, `${actor.name}의 ${profile.label} 완료. ${formatRequires(productionRecipe.cost)}을 가공해 ${formatGains(productionRecipe.reward)}을 생산했습니다.`);
  } else if (profile.id === 'settlement') {
    const tribe = normalizeTribeState(next.tribe);
    const level = Math.min(SETTLEMENT_MAX_LEVEL, Number(tribe.settlementLevel || 0) + 1);
    const cost = settlementActionCost(tribe.settlementLevel);
    next = {
      ...next,
      inventory: spendResources(next.inventory, cost),
      tribe: {
        ...tribe,
        settlementLevel: level,
        morale: clamp(Number(tribe.morale || 0) + 4, 0, 100),
      },
    };
    next = addLog(next, `${actor.name}의 정착지 확장 완료. ${formatRequires(cost)}을 사용해 정착지 Lv.${level}을 달성했습니다. 부족 수용력 +2, 사기 +4.`);
  } else if (profile.id === 'voyage') {
    const targets = voyageCandidates(current);
    const index = Math.min(targets.length - 1, Math.floor(clamp(Number(rng()), 0, 0.999999) * targets.length));
    const discovered = targets[index];
    const rewards = [...VOYAGE_REWARD, ...(discovered.discoveryReward || [])];
    next = {
      ...next,
      inventory: addItems(spendResources(next.inventory, VOYAGE_ACTION_COST), rewards),
      exploration: {
        ...next.exploration,
        revealed: { ...next.exploration.revealed, [discovered.id]: true },
        lastDiscoveredId: discovered.id,
        discoverySerial: Number(next.exploration.discoverySerial || 0) + 1,
      },
    };
    next = addLog(next, `${actor.name}의 항해 답사 완료. ${discovered.name}을 발견하고 ${formatGains(rewards)}을 확보했습니다.`);
    next = contactRivalTribeForRegion(next, discovered.id);
  } else if (profile.id === 'survey') {
    const candidates = surveyCandidates(current);
    const index = Math.min(candidates.length - 1, Math.floor(clamp(Number(rng()), 0, 0.999999) * candidates.length));
    const discovered = candidates[index];
    const rewards = discovered.discoveryReward || [];
    next = {
      ...next,
      inventory: addItems(next.inventory, rewards),
      exploration: {
        ...next.exploration,
        revealed: { ...next.exploration.revealed, [discovered.id]: true },
        lastDiscoveredId: discovered.id,
        discoverySerial: Number(next.exploration.discoverySerial || 0) + 1,
      },
    };
    next = addLog(next, `${actor.name}의 지도 답사로 새 지역을 발견했습니다: ${discovered.name}. ${discovered.landmark}${rewards.length ? ` · 발견 보상 ${formatGains(rewards)}` : ''}.`);
    next = contactRivalTribeForRegion(next, discovered.id);
  } else if (profile.id === 'patrol') {
    next = { ...next, exploration: { ...next.exploration, patrolCharges: 2 } };
    next = addLog(next, `${actor.name}의 순찰로 경계 태세를 갖췄습니다. 다음 현장 행동 2회의 피해가 4 감소합니다.`);
  } else if (profile.id === 'drill') {
    const food = consumeTribeFood(next.inventory, DRILL_FOOD_COST);
    next = {
      ...next,
      inventory: food.inventory,
      exploration: { ...next.exploration, drillCharges: DRILL_MAX_CHARGES },
    };
    next = addLog(next, `${actor.name}의 훈련 태세 완료. 식량 ${food.provided}단위를 사용해 다음 사냥 계열 ${DRILL_MAX_CHARGES}회에 성공률 +${Math.round(DRILL_CHANCE_BONUS * 100)}%p, 피해 -${DRILL_DAMAGE_REDUCTION} 효과를 적용합니다.`);
  } else if (profile.id === 'treatment') {
    next = { ...next, inventory: spendResources(next.inventory, { herb: 1 }) };
    next = updateActor(next, actorId, {
      hp: clamp(Number(actor.hp || 0) + 24, 0, 100),
      bodyTemp: clamp(Number(actor.bodyTemp ?? 37) + 0.4, 25, 39),
    });
    next = addLog(next, `${actor.name}의 치료 완료. 약초 1개를 사용해 HP +${Math.min(24, 100 - Number(actor.hp || 0))}, 체온을 안정시켰습니다.`);
  } else if (profile.id === 'festival') {
    const food = consumeTribeFood(next.inventory, 3);
    const tribe = normalizeTribeState(next.tribe);
    next = {
      ...next,
      inventory: food.inventory,
      tribe: { ...tribe, morale: clamp(Number(tribe.morale || 0) + 14, 0, 100) },
    };
    const civic = activeCivicForState(next);
    if (civic) next = addCivicProgress(next, civic.id, 5, `${actor.name} 축제`);
    next = addLog(next, `${actor.name}의 축제 운영. 식량 ${food.provided}단위를 나누어 부족 사기 +14${civic ? `, ${civic.name} +5CP` : ''}.`);
  } else if (profile.id === 'season_plan') {
    next = {
      ...next,
      inventory: spendResources(next.inventory, SEASON_PLAN_ACTION_COST),
      exploration: { ...next.exploration, seasonPlanCharges: SEASON_PLAN_MAX_CHARGES },
    };
    next = addLog(next, `${actor.name}의 계절 대비 완료. ${formatRequires(SEASON_PLAN_ACTION_COST)}을 사용해 다음 야영 ${SEASON_PLAN_MAX_CHARGES}회의 추위 피해를 ${Math.round((1 - SEASON_PLAN_WEATHER_MULTIPLIER) * 100)}% 줄입니다.`);
  } else if (profile.id === 'debate') {
    const { technology: selectedTechnology, civic: selectedCivic } = debateTargetsForState(next);
    if (selectedTechnology) next = addResearchProgress(next, selectedTechnology.id, DEBATE_RESEARCH_POINTS, `${actor.name} 학술 토론`);
    if (selectedCivic) next = addCivicProgress(next, selectedCivic.id, DEBATE_CIVIC_POINTS, `${actor.name} 학술 토론`);
    next = addLog(next, `${actor.name}의 학술 토론 완료. ${selectedTechnology ? `${selectedTechnology.name} +${DEBATE_RESEARCH_POINTS}RP` : '기술 목표 없음'} · ${selectedCivic ? `${selectedCivic.name} +${DEBATE_CIVIC_POINTS}CP` : '사회 제도 목표 없음'}.`);
  } else if (profile.id === 'irrigation') {
    next = {
      ...next,
      inventory: spendResources(next.inventory, IRRIGATION_ACTION_COST),
      exploration: { ...next.exploration, irrigationCharges: IRRIGATION_MAX_CHARGES },
    };
    next = addLog(next, `${actor.name}의 관개 정비 완료. ${formatRequires(IRRIGATION_ACTION_COST)}을 사용해 다음 농업 ${IRRIGATION_MAX_CHARGES}회에 성공률 +${Math.round(IRRIGATION_CHANCE_BONUS * 100)}%p, 곡물 +1 효과를 적용합니다.`);
  } else if (profile.id === 'preserve') {
    next = {
      ...next,
      inventory: addItems(spendResources(next.inventory, FOOD_PRESERVATION_COST), FOOD_PRESERVATION_REWARD),
    };
    next = addLog(next, `${actor.name}의 식량 보존 완료. ${formatRequires(FOOD_PRESERVATION_COST)}을 가공해 ${itemName('packed_ration')} 1개를 만들었습니다.`);
  } else if (profile.id === 'road') {
    next = {
      ...next,
      inventory: spendResources(next.inventory, ROAD_ACTION_COST),
      exploration: { ...next.exploration, roadCharges: ROAD_MAX_CHARGES },
    };
    next = addLog(next, `${actor.name}의 도로 정비 완료. ${formatRequires(ROAD_ACTION_COST)}을 사용해 다음 현장 행동 ${ROAD_MAX_CHARGES}회의 스태미나 소모를 ${ROAD_STAMINA_REDUCTION} 줄입니다.`);
  } else if (profile.id === 'market') {
    const offer = marketExchangeOffer(next);
    next = {
      ...next,
      inventory: addItems(spendResources(next.inventory, offer.cost), offer.reward),
    };
    next = addLog(next, `${actor.name}의 시장 거래 완료. ${formatRequires(offer.cost)}을 내주고 ${formatGains(offer.reward)}을 확보했습니다.`);
  } else if (profile.id === 'trade_route') {
    next = {
      ...next,
      inventory: spendResources(next.inventory, TRADE_ROUTE_ACTION_COST),
      diplomacy: { ...next.diplomacy, tradeRouteCharges: TRADE_ROUTE_MAX_CHARGES },
    };
    next = addLog(next, `${actor.name}의 교역로 개설 완료. ${formatRequires(TRADE_ROUTE_ACTION_COST)}을 사용해 다음 성공 교역 ${TRADE_ROUTE_MAX_CHARGES}회에 첫 요구 자원 -1, 관계 +${TRADE_ROUTE_RELATION_BONUS} 효과를 적용합니다.`);
  }

  next = {
    ...next,
    counters: { ...next.counters, [profile.id]: Number(next.counters[profile.id] || 0) + 1 },
  };
  next = recordFounderDeed(next, { actorId, kind: 'utility', success: true, target: profile.id });
  next = recordResearchEvent(next, { kind: 'action', action: profile.id, ok: true });
  return afterAction(next, actorId, profile.staminaCost, profile.hungerAdd, options);
}
export function actionForecastRows(state, actorId, requestedRegionId, recipeId) {
  const current = normalizeState(state);
  const actor = getActor(current, actorId);
  const zoneSelectionUnlocked = canSelectActionZone(current);
  const region = resolveActionRegion(current, requestedRegionId, () => 0);
  const precise = hasTechPassive(current, 'FORECAST_DETAIL_UP');
  const gatherChance = regionalActionChanceForNormalizedState(current, actorId, 'gather', requestedRegionId);
  const huntChance = regionalActionChanceForNormalizedState(current, actorId, 'hunt', requestedRegionId);
  const gatherGains = expectedZoneGains(current, 'gather', actorId, requestedRegionId);
  const huntGains = expectedZoneGains(current, 'hunt', actorId, requestedRegionId);
  const recipe = RECIPES.find((row) => row.id === recipeId) || RECIPES[0];
  const recipeInfo = recipeUnlockInfo(current, recipe.id);
  const craftChance = recipeInfo.unlocked ? actionChance(current, actorId, 'craft', recipe.baseChance - 0.18) : 0;
  const craftGains = Object.entries(recipe.reward || {}).map(([itemId, qty]) => ({
    itemId,
    name: itemName(itemId),
    expected: Number(qty || 0) * craftChance,
  }));
  const foodId = ['packed_ration', 'milled_grain', 'cooked_meat', 'jerky', 'fish', 'meat', 'grain', 'milk', 'berry', 'herb_tonic']
    .find((id) => ITEMS[id]?.type === 'food' && Number(current.inventory[id] || 0) > 0) || '';
  const researchEstimate = researchActionEstimate(current, actorId);
  const selectedTech = getTechnology(current.research.selectedTechId);
  const civicEstimate = civicActionEstimate(current, actorId);
  const selectedCivic = activeCivicForState(current);
  const restHeal = restHealValue(current);
  const restStamina = Math.min(
    Math.max(0, 100 - Number(actor?.stamina || 0)),
    42 + Number(current.camp.shelterLevel || 0) * 8,
  );
  const revealedCount = revealedActionRegions(current).length;
  const locationLabel = zoneSelectionUnlocked ? region.name : `탐사된 ${revealedCount}개 지역 평균`;

  return [
    {
      id: 'gather',
      label: '채집',
      chancePct: Math.round(gatherChance * 100),
      context: locationLabel,
      outcome: expectedGainText(gatherGains, precise),
      cost: `AP 1 · ST ${fieldActionStaminaCost(current, actorId, 'gather', 15)}`,
    },
    {
      id: 'hunt',
      label: '사냥',
      chancePct: Math.round(huntChance * 100),
      context: locationLabel,
      outcome: expectedGainText(huntGains, precise),
      cost: `AP 1 · ST ${fieldActionStaminaCost(current, actorId, 'hunt', 24)} · 기대 피해 ${((1 - huntChance) * huntFailureDamage(current)).toFixed(1)}`,
    },
    {
      id: 'craft',
      label: '제작',
      chancePct: Math.round(craftChance * 100),
      context: recipe.name,
      outcome: recipeInfo.unlocked ? expectedGainText(craftGains, precise) : recipeInfo.lockedReason,
      cost: `AP 1 · ${formatRequires(recipe.requires)} · ST ${staminaCostWithEquipment(current, actorId, 'craft', 20)}`,
      locked: !recipeInfo.unlocked,
    },
    {
      id: 'consume',
      label: '식사',
      chancePct: 100,
      context: foodId ? itemName(foodId) : '보유 음식 없음',
      outcome: foodId ? `허기 -${foodNutritionValue(current, foodId)} · HP +${foodHealValue(current, foodId)}` : '채집이나 사냥으로 음식을 확보하세요.',
      cost: foodId ? `${itemName(foodId)} 1개 · AP 1` : '실행 불가',
      locked: !foodId,
    },
    {
      id: 'rest',
      label: '휴식',
      chancePct: 100,
      context: `대피소 Lv.${Number(current.camp.shelterLevel || 0)}`,
      outcome: `ST +${restStamina} · HP +${restHeal} · 체온 안정`,
      cost: 'AP 1',
    },
    {
      id: 'research',
      label: '연구',
      chancePct: researchEstimate.unlocked ? 100 : 0,
      context: researchEstimate.unlocked ? selectedTech?.name || '선택 기술 없음' : '수동 연구 행동 잠김',
      outcome: researchEstimate.unlocked && selectedTech
        ? `연구 포인트 +${researchEstimate.points}`
        : researchEstimate.lockedReason,
      cost: researchEstimate.unlocked ? `AP 1 · ST ${researchEstimate.staminaCost}` : '턴/일일 자동 연구만 진행',
      locked: !researchEstimate.unlocked || !selectedTech,
    },
    {
      id: 'civics',
      label: '부족 회의',
      chancePct: civicEstimate.unlocked ? 100 : 0,
      context: civicEstimate.unlocked ? selectedCivic?.name || '선택 제도 없음' : '사회 제도 행동 잠김',
      outcome: civicEstimate.unlocked && selectedCivic
        ? `문화 포인트 +${civicEstimate.points}`
        : civicEstimate.lockedReason,
      cost: civicEstimate.unlocked ? `AP 1 · ST ${civicEstimate.staminaCost}` : '턴/일일 자동 문화만 진행',
      locked: !civicEstimate.unlocked || !selectedCivic,
    },
    ...specializedActionRows(current, actorId, requestedRegionId).map((row) => ({
      id: row.id,
      label: row.label,
      chancePct: row.chancePct,
      context: row.context,
      outcome: row.outcome,
      cost: row.cost,
      locked: !row.available,
    })),
    ...utilityActionRows(current, actorId).map((row) => ({
      id: row.id,
      label: row.label,
      chancePct: row.unlocked ? 100 : 0,
      context: row.context,
      outcome: row.available ? row.outcome : row.lockedReason,
      cost: row.cost,
      locked: !row.available,
    })),
  ];
}

export function runSpecializedAction(state, actorId, actionId, requestedRegionId = '', options = {}) {
  if (isAnnualMode(state)) return state;
  if (state.ended || Number(state.ap || 0) <= 0 || !state.party.some(actor => actor.id === actorId && Number(actor.hp || 0) > 0)) {
    return addLog(state, '활동 중인 생존 대원과 행동력이 있어야 특화 행동을 할 수 있습니다.');
  }
  const current = normalizeState(state);
  if (current.ended || Number(current.ap || 0) <= 0) {
    return addLog(current, '\uD589\uB3D9\uD560 AP\uAC00 \uBD80\uC871\uD569\uB2C8\uB2E4.');
  }
  const profile = SPECIALIZED_ACTION_DEFS.find((row) => row.id === actionId);
  if (!profile) return addLog(current, '\uC54C \uC218 \uC5C6\uB294 \uD2B9\uD654 \uC0DD\uC5C5 \uD589\uB3D9\uC785\uB2C8\uB2E4.');
  const row = specializedActionRows(current, actorId, requestedRegionId).find((candidate) => candidate.id === profile.id);
  if (!row?.available) return addLog(current, `${profile.label}: ${row?.lockedReason || '\uD574\uAE08 \uC870\uAC74 \uBD80\uC871'}.`);

  const rng = options.rng || Math.random;
  const region = resolveSpecializedActionRegion(current, profile, requestedRegionId);
  const actor = getActor(current, actorId);
  const chance = specializedActionChance(current, actorId, profile, region);
  const ok = rng() < chance;
  const actionGains = specializedActionGains(current, profile);
  const irrigationApplied = profile.id === 'farm' && irrigationCharges(current) > 0;
  const drillApplied = profile.skill === 'hunt' && drillCharges(current) > 0;
  const roadApplied = profile.zoneIds.length > 0 && roadCharges(current) > 0;
  const context = { action: profile.skill, zoneId: region.zoneId || profile.zoneId, regionId: region.id, region };
  let next = consumeAncestralFavor(current, profile.skill, { attempted: true });
  if (ok) {
    const gains = rollZoneGains(current, actionGains, rng, context);
    next = {
      ...next,
      inventory: addItems(next.inventory, gains),
      counters: { ...next.counters, [profile.id]: Number(next.counters[profile.id] || 0) + 1 },
    };
    next = recordFounderDeed(next, { actorId, kind: 'specialized', success: true, target: profile.id, gains });
    next = addLog(next, `${actor.name}\uC758 ${profile.label} \uC131\uACF5. ${row.context}\uC5D0\uC11C ${formatGains(gains)}.${irrigationApplied ? ' 관개 효과를 1회 사용했습니다.' : ''}`);
  } else {
    next = addLog(next, `${actor.name}\uC758 ${profile.label} \uC2E4\uD328. ${row.context}\uC758 \uC870\uAC74\uC744 \uB2E4\uC2DC \uC810\uAC80\uD574\uC57C \uD569\uB2C8\uB2E4.${irrigationApplied ? ' 관개 효과는 1회 소모됐습니다.' : ''}`);
  }
  if (roadApplied) next = addLog(next, `${actor.name}의 현장 이동에 정비된 도로 효과를 적용했습니다. ST ${ROAD_STAMINA_REDUCTION} 절약 · 남은 도로 ${roadCharges(current) - 1}/${ROAD_MAX_CHARGES}.`);
  if (drillApplied) next = addLog(next, `${actor.name}의 ${profile.label}에 훈련 태세를 적용했습니다. 성공률 +${Math.round(DRILL_CHANCE_BONUS * 100)}%p · 남은 훈련 ${drillCharges(current) - 1}/${DRILL_MAX_CHARGES}.`);
  next = addDialogueLog(next, actorId, profile.skill, ok ? 'success' : 'fail', rng);
  if (profile.zoneIds.length) {
    next = applyExplorationEvent(next, { actorId, action: profile.skill, zoneId: region.zoneId || profile.zoneId, ok, rng });
    next = discoverRegionAfterAction(next, region, ok, rng);
    next = consumePatrolCharge(next);
    next = consumeRoadCharge(next);
  }
  if (profile.id === 'farm') next = consumeIrrigationCharge(next);
  if (drillApplied) next = consumeDrillCharge(next);
  next = recordResearchEvent(next, { kind: 'action', action: profile.skill, ok });
  next = recordResearchEvent(next, { kind: 'action', action: profile.id, ok });
  return afterAction(
    next,
    actorId,
    profile.zoneIds.length
      ? fieldActionStaminaCost(current, actorId, profile.skill, profile.staminaCost)
      : staminaCostWithEquipment(current, actorId, profile.skill, profile.staminaCost),
    profile.hungerAdd,
    options,
  );
}

export function safeGatherActionRows(state, actorId) {
  if (isAnnualMode(state)) return [];
  const current = normalizeState(state);
  const actor = current.party.find((member) => member.id === actorId);
  const reason = current.ended
    ? '종료된 런에서는 안전 채집을 할 수 없습니다.'
    : !actor
      ? '현재 파티의 대원을 선택해야 합니다.'
      : Number(actor.hp || 0) <= 0
        ? '살아 있는 대원을 선택해야 합니다.'
        : Number(current.ap || 0) <= 0
          ? '안전 채집에 사용할 AP가 부족합니다.'
          : '';
  return [
    { id: 'berry', label: '안전 채집 · 베리', action: 'safe-gather', outcome: '베리 +2', costText: 'AP 1 · ST 6 · 허기 +1' },
    { id: 'wood', label: '안전 채집 · 나무', action: 'safe-gather', outcome: '나무 +1', costText: 'AP 1 · ST 6 · 허기 +1' },
  ].map((row) => ({ ...row, enabled: !reason, reason }));
}

export function runSafeGatherAction(state, actorId, resourceId, options = {}) {
  if (isAnnualMode(state)) return state;
  if (state.ended) return state;
  const current = normalizeState(state);
  const actor = current.party.find((member) => member.id === actorId);
  if (current.ended) return addLog(current, '종료된 런에서는 안전 채집을 할 수 없습니다.');
  if (!actor) return addLog(current, '현재 파티의 대원을 선택해야 합니다.');
  if (Number(actor.hp || 0) <= 0) return addLog(current, '살아 있는 대원을 선택해야 합니다.');
  if (Number(current.ap || 0) <= 0) return addLog(current, '안전 채집에 사용할 AP가 부족합니다.');
  if (!['berry', 'wood'].includes(resourceId)) return addLog(current, '안전 채집은 베리 또는 나무만 선택할 수 있습니다.');

  const gains = { [resourceId]: resourceId === 'berry' ? 2 : 1 };
  const next = {
    ...current,
    inventory: addItems(current.inventory, Object.entries(gains)),
  };
  return afterAction(
    recordFounderDeed(addLog(next, `${actor.name}의 안전 채집. ${formatGains(Object.entries(gains))}.`), { actorId, kind: 'gather', success: true, target: resourceId, gains: Object.entries(gains) }),
    actorId,
    6,
    1,
    options,
  );
}

export function runGatherAction(state, actorId, regionId, options = {}) {
  if (isAnnualMode(state)) return state;
  if (state.ended || Number(state.ap || 0) <= 0 || !state.party.some(actor => actor.id === actorId && Number(actor.hp || 0) > 0)) {
    return addLog(state, '활동 중인 생존 대원과 행동력이 있어야 채집할 수 있습니다.');
  }
  const rng = options.rng || Math.random;
  const current = normalizeState(state);
  const region = resolveActionRegion(current, regionId, rng);
  const zone = ZONES.find((row) => row.id === region.zoneId) || ZONES[0];
  const actor = getActor(current, actorId);
  const chance = actionChanceForRegion(current, actorId, 'gather', region);
  const ok = rng() < chance;
  const roadApplied = roadCharges(current) > 0;
  let next = consumeAncestralFavor(current, 'gather', { attempted: true });
  if (ok) {
    let gains = rollZoneGains(current, zone.gather, rng, { action: 'gather', zoneId: zone.id, regionId: region.id, region });
    const carefulGatherAvailable = shopPerkHas(current, GAMEPLAY_PERK_CODES.CAREFUL_GATHER)
      && Number(current.shopPerks?.uses?.carefulGather || 0) < SHOP_PERK_USE_LIMITS.carefulGather;
    const bonusIndex = carefulGatherAvailable
      ? gains.findIndex(([itemId]) => CAREFUL_GATHER_BASIC_RESOURCES.has(itemId))
      : -1;
    if (bonusIndex >= 0) {
      gains = gains.map((entry, index) => (index === bonusIndex ? [entry[0], entry[1] + 1] : entry));
      next = spendShopPerkUse(next, 'carefulGather');
    }
    next = {
      ...next,
      inventory: addItems(next.inventory, gains),
      counters: { ...next.counters, gather: Number(next.counters.gather || 0) + 1 },
    };
    next = recordFounderDeed(next, { actorId, kind: 'gather', success: true, target: region.id, gains });
    const bonusText = bonusIndex >= 0 ? ` 꼼꼼한 채집: ${itemName(gains[bonusIndex][0])} +1 포함.` : '';
    next = addLog(next, `${actor.name}의 채집 성공. ${region.name}에서 ${formatGains(gains)}.${bonusText}`);
  } else {
    next = addLog(next, `${actor.name}의 채집 실패. ${region.name}의 날씨와 지형이 좋지 않았습니다.`);
  }
  if (roadApplied) next = addLog(next, `${actor.name}의 채집 이동에 정비된 도로 효과를 적용했습니다. ST ${ROAD_STAMINA_REDUCTION} 절약 · 남은 도로 ${roadCharges(current) - 1}/${ROAD_MAX_CHARGES}.`);
  next = addDialogueLog(next, actorId, 'gather', ok ? 'success' : 'fail', rng);
  next = applyExplorationEvent(next, { actorId, action: 'gather', zoneId: zone.id, ok, rng });
  next = discoverRegionAfterAction(next, region, ok, rng);
  next = consumePatrolCharge(next);
  next = consumeRoadCharge(next);
  return afterAction(recordResearchEvent(next, { kind: 'action', action: 'gather', ok }), actorId, fieldActionStaminaCost(current, actorId, 'gather', 15), 3, options);
}

export function runHuntAction(state, actorId, regionId, options = {}) {
  if (isAnnualMode(state)) return state;
  if (state.ended || Number(state.ap || 0) <= 0 || !state.party.some(actor => actor.id === actorId && Number(actor.hp || 0) > 0)) {
    return addLog(state, '활동 중인 생존 대원과 행동력이 있어야 사냥할 수 있습니다.');
  }
  const rng = options.rng || Math.random;
  const current = normalizeState(state);
  const region = resolveActionRegion(current, regionId, rng);
  const zone = ZONES.find((row) => row.id === region.zoneId) || ZONES[0];
  const actor = getActor(current, actorId);
  const chance = actionChanceForRegion(current, actorId, 'hunt', region);
  const ok = rng() < chance;
  const roadApplied = roadCharges(current) > 0;
  const drillApplied = drillCharges(current) > 0;
  let next = consumeAncestralFavor(current, 'hunt', { attempted: true });
  if (ok) {
    const gains = rollZoneGains(current, zone.hunt, rng, { action: 'hunt', zoneId: zone.id, regionId: region.id, region });
    next = {
      ...next,
      inventory: addItems(next.inventory, gains),
      counters: { ...next.counters, hunt: Number(next.counters.hunt || 0) + 1 },
    };
    next = recordFounderDeed(next, { actorId, kind: 'hunt', success: true, target: region.id, gains });
    next = addLog(next, `${actor.name}의 사냥 성공. ${region.name}에서 ${formatGains(gains)}.`);
  } else {
    const target = getActor(next, actorId);
    const damage = huntFailureDamage(next);
    next = updateActorAfterActionDamage(next, actorId,
      { hp: clamp(Number(target.hp || 0) - damage, 0, 100) }, damage, '사냥 반격');
    next = addLog(next, `${actor.name}의 사냥 실패. ${region.name}에서 반격으로 HP -${damage}.`);
  }
  if (roadApplied) next = addLog(next, `${actor.name}의 사냥 이동에 정비된 도로 효과를 적용했습니다. ST ${ROAD_STAMINA_REDUCTION} 절약 · 남은 도로 ${roadCharges(current) - 1}/${ROAD_MAX_CHARGES}.`);
  if (drillApplied) next = addLog(next, `${actor.name}의 사냥에 훈련 태세를 적용했습니다. 성공률 +${Math.round(DRILL_CHANCE_BONUS * 100)}%p · 남은 훈련 ${drillCharges(current) - 1}/${DRILL_MAX_CHARGES}.`);
  next = addDialogueLog(next, actorId, 'hunt', ok ? 'success' : 'fail', rng);
  next = applyExplorationEvent(next, { actorId, action: 'hunt', zoneId: zone.id, ok, rng });
  next = discoverRegionAfterAction(next, region, ok, rng);
  next = consumePatrolCharge(next);
  next = consumeRoadCharge(next);
  if (drillApplied) next = consumeDrillCharge(next);
  return afterAction(recordResearchEvent(next, { kind: 'action', action: 'hunt', ok }), actorId, fieldActionStaminaCost(current, actorId, 'hunt', 24), 5, options);
}

export function runCraftAction(state, actorId, recipeId, options = {}) {
  if (isAnnualMode(state)) return state;
  if (state.ended || Number(state.ap || 0) <= 0 || !state.party.some(actor => actor.id === actorId && Number(actor.hp || 0) > 0)) {
    return addLog(state, '활동 중인 생존 대원과 행동력이 있어야 제작할 수 있습니다.');
  }
  const recipe = RECIPES.find((row) => row.id === recipeId) || RECIPES[0];
  const actor = getActor(state, actorId);
  const unlock = recipeUnlockInfo(state, recipe.id);
  if (!unlock.unlocked) return addLog(state, unlock.lockedReason);
  if (!hasResources(state.inventory, recipe.requires)) {
    return addLog(state, `${recipe.name} 제작 재료가 부족합니다. 필요: ${formatRequires(recipe.requires)}.`);
  }
  const chance = actionChance(state, actorId, 'craft', recipe.baseChance - 0.18);
  const ok = (options.rng || Math.random)() < chance;
  let next = consumeAncestralFavor({ ...state, inventory: spendResources(state.inventory, recipe.requires) }, 'craft', { attempted: true });
  if (ok) {
    next = {
      ...next,
      inventory: addItems(next.inventory, Object.entries(recipe.reward)),
      counters: { ...next.counters, craft: Number(next.counters.craft || 0) + 1 },
    };
    next = recordFounderDeed(next, { actorId, kind: 'craft', success: true, target: recipe.id, gains: Object.entries(recipe.reward) });
    next = addLog(next, `${actor.name}의 제작 성공. ${objectParticle(recipe.name)} 만들었습니다.`);
    next = recordResearchEvent(next, { kind: 'recipe', recipeId: recipe.id, ok: true });
  } else {
    next = addLog(next, `${actor.name}의 제작 실패. 일부 재료를 잃었습니다.`);
  }
  next = addDialogueLog(next, actorId, 'craft', ok ? 'success' : 'fail', options.rng || Math.random);
  next = applyExplorationEvent(next, { actorId, action: 'craft', ok, recipe, rng: options.rng || Math.random });
  return afterAction(recordResearchEvent(next, { kind: 'action', action: 'craft', ok }), actorId, staminaCostWithEquipment(state, actorId, 'craft', 20), 4, options);
}

export function runEatAction(state, actorId, options = {}) {
  if (isAnnualMode(state)) return state;
  if (state.lineage?.mode === 'hybrid' && (!state.party.some(member => member.id === actorId && Number(member.hp || 0) > 0))) {
    return addLog(state, '현재 활동 중인 생존 대원만 식사할 수 있습니다.');
  }
  const actor = getActor(state, actorId);
  const foodId = ['packed_ration', 'milled_grain', 'cooked_meat', 'jerky', 'fish', 'meat', 'grain', 'milk', 'berry', 'herb_tonic']
    .find((id) => ITEMS[id]?.type === 'food' && Number(state.inventory[id] || 0) > 0) || '';
  if (!foodId) return addLog(state, '먹을 음식이 없습니다. 채집이나 사냥으로 식량을 확보하세요.');
  const nutrition = foodNutritionValue(state, foodId);
  const heal = foodHealValue(state, foodId);
  const warmth = individualFoodWarmth(foodId);
  const target = getActor(state, actorId);
  let next = {
    ...state,
    inventory: spendResources(state.inventory, { [foodId]: 1 }),
    counters: { ...state.counters, meals: Number(state.counters.meals || 0) + 1 },
  };
  next = updateActor(next, actorId, mealRecoveryFields(target, { nutrition, heal, warmth }));
  next = addLog(next, `${subjectParticle(actor.name)} ${objectParticle(itemName(foodId))} 먹었습니다. 허기 -${nutrition}, HP +${heal}${warmth ? `, 체온 +${warmth.toFixed(1)}` : ''}.`);
  next = addDialogueLog(next, actorId, 'eat', 'success', options.rng || Math.random);
  return afterAction(next, actorId, staminaCostWithEquipment(state, actorId, 'eat', 6), 0, options);
}

function restRecoveryFields(state, member) {
  const heal = restHealValue(state);
  const warmth = campFireActive(state) ? 0.75 : 0.25;
  return {
    stamina: clamp(Number(member.stamina || 0) + 42 + Number(state.camp.shelterLevel || 0) * 8, 0, 100),
    hp: clamp(Number(member.hp || 0) + heal, 0, 100),
    bodyTemp: clamp(Number(member.bodyTemp ?? 37) + warmth, 25, 39),
  };
}

export function runRestAction(state, actorId, options = {}) {
  if (isAnnualMode(state)) return state;
  if (state.lineage?.mode === 'hybrid' && (!state.party.some(member => member.id === actorId && Number(member.hp || 0) > 0))) {
    return addLog(state, '현재 활동 중인 생존 대원만 휴식할 수 있습니다.');
  }
  const actor = getActor(state, actorId);
  let next = updateActor(state, actorId, restRecoveryFields(state, actor));
  const careBonus = !state.ended && Number(state.ap || 0) > 0
    ? ancestralCareBonus(state, Number(actor.hp || 0), Math.max(0, Number(getActor(next, actorId).hp) - Number(actor.hp))) : 0;
  if (careBonus > 0) {
    next = consumeAncestralFavor(updateActor(next, actorId, { hp: Math.min(100, Number(getActor(next, actorId).hp) + careBonus) }), 'care', { attempted: true });
    next = addLog(next, `선조의 돌봄 전승: ${actor.name} HP +${careBonus}.`);
  }
  next = addLog(next, `${subjectParticle(actor.name)} 휴식했습니다. 스태미나와 HP를 회복하고 체온을 안정시켰습니다.`);
  next = addDialogueLog(next, actorId, 'rest', 'success', options.rng || Math.random);
  next.ap = Math.max(0, Number(next.ap || 0) - 1);
  next = autoResearchForTurn(next);
  next = autoCivicsForTurn(next);
  if (next.ap <= 0 && !next.ended) next = advanceDay(next, options);
  return withNormalizedAcademicSelections(next);
}

export function runCampAction(state, actorId, kind, options = {}) {
  if (isAnnualMode(state) && (state.ended || Number(state.ap || 0) <= 0
    || !['shelter', 'workbench', 'archive', 'scribe', 'library'].includes(kind) || !livingActorForAction(state, actorId))) return state;
  const actor = getActor(state, actorId);
  const baseAction = campActionRows(state).find((action) => action.id === kind);
  if (baseAction && !baseAction.enabled) {
    return addLog(state, `${baseAction.label}: ${baseAction.reason}`);
  }
  const researchWasUnlocked = researchSystemStatus(state).unlocked;
  let next = state;
  if (kind === 'fuel') {
    if (!hasResources(next.inventory, { wood: 1 })) return addLog(next, '연료로 넣을 나무가 부족합니다.');
    next = { ...next, inventory: spendResources(next.inventory, { wood: 1 }), camp: { ...next.camp, fuel: Number(next.camp.fuel || 0) + 2 } };
    next = addLog(next, `${subjectParticle(actor.name)} 모닥불 연료를 보충했습니다. 연료 +2.`);
  }
  if (kind === 'fire') {
    if (!hasResources(next.inventory, { wood: 2, stone: 2 })) return addLog(next, '모닥불 업그레이드 재료가 부족합니다.');
    next = { ...next, inventory: spendResources(next.inventory, { wood: 2, stone: 2 }), camp: { ...next.camp, fireLevel: clamp(Number(next.camp.fireLevel || 0) + 1, 0, 3) } };
    next = addLog(next, `${subjectParticle(actor.name)} 모닥불을 업그레이드했습니다. Lv.${next.camp.fireLevel}.`);
  }
  if (kind === 'shelter') {
    if (!hasResources(next.inventory, { wood: 3, fiber: 2, hide: 1 })) return addLog(next, '대피소 재료가 부족합니다.');
    next = { ...next, inventory: spendResources(next.inventory, { wood: 3, fiber: 2, hide: 1 }), camp: { ...next.camp, shelterLevel: clamp(Number(next.camp.shelterLevel || 0) + 1, 0, 3) } };
    next = addLog(next, `${subjectParticle(actor.name)} 대피소를 보강했습니다. Lv.${next.camp.shelterLevel}.`);
  }
  if (kind === 'workbench') {
    if (!hasResources(next.inventory, { wood: 4, stone: 2 })) return addLog(next, '작업대 재료가 부족합니다.');
    next = { ...next, inventory: spendResources(next.inventory, { wood: 4, stone: 2 }), camp: { ...next.camp, workbenchLevel: clamp(Number(next.camp.workbenchLevel || 0) + 1, 0, 2) } };
    next = addLog(next, `${subjectParticle(actor.name)} 작업대를 만들었습니다. Lv.${next.camp.workbenchLevel}.`);
  }
  if (kind === 'archive') {
    if (!hasTechCampUnlock(next, 'archive_room')) return addLog(next, '기록실은 기록 보관 연구를 완료한 뒤 지을 수 있습니다.');
    if (Number(next.camp.archiveRoomLevel || 0) >= 1) return addLog(next, '기록실은 이미 완성되어 있습니다.');
    if (!hasResources(next.inventory, { wood: 5, stone: 3, fiber: 3, hide: 1 })) return addLog(next, '기록실 재료가 부족합니다.');
    next = {
      ...next,
      inventory: spendResources(next.inventory, { wood: 5, stone: 3, fiber: 3, hide: 1 }),
      camp: { ...next.camp, archiveRoomLevel: 1 },
    };
    next = addLog(next, `${subjectParticle(actor.name)} 기록실을 세웠습니다. 로그 저장량과 일일 연구가 증가합니다.`);
  }
  if (kind === 'scribe') {
    if (!hasTechCampUnlock(next, 'scribe_desk')) return addLog(next, '필사대는 문자 연구를 완료한 뒤 만들 수 있습니다.');
    if (Number(next.camp.scribeDeskLevel || 0) >= 1) return addLog(next, '필사대는 이미 완성되어 있습니다.');
    if (!hasResources(next.inventory, { wood: 2, stone: 2, clay: 2, fiber: 2 })) return addLog(next, '필사대 재료가 부족합니다.');
    next = {
      ...next,
      inventory: spendResources(next.inventory, { wood: 2, stone: 2, clay: 2, fiber: 2 }),
      camp: { ...next.camp, scribeDeskLevel: 1 },
    };
    next = addLog(next, `${subjectParticle(actor.name)} 필사대를 만들었습니다. 연구 행동과 일일 연구가 강화됩니다.`);
  }
  if (kind === 'library') {
    if (!hasTechCampUnlock(next, 'library_shelf')) return addLog(next, '서가는 서가 정리 연구를 완료한 뒤 세울 수 있습니다.');
    if (Number(next.camp.libraryShelfLevel || 0) >= 1) return addLog(next, '서가는 이미 완성되어 있습니다.');
    if (!hasResources(next.inventory, { wood: 4, fiber: 4, resin: 2, clay: 2 })) return addLog(next, '서가 재료가 부족합니다.');
    next = {
      ...next,
      inventory: spendResources(next.inventory, { wood: 4, fiber: 4, resin: 2, clay: 2 }),
      camp: { ...next.camp, libraryShelfLevel: 1 },
    };
    next = addLog(next, `${subjectParticle(actor.name)} 서가를 세웠습니다. 책 보너스와 일일 연구가 강화됩니다.`);
  }
  if (kind === 'cook') {
    if (Number(next.camp.fireLevel || 0) <= 0 || Number(next.camp.fuel || 0) <= 0) return addLog(next, '고기를 구우려면 모닥불과 연료가 필요합니다.');
    if (!hasResources(next.inventory, { meat: 1 })) return addLog(next, '구울 고기가 없습니다.');
    next = {
      ...next,
      inventory: addItems(spendResources(next.inventory, { meat: 1 }), [['cooked_meat', 1]]),
      camp: { ...next.camp, fuel: Math.max(0, Number(next.camp.fuel || 0) - 1) },
    };
    next = addLog(next, `${subjectParticle(actor.name)} 고기를 구웠습니다. 구운 고기 +1.`);
  }
  if (!researchWasUnlocked && researchSystemStatus(next).unlocked) {
    next = addLog(next, '부족 발전 단계 달성: 모닥불, 대피소, 작업대가 갖춰져 연구 체계가 해금되었습니다.');
    next = applyResearchBreakthroughs(next);
  }
  if (baseAction && next.camp !== state.camp) next = recordFounderDeed(next, { actorId, kind: 'camp', success: true, target: kind });
  next = addDialogueLog(next, actorId, 'camp', 'success', options.rng || Math.random);
  if (!isAnnualMode(state)) next = applyExplorationEvent(next, { actorId, action: 'camp', ok: true, rng: options.rng || Math.random });
  next.counters = { ...next.counters, camp: Number(next.counters.camp || 0) + 1 };
  const campStaminaCost = Math.max(
    4,
    staminaCostWithEquipment(state, actorId, 'camp', 14)
      - bookCampStaminaReduction(next)
      - (hasTechPassive(next, 'CAMP_ACTION_STAMINA_DOWN') ? 3 : 0)
      - (hasTechPassive(next, 'MECHANICAL_ENGINEERING_UP') ? 2 : 0)
      - (hasTechPassive(next, 'EARLY_STEAM_ENGINE_PRODUCTION_UP') ? 2 : 0),
  );
  return afterAction(recordResearchEvent(next, { kind: 'camp', campKind: kind }), actorId, campStaminaCost, 2, options);
}

function livingParty(state) {
  return state.party.filter((member) => Number(member.hp || 0) > 0);
}

function livingPartyVitals(state) {
  const scoped = { party: livingParty(state) };
  return {
    hp: averageParty(scoped, 'hp'),
    hunger: averageParty(scoped, 'hunger'),
    stamina: averageParty(scoped, 'stamina'),
    bodyTemp: scoped.party.length ? averageBodyTemp(scoped) : 37,
    count: scoped.party.length,
  };
}

function isCriticalFoodRecipient(member) {
  return Number(member?.hunger || 0) >= 75 && Number(member?.hp || 0) <= 30;
}

function orderedFoodRecoveryTargets(state) {
  // Hunger alone cannot distinguish a healthy hungry survivor from one who
  // is already dying. Keep ordinary hunger order outside that emergency.
  return livingParty(state).sort((a, b) => {
    const criticalA = isCriticalFoodRecipient(a);
    const criticalB = isCriticalFoodRecipient(b);
    return Number(criticalB) - Number(criticalA)
      || (criticalA ? Number(a.hp || 0) - Number(b.hp || 0) : 0)
      || Number(b.hunger || 0) - Number(a.hunger || 0);
  });
}

function recoveryFoodPlan(state, actorId = '') {
  const actionActorId = recoveryActionActorId(state, actorId, 'camp');
  let inventory = { ...state.inventory };
  const plan = [];
  for (const member of orderedFoodRecoveryTargets(state)) {
    const foodId = FOOD_RECOVERY_IDS.find((id) => {
      if (Number(inventory[id] || 0) <= 0) return false;
      const nutrition = foodNutritionValue(state, id);
      const heal = foodHealValue(state, id);
      const warmth = id === 'cooked_meat' ? 0.45 : id === 'packed_ration' ? 0.18 : 0;
      return recoveryFoodHasUsefulEffect(state, member, { nutrition, heal, warmth }, actionActorId);
    });
    if (!foodId) continue;
    const consumed = consumeRecoveryFood(inventory, state, foodId);
    if (!consumed) continue;
    inventory = consumed.inventory;
    plan.push({ member, foodId });
  }
  return plan;
}

function foodRecoveryTargets(state) {
  return orderedFoodRecoveryTargets(state).filter((member) => Number(member.hunger || 0) > 0
    || Number(member.hp || 0) < 100
    || Number(member.bodyTemp ?? 37) < 37);
}

function foodRecoveryPriorityText(member) {
  return isCriticalFoodRecipient(member)
    ? `생존 우선 배분: ${member.name} (HP ${Math.round(member.hp)} · 허기 ${Math.round(member.hunger)})부터`
    : '';
}

function foodAvailable(state) {
  return FOOD_RECOVERY_IDS
    .some((id) => Number(state.inventory[id] || 0) > 0);
}

function pickActorForAuto(state, action = 'gather') {
  const candidates = livingParty(state);
  if (!candidates.length) return state.party[0]?.id || '';
  return candidates
    .map((member) => {
      const stamina = Number(member.stamina || 0);
      const hp = Number(member.hp || 0);
      const hungerSafety = 100 - Number(member.hunger || 0);
      return {
        id: member.id,
        score: actionChance(state, member.id, action, action === 'hunt' ? 0.42 : action === 'craft' ? 0.5 : 0.5) * 120
          + stamina * 0.28
          + hp * 0.16
          + hungerSafety * 0.1,
      };
    })
    .sort((a, b) => b.score - a.score)[0].id;
}

function pickAutoCareActor(state) {
  const candidates = livingParty(state);
  if (!candidates.length) return state.party[0]?.id || '';
  return candidates
    .map((member) => ({
      id: member.id,
      score: Number(member.hunger || 0) * 1.6
        + Math.max(0, 55 - Number(member.hp || 0)) * 1.25
        + Math.max(0, 45 - Number(member.stamina || 0))
        + Math.max(0, 35.2 - Number(member.bodyTemp ?? 37)) * 20,
    }))
    .sort((a, b) => b.score - a.score)[0].id;
}

function autoRecipeAllowed(state, recipe) {
  if (!recipe || !hasResources(state.inventory, recipe.requires)) return false;
  if (!recipeUnlockInfo(state, recipe.id).unlocked) return false;
  return true;
}

function autoRecipeNeeded(state, recipe, pool) {
  const living = livingParty(state);
  const mode = Number(state.weather?.cold || 0) >= 5 ? 'weather' : 'role';
  return Object.keys(recipe.reward || {}).some((itemId) => {
    const item = ITEMS[itemId];
    if (!item) return false;
    if (item.type === 'equip') {
      const recipients = living.filter((actor) => {
        const equippedId = state.equipment?.[actor.id]?.[item.slot];
        return !equippedId || equippedId === itemId
          || equipmentScoreFor(actor, itemId, mode, state.weather) > equipmentScoreFor(actor, equippedId, mode, state.weather);
      });
      return Number(pool[itemId] || 0) < recipients.length;
    }
    const target = item.type === 'book' ? (itemId === 'clay_tablet' ? 2 : 1)
      : item.type === 'food' ? living.length + 1 : Math.max(2, living.length);
    return Number(state.inventory[itemId] || 0) < target;
  });
}

function pickAutoRecipe(state) {
  const priority = [
    'packed_ration',
    'jerky',
    'herb_tonic',
    'twine',
    'clay_tablet',
    'weather_totem',
    'bone_awl',
    'stone_axe',
    'bow',
    'obsidian_blade',
    'flint_knife',
    'bone_pick',
    'spear',
    'dino_scale_vest',
    'sling',
    'atlatl',
    'leather_strip',
    'hide_coat',
    'hide_pants',
    'shoes_leather',
    'hat_fur',
    'gloves',
    'earmuffs',
    'socks',
    'arm_warmers',
    'leggings',
    'pauldron',
    'fur_coat',
    'fur_pants',
    'fur_hat',
    'fur_boots',
    'fur_earmuffs',
    'fur_socks',
    'fur_gloves',
    'charm',
    'hunter_talisman',
    'crafter_amulet',
    'gatherer_charm',
    'book_craft_guide',
    'book_camp_manual',
  ];
  const pool = buildEquipmentPool(state);
  return priority
    .map((id) => RECIPES.find((recipe) => recipe.id === id))
    .find((recipe) => autoRecipeAllowed(state, recipe) && autoRecipeNeeded(state, recipe, pool)) || null;
}

export function autoWarmClothingPlan(state) {
  if (isAnnualMode(state)) return null;
  const current = normalizeState(state);
  const living = livingParty(current);
  const studyThreshold = Math.max(1, Math.floor(Number(current.apMax || 1) / 2));
  const season = seasonForDay(current.day);
  if (current.ended || !living.length || Number(current.ap || 0) <= studyThreshold
    || !researchSystemStatus(current).unlocked
    || (!['autumn', 'winter'].includes(season.id) && Number(current.weather?.cold || 0) < 5)
    || foodUnitCount(current) < living.length + 1
    || living.some((member) => Number(member.hp || 0) <= 45 || Number(member.hunger || 0) >= 46
      || Number(member.stamina || 0) <= 28 || Number(member.bodyTemp ?? 37) <= 34.4)) return null;

  // Shared camp heat must not indefinitely replace basic personal protection.
  // Keep this bounded to a modest first layer before ordinary archive work.
  const basicInsulation = 2;
  const unprotected = living.filter((member) => actorInsulation(current, member.id) < basicInsulation);
  if (!unprotected.length) return null;
  const warmthGain = (itemId, member) => {
    const item = ITEMS[itemId];
    const previous = ITEMS[current.equipment?.[member.id]?.[item?.slot]];
    return Math.min(basicInsulation - actorInsulation(current, member.id),
      Number(item?.insulation || 0) - Number(previous?.insulation || 0));
  };
  // Existing stock is fitted by automatic operation before any new craft.
  if (Object.entries(current.inventory).some(([itemId, qty]) => Number(qty || 0) > 0
    && ITEMS[itemId]?.type === 'equip' && unprotected.some((member) => warmthGain(itemId, member) > 0))) return null;

  const pool = buildEquipmentPool(current);
  const candidates = RECIPES.filter((recipe) => autoRecipeAllowed(current, recipe) && autoRecipeNeeded(current, recipe, pool))
    .flatMap((recipe) => Object.keys(recipe.reward || {}).filter((itemId) => ITEMS[itemId]?.type === 'equip'
      && Number(ITEMS[itemId].insulation || 0) > 0).map((itemId) => ({
      recipe, itemId,
      gain: Math.max(...unprotected.map((member) => warmthGain(itemId, member))),
      materialUnits: Object.values(recipe.requires).reduce((sum, qty) => sum + Number(qty || 0), 0),
    }))).filter((candidate) => candidate.gain > 0)
    .sort((a, b) => b.gain - a.gain || a.materialUnits - b.materialUnits);
  const choice = candidates[0];
  if (!choice) return null;
  return { kind: 'craft', id: choice.recipe.id, itemId: choice.itemId, label: choice.recipe.name, cost: { ...choice.recipe.requires },
    reason: `개인 보온 대비: ${choice.recipe.name} 제작 · ${unprotected.map((member) => member.name).join('·')}의 겨울 의복을 먼저 확보합니다.` };
}

export function autoArchiveDevelopmentPlan(state) {
  const current = normalizeState(state);
  if (current.ended || !livingParty(current).length) return null;
  const targets = ['book_craft_guide', 'book_camp_manual']
    .map((id) => RECIPES.find((recipe) => recipe.id === id))
    .filter((recipe) => Number(current.inventory[recipe.id] || 0) < 1 && recipeUnlockInfo(current, recipe.id).unlocked)
    .map((recipe) => ({ kind: 'craft', id: recipe.id, label: recipe.name, cost: recipe.requires }));
  targets.push(...campFacilityRows(current)
    .filter((facility) => facility.unlocked && !facility.maxed)
    .map((facility) => ({ kind: 'camp', id: facility.action, label: facility.name, cost: facility.cost })));
  const ready = targets.find((target) => hasResources(current.inventory, target.cost));
  if (ready) return { ...ready, reason: `아카이브 목표: ${ready.label} 완성` };

  const regions = regionRows(current).filter((region) => region.revealed && !region.safe);
  for (const target of targets) {
    const missing = Object.fromEntries(Object.entries(target.cost)
      .map(([itemId, qty]) => [itemId, Math.max(0, qty - Number(current.inventory[itemId] || 0))])
      .filter(([, qty]) => qty > 0));
    // Book goals currently need one crafted precursor (twine). Use the real
    // unlocked recipe; never manufacture an ingredient or bypass its cost.
    for (const itemId of Object.keys(missing)) {
      const precursor = RECIPES.find((recipe) => Number(recipe.reward?.[itemId] || 0) > 0
        && recipeUnlockInfo(current, recipe.id).unlocked);
      if (!precursor) continue;
      if (autoRecipeAllowed(current, precursor)) {
        return { kind: 'craft', id: precursor.id, label: precursor.name, cost: precursor.requires,
          reason: `아카이브 목표: ${target.label}에 필요한 ${precursor.name} 제작` };
      }
      delete missing[itemId];
      for (const [materialId, qty] of Object.entries(precursor.requires)) {
        missing[materialId] = Math.max(Number(missing[materialId] || 0), qty - Number(current.inventory[materialId] || 0));
      }
    }
    const sources = ['gather', 'hunt'].flatMap((action) => {
      const actorId = pickActorForAuto(current, action);
      return regions.map((region) => ({
        kind: action, actorId, regionId: region.id, danger: region.danger,
        score: expectedZoneGains(current, action, actorId, region.id)
          .reduce((sum, row) => sum + Math.min(row.expected, Math.max(0, Number(missing[row.itemId] || 0))), 0),
      }));
    }).filter((source) => source.score > 0).sort((a, b) => b.score - a.score || a.danger - b.danger);
    if (sources[0]) {
      const materialText = Object.entries(missing).filter(([, qty]) => qty > 0)
        .map(([itemId, qty]) => `${itemName(itemId)} ${qty}개`).join(' · ');
      return { ...sources[0], reason: `아카이브 목표: ${target.label} 재료 확보 (${materialText})` };
    }
  }
  return null;
}

function leastLivingInsulation(state) {
  const living = livingParty(state);
  return living.length ? Math.min(...living.map((member) => actorInsulation(state, member.id))) : 0;
}

function autoNightNeedsFire(state) {
  if (Number(state.camp.fireLevel || 0) <= 0) return false;
  const passiveWarmth = Number(state.camp.shelterLevel || 0) * 3 + leastLivingInsulation(state) * 2;
  return Number(state.weather?.cold || 0) > passiveWarmth;
}

function autoNightHasHypothermiaRisk(state) {
  return livingParty(state).some((member) => nightBodyTemperature(state, member) < 34.5);
}

function autoColdCampKind(state) {
  if (!campFireActive(state)) return '';
  const cold = Number(state.weather?.cold || 0);
  const warmth = Number(state.camp.fireLevel || 0) * 4
    + Number(state.camp.shelterLevel || 0) * 3 + leastLivingInsulation(state) * 2;
  if (cold <= warmth || (cold < 8 && livingParty(state).every((member) => Number(member.bodyTemp ?? 37) >= 35.2))) return '';
  const actions = campActionRows(state);
  return ['fire', 'shelter'].find((id) => actions.some((action) => action.id === id && action.enabled)) || '';
}

function autoCookingCampKind(state) {
  if (Number(state.camp.fireLevel || 0) <= 0 || !hasResources(state.inventory, { meat: 1 })) return '';
  const reserve = autoNightNeedsFire(state) ? 1 : 0;
  // Cooking must leave both an eating action and the fuel needed tonight.
  if (Number(state.camp.fuel || 0) > reserve && Number(state.ap || 0) >= 2) return 'cook';
  if (hasResources(state.inventory, { wood: 1 }) && Number(state.ap || 0) >= 3) return 'fuel';
  return '';
}

function autoMealPlan(state, careActorId) {
  const hungry = foodRecoveryTargets(state).filter((member) => Number(member.hunger || 0) >= 46);
  // Casualties remain in the run record, but their hunger must not spend
  // living companions' food or action budget after everybody is fed.
  if (!foodAvailable(state) || !hungry.length) return null;
  const foodStock = foodUnitCount(state);
  const preparedFood = ['packed_ration', 'milled_grain', 'cooked_meat', 'jerky', 'fish']
    .some((id) => Number(state.inventory[id] || 0) > 0);
  const scarceEmergency = livingParty(state).some((member) => Number(member.hunger || 0) >= 75)
    && foodStock < hungry.length;
  const cookingKind = preparedFood || scarceEmergency ? '' : autoCookingCampKind(state);
  if (cookingKind) return { kind: 'camp', campKind: cookingKind, actorId: pickActorForAuto(state, 'craft') };
  if (hungry.length >= 2 && foodStock >= 2) return { kind: 'ration_break', actorId: careActorId };
  return { kind: 'eat', actorId: hungry[0]?.id || careActorId };
}

function previewReadyAutoMeal(state, meal) {
  // Forecast only the meal that can actually be eaten next, not future food,
  // discoveries, research unlocks or a favorable procurement RNG result.
  if (!meal || meal.kind === 'camp') return null;
  let inventory = { ...state.inventory };
  const updates = {};
  const targets = meal.kind === 'ration_break'
    ? recoveryFoodPlan(state, meal.actorId)
    : [{ member: getActor(state, meal.actorId), foodId: '' }];
  for (const target of targets) {
    const member = target.member;
    const consumed = consumeRecoveryFood(inventory, state, target.foodId);
    if (!consumed) break;
    inventory = consumed.inventory;
    const warmth = meal.kind === 'eat' ? individualFoodWarmth(consumed.foodId) : consumed.warmth;
    updates[member.id] = { ...member, ...mealRecoveryFields(member, { ...consumed, warmth }) };
  }
  const next = { ...state, inventory, party: state.party.map((member) => updates[member.id] || member) };
  const actor = getActor(next, meal.actorId);
  return updateActor(next, meal.actorId, {
    bodyTemp: clamp(Number(actor.bodyTemp ?? 37) + actionBodyTempDelta(next, meal.actorId), 25, 39),
  });
}

function restsNeededBeforeNight(state, member, budget) {
  let rested = member;
  for (let count = 1; count <= budget; count += 1) {
    rested = { ...rested, ...restRecoveryFields(state, rested) };
    if (nightSurvivalProjection(state, rested).hp > 0) return count;
  }
  return 0;
}

function autoNightRescuePlan(state, meal) {
  const budget = Math.max(0, Math.floor(Number(state.ap || 0)));
  const endangered = livingParty(state).map((member) => {
    const night = nightSurvivalProjection(state, member);
    return { member, night, rests: night.hp <= 0 ? restsNeededBeforeNight(state, member, budget) : 0 };
  }).filter((candidate) => candidate.night.hp <= 0);
  const candidates = endangered.filter((candidate) => candidate.rests > 0)
    .sort((a, b) => a.rests - b.rests || Number(a.member.hp || 0) - Number(b.member.hp || 0));
  if (!candidates.length) return null;
  const afterMeal = previewReadyAutoMeal(state, meal);
  if (afterMeal) {
    let restBudget = budget;
    let protectedWithoutMeal = 0;
    for (const candidate of candidates) {
      if (candidate.rests > restBudget) break;
      restBudget -= candidate.rests;
      protectedWithoutMeal += 1;
    }
    let mealBudget = budget - 1;
    let protectedAfterMeal = 0;
    const neededAfterMeal = [];
    for (const candidate of endangered) {
      const fed = getActor(afterMeal, candidate.member.id);
      if (nightSurvivalProjection(afterMeal, fed).hp > 0) {
        protectedAfterMeal += 1;
      } else {
        const needed = restsNeededBeforeNight(afterMeal, fed, mealBudget);
        if (needed > 0) neededAfterMeal.push(needed);
      }
    }
    // The party shares one AP budget. A meal cannot reserve the same last
    // rest for several injured companions and call all of them protected.
    for (const needed of neededAfterMeal.sort((a, b) => a - b)) {
      if (needed > mealBudget) break;
      mealBudget -= needed;
      protectedAfterMeal += 1;
    }
    if (protectedAfterMeal >= protectedWithoutMeal) return null;
  }
  // Execute just one ordinary paid rest, then re-evaluate; do not save a
  // plan, grant extra AP, or revive someone who cannot survive this night.
  const { member, night, rests } = candidates[0];
  return { actorId: member.id,
    reason: `밤 생존 위험: ${member.name} · 현재 HP ${Math.round(member.hp)} · 예상 밤 피해 ${night.damage} (허기 ${night.hungerDamage} · 추위 ${night.coldDamage} · 저체온 ${night.hypothermiaDamage}) · 남은 AP ${budget} · 필요한 휴식 ${rests}회. 실제 휴식을 먼저 합니다.` };
}

function autoWorkbenchMorningPlan(state) {
  // Reserve at most the first action of a stocked, non-emergency day for the
  // facility that opens research and better food production. Otherwise a
  // refuel/cook/eat loop can spend every AP preparing just one raw-meat portion.
  // This is a normal paid action, not a new saved schedule or free facility.
  if (Number(state.ap || 0) < 3 || Number(state.ap || 0) !== Number(state.apMax || 0)
    || Number(state.camp.fireLevel || 0) < 1 || Number(state.camp.shelterLevel || 0) < 1
    || Number(state.camp.workbenchLevel || 0) > 0 || !foodAvailable(state)
    || researchSystemStatus(state).unlocked || autoNightHasHypothermiaRisk(state)) return null;
  const living = livingParty(state);
  if (!living.length || living.some((member) => Number(member.hunger || 0) >= 75
    || Number(member.hp || 0) <= 45 || Number(member.stamina || 0) <= 28
    || Number(member.bodyTemp ?? 37) <= 34.4)) return null;
  const workbench = campActionRows(state).find((row) => row.id === 'workbench');
  if (workbench.enabled) return { kind: 'camp', reason: '생존 기반: 작업대를 갖춰 연구와 다음 식량 생산을 준비합니다.' };
  const missing = Object.fromEntries(workbench.materialRows
    .filter((row) => !row.met).map((row) => [row.id, row.required - row.current]));
  const regions = canSelectActionZone(state) ? revealedActionRegions(state) : [null];
  const sources = living.flatMap((actor) => regions.map((region) => {
    const regionId = region?.id || '';
    return {
      actorId: actor.id, regionId, danger: Number(region?.danger || 0),
      hp: Number(actor.hp || 0), stamina: Number(actor.stamina || 0),
      score: expectedZoneGains(state, 'gather', actor.id, regionId)
        .reduce((sum, row) => sum + Math.min(row.expected, Math.max(0, Number(missing[row.itemId] || 0))), 0),
    };
  })).filter((source) => source.score > 0)
    .sort((a, b) => b.score - a.score || a.danger - b.danger || b.hp - a.hp || b.stamina - a.stamina);
  if (!sources.length) return null;
  const materials = Object.entries(missing).map(([itemId, qty]) => `${itemName(itemId)} ${qty}개`).join(' · ');
  return { ...sources[0], kind: 'gather', reason: `생존 기반: 작업대 재료 확보 (${materials}). 오늘 남은 행동은 식사와 생존에 사용합니다.` };
}

function pickAutoCampKind(state) {
  if (Number(state.camp.fireLevel || 0) < 1 && hasResources(state.inventory, { wood: 2, stone: 2 })) return 'fire';
  if (Number(state.camp.shelterLevel || 0) < 1 && hasResources(state.inventory, { wood: 3, fiber: 2, hide: 1 })) return 'shelter';
  if (Number(state.camp.workbenchLevel || 0) < 1 && hasResources(state.inventory, { wood: 4, stone: 2 })) return 'workbench';
  if (Number(state.camp.fireLevel || 0) > 0 && Number(state.camp.fuel || 0) < 2 && hasResources(state.inventory, { wood: 1 })) return 'fuel';
  const cookingKind = autoCookingCampKind(state);
  if (cookingKind) return cookingKind;
  if (hasTechCampUnlock(state, 'archive_room') && Number(state.camp.archiveRoomLevel || 0) < 1 && hasResources(state.inventory, { wood: 5, stone: 3, fiber: 3, hide: 1 })) return 'archive';
  if (hasTechCampUnlock(state, 'scribe_desk') && Number(state.camp.scribeDeskLevel || 0) < 1 && hasResources(state.inventory, { wood: 2, stone: 2, clay: 2, fiber: 2 })) return 'scribe';
  if (hasTechCampUnlock(state, 'library_shelf') && Number(state.camp.libraryShelfLevel || 0) < 1 && hasResources(state.inventory, { wood: 4, fiber: 4, resin: 2, clay: 2 })) return 'library';
  if (Number(state.camp.fireLevel || 0) < 3 && hasResources(state.inventory, { wood: 2, stone: 2 })) return 'fire';
  if (Number(state.camp.shelterLevel || 0) < 3 && hasResources(state.inventory, { wood: 3, fiber: 2, hide: 1 })) return 'shelter';
  if (Number(state.camp.workbenchLevel || 0) < 2 && hasResources(state.inventory, { wood: 4, stone: 2 })) return 'workbench';
  return '';
}

function pickAutoZone(state, action) {
  if (action === 'hunt') {
    if (Number(state.inventory.meat || 0) < 2) return 'plains';
    if (Number(state.inventory.tooth || 0) < 1 || Number(state.inventory.sinew || 0) < 1) return 'forest';
    return 'cave';
  }
  if (Number(state.inventory.wood || 0) < 5 || Number(state.inventory.fiber || 0) < 5) return 'forest';
  if (Number(state.inventory.stone || 0) < 5 || Number(state.inventory.clay || 0) < 2 || Number(state.inventory.herb || 0) < 2) return 'river';
  if (Number(state.inventory.flint || 0) < 2 || Number(state.inventory.obsidian_shard || 0) < 1) return 'cave';
  return 'plains';
}
function pickAutoSpecializedAction(state, actionIds) {
  for (const actionId of actionIds) {
    const profile = SPECIALIZED_ACTION_DEFS.find((row) => row.id === actionId);
    if (!profile) continue;
    const actorId = pickActorForAuto(state, profile.skill);
    const row = specializedActionRows(state, actorId).find((candidate) => candidate.id === actionId);
    if (row?.available && row.chance >= 0.35) return { actionId, actorId };
  }
  return null;
}



function pickAutoProductionAction(state) {
  const targets = [
    ['forge', 'metal_tools', 1],
    ['smelt', 'metal_ingot', 2],
    ['kiln', 'pottery', 2],
    ['weave', 'woven_cloth', 2],
    ['mill', 'milled_grain', 4],
  ];
  const actorId = pickActorForAuto(state, 'craft');
  const rows = utilityActionRows(state, actorId);
  for (const [actionId, itemId, target] of targets) {
    if (Number(state.inventory[itemId] || 0) >= target) continue;
    const row = rows.find((candidate) => candidate.id === actionId);
    if (row?.available) return { actionId, actorId };
  }
  return null;
}

function pickAutoFoodJob(state, assignments, jobUnlocked, firstOffset = 1) {
  const before = forecastTribeFood(state, assignments, true, firstOffset);
  if (before.totalShortage <= 0 && before.partyShortage <= 0) return '';
  return ['farmer', 'forager', 'fisher', 'herder', 'trapper', 'hunter', 'herbalist']
    .filter(jobUnlocked)
    .map((id) => {
      const after = forecastTribeFood(state, { ...assignments, [id]: Number(assignments[id] || 0) + 1 }, true, firstOffset);
      return {
        id,
        shortageGain: before.totalShortage - after.totalShortage,
        firstDayGain: before.days[0].shortage - after.days[0].shortage,
        partyGain: before.partyShortage - after.partyShortage,
        firstPartyGain: before.days[0].partyShortage - after.days[0].partyShortage,
      };
    })
    .filter((job) => job.shortageGain > 0 || job.partyGain > 0)
    .sort((a, b) => b.shortageGain - a.shortageGain || b.firstDayGain - a.firstDayGain
      || b.partyGain - a.partyGain || b.firstPartyGain - a.firstPartyGain)[0]?.id || '';
}

function autoAssignTribeWorkers(state, assignmentSource = 'auto', forecastOffset = 1, preview = false) {
  const forecast = (assignments, includeParty = false) => forecastTribeFood(state, assignments, includeParty, forecastOffset);
  const tribe = normalizeTribeState(state.tribe);
  // Only automatic workers and genuinely unassigned newcomers are movable.
  // Re-plan them daily so idle construction and stale production do not keep
  // scarce workers away from food. Manual and legacy-save workers stay put.
  const assignments = Object.fromEntries(TRIBE_JOBS.map((job) => [
    job.id, tribe.assignments[job.id] - tribe.autoAssignments[job.id],
  ]));
  const assigned = Object.values(assignments).reduce((sum, count) => sum + Number(count || 0), 0);
  let unassigned = Math.max(0, Number(tribe.population || 0) - assigned);
  if (!unassigned) return state;

  const added = Object.fromEntries(TRIBE_JOBS.map((job) => [job.id, 0]));
  const population = Number(tribe.population || 1);
  const foodBefore = forecast(tribe.assignments, true);
  const foodShortageBefore = foodBefore.totalShortage;
  let foodWorkers = 0;
  const canStudy = researchSystemStatus(state).unlocked
    && Boolean(nextAvailableTech(normalizeResearch(state.research)));
  const jobUnlocked = (jobId) => {
    const job = TRIBE_JOBS.find((row) => row.id === jobId);
    return !job?.techId || Boolean(state.research?.completed?.[job.techId]);
  };
  // Surplus must already exist: do not borrow production from the workers
  // being allocated, a future expedition, or a meal that has not been paid.
  // Cover both living companions and two tribe settlements, with two more
  // tribe portions in reserve, before expanding material and knowledge work.
  const storedFood = forecast(Object.fromEntries(TRIBE_JOBS.map((job) => [job.id, 0])), true);
  const reserveNeed = communityFoodNeed(state) * 2;
  const canDiversify = storedFood.totalShortage <= 0 && storedFood.partyShortage <= 0
    && storedFood.days[1].reserve >= reserveNeed;
  const targets = {
    forager: canDiversify ? 2 : Math.max(2, Math.ceil(population * 0.3)),
    hunter: canDiversify ? 1 : Math.max(1, Math.ceil(population * 0.15)),
    logger: jobUnlocked('logger') ? 1 : 0,
    herbalist: jobUnlocked('herbalist') ? 1 : 0,
    trapper: jobUnlocked('trapper') ? 1 : 0,
    farmer: jobUnlocked('farmer') ? Math.max(1, Math.ceil(population * 0.2)) : 0,
    herder: jobUnlocked('herder') ? 1 : 0,
    fisher: jobUnlocked('fisher') ? 1 : 0,
    miner: jobUnlocked('miner') ? 1 : 0,
    quarryman: jobUnlocked('quarryman') ? 1 : 0,
    scholar: canStudy ? Math.max(1, Math.floor(population * 0.2)) : 0,
    builder: 0,
  };
  const selectedProject = (preview ? projectRowsForNormalizedState(state) : projectRows(state)).find((project) => project.selected && project.canWork);
  if (selectedProject) targets.builder = Math.max(1, Math.ceil(population / 5));
  const priority = canDiversify
    ? ['forager', 'hunter', 'builder', 'logger', 'herbalist', 'miner', 'quarryman', 'scholar', 'farmer', 'fisher', 'herder', 'trapper']
    : ['forager', 'hunter', 'builder', 'logger', 'herbalist', 'farmer', 'fisher', 'herder', 'trapper', 'miner', 'quarryman', 'scholar'];
  const policyId = normalizeTribeWorkPolicy(tribe.workPolicy);
  // Annual specialization can use only labor left after the ordinary food
  // priority, once start-of-year stock covers the next two whole censuses.
  const safeSpecialization = canDiversify || (isAnnualMode(state) && storedFood.totalShortage <= 0 && storedFood.partyShortage <= 0);
  const policyPlan = policyId === 'balanced' ? { priority, targets, applied: 'balanced' }
    : prioritizeTribeWorkPolicy({ id: policyId, unlocked: tribeWorkPolicyUnlocked(state), safeReserve: safeSpecialization,
      population, priority, targets, ...tribeWorkPolicyTargets(state) });

  while (unassigned > 0) {
    // Feed both the tribe and living companions before development jobs.
    const foodJobId = pickAutoFoodJob(state, assignments, jobUnlocked, forecastOffset);
    let jobId = foodJobId || policyPlan.priority.find((candidate) => (
      jobUnlocked(candidate) && Number(assignments[candidate] || 0) < Number(policyPlan.targets[candidate] || 0)
    ));
    // Daily tribe rations also share this inventory with the student party.
    // Keep the existing low-stock reserve priority beyond the current hunger
    // forecast, which cannot promise future expedition gains or meal actions.
    const foodPressure = forecast(assignments).totalShortage > 0
      || tribeFoodStock(state.inventory) < communityFoodNeed(state) * 2;
    if (!jobId && foodPressure && jobUnlocked('farmer')) jobId = 'farmer';
    if (!jobId && foodPressure) jobId = 'forager';
    if (!jobId && canStudy && policyPlan.applied !== 'research') jobId = 'scholar';
    if (!jobId) jobId = 'hunter';
    assignments[jobId] = Number(assignments[jobId] || 0) + 1;
    added[jobId] = Number(added[jobId] || 0) + 1;
    if (foodJobId) foodWorkers += 1;
    unassigned -= 1;
  }

  if (TRIBE_JOBS.every((job) => assignments[job.id] === tribe.assignments[job.id]
    && added[job.id] === tribe.autoAssignments[job.id])) return state;
  const labels = Object.fromEntries(TRIBE_JOBS.map((job) => [job.id, job.name]));
  const summary = TRIBE_JOBS
    .map((job) => [job.id, assignments[job.id] - tribe.assignments[job.id]])
    .filter(([, count]) => count !== 0)
    .map(([jobId, count]) => `${labels[jobId]} ${count > 0 ? '+' : ''}${count}`)
    .join(' \u00B7 ');
  const foodNote = foodWorkers > 0 && foodShortageBefore > 0
    ? ` 식량 부족 예방: 현재 재고·배치 기준 ${isAnnualMode(state) ? '2년' : '2일'} 부족 ${foodShortageBefore} → ${forecast(assignments).totalShortage}단위.`
    : foodWorkers > 0 ? isAnnualMode(state) ? ' 식량 공급 우선: 자동 일손으로 앞으로 두 해의 전체 인구 배식을 먼저 확보합니다.' : ' 식량 공급 우선: 자동 일손으로 앞으로 이틀의 부족 식사를 먼저 확보합니다.' : '';
  const partyNote = foodWorkers > 0 && foodBefore.partyShortage > 0
    ? ` 파티 식량 대비: 앞으로 이틀의 허기 회복 부족 ${Math.max(...foodBefore.days.map((row) => row.partyShortage))} → ${Math.max(...forecast(assignments, true).days.map((row) => row.partyShortage))}. 부족 식사 뒤 남는 실제 음식만 계산합니다.`
    : '';
  const surplusNote = canDiversify
    ? ` 비축 식량 기반 분업: 현재 비축분으로 ${isAnnualMode(state) ? '두 해의 전체 인구 배식과' : '이틀의 부족·파티 식량과'} 부족 예비식 ${reserveNeed}단위를 확보하여 자재·기록 작업을 우선합니다.`
    : '';
  return addLog({
    ...state,
    tribe: {
      ...tribe,
      assignments,
      autoAssignments: added,
      assignmentSerial: Number(tribe.assignmentSerial || 0) + 1,
    },
  }, `${isAnnualMode(state) ? '연간 공동체 일손 배치' : assignmentSource === 'settlement' ? '정착지 직업 배치' : '하루 자동 운영 직업 배치'}: ${summary}.${foodNote}${partyNote}${surplusNote}${policyPlan.applied === 'balanced' ? '' : ` ${policyPlan.applied === 'construction' ? '건설' : '기록'} 우선: 남은 필요량 안에서 실제 자동 일손을 집중했습니다.`}`);
}
function autoActionSignature(state) {
  return [
    state.day,
    state.ap,
    state.log.length,
    averageParty(state, 'hp'),
    averageParty(state, 'hunger'),
    averageParty(state, 'stamina'),
    Object.entries(state.inventory).reduce((sum, [, qty]) => sum + Number(qty || 0), 0),
  ].join(':');
}

function pickAutoFoodSupplyPlan(state) {
  const candidates = [];
  const revealed = revealedActionRegions(state);
  const regions = canSelectActionZone(state) ? revealed : [null];
  const counterattack = huntFailureDamage(state);
  const restHeal = restHealValue(state);
  const addCandidate = (actor, candidate, gains) => {
    const nutrition = gains.reduce((sum, row) => sum + (
      FOOD_RECOVERY_IDS.includes(row.itemId) ? row.expected * foodNutritionValue(state, row.itemId) : 0
    ), 0);
    if (nutrition <= 0) return;
    candidates.push({
      ...candidate,
      actorId: actor.id,
      nutrition,
      // A hunt also costs the future recovery actions needed to repair its
      // expected counterattack damage. Use the real resting heal amount.
      netNutrition: nutrition / (1 + candidate.expectedDamage / restHeal) - candidate.hungerAdd,
      hp: Number(actor.hp || 0),
      stamina: Number(actor.stamina || 0),
    });
  };
  for (const actor of livingParty(state)) {
    for (const region of regions) {
      const regionId = region?.id || '';
      for (const kind of ['gather', 'hunt']) {
        const locations = region ? [region] : revealed;
        const chance = locations.length
          ? locations.reduce((sum, location) => sum + actionChanceForRegion(state, actor.id, kind, location), 0) / locations.length
          : actionChance(state, actor.id, kind, kind === 'hunt' ? 0.42 : 0.5);
        // A healthy companion can hunt for injured peers. Do not mistake the
        // party average for this hunter's HP or send a recovering survivor
        // into a counterattack they cannot safely absorb.
        if (kind === 'hunt' && (Number(actor.hp || 0) <= Math.max(45, counterattack) || chance < 0.46)) continue;
        addCandidate(actor, {
          kind, regionId, label: kind === 'hunt' ? '사냥' : '채집',
          context: region?.name || '지도 해금 전 발견 지역 무작위',
          hungerAdd: kind === 'hunt' ? 5 : 3,
          expectedDamage: kind === 'hunt' ? (1 - chance) * counterattack : 0,
        }, expectedZoneGains(state, kind, actor.id, regionId));
      }
    }
    // Specialized gathering can also yield real berries. Compare all
    // unlocked food work, rather than letting list order choose the diet.
    for (const row of specializedActionRows(state, actor.id)) {
      if (!['farm', 'fish', 'herd', 'trap', 'herbal'].includes(row.id) || !row.available) continue;
      const region = resolveSpecializedActionRegion(state, row, '');
      addCandidate(actor, {
        kind: 'specialized', actionId: row.id, label: row.label, context: row.context,
        hungerAdd: row.hungerAdd, expectedDamage: 0,
      }, specializedExpectedGains(state, row, row.chance, region));
    }
  }
  return candidates.sort((a, b) => b.netNutrition - a.netNutrition
    || a.expectedDamage - b.expectedDamage || b.hp - a.hp || b.stamina - a.stamina)[0] || null;
}

function runAutoFoodSupplyAction(state, options) {
  const plan = pickAutoFoodSupplyPlan(state);
  if (!plan) return runGatherAction(state, pickActorForAuto(state, 'gather'), 'forest', options);
  const actor = getActor(state, plan.actorId);
  const riskNote = plan.expectedDamage > 0 ? ` · 반격 후 예상 휴식 ${(plan.expectedDamage / restHealValue(state)).toFixed(1)}회` : '';
  const planned = addLog(state, `식량 확보: ${actor.name}의 ${plan.label} · ${plan.context}. 예상 식량 허기 회복 ${plan.nutrition.toFixed(1)} · 행동 허기 +${plan.hungerAdd}${riskNote}. 실제 수확은 성공 여부에 따라 달라집니다.`);
  if (plan.kind === 'specialized') return runSpecializedAction(planned, plan.actorId, plan.actionId, '', options);
  if (plan.kind === 'hunt') return runHuntAction(planned, plan.actorId, plan.regionId, options);
  return runGatherAction(planned, plan.actorId, plan.regionId, options);
}

function runAutoGoalPriorityAction(state, goal, options) {
  if (goal === 'completion') {
    const plan = autoArchiveDevelopmentPlan(state);
    if (!plan) return null;
    const planned = addLog(state, `기초 완주 우선: ${plan.reason}`);
    if (plan.kind === 'craft') return runCraftAction(planned, pickActorForAuto(state, 'craft'), plan.id, options);
    if (plan.kind === 'camp') return runCampAction(planned, pickActorForAuto(state, 'craft'), plan.id, options);
    if (plan.kind === 'hunt') return runHuntAction(planned, plan.actorId, plan.regionId, options);
    return runGatherAction(planned, plan.actorId, plan.regionId, options);
  }

  const actorId = pickActorForAuto(state, 'craft');
  const actor = getActor(state, actorId);
  const canPayStamina = (cost) => Number(actor?.stamina || 0) >= Number(cost || 0);
  if (goal === 'exploration') {
    const survey = utilityActionRows(state, actorId).find((row) => row.id === 'survey');
    if (!survey?.available || !canPayStamina(survey.staminaCost)) return null;
    return runUtilityAction(addLog(state, '탐사 우선: 실제 지도 답사로 미답 지역을 조사합니다.'), actorId, 'survey', options);
  }

  if (goal !== 'development') return null;
  const project = projectRows(state).find((row) => row.selected && row.canWork && row.progress < row.work);
  if (project && canPayStamina(projectActionEstimate(state, actorId, project.id).staminaCost)) {
    return runProjectAction(addLog(state, `장기 발전 우선: 선택한 ${project.name} 공동 사업을 진행합니다.`), actorId, project.id, options);
  }
  if (Number(state.day || 1) >= 2) {
    const tech = getTechnology(state.research.selectedTechId);
    const civic = getCivic(state.civics.selectedCivicId);
    const researchEstimate = researchActionEstimate(state, actorId);
    const civicEstimate = civicActionEstimate(state, actorId);
    const canResearch = tech && !state.research.completed?.[tech.id]
      && Number(state.research.progress?.[tech.id] || 0) < tech.cost
      && prereqsMet(state.research, tech) && researchEstimate.unlocked
      && canPayStamina(researchEstimate.staminaCost);
    const canAdvanceCivic = civic && !state.civics.completed?.[civic.id]
      && Number(state.civics.progress?.[civic.id] || 0) < civic.cost
      && prereqsMet(state.research, civic) && civicEstimate.unlocked
      && canPayStamina(civicEstimate.staminaCost);
    // Alternate paid study priorities when both selected targets can progress.
    if (canAdvanceCivic && (!canResearch || Number(state.ap || 0) % 2 === 0)) {
      return runCivicAction(addLog(state, `장기 발전 우선: 선택한 ${civic.name} 제도를 진행합니다.`), actorId, options);
    }
    if (canResearch) {
      return runResearchAction(addLog(state, `장기 발전 우선: 선택한 ${tech.name} 기술을 연구합니다.`), actorId, options);
    }
  }
  const production = pickAutoProductionAction(state);
  if (!production) return null;
  const productionRow = utilityActionRows(state, production.actorId).find((row) => row.id === production.actionId);
  if (!productionRow?.available
    || Number(getActor(state, production.actorId)?.stamina || 0) < Number(productionRow.staminaCost || 0)) return null;
  return runUtilityAction(addLog(state, `장기 발전 우선: ${productionRow.label} 생산을 진행합니다.`), production.actorId, production.actionId, options);
}

function runNextAutoArchiveAction(state, options = {}) {
  const living = livingParty(state);
  const careActorId = pickAutoCareActor(state);
  const careActor = getActor(state, careActorId);
  const foodStock = foodUnitCount(state);
  const hungry = foodRecoveryTargets(state).filter((member) => Number(member.hunger || 0) >= 46);
  const nightNeedsFuel = autoNightNeedsFire(state) && Number(state.camp.fuel || 0) <= 0;
  const hungerEmergency = living.some((member) => Number(member.hunger || 0) >= 75);
  if (nightNeedsFuel && hasResources(state.inventory, { wood: 1 }) && autoNightHasHypothermiaRisk(state)) {
    const planned = addLog(state, '저체온 위험: 식사만으로 막기 어려운 밤 추위가 예상되어, 실제 나무를 써서 모닥불 연료를 먼저 준비합니다.');
    return runCampAction(planned, pickActorForAuto(state, 'craft'), 'fuel', options);
  }
  const canTreat = Number(state.inventory.herb_tonic || 0) > 0
    || (recipeUnlockInfo(state, 'herb_tonic').unlocked && hasResources(state.inventory, { herb: 2, berry: 1 }));
  if (living.some((member) => Number(member.hp || 0) <= 30) && canTreat) {
    return runRecoveryChoiceAction(state, careActorId, 'field_tonic', options);
  }
  if (nightNeedsFuel && !hungerEmergency) {
    if (hasResources(state.inventory, { wood: 1 })) {
      const planned = addLog(state, '밤 대비: 대피소와 보온 장비만으로 추위를 막기 어려워 모닥불 연료를 준비합니다.');
      return runCampAction(planned, pickActorForAuto(state, 'craft'), 'fuel', options);
    }
    if (Number(state.ap || 0) >= 2 && !hungry.length) {
      const logging = pickAutoSpecializedAction(state, ['logging']);
      if (logging) return runSpecializedAction(state, logging.actorId, logging.actionId, '', options);
      return runGatherAction(state, pickActorForAuto(state, 'gather'), 'forest', options);
    }
  }
  const coldCampKind = hungerEmergency && !autoNightHasHypothermiaRisk(state) ? '' : autoColdCampKind(state);
  if (coldCampKind) {
    const planned = addLog(state, '밤 대비: 현재 보온으로 추위를 막기 어려워 캠프를 보강합니다.');
    return runCampAction(planned, pickActorForAuto(state, 'craft'), coldCampKind, options);
  }
  const workbenchMorning = autoWorkbenchMorningPlan(state);
  if (workbenchMorning) {
    const planned = addLog(state, workbenchMorning.reason);
    if (workbenchMorning.kind === 'camp') return runCampAction(planned, pickActorForAuto(state, 'craft'), 'workbench', options);
    return runGatherAction(planned, workbenchMorning.actorId, workbenchMorning.regionId, options);
  }
  const meal = autoMealPlan(state, careActorId);
  const rescue = autoNightRescuePlan(state, meal);
  if (rescue) return runRestAction(addLog(state, rescue.reason), rescue.actorId, options);
  if (meal) {
    if (meal.kind === 'camp') return runCampAction(state, meal.actorId, meal.campKind, options);
    if (meal.kind === 'ration_break') return runRecoveryChoiceAction(state, meal.actorId, 'ration_break', options);
    const recipient = getActor(state, meal.actorId);
    const priority = foodRecoveryPriorityText(recipient);
    const planned = priority ? addLog(state, `${priority} 식사합니다. 위독한 굶주린 대원을 먼저 보호합니다.`) : state;
    return runEatAction(planned, meal.actorId, options);
  }
  // Rest is only a short-term rescue when the remaining paid actions can
  // cover tonight's damage. Otherwise hunger still needs real procurement.
  if (hungerEmergency) return runAutoFoodSupplyAction(state, options);
  if (Number(careActor?.hp || 0) <= 45 || Number(careActor?.stamina || 0) <= 28 || Number(careActor?.bodyTemp ?? 37) <= 34.4) {
    return runRestAction(state, careActorId, options);
  }

  // Once urgent hunger and recovery are handled, finish affordable basic
  // facilities before repeating expeditions forever with production locked.
  const researchGateCampKind = researchSystemStatus(state).unlocked ? '' : pickAutoCampKind(state);
  if (['fire', 'shelter', 'workbench'].includes(researchGateCampKind)) {
    return runCampAction(state, pickActorForAuto(state, 'craft'), researchGateCampKind, options);
  }
  if (hungry.length && foodStock < living.length + 2) {
    return runAutoFoodSupplyAction(state, options);
  }

  const needsResearchShelter = Number(state.camp.fireLevel || 0) >= 1
    && Number(state.camp.shelterLevel || 0) < 1;
  if (needsResearchShelter) {
    if (Number(state.inventory.hide || 0) < 1) {
      return runHuntAction(state, pickActorForAuto(state, 'hunt'), 'plains', options);
    }
    if (Number(state.inventory.wood || 0) < 3 || Number(state.inventory.fiber || 0) < 2) {
      return runGatherAction(state, pickActorForAuto(state, 'gather'), 'forest', options);
    }
  }

  const survivalEmergency = living.some(member => Number(member.hunger || 0) >= 75
    || Number(member.hp || 0) <= 30 || Number(member.bodyTemp ?? 37) <= 34.4)
    || autoNightHasHypothermiaRisk(state);
  const heirCandidate = !survivalEmergency && lineageSummary(state).rows.find(row => row.warning && row.canPrepare);
  if (heirCandidate) return prepareSuccessorAction(state, heirCandidate.actorId, options);

  const studyThreshold = Math.max(1, Math.floor(Number(state.apMax || state.ap || 1) / 2));
  const developmentWindow = Number(state.ap || 0) > studyThreshold;
  const campKind = developmentWindow ? pickAutoCampKind(state) : '';
  if (campKind === 'fuel') return runCampAction(state, pickActorForAuto(state, 'craft'), campKind, options);
  const clothingPlan = developmentWindow ? autoWarmClothingPlan(state) : null;
  if (clothingPlan) {
    const crafted = runCraftAction(addLog(state, clothingPlan.reason), pickActorForAuto(state, 'craft'), clothingPlan.id, options);
    // Fit only a genuinely produced garment; failed crafting keeps its cost
    // and failure result rather than being hidden by a no-op equipment log.
    return Number(crafted.inventory[clothingPlan.itemId] || 0) > Number(state.inventory[clothingPlan.itemId] || 0)
      ? autoEquipAction(crafted, 'weather') : crafted;
  }
  const autoGoal = normalizeAutoDayGoal(options.autoGoal);
  if (autoGoal !== 'default') {
    if (foodStock < living.length + 1) return runAutoFoodSupplyAction(state, options);
    const goalAction = runAutoGoalPriorityAction(state, autoGoal, options);
    if (goalAction) return goalAction;
  }
  const archivePlan = developmentWindow ? autoArchiveDevelopmentPlan(state) : null;
  if (archivePlan) {
    const planned = addLog(state, archivePlan.reason);
    if (archivePlan.kind === 'craft') return runCraftAction(planned, pickActorForAuto(state, 'craft'), archivePlan.id, options);
    if (archivePlan.kind === 'camp') return runCampAction(planned, pickActorForAuto(state, 'craft'), archivePlan.id, options);
    if (archivePlan.kind === 'hunt') return runHuntAction(planned, archivePlan.actorId, archivePlan.regionId, options);
    return runGatherAction(planned, archivePlan.actorId, archivePlan.regionId, options);
  }
  const recipe = developmentWindow ? pickAutoRecipe(state) : null;
  if (recipe && Number(state.counters?.craft || 0) < Number(state.counters?.gather || 0) + 2) {
    return runCraftAction(state, pickActorForAuto(state, 'craft'), recipe.id, options);
  }
  if (campKind) return runCampAction(state, pickActorForAuto(state, 'craft'), campKind, options);

  const specializedPriorities = [];
  if (Number(state.inventory.wood || 0) < 6 || Number(state.inventory.resin || 0) < 1) specializedPriorities.push('logging');
  if (Number(state.inventory.herb || 0) < 3) specializedPriorities.push('herbal');
  if (Number(state.inventory.grain || 0) < 3 || (state.research.completed?.WATERMILL && Number(state.inventory.milled_grain || 0) < 4)) specializedPriorities.push('farm');
  if (Number(state.inventory.fish || 0) < 2) specializedPriorities.push('fish');
  if (Number(state.inventory.milk || 0) + Number(state.inventory.meat || 0) < 3) specializedPriorities.push('herd');
  if (Number(state.inventory.meat || 0) < 2 || Number(state.inventory.hide || 0) < 2 || Number(state.inventory.sinew || 0) < 1) specializedPriorities.push('trap');
  if (Number(state.inventory.stone || 0) < 6 || Number(state.inventory.flint || 0) < 2 || (state.research.completed?.BRONZE_WORKING && Number(state.inventory.metal_ore || 0) < 2)) specializedPriorities.push('mine');
  if (Number(state.inventory.stone || 0) < 8 || Number(state.inventory.clay || 0) < 2) specializedPriorities.push('quarry');
  const specialized = developmentWindow
    ? pickAutoSpecializedAction(state, specializedPriorities)
    : null;
  if (specialized) {
    return runSpecializedAction(state, specialized.actorId, specialized.actionId, '', options);
  }

  const production = developmentWindow ? pickAutoProductionAction(state) : null;
  if (production) {
    return runUtilityAction(state, production.actorId, production.actionId, options);
  }

  const research = researchSummary(state);
  const activeCivic = activeCivicForState(state);
  const researchStatus = researchSystemStatus(state);
  if (
    researchStatus.actionUnlocked
    && activeCivic
    && Number(state.day || 1) >= 2 && Number(state.day || 1) % 2 === 0
    && Number(state.ap || 0) === studyThreshold
  ) {
    return runCivicAction(state, pickActorForAuto(state, 'craft'), options);
  }
  if (
    researchStatus.actionUnlocked
    && research.selected && !research.selected.completed
    && Number(state.day || 1) >= 2 && Number(state.ap || 0) <= studyThreshold
  ) {
    return runResearchAction(state, pickActorForAuto(state, 'craft'), options);
  }

  if (foodStock < living.length + 1) {
    return runAutoFoodSupplyAction(state, options);
  }
  return runGatherAction(state, pickActorForAuto(state, 'gather'), pickAutoZone(state, 'gather'), options);
}

export function runAutoDayAction(state, options = {}) {
  if (isAnnualMode(state)) return runSettlementYearAction(state, annualActionStamp(state), options);
  let next = normalizeState(state);
  if (next.ended || Number(next.ap || 0) <= 0) return next;
  const autoOptions = { ...options, autoWorkforce: true };
  next = autoAssignTribeWorkers(next);
  const hasEquipmentPool = Object.entries(buildEquipmentPool(next))
    .some(([itemId, qty]) => Number(qty || 0) > 0 && ITEMS[itemId]?.type === 'equip');
  if (hasEquipmentPool) {
    next = autoEquipAction(next, Number(next.weather?.cold || 0) >= 5 ? 'weather' : 'role');
  }

  const startDay = next.day;
  let steps = 0;
  while (!next.ended && Number(next.ap || 0) > 0 && next.day === startDay && steps < 16) {
    const before = autoActionSignature(next);
    next = runNextAutoArchiveAction(next, autoOptions);
    steps += 1;
    if (autoActionSignature(next) === before) {
      next = runGatherAction(next, pickActorForAuto(next, 'gather'), pickAutoZone(next, 'gather'), autoOptions);
      steps += 1;
      if (autoActionSignature(next) === before) break;
    }
  }

  // Counted for the account reward: runs mostly played automatically grant
  // credits but no LP (see the reward contract's assistedAutoDayShare).
  if (steps > 0) {
    next = { ...next, counters: { ...next.counters, autoDays: Number(next.counters?.autoDays || 0) + 1 } };
  }
  return addLog(next, `하루 자동 운영 완료: ${steps}회 행동 처리, Day ${next.day}, AP ${next.ap}/${next.apMax}.`);
}
