import { TRIBE_JOBS, WORLD_REGIONS } from './primitiveArchiveData.js';

export const OUTPOST_CONSTRUCTION_COST = Object.freeze({ wood: 4, fiber: 2 });
export const OUTPOST_DONOR_JOBS = TRIBE_JOBS.filter(job => ['builder', 'scholar'].includes(job.id));

export const OUTPOST_SITES = [
  { regionId: 'whisper-woods', yield: Object.freeze({ wood: 3, resin: 1 }) },
  { regionId: 'river-ford', yield: Object.freeze({ stone: 2, clay: 1 }) },
].map(site => ({ ...site, name: WORLD_REGIONS.find(region => region.id === site.regionId).name }));

const sites = new Map(OUTPOST_SITES.map(site => [site.regionId, site]));
const jobs = new Set(OUTPOST_DONOR_JOBS.map(job => job.id));
const hasShape = (value, keys) => Boolean(value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)));
const sameGoods = (actual, expected) => hasShape(actual, Object.keys(expected))
  && Object.entries(expected).every(([id, count]) => actual[id] === count);

export function getOutpostSite(regionId) {
  return sites.get(regionId);
}

export function isOutpostDonorJob(jobId) {
  return jobs.has(jobId);
}

export function isAnnualOutpostUnlocked(state) {
  return state.calendar?.mode === 'annual' && (state.civics?.completed?.IMPERIAL_ADMINISTRATION === true
    || state.research?.completed?.IMPERIAL_ADMINISTRATION === true);
}

export function isValidAnnualOutpostState(state) {
  const lastProduction = state.tribe?.lastProduction;
  const receipt = lastProduction?.outpost;
  if (!Object.hasOwn(state, 'annualOutpost')) return receipt === undefined;
  const current = state.annualOutpost;
  if (!isAnnualOutpostUnlocked(state) || !hasShape(current, ['version', 'regionId', 'builtYear', 'fromJobId', 'paid'])
    || current.version !== 1 || !getOutpostSite(current.regionId) || !state.exploration?.revealed?.[current.regionId]
    || !(current.fromJobId === '' || isOutpostDonorJob(current.fromJobId))
    || !Number.isSafeInteger(state.calendar.completedYears) || !Number.isSafeInteger(current.builtYear)
    || current.builtYear < 0 || current.builtYear > state.calendar.completedYears
    || !sameGoods(current.paid, OUTPOST_CONSTRUCTION_COST)) return false;
  if (receipt === undefined) return true;
  if (!hasShape(receipt, ['year', 'regionId', 'fromJobId', 'status', 'workers', 'received'])
    || receipt.regionId !== current.regionId || !Number.isSafeInteger(receipt.year)
    || receipt.year <= current.builtYear || receipt.year > state.calendar.completedYears
    || lastProduction.day !== state.calendar.startedDay + receipt.year) return false;
  if (receipt.status === 'operated') return isOutpostDonorJob(receipt.fromJobId) && receipt.workers === 1
    && sameGoods(receipt.received, getOutpostSite(current.regionId).yield);
  return receipt.workers === 0 && sameGoods(receipt.received, {})
    && (receipt.status === 'paused' ? receipt.fromJobId === ''
      : receipt.status === 'no-worker' && isOutpostDonorJob(receipt.fromJobId));
}

export function planAnnualOutpost(outpost, assignments, year) {
  const { regionId, fromJobId } = outpost;
  const site = getOutpostSite(regionId);
  const status = fromJobId === '' ? 'paused' : assignments[fromJobId] >= 1 ? 'operated' : 'no-worker';
  const workers = status === 'operated' ? 1 : 0;
  return {
    assignments: workers ? { ...assignments, [fromJobId]: assignments[fromJobId] - workers } : assignments,
    receipt: { year, regionId, fromJobId, status, workers, received: workers ? { ...site.yield } : {} },
  };
}
