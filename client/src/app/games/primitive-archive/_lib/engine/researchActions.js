import { clamp, normalizeProjectState, normalizeTribeState } from '../primitiveArchiveData.js';
import { objectParticle, topicParticle, directionParticle } from '../primitiveArchiveText.js';
import {
  getTechnology, getCivic, prereqsMet, missingPrereqNames, researchSystemStatus, civicsSystemStatus,
} from '../primitiveArchiveResearch.js';
import {
  buildTechRows, buildCivicRows, researchInspirationRows as technologyInspiration,
  civicsInspirationRows as civicInspiration, researchPlannerRows as technologyPlan,
  civicsPlannerRows as civicPlan,
} from '../primitiveArchiveGrowthRows.js';
import { GAMEPLAY_PERK_CODES } from '../../../../../utils/gameplayPerks.js';
import { recordFounderDeed } from '../primitiveArchiveFounders.js';
import { prepareLineageSuccessor } from '../primitiveArchiveLineage.js';
import { ancestralStudyBonus, consumeAncestralFavor } from '../primitiveArchiveAncestralFaith.js';
import { isAnnualMode } from '../primitiveArchiveCalendar.js';
import {
  SHOP_PERK_USE_LIMITS, shopPerkHas, spendShopPerkUse, normalizeState, addLog, addDialogueLog,
  spendResources, hasResources, missingPrereqMessage, nextAvailableTech, hasTechPassive, getActor,
  livingActorForAction, livingPartyVitals,
} from './state.js';
import {
  getProject, hasCompletedProject, nextAvailableProjectId, completeProjectIfReady, projectRows,
} from './projects.js';
import {
  bookResearchBonus, addResearchProgress, addCivicProgress, recordResearchEvent, activeCivicForState,
} from './advancement.js';
import { foodUnitCount } from './food.js';
import { afterAction } from './day.js';

export function prepareSuccessorAction(state, actorId, options = {}) {
  const current = state;
  const result = prepareLineageSuccessor(current, actorId);
  if (!result.ok) return addLog(current, result.reason);
  const recorded = recordFounderDeed(result.state, { actorId, kind: 'project', success: true, target: 'successor_preparation' });
  return afterAction(addLog(recorded, result.message), actorId, 4, 1, options);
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

export function techRows(state) {
  return buildTechRows(normalizeState(state));
}

export function civicRows(state) {
  return buildCivicRows(normalizeState(state));
}

export function researchSummary(state) {
  return buildTechRows(normalizeState(state), true);
}

export function civicsSummary(state) {
  return buildCivicRows(normalizeState(state), true);
}

export function researchInspirationRows(state) {
  return technologyInspiration(normalizeState(state));
}

export function civicsInspirationRows(state) {
  return civicInspiration(normalizeState(state));
}

export function researchPlannerRows(state, rows = techRows(state)) {
  const current = normalizeState(state);
  return technologyPlan(current, rows, livingPartyVitals(current), foodUnitCount(current), researchSystemStatus(state));
}

export function civicsPlannerRows(state, rows = civicRows(state)) {
  return civicPlan(rows, civicsSystemStatus(state));
}
