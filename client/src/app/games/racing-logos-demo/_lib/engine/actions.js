import { EMPTY_LOCAL_PACK } from './catalog.js';
import { normalizeState } from './state.js';
import { catalogRows } from './tracks.js';
import { seasonCalendarRows, visibleEvents } from './reports.js';
import { sanitizeLocalPack } from './packs.js';
import { simulateEvent, addLog } from './simulation.js';

export function applyLocalPackAction(state, localPack, source = 'manual') {
  const current = normalizeState(state);
  const nextPack = sanitizeLocalPack(localPack);
  const trackCount = Object.keys(nextPack.trackNames).length;
  const eventCount = Object.keys(nextPack.eventNames).length;
  const overrideCount = Object.keys(nextPack.trackLogoKeyOverrides).length;
  return addLog({
    ...current,
    localPack: nextPack,
  }, `${source === 'fetch' ? 'public/local_pack' : '수동 JSON'} 로컬팩 적용: 트랙명 ${trackCount}, 이벤트명 ${eventCount}, 로고키 ${overrideCount}.`);
}

export function clearLocalPackAction(state) {
  const current = normalizeState(state);
  return addLog({
    ...current,
    localPack: { ...EMPTY_LOCAL_PACK },
  }, '로컬팩 오버레이를 비우고 core 데이터 기준으로 되돌렸습니다.');
}

export function setFilterAction(state, patch) {
  const current = normalizeState(state);
  return {
    ...current,
    updatedAt: new Date().toISOString(),
    filters: { ...current.filters, ...(patch || {}) },
  };
}

export function auditLogoPackAction(state) {
  const current = normalizeState(state);
  const { tracks, events } = catalogRows(current);
  const namedTracks = tracks.filter((track) => track.hasLocalName).length;
  const namedEvents = events.filter((event) => event.hasLocalName).length;
  const overriddenLogos = tracks.filter((track) => track.hasLogoOverride).length;
  const localCandidateCount = tracks.reduce((sum, track) => sum + track.localCandidates.length, 0);
  const placeholderOnly = tracks.filter((track) => !track.hasLogoOverride).length;
  const completeness = Math.round(((namedTracks / tracks.length) + (namedEvents / events.length) + (overriddenLogos / tracks.length)) / 3 * 100);
  const audit = {
    id: `AUD-${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    tracks: tracks.length,
    events: events.length,
    namedTracks,
    namedEvents,
    overriddenLogos,
    localCandidateCount,
    placeholderOnly,
    completeness,
    score: completeness * 12 + namedEvents * 25 + overriddenLogos * 40,
  };
  return addLog({
    ...current,
    auditHistory: [audit, ...current.auditHistory].slice(0, 16),
  }, `로고팩 감사 완료: 완성도 ${completeness}%, placeholder 전용 ${placeholderOnly}개.`);
}

export function generateRaceCardAction(state) {
  const current = normalizeState(state);
  const events = visibleEvents(current);
  if (!events.length) return addLog(current, '현재 필터에 맞는 레이스 이벤트가 없습니다.');
  const card = {
    id: `CARD-${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    results: events.map((event, index) => simulateEvent(event, index + current.raceCards.length)),
  };
  return addLog({
    ...current,
    raceCards: [card, ...current.raceCards].slice(0, 12),
  }, `레이스 카드 ${card.results.length}개 이벤트를 생성했습니다.`);
}

export function generateSeasonCardAction(state) {
  const current = normalizeState(state);
  const rows = seasonCalendarRows(current);
  if (!rows.length) return addLog(current, '시즌 캘린더에 편성된 이벤트가 없습니다.');
  const card = {
    id: `SEASON-${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    season: true,
    results: rows.map((row) => ({
      ...row.preview,
      eventId: row.eventId,
      raceName: row.raceName,
      trackName: row.trackName,
      region: row.region,
      surface: row.surface,
      distanceM: row.distanceM,
      week: row.week,
      tier: row.tier,
      readiness: row.readiness,
    })),
  };
  return addLog({
    ...current,
    raceCards: [card, ...current.raceCards].slice(0, 12),
  }, `시즌 캘린더 카드 ${card.results.length}개 라운드를 생성했습니다.`);
}
