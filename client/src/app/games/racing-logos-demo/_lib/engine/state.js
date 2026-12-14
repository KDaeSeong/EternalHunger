import { EMPTY_LOCAL_PACK } from './catalog.js';
import { sanitizeLocalPack } from './packs.js';
import { normalizeRaceSession } from './simulation.js';

export function createNewState(options = {}) {
  const now = options.now || new Date().toISOString();
  return {
    runId: options.runId || `racing-${Date.now().toString(36)}`,
    startedAt: now,
    updatedAt: now,
    localPack: { ...EMPTY_LOCAL_PACK },
    filters: {
      region: 'all',
      surface: 'all',
      showDebug: false,
      preferLocalLogos: true,
    },
    raceSession: null,
    auditHistory: [],
    raceCards: [],
    log: ['Racing Logos 데모를 불러왔습니다. 공개 placeholder와 로컬팩 오버레이를 함께 검수할 수 있습니다.'],
  };
}

export function normalizeState(value) {
  const base = createNewState();
  if (!value || typeof value !== 'object') return base;
  return {
    ...base,
    ...value,
    localPack: sanitizeLocalPack(value.localPack),
    filters: value.filters && typeof value.filters === 'object' ? { ...base.filters, ...value.filters } : base.filters,
    raceSession: normalizeRaceSession(value.raceSession),
    auditHistory: Array.isArray(value.auditHistory) ? value.auditHistory.slice(0, 16) : [],
    raceCards: Array.isArray(value.raceCards) ? value.raceCards.slice(0, 12) : [],
    log: Array.isArray(value.log) ? value.log.slice(0, 120) : base.log,
  };
}
