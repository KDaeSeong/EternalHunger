const HARVEST_NOTICE_YEARS = 2;

export function pendingAnnualHarvest(state) {
  const failure = state?.annualHarvestFailure;
  return state?.calendar?.mode === 'annual' && failure?.year > state.calendar.completedYears ? failure : null;
}

export function isAnnualHarvestFailureYear(state, year) {
  return Number.isSafeInteger(year) && state?.calendar?.mode === 'annual' && state.annualHarvestFailure?.year === year;
}

export function harvestGrainLossForFarmers(farmers) {
  return Math.ceil(farmers / 2);
}

export function announceAnnualHarvestFailure(state) {
  const year = state.calendar.completedYears + HARVEST_NOTICE_YEARS;
  if (state.annualHarvestFailure || !Number.isSafeInteger(year) || !Number.isSafeInteger(state.day + HARVEST_NOTICE_YEARS)) return state;
  return { ...state, annualHarvestFailure: { version: 1, year, pauseGrainTrade: false } };
}

export function isValidAnnualHarvestState(state) {
  const receipt = state.tribe?.lastProduction;
  const hasLoss = Object.hasOwn(receipt || {}, 'harvestGrainLoss');
  if (!Object.hasOwn(state, 'annualHarvestFailure')) return !hasLoss;
  const failure = state.annualHarvestFailure;
  const calendar = state.calendar;
  if (!failure || typeof failure !== 'object' || Array.isArray(failure) || Object.keys(failure).length !== 3
    || !['version', 'year', 'pauseGrainTrade'].every(key => Object.hasOwn(failure, key))
    || failure.version !== 1 || !Number.isSafeInteger(failure.year) || failure.year <= HARVEST_NOTICE_YEARS
    || typeof failure.pauseGrainTrade !== 'boolean' || calendar?.mode !== 'annual'
    || !Number.isSafeInteger(calendar.completedYears) || failure.year - HARVEST_NOTICE_YEARS > calendar.completedYears) return false;
  return !hasLoss || (Number.isSafeInteger(receipt.day) && receipt.day <= state.day
    && receipt.day - calendar.startedDay === failure.year);
}
