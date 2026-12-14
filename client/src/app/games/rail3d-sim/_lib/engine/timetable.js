import { TRACK, SERVICE, SEGMENTS } from './catalog.js';
import { normalizeState } from './state.js';
import { segmentSummary, mapViewState } from './network.js';
import { formatTime, servicesMap, stationName } from './geometry.js';

export function scheduleReport(state) {
  const current = normalizeState(state);
  const servicesById = servicesMap();
  const trains = current.trains.map((train) => {
    const service = servicesById[train.serviceId] || { id: train.serviceId, name: train.serviceId, stops: [] };
    const stops = (service.stops || []).map((stop, index) => {
      const actualArrive = train.actualArriveS?.[index];
      const actualDepart = train.actualDepartS?.[index];
      const hasArrived = Number.isFinite(Number(actualArrive));
      const hasDeparted = Number.isFinite(Number(actualDepart)) && (!hasArrived || Number(actualDepart) >= Number(actualArrive));
      let status = '대기';
      if (hasDeparted) status = '출발';
      else if (hasArrived || train.stopIndex === index) status = train.phase === 'DWELL' ? '정차' : '도착';
      else if (train.nextStopIndex === index && train.phase === 'RUNNING') status = '접근';
      if (train.phase === 'DONE' && index === (service.stops || []).length - 1) status = '종착';
      return {
        index,
        stationId: stop.stationId,
        stationName: stationName(stop.stationId),
        status,
        scheduledArriveS: Number(stop.arriveS || 0),
        scheduledDepartS: Number(stop.departS || stop.arriveS || 0),
        actualArriveS: hasArrived ? Number(actualArrive) : null,
        actualDepartS: hasDeparted ? Number(actualDepart) : null,
        arriveDelayS: hasArrived ? Number(actualArrive) - Number(stop.arriveS || 0) : null,
        departDelayS: hasDeparted ? Number(actualDepart) - Number(stop.departS || stop.arriveS || 0) : null,
      };
    });
    const arrived = stops.filter((stop) => stop.actualArriveS !== null).length;
    const positiveDelayS = stops.reduce((sum, stop) => sum + Math.max(0, Number(stop.arriveDelayS || 0)), 0);
    const maxDelayS = stops.reduce((max, stop) => Math.max(max, Math.max(0, Number(stop.arriveDelayS || 0))), 0);
    const nextStop = stops[train.nextStopIndex] || stops[train.stopIndex] || null;
    const firstStop = stops[0] || null;
    const finalStop = stops[stops.length - 1] || null;
    return {
      id: train.id,
      serviceId: service.id,
      serviceCode: service.code || service.id,
      serviceName: service.name || service.id,
      serviceClass: service.serviceClass || '일반',
      direction: service.direction || '-',
      color: service.color || '#4b91b5',
      origin: firstStop?.stationName || '-',
      destination: finalStop?.stationName || '-',
      scheduledStartS: firstStop?.scheduledDepartS || 0,
      scheduledEndS: finalStop?.scheduledArriveS || 0,
      phase: train.phase,
      signalState: train.signalState,
      stopReason: train.stopReason || null,
      blockedBy: train.blockedBy || null,
      tokenWait: train.tokenWait || null,
      waitSeconds: Math.round(Number(train.waitSeconds || 0)),
      arrived,
      totalStops: stops.length,
      remaining: Math.max(0, stops.length - arrived),
      nextStation: nextStop?.stationName || '종착',
      nextScheduledS: nextStop?.scheduledArriveS ?? finalStop?.scheduledArriveS ?? 0,
      positiveDelayS: Math.round(positiveDelayS),
      maxDelayS: Math.round(maxDelayS),
      stops,
    };
  });
  const totals = {
    trains: trains.length,
    completed: trains.filter((train) => train.phase === 'DONE').length,
    stopped: trains.filter((train) => train.signalState === 'STOP').length,
    tokenWaits: trains.filter((train) => train.stopReason?.kind === 'TOKEN_WAIT').length,
    totalWaitS: trains.reduce((sum, train) => sum + train.waitSeconds, 0),
    totalDelayS: trains.reduce((sum, train) => sum + train.positiveDelayS, 0),
    maxDelayS: trains.reduce((max, train) => Math.max(max, train.maxDelayS), 0),
    arrivedStops: trains.reduce((sum, train) => sum + train.arrived, 0),
    totalStops: trains.reduce((sum, train) => sum + train.totalStops, 0),
  };
  const recommendations = [];
  if (totals.tokenWaits) recommendations.push('단선 구간 토큰 대기가 발생했습니다. 출발 간격이나 lookahead 블록을 조정해 보세요.');
  if (totals.stopped && !totals.tokenWaits) recommendations.push('블록 점유 때문에 정지 중인 열차가 있습니다. 예약 블록 수를 줄이면 흐름이 개선될 수 있습니다.');
  if (totals.totalDelayS > 120) recommendations.push('누적 지연이 큽니다. 정차 시간이 짧은 역과 병목 구간을 우선 확인하세요.');
  if (!recommendations.length) recommendations.push('현재 운행은 시간표 기준으로 안정권입니다.');
  return { trains, totals, recommendations };
}

export function bottleneckAnalysisReport(state, sources = {}) {
  const current = normalizeState(state);
  const report = sources.report ?? scheduleReport(current);
  const stationRows = sources.stationRows ?? stationBoardRows(current, { report });
  const segments = sources.segments ?? segmentSummary(current);
  const currentLookahead = Math.max(0, Math.min(3, Math.round(Number(current.lookaheadBlocks || 0))));
  const waitingTrains = report.trains
    .filter((train) => train.waitSeconds > 0 || train.signalState === 'STOP' || train.stopReason)
    .map((train) => ({
      id: train.id,
      serviceName: train.serviceName,
      waitSeconds: train.waitSeconds,
      signalState: train.signalState,
      reason: train.stopReason?.kind || 'WAIT',
      blockedBy: train.blockedBy || '',
      tokenWait: train.tokenWait || '',
      delayS: train.positiveDelayS,
      severity: Math.round(train.waitSeconds + train.positiveDelayS * 0.7 + (train.signalState === 'STOP' ? 90 : 0)),
    }))
    .sort((a, b) => b.severity - a.severity || a.id.localeCompare(b.id, 'ko-KR'));
  const segmentRows = segments
    .map((segment) => {
      const waitSeconds = waitingTrains
        .filter((train) => train.tokenWait === segment.id || segment.waiting.includes(train.id))
        .reduce((sum, train) => sum + train.waitSeconds, 0);
      const severity = waitSeconds + (segment.owner ? 25 : 0) + segment.waiting.length * 80;
      return {
        id: segment.id,
        name: segment.name || segment.id,
        owner: segment.owner || '',
        waiting: segment.waiting,
        edgeIds: segment.edgeIds,
        entryStations: segment.entryStations,
        waitSeconds,
        severity,
        status: segment.waiting.length ? '대기 발생' : segment.owner ? '점유 중' : '원활',
      };
    })
    .sort((a, b) => b.severity - a.severity || a.id.localeCompare(b.id, 'ko-KR'));
  const stationHotspots = stationRows
    .filter((station) => station.maxDelayS > 0 || station.open > 0)
    .map((station) => ({
      id: station.stationId,
      name: station.stationName,
      maxDelayS: station.maxDelayS,
      open: station.open,
      nextTrainId: station.nextCall?.trainId || '',
      severity: station.maxDelayS + station.open * 35,
    }))
    .sort((a, b) => b.severity - a.severity || a.name.localeCompare(b.name, 'ko-KR'));
  const headwayRows = firstStationHeadwayRows();
  const minHeadwayS = headwayRows.reduce((min, row) => Math.min(min, row.headwayS), Number.POSITIVE_INFINITY);
  const idealHeadwayS = report.totals.tokenWaits ? 150 : report.totals.stopped ? 120 : 90;
  const headwayIssue = Number.isFinite(minHeadwayS) && minHeadwayS < idealHeadwayS;
  const recommendedLookahead = report.totals.stopped && !report.totals.tokenWaits
    ? Math.max(0, currentLookahead - 1)
    : currentLookahead;
  const proposedDepartureShiftS = headwayIssue ? Math.max(30, Math.ceil((idealHeadwayS - minHeadwayS) / 30) * 30) : 0;
  const totalSeverity = Math.round(
    report.totals.totalWaitS
    + report.totals.totalDelayS * 0.6
    + report.totals.stopped * 90
    + report.totals.tokenWaits * 140
    + (headwayIssue ? 60 : 0),
  );
  const healthScore = Math.max(0, Math.min(100, Math.round(100 - totalSeverity / 12)));
  const topWaiting = waitingTrains[0] || null;
  const topBottleneck = topWaiting?.id || stationHotspots[0]?.name || segmentRows[0]?.id || '없음';
  const recommendations = [
    topWaiting
      ? `${topWaiting.id}이(가) ${topWaiting.reason} 상태입니다. ${topWaiting.blockedBy ? `${topWaiting.blockedBy}와의 간격` : '선행 점유 구간'}을 먼저 확인하세요.`
      : '',
    report.totals.tokenWaits
      ? '단선 토큰 대기가 보입니다. 같은 구간에 연속 진입하는 열차의 출발 간격을 넓히는 조정이 우선입니다.'
      : '',
    report.totals.stopped && !report.totals.tokenWaits
      ? `블록 예약 충돌 가능성이 있습니다. Lookahead를 ${recommendedLookahead}로 낮춰 짧은 간격의 예약을 줄이는 안을 적용해 보세요.`
      : '',
    headwayIssue
      ? `첫 출발 간격이 ${formatTime(minHeadwayS)}로 좁습니다. 후속 열차 출발을 약 ${proposedDepartureShiftS}초 늦추는 다이아 조정안을 권장합니다.`
      : '',
    report.totals.totalDelayS > 120
      ? '누적 지연이 큽니다. 지연이 큰 역부터 정차 시간을 줄이거나 선행 열차 우선순위를 조정하세요.'
      : '',
  ].filter(Boolean);
  if (!recommendations.length) recommendations.push('현재 병목 점수는 안정권입니다. 시간표 조정 없이 관찰을 이어가도 됩니다.');
  return {
    healthScore,
    grade: healthScore >= 88 ? 'A' : healthScore >= 72 ? 'B' : healthScore >= 55 ? 'C' : 'D',
    totalSeverity,
    recommendedLookahead,
    proposedDepartureShiftS,
    idealHeadwayS,
    minHeadwayS: Number.isFinite(minHeadwayS) ? minHeadwayS : null,
    topBottleneck,
    waitingTrains,
    segmentRows,
    stationHotspots,
    headwayRows,
    recommendations,
  };
}

export function portingCompletionReport(state, sources = {}) {
  const current = normalizeState(state);
  const report = sources.report ?? scheduleReport(current);
  const stationRows = sources.stationRows ?? stationBoardRows(current, { report });
  const segments = sources.segments ?? segmentSummary(current);
  const bottleneck = sources.bottleneck ?? bottleneckAnalysisReport(current, { report, stationRows, segments });
  const view = mapViewState(current, { segments });
  const routeLengthM = TRACK.edges.reduce((sum, edge) => sum + Number(edge.lengthM || 0), 0);
  const coordsReady = TRACK.nodes.length > 1 && TRACK.nodes.every((node) => (
    Number.isFinite(Number(node.x)) && Number.isFinite(Number(node.z))
  ));
  const cameraTarget = bottleneck.waitingTrains[0]?.id
    || current.trains.find((train) => train.phase !== 'DONE')?.id
    || current.trains[0]?.id
    || '-';
  const completedRatio = `${report.totals.completed}/${report.totals.trains}`;
  const rows = [
    {
      id: 'camera-data',
      label: '3D 카메라 데이터',
      value: `${view.nodes.length}노드 · ${view.trains.length}열차`,
      detail: `좌표계, 열차 위치, 선택 열차 포커스(${cameraTarget})가 운행 뷰와 연결되어 있습니다.`,
      ready: coordsReady && view.edges.length > 0 && view.trains.length > 0,
    },
    {
      id: 'long-route-schema',
      label: '장거리 노선 스키마',
      value: `${routeLengthM}m · ${TRACK.stations.length}역`,
      detail: `엣지 길이, 역 정차점, 속도 제한, 블록 길이 기반으로 장거리 노선팩을 그대로 확장할 수 있습니다.`,
      ready: routeLengthM >= 400 && TRACK.stations.length >= 3 && SEGMENTS.length > 0,
    },
    {
      id: 'diagram-editor',
      label: '다이아 편집 준비',
      value: `${bottleneck.headwayRows.length}간격 · 보정 ${bottleneck.proposedDepartureShiftS || 0}s`,
      detail: `최소 간격, 권장 간격, 출발 보정, Lookahead 권장값을 같은 리포트에서 계산합니다.`,
      ready: bottleneck.headwayRows.length > 0 && Number.isFinite(Number(bottleneck.idealHeadwayS)),
    },
    {
      id: 'ops-record',
      label: '운행판/전적 요약',
      value: `${stationRows.length}역 · 종착 ${completedRatio}`,
      detail: '역별 운행판, 시간표 리포트, 병목 점수, 저장/전적 요약이 같은 상태 스냅샷을 사용합니다.',
      ready: stationRows.length > 0 && report.trains.length > 0,
    },
  ];
  const readyRows = rows.filter((row) => row.ready).length;
  const completionPct = Math.round((readyRows / Math.max(1, rows.length)) * 100);
  const recommendations = [
    bottleneck.proposedDepartureShiftS ? `후속 열차 출발을 +${bottleneck.proposedDepartureShiftS}s 보정하는 다이아안을 검토하세요.` : '',
    bottleneck.recommendedLookahead !== current.lookaheadBlocks ? `Lookahead를 ${bottleneck.recommendedLookahead}로 맞추면 블록 예약 충돌을 줄일 수 있습니다.` : '',
    completionPct >= 100 ? '운행 뷰, 장거리 확장 스키마, 다이아 감사가 모두 연결되어 있습니다.' : '',
  ].filter(Boolean);

  return {
    completionPct,
    ready: completionPct >= 100,
    headline: `이식 감사 ${completionPct}% · 노선 ${routeLengthM}m · 병목 ${bottleneck.healthScore}점`,
    routeLengthM,
    cameraTarget,
    rows,
    recommendations: [...new Set(recommendations)].slice(0, 4),
  };
}

export function stationBoardRows(state, sources = {}) {
  const current = normalizeState(state);
  const report = sources.report ?? scheduleReport(current);
  return TRACK.stations.map((station) => {
    const calls = report.trains
      .flatMap((train) => train.stops
        .filter((stop) => stop.stationId === station.id)
        .map((stop) => {
          const liveDelayS = stop.actualArriveS === null && current.nowS > stop.scheduledArriveS
            ? current.nowS - stop.scheduledArriveS
            : 0;
          return {
            trainId: train.id,
            serviceCode: train.serviceCode,
            serviceName: train.serviceName,
            serviceClass: train.serviceClass,
            direction: train.direction,
            color: train.color,
            status: stop.status,
            scheduledArriveS: stop.scheduledArriveS,
            scheduledDepartS: stop.scheduledDepartS,
            actualArriveS: stop.actualArriveS,
            actualDepartS: stop.actualDepartS,
            delayS: Math.max(0, Number(stop.arriveDelayS || 0), liveDelayS),
          };
        }))
      .sort((a, b) => a.scheduledArriveS - b.scheduledArriveS || a.trainId.localeCompare(b.trainId));
    const openCalls = calls.filter((call) => call.actualDepartS === null);
    const nextCall = openCalls.find((call) => call.scheduledDepartS >= current.nowS) || openCalls[0] || null;
    return {
      stationId: station.id,
      stationName: station.name,
      totalCalls: calls.length,
      arrived: calls.filter((call) => call.actualArriveS !== null).length,
      departed: calls.filter((call) => call.actualDepartS !== null).length,
      open: openCalls.length,
      maxDelayS: calls.reduce((max, call) => Math.max(max, call.delayS), 0),
      nextCall,
      calls,
    };
  });
}

function firstStationHeadwayRows() {
  const servicesById = servicesMap();
  const departures = (SERVICE.trains || [])
    .map((train) => {
      const service = servicesById[train.serviceId];
      const firstStop = service?.stops?.[0] || null;
      if (!firstStop) return null;
      return {
        trainId: train.id,
        serviceId: service.id,
        serviceName: service.name || service.id,
        stationId: firstStop.stationId,
        stationName: stationName(firstStop.stationId),
        departS: Number(firstStop.departS || firstStop.arriveS || 0),
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.departS - b.departS || a.trainId.localeCompare(b.trainId, 'ko-KR'));
  const departuresByStation = departures.reduce((groups, row) => {
    const stationRows = groups.get(row.stationId) || [];
    stationRows.push(row);
    groups.set(row.stationId, stationRows);
    return groups;
  }, new Map());
  return [...departuresByStation.values()].flatMap((stationDepartures) => (
    stationDepartures.slice(1).map((row, index) => {
      const previous = stationDepartures[index];
      const headwayS = Math.max(0, row.departS - previous.departS);
      return {
        id: `${previous.trainId}-${row.trainId}`,
        fromTrainId: previous.trainId,
        toTrainId: row.trainId,
        stationName: row.stationName,
        fromDepartS: previous.departS,
        toDepartS: row.departS,
        headwayS,
        status: headwayS < 90 ? '좁음' : headwayS < 150 ? '보통' : '여유',
      };
    })
  ));
}
