import { CORE_TRACKS, CORE_EVENTS, SEASON_CALENDAR_TEMPLATE, RACE_PHASES } from './catalog.js';
import { normalizeState } from './state.js';
import { buildTracks, buildEvents, catalogRows, localPackMatrix } from './tracks.js';
import { matchFilters } from './packs.js';
import { managedEntryName, simulateEvent } from './simulation.js';

export function seasonCalendarRows(state) {
  const current = normalizeState(state);
  const { tracks, events } = catalogRows(current);
  const eventsById = new Map(events.map((event) => [event.id, event]));
  const tracksById = new Map(tracks.map((track) => [track.id, track]));
  return SEASON_CALENDAR_TEMPLATE.map((slot, index) => {
    const event = eventsById.get(slot.eventId) || null;
    const track = event ? tracksById.get(event.trackId) : null;
    const missing = [
      event?.hasLocalName ? '' : '이벤트명',
      track?.hasLocalName ? '' : '트랙명',
      track?.hasLogoOverride ? '' : '로고키',
    ].filter(Boolean);
    const preview = event ? simulateEvent(event, index + 100) : null;
    const readiness = Math.max(0, Math.round((3 - missing.length) / 3 * 100));
    return {
      ...slot,
      eventId: event?.id || slot.eventId,
      raceName: event?.raceName || slot.eventId,
      trackId: event?.trackId || '',
      trackName: event?.trackName || '-',
      region: event?.region || '',
      regionName: event?.regionName || '',
      surface: event?.surface || '',
      surfaceName: event?.surfaceName || '',
      directionName: event?.directionName || '',
      distanceM: Number(event?.distanceM || 0),
      logoKey: track?.logoKey || event?.trackLogoKey || '',
      fallbackLogo: event?.fallbackLogo || '',
      localCandidates: event?.localCandidates || [],
      missing,
      readiness,
      status: missing.length ? `${missing.join(', ')} 보강 필요` : '편성 가능',
      preview: preview || { winner: '-', runnerUp: '-', rating: 0 },
      projectedInterest: Math.max(40, Math.min(100, Math.round((slot.purse / 18) + readiness * 0.35 + Number(preview?.rating || 0) * 0.12))),
    };
  });
}

export function seasonCalendarReport(state) {
  const rows = seasonCalendarRows(state);
  const readyRows = rows.filter((row) => row.missing.length === 0);
  const regions = Array.from(new Set(rows.map((row) => row.region).filter(Boolean)));
  const surfaces = Array.from(new Set(rows.map((row) => row.surface).filter(Boolean)));
  const averageReadiness = rows.length
    ? Math.round(rows.reduce((sum, row) => sum + row.readiness, 0) / rows.length)
    : 0;
  const projectedInterest = rows.length
    ? Math.round(rows.reduce((sum, row) => sum + row.projectedInterest, 0) / rows.length)
    : 0;
  const missingRows = rows.filter((row) => row.missing.length > 0);
  const recommendations = [
    missingRows.length ? `${missingRows[0].raceName}부터 ${missingRows[0].missing.join(', ')}을 보강하면 캘린더 노출 품질이 가장 빨리 올라갑니다.` : '',
    regions.length < 3 ? '지역 분포가 좁습니다. 공개 후보팩을 확장할 때 지역별 이벤트를 하나씩 더 배치하세요.' : '',
    surfaces.length < 2 ? '주로가 한쪽으로 치우쳤습니다. turf/dirt 이벤트를 모두 포함하면 시즌 카드가 더 다양해집니다.' : '',
    projectedInterest < 70 ? '예상 관심도가 낮습니다. 상금과 대표 이벤트명을 보강해서 시즌 카드의 첫인상을 올리세요.' : '',
  ].filter(Boolean);
  if (!recommendations.length) recommendations.push('시즌 캘린더는 현재 공개용 검수 기준을 충족합니다. 다음 단계는 실제 장기 결과 데이터팩 분리입니다.');
  return {
    rows,
    readyRows: readyRows.length,
    totalRows: rows.length,
    averageReadiness,
    projectedInterest,
    regions,
    surfaces,
    missingRows,
    recommendations,
  };
}

function buildDataPackRow(id, label, value, detail, pct, status = 'ready') {
  return {
    id,
    label,
    value,
    detail,
    pct: Math.round(Math.max(0, Math.min(100, Number(pct || 0)))),
    status,
  };
}

export function dataPackReleaseReportForState(state) {
  const current = normalizeState(state);
  const matrix = localPackMatrix(current);
  const calendar = seasonCalendarReport(current);
  const audit = latestAudit(current);
  const seasonCards = current.raceCards.filter((card) => card.season);
  const eventCards = current.raceCards.filter((card) => !card.season);
  const resultRows = current.raceCards.slice(0, 8).flatMap((card) => (
    (card.results || []).map((result, index) => ({
      id: `${card.id}-${result.eventId}-${index}`,
      cardId: card.id,
      season: Boolean(card.season),
      raceName: result.raceName,
      trackName: result.trackName,
      winner: result.winner,
      runnerUp: result.runnerUp,
      rating: Number(result.rating || 0),
      week: result.week || '',
      surface: result.surface,
      distanceM: Number(result.distanceM || 0),
    }))
  ));
  const avgRating = resultRows.length
    ? Math.round(resultRows.reduce((sum, row) => sum + row.rating, 0) / resultRows.length)
    : 0;
  const releaseScore = Math.round(Math.max(0, Math.min(100,
    audit.completeness * 0.34
      + calendar.averageReadiness * 0.24
      + Math.min(100, seasonCards.length * 34 + eventCards.length * 16) * 0.16
      + Math.min(100, resultRows.length * 7) * 0.14
      + Math.min(100, matrix.totals.localCandidateCount * 4) * 0.12,
  )));
  const packRows = [
    buildDataPackRow(
      'core-pack',
      'core 데이터팩',
      `${CORE_TRACKS.length}T / ${CORE_EVENTS.length}E`,
      '공개 가능한 트랙/이벤트 id, 지역, 주로, 방향, 거리 정보입니다.',
      100,
      'complete',
    ),
    buildDataPackRow(
      'public-placeholder',
      'public placeholder',
      `${audit.placeholderOnly}개 placeholder`,
      '저작권 이슈 없이 배포 가능한 fallback 로고 경로입니다.',
      Math.max(20, 100 - audit.placeholderOnly * 22),
      audit.placeholderOnly ? 'ready' : 'complete',
    ),
    buildDataPackRow(
      'local-pack',
      'private local_pack',
      `${matrix.totals.completed}/${matrix.totals.rows}`,
      '실명, 로고키, 후보 경로를 개인 로컬 데이터팩으로 분리해 검수합니다.',
      matrix.totals.rows ? matrix.totals.completed / matrix.totals.rows * 100 : 0,
      matrix.totals.completed === matrix.totals.rows ? 'complete' : 'ready',
    ),
    buildDataPackRow(
      'season-pack',
      'season calendar',
      `${calendar.readyRows}/${calendar.totalRows}`,
      '시즌 라운드 편성과 예상 관심도, 보강 필요 항목을 분리 관리합니다.',
      calendar.averageReadiness,
      calendar.readyRows === calendar.totalRows ? 'complete' : 'ready',
    ),
  ];
  const modelRows = [
    buildDataPackRow(
      'event-card',
      '이벤트 결과 모델',
      `${eventCards.length}장`,
      '필터된 이벤트를 카드 단위 결과로 생성해 단기 검수에 사용합니다.',
      Math.min(100, eventCards.length * 45),
      eventCards.length ? 'complete' : 'ready',
    ),
    buildDataPackRow(
      'season-card',
      '시즌 결과 모델',
      `${seasonCards.length}장`,
      '시즌 캘린더 전체를 장기 결과 카드로 저장해 장기 레이스 흐름을 분리합니다.',
      Math.min(100, seasonCards.length * 55),
      seasonCards.length ? 'complete' : 'ready',
    ),
    buildDataPackRow(
      'rating-ledger',
      '레이팅 원장',
      resultRows.length ? `${resultRows.length}개 결과` : '결과 없음',
      resultRows.length ? `평균 레이팅 ${avgRating}, winner/runner-up/track/surface/distance가 누적됩니다.` : '이벤트 카드나 시즌 카드를 생성하면 결과 원장이 채워집니다.',
      Math.min(100, resultRows.length * 7),
      resultRows.length ? 'complete' : 'ready',
    ),
  ];
  const recommendations = [];
  if (matrix.totals.completed < matrix.totals.rows) recommendations.push('private local_pack 매트릭스의 누락 이름과 로고키를 먼저 채우세요.');
  if (calendar.readyRows < calendar.totalRows) recommendations.push('시즌 캘린더 보강 필요 라운드를 정리하면 장기 결과 모델 품질이 올라갑니다.');
  if (!seasonCards.length) recommendations.push('시즌 카드 생성을 한 번 실행해 장기 레이스 결과 모델을 검증하세요.');
  if (!eventCards.length) recommendations.push('필터별 이벤트 카드를 만들어 단기 결과 모델도 비교하세요.');
  if (!recommendations.length) recommendations.push('배포용 core/placeholder와 개인용 local_pack, 결과 모델이 분리되어 있습니다. 전적 기록으로 감사 스냅샷을 남기세요.');
  return {
    releaseScore,
    packRows,
    modelRows,
    resultRows,
    seasonCards: seasonCards.length,
    eventCards: eventCards.length,
    avgRating,
    recommendations,
  };
}

export function visibleTracks(state) {
  const current = normalizeState(state);
  return buildTracks(current).filter((track) => matchFilters(track, current.filters));
}

export function visibleEvents(state) {
  const current = normalizeState(state);
  return buildEvents(current).filter((event) => matchFilters(event, current.filters));
}

export function latestAudit(state) {
  const current = normalizeState(state);
  return current.auditHistory[0] || estimateAudit(current);
}

export function scoreState(state) {
  const current = normalizeState(state);
  const audit = latestAudit(current);
  const raceScore = current.raceCards.reduce((sum, card) => sum + card.results.reduce((inner, result) => inner + result.rating, 0), 0);
  const managedEntry = current.raceSession?.entries?.find((entry) => entry.id === current.raceSession?.managedEntryId);
  const sessionScore = current.raceSession
    ? current.raceSession.segment * 25 + Math.max(0, 6 - Number(managedEntry?.position || 6)) * 30
    : 0;
  return Math.max(0, Math.round(audit.score + raceScore + current.raceCards.length * 60 + sessionScore));
}

export function getPlayTimeSec(state) {
  const start = new Date(state.startedAt || '').getTime();
  if (!Number.isFinite(start)) return 0;
  return Math.max(0, Math.floor((Date.now() - start) / 1000));
}

export function summaryForState(state) {
  const current = normalizeState(state);
  const audit = latestAudit(current);
  const matrix = localPackMatrix(current);
  const calendar = seasonCalendarReport(current);
  const dataPack = dataPackReleaseReportForState(current);
  return {
    tracks: CORE_TRACKS.length,
    events: CORE_EVENTS.length,
    completeness: audit.completeness,
    calendarReadiness: calendar.averageReadiness,
    dataPackReleaseScore: dataPack.releaseScore,
    seasonResultCards: dataPack.seasonCards,
    eventResultCards: dataPack.eventCards,
    placeholderOnly: audit.placeholderOnly,
    missingNames: matrix.totals.missingNames,
    missingLogoOverrides: matrix.totals.missingLogoOverrides,
    raceCards: current.raceCards.length,
    raceSessionStatus: current.raceSession?.status || 'not-started',
    raceSessionSegment: current.raceSession?.segment || 0,
    raceSessionTotalSegments: current.raceSession?.totalSegments || RACE_PHASES.length,
    managedEntry: current.raceSession ? managedEntryName(current.raceSession) : '',
    managedPosition: current.raceSession?.entries?.find((entry) => entry.id === current.raceSession?.managedEntryId)?.position || 0,
    completedRaceSessions: current.raceCards.filter((card) => card.source === 'race-session').length,
    raceOvertakes: current.raceSession?.overtakes || 0,
    raceBlockedCount: current.raceSession?.blockedCount || 0,
    score: scoreState(current),
  };
}

function estimateAudit(state) {
  const { tracks, events } = catalogRows(normalizeState(state));
  const namedTracks = tracks.filter((track) => track.hasLocalName).length;
  const namedEvents = events.filter((event) => event.hasLocalName).length;
  const overriddenLogos = tracks.filter((track) => track.hasLogoOverride).length;
  const completeness = Math.round(((namedTracks / tracks.length) + (namedEvents / events.length) + (overriddenLogos / tracks.length)) / 3 * 100);
  return {
    id: 'ESTIMATE',
    createdAt: state.updatedAt,
    tracks: tracks.length,
    events: events.length,
    namedTracks,
    namedEvents,
    overriddenLogos,
    localCandidateCount: tracks.reduce((sum, track) => sum + track.localCandidates.length, 0),
    placeholderOnly: tracks.filter((track) => !track.hasLogoOverride).length,
    completeness,
    score: completeness * 12 + namedEvents * 25 + overriddenLogos * 40,
  };
}
