import { useEffect, useRef } from 'react';
import {
  CircleHelp,
  LockKeyhole,
  Mountain,
  TentTree,
  Trees,
  Waves,
  Wheat,
} from 'lucide-react';
import { PrimitiveArchivePanelTitle } from './PrimitiveArchiveVisuals';
import PrimitiveArchiveOutpostControl from './PrimitiveArchiveOutpostControl';
import { productionRequirementGuide } from '../_lib/primitiveArchiveProductionRequirementGuide';

const REGION_ICONS = {
  forest: Trees,
  river: Waves,
  cave: Mountain,
  plains: Wheat,
};

function visibleRegion(region, regions) {
  return region.revealed || region.neighbors.some((neighborId) => regions.find((row) => row.id === neighborId)?.revealed);
}

export default function PrimitiveArchiveWorldMap({
  exploration,
  onSelect,
  regions = [],
  selectedRegion,
  selectionUnlocked,
  mapHelpRequest,
  tribe,
  annualMode = false,
  outpost,
  outpostSiteId,
  onSelectOutpostSite,
  onConfigureOutpost,
  outpostBlocked,
}) {
  const helpHeadingRef = useRef(null);
  let helpSource = null;
  if (mapHelpRequest?.scope === 'processing' || mapHelpRequest?.scope === 'education') {
    const guide = productionRequirementGuide({ processing: tribe?.processing, education: tribe?.education, regions })[mapHelpRequest.scope];
    const findSource = (rows = []) => {
      for (const material of rows) {
        for (const source of material.sources || []) {
          if (material.resourceId === mapHelpRequest.resourceId && source.regionId
            && source.regionId === mapHelpRequest.regionId && source.kind === mapHelpRequest.sourceKind
            && source.actionId === mapHelpRequest.actionId) return source;
          const nested = findSource(source.materialRows);
          if (nested) return nested;
        }
      }
      return null;
    };
    helpSource = findSource(guide?.materials);
  }
  const helpRegion = mapHelpRequest && regions.find((region) => (
    region.id === mapHelpRequest.regionId && region.revealed === true && !region.safe
      && (mapHelpRequest.scope === undefined
        ? ['gather', 'hunt'].some((action) => region.zone?.[action]?.some((gain) => gain[0] === mapHelpRequest.resourceId && Number(gain[1]) > 0))
        : Boolean(helpSource))
  ));
  const helpRegionId = helpRegion?.id || '';
  const helpResourceId = helpRegion ? mapHelpRequest.resourceId : '';
  useEffect(() => {
    if (!helpRegionId || !helpResourceId) return;
    helpHeadingRef.current?.focus({ preventScroll: true });
    helpHeadingRef.current?.scrollIntoView({ block: 'center' });
  }, [helpRegionId, helpResourceId]);
  const byId = Object.fromEntries(regions.map((region) => [region.id, region]));
  const outpostSites = outpost?.sites.filter(site => site.revealed) || [];
  const activeOutpostSite = outpostSites.find(site => site.regionId === outpostSiteId) || outpostSites[0];
  const visibleRegions = regions.filter((region) => visibleRegion(region, regions));
  const visibleEdges = regions.flatMap((region) => region.neighbors
    .filter((neighborId) => region.id < neighborId)
    .map((neighborId) => ({ from: region, to: byId[neighborId] })))
    .filter((edge) => edge.to && (edge.from.revealed || edge.to.revealed));

  return (
    <section className="games-panel primitive-world-map-panel">
      <PrimitiveArchivePanelTitle
        action="primitive-region"
        title="부족의 세계"
        meta={`${exploration?.label || '탐사 기록 없음'} · 경계 ${exploration?.frontier || 0}곳`}
      >
        <strong>{annualMode ? outpost?.current ? '지방 거점 1곳' : '연간 운영 지도'
          : selectionUnlocked ? '지도 제작 완료' : '행동 지역 무작위'}</strong>
      </PrimitiveArchivePanelTitle>
      {helpRegion ? <div className="primitive-map-requirement-help" role="note">
        <h3 ref={helpHeadingRef} tabIndex={-1}>{mapHelpRequest.resourceName || '재료'} 획득 안내 · {helpRegion.name}</h3>
        <p>{helpRegion.yieldHint} · {helpRegion.dangerLabel}. 이 지역의 기대 자원과 위험도를 확인한 뒤 행동을 선택할 수 있습니다. 재료 획득은 행동 결과에 따라 달라집니다.</p>
        {helpSource ? <p>획득 행동: {helpSource.actionLabel}{helpSource.research?.some(row => !row.completed)
          ? ` · 선행 연구 필요: ${helpSource.research.filter(row => !row.completed).map(row => row.name).join(', ')}` : ''}. 안내를 확인한 뒤 행동 화면에서 직접 선택합니다.</p> : null}
        {!selectionUnlocked ? <p>{helpSource?.kind === 'specialized'
          ? '지도 제작 연구 전에는 행동 지역을 지정할 수 없습니다. 이 행동은 지형에 맞는 발견 지역을 기존 규칙에 따라 사용합니다. 행동 화면에서 실제 대상 지역을 확인하세요.'
          : '지도 제작 연구 전에는 행동 지역을 지정할 수 없습니다. 탐사된 지역 중 무작위로 행동합니다.'}</p>
          : <p>이 지역에서 행동하려면 지역을 직접 지정한 뒤 행동 화면에서 {helpSource?.actionLabel || '채집·사냥'} 행동을 선택합니다.</p>}
      </div> : null}
      <div className="primitive-world-map-scroll" tabIndex={0} aria-label="가로로 스크롤 가능한 탐사 지도">
        <div className="primitive-world-map-canvas">
          <svg className="primitive-world-map-edges" viewBox="0 0 1000 650" aria-hidden="true">
            {visibleEdges.map(({ from, to }) => (
              <line
                className={from.revealed && to.revealed ? '' : 'is-frontier'}
                key={`${from.id}-${to.id}`}
                x1={from.x}
                y1={from.y}
                x2={to.x}
                y2={to.y}
              />
            ))}
          </svg>
          {visibleRegions.map((region) => {
            const settledOutpost = outpost?.current?.regionId === region.id;
            const outpostCandidate = annualMode && outpost?.unlocked && !outpost.current
              && outpostSites.some(site => site.regionId === region.id);
            const selectable = annualMode ? outpostCandidate : region.selectable;
            const selected = outpostCandidate && activeOutpostSite?.regionId === region.id;
            const RegionIcon = region.safe || settledOutpost ? TentTree
              : region.revealed ? REGION_ICONS[region.zoneId] || CircleHelp : LockKeyhole;
            const className = [
              'primitive-world-map-node',
              region.revealed ? 'is-revealed' : 'is-hidden',
              region.safe ? 'is-camp' : '',
              (annualMode ? selected : region.selected) ? 'is-selected' : '',
              settledOutpost ? 'is-outpost' : '',
              helpRegionId === region.id ? 'is-requirement-help' : '',
              region.recentlyDiscovered ? 'is-discovered' : '',
            ].filter(Boolean).join(' ');
            return (
              <button
                type="button"
                className={className}
                data-game-sfx={!annualMode && selectable ? 'discover' : 'off'}
                disabled={!selectable}
                aria-pressed={outpostCandidate ? selected : undefined}
                key={region.id}
                onClick={() => annualMode ? onSelectOutpostSite?.(region.id) : onSelect?.(region.id)}
                style={{ left: `${region.x / 10}%`, top: `${region.y / 6.5}%` }}
                title={region.revealed ? `${region.name} · ${region.yieldHint}` : '미탐사 지역'}
              >
                <span><RegionIcon size={18} strokeWidth={2.2} /></span>
                <strong>{region.revealed ? region.name : '미탐사'}</strong>
                <small>{settledOutpost ? '지방 거점' : outpostCandidate ? '거점 후보' : region.revealed
                  ? `${region.dangerLabel} · 방문 ${region.visits}` : '경계 너머'}</small>
              </button>
            );
          })}
        </div>
      </div>
      {annualMode ? <PrimitiveArchiveOutpostControl model={outpost} site={activeOutpostSite}
        blocked={outpostBlocked} onConfigure={onConfigureOutpost} /> : <div className="primitive-world-map-detail">
        <div>
          <span>행동 지역</span>
          <strong>{selectionUnlocked ? selectedRegion?.name || '지역을 선택하세요' : '탐사된 지역 중 무작위'}</strong>
        </div>
        <div>
          <span>기대 자원</span>
          <strong>{selectionUnlocked ? selectedRegion?.yieldHint || '-' : '지역마다 다른 자원'}</strong>
        </div>
        <div>
          <span>지형 보정</span>
          <strong>{selectionUnlocked && selectedRegion ? `추가 수확 +${selectedRegion.yieldPct}%` : '행동 시 공개'}</strong>
        </div>
        <div>
          <span>랜드마크</span>
          <strong>{selectionUnlocked ? selectedRegion?.landmark || '-' : '새 지역 발견 시 기록'}</strong>
        </div>
      </div>}
    </section>
  );
}
