import {
  isValidTribeProductionReceipt,
  normalizeTribeWorkPolicy,
} from '../primitiveArchiveWorkPolicy.js';
import {
  DEFAULT_TRIBE_PROCESSING_PLAN,
  isValidOptionalTribeProcessing,
  normalizeTribeProcessingPlan,
} from '../primitiveArchiveProcessing.js';
import {
  DEFAULT_TRIBE_EDUCATION_PLAN,
  isValidOptionalTribeEducation,
  normalizeTribeEducationPlan,
} from '../primitiveArchiveEducation.js';
import { WORLD_REGIONS, TRIBE_PROJECTS, TRIBE_JOBS, RIVAL_TRIBES } from './world.js';
import { ITEMS } from './items.js';

export function initExplorationState() {
  return {
    selectedRegionId: 'whisper-woods',
    revealed: Object.fromEntries(WORLD_REGIONS.map((region) => [region.id, Boolean(region.revealedAtStart)])),
    visits: {},
    lastDiscoveredId: '',
    discoverySerial: 0,
    patrolCharges: 0,
    drillCharges: 0,
    seasonPlanCharges: 0,
    irrigationCharges: 0,
    roadCharges: 0,
  };
}

export function normalizeExplorationState(value = {}) {
  const base = initExplorationState();
  const sourceRevealed = value.revealed && typeof value.revealed === 'object' ? value.revealed : {};
  const revealed = Object.fromEntries(WORLD_REGIONS.map((region) => [
    region.id,
    Boolean(region.revealedAtStart || sourceRevealed[region.id]),
  ]));
  const selectedCandidate = WORLD_REGIONS.find((region) => region.id === value.selectedRegionId && revealed[region.id] && !region.safe);
  return {
    ...base,
    ...value,
    selectedRegionId: selectedCandidate?.id || base.selectedRegionId,
    revealed,
    visits: Object.fromEntries(WORLD_REGIONS.map((region) => [
      region.id,
      Math.max(0, Number(value.visits?.[region.id] || 0)),
    ])),
    lastDiscoveredId: WORLD_REGIONS.some((region) => region.id === value.lastDiscoveredId) ? value.lastDiscoveredId : '',
    discoverySerial: Math.max(0, Number(value.discoverySerial || 0)),
    patrolCharges: Math.min(2, Math.max(0, Number(value.patrolCharges || 0))),
    drillCharges: Math.min(3, Math.max(0, Number(value.drillCharges || 0))),
    seasonPlanCharges: Math.min(3, Math.max(0, Number(value.seasonPlanCharges || 0))),
    irrigationCharges: Math.min(3, Math.max(0, Number(value.irrigationCharges || 0))),
    roadCharges: Math.min(4, Math.max(0, Number(value.roadCharges || 0))),
  };
}

export function initProjectState() {
  return {
    selectedProjectId: TRIBE_PROJECTS[0]?.id || '',
    progress: {},
    resourceCommitted: {},
    completed: {},
    lastCompletedId: '',
    completionSerial: 0,
  };
}

export function normalizeProjectState(value = {}) {
  const base = initProjectState();
  const validProjectIds = new Set(TRIBE_PROJECTS.map((project) => project.id));
  // Annual projects acquire save entries only as their actual progress is recorded.
  const recordedProjects = entries => TRIBE_PROJECTS.filter(project => !project.annualOnly || Object.hasOwn(entries || {}, project.id));
  const selectedProjectId = typeof value.selectedProjectId === 'string'
    ? validProjectIds.has(value.selectedProjectId) ? value.selectedProjectId : ''
    : base.selectedProjectId;
  return {
    ...base,
    ...value,
    selectedProjectId,
    progress: Object.fromEntries(recordedProjects(value.progress).map((project) => [
      project.id,
      Math.min(project.work, Math.max(0, Number(value.progress?.[project.id] || 0))),
    ])),
    resourceCommitted: Object.fromEntries(recordedProjects(value.resourceCommitted).map((project) => [
      project.id,
      Boolean(value.resourceCommitted?.[project.id]),
    ])),
    completed: Object.fromEntries(recordedProjects(value.completed).map((project) => [
      project.id,
      Boolean(value.completed?.[project.id]),
    ])),
    lastCompletedId: validProjectIds.has(value.lastCompletedId) ? value.lastCompletedId : '',
    completionSerial: Math.max(0, Number(value.completionSerial || 0)),
  };
}

export function initTribeState() {
  const assignments = { forager: 2, hunter: 1, logger: 0, herbalist: 0, trapper: 0, farmer: 0, herder: 0, fisher: 0, miner: 0, quarryman: 0, builder: 1, scholar: 0, artisan: 0 };
  return {
    population: 4,
    assignments,
    autoAssignments: { ...assignments },
    morale: 60,
    growthProgress: 0,
    lastGrowthDay: 0,
    lastProduction: {},
    productionSerial: 0,
    growthSerial: 0,
    assignmentSerial: 0,
    settlementLevel: 0,
    workPolicy: 'balanced',
    processingPlan: { ...DEFAULT_TRIBE_PROCESSING_PLAN },
    educationPlan: { ...DEFAULT_TRIBE_EDUCATION_PLAN },
  };
}

export function normalizeTribeState(value = {}) {
  const base = initTribeState();
  if (!isValidOptionalTribeProcessing(value)) throw new RangeError('Invalid tribe processing state');
  if (!isValidOptionalTribeEducation(value)) throw new RangeError('Invalid tribe education state');
  if (!isValidTribeProductionReceipt(value.lastProduction, TRIBE_JOBS.map(job => job.id), ITEMS)) {
    throw new RangeError('Invalid tribe production receipt');
  }
  const population = Math.min(24, Math.max(1, Math.floor(Number(value.population || base.population))));
  const assignments = Object.fromEntries(TRIBE_JOBS.map((job) => [
    job.id,
    Math.min(population, Math.max(0, Math.floor(Number(value.assignments?.[job.id] ?? base.assignments[job.id] ?? 0)))),
  ]));
  let overflow = Object.values(assignments).reduce((sum, count) => sum + count, 0) - population;
  [...TRIBE_JOBS].reverse().forEach((job) => {
    if (overflow <= 0) return;
    const reduction = Math.min(assignments[job.id], overflow);
    assignments[job.id] -= reduction;
    overflow -= reduction;
  });
  // Older saves do not record who made an assignment. Treat their workers as
  // manually assigned, not as permission to redistribute the player's tribe.
  const autoAssignments = Object.fromEntries(TRIBE_JOBS.map((job) => {
    const count = Number(value.autoAssignments?.[job.id] ?? 0);
    return [job.id, Number.isFinite(count) ? Math.min(assignments[job.id], Math.max(0, Math.floor(count))) : 0];
  }));
  return {
    ...base,
    ...value,
    population,
    assignments,
    autoAssignments,
    morale: Math.min(100, Math.max(0, Number(value.morale ?? base.morale))),
    growthProgress: Math.max(0, Number(value.growthProgress || 0)),
    lastGrowthDay: Math.max(0, Math.floor(Number(value.lastGrowthDay || 0))),
    lastProduction: value.lastProduction && typeof value.lastProduction === 'object' ? value.lastProduction : {},
    productionSerial: Math.max(0, Math.floor(Number(value.productionSerial || 0))),
    growthSerial: Math.max(0, Math.floor(Number(value.growthSerial || 0))),
    assignmentSerial: Math.max(0, Math.floor(Number(value.assignmentSerial || 0))),
    settlementLevel: Math.min(3, Math.max(0, Math.floor(Number(value.settlementLevel || 0)))),
    workPolicy: normalizeTribeWorkPolicy(value.workPolicy),
    processingPlan: Object.hasOwn(value, 'processingPlan')
      ? normalizeTribeProcessingPlan(value.processingPlan) : { ...DEFAULT_TRIBE_PROCESSING_PLAN },
    educationPlan: Object.hasOwn(value, 'educationPlan')
      ? normalizeTribeEducationPlan(value.educationPlan) : { ...DEFAULT_TRIBE_EDUCATION_PLAN },
  };
}

export function initDiplomacyState() {
  return {
    contacts: Object.fromEntries(RIVAL_TRIBES.map((tribe) => [tribe.id, {
      known: false,
      relation: tribe.startRelation,
      trust: 0,
      trades: 0,
      lastActionDay: 0,
    }])),
    lastContactId: '',
    contactSerial: 0,
    actionSerial: 0,
    tradeRouteCharges: 0,
    lastOutcome: '',
  };
}

export function normalizeDiplomacyState(value = {}) {
  const base = initDiplomacyState();
  const contacts = Object.fromEntries(RIVAL_TRIBES.map((tribe) => {
    const source = value.contacts?.[tribe.id] || {};
    const fallback = base.contacts[tribe.id];
    return [tribe.id, {
      known: Boolean(source.known),
      relation: Math.min(100, Math.max(-100, Number(source.relation ?? fallback.relation))),
      trust: Math.min(100, Math.max(0, Number(source.trust || 0))),
      trades: Math.max(0, Math.floor(Number(source.trades || 0))),
      lastActionDay: Math.max(0, Math.floor(Number(source.lastActionDay || 0))),
    }];
  }));
  return {
    ...base,
    ...value,
    contacts,
    lastContactId: RIVAL_TRIBES.some((tribe) => tribe.id === value.lastContactId) ? value.lastContactId : '',
    contactSerial: Math.max(0, Math.floor(Number(value.contactSerial || 0))),
    actionSerial: Math.max(0, Math.floor(Number(value.actionSerial || 0))),
    tradeRouteCharges: Math.min(3, Math.max(0, Math.floor(Number(value.tradeRouteCharges || 0)))),
    lastOutcome: typeof value.lastOutcome === 'string' ? value.lastOutcome : '',
  };
}
