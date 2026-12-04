import { RECIPES, STONE_MONUMENT_PROJECT_ID, TECHNOLOGY_TREE, TRIBE_PROJECTS } from './primitiveArchiveData.js';
import { isValidFounderDeed } from './primitiveArchiveFounders.js';

const projects = new Map(TRIBE_PROJECTS.map(row => [row.id, row]));
const technologies = new Map(TECHNOLOGY_TREE.map(row => [row.id, row]));
const facilities = new Map([
  ['fire', '모닥불'], ['shelter', '대피소'], ['workbench', '작업대'],
  ['archive', '기록실'], ['scribe', '필사대'], ['library', '서가'],
]);
const fields = ['version', 'founderId', 'deed', 'successorId', 'assignedYear', 'targetId', 'directResearchPoints', 'completedYear'];

export function monumentEvidence(deed) {
  if (!deed) return null;
  if (deed.kind === 'research_contribution') {
    const tech = technologies.get(deed.target);
    return tech ? { kind: 'research', label: `${tech.name} 연구 기여` } : null;
  }
  let label = '';
  if (deed.kind === 'craft') {
    const recipe = RECIPES.find(row => row.id === deed.target);
    if (recipe) label = `${recipe.name} 제작`;
  } else if (deed.kind === 'camp') {
    if (facilities.has(deed.target)) label = `${facilities.get(deed.target)} 건설`;
  } else if (deed.kind === 'project') {
    const project = projects.get(deed.target);
    if (project) label = `${project.name} 건설 작업`;
  }
  return label ? { kind: 'project', label } : null;
}

function observedSuccessor(state, actorId) {
  const members = state.lineage?.members;
  if (!Array.isArray(members)) return null;
  const person = members.find(row => row?.actorId === actorId);
  return person?.generation > 0 && members.some(row => row?.successorId === actorId
    && row.founderId === person.founderId && row.generation + 1 === person.generation) ? person : null;
}

export function activeMonumentSuccessor(state, actorId) {
  const person = observedSuccessor(state, actorId);
  return Boolean(person && ['active', 'elder'].includes(person.stage)
    && state.party?.some(actor => actor.id === actorId && actor.hp > 0));
}

export function isValidMonumentLegacyState(state) {
  if (!Object.hasOwn(state, 'monumentLegacy')) return true;
  const entry = state.monumentLegacy;
  const calendar = state.calendar;
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)
    || Object.keys(entry).length !== fields.length || !fields.every(key => Object.hasOwn(entry, key))
    || entry.version !== 1 || calendar?.mode !== 'annual' || !Number.isSafeInteger(calendar.completedYears)
    || !state.projects?.completed?.[STONE_MONUMENT_PROJECT_ID]
    || !Number.isSafeInteger(entry.assignedYear) || entry.assignedYear < 0 || entry.assignedYear > calendar.completedYears
    || (entry.completedYear !== null && (!Number.isSafeInteger(entry.completedYear)
      || entry.completedYear < entry.assignedYear || entry.completedYear > calendar.completedYears))) return false;
  const assignedDay = calendar.startedDay + entry.assignedYear;
  const history = state.founderHistory;
  const founder = history?.foundersKnown === true && Array.isArray(history.members)
    && history.members.find(member => member?.actorId === entry.founderId && member.isFounder);
  const successor = observedSuccessor(state, entry.successorId);
  if (!Number.isSafeInteger(assignedDay) || !founder || !successor || successor.enteredDay > assignedDay
    || !isValidFounderDeed(entry.deed, founder.firstObservedDay, assignedDay) || !(founder.tallies?.[entry.deed.kind] > 0)) return false;
  const evidence = monumentEvidence(entry.deed);
  if (!evidence || !Number.isSafeInteger(entry.directResearchPoints) || entry.directResearchPoints < 0) return false;
  if (evidence.kind === 'project') {
    const target = projects.get(entry.targetId);
    return Boolean(target && target.id !== STONE_MONUMENT_PROJECT_ID && entry.directResearchPoints === 0
      && (entry.completedYear === null || (state.projects.completed?.[target.id] === true
        && state.projects.resourceCommitted?.[target.id] === true && state.projects.progress?.[target.id] === target.work)));
  }
  const target = technologies.get(entry.targetId);
  return Boolean(target && entry.directResearchPoints <= target.cost
    && entry.directResearchPoints <= Number(state.research?.progress?.[target.id] || 0)
    && (entry.completedYear === null || (entry.directResearchPoints > 0 && state.research?.completed?.[target.id] === true)));
}
