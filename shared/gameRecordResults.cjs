'use strict';

// The shared result drives totals. A game-specific detail describes snapshots
// and score reports without treating them as victories.
const LABELS = Object.freeze({
  win: '승리', loss: '패배', draw: '무승부', clear: '클리어', fail: '실패', none: '기록',
});
const DETAILS = {
  'ba-srpg': {
    'mission-clear': ['clear', '임무 완수'],
    'mission-failed': ['fail', '임무 실패'],
    'mission-snapshot': ['none', '임무 진행 중'],
  },
  'rail3d-sim': {
    'service-complete': ['clear', '운행 완료'],
    'route-snapshot': ['none', '운행 중'],
  },
  'racing-logos-demo': {
    'race-session': ['none', '경주 결과'],
    'asset-audit': ['none', '자료 점검'],
  },
  'ba-vanguard': { 'in-progress': ['none', '대전 진행 중'] },
  'company-report': { 'ledger-score': ['none', '결산 점수'] },
  'school-simulator': { 'term-report': ['none', '학기 보고서'] },
  'schale-idle-rpg': { 'account-progress': ['none', '계정 성장'] },
  'si-coding-sim': { 'delivery-score': ['none', '납품 평가'] },
  'tonkatsu-teacher': { score: ['none', '중간 점수'] },
};

function detailFor(gameSlug, key) {
  if (!Object.hasOwn(DETAILS, gameSlug) || typeof key !== 'string') return null;
  return Object.hasOwn(DETAILS[gameSlug], key) ? DETAILS[gameSlug][key] : null;
}

function recordOutcome(gameSlug, input, detail) {
  const legacy = detailFor(gameSlug, input);
  if (legacy) return { result: legacy[0], resultDetail: input };
  const result = typeof input === 'string' && Object.hasOwn(LABELS, input) ? input : 'none';
  return detailFor(gameSlug, detail)?.[0] === result ? { result, resultDetail: detail } : { result };
}

function recordResultLabel(record) {
  const detail = detailFor(record.gameSlug, record.resultDetail);
  if (detail && detail[0] === record.result) return detail[1];
  return Object.hasOwn(LABELS, record.result) ? LABELS[record.result] : LABELS.none;
}

module.exports = { recordOutcome, recordResultLabel, RESULTS: Object.keys(LABELS) };
