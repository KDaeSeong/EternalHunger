'use client';

import {
  getAliveTeams,
  getTimeOfDayFromPhase,
} from '../_lib/simulationEngine';
import SimulationForbiddenStatusBar from './SimulationForbiddenStatusBar';
import SimulationEventFeedbackBar from './SimulationEventFeedbackBar';
import SimulationMarketSeedCard from './SimulationMarketSeedCard';
import SimulationMainStage from './SimulationMainStage';
import SimulationScreenHeader from './SimulationScreenHeader';

export default function SimulationGameScreen({
  replayMode,
  draftMode,
  evaluationMode,
  activeMap,
  activeMapId,
  actorAvatarByName,
  applyCustomParticipantRoster,
  saveLocalCharacter,
  applyParticipantPresetToCurrent,
  autoPlay,
  autoSpeed,
  assistCounts,
  characterSkillsEnabled,
  candidateSurvivors,
  closeUiModal,
  day,
  dead,
  devRunTainted,
  detonationRiskSummary,
  doHyperloopJump,
  eventFeedback,
  fireAndReport,
  forbiddenAddedNow,
  forbiddenNow,
  gameplayPerks,
  guestMode,
  getTeamStateForActor,
  getZoneName,
  handleCharacterSkillsToggle,
  handleMatchModeChange,
  hyperloopCharId,
  hyperloopDestId,
  hyperloopDestIds,
  hyperloopPadName,
  hyperloopPadZoneId,
  hyperloopZoneSet,
  isAdvancing,
  isGameOver,
  isRefreshingMapSettings,
  isSelectedCharOnHyperloopPad,
  killCounts,
  loading,
  logBoxMaxH,
  logBoxRef,
  logWindowRef,
  logs,
  mapRefreshToast,
  mapPreparation,
  maps,
  matchSec,
  observerPerformancePanel,
  observedTeamId,
  setObservedTeamId,
  onLocalRulesChanged,
  onToggleSfx,
  onToggleDevTools = () => {},
  pendingTranscendPick,
  participantSelectionMode,
  phase,
  prevPhaseLogs,
  publicItems,
  runEvents,
  runSeed,
  seedDraft,
  proceedPhaseGuarded,
  recentMoveTrails,
  recentPings,
  refreshMapSettingsFromServer,
  removeLocalMap,
  saveLocalMap,
  selectLocalMap,
  selectedCharId,
  sponsorTeamId,
  setSponsorTeamId,
  sponsorPerksWithoutPerks,
  setSponsorPerksWithoutPerks,
  setAutoPlay,
  setHyperloopDestId,
  setRunSeed,
  setSeedDraft,
  setShowDetailedLogs,
  setShowPrevLogs,
  setUiModal,
  settings,
  sfxEnabled,
  showDetailedLogs,
  showMarketPanel,
  showPrevLogs,
  spawnState,
  startBlocked,
  startBlockedText,
  survivors,
  uiModal,
  updateAutoSpeed,
  winnerPredictionId,
  setWinnerPredictionId,
  zones,
  zoneEdges,
  zonePos,
}) {
  const timeOfDay = getTimeOfDayFromPhase(phase);
  const aliveTeamCount = getAliveTeams(survivors).length;
  const actionDisabled = loading || isAdvancing || startBlocked || (showMarketPanel && !!pendingTranscendPick);
  const hasForbiddenStatus = Boolean(detonationRiskSummary?.visible);
  const hasEventFeedback = Boolean(eventFeedback);

  return (
    <section className={`game-screen ${phase === 'morning' ? 'morning-mode' : 'night-mode'}`}>
      <SimulationScreenHeader
        replayMode={replayMode}
        evaluationMode={evaluationMode}
        day={day}
        fireAndReport={fireAndReport}
        guestMode={guestMode}
        isAdvancing={isAdvancing}
        isGameOver={isGameOver}
        isRefreshingMapSettings={isRefreshingMapSettings}
        loading={loading}
        mapRefreshToast={mapRefreshToast}
        matchSec={matchSec}
        onToggleSfx={onToggleSfx}
        onToggleDevTools={onToggleDevTools}
        refreshMapSettingsFromServer={refreshMapSettingsFromServer}
        setUiModal={setUiModal}
        showMarketPanel={showMarketPanel}
        sfxEnabled={sfxEnabled}
        timeOfDay={timeOfDay}
      />

      <div className="simulation-observer-hud-slot simulation-observer-hud-slot--forbidden"
        data-observer-hud-slot="forbidden" role={hasForbiddenStatus ? 'region' : undefined}
        aria-label={hasForbiddenStatus ? '금지구역 상태' : undefined}
        aria-hidden={hasForbiddenStatus ? undefined : true} tabIndex={hasForbiddenStatus ? 0 : -1}>
        <SimulationForbiddenStatusBar
          detonationRiskSummary={detonationRiskSummary}
          forbiddenAddedNow={forbiddenAddedNow}
          getZoneName={getZoneName}
        />
      </div>

      <div className="simulation-observer-hud-slot simulation-observer-hud-slot--feedback"
        data-observer-hud-slot="feedback" role={hasEventFeedback ? 'region' : undefined}
        aria-label={hasEventFeedback ? '행동 피드백' : undefined}
        aria-hidden={hasEventFeedback ? undefined : true} tabIndex={hasEventFeedback ? 0 : -1}>
        <SimulationEventFeedbackBar feedback={eventFeedback} />
      </div>

      {mapPreparation ? <div className="simulation-map-preparation" role="status" aria-live="polite">
        <strong>지도 준비 중</strong> · {mapPreparation.name} 완료되면 경기 시작과 설정 변경을 다시 사용할 수 있습니다.
      </div> : null}

      <SimulationMainStage
        runSeed={runSeed}
        mapPreparation={mapPreparation}
        observerPerformancePanel={observerPerformancePanel}
        observedTeamId={observedTeamId} setObservedTeamId={setObservedTeamId}
        seedControl={!evaluationMode || draftMode ? <SimulationMarketSeedCard
          day={day}
          isAdvancing={isAdvancing}
          isGameOver={isGameOver}
          matchSec={matchSec}
          replayMode={replayMode}
          runSeed={runSeed}
          seedDraft={seedDraft}
          setRunSeed={setRunSeed}
          setSeedDraft={setSeedDraft}
        /> : null}
        replayMode={replayMode}
        draftMode={draftMode}
        evaluationMode={evaluationMode}
        actionDisabled={actionDisabled}
        activeMap={activeMap}
        activeMapId={activeMapId}
        actorAvatarByName={actorAvatarByName}
        applyCustomParticipantRoster={applyCustomParticipantRoster}
        saveLocalCharacter={saveLocalCharacter}
        applyParticipantPresetToCurrent={applyParticipantPresetToCurrent}
        aliveTeamCount={aliveTeamCount}
        autoPlay={autoPlay}
        autoSpeed={autoSpeed}
        assistCounts={assistCounts}
        characterSkillsEnabled={characterSkillsEnabled}
        candidateSurvivors={candidateSurvivors}
        closeUiModal={closeUiModal}
        day={day}
        dead={dead}
        devRunTainted={devRunTainted}
        doHyperloopJump={doHyperloopJump}
        forbiddenAddedNow={forbiddenAddedNow}
        forbiddenNow={forbiddenNow}
        guestMode={guestMode}
        gameplayPerks={gameplayPerks}
        getTeamStateForActor={getTeamStateForActor}
        getZoneName={getZoneName}
        handleCharacterSkillsToggle={handleCharacterSkillsToggle}
        handleMatchModeChange={handleMatchModeChange}
        hyperloopCharId={hyperloopCharId}
        hyperloopDestId={hyperloopDestId}
        hyperloopDestIds={hyperloopDestIds}
        hyperloopPadName={hyperloopPadName}
        hyperloopPadZoneId={hyperloopPadZoneId}
        hyperloopZoneSet={hyperloopZoneSet}
        isAdvancing={isAdvancing}
        isGameOver={isGameOver}
        isSelectedCharOnHyperloopPad={isSelectedCharOnHyperloopPad}
        killCounts={killCounts}
        loading={loading}
        logBoxMaxH={logBoxMaxH}
        logBoxRef={logBoxRef}
        logWindowRef={logWindowRef}
        logs={logs}
        maps={maps}
        matchSec={matchSec}
        onLocalRulesChanged={onLocalRulesChanged}
        onToggleDevTools={onToggleDevTools}
        participantSelectionMode={participantSelectionMode}
        phase={phase}
        prevPhaseLogs={prevPhaseLogs}
        publicItems={publicItems}
        runEvents={runEvents}
        proceedPhaseGuarded={proceedPhaseGuarded}
        recentMoveTrails={recentMoveTrails}
        recentPings={recentPings}
        removeLocalMap={removeLocalMap}
        selectedCharId={selectedCharId}
        sponsorTeamId={sponsorTeamId}
        setSponsorTeamId={setSponsorTeamId}
        sponsorPerksWithoutPerks={sponsorPerksWithoutPerks}
        setSponsorPerksWithoutPerks={setSponsorPerksWithoutPerks}
        saveLocalMap={saveLocalMap}
        selectLocalMap={selectLocalMap}
        setAutoPlay={setAutoPlay}
        setHyperloopDestId={setHyperloopDestId}
        setUiModal={setUiModal}
        setShowDetailedLogs={setShowDetailedLogs}
        setShowPrevLogs={setShowPrevLogs}
        setWinnerPredictionId={setWinnerPredictionId}
        settings={settings}
        showDetailedLogs={showDetailedLogs}
        showMarketPanel={showMarketPanel}
        showPrevLogs={showPrevLogs}
        spawnState={spawnState}
        startBlocked={startBlocked}
        startBlockedText={startBlockedText}
        survivors={survivors}
        uiModal={uiModal}
        updateAutoSpeed={updateAutoSpeed}
        winnerPredictionId={winnerPredictionId}
        zones={zones}
        zoneEdges={zoneEdges}
        zonePos={zonePos}
      />
    </section>
  );
}
