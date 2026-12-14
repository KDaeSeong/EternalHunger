import {
  TECHNOLOGY_TREE, CIVIC_TREE, clamp, normalizeResearch, normalizeCivics, normalizeTribeState,
} from '../primitiveArchiveData.js';
import {
  getTechnology, getCivic, prereqsMet, researchUnlockGroups, researchSystemStatus, civicsSystemStatus,
  researchTriggerProgress,
} from '../primitiveArchiveResearch.js';
import { isAnnualMode } from '../primitiveArchiveCalendar.js';
import { monumentEvidence } from '../primitiveArchiveMonument.js';
import {
  addLog, missingPrereqMessage, nextAvailableTech, nextAvailableCivic, hasTechPassive, passiveStackCount,
} from './state.js';
import { hasCompletedProject, finishMonumentTask, exchangeTechnology } from './projects.js';

function bookSystemActive(state) {
  return hasTechPassive(state, 'BOOK_SYSTEM_UNLOCK');
}

export function bookCraftChanceBonus(state) {
  if (!bookSystemActive(state) || Number(state.inventory?.book_craft_guide || 0) <= 0) return 0;
  return 0.04 + Number(state.camp?.libraryShelfLevel || 0) * 0.02 + (hasTechPassive(state, 'BOOK_BONUS_UP') ? 0.01 : 0);
}

export function bookCampStaminaReduction(state) {
  if (!bookSystemActive(state) || Number(state.inventory?.book_camp_manual || 0) <= 0) return 0;
  return 2 + Number(state.camp?.libraryShelfLevel || 0) + (hasTechPassive(state, 'BOOK_BONUS_UP') ? 1 : 0);
}

export function bookResearchBonus(state) {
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

export function addResearchProgress(state, techId, points, source = '연구', options = {}) {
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

export function addCivicProgress(state, civicId, points, source = '문화', options = {}) {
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

export function applyResearchBreakthroughs(state) {
  return applyCivicInspirations(applyResearchBreakthrough(state, 'eureka'));
}

export function recordResearchEvent(state, event) {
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

export function autoResearchForDay(state) {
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

export function autoResearchForTurn(state) {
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

export function activeCivicForState(state) {
  const research = normalizeResearch(state.research);
  const civics = normalizeCivics(state.civics, research);
  const selected = getCivic(civics.selectedCivicId);
  if (selected && !civics.completed?.[selected.id] && prereqsMet(research, selected)) return selected;
  return nextAvailableCivic(research, civics);
}

export function debateTargetsForState(state) {
  if (!researchSystemStatus(state).unlocked) return { technology: null, civic: null };
  return { technology: exchangeTechnology(state), civic: activeCivicForState(state) };
}

export function autoCivicsForDay(state) {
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

export function autoCivicsForTurn(state) {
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
