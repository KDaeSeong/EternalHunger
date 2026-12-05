import PrimitiveArchiveActionWorkspace from './PrimitiveArchiveActionWorkspace';
import PrimitiveArchiveCampWorkspace from './PrimitiveArchiveCampWorkspace';
import PrimitiveArchiveGrowthTab from './PrimitiveArchiveGrowthTab';
import PrimitiveArchiveFoundersTab from './PrimitiveArchiveFoundersTab';
import PrimitiveArchiveDeveloperTab from './PrimitiveArchiveDeveloperTab';
import PrimitiveArchiveInventoryTab from './PrimitiveArchiveInventoryTab';
import PrimitiveArchivePartyWorkspace from './PrimitiveArchivePartyWorkspace';
import PrimitiveArchiveReportTab from './PrimitiveArchiveReportTab';
import PrimitiveArchiveRunTab from './PrimitiveArchiveRunTab';
import PrimitiveArchiveTribeTab from './PrimitiveArchiveTribeTab';
import PrimitiveArchiveWorldMap from './PrimitiveArchiveWorldMap';

export default function PrimitiveArchiveFeatureTabs(props) {
  const {
    activeTabId,
    annual,
    archiveReport,
    civics,
    exploration,
    inventoryRows,
    mapHelpRequest,
    partyCap,
    regions,
    research,
    setActiveTabId,
    selectRegion,
    selectedRegion,
    state,
    tribe,
    zoneSelectionUnlocked,
  } = props;

  const tabs = [
    {
      id: 'actions',
      label: '행동',
      badge: `AP ${state.ap}`,
      children: <PrimitiveArchiveActionWorkspace {...props} />,
    },
    {
      id: 'map',
      label: '지도',
      badge: `${exploration?.revealed || 0}/${regions?.length || 0}`,
      children: (
        <PrimitiveArchiveWorldMap
          exploration={exploration}
          onSelect={selectRegion}
          regions={regions}
          selectedRegion={selectedRegion}
          selectionUnlocked={zoneSelectionUnlocked}
          mapHelpRequest={mapHelpRequest?.runId === state.runId ? mapHelpRequest : null}
          tribe={tribe}
          annualMode={annual?.annualMode}
          outpost={props.outpost}
          outpostSiteId={props.outpostSiteId}
          onSelectOutpostSite={props.onSelectOutpostSite}
          onConfigureOutpost={props.onConfigureOutpost}
          outpostBlocked={props.nationalControlsBlocked || state.ended}
        />
      ),
    },
    {
      id: 'party',
      label: '파티',
      badge: `${state.party.length}/${partyCap}`,
      children: <PrimitiveArchivePartyWorkspace {...props} />,
    },
    {
      id: 'camp',
      label: annual?.annualMode ? '시설 투자' : '캠프',
      badge: annual?.annualMode ? `작업대 ${state.camp.workbenchLevel || 0}` : `연료 ${state.camp.fuel}`,
      children: <PrimitiveArchiveCampWorkspace {...props} />,
    },
    {
      id: 'archive-report',
      label: '기록서',
      badge: archiveReport.grade,
      children: <PrimitiveArchiveReportTab {...props} />,
    },
    {
      id: 'founders',
      label: annual?.annualMode ? '세대·계승' : '창건자·전승',
      badge: `${props.foundersRows?.length || 0}명`,
      children: <PrimitiveArchiveFoundersTab {...props} />,
    },
    {
      id: 'growth',
      label: '발전',
      badge: research.unlocked ? `${research.completed + civics.completed}/${research.total + civics.total}` : '잠김',
      children: <PrimitiveArchiveGrowthTab
        key={`${state.runId}:${props.researchHelpRequest?.technologyId || ''}:${props.researchHelpRequest?.revision || 0}`} {...props} />,
    },
    {
      id: 'tribe',
      label: annual?.annualMode ? '공동체 운영' : '부족',
      badge: `${tribe.population}명`,
      children: <PrimitiveArchiveTribeTab {...props} />,
    },
    {
      id: 'inventory',
      label: '장비',
      badge: `${inventoryRows.length}종`,
      children: <PrimitiveArchiveInventoryTab {...props} />,
    },
    props.showDeveloperTools ? {
      id: 'developer',
      label: '개발자',
      badge: props.developerTools?.enabled ? 'ON' : 'OFF',
      children: <PrimitiveArchiveDeveloperTab {...props} />,
    } : null,
    {
      id: 'run',
      label: '런 관리',
      badge: props.currentDifficulty.label,
      children: <PrimitiveArchiveRunTab {...props} />,
    },
  ].filter(tab => tab && (!annual?.annualMode || !['actions', 'party', 'inventory'].includes(tab.id)));
  const primaryTabIds = annual?.annualMode ? ['tribe', 'growth', 'founders'] : ['actions', 'camp', 'growth'];
  const primaryTabs = primaryTabIds.map(id => tabs.find(tab => tab.id === id)).filter(Boolean);
  const secondaryTabs = tabs.filter((tab) => !primaryTabIds.includes(tab.id));
  const activeTab = tabs.find((tab) => tab.id === activeTabId) || primaryTabs[0];
  const selectTab = (tabId) => setActiveTabId?.(tabId);

  return (
    <section className="primitive-archive-workspace primitive-play-navigation">
      <nav aria-label="문명 아카이브 화면 선택">
        <div className="primitive-primary-tabs" role="group" aria-label="주요 화면">
          {primaryTabs.map((tab) => {
            const selected = activeTab.id === tab.id;
            return (
              <button
                type="button"
                aria-current={selected ? 'page' : undefined}
                aria-controls="primitive-archive-feature-panel"
                id={`primitive-archive-tab-${tab.id}`}
                className={selected ? 'is-active' : ''}
                key={tab.id}
                onClick={() => selectTab(tab.id)}
              >
                <span>{tab.label}</span>
                <strong>{tab.badge}</strong>
              </button>
            );
          })}
        </div>
        <details className="primitive-secondary-navigation">
          <summary>
            {annual?.annualMode ? '시설·지도 등' : '파티·지도 등'} <span>현재: {activeTab.label}</span>
          </summary>
          <div
            className="primitive-secondary-navigation__items"
            role="group"
            aria-label="다른 화면"
          >
            {secondaryTabs.map((tab) => {
              const selected = activeTab.id === tab.id;
              return (
                <button
                  type="button"
                  key={tab.id}
                  id={`primitive-archive-tab-${tab.id}`}
                  aria-current={selected ? 'page' : undefined}
                  aria-controls="primitive-archive-feature-panel"
                  className={selected ? 'is-active' : ''}
                  onClick={(event) => {
                    selectTab(tab.id);
                    const menu = event.currentTarget.closest('details');
                    if (menu) {
                      menu.open = false;
                      menu.querySelector('summary')?.focus();
                    }
                  }}
                >
                  <span>{tab.label}</span>
                  <strong>{tab.badge}</strong>
                </button>
              );
            })}
          </div>
        </details>
      </nav>
      <div
        className="primitive-archive-feature-panel"
        id="primitive-archive-feature-panel"
        role="region"
        aria-labelledby={`primitive-archive-tab-${activeTab.id}`}
        tabIndex={0}
      >
        {activeTab.children}
      </div>
    </section>
  );
}
