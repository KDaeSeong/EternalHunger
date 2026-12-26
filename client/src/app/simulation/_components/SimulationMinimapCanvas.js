'use client';

import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getObserverVisibleActors } from '../_lib/teamObserverRuntime';
import { getSpatialPosition, SPATIAL_REGION_SIZE } from '../_lib/combatSpatialRuntime.js';
import { getMinimapTeamPresentation, layoutMinimapZoneActors } from '../_lib/minimapTeamPresentationRuntime.js';

import {
  LUMIA_HYPERLOOP_MARKERS,
  LUMIA_ISLAND_OUTLINE,
  LUMIA_KIOSK_MARKERS,
  LUMIA_MINIMAP_REFERENCE_IMAGE,
  LUMIA_MINIMAP_VIEWBOX,
  LUMIA_PASSAGE_SEGMENTS,
} from '../_lib/simulationConstants';
import {
  createLumiaConnectedPassages,
  createLumiaRenderMarkers,
  createLumiaRenderPositions,
} from '../_lib/lumiaMapRenderGeometryRuntime';
import { buildCustomMapRenderGeometry } from '../_lib/customMapRenderGeometryRuntime.js';
import { LUMIA_REFERENCE_ZONES, LUMIA_REFERENCE_POSITIONS, LUMIA_REFERENCE_POLYGONS, LUMIA_REFERENCE_LABEL_RECTS } from '../_lib/lumiaReferenceMapGeometry.js';
import { buildMinimapRegionPresentation, placeMinimapRegionLayout } from '../_lib/minimapRegionLayoutRuntime.js';
import { LUMIA_REFERENCE_ALERT_COVERAGE_POLYGONS } from './minimapReferenceAlertCoverage.js';

function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

function referenceGeometryId(zoneId) {
  if (zoneId === 'pond') return 'park';
  if (zoneId === 'residential') return 'apartment';
  return zoneId;
}

function actorIdentity(actor) {
  return String(actor?._id || actor?.id || '');
}

const OFF = [
  [0, 0], [3, 0], [-3, 0], [0, 3], [0, -3],
  [3, 3], [-3, 3], [3, -3], [-3, -3],
  [5, 0], [-5, 0], [0, 5], [0, -5],
];

const EMPTY_ZONE_POSITIONS = Object.freeze({});

const LUMIA_RENDER_HYPERLOOP_MARKERS = createLumiaRenderMarkers(
  LUMIA_HYPERLOOP_MARKERS,
  LUMIA_ISLAND_OUTLINE
);
const LUMIA_RENDER_KIOSK_MARKERS = createLumiaRenderMarkers(
  LUMIA_KIOSK_MARKERS,
  LUMIA_ISLAND_OUTLINE
);

const LUMIA_REFERENCE_IMAGE_FRAME = (() => {
  const source = LUMIA_MINIMAP_REFERENCE_IMAGE.sourceSize;
  const bounds = LUMIA_MINIMAP_REFERENCE_IMAGE.mapBounds;
  const viewBox = LUMIA_MINIMAP_VIEWBOX;
  const scaleX = Number(viewBox.width || 100) / Math.max(1, Number(bounds.width || 1));
  const scaleY = Number(viewBox.height || 103) / Math.max(1, Number(bounds.height || 1));
  return Object.freeze({
    x: -Number(bounds.x || 0) * scaleX,
    y: -Number(bounds.y || 0) * scaleY,
    width: Number(source.width || bounds.width || 1) * scaleX,
    height: Number(source.height || bounds.height || 1) * scaleY,
  });
})();

function asSet(value) {
  if (value instanceof Set) return value;
  return new Set(safeArray(value).map(String));
}

function groupActorsByZone(actors, activeMapId) {
  const byZone = {};
  safeArray(actors).forEach((actor) => {
    const actorMapId = String(actor?.mapId || '').trim();
    if (actorMapId && String(activeMapId || '') && actorMapId !== String(activeMapId)) return;

    const zoneId = String(actor?.zoneId || '');
    if (!zoneId) return;
    if (!byZone[zoneId]) byZone[zoneId] = [];
    byZone[zoneId].push(actor);
  });
  return byZone;
}

function polygonPoints(points) {
  return safeArray(points)
    .map(([x, y]) => `${Number(x || 0)},${Number(y || 0)}`)
    .join(' ');
}

// Resolve only zones actually shown as forbidden, sharing the SVG text between
// the inline map, the expanded map and replays. No network request while playing.
const referenceAlertPoints = Object.create(null);
function getReferenceAlertPoints(zoneId) {
  const id = referenceGeometryId(zoneId);
  if (!Object.hasOwn(LUMIA_REFERENCE_ALERT_COVERAGE_POLYGONS, id)) return null;
  return referenceAlertPoints[id] ??= polygonPoints(LUMIA_REFERENCE_ALERT_COVERAGE_POLYGONS[id]);
}

function shrinkPolygon(points, center, ratio = 0.6) {
  const cx = Number(center?.x);
  const cy = Number(center?.y);
  const r = Math.max(0.1, Math.min(1, Number(ratio || 0.6)));
  if (!Number.isFinite(cx) || !Number.isFinite(cy)) return points;
  return safeArray(points).map(([x0, y0]) => {
    const x = Number(x0 || 0);
    const y = Number(y0 || 0);
    return [
      Number((cx + ((x - cx) * r)).toFixed(2)),
      Number((cy + ((y - cy) * r)).toFixed(2)),
    ];
  });
}

function edgeKey(a, b) {
  const aa = String(a || '');
  const bb = String(b || '');
  return aa < bb ? `${aa}::${bb}` : `${bb}::${aa}`;
}

function MinimapPassage({ segment, supplemental = false }) {
  const [a, b] = safeArray(segment?.edge);
  if (!a || !b) return null;
  const points = segment?.pointsText || polygonPoints(segment.points);
  return (
    <g
      className={`minimap-passage-route ${supplemental ? 'supplemental' : ''}`}
      data-edge={`${a}:${b}`}
    >
      <polyline
        points={points}
        className="minimap-passage-halo"
      />
      <polyline
        points={points}
        className="minimap-passage"
      />
    </g>
  );
}

function ExchangeMarks({ cue, layouts, position }) {
  if (!position) return null;
  const locate = person => person && layouts?.find(row => !row.regionSummary && (actorIdentity(row.actor) === person.id
    || row.actors?.some(actor => actorIdentity(actor) === person.id)));
  const from = locate(cue.source);
  const to = locate(cue.target);
  const point = to || (cue.target ? position : from || position);
  const line = to && from && from !== to && ['damage', 'skill', 'elimination', 'chase'].includes(cue.kind);
  const tint = cue.critical ? '#ffce58' : cue.kind === 'heal' || cue.kind === 'revive' ? '#5ffbc6'
    : cue.kind === 'skill' || cue.kind === 'effect' ? '#c5adff' : '#ff8e78';
  const degrees = line && Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI;
  return <g className="observer-impact" pointerEvents="none" aria-hidden="true" stroke={tint}>
    {line && <g transform={`translate(${from.x} ${from.y}) rotate(${degrees})`}>
      <path className="observer-impact-trail" d={`M0 0 H${Math.hypot(to.x - from.x, to.y - from.y)}`}
        strokeWidth={cue.ranged === false ? .95 : .52} strokeDasharray={cue.ranged ? '1.3 .45' : undefined} />
      <path d="M-1.7 -1 L0 0 L-1.7 1" transform={`translate(${Math.hypot(to.x - from.x, to.y - from.y) * .7} 0)`} fill="none" strokeWidth=".65" />
    </g>}
    <g transform={`translate(${point.x} ${point.y})`}>
      <circle className="observer-impact-ring" r={cue.area ? 7 : 3.8} fill="none" strokeWidth=".5" />
      <text y="-4.4" textAnchor="middle" fontSize={cue.critical ? '3.3' : '2.7'} fontWeight="900"
        fill={tint} stroke="#071321" strokeWidth=".95" paintOrder="stroke">{cue.short.slice(0, 8)}</text>
    </g>
  </g>;
}

export default function SimulationMinimapCanvas({
  battle, followZone, release, finalists,
  expanded = false,
  fitViewport = false,
  zoomed = false,
  trackedActorIds = [],
  activeMapId,
  dead,
  forbiddenNow,
  getTeamStateForActor,
  getZoneName,
  hyperloopCharId,
  hyperloopZoneSet,
  recentMoveTrails,
  recentPings,
  survivors,
  zones,
  zoneEdges,
  zonePos,
}) {
  const [openedZoneId, setOpenedZoneId] = useState('');
  const viewportRef = useRef(null);
  const rosterOrigin = useRef(null);
  const rosterClose = useRef(null);
  useLayoutEffect(() => {
    if (openedZoneId) rosterClose.current?.focus({ preventScroll: true });
    else if (rosterOrigin.current) {
      const target = rosterOrigin.current.isConnected ? rosterOrigin.current : viewportRef.current;
      target?.focus({ preventScroll: true });
      rosterOrigin.current = null;
    }
  }, [openedZoneId]);
  const useViewport = expanded || fitViewport;
  useLayoutEffect(() => {
    if (!useViewport || !viewportRef.current) return;
    const viewport = viewportRef.current;
    // Zoom toward the island centre, not the empty upper-left letterbox.
    viewport.scrollLeft = zoomed ? (viewport.scrollWidth - viewport.clientWidth) / 2 : 0;
    viewport.scrollTop = zoomed ? (viewport.scrollHeight - viewport.clientHeight) / 2 : 0;
  }, [useViewport, zoomed]);
  const rawClipId = useId();
  const islandClipId = `simulation-minimap-boundary-${String(rawClipId).replace(/:/g, '')}`;
  const restrictedClipId = `${islandClipId}-restricted`;
  const restrictedTintId = `${islandClipId}-restricted-tint`;
  const referenceLabelMaskId = `${islandClipId}-reference-labels`;
  const sourcePositions = zonePos && typeof zonePos === 'object' ? zonePos : EMPTY_ZONE_POSITIONS;
  const usesCustomGeometry = String(activeMapId || '').startsWith('local-map-');
  const customGeometry = useMemo(
    () => usesCustomGeometry ? buildCustomMapRenderGeometry(zones, zoneEdges) : null,
    [usesCustomGeometry, zones, zoneEdges]
  );
  const mapOutline = customGeometry?.outline || LUMIA_ISLAND_OUTLINE;
  const mapViewBox = customGeometry?.viewBox || LUMIA_MINIMAP_VIEWBOX;
  const paddedViewBox = useMemo(() => ({
    x: Number(mapViewBox.x || 0) - 5,
    y: Number(mapViewBox.y || 0) - 6,
    width: Number(mapViewBox.width || 100) + 10,
    height: Number(mapViewBox.height || 100) + 12,
  }), [mapViewBox]);
  const positions = useMemo(
    () => customGeometry?.positions || {
      ...createLumiaRenderPositions(sourcePositions, LUMIA_ISLAND_OUTLINE),
      ...LUMIA_REFERENCE_POSITIONS,
      pond: LUMIA_REFERENCE_POSITIONS.park,
      residential: LUMIA_REFERENCE_POSITIONS.apartment,
    },
    [customGeometry, sourcePositions]
  );
  const passageSegments = useMemo(
    () => customGeometry?.passages || createLumiaConnectedPassages(LUMIA_PASSAGE_SEGMENTS, positions, LUMIA_ISLAND_OUTLINE),
    [customGeometry, positions]
  );
  const focus = positions[followZone];
  useLayoutEffect(() => {
    const view = viewportRef.current;
    if (!view || !focus || !zoomed) return;
    function center() {
      const matrix = view.querySelector('.minimap-svg')?.getScreenCTM();
      if (!matrix) return;
      const box = view.getBoundingClientRect();
      view.scrollLeft += matrix.a * focus.x + matrix.e - box.left - box.width / 2;
      view.scrollTop += matrix.d * focus.y + matrix.f - box.top - box.height / 2;
    }
    center();
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(center);
    observer.observe(view);
    return () => observer.disconnect();
  }, [focus, zoomed]);
  const passageEdgeKeys = useMemo(
    () => new Set(passageSegments.map((segment) => edgeKey(...safeArray(segment?.edge)))),
    [passageSegments]
  );
  const supplementalPassages = useMemo(() => {
    if (customGeometry) return [];
    const segments = safeArray(zoneEdges).flatMap((edge) => {
      const [a, b] = safeArray(edge).map(String);
      if (!a || !b || a === b || passageEdgeKeys.has(edgeKey(a, b))) return [];
      return [{ edge: [a, b], points: [] }];
    });
    return createLumiaConnectedPassages(segments, positions, LUMIA_ISLAND_OUTLINE);
  }, [customGeometry, passageEdgeKeys, positions, zoneEdges]);
  const zonePolygons = customGeometry?.polygons || LUMIA_REFERENCE_POLYGONS;
  const zoneList = safeArray(zones);
  const availableZoneIds = useMemo(
    () => new Set(zoneList.map((zone) => String(zone?.zoneId || '')).filter(Boolean)),
    [zoneList]
  );
  // Resolve display geometry while retaining the actual map/forbidden IDs.
  // Custom maps own their polygons even when a zone uses a legacy Lumia ID.
  const displayedZonePolygons = useMemo(() => Object.fromEntries(Array.from(availableZoneIds).flatMap((id) => {
    const geometryId = customGeometry ? id : referenceGeometryId(id);
    return Object.hasOwn(zonePolygons, geometryId) ? [[id, zonePolygons[geometryId]]] : [];
  })), [availableZoneIds, customGeometry, zonePolygons]);
  const mapOutlinePoints = useMemo(() => polygonPoints(mapOutline), [mapOutline]);
  const baseZonePolygonRows = useMemo(() => Object.entries(displayedZonePolygons).map(([id, polygon]) => ({
    id,
    zoneName: String(getZoneName?.(id) || id),
    points: polygonPoints(shrinkPolygon(polygon, positions?.[id], 0.78)),
  })), [displayedZonePolygons, getZoneName, positions]);
  const forbiddenZonePolygonRows = useMemo(() => Object.entries(displayedZonePolygons).map(([id, polygon]) => ({
    id,
    zoneName: String(getZoneName?.(id) || id),
    points: polygonPoints(customGeometry ? shrinkPolygon(polygon, positions?.[id], 0.82) : polygon),
  })), [customGeometry, displayedZonePolygons, getZoneName, positions]);
  const renderedPassages = useMemo(() => [
    ...passageSegments.map((segment) => ({
      segment: { ...segment, pointsText: polygonPoints(segment.points) },
      supplemental: false,
    })),
    ...supplementalPassages.map((segment) => ({
      segment: { ...segment, pointsText: polygonPoints(segment.points) },
      supplemental: true,
    })),
  ], [passageSegments, supplementalPassages]);
  const viewBox = `${paddedViewBox.x} ${paddedViewBox.y} ${paddedViewBox.width} ${paddedViewBox.height}`;
  const markerClipId = `${islandClipId}-markers`;
  const islandShapes = useMemo(() => customGeometry ? <polygon points={mapOutlinePoints} />
    : Object.entries(LUMIA_REFERENCE_POLYGONS).map(([id, polygon]) => <polygon key={id} points={polygonPoints(polygon)} />),
  [customGeometry, mapOutlinePoints]);
  const staticMapFrame = useMemo(() => (
    <>
      <defs>
        <clipPath id={islandClipId}>
          {islandShapes}
        </clipPath>
        {!customGeometry ? <>
          <filter id={restrictedTintId} colorInterpolationFilters="sRGB"
            filterUnits="userSpaceOnUse" x={LUMIA_REFERENCE_IMAGE_FRAME.x} y={LUMIA_REFERENCE_IMAGE_FRAME.y}
            width={LUMIA_REFERENCE_IMAGE_FRAME.width} height={LUMIA_REFERENCE_IMAGE_FRAME.height}>
            {/* Select blue terrain in source-image sRGB: B-R > 24 and
                R-3G+2B > 0. Neutral labels, yellow kiosks and cyan glyphs
                are not turned into new terrain by the tint. */}
            <feColorMatrix in="SourceGraphic" result="blueContrast"
              values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  -1 0 1 0 0" />
            <feComponentTransfer in="blueContrast" result="blueContrastMask">
              <feFuncA type="linear" slope="255" intercept="-24" />
            </feComponentTransfer>
            <feColorMatrix in="SourceGraphic" result="blueHue"
              values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  1 -3 2 0 0" />
            <feComponentTransfer in="blueHue" result="blueHueMask">
              <feFuncA type="linear" slope="255" intercept="0" />
            </feComponentTransfer>
            <feComposite in="blueContrastMask" in2="blueHueMask" operator="in" result="terrainMask" />
            <feColorMatrix in="SourceGraphic" result="redTerrain"
              values="0 0 1 0 0  0 0.7 0 0 0  1 0 0 0 0  0 0 0 1 0" />
            <feComposite in="redTerrain" in2="terrainMask" operator="in" />
          </filter>
          <mask id={referenceLabelMaskId} maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse"
            x={LUMIA_REFERENCE_IMAGE_FRAME.x} y={LUMIA_REFERENCE_IMAGE_FRAME.y}
            width={LUMIA_REFERENCE_IMAGE_FRAME.width} height={LUMIA_REFERENCE_IMAGE_FRAME.height}
            style={{ maskType: 'luminance' }}>
            <rect {...LUMIA_REFERENCE_IMAGE_FRAME} fill="white" />
            {LUMIA_REFERENCE_LABEL_RECTS.map((box, index) => <rect key={index}
              x={box.min.x} y={box.min.y} width={box.max.x - box.min.x} height={box.max.y - box.min.y}
              fill="black" />)}
          </mask>
        </> : null}
      </defs>

      {customGeometry ? <>
        <polygon
          className="minimap-island-outline"
          points={mapOutlinePoints}
        />

        <g className="minimap-zone-area-layer" clipPath={`url(#${islandClipId})`}>
          {baseZonePolygonRows.map((row) => {
            if (!availableZoneIds.has(row.id)) return null;
            return (
              <polygon
                key={`area-base-${row.id}`}
                points={row.points}
                className="minimap-zone-area"
              >
                <title>{row.zoneName}</title>
              </polygon>
            );
          })}
        </g>
      </> : <image
        className="minimap-reference-map"
        href={LUMIA_MINIMAP_REFERENCE_IMAGE.src}
        x={LUMIA_REFERENCE_IMAGE_FRAME.x}
        y={LUMIA_REFERENCE_IMAGE_FRAME.y}
        width={LUMIA_REFERENCE_IMAGE_FRAME.width}
        height={LUMIA_REFERENCE_IMAGE_FRAME.height}
        preserveAspectRatio="none"
      />}
    </>
  ), [availableZoneIds, baseZonePolygonRows, customGeometry, islandClipId, islandShapes, mapOutlinePoints, referenceLabelMaskId, restrictedTintId]);
  const staticPassageLayer = useMemo(() => (
    <g clipPath={`url(#${islandClipId})`}>
      {renderedPassages.map(({ segment, supplemental }) => {
        const [a, b] = safeArray(segment?.edge);
        if (!availableZoneIds.has(a) || !availableZoneIds.has(b)) return null;
        return (
          <MinimapPassage
            key={`${supplemental ? 'supplemental-' : ''}passage-${a}-${b}`}
            segment={segment}
            supplemental={supplemental}
          />
        );
      })}
    </g>
  ), [availableZoneIds, islandClipId, renderedPassages]);
  const kioskSet = useMemo(
    () => new Set(
      zoneList
        .filter((zone) => zone?.hasKiosk === true || zone?.kiosk === true)
        .map((zone) => String(zone?.zoneId || ''))
        .filter(Boolean)
    ),
    [zoneList]
  );
  const forbiddenSet = useMemo(() => asSet(forbiddenNow), [forbiddenNow]);
  const activeForbiddenPolygons = useMemo(() => forbiddenZonePolygonRows.filter(
    row => availableZoneIds.has(row.id) && forbiddenSet.has(row.id)
  ), [availableZoneIds, forbiddenSet, forbiddenZonePolygonRows]);
  // Every registered contour has the same winding. One nonzero path paints
  // their union without asking the browser to intersect thousands of edges
  // during pre-paint. Worker frames replace the Set even if its members match.
  const restrictedIds = customGeometry ? '' : activeForbiddenPolygons.map(row => row.id).join(' ');
  const restrictedPath = useMemo(() => restrictedIds && restrictedIds.split(' ').map(id => {
    const points = getReferenceAlertPoints(id) ?? polygonPoints(LUMIA_REFERENCE_POLYGONS[referenceGeometryId(id)]);
    return `M${points}Z`;
  }).join(''), [restrictedIds]);
  const hyperloopSet = useMemo(() => asSet(hyperloopZoneSet), [hyperloopZoneSet]);
  const aliveByZone = useMemo(() => groupActorsByZone(survivors, activeMapId), [survivors, activeMapId]);
  const deadByZone = useMemo(() => groupActorsByZone(dead, activeMapId), [dead, activeMapId]);
  const trackedSet = useMemo(() => new Set(safeArray(trackedActorIds).map(String)), [trackedActorIds]);
  const zoneMarkerLayouts = useMemo(() => Object.fromEntries(Object.entries(aliveByZone).map(([id, actors]) => {
    const visible = getObserverVisibleActors(actors, trackedSet, 24);
    const layout = layoutMinimapZoneActors(visible, trackedSet);
    const geometry = !customGeometry && LUMIA_REFERENCE_ZONES[referenceGeometryId(id)];
    if (!geometry) return [id, layout.map((row) => ({ ...row, x: Number(positions[id]?.x || 0) + row.dx, y: Number(positions[id]?.y || 0) + row.dy, scale: 1 }))];
    // A crowded region remains a correctly located, labelled region marker.
    // Its roster is one click away; do not shrink portraits to unreadable dots
    // or spill them into another area to keep a fixed formation.
    return [id, buildMinimapRegionPresentation(actors, trackedSet, geometry, LUMIA_REFERENCE_LABEL_RECTS, visible)];
  })), [aliveByZone, customGeometry, positions, trackedSet]);
  const hyperloopSelectedChar = useMemo(
    () => safeArray(survivors).find((actor) => actorIdentity(actor) === String(hyperloopCharId || '')) || null,
    [hyperloopCharId, survivors]
  );
  const selectedZoneId = hyperloopSelectedChar ? String(hyperloopSelectedChar?.zoneId || '') : '';
  const visiblePings = useMemo(() => safeArray(recentPings).slice(0, 2), [recentPings]);
  if (!zoneList.length) return <div className="minimap-empty">미니맵 데이터가 없습니다.</div>;

  const headline = battle?.flash || battle?.focus;
  const conflict = battle?.groups.find(g => g.cue === headline);
  return (
    <div className="minimap-canvas">
      {!openedZoneId && (headline || finalists) && <div className="observer-battle-banner" data-highlight={!!battle?.flash}>
        <strong>{finalists ? '최종 2팀' : conflict?.teams.length >= 3 ? '다팀 교전' : headline?.zone || '경기 속보'}</strong>
        {headline ? <span>{[headline.source?.name, headline.target?.name].filter(Boolean).join(' → ')} {headline.text}</span>
          : <span>마지막 두 팀 생존</span>}
      </div>}
      {openedZoneId ? <div className="minimap-region-roster" role="region" aria-label={`${getZoneName?.(openedZoneId) || openedZoneId} 참가자`}
        onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); setOpenedZoneId(''); } }}>
        <div className="minimap-region-roster-heading"><strong>{getZoneName?.(openedZoneId) || openedZoneId} · {safeArray(aliveByZone[openedZoneId]).length}명</strong><button ref={rosterClose} type="button" onClick={() => setOpenedZoneId('')}>닫기</button></div>
        {safeArray(aliveByZone[openedZoneId]).slice().sort((a, b) =>
          Number(trackedSet.has(actorIdentity(b))) - Number(trackedSet.has(actorIdentity(a)))).map((actor) => {
          const team = getMinimapTeamPresentation(actor);
          const tracked = trackedSet.has(actorIdentity(actor));
          const local = getSpatialPosition(actor);
          return <div key={actorIdentity(actor)} className="minimap-region-roster-row">
            <span style={{ color: team.color }}>{team.teamName}</span>
            <b>{tracked && '관전 중 · '}{actor.name || '참가자'}
              {local && <small style={{ display: 'block' }}>지역 내 ({local.x.toFixed(1)}, {local.y.toFixed(1)})m</small>}
            </b>
            <span>HP {Math.ceil(Number(actor.hp || 0))}/{Math.ceil(Number(actor.maxHp || 100))}</span>
          </div>;
        })}
        {!safeArray(aliveByZone[openedZoneId]).length ? <p>현재 이 지역에 생존자가 없습니다.</p> : null}
      </div> : null}
      <div ref={viewportRef} className={useViewport ? `minimap-viewport${zoomed ? ' is-zoomed' : ''}` : 'minimap-inline-surface'}
        data-observer-map-viewport="true"
        onWheel={release} onPointerDown={release}
        onKeyDown={event => { if (/^(Arrow|Page|Home|End)/.test(event.key)) release?.(); }}
        tabIndex={useViewport ? 0 : undefined} role={useViewport ? 'region' : undefined} aria-label={useViewport ? (expanded ? '확대 전장 지도' : '전장 지도') : undefined}>
      <div className="minimap-map-content" data-observer-map-content="true">
      <svg
        className="minimap-svg minimap-terrain"
        data-observer-map-world="true"
        viewBox={viewBox}
        role="group"
        aria-label="전장 지형과 금지구역"
      >
        {staticMapFrame}

        <g className="minimap-zone-alert-layer" clipPath={customGeometry ? `url(#${islandClipId})` : undefined}>
          {customGeometry ? activeForbiddenPolygons.map((row) => (
              <polygon
                key={`area-${row.id}`}
                data-zone-id={row.id}
                points={row.points}
                className="minimap-zone-area forbidden"
              >
                <title>{row.zoneName}</title>
              </polygon>
          )) : activeForbiddenPolygons.length ? <>
            <defs><clipPath id={restrictedClipId}>
              <path data-zone-ids={restrictedIds} d={restrictedPath} clipRule="nonzero" />
            </clipPath></defs>
            <image className="minimap-reference-map minimap-restricted-map" data-native-forbidden-image="true"
              href={LUMIA_MINIMAP_REFERENCE_IMAGE.src}
              {...LUMIA_REFERENCE_IMAGE_FRAME} preserveAspectRatio="none"
              clipPath={`url(#${restrictedClipId})`} filter={`url(#${restrictedTintId})`}
              mask={`url(#${referenceLabelMaskId})`}>
              <title>{`금지구역: ${activeForbiddenPolygons.map(row => row.zoneName).join(', ')}`}</title>
            </image>
          </> : null}
        </g>

        {zoneList.map((zone) => {
          const id = String(zone?.zoneId || '');
          const p = positions?.[id];
          if (!id || !p || displayedZonePolygons[id]) return null;
          const isForbidden = forbiddenSet.has(id);
          return (
            <circle
              key={`surface-${id}`}
              cx={p.x}
              cy={p.y}
              r={6.35}
              className={`minimap-zone-surface ${isForbidden ? 'forbidden' : ''}`}
            />
          );
        })}

        {customGeometry ? staticPassageLayer : null}
      </svg>
      {/* Keep moving marks out of the terrain image's filtered paint layer. */}
      <svg className="minimap-svg minimap-markers" viewBox={viewBox} role="group"
        aria-label={customGeometry ? '사용자 지도 미니맵' : '루미아 섬 미니맵'}>
        <defs><clipPath id={markerClipId}>{islandShapes}</clipPath></defs>
        <g clipPath={`url(#${markerClipId})`}>
          {safeArray(recentMoveTrails).map((trail) => {
            const from = positions?.[String(trail?.from || '')];
            const to = positions?.[String(trail?.to || '')];
            if (!from || !to) return null;
            const transport = String(trail?.transport || '') === 'hyperloop' ? 'hyperloop' : 'walk';
            const title = [
              String(trail?.name || '').trim(),
              `${getZoneName?.(trail.from) || trail.from} -> ${getZoneName?.(trail.to) || trail.to}`,
              transport,
            ].filter(Boolean).join(' / ');
            return (
              <g key={`move-trail-${trail.id}`} className={`minimap-move-trail ${transport}`}>
                <title>{title}</title>
                <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
                <circle className="minimap-move-arrival" cx={to.x} cy={to.y} r="1.45" />
              </g>
            );
          })}
        </g>

        {zoneList.map((zone) => {
          const id = String(zone?.zoneId || '');
          const p = positions?.[id];
          if (!id || !p) return null;

          const isForbidden = forbiddenSet.has(id);
          const isSelectedZone = !!selectedZoneId && selectedZoneId === id;
          const zoneName = String(getZoneName?.(id) || id);
          const nodeR = 1.18;
          const labelSize = zoneName.length >= 6 ? 2.3 : zoneName.length >= 5 ? 2.55 : 2.9;
          const hasHyperloop = hyperloopSet.has(id);
          const hasKiosk = kioskSet.has(id) || (!customGeometry && Boolean(LUMIA_KIOSK_MARKERS[id]));
          const hyperloopMarker = (!customGeometry && LUMIA_RENDER_HYPERLOOP_MARKERS[id]) || { x: p.x + nodeR, y: p.y - 4.2 };
          const kioskMarker = (!customGeometry && LUMIA_RENDER_KIOSK_MARKERS[id]) || { x: p.x - nodeR, y: p.y + 4.2 };

          return (
            <g key={`z-${id}`}>
              {customGeometry ? <>
                <text
                  className="minimap-zone-label"
                  x={p.x}
                  y={p.y - 3.1}
                  textAnchor="middle"
                  fontSize={labelSize}
                >
                  {zoneName}
                </text>
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={nodeR}
                  className={`minimap-node ${isForbidden ? 'forbidden' : ''} ${isSelectedZone ? 'selected' : ''}`}
                />
              </> : null}
              <title>{zoneName}</title>

              {customGeometry && hasHyperloop ? (
                <g className="minimap-facility minimap-facility-hyperloop" transform={`translate(${hyperloopMarker.x} ${hyperloopMarker.y})`}>
                  <title>{zoneName} hyperloop</title>
                  <circle r="1.38" />
                  <text x="0" y="0.58" textAnchor="middle">{'>>'}</text>
                </g>
              ) : null}

              {customGeometry && hasKiosk ? (
                <g className="minimap-facility minimap-facility-kiosk" transform={`translate(${kioskMarker.x} ${kioskMarker.y})`}>
                  <title>{zoneName} kiosk</title>
                  <circle r="1.35" />
                  <text x="0" y="0.58" textAnchor="middle">C</text>
                </g>
              ) : null}

              {/* Passive death markers must neither cover nor intercept living actors. */}
              {getObserverVisibleActors(deadByZone[id], trackedSet, 8).map((actor, idx) => {
                const actorId = actorIdentity(actor);
                const offset = OFF[(idx + 2) % OFF.length];
                const local = getSpatialPosition(actor);
                const isTracked = trackedSet.has(actorId);
                const referenceZone = !customGeometry && LUMIA_REFERENCE_ZONES[referenceGeometryId(id)];
                const deadPosition = referenceZone ? placeMinimapRegionLayout([{ dx: offset[0] * .55, dy: offset[1] * .55, aggregate: true }], referenceZone, LUMIA_REFERENCE_LABEL_RECTS)?.[0] : null;
                return (
                  <circle
                    key={`d-${id}-${actorId || idx}`}
                    className="minimap-dead-token"
                    pointerEvents="none"
                    cx={deadPosition?.x ?? p.x + (local ? (local.x / SPATIAL_REGION_SIZE - 0.5) * 12 : offset[0] * 0.55)}
                    cy={deadPosition?.y ?? p.y + (local ? (local.y / SPATIAL_REGION_SIZE - 0.5) * 12 : offset[1] * 0.55)}
                    r={isTracked ? 1.4 : 0.85}
                    fill="rgba(170,170,170,0.70)"
                    stroke={isTracked ? 'rgba(255,215,0,0.95)' : 'rgba(0,0,0,0.28)'}
                    strokeWidth="0.35"
                  ><title>{`${isTracked ? '관전 중 · ' : ''}${actor.name || '참가자'} / 사망 / ${zoneName}`}</title></circle>
                );
              })}

              {safeArray(zoneMarkerLayouts[id]).slice().sort((a, b) => Number(!!a.tracked) - Number(!!b.tracked)).map((layout, idx) => {
                const actor = layout.actor;
                const actorId = actorIdentity(actor);
                const local = getSpatialPosition(actor);
                const cx = layout.x;
                const cy = layout.y;
                const markerTransform = `translate(${cx} ${cy}) scale(${layout.scale}) translate(${-cx} ${-cy})`;
                const openRoster = (event) => { rosterOrigin.current = event.currentTarget; setOpenedZoneId(id); };
                const activateRoster = (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openRoster(event); } };
                const isSelected = actorId === String(hyperloopCharId || '');
                const isTracked = layout.tracked || trackedSet.has(actorId);
                const hpRatio = layout.hpRatio;
                const tokenImg = String(actor?.previewImage || '/Images/default_image.svg');
                const teamState = getTeamStateForActor?.(actor);
                const team = getMinimapTeamPresentation(actor);
                const teamColor = team.color;
                const teamStatus = teamState?.missingCount > 0 ? ` / 팀원 ${teamState.missingCount}명 이탈` : '';
                const tokenTitle = `${String(actor?.name || '캐릭터')} / ${team.teamName} / HP ${Math.floor(Number(actor?.hp || 0))}/${Math.max(1, Math.floor(Number(actor?.maxHp || 100)))} / ${zoneName}${local ? ` / 지역 내 (${local.x.toFixed(1)}, ${local.y.toFixed(1)})m` : ''}${teamStatus}`;

                if (layout.regionSummary) return <g key={`region-${id}`} className="minimap-region-summary" role="button" tabIndex={0} data-zone-id={id} data-marker-scale={layout.scale} transform={markerTransform} aria-label={`${zoneName} ${layout.solo ? '개인전' : `${layout.teamCount}팀`} ${layout.count}명 참가자 보기`} onClick={openRoster} onKeyDown={activateRoster}>
                  <title>{zoneName} · {layout.solo ? '개인전' : `${layout.teamCount}팀`} {layout.count}명 · 눌러서 팀과 체력 보기</title>
                  <circle cx={cx} cy={cy} r="3.1" fill="#102738" stroke={layout.tracked ? '#ffd75a' : '#d2e7f4'} strokeWidth=".55" />
                  <text x={cx} y={cy - .15} textAnchor="middle" fontSize="1.75" fill="white">{layout.solo ? '개인전' : `${layout.teamCount}팀`}</text>
                  <text x={cx} y={cy + 1.65} textAnchor="middle" fontSize="1.6" fill="#a6d9ef">{layout.count}명</text>
                </g>;

                if (layout.aggregate) {
                  const memberNames = layout.actors.map((row) => String(row?.name || '캐릭터')).join(', ');
                  const aggregateTitle = `${team.teamName} ${layout.count}명 / 평균 HP ${Math.round(hpRatio * 100)}% / ${memberNames} / ${zoneName}`;
                  return (
                    <g key={`team-${id}-${team.teamId || idx}`} className={`minimap-team-cluster ${isTracked ? 'tracked' : ''}`} data-team-id={team.teamId} data-zone-id={id} data-marker-scale={layout.scale} transform={markerTransform} role="button" tabIndex={0} aria-label={`${aggregateTitle} 참가자 보기`} onClick={openRoster} onKeyDown={activateRoster}>
                      <title>{isTracked ? `관전 중 · ${aggregateTitle}` : aggregateTitle}</title>
                      {isTracked ? <circle cx={cx} cy={cy} r="3.25" className="minimap-team-cluster-tracked" /> : null}
                      <circle cx={cx} cy={cy} r="2.55" className="minimap-team-cluster-core" stroke={teamColor} />
                      <text className="minimap-team-cluster-number" x={cx} y={cy + 0.62} textAnchor="middle">{team.shortLabel}</text>
                      <circle className="minimap-team-cluster-count-badge" cx={cx + 2.18} cy={cy - 2.02} r="1.12" fill={teamColor} />
                      <text className="minimap-team-cluster-count" x={cx + 2.18} y={cy - 1.62} textAnchor="middle">{layout.count}</text>
                      <rect className="minimap-token-hp-track" x={cx - 2.65} y={cy + 2.78} width="5.3" height="0.76" rx="0.36" />
                      <rect className={hpRatio <= 0.32 ? 'minimap-token-hp-fill critical' : 'minimap-token-hp-fill'}
                        x={cx - 2.65} y={cy + 2.78} width={5.3 * hpRatio} height="0.76" rx="0.36" />
                    </g>
                  );
                }

                return (
                  <g key={`a-${id}-${actorId || idx}`} className={`minimap-character-token ${isSelected ? 'selected' : ''} ${isTracked ? 'tracked' : ''}`} data-team-id={team.teamId} data-zone-id={id} data-marker-scale={layout.scale} transform={markerTransform} role="button" tabIndex={0} aria-label={`${tokenTitle} 참가자 보기`} onClick={openRoster} onKeyDown={activateRoster}>
                    <title>{isTracked ? `관전 중 · ${tokenTitle}` : tokenTitle}</title>
                    {isSelected || isTracked ? (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={3.12}
                        fill="none"
                        stroke="rgba(255,215,0,0.92)"
                        strokeWidth="0.72"
                      />
                    ) : null}
                    <circle
                      cx={cx}
                      cy={cy}
                      r={2.25}
                      fill="rgba(8, 14, 24, 0.92)"
                      stroke={teamColor}
                      strokeWidth="0.82"
                    />
                    <image
                      href={tokenImg}
                      x={cx - 1.5}
                      y={cy - 1.5}
                      width="3"
                      height="3"
                      preserveAspectRatio="xMidYMid slice"
                    />
                    <circle
                      className="minimap-team-number-badge"
                      cx={cx + 2.05}
                      cy={cy - 2.05}
                      r="1.13"
                      fill={teamColor}
                    />
                    <text className="minimap-team-number" x={cx + 2.05} y={cy - 1.63} textAnchor="middle">{team.shortLabel}</text>
                    <rect className="minimap-token-hp-track" x={cx - 2.4} y={cy + 2.56} width="4.8" height="0.72" rx="0.34" />
                    <rect
                      className={hpRatio <= 0.32 ? 'minimap-token-hp-fill critical' : 'minimap-token-hp-fill'}
                      x={cx - 2.4}
                      y={cy + 2.56}
                      width={4.8 * hpRatio}
                      height="0.72"
                      rx="0.34"
                    />
                    {isSelected || isTracked ? <text
                        x={cx}
                        y={cy + 4.72}
                        textAnchor="middle"
                        className="minimap-token-label"
                      >
                        {Math.round(hpRatio * 100)}%
                      </text> : null}
                  </g>
                );
              })}

            </g>
          );
        })}

        <g clipPath={`url(#${markerClipId})`}>
          {visiblePings.map((ping) => {
            const p = positions?.[String(ping?.zoneId || '')];
            if (!p) return null;
            return (
              <g
                key={`ping-${ping.id}`}
                className={`minimap-ping ${String(ping.kind || '')}`}
                transform={`translate(${p.x} ${p.y})`}
              >
                <circle r="5.6" />
                <circle className="minimap-ping-core" r="1.05" />
              </g>
            );
          })}
        </g>
        {battle?.groups.map(({ cue }) => <ExchangeMarks key={cue.key} cue={cue}
          layouts={zoneMarkerLayouts[cue.zoneId]} position={positions[cue.zoneId]} />)}
      </svg>
      </div>
      </div>
    </div>
  );
}
