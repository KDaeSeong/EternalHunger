'use client';

import { useRef, useState, useSyncExternalStore } from 'react';
import {
  buildActorAvatarByName,
  buildActorTeamState,
  fireAndReport,
  getActiveMapForForbiddenZones,
  getClientHydrationSnapshot,
  getDefaultSimulationSettings,
  getPreferredHyperloopCharId,
  getServerHydrationSnapshot,
  safeRenderCompute,
  subscribeHydration,
} from './simulationPageRuntime';
import { useSimEquipmentPersistence } from './useSimEquipmentPersistence';
import { useSimulationInitialData } from './useSimulationInitialData';
import { useSimulationRuntimeGuards } from './useSimulationRuntimeGuards';
import { logRuntimeEffectResults } from './runtimeStatus';
import { useSimulationMarketState } from './useSimulationMarketState';
import { useSimulationMarketActions } from './useSimulationMarketActions';
import { useSimulationMapActions } from './useSimulationMapActions';
import { useSimulationDevToolActions } from './useSimulationDevToolActions';
import { useSimulationPhaseController } from './useSimulationPhaseController';
import { useSimulationLogs } from './useSimulationLogs';
import { useSimulationRunSeed } from './useSimulationRunSeed';
import { useSimulationFlowState } from './useSimulationFlowState';
import { useSimulationUiModal } from './useSimulationUiModal';
import { useSimulationDerivedData } from './useSimulationDerivedData';
import { useSimulationMapState } from './useSimulationMapState';
import { useSimulationParticipantPresets } from './useSimulationParticipantPresets';
import { useSimulationEventActions } from './useSimulationEventActions';
import { useSimulationBrowserErrorLogging } from './useSimulationBrowserErrorLogging';
import { useSimulationDevRunGuard } from './useSimulationDevRunGuard';
import { useSimulationSettingsControls } from './useSimulationSettingsControls';
import { useSimulationMatchState } from './useSimulationMatchState';
import { buildSimulationPageViewProps } from './simulationPageViewProps';
import { useSimulationReplay } from './useSimulationReplay';
import useGameplayPerks from '../../../hooks/useGameplayPerks';
import { applySponsorPerksToRoster, captureSponsorRunContext, createSponsorPerkSnapshot } from './simulationSponsorPerks';
import { isGuestSimulationSession } from './guestSimulationBootstrap';
import { captureAuthSession, getToken, getUser, isCurrentAuthSession } from '../../../utils/api';
import { readLocalRulesetOverride } from './localSimulationMapRuntime';
import { buildRulesetSnapshot, normalizeRulesetId } from '../../../utils/rulesets';

const MARKET_CARD_RENDER_LIMIT = 40;
const DEV_SELECT_RENDER_LIMIT = 80;
const DEV_EVENT_PREVIEW_LIMIT = 80;

export function useSimulationPageController({
  replayRecord = null,
  draftRecord = null,
  evaluationMode = false,
  evaluationCode = '',
  evaluationSeed = '',
  onReplay,
  onVariant,
} = {}) {
  const sourceRecord = replayRecord || draftRecord;
  const replayMode = Boolean(replayRecord);
  const draftMode = Boolean(draftRecord);
  const replay = useSimulationReplay(replayRecord);
  const gameplayPerks = useGameplayPerks('eternal-hunger');
  const [sponsorTeamId, setSponsorTeamId] = useState('');
  const sponsorTeamIdRef = useRef(sponsorTeamId);
  sponsorTeamIdRef.current = sponsorTeamId;
  const [sponsorPerksWithoutPerks, setSponsorPerksWithoutPerks] = useState(false);
  const sponsorPerksWithoutPerksRef = useRef(sponsorPerksWithoutPerks);
  sponsorPerksWithoutPerksRef.current = sponsorPerksWithoutPerks;
  const guestMode = evaluationMode || isGuestSimulationSession(getToken(), getUser());
  const { runInputRef, runLockedRef, lastFrameRef, prepareRun, completeReplay, retrySaveReplay } = replay;
  const mapPreparationRef = useRef(null);
  const sponsorCaptureInFlightRef = useRef(null);
  const sponsorRunContextRef = useRef(null);
  const [mapPreparation, setMapPreparation] = useState(null);
  const hasHydrated = useSyncExternalStore(
    subscribeHydration,
    getClientHydrationSnapshot,
    getServerHydrationSnapshot
  );
  const {
    assistCounts, candidateSurvivors, day, dead, forbiddenAddedNow, gameEndReason,
    isGameOver, killCounts, loading, matchSec, phase, resultSummary,
    setAssistCounts, setCandidateSurvivors, setDay, setDead, setForbiddenAddedNow,
    setGameEndReason, setIsGameOver, setKillCounts, setLoading, setMatchSec, setPhase,
    setResultSummary, setSettings, setShowResultModal, setSurvivors, setWinner,
    setWinnerPredictionId, settings, showResultModal, survivors, winner, winnerPredictionId,
    setSimulationFrame, setSpawnState, spawnState, forbiddenZoneIds, frameMapId,
  } = useSimulationMatchState();
  const flowState = useSimulationFlowState(evaluationMode ? 32 : 4);
  const simulationLogs = useSimulationLogs({
    publishWithFrame: () => flowState.isAdvancingRef.current && flowState.autoSpeedRef.current >= 8,
    day,
    isGameOver,
    matchSec,
    phase,
    runInputRef,
    exportState: {
      assistCounts,
      killCounts,
      resultSummary,
      settings,
      winner,
    },
  });
  const {
    addLog: addLogFromLogs,
    addLogRef,
    emitRunEvent: emitRunEventFromLogs,
    exportBattleLog: exportBattleLogFromLogs,
    fullLogEntriesRef,
    fullLogsRef,
    fullRunEventsRef,
    resetPhaseLogs,
    runEvents,
    setPrevPhaseLogs,
    setRunEvents,
  } = simulationLogs;

  function addLog(text, type = 'normal') {
    return addLogFromLogs(text, type);
  }

  const getTeamStateForActor = (actor) => buildActorTeamState(actor, settings, survivors, dead);

  function syncLocalRulesetSnapshot(nextRulesetId, patch = null) {
    setSettings((current) => {
      const rulesetId = normalizeRulesetId(nextRulesetId || current?.rulesetId);
      const savedPatch = patch && typeof patch === 'object' && !Array.isArray(patch)
        ? patch
        : readLocalRulesetOverride(rulesetId);
      return {
        ...(current || {}),
        rulesetId,
        simulationRuleset: buildRulesetSnapshot(rulesetId, savedPatch),
      };
    });
  }

  const settingsControls = useSimulationSettingsControls({
    transient: Boolean(sourceRecord || evaluationMode),
    runLockedRef,
    mapPreparationRef,
    day,
    isGameOver,
    setSettings,
    setSurvivors,
    settings,
  });
  // 🪟 UI 모달(미니맵/캐릭터/로그)
  const uiModalState = useSimulationUiModal();
  const { uiModal } = uiModalState;

  useSimulationBrowserErrorLogging();

  const isFinishingRef = useRef(false);
  // ✅ 시작(1일차 낮) 기본 장비 세팅이 1회만 적용되도록 플래그
  const startStarterLoadoutAppliedRef = useRef(false);
  const persistSimEquipmentsFromChars = useSimEquipmentPersistence({ replayMode: replayMode || evaluationMode });

  // 최종 안전구역 축소의 단계와 시각을 페이즈 사이에도 보존한다.
  const suddenDeathActiveRef = useRef(false);
  const suddenDeathEndAtSecRef = useRef(null);
  const suddenDeathForbiddenAnnouncedRef = useRef(false);


  // 로그에서 [이름]을 파싱해 아이콘을 붙이기 위한 캐시
  const actorAvatarByName = safeRenderCompute(
    'actorAvatarByName',
    () => buildActorAvatarByName(survivors, dead),
    {}
  );

  // ✅ 상점/조합/교환 패널
  const marketState = useSimulationMarketState({
    replayMode,
    evaluationMode,
    runLockedRef,
    devEventPreviewLimit: DEV_EVENT_PREVIEW_LIMIT,
    devSelectRenderLimit: DEV_SELECT_RENDER_LIMIT,
    fireAndReport,
    marketCardRenderLimit: MARKET_CARD_RENDER_LIMIT,
    runEvents,
    setDead,
    setSurvivors,
    survivors,
  });
  const {
    applyUserEconomyProgress,
    craftables,
    credits,
    devGrantItemId,
    devGrantItemOptions,
    devGrantQty,
    droneOffers,
    getQty,
    itemKeyById,
    itemMetaById,
    itemNameById,
    kiosks,
    loadMarket,
    loadTrades,
    patchServerCharacterState,
    pendingTranscendPick,
    publicItems,
    selectedChar,
    selectedCharId,
    setCredits,
    setDroneOffers,
    setKiosks,
    setMarketMessage,
    setMyTradeOffers,
    setPendingTranscendPick,
    setPublicItems,
    setPublicPerks,
    setSelectedCharId,
    setShowMarketPanel,
    setTradeDraft,
    setTradeOffers,
    setViewerLp,
    setViewerPerks,
    showMarketPanel,
    syncMyState,
    tradeDraft,
  } = marketState;
  const devRunGuard = useSimulationDevRunGuard({
    addLog,
    setShowMarketPanel,
    showMarketPanel,
  });
  const {
    devRunTainted,
    devRunTaintedRef,
    markDevRunTainted,
  } = devRunGuard;
  const mapState = useSimulationMapState({
    selectedCharId,
    survivors,
    spawnState,
    setSpawnState,
  });
  const {
    activeMap,
    activeMapId,
    activeMapIdRef,
    activeMapName,
    activeMapRef,
    applyActiveMapId,
    baseZoneGraph,
    getZoneName,
    hyperloopPadName,
    hyperloopPadZoneId,
    isHyperloopTransit,
    maps,
    mapsRef,
    setMaps,
    zoneGraph,
    zoneNameById,
    zones,
  } = mapState;

  // Selection (including fallback after a death) is view state, not travel.
  // The picker and minimap display it; only the action runtime records moves.
  const hyperloopCharId = getPreferredHyperloopCharId(selectedCharId, survivors);
  const forbiddenCacheRef = useRef({});
  // ✅ UI용 logs는 "현재 페이즈"만 보여주고, 전체 기록은 따로 누적합니다.

  // ▶️ 오토 플레이(페이즈 자동 진행)
  // - "틱 기반"은 페이즈 내부를 초 단위로 계산하는 엔진이고,
  // - 오토 플레이는 "다음 페이즈" 버튼을 일정 간격으로 자동 눌러주는 UX입니다.
  const {
    autoPlay,
    autoSpeed,
    autoSpeedRef,
    isAdvancing,
    isAdvancingRef,
    isRefreshingMapsRef,
    normalizeAutoSpeed,
    proceedPhaseGuardedRef,
    setAutoPlay,
    setIsAdvancing,
    setIsRefreshingMapSettings,
    showMapRefreshToast,
  } = flowState;

    // ✅ 헤더에서 1~2초 보이는 가벼운 토스트(연타/중복 호출 대응)
  // ✅ 관전자 모드 기본: 상점/조합/교환 UI는 숨김(테스트용 토글)

  // 🎲 경기 계산 전용 난수 (화면 처리와 분리)
  const runSeedState = useSimulationRunSeed(
    sourceRecord?.input?.runSeed ?? (evaluationMode ? evaluationSeed : undefined)
  );
  const {
    runRandomRef,
    runSeed,
  } = runSeedState;

  const participantPresetState = useSimulationParticipantPresets({
    transient: Boolean(sourceRecord || evaluationMode),
    activeMap,
    candidateSurvivors,
    publicItems,
    replayMode,
    isRunLocked: () => runLockedRef.current || isAdvancingRef.current || Boolean(mapPreparationRef.current),
    day,
    isAdvancing,
    isGameOver,
    matchSec,
    settings,
    survivors,
    actions: {
      setAssistCounts,
      setDead,
      setKillCounts,
      setMarketMessage,
      setSelectedCharId,
      setCandidateSurvivors,
      setSurvivors,
      setWinnerPredictionId,
    },
  });
  const {
    setParticipantPresetName,
    setParticipantPresets,
    setSelectedParticipantPresetId,
  } = participantPresetState;

  sponsorRunContextRef.current = {
    activeMap: activeMapRef.current || activeMap,
    activeMapId,
    assistCounts,
    dead,
    droneOffers,
    killCounts,
    kiosks,
    publicItems,
    runSeed,
    settings,
    spawnState,
    survivors,
  };

  // ✅ (팝업/데스크톱) 시뮬레이션 창: 로그 출력 길이에 맞춰 높이를 유동 조정
      // 일반 브라우저 탭에서는 resizeTo가 기대대로 동작하지 않으므로, 팝업/데스크톱만 적용
  function exportBattleLog(format = 'md') {
    const result = exportBattleLogFromLogs(format);
    if (result?.status === 'empty') {
      addLog('⚠️ 저장할 전투 로그가 없습니다. 게임을 시작한 뒤 다시 시도해주세요.', 'system');
      return;
    }
    addLog(result?.ok ? `💾 전투 로그 저장: ${result.filename}` : '⚠️ 전투 로그 저장 실패', result?.ok ? 'system' : 'death');
  }

  useSimulationRuntimeGuards({
    addLogRef,
    setAutoPlay,
    isAdvancingRef,
    setIsAdvancing,
  });

  // 🧾 구조적 이벤트 로그(재현/디버깅용)
  // - 문자열 로그는 사람용, runEvents는 "룰/상태"를 요약/집계하기 위한 데이터용
  function emitRunEvent(kind, payload = {}, at = null) {
    return emitRunEventFromLogs(kind, payload, at);
  }

  const {
    applyErTraitAfterBattle,
    applyErWeaponSkillAfterCombat,
    applyLootCraftResult,
    emitConsumableRunEvent,
    emitCraftRunEvent,
    emitEffectRunEvents,
    emitItemGainIfAny,
    emitObjectiveRunEvent,
    emitQueueRunEvent,
    grantMasteries,
    grantMastery,
    grantPvpDamageMastery,
    grantPvpKillMastery,
  } = useSimulationEventActions({
    addLog,
    emitRunEvent,
  });

  const {
    devForceUseConsumable,
    resolvePendingTranscendPick,
    setEquipForSurvivor,
  } = useSimulationDevToolActions({
    state: {
      day,
      isAdvancing,
      isGameOver,
      matchSec,
      pendingTranscendPick,
      phase,
      publicItems,
      settings,
      showMarketPanel,
      survivors,
    },
    actions: {
      addLog,
      emitConsumableRunEvent,
      emitEffectRunEvents,
      emitItemGainIfAny,
      markDevRunTainted,
      setPendingTranscendPick,
      setSurvivors,
    },
  });
  const {
    doHyperloopJump,
    getForbiddenAddedZoneIdsForPhase,
    getForbiddenZoneIdsForPhase,
    removeLocalMap,
    refreshMapSettingsFromServer,
    saveLocalMap,
    selectLocalMap,
  } = useSimulationMapActions({
    refs: {
      activeMapIdRef,
      activeMapRef,
      forbiddenCacheRef,
      isRefreshingMapsRef,
      isAdvancingRef,
      mapPreparationRef,
      runLockedRef,
      mapsRef,
    },
    state: {
      activeMapId,
      activeMapName,
      candidateSurvivors,
      day,
      hyperloopPadName,
      hyperloopPadZoneId,
      isAdvancing,
      isGameOver,
      loading,
      maps,
      matchPhase: phase,
      replayMode,
      evaluationMode,
      publicItems,
      settings,
      survivors,
      zones,
    },
    actions: {
      addLog,
      applyActiveMapId,
      emitRunEvent,
      onLocalRulesChanged: syncLocalRulesetSnapshot,
      setMapPreparation,
      setCandidateSurvivors,
      setIsRefreshingMapSettings,
      setMaps,
      setSurvivors,
      showMapRefreshToast,
    },
  });
  useSimulationInitialData({
    replayRecord: sourceRecord,
    editableCopy: draftMode,
    forceGuest: evaluationMode,
    isolatedEvaluation: evaluationMode && !sourceRecord,
    evaluationSeed,
    refs: { activeMapRef, mapsRef, runLockedRef },
    helpers: {
      addLog,
      applyActiveMapId,
      getDefaultSimulationSettings,
    },
    actions: {
      setAssistCounts,
      setCandidateSurvivors,
      setCredits,
      setDroneOffers,
      setGameEndReason,
      setIsGameOver,
      setKiosks,
      setKillCounts,
      setLoading,
      setMaps,
      setMarketMessage,
      setMatchSec,
      setMyTradeOffers,
      setParticipantPresetName,
      setParticipantPresets,
      setPrevPhaseLogs,
      setPublicItems,
      setPublicPerks,
      setResultSummary,
      setSelectedParticipantPresetId,
      setSettings,
      setShowResultModal,
      setSurvivors,
      setTradeOffers,
      setViewerLp,
      setViewerPerks,
      setWinner,
      setSimulationFrame,
    },
  });

  const {
    proceedPhaseGuarded,
    startBlocked,
    startBlockedText,
  } = useSimulationPhaseController({
    refs: {
      activeMapIdRef,
      activeMapRef,
      autoSpeedRef,
      devRunTaintedRef,
      fullLogEntriesRef,
      fullLogsRef,
      fullRunEventsRef,
      runInputRef,
      isAdvancingRef,
      mapPreparationRef,
      isFinishingRef,
      proceedPhaseGuardedRef,
      runRandomRef,
      startStarterLoadoutAppliedRef,
      suddenDeathActiveRef,
      suddenDeathEndAtSecRef,
      suddenDeathForbiddenAnnouncedRef,
    },
    state: {
      activeMap,
      activeMapId,
      assistCounts,
      autoPlay,
      autoSpeed,
      craftables,
      day,
      dead,
      devRunTainted,
      evaluationMode,
      droneOffers,
      isAdvancing,
      isGameOver,
      itemKeyById,
      itemMetaById,
      itemNameById,
      kiosks,
      killCounts,
      loading,
      matchSec,
      pendingTranscendPick,
      phase,
      publicItems,
      replayMode,
      runEvents,
      runSeed,
      selectedCharId,
      settings,
      showMarketPanel,
      spawnState,
      survivors,
      winnerPredictionId,
      zoneGraph,
      zones,
    },
    helpers: {
      getForbiddenAddedZoneIdsForPhase,
      getForbiddenZoneIdsForPhase,
      getZoneName,
      isHyperloopTransit,
    },
    actions: {
      addLog,
      prepareRun: async (state) => {
        if (replayMode || evaluationMode && !draftMode || runInputRef.current || Number(state.day || 0) !== 0) {
          return prepareRun(state);
        }
        if (sponsorCaptureInFlightRef.current) return { blocked: true };
        const requestToken = {};
        sponsorCaptureInFlightRef.current = requestToken;
        // The start guard refreshes this map ref before React publishes maps.
        // Capture that authoritative map on both sides of the async boundary.
        const capturedContext = captureSponsorRunContext(sponsorRunContextRef.current, activeMapRef.current || state.activeMap);
        const selectedTeamId = sponsorTeamIdRef.current;
        const withoutPerks = sponsorPerksWithoutPerksRef.current;
        const authSession = withoutPerks ? null : captureAuthSession();
        try {
          let equippedCodes;
          try {
            equippedCodes = await gameplayPerks.captureForNewRun({ withoutPerks });
          } catch (error) {
            throw Object.assign(error instanceof Error ? error : new Error('계정 특전 정보를 확인하지 못했습니다.'), {
              code: 'SPONSOR_PERK_CAPTURE_FAILED',
            });
          }
          const liveContext = captureSponsorRunContext(sponsorRunContextRef.current, activeMapRef.current);
          const contextChanged = Object.keys(capturedContext).some((key) => capturedContext[key] !== liveContext[key])
            || selectedTeamId !== sponsorTeamIdRef.current
            || withoutPerks !== sponsorPerksWithoutPerksRef.current;
          if (contextChanged || authSession && !isCurrentAuthSession(authSession)) {
            throw Object.assign(new Error('경기 조건이나 계정이 바뀌었습니다.'), { code: 'SPONSOR_RUN_CONTEXT_CHANGED' });
          }
          const snapshot = createSponsorPerkSnapshot({
            codes: equippedCodes,
            sponsorTeamId: selectedTeamId,
            survivors: state.survivors,
          });
          return prepareRun({
            ...state,
            sponsorPerkSnapshot: snapshot,
            survivors: applySponsorPerksToRoster(state.survivors, snapshot),
          });
        } catch (error) {
          if (!runInputRef.current) runLockedRef.current = false;
          setRunEvents([]);
          const message = error?.code === 'SPONSOR_RUN_CONTEXT_CHANGED'
            ? '경기 조건 또는 계정 특전이 준비 중 변경되었습니다. 설정을 확인하고 다시 시작해주세요.'
            : error?.code === 'SPONSOR_PERK_CAPTURE_FAILED'
              ? '계정 특전 확인에 실패했습니다. 특전 없이 시작을 선택하거나 다시 불러온 뒤 시작해주세요.'
              : '경기 시작 조건을 준비하지 못했습니다. 새로고침 후 다시 시작해주세요.';
          setMarketMessage(message);
          addLog(`⚠️ ${message}`, 'system');
          return { blocked: true };
        } finally {
          if (sponsorCaptureInFlightRef.current === requestToken) sponsorCaptureInFlightRef.current = null;
        }
      },
      completeReplay,
      lockRunInputs: () => { runLockedRef.current = true; },
      applyRunInput: (prepared) => {
        setSettings(prepared.settings);
        setPublicItems(prepared.publicItems);
        setKiosks(prepared.kiosks);
        setDroneOffers(prepared.droneOffers);
        const fixedMaps = mapsRef.current.map((map) => String(map._id) === prepared.activeMapId ? prepared.activeMap : map);
        mapsRef.current = fixedMaps;
        activeMapRef.current = prepared.activeMap;
        setMaps(fixedMaps);
      },
      applyErTraitAfterBattle,
      applyErWeaponSkillAfterCombat,
      applyLootCraftResult,
      applyUserEconomyProgress,
      emitConsumableRunEvent,
      emitCraftRunEvent,
      emitEffectRunEvents,
      emitItemGainIfAny,
      emitObjectiveRunEvent,
      emitQueueRunEvent,
      emitRunEvent,
      grantMasteries,
      grantMastery,
      grantPvpDamageMastery,
      grantPvpKillMastery,
      normalizeAutoSpeed,
      persistSimEquipmentsFromChars,
      refreshMapSettingsFromServer,
      resetPhaseLogs,
      setSimulationFrame: (frame) => {
        lastFrameRef.current = frame;
        simulationLogs.flushFrameJournal();
        setSimulationFrame(frame);
      },
      setAssistCounts,
      setAutoPlay,
      setCredits,
      setDay,
      setDead,
      setForbiddenAddedNow,
      setIsAdvancing,
      setIsGameOver,
      setKillCounts,
      setMatchSec,
      setPendingTranscendPick,
      setPhase,
      setResultSummary,
      setRunEvents,
      setShowResultModal,
      setSpawnState,
      setSurvivors,
      setWinner,
    },
  });

  const {
    acceptTradeOffer,
    cancelTradeOffer,
    createTradeOffer,
    devGrantItemToSelected,
    doCraft,
    doDroneBuy,
    doKioskTransaction,
    doPerkPurchase,
  } = useSimulationMarketActions({
    state: {
      day,
      devGrantItemId,
      devGrantItemOptions,
      devGrantQty,
      isAdvancing,
      isGameOver,
      itemMetaById,
      matchSec,
      phase,
      selectedChar,
      selectedCharId,
      settings,
      showMarketPanel,
      tradeDraft,
    },
    actions: {
      addLog,
      applyUserEconomyProgress,
      emitItemGainIfAny,
      getQty,
      loadMarket,
      loadTrades,
      markDevRunTainted,
      patchServerCharacterState,
      setMarketMessage,
      setSurvivors,
      setTradeDraft,
      syncMyState,
    },
  });

  // 탭 전환 시 필요한 데이터 갱신
  // activeMap 로딩이 순간적으로 비는 경우(=맵 미지정/리프레시 타이밍)에도
  // 금지구역 로직이 동작하도록 zones 기반 fallback을 둡니다.
  const activeMapEff = getActiveMapForForbiddenZones(activeMap, activeMapId, zones);
  const frameForbidden = String(frameMapId || '') === String(activeMapEff?._id || '') ? forbiddenZoneIds : null;
  const forbiddenNow = Array.isArray(frameForbidden)
    ? new Set(frameForbidden)
    : activeMapEff ? new Set(getForbiddenZoneIdsForPhase(activeMapEff, day, phase)) : new Set();


  // 🧾 런 요약: 획득 경로(아이템만 집계, 크레딧 제외)
  const derivedData = useSimulationDerivedData({
    activeMap,
    assistCounts,
    baseZoneGraph,
    day,
    dead,
    forbiddenNow,
    getZoneName,
    itemMetaById,
    itemNameById,
    killCounts,
    phase,
    runEvents,
    settings,
    showMarketPanel,
    showResultModal,
    survivors,
    uiModal,
    zoneNameById,
    zones,
  });

  if (!hasHydrated) {
    return { hasHydrated, pageViewProps: null };
  }

  const pageViewProps = buildSimulationPageViewProps({
    constants: {
      devEventPreviewLimit: DEV_EVENT_PREVIEW_LIMIT,
      marketCardRenderLimit: MARKET_CARD_RENDER_LIMIT,
    },
    state: {
      actorAvatarByName,
      assistCounts,
      candidateSurvivors,
      day,
      dead,
      forbiddenAddedNow,
      forbiddenNow,
      gameEndReason,
      isAdvancing: isAdvancing || Boolean(mapPreparation),
      mapPreparation,
      isGameOver,
      killCounts,
      loading,
      matchSec,
      phase,
      resultSummary,
      settings,
      showResultModal,
      survivors,
      winner,
      winnerPredictionId,
      zones,
    },
    helpers: {
      addLog,
      exportBattleLog,
      fireAndReport,
      getTeamStateForActor,
      getZoneName,
      setShowResultModal,
      setWinnerPredictionId,
    },
    logs: simulationLogs,
    settingsControls,
    uiModalState,
    marketState,
    devRunGuard,
    mapState,
    flowState,
    runSeedState,
    participantPresetState,
    phaseController: {
      proceedPhaseGuarded,
      startBlocked,
      startBlockedText,
    },
    devToolActions: {
      devForceUseConsumable,
      resolvePendingTranscendPick,
      setEquipForSurvivor,
    },
    mapActions: {
      doHyperloopJump,
      guestMode,
      removeLocalMap,
      refreshMapSettingsFromServer,
      saveLocalMap,
      selectLocalMap,
      onLocalRulesChanged: syncLocalRulesetSnapshot,
    },
    marketActions: {
      acceptTradeOffer,
      cancelTradeOffer,
      createTradeOffer,
      devGrantItemToSelected,
      doCraft,
      doDroneBuy,
      doKioskTransaction,
      doPerkPurchase,
    },
    derivedData,
  });

  pageViewProps.replayMode = replayMode;
  pageViewProps.gameplayPerks = gameplayPerks;
  pageViewProps.sponsorTeamId = sponsorTeamId;
  pageViewProps.setSponsorTeamId = setSponsorTeamId;
  pageViewProps.sponsorPerksWithoutPerks = sponsorPerksWithoutPerks;
  pageViewProps.setSponsorPerksWithoutPerks = setSponsorPerksWithoutPerks;
  pageViewProps.replaySourceId = replayMode ? sourceRecord?.id ?? null : null;
  pageViewProps.setAutoPlay = (next) => { if (!mapPreparationRef.current) setAutoPlay(next); };
  pageViewProps.draftMode = draftMode;
  pageViewProps.evaluationMode = evaluationMode;
  pageViewProps.evaluationCode = evaluationCode;
  pageViewProps.evaluationSeed = evaluationSeed;
  pageViewProps.currentReplayRecord = replay.savedRecordRef.current;
  pageViewProps.completedEvents = isGameOver ? fullRunEventsRef.current : null;
  pageViewProps.replayStatus = replay.replayStatus;
  pageViewProps.onReplay = onReplay;
  pageViewProps.onVariant = onVariant;
  pageViewProps.onReplayCurrent = () => {
    if (!isAdvancingRef.current && replay.savedRecordRef.current) onReplay?.(replay.savedRecordRef.current);
  };
  pageViewProps.onRetryReplaySave = () => { if (!isAdvancingRef.current) retrySaveReplay(); };
  pageViewProps.onVariantCurrent = () => {
    if (!isAdvancingRef.current && replay.savedRecordRef.current) onVariant?.(replay.savedRecordRef.current);
  };
  pageViewProps.canReplayCurrent = Boolean(replay.savedRecordRef.current) && !isAdvancing;
  pageViewProps.canVariantCurrent = Boolean(replay.savedRecordRef.current) && !isAdvancing;
  const lockedMapAction = () => addLog('경기가 시작되면 지도 조건을 유지합니다. 새 경기에서 변경할 수 있습니다.', 'system');
  if (day > 0) {
    pageViewProps.refreshMapSettingsFromServer = lockedMapAction;
    pageViewProps.doHyperloopJump = lockedMapAction;
  }
  if (replayMode) {
    const replayLocked = () => addLog('동일 재경기는 저장된 시작 조건을 사용합니다.', 'system');
    for (const key of ['onToggleDevTools', 'refreshMapSettingsFromServer', 'doHyperloopJump',
      'handleCharacterSkillsToggle', 'handleMatchModeChange', 'applyCustomParticipantRoster',
      'applyParticipantPresetToCurrent', 'setRunSeed']) pageViewProps[key] = replayLocked;
  }
  if (evaluationMode && !draftMode) {
    const evaluationLocked = () => addLog('평가 기준 경기의 시작 조건은 고정되어 있습니다. 조건 변경은 완주 뒤 “조건 복사·변경”에서 진행하세요.', 'system');
    for (const key of ['onToggleDevTools', 'refreshMapSettingsFromServer', 'doHyperloopJump',
      'handleCharacterSkillsToggle', 'handleMatchModeChange', 'applyCustomParticipantRoster',
      'applyParticipantPresetToCurrent', 'setRunSeed', 'saveLocalMap', 'removeLocalMap',
      'onLocalRulesChanged']) pageViewProps[key] = evaluationLocked;
  }
  return { hasHydrated, pageViewProps };
}
