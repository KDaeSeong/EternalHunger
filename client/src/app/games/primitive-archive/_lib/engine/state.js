import {
  BASE_LOG_LIMIT, ARCHIVE_LOG_LIMIT_BONUS, DIALOGUES, RIVAL_TRIBES, TECH_TREE, TECHNOLOGY_TREE,
  CIVIC_TREE, applyOwnedPerks, clamp, difficultyKey, difficultyPreset, initEquipmentForParty,
  initExplorationState, initDiplomacyState, initMetaState, initProjectState, initResearchState,
  initCivicState, initTribeState, makeParty, normalizeEquipment, normalizeExplorationState,
  normalizeDiplomacyState, normalizeProjectState, normalizeResearch, normalizeCivics,
  normalizeTribeState, rollWeather,
} from '../primitiveArchiveData.js';
import { itemName } from '../primitiveArchiveText.js';
import { getCivic, prereqsMet, missingPrereqNames } from '../primitiveArchiveResearch.js';
import { normalizeGameplayPerkCodes } from '../../../../../utils/gameplayPerks.js';
import { createFounderHistory, normalizeFounderHistory } from '../primitiveArchiveFounders.js';
import { createLineage, normalizeLineage } from '../primitiveArchiveLineage.js';
import { createAncestralFaith, normalizeAncestralFaith } from '../primitiveArchiveAncestralFaith.js';
import { createProjectTradition, normalizeProjectTradition } from '../primitiveArchiveProjectTradition.js';
import { isAnnualMode, isValidAnnualCalendar } from '../primitiveArchiveCalendar.js';
import { isValidAnnualHarvestState } from '../primitiveArchiveAnnualHarvest.js';
import { isValidMonumentLegacyState } from '../primitiveArchiveMonument.js';
import { isValidAnnualTradeRouteState } from '../primitiveArchiveTradeRoute.js';
import { isValidAnnualOutpostState } from '../primitiveArchiveOutpost.js';

export function perkLevel(meta, perkId) {
  return Math.max(0, Number(meta?.ownedPerks?.[perkId] || 0));
}

export const SHOP_PERK_USE_LIMITS = Object.freeze({ carefulGather: 3, researchNotes: 10 });
export const CAREFUL_GATHER_BASIC_RESOURCES = new Set(['wood', 'stone', 'fiber', 'berry', 'clay', 'herb', 'flint']);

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

export function shopPerkHas(state, code) {
  return Array.isArray(state?.shopPerks?.codes) && state.shopPerks.codes.includes(code);
}

export function spendShopPerkUse(state, key) {
  const uses = normalizedShopPerkUses(state?.shopPerks?.uses);
  const limit = SHOP_PERK_USE_LIMITS[key];
  if (!limit || uses[key] >= limit) return state;
  return { ...state, shopPerks: { ...normalizeShopPerks(state.shopPerks), uses: { ...uses, [key]: uses[key] + 1 } } };
}

export const DEVELOPER_ACTION_IDS = ['gather', 'hunt', 'craft', 'logging', 'herbal', 'trap', 'farm', 'herd', 'fish', 'mine', 'quarry'];

// `used` stays true for the rest of a run once any developer adjustment has been
// active, so a run cannot switch the tools off just before settling and still
// earn perk points or a run record.
export function normalizeDeveloperTools(value = {}) {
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

export function addDialogueLog(state, actorId, action, result = 'success', rng = Math.random) {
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

export function materialRequirementRows(inventory = {}, requires = {}) {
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

export function materialRequirementText(rows = []) {
  return rows.map((row) => `${row.name} ${row.current}/${row.required}`).join(' · ');
}

function availableTechNames(research, excludeTechId = '') {
  return TECHNOLOGY_TREE
    .filter((row) => row.id !== excludeTechId && !research.completed?.[row.id] && prereqsMet(research, row))
    .sort((a, b) => Number(a.tier || 1) - Number(b.tier || 1) || a.cost - b.cost)
    .map((row) => row.name);
}

export function missingPrereqMessage(research, tech) {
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

export function nextAvailableTech(research) {
  return TECHNOLOGY_TREE
    .filter((tech) => !research.completed?.[tech.id] && prereqsMet(research, tech))
    .sort((a, b) => Number(a.tier || 1) - Number(b.tier || 1) || a.cost - b.cost)[0] || null;
}

export function nextAvailableCivic(research, civics) {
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

export function withNormalizedAcademicSelections(state) {
  // Reconcile only after the existing academic stages. Earlier selection would
  // change which target receives later RP/CP within this same action.
  const { research, civics } = normalizeAcademicSelections(state.research, state.civics);
  return research === state.research && civics === state.civics ? state : { ...state, research, civics };
}

export function hasTechPassive(state, passiveId) {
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

export function livingActorForAction(state, actorId) {
  return state.party.find((member) => member.id === actorId && Number(member.hp || 0) > 0) || null;
}

export function updateActor(state, actorId, patch) {
  return {
    ...state,
    party: state.party.map((member) => member.id === actorId ? { ...member, ...patch } : member),
  };
}

export const EVENT_CHAIN_TTL_DAYS = 3;
export const EVENT_CHAIN_DEFS = {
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

export function normalizeEventChains(chains, currentDay = 1) {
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

export function livingParty(state) {
  return state.party.filter((member) => Number(member.hp || 0) > 0);
}

export function livingPartyVitals(state) {
  const scoped = { party: livingParty(state) };
  return {
    hp: averageParty(scoped, 'hp'),
    hunger: averageParty(scoped, 'hunger'),
    stamina: averageParty(scoped, 'stamina'),
    bodyTemp: scoped.party.length ? averageBodyTemp(scoped) : 37,
    count: scoped.party.length,
  };
}
