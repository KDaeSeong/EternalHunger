import {
  IRRIGATION_PROJECT_ID, TRIBE_PROJECTS, normalizeProjectState, normalizeResearch,
} from '../primitiveArchiveData.js';
import { itemName } from '../primitiveArchiveText.js';
import { getTech, getTechnology, prereqsMet } from '../primitiveArchiveResearch.js';
import { markProjectTraditionCompleted } from '../primitiveArchiveProjectTradition.js';
import { isAnnualMode } from '../primitiveArchiveCalendar.js';
import { monumentEvidence } from '../primitiveArchiveMonument.js';
import { normalizeState, addLog, addItems, hasResources, nextAvailableTech } from './state.js';

export function getProject(projectId) {
  return TRIBE_PROJECTS.find((project) => project.id === projectId) || null;
}

export function hasCompletedProject(state, projectId) {
  return Boolean(normalizeProjectState(state?.projects).completed?.[projectId]);
}

export function projectPrereqsMet(state, project) {
  if (project?.annualOnly && !isAnnualMode(state)) return false;
  const research = normalizeResearch(state?.research);
  return (project?.prereqs || []).every((techId) => Boolean(research.completed?.[techId]));
}

export function nextAvailableProjectId(state, completed = normalizeProjectState(state?.projects).completed) {
  return TRIBE_PROJECTS.find((project) => !completed?.[project.id] && projectPrereqsMet(state, project))?.id || '';
}

export function finishMonumentTask(state, kind, target) {
  const entry = state.monumentLegacy;
  if (!entry || entry.completedYear !== null || entry.targetId !== target.id || monumentEvidence(entry.deed)?.kind !== kind
    || (kind === 'research' && entry.directResearchPoints <= 0)) return state;
  return addLog({ ...state, monumentLegacy: { ...entry, completedYear: state.calendar.completedYears } },
    `석조 기념물 전승 과제 완수: ${target.name}.`);
}

export function completeProjectIfReady(state, project, source = '') {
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

export function projectRowsForNormalizedState(current) {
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

export function exchangeTechnology(state) {
  const research = normalizeResearch(state.research);
  const selected = getTechnology(research.selectedTechId);
  return selected && !research.completed?.[selected.id] && prereqsMet(research, selected)
    ? selected
    : nextAvailableTech(research);
}

export function formatRequires(requires) {
  return Object.entries(requires).map(([id, qty]) => `${itemName(id)} ${qty}`).join(', ');
}

export function formatGains(entries) {
  if (!entries.length) return '획득 없음';
  return entries.map(([id, qty]) => `${itemName(id)} +${qty}`).join(', ');
}
