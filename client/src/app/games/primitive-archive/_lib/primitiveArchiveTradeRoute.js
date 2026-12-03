import { RIVAL_TRIBES, TRIBE_PROJECTS, TRIBE_FOOD_VALUES, consumeTribeFood, tribeFoodStock } from './primitiveArchiveData.js';
import { annualCensus } from './primitiveArchiveCalendar.js';
import { isAnnualHarvestFailureYear } from './primitiveArchiveAnnualHarvest.js';

export const ANNUAL_TRADE_PROJECT_ID = 'early-modern-trade-route';
export const ANNUAL_TRADE_JOBS = [{ id: 'builder', name: '건설대' }, { id: 'scholar', name: '기록대' }];
export const ANNUAL_GRAIN_TRADE_OFFER = Object.freeze({ id: 'grain-for-stone', rivalId: 'river-clay', name: '곡물 교역',
  cost: Object.freeze({ grain: 3 }), reward: Object.freeze({ stone: 2 }) });
const TRADE_WORKER_SHORTAGE = '선택한 직업에 실제 일손 1명이 필요합니다.';
const TRADE_STOCK_SHORTAGE = '올해 시작 비축에 교역 자재가 부족합니다.';
const TRADE_GRAIN_RESERVE_SHORTAGE = '교역 뒤 시작 비축으로 공동 배식 2년분을 확보할 수 없습니다.';
const TRADE_GRAIN_RATION_SHORTAGE = '음식을 통째로 배식하므로 교역 뒤 비축을 공동 배식 2년분으로 나눌 수 없습니다.';
const TRADE_HARVEST_PAUSE = '흉작 대응으로 올해 곡물 교역을 쉬었습니다.';
const record = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const exactKeys = (value, keys) => record(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const goodsEqual = (actual, expected) => exactKeys(actual, Object.keys(expected))
  && Object.entries(expected).every(([id, quantity]) => actual[id] === quantity);

function hasTradeShape(value, keys) {
  if (!record(value)) return false;
  if (!Object.hasOwn(value, 'offerId')) return exactKeys(value, keys);
  return value.offerId === ANNUAL_GRAIN_TRADE_OFFER.id && exactKeys(value, [...keys, 'offerId']);
}

export function annualTradeOffer(rival, offerId = '') {
  if (!rival) return null;
  if (offerId === '') return { id: '', cost: rival.tradeCost, reward: rival.tradeReward };
  return offerId === ANNUAL_GRAIN_TRADE_OFFER.id && rival.id === ANNUAL_GRAIN_TRADE_OFFER.rivalId
    ? ANNUAL_GRAIN_TRADE_OFFER : null;
}

export function annualGrainTradeReserve(state) {
  const stock = Object.fromEntries(TRIBE_FOOD_VALUES.map(([id]) => [id, Number(state.inventory?.[id] ?? 0)]));
  const foodNeed = annualCensus(state).foodNeed;
  const required = foodNeed * 2;
  if (Object.values(stock).some(count => !Number.isFinite(count) || count < 0)) {
    return { grain: null, required, afterPayment: null, safe: false };
  }
  const wholeItems = Object.fromEntries(Object.entries(stock).map(([id, count]) => [id, Math.floor(count)]));
  const grain = wholeItems.grain;
  if (grain < ANNUAL_GRAIN_TRADE_OFFER.cost.grain) return { grain, required, afterPayment: null, safe: false };
  wholeItems.grain -= ANNUAL_GRAIN_TRADE_OFFER.cost.grain;
  const afterPayment = tribeFoodStock(wholeItems);
  if (afterPayment < required) return { grain, required, afterPayment, safe: false };
  // Test both allocations, because a large prepared meal is used whole even
  // when the first year needs fewer ration units than that one item provides.
  const first = consumeTribeFood(wholeItems, foodNeed);
  const second = consumeTribeFood(first.inventory, foodNeed);
  return { grain, required, afterPayment, safe: first.shortage === 0 && second.shortage === 0 };
}

function isValidProjectTradeFunding(state) {
  if (!Object.hasOwn(state.projects || {}, 'tradeFunding')) return true;
  if (state.calendar?.mode !== 'annual' || !state.projects.completed?.[ANNUAL_TRADE_PROJECT_ID]
    || !record(state.projects.tradeFunding) || !Object.keys(state.projects.tradeFunding).length) return false;
  return Object.entries(state.projects.tradeFunding).every(([projectId, entry]) => {
    const project = TRIBE_PROJECTS.find(row => row.id === projectId && row.id !== ANNUAL_TRADE_PROJECT_ID);
    if (!project || !hasTradeShape(entry, ['version', 'year', 'completedYear', 'rivalId', 'fromJobId', 'builders', 'paid', 'supplied'])
      || entry.version !== 1 || !Number.isSafeInteger(entry.year) || entry.year < 1 || entry.year > state.calendar.completedYears
      || !Number.isInteger(entry.builders) || entry.builders < 1 || entry.builders > 24
      || state.projects.resourceCommitted?.[projectId] !== true || !goodsEqual(entry.paid, project.cost)
      || !ANNUAL_TRADE_JOBS.some(job => job.id === entry.fromJobId) || !record(entry.supplied)
      || !Object.keys(entry.supplied).length) return false;
    const rival = RIVAL_TRIBES.find(row => row.id === entry.rivalId);
    const offer = annualTradeOffer(rival, entry.offerId);
    if (!offer || state.diplomacy?.contacts?.[entry.rivalId]?.known !== true) return false;
    if (!Object.entries(entry.supplied).every(([id, count]) => Number.isFinite(count) && count > 0
      && Object.hasOwn(project.cost, id) && Object.hasOwn(offer.reward, id)
      && count <= project.cost[id] && count <= offer.reward[id] - (offer.cost[id] || 0))) return false;
    return state.projects.completed?.[projectId]
      ? Number.isSafeInteger(entry.completedYear) && entry.completedYear >= entry.year && entry.completedYear <= state.calendar.completedYears
      : entry.completedYear === null;
  });
}

export function isValidAnnualTradeRouteState(state) {
  if (!isValidProjectTradeFunding(state)) return false;
  if (Object.hasOwn(state, 'annualTradeRoute')) {
    const route = state.annualTradeRoute;
    if (!hasTradeShape(route, ['version', 'rivalId', 'fromJobId']) || route.version !== 1
      || !annualTradeOffer(RIVAL_TRIBES.find(row => row.id === route.rivalId), route.offerId)
      || !ANNUAL_TRADE_JOBS.some(row => row.id === route.fromJobId)
      || state.calendar?.mode !== 'annual' || !state.projects?.completed?.[ANNUAL_TRADE_PROJECT_ID]
      || state.diplomacy?.contacts?.[route.rivalId]?.known !== true) return false;
  }
  const receipt = state.tribe?.lastProduction?.tradeRoute;
  if (receipt === undefined) return true;
  if (!hasTradeShape(receipt, ['version', 'rivalId', 'fromJobId', 'workers', 'spent', 'received', 'status', 'reason'])
    || receipt.version !== 1
    || !ANNUAL_TRADE_JOBS.some(row => row.id === receipt.fromJobId)) return false;
  const rival = RIVAL_TRIBES.find(row => row.id === receipt.rivalId);
  const offer = annualTradeOffer(rival, receipt.offerId);
  if (!offer) return false;
  const applied = receipt.status === 'applied' && receipt.reason === '' && receipt.workers === 1
    && goodsEqual(receipt.spent, offer.cost) && goodsEqual(receipt.received, offer.reward);
  const harvestPauseRecorded = receipt.reason === TRADE_HARVEST_PAUSE && state.annualHarvestFailure?.pauseGrainTrade === true
    && isAnnualHarvestFailureYear(state, state.tribe.lastProduction.day - state.calendar?.startedDay);
  const grainSkip = offer.id === ANNUAL_GRAIN_TRADE_OFFER.id
    && (receipt.reason === TRADE_GRAIN_RESERVE_SHORTAGE || receipt.reason === TRADE_GRAIN_RATION_SHORTAGE || harvestPauseRecorded);
  const skipped = receipt.status === 'skipped' && receipt.workers === 0
    && (receipt.reason === TRADE_WORKER_SHORTAGE || receipt.reason === TRADE_STOCK_SHORTAGE || grainSkip)
    && goodsEqual(receipt.spent, {}) && goodsEqual(receipt.received, {});
  return Boolean((applied || skipped) && state.calendar?.mode === 'annual'
    && state.projects?.completed?.[ANNUAL_TRADE_PROJECT_ID]);
}

export function recordProjectTradeFunding(state, project, exchange, builders) {
  const previous = state.projects?.tradeFunding;
  if (exchange?.status !== 'applied' || project.id === ANNUAL_TRADE_PROJECT_ID) return previous;
  const supplied = Object.fromEntries(Object.entries(project.cost).flatMap(([id, required]) => {
    const net = (exchange.received[id] || 0) - (exchange.spent[id] || 0);
    if (net <= 0) return [];
    // Count the part of the actual payment that this year's net delivery made
    // possible. Starting stocks and this year's real production count first.
    const withoutTrade = Math.max(0, Number(state.inventory[id] || 0) - net);
    const contribution = Math.min(net, Math.max(0, required - withoutTrade));
    return contribution > 0 ? [[id, contribution]] : [];
  }));
  if (!Object.keys(supplied).length) return previous;
  const { rivalId, fromJobId, offerId } = exchange;
  return { ...previous, [project.id]: {
    version: 1, year: state.calendar.completedYears, completedYear: null, rivalId, fromJobId,
    ...(offerId ? { offerId } : {}),
    builders, paid: { ...project.cost }, supplied,
  } };
}

// Project from pre-production stock. The assigned worker is diverted only when
// the whole exchange can execute; configured jobs are never rewritten here.
export function projectAnnualTradeRoute(state, year = (state.calendar?.completedYears ?? 0) + 1) {
  const route = state.annualTradeRoute;
  const rival = RIVAL_TRIBES.find(row => row.id === route?.rivalId);
  const offer = annualTradeOffer(rival, route?.offerId);
  const unlocked = state.calendar?.mode === 'annual' && Boolean(state.projects?.completed?.[ANNUAL_TRADE_PROJECT_ID]);
  const configured = Boolean(route);
  const grain = offer?.id === ANNUAL_GRAIN_TRADE_OFFER.id;
  const harvestPause = grain && isAnnualHarvestFailureYear(state, year) && state.annualHarvestFailure.pauseGrainTrade;
  let reason = state.ended ? '종료된 문명입니다.' : !unlocked ? '연간 운영에서 근세 교역로 사업을 완성해야 합니다.'
    : !configured ? '교역 상대와 전용 일손을 선택하세요.'
      : !rival || !state.diplomacy?.contacts?.[rival.id]?.known ? '접촉한 교역 상대가 필요합니다.'
        : !offer ? '선택한 교역 조건을 확인해야 합니다.'
        : harvestPause ? TRADE_HARVEST_PAUSE
        : !ANNUAL_TRADE_JOBS.some(row => row.id === route.fromJobId) || Number(state.tribe?.assignments?.[route.fromJobId] || 0) < 1
          ? TRADE_WORKER_SHORTAGE
          : Object.entries(offer.cost).some(([id, count]) => Number(state.inventory?.[id] || 0) < count)
            ? TRADE_STOCK_SHORTAGE : '';
  if (!reason && grain) {
    const reserve = annualGrainTradeReserve(state);
    if (!reserve.safe) {
      const enoughUnits = reserve.afterPayment !== null && reserve.afterPayment >= reserve.required;
      reason = enoughUnits ? TRADE_GRAIN_RATION_SHORTAGE : TRADE_GRAIN_RESERVE_SHORTAGE;
    }
  }
  const assignments = { ...state.tribe?.assignments };
  const inventory = { ...state.inventory };
  let receipt = null;
  if (!reason) {
    assignments[route.fromJobId] -= 1;
    for (const [id, count] of Object.entries(offer.cost)) inventory[id] = Number(inventory[id] || 0) - count;
    for (const [id, count] of Object.entries(offer.reward)) inventory[id] = Number(inventory[id] || 0) + count;
    receipt = { version: 1, rivalId: rival.id, fromJobId: route.fromJobId, workers: 1, status: 'applied', reason: '',
      spent: { ...offer.cost }, received: { ...offer.reward } };
  } else if (configured && unlocked && offer && state.diplomacy?.contacts?.[rival.id]?.known
    && ANNUAL_TRADE_JOBS.some(row => row.id === route.fromJobId) && !state.ended) {
    receipt = { version: 1, rivalId: rival.id, fromJobId: route.fromJobId, workers: 0, status: 'skipped', reason,
      spent: {}, received: {} };
  }
  if (receipt && offer.id) receipt.offerId = offer.id;
  return { unlocked, configured, canOperate: !reason, reason, rival, offer, assignments, inventory, receipt };
}
