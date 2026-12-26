import {
  getSimulationStartGate,
  runGuardedPhaseAdvance,
} from './phaseControllerGuards';
import { finishSimulationGame } from './finishGameRuntime';
import { useSimulationPhaseExecutor } from './useSimulationPhaseExecutor.js';
import { useSimulationPhaseSideEffects } from './useSimulationPhaseSideEffects';
import { SIMULATION_FRAME_FIELDS } from './simulationFrameRuntime';

export function useSimulationPhaseController({
  actions = {},
  helpers = {},
  refs = {},
  state = {},
} = {}) {
  const executePhase = useSimulationPhaseExecutor({ autoSpeed: state.autoSpeed });
  const {
    autoSpeedRef,
    devRunTaintedRef,
    fullLogsRef,
    fullRunEventsRef,
    isAdvancingRef,
    isFinishingRef,
    proceedPhaseGuardedRef,
  } = refs;
  const {
    assistCounts,
    autoPlay,
    autoSpeed,
    day,
    dead,
    devRunTainted,
    isAdvancing,
    isGameOver,
    killCounts,
    loading,
    matchSec,
    pendingTranscendPick,
    phase,
    runEvents,
    runSeed,
    settings,
    showMarketPanel,
    survivors,
    winnerPredictionId,
  } = state;
  const {
    addLog,
    normalizeAutoSpeed,
    refreshMapSettingsFromServer,
    setAutoPlay,
    setCredits,
    setIsAdvancing,
    setIsGameOver,
    setResultSummary,
    setRunEvents,
    setShowResultModal,
    setWinner,
  } = actions;

  const {
    startBlocked,
    startBlockedText,
  } = getSimulationStartGate({ day, settings, survivors });

  function finishGame(finalSurvivors, latestKillCounts, latestAssistCounts, options = {}) {
    const originatingInput = refs.runInputRef?.current;
    const originatingEvents = fullRunEventsRef?.current;
    const isCurrentRun = () => (!refs.runInputRef || refs.runInputRef.current === originatingInput)
      && (!fullRunEventsRef || fullRunEventsRef.current === originatingEvents);
    let resolveReady;
    let rejectReady;
    const resultReady = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
    const persistence = finishSimulationGame({
      finalSurvivors,
      latestAssistCounts,
      latestKillCounts,
      options,
      refs: {
        fullLogsRef,
        isFinishingRef,
      },
      state: {
        assistCounts,
        day,
        dead,
        devRunTainted: Boolean(devRunTainted || devRunTaintedRef?.current),
        killCounts,
        matchSec,
        runEvents: fullRunEventsRef?.current || runEvents,
        runSeed,
        settings: refs.runInputRef?.current?.settings || settings,
        runInput: originatingInput,
        replayMode: state.replayMode,
        evaluationMode: state.evaluationMode,
        winnerPredictionId,
      },
      actions: {
        addLog,
        isCurrentRun,
        onResultReady: resolveReady,
        setAutoPlay,
        setCredits,
        setIsGameOver,
        setResultSummary,
        setShowResultModal,
        setWinner,
        completeReplay: () => actions.completeReplay?.({
          events: fullRunEventsRef?.current || runEvents,
          random: refs.runRandomRef?.current?.getState(), ending: options.ending,
          tainted: Boolean(devRunTainted || devRunTaintedRef?.current),
        }),
      },
    });
    // Local result/replay capture releases phase controls independently of the
    // account request. Observe both early failures and late persistence errors.
    Promise.resolve(persistence).then(resolveReady, rejectReady);
    return resultReady;
  }

  async function proceedPhase() {
    const prepared = await actions.prepareRun?.({ ...state, activeMap: refs.activeMapRef?.current || state.activeMap });
    if (prepared?.blocked === true) return { blocked: true };
    if (prepared && day === 0) actions.applyRunInput?.(prepared.state);
    const engineState = prepared ? { ...state, ...prepared.state } : state;
    if (prepared && day > 0) {
      for (const key of SIMULATION_FRAME_FIELDS) if (key in state) engineState[key] = state[key];
    }
    return executePhase({
      refs: prepared ? { ...refs, activeMapRef: { current: prepared.state.activeMap }, activeMapIdRef: { current: prepared.state.activeMapId } } : refs,
      state: engineState,
      helpers: prepared?.helpers || helpers,
      actions: {
        ...actions,
        finishGame,
      },
    });
  }

  async function proceedPhaseGuarded() {
    if (executePhase.isRunFailed(refs.runInputRef?.current)) {
      setAutoPlay?.(false);
      return;
    }
    return runGuardedPhaseAdvance({
      refs: {
        isAdvancingRef,
        mapPreparationRef: refs.mapPreparationRef,
      },
      state: {
        day,
        isGameOver,
        loading,
        matchSec,
        pendingTranscendPick,
        phase,
        runSeed,
        settings,
        showMarketPanel,
        survivors,
      },
      actions: {
        addLog,
        refreshMapSettingsFromServer: state.replayMode ? undefined : refreshMapSettingsFromServer,
        lockRunInputs: actions.lockRunInputs,
        setIsAdvancing,
        setRunEvents,
      },
      proceedPhase,
    });
  }

  useSimulationPhaseSideEffects({
    refs: {
      autoSpeedRef,
      proceedPhaseGuardedRef,
    },
    state: {
      assistCounts,
      autoPlay,
      autoSpeed,
      day,
      isAdvancing,
      isGameOver,
      killCounts,
      loading,
      matchSec,
      pendingTranscendPick,
      phase,
      settings,
      showMarketPanel,
      survivors,
    },
    actions: {
      normalizeAutoSpeed,
    },
    startBlocked,
    proceedPhaseGuarded,
  });

  return {
    proceedPhase,
    proceedPhaseGuarded,
    startBlocked,
    startBlockedText,
  };
}
