'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { buildTeamObserverEventWindow, buildTeamObserverModel } from '../_lib/teamObserverRuntime';
import { chooseObserverPace, finalFightCues, orderProjectedCues, stabilizeObserverPace } from './observerPace.js';
import { createTeamObserverEventProjection } from './teamObserverEventProjection';
import { measureObserverWork } from '../_lib/observerWorkMeasurementRuntime';
import { buildObserverRoster, buildObserverObjectives } from '../_lib/teamObserverRuntime';
import { describeLastClash } from './observerClash.js';
import { battleTimeline, followObserverTeam, liveBattle, summarizeExchange } from './observerBattle.js';
import { finalContact, observeContact } from './observerContact.js';
import { describeObserverGoal } from './observerBrief.js';
import SimulationObserverBrief from './SimulationObserverBrief';
import { describeSquadDecision, orderSquadDecisions } from './observerSquadDecision';
import SimulationTeamObserverPanel from './SimulationTeamObserverPanel';
import SimulationPhaseHighlights from './SimulationPhaseHighlights';
import { getRuleset } from '../../../utils/rulesets';
import { normalizeMatchMode } from '../_lib/matchRosterRuntime';
import { formatClock } from '../_lib/simulationFormattingRuntime';
import { extractActorNameFromLog } from '../_lib/simulationEngine';
import SimulationControlPanel from './SimulationControlPanel';
import SimulationLogPanel from './SimulationLogPanel';
import SimulationMatchStatusPanel from './SimulationMatchStatusPanel';
import SimulationMinimapPanel from './SimulationMinimapPanel';
import SimulationPregameRosterSetup from './SimulationPregameRosterSetup';
import SimulationPregameBrief from './SimulationPregameBrief';
import SimulationSponsorPerkSetup from './SimulationSponsorPerkSetup';
import SimulationPregameMapRulesSetup from './SimulationPregameMapRulesSetup';
import SimulationWorldSpawnToolbar from './SimulationWorldSpawnToolbar';

function getObserverActorId(actor) {
  return String(actor?._id || actor?.id || '');
}

export default function SimulationMainStage({
  runSeed,
  seedControl,
  observerPerformancePanel,
  observedTeamId,
  setObservedTeamId,
  replayMode,
  draftMode,
  evaluationMode,
  actionDisabled,
  activeMap,
  activeMapId,
  actorAvatarByName,
  applyCustomParticipantRoster,
  saveLocalCharacter,
  applyParticipantPresetToCurrent,
  aliveTeamCount,
  autoPlay,
  autoSpeed,
  assistCounts,
  characterSkillsEnabled,
  candidateSurvivors,
  closeUiModal,
  day,
  dead,
  devRunTainted,
  doHyperloopJump,
  forbiddenAddedNow,
  forbiddenNow,
  guestMode,
  gameplayPerks,
  sponsorPerksWithoutPerks,
  setSponsorPerksWithoutPerks,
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
  isSelectedCharOnHyperloopPad,
  killCounts,
  loading,
  logBoxMaxH,
  logBoxRef,
  logWindowRef,
  logs,
  maps,
  mapPreparation,
  matchSec,
  onLocalRulesChanged,
  removeLocalMap,
  onToggleDevTools,
  participantSelectionMode,
  phase,
  prevPhaseLogs,
  publicItems,
  runEvents,
  saveLocalMap,
  selectLocalMap,
  proceedPhaseGuarded,
  recentMoveTrails,
  recentPings,
  selectedCharId,
  sponsorTeamId,
  setSponsorTeamId,
  setAutoPlay,
  setHyperloopDestId,
  setUiModal,
  setWinnerPredictionId,
  setShowDetailedLogs,
  setShowPrevLogs,
  settings,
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
  zones,
  zoneEdges,
  zonePos,
}) {
  const [adaptive, setAdaptive] = useState(true);
  const paceHistory = useRef(null);
  const [observerTab, setObserverTab] = useState('team');
  const observerId = useId();
  const observerTabsRef = useRef({});
  const observerTabs = [{ id: 'team', label: '팀 관전' }, { id: 'match', label: '경기 현황' }, { id: 'logs', label: '전체 로그' }];
  const handleObserverTabKey = (event, index) => {
    let nextIndex;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % observerTabs.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index + observerTabs.length - 1) % observerTabs.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = observerTabs.length - 1;
    else return;
    event.preventDefault();
    const nextId = observerTabs[nextIndex].id;
    setObserverTab(nextId);
    observerTabsRef.current[nextId]?.focus();
  };
  const [camera, setCamera] = useState('fit');
  const timeline = useMemo(() => battleTimeline(runEvents, true), [runEvents]);
  const selection = useMemo(() => buildObserverRoster(survivors, dead, observedTeamId), [survivors, dead, observedTeamId]);
  const roster = useMemo(() => camera === 'follow' ? followObserverTeam(selection, timeline, matchSec) : selection,
    [camera, selection, timeline, matchSec]);
  const battle = useMemo(() => liveBattle(timeline, roster, matchSec, getZoneName), [timeline, roster, matchSec, getZoneName]);
  const observerTrackedActorIds = useMemo(
    () => measureObserverWork('observer.trackedActors', () => roster.team?.members.map(getObserverActorId) || []),
    [roster]
  );
  const observerMemberKey = JSON.stringify([...observerTrackedActorIds].sort());
  const observerEventProjection = useMemo(
    () => createTeamObserverEventProjection(JSON.parse(observerMemberKey)),
    [observerMemberKey],
  );
  const projected = useMemo(() => observerEventProjection.project(runEvents), [observerEventProjection, runEvents]);
  const observerEventWindow = useMemo(() => {
    if (observerTab !== 'team') return null;
    return measureObserverWork('observer.eventWindow', () =>
      buildTeamObserverEventWindow(projected.eventsRef, observerEventProjection.memberIds, projected));
  }, [observerTab, projected, observerEventProjection]);
  const cues = useMemo(() => orderProjectedCues(projected), [projected]);
  const living = useMemo(() => roster.team?.members.filter(actor => actor.hp > 0) || [], [roster]);
  const squadRows = useMemo(() => orderSquadDecisions(projected.rows, observerEventProjection.memberIds),
    [projected, observerEventProjection]);
  const decision = useMemo(() => describeSquadDecision({
    rows: squadRows, actors: roster.actors, living, matchSec, isGameOver,
  }), [squadRows, roster.actors, living, matchSec, isGameOver]);
  const ruleset = useMemo(() => getRuleset(settings?.rulesetId, settings?.simulationRuleset), [settings]);
  const contact = useMemo(() => isGameOver ? null : observeContact({
    living, survivors, day, phase, settings, ruleset, zoneName: getZoneName,
  }), [isGameOver, living, survivors, day, phase, settings, ruleset, getZoneName]);
  const { finalProximity, finalistKey } = useMemo(() => {
    if (!adaptive || isGameOver || aliveTeamCount !== 2) return {};
    const finalists = roster.teams.filter(team => team.alive);
    return {
      finalProximity: finalContact(finalists, zoneEdges, day, phase),
      finalistKey: JSON.stringify(finalists.map(team => team.members.map(getObserverActorId).sort())),
    };
  }, [adaptive, isGameOver, aliveTeamCount, roster.teams, zoneEdges, day, phase]);
  const finalFights = useMemo(() => finalistKey ? finalFightCues(runEvents, JSON.parse(finalistKey)) : [],
    [finalistKey, runEvents]);
  const target = adaptive && !isGameOver ? chooseObserverPace({
    rows: cues, matchSec, endgame: spawnState?.endgame, living, contact, finalFights, finalProximity,
  }) : null;
  const requested = target?.speed;
  const standoffKey = target?.standoff ? finalistKey : null;
  const watchedId = roster.team?.id;
  useEffect(() => {
    const current = stabilizeObserverPace(paceHistory.current, requested, matchSec, watchedId, standoffKey);
    paceHistory.current = current;
    if (current && current.speed !== autoSpeed) updateAutoSpeed?.(current.speed);
  }, [requested, matchSec, watchedId, autoSpeed, updateAutoSpeed, standoffKey]);
  const pace = target && (autoSpeed === requested ? target
    : { speed: autoSpeed, reason: standoffKey && autoSpeed === 8 ? '최종 대치 · 시야 밖' : '배속 유지' });
  const changeSpeed = (value) => {
    paceHistory.current = null;
    setAdaptive(value === 'auto');
    if (value !== 'auto') updateAutoSpeed?.(value);
  };
  const observerModel = useMemo(() => {
    if (observerTab !== 'team') return null;
    return measureObserverWork('observer.teamModel', () => buildTeamObserverModel({
      roster, survivors, dead, events: observerEventWindow.eventsRef, eventWindow: observerEventWindow, teamId: watchedId, matchSec,
      publicItems, killCounts, assistCounts, isGameOver, zoneName: getZoneName,
      spawnState, forbiddenIds: forbiddenNow, settings, day, phase,
    }));
  }, [observerTab, roster, survivors, dead, observerEventWindow, watchedId, matchSec, publicItems, killCounts, assistCounts, isGameOver, getZoneName, spawnState, forbiddenNow, settings, day, phase]);
  const goal = roster.team && day > 0 ? describeObserverGoal({
    roster, living, rows: cues, matchSec, day, phase, isGameOver, settings, survivors, dead, contact,
    zoneName: getZoneName, endgame: spawnState?.endgame, observedMembers: observerModel?.members,
    publicItems, forbiddenIds: forbiddenNow, fieldResources: spawnState?.fieldResources, ruleset,
    objectives: observerModel?.objectives ?? buildObserverObjectives({
      actors: roster.actors, memberIds: observerEventProjection.memberIds, spawnState, forbiddenIds: forbiddenNow,
      matchSec, publicItems, zoneName: getZoneName, isGameOver,
    }),
  }) : null;
  const recap = useMemo(() => describeLastClash({
    rows: cues, members: observerEventProjection.memberIds, matchSec, isGameOver, zoneName: getZoneName,
    nameOf: id => roster.actors.get(String(id))?.name,
  }), [cues, observerEventProjection, matchSec, isGameOver, getZoneName, roster]);
  const exchange = summarizeExchange(timeline, recap, roster.actors, observerEventProjection.memberIds);
  const mobileDetail = contact
    ? `${contact.zone} · 위험도 ${contact.risk} · 아군 ${contact.allyCount}명 ${contact.allyPower} / 적군 ${contact.enemyCount}명 ${contact.enemyPower}`
    : decision ? decision.label + ' · ' + decision.text
    : recap && matchSec - recap.lastSec < 15
      ? `${recap.zone} · ${recap.score} · ${recap.gains}` : goal?.reason;
  const battlefield = (
      <div className="simulation-stage" data-fast-observer={autoSpeed >= 8 && !isGameOver ? 'true' : undefined}>
        <div className="simulation-battlefield-column">
          {day > 0 ? <details className="simulation-field-details">
            <summary>필드 현황<span className="observer-field-label"> · 자원·보스·야생동물</span>
              {goal && <span className="observer-map-goal"> · {roster.team.name} · {goal.title}</span>}
            </summary>
          <SimulationWorldSpawnToolbar
            activeMapId={activeMapId}
            day={day}
            spawnState={spawnState}
            zones={zones}
          />
          </details> : <div className="simulation-field-details simulation-field-details--placeholder">
            필드 현황 · 경기 시작 전
          </div>}

          <div className="observer-map-detail" data-alert={Boolean(contact)}>
            {mobileDetail || '경기 시작 후 관전 팀의 이동 이유와 전력이 표시됩니다.'}
          </div>
          <SimulationMinimapPanel
            battle={battle} camera={camera} onCamera={setCamera} finalists={aliveTeamCount === 2}
            cameraZone={battle.focus?.watched ? battle.focus.zoneId : living[0]?.zoneId || battle.focus?.zoneId}
            trackedActorIds={observerTrackedActorIds}
            activeMapId={activeMapId}
            closeUiModal={closeUiModal}
            day={day}
            dead={dead}
            doHyperloopJump={doHyperloopJump}
            forbiddenNow={forbiddenNow}
            getTeamStateForActor={getTeamStateForActor}
            getZoneName={getZoneName}
            hyperloopCharId={hyperloopCharId}
            hyperloopDestId={hyperloopDestId}
            hyperloopDestIds={hyperloopDestIds}
            hyperloopPadName={hyperloopPadName}
            hyperloopPadZoneId={hyperloopPadZoneId}
            hyperloopZoneSet={hyperloopZoneSet}
            isAdvancing={isAdvancing}
            isGameOver={isGameOver}
            isSelectedCharOnHyperloopPad={isSelectedCharOnHyperloopPad}
            loading={loading}
            maps={maps}
            openMap={() => setUiModal?.('map')}
            recentMoveTrails={recentMoveTrails}
            recentPings={recentPings}
            selectedCharId={selectedCharId}
            setHyperloopDestId={setHyperloopDestId}
            survivors={survivors}
            uiModal={uiModal}
            zones={zones}
            zoneEdges={zoneEdges}
            zonePos={zonePos}
          />
        </div>

        <aside className="simulation-side-column" aria-label="관전과 경기 기록">
          <SimulationObserverBrief model={roster} goal={goal} pace={pace} decision={decision} onTeamChange={setObservedTeamId}
            contact={contact} recap={exchange ? { ...recap, evidence: [...recap.evidence, exchange] } : recap} />
          <div className="simulation-observer-tabs" role="tablist" aria-label="관전 정보">
            {observerTabs.map((option, index) => (
              <button key={option.id} type="button" role="tab" id={`${observerId}-${option.id}-tab`}
                ref={(node) => { observerTabsRef.current[option.id] = node; }}
                aria-selected={observerTab === option.id} aria-controls={`${observerId}-${option.id}-panel`}
                tabIndex={observerTab === option.id ? 0 : -1}
                onKeyDown={(event) => handleObserverTabKey(event, index)}
                onClick={() => setObserverTab(option.id)}>{option.label}</button>
            ))}
          </div>
          <div className="simulation-observer-slot" role="tabpanel" id={`${observerId}-team-panel`}
            aria-labelledby={`${observerId}-team-tab`} hidden={observerTab !== 'team'} tabIndex={0}>
            {observerTab === 'team'
              ? <>
                <SimulationPhaseHighlights model={observerModel} events={runEvents} survivors={survivors} dead={dead}
                  day={day} phase={phase} matchSec={matchSec} zoneName={getZoneName} battle={battle}
                  timeline={timeline} roster={roster} />
                <SimulationTeamObserverPanel model={observerModel} isGameOver={isGameOver} />
              </>
              : null}
          </div>
          <div className="simulation-observer-slot" role="tabpanel" id={`${observerId}-match-panel`}
            aria-labelledby={`${observerId}-match-tab`} hidden={observerTab !== 'match'} tabIndex={0}>
            {observerTab === 'match' ? <SimulationMatchStatusPanel
              day={day}
              phase={phase}
              matchSec={formatClock(matchSec)}
              survivors={survivors}
              dead={dead}
              killCounts={killCounts}
              activeMap={activeMap}
              zones={zones}
              forbiddenNow={forbiddenNow}
              spawnState={spawnState}
              getZoneName={getZoneName}
            /> : null}
          </div>

          <div className="simulation-observer-log-slot" role="tabpanel" id={`${observerId}-logs-panel`}
            aria-labelledby={`${observerId}-logs-tab`} hidden={observerTab !== 'logs' && uiModal !== 'log'} tabIndex={0}>
          {observerTab === 'logs' || uiModal === 'log' ? <SimulationLogPanel
            uiModal={uiModal}
            closeUiModal={closeUiModal}
            day={day}
            activeMap={activeMap}
            zones={zones}
            forbiddenNow={forbiddenNow}
            forbiddenAddedNow={forbiddenAddedNow}
            settings={settings}
            getRuleset={getRuleset}
            getZoneName={getZoneName}
            prevPhaseLogs={prevPhaseLogs}
            showPrevLogs={showPrevLogs}
            setShowPrevLogs={setShowPrevLogs}
            logs={logs}
            showDetailedLogs={showDetailedLogs}
            setShowDetailedLogs={setShowDetailedLogs}
            logWindowRef={logWindowRef}
            logBoxRef={logBoxRef}
            logBoxMaxH={logBoxMaxH}
            actorAvatarByName={actorAvatarByName}
            extractActorNameFromLog={extractActorNameFromLog}
          /> : null}
          </div>
        </aside>
      </div>
  );
  const pregameSettings = <>
      {seedControl}
      {!replayMode && (!evaluationMode || draftMode) ? <SimulationPregameRosterSetup
        activeMap={activeMap}
        transient={Boolean(draftMode || evaluationMode)}
        applyCustomParticipantRoster={applyCustomParticipantRoster}
        saveLocalCharacter={saveLocalCharacter}
        applyParticipantPresetToCurrent={applyParticipantPresetToCurrent}
        candidateSurvivors={candidateSurvivors}
        day={day}
        disabled={loading || isAdvancing || isGameOver}
        matchMode={normalizeMatchMode(settings?.matchMode)}
        matchSec={matchSec}
        participantSelectionMode={participantSelectionMode}
        publicItems={publicItems}
        survivors={survivors}
      /> : null}

      {!replayMode && !evaluationMode && day === 0 && matchSec === 0 ? <SimulationSponsorPerkSetup
        gameplayPerks={gameplayPerks}
        withoutPerks={sponsorPerksWithoutPerks}
        onWithoutPerksChange={setSponsorPerksWithoutPerks}
        onRefresh={gameplayPerks?.refresh}
        matchMode={normalizeMatchMode(settings?.matchMode)}
        selectedTeamId={sponsorTeamId}
        onTeamChange={setSponsorTeamId}
        disabled={loading || isAdvancing || isGameOver}
        survivors={survivors}
      /> : null}

      {!replayMode && (!evaluationMode || draftMode) ? <SimulationPregameMapRulesSetup
        key={`${String(activeMapId || 'none')}:${String(settings?.rulesetId || '')}`}
        activeMap={activeMap}
        activeMapId={activeMapId}
        day={day}
        disabled={loading || isAdvancing || isGameOver}
        guestMode={guestMode}
        maps={maps}
        matchSec={matchSec}
        onMapChange={selectLocalMap}
        onMapDelete={removeLocalMap}
        onMapSave={saveLocalMap}
        onRulesChanged={onLocalRulesChanged}
        settings={settings}
      /> : null}
  </>;
  return (
    <>
      <SimulationControlPanel
        pregameBrief={!loading && !isGameOver && day === 0 && matchSec === 0 ? <SimulationPregameBrief
          activeMap={activeMap} settings={settings} runSeed={runSeed} publicItems={publicItems}
          matchMode={normalizeMatchMode(settings?.matchMode)} participantSelectionMode={participantSelectionMode}
          survivors={survivors} teams={selection.teams} observedTeamId={selection.team?.id}
          onTeamChange={setObservedTeamId} winnerPredictionId={winnerPredictionId}
          sponsorTeamId={sponsorTeamId} withoutPerks={sponsorPerksWithoutPerks} gameplayPerks={gameplayPerks}
          characterSkillsEnabled={characterSkillsEnabled} guestMode={guestMode} devRunTainted={devRunTainted}
          evaluationMode={evaluationMode} draftMode={draftMode} replayMode={replayMode}
          startBlocked={startBlocked} startBlockedText={startBlockedText}
        /> : null}
        mapPreparation={mapPreparation}
        settingsContent={pregameSettings}
        observerPerformancePanel={observerPerformancePanel}
        replayMode={replayMode}
        draftMode={draftMode}
        evaluationMode={evaluationMode}
        guestMode={guestMode}
        devRunTainted={devRunTainted}
        matchMode={normalizeMatchMode(settings?.matchMode)}
        onMatchModeChange={handleMatchModeChange}
        matchModeDisabled={replayMode || loading || isAdvancing || day !== 0}
        matchSec={matchSec}
        survivors={survivors}
        winnerPredictionId={winnerPredictionId}
        onWinnerPredictionChange={setWinnerPredictionId}
        winnerPredictionDisabled={loading || isAdvancing || isGameOver || day !== 0 || matchSec !== 0}
        characterSkillsEnabled={characterSkillsEnabled}
        onCharacterSkillsToggle={handleCharacterSkillsToggle}
        characterSkillsDisabled={replayMode || loading || isAdvancing || day !== 0}
        isGameOver={isGameOver}
        onRestart={() => window.location.reload()}
        onProceed={evaluationMode && !draftMode && day === 0
          ? () => setAutoPlay(true)
          : proceedPhaseGuarded}
        actionDisabled={actionDisabled}
        loading={loading}
        isAdvancing={isAdvancing}
        startBlocked={startBlocked}
        startBlockedText={startBlockedText}
        day={day}
        phase={phase}
        aliveTeamCount={aliveTeamCount}
        showMarketPanel={showMarketPanel}
        onToggleDevTools={onToggleDevTools}
        autoPlay={autoPlay}
        onToggleAutoPlay={() => setAutoPlay((v) => !v)}
        autoDisabled={Boolean(mapPreparation) || loading || isGameOver || startBlocked}
        autoSpeed={autoSpeed}
        adaptiveReason={adaptive ? pace?.reason || '경기 종료' : undefined}
        onAutoSpeedChange={changeSpeed}
        speedDisabled={Boolean(mapPreparation) || loading || isGameOver}
      />
      {battlefield}
    </>
  );
}
