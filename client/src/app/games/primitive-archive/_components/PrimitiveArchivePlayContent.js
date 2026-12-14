'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useToast } from '../../../../components/ToastProvider';
import { useAuthToken, useAuthUser, useHydrated } from '../../../../utils/client-auth';
import { captureAuthSession, isCurrentAuthSession } from '../../../../utils/api';
import useGameplayPerks from '../../../../hooks/useGameplayPerks';
import GameAdvisorPanel from '../../_components/GameAdvisorPanel';
import { useGameBgm } from '../../_components/GameBgmProvider';
import GamePlayShell from '../../_components/GamePlayShell';
import useGameSfx from '../../_lib/useGameSfx';
import {
  GameControlButton,
} from '../../_components/GamePlayPrimitives';
import {
  EQUIPMENT_SLOT_LABELS,
  ITEMS,
  STUDENTS,
  ZONES,
  actionChance,
  actionForecastRows,
  ancestralRiteAction,
  adjustTribeJobAction,
  averageBodyTemp,
  averageParty,
  assignMonumentLegacyAction,
  archiveCompletionReportForState,
  createArchiveOverview,
  autoEquipAction,
  buyPerkAction,
  canSelectActionZone,
  campActionRows,
  campFacilityRows,
  civicRows,
  civicsInspirationRows,
  civicsPlannerRows,
  civilizationMilestoneRows,
  clearAllEquipmentAction,
  changeTribeWorkPolicyAction,
  configureAnnualOutpostAction,
  configureAnnualTradeRouteAction,
  configureTribeProcessAction,
  configureTribeEducationAction,
  tribeEducationSummary,
  createNewState,
  difficultyRows,
  developerToolsSummary,
  directionParticle,
  equipmentChoicesForSlot,
  equipmentInventoryRows,
  equipmentRows,
  getActor,
  getPartyCap,
  getRunProgressReport,
  hasLivingPartyMember,
  itemName,
  logCapacity,
  lineageSummary,
  monumentLegacySummary,
  nightSurvivalRows,
  objectParticle,
  partyInsulation,
  perkRows,
  projectActionEstimate,
  projectRows,
  projectTraditionSummary,
  processingTraditionSummary,
  educationTraditionSummary,
  prepareSuccessorAction,
  recipeRows,
  recruitPartyMemberAction,
  recruitablePartyRows,
  resetDeveloperToolsAction,
  retireFounderAction,
  settlementOperationsSummary,
  researchInspirationRows,
  researchPlannerRows,
  regionalActionChance,
  rivalTribeRows,
  safeGatherActionRows,
  runCampAction,
  runCivicAction,
  runCraftAction,
  runDiplomacyAction,
  runAutoDayAction,
  runSettlementDayAction,
  startAnnualSettlementAction,
  runSettlementYearAction,
  runSettlementYearsAction,
  ANNUAL_OPERATION_LIMIT,
  annualGrainTradeComparison,
  annualHarvestResponseComparison,
  annualOutpostSummary,
  annualSettlementSummary,
  annualTradeRouteSummary,
  annualProjectTradeComparison,
  annualWorkPolicyComparison,
  setAnnualHarvestTradePauseAction,
  settlementDayStatus,
  runEatAction,
  runGatherAction,
  runHuntAction,
  runSpecializedAction,
  runUtilityAction,
  runProjectAction,
  reserveProjectTraditionAction,
  reserveProcessingTraditionAction,
  reserveEducationTraditionAction,
  cancelEducationTraditionAction,
  runEventChainAction,
  runMonumentResearchAction,
  runRecoveryChoiceAction,
  runResearchAction,
  runRestAction,
  runSafeGatherAction,
  selectProjectAction,
  selectCivicAction,
  selectRegionAction,
  selectTechAction,
  survivalSupplySummary,
  setEquipmentSlotAction,
  specializedActionRows,
  utilityActionRows,
  updateDeveloperToolsAction,
  subjectParticle,
  techRows,
  totalCarryWeight,
  topicParticle,
  explorationSummary,
  tribeSummary,
  workerAllocationComparison,
  transferTribeWorkerAction,
} from '../_lib/primitiveArchiveEngine';
import { isValidTribeProcessingPlan } from '../_lib/primitiveArchiveProcessing';
import PrimitiveArchiveEraDefs from './PrimitiveArchiveEraDefs';
import PrimitiveArchiveFeatureTabs from './PrimitiveArchiveFeatureTabs';
import PrimitiveArchiveMonumentControl from './PrimitiveArchiveMonumentControl';
import PrimitiveArchiveTradeRoute from './PrimitiveArchiveTradeRoute';
import PrimitiveArchiveWorkerComparison from './PrimitiveArchiveWorkerComparison';
import PrimitiveArchiveWorkPolicyComparison from './PrimitiveArchiveWorkPolicyComparison';
import PrimitiveArchiveAutoDayGoalPanel from './PrimitiveArchiveAutoDayGoalPanel';
import { AUTO_DAY_GOALS, normalizeAutoDayGoal } from '../_lib/primitiveArchiveAutoDayGoals';
import { autoDayExecutionReport } from '../_lib/primitiveArchiveAutoDayReport';
import PrimitiveArchiveFocusPanel from './PrimitiveArchiveFocusPanel';
import PrimitiveArchiveInventoryBar from './PrimitiveArchiveInventoryBar';
import PrimitiveArchiveShopPerks from './PrimitiveArchiveShopPerks';
import { initialArchiveShopPerks, prepareArchiveShopRun } from '../_lib/primitiveArchiveShopPerks';
import { primitiveArchiveEraTheme } from '../_lib/primitiveArchiveEraTheme';
import { founderHistoryRows } from '../_lib/primitiveArchiveFounders';
import { ancestralFaithRows, ancestralFaithSummary } from '../_lib/primitiveArchiveAncestralFaith';
import { LINEAGE_RULES } from '../_lib/primitiveArchiveLineage';
import { annualPersonSummary } from '../_lib/primitiveArchiveCalendar';
import { primitiveArchiveSuccessionGuidance } from '../_lib/primitiveArchiveSuccessionGuidance';
import { campRequirementGuide } from '../_lib/primitiveArchiveCampRequirementGuide';
import { productionRequirementGuide } from '../_lib/primitiveArchiveProductionRequirementGuide';
import '../../../../styles/PrimitiveArchiveWorkspace.css';
import '../../../../styles/PrimitiveArchiveEras.css';
import '../../../../styles/PrimitiveArchiveFounders.css';
import '../../../../styles/PrimitiveArchiveOperations.css';
import '../../../../styles/PrimitiveArchiveWorkPolicy.css';
import '../../../../styles/PrimitiveArchiveRequirementGuide.css';
import { primitiveArchiveFocusPlan } from '../_lib/primitiveArchiveFocus';
import { primitiveArchiveCompletionGuide } from '../_lib/primitiveArchiveCompletionGuide';
import usePrimitiveArchivePersistence from '../_hooks/usePrimitiveArchivePersistence';
import usePrimitiveArchiveCheckpoint from '../_hooks/usePrimitiveArchiveCheckpoint';
import { requestArchiveCompletion } from '../_lib/primitiveArchiveCompletion';
import { primitiveArchiveCoachMessage } from '../_lib/primitiveArchiveCoach';
import {
  primitiveActionResultPresentation,
  primitiveActionResultText,
  primitiveMilestoneCue,
  primitiveMilestoneSnapshot,
  primitiveRestoredResultText,
  primitiveTextPresentation,
} from '../_lib/primitiveArchiveFeedback';
import {
  primitiveArchiveActionMusic,
  primitiveArchiveMilestoneMusic,
  resolvePrimitiveArchiveBgmScene,
} from '../_lib/primitiveArchiveSoundtrack';

import {
  PARTY_SORT_OPTIONS,
  actionLabel,
  buildResearchMap,
  chanceText,
  clampRatio,
  equipmentChoiceScore,
  equipmentSuccessText,
  roleActionForMember,
  vitalBadges,
} from '../_lib/primitiveArchivePageRuntime';

function createHydrationSafeState() {
  return createNewState({ rng: () => 0.5 });
}

const NO_ROWS = [];
const CHECKPOINT_PROBLEM_STATUSES = ['corrupt', 'conflict', 'unavailable', 'owner-unknown', 'invalid-state'];

function saveStateLabel(status) {
  if (status === 'ready') return { tone: 'ready', label: '기기에 저장됨' };
  if (status === 'missing') return { tone: 'ready', label: '자동 저장 준비' };
  if (status === 'loading') return { tone: 'pending', label: '기록 확인 중' };
  return { tone: 'error', label: '자동 저장 멈춤' };
}

export default function PrimitiveArchivePlayContent() {
  const token = useAuthToken();
  const user = useAuthUser();
  const hydrated = useHydrated();
  const { showToast } = useToast();
  const playGameSfx = useGameSfx({ theme: 'civilization' });
  const { setMusicScene } = useGameBgm();
  const [state, setState] = useState(createHydrationSafeState);
  const shopPerks = useGameplayPerks('primitive-archive');
  const [initialShopRunId, setInitialShopRunId] = useState(state.runId);
  const [shopStartBusy, setShopStartBusy] = useState(false);
  const [withoutShopPerks, setWithoutShopPerks] = useState(false);
  const shopStartRef = useRef(false);
  const [activeTabId, setActiveTabId] = useState('actions');
  const [requirementHelpRequest, setRequirementHelpRequest] = useState(null);
  const [guidanceFocus, setGuidanceFocus] = useState(null);
  const [annualBatchReport, setAnnualBatchReport] = useState(null);
  const [tradeComparisonChoice, setTradeComparisonChoice] = useState(null);
  const [outpostSiteChoice, setOutpostSiteChoice] = useState(null);
  const [harvestComparisonRequest, setHarvestComparisonRequest] = useState(null);
  const [actorId, setActorIdValue] = useState('shiroko');
  const actorSelectionRef = useRef('shiroko');
  const setActorId = useCallback((value) => {
    const nextId = typeof value === 'function' ? value(actorSelectionRef.current) : value;
    actorSelectionRef.current = nextId;
    setActorIdValue(nextId);
  }, []);
  const [zoneId, setZoneId] = useState('whisper-woods');
  const [recipeId, setRecipeId] = useState('twine');
  const [partySort, setPartySort] = useState('default');
  const [selectedRecruitId, setSelectedRecruitId] = useState('');
  const [newRunDifficulty, setNewRunDifficulty] = useState('normal');
  const [newRunFounderIds, setNewRunFounderIds] = useState(() => STUDENTS.slice(0, 3).map(member => member.id));
  const [researchPlannerOpen, setResearchPlannerOpen] = useState(false);
  const [workerChoice, setWorkerChoice] = useState({ fromJobId: 'unassigned', toJobId: '' });
  const [workerChoiceEpoch, setWorkerChoiceEpoch] = useState(0);
  const workerChoiceRef = useRef({ fromJobId: 'unassigned', toJobId: '', epoch: 0,
    runId: state.runId, mode: state.calendar?.mode === 'annual' ? 'annual' : 'daily',
    actorId, session: captureAuthSession() });
  const workerComparisonUiGuardRef = useRef(null);
  const resetWorkerComparison = useCallback((nextState, nextActorId) => {
    workerChoiceRef.current = { fromJobId: 'unassigned', toJobId: '',
      epoch: workerChoiceRef.current.epoch + 1, runId: nextState.runId,
      mode: nextState.calendar?.mode === 'annual' ? 'annual' : 'daily',
      actorId: nextActorId, session: captureAuthSession() };
    setWorkerChoice({ fromJobId: 'unassigned', toJobId: '' });
    setWorkerChoiceEpoch(workerChoiceRef.current.epoch);
  }, []);
  const [autoDayGoalId, setAutoDayGoalId] = useState('default');
  const [autoDayGoalEpoch, setAutoDayGoalEpoch] = useState(0);
  const [autoDayReport, setAutoDayReport] = useState(null);
  const autoDayGoalRef = useRef({ id: 'default', epoch: 0, runId: state.runId, session: captureAuthSession() });
  const resetAutoDayGoal = useCallback((runId) => {
    autoDayGoalRef.current = { id: 'default', epoch: autoDayGoalRef.current.epoch + 1,
      runId, session: captureAuthSession() };
    setAutoDayGoalEpoch(autoDayGoalRef.current.epoch);
    setAutoDayGoalId('default');
    setAutoDayReport(null);
  }, []);
  useEffect(() => {
    if (autoDayGoalRef.current.runId !== state.runId || !isCurrentAuthSession(autoDayGoalRef.current.session)) {
      resetAutoDayGoal(state.runId);
    }
  });
  const [actionResult, setActionResult] = useState('');
  const [actionFeedback, setActionFeedback] = useState({ key: 'idle', action: 'survival', label: '최근 생존 결과', outcome: 'ready', runId: state.runId, tone: 'ready' });
  const [arrivingEraId, setArrivingEraId] = useState('');
  const eraArrivalTimerRef = useRef(null);
  const stateRef = useRef(state);
  const actionVersionRef = useRef(0);
  const annualUiGuardRef = useRef(null);
  const feedbackRef = useRef(null);
  const musicSceneTimerRef = useRef(null);
  const replaceState = useCallback((nextValue) => {
    if (typeof nextValue !== 'function') {
      actionVersionRef.current += 1;
      stateRef.current = nextValue;
      feedbackRef.current = primitiveMilestoneSnapshot(nextValue);
      setState(nextValue);
      return;
    }
    setState((current) => {
      const nextState = nextValue(current);
      actionVersionRef.current += 1;
      stateRef.current = nextState;
      feedbackRef.current = primitiveMilestoneSnapshot(nextState);
      return nextState;
    });
  }, []);
  const handleRestoredRun = useCallback((nextState, details) => {
    resetWorkerComparison(nextState, nextState.party.find((member) => member.hp > 0)?.id || nextState.party[0]?.id || 'shiroko');
    resetAutoDayGoal(nextState.runId);
    setRequirementHelpRequest(null);
    setInitialShopRunId(details?.source === 'owner-reset' ? nextState.runId : null);
    setNewRunDifficulty(nextState.difficulty || 'normal');
    setActorId(nextState.party.find((member) => member.hp > 0)?.id || nextState.party[0]?.id || 'shiroko');
    setZoneId(nextState.exploration?.selectedRegionId || 'whisper-woods');
    setRecipeId('twine');
    setSelectedRecruitId('');
    setActiveTabId(nextState.calendar?.mode === 'annual' ? 'tribe' : 'actions');
    setActionResult(primitiveRestoredResultText(nextState));
    setActionFeedback({ key: 'idle', action: 'survival', label: '최근 생존 결과', outcome: 'ready', runId: nextState.runId, tone: 'ready' });
  }, [resetAutoDayGoal, resetWorkerComparison, setActorId]);
  const checkpoint = usePrimitiveArchiveCheckpoint({
    state,
    setState: replaceState,
    hydrated,
    user,
    token,
    onRestore: handleRestoredRun,
    latestStateRef: stateRef,
  });

  const actor = getActor(state, actorId);
  const rawLineage = useMemo(() => lineageSummary(state), [state]);
  const lineage = useMemo(() => state.calendar?.mode === 'annual'
    ? { ...rawLineage, rows: rawLineage.rows.map(row => ({ ...row, annual: annualPersonSummary(state, row.actorId) })) }
    : rawLineage, [state, rawLineage]);
  const successionGuidance = useMemo(() => primitiveArchiveSuccessionGuidance({ state, lineage }), [state, lineage]);
  const recipes = useMemo(() => recipeRows(state), [state]);
  const recipe = recipes.find((row) => row.id === recipeId) || recipes.find((row) => row.unlocked) || recipes[0];
  const hp = averageParty(state, 'hp');
  const hunger = averageParty(state, 'hunger');
  const stamina = averageParty(state, 'stamina');
  const bodyTemp = averageBodyTemp(state);
  const currentDifficulty = difficultyRows().find((row) => row.key === state.difficulty)
    || difficultyRows().find((row) => row.key === 'normal');
  const selectedDifficulty = difficultyRows().find((row) => row.key === newRunDifficulty)
    || difficultyRows().find((row) => row.key === 'normal');
  const overview = useMemo(() => createArchiveOverview(state), [state]);
  const { score, research, civics, victory: archiveVictory } = overview;
  const {
    busy,
    loadRun,
    message,
    recordRun,
    saveRun,
    setMessage,
  } = usePrimitiveArchivePersistence({
    latestStateRef: stateRef,
    replaceRun: checkpoint.replaceRun,
    setActionResult,
    setNewRunDifficulty,
    setState: replaceState,
    showToast,
    state,
    token,
  });
  const initialShopPending = initialShopRunId === state.runId;
  const shopControlsBusy = shopStartBusy || initialShopPending;
  annualUiGuardRef.current = { hydrated, busy: Boolean(busy), shopControlsBusy, checkpoint };
  const settleInitialShopPerks = (codes) => {
    const current = stateRef.current;
    if (current.runId !== initialShopRunId) return;
    replaceState(initialArchiveShopPerks(current, codes));
    setInitialShopRunId(null);
  };
  useEffect(() => {
    if (!hydrated || !checkpoint.ready || !checkpoint.exclusive || !initialShopPending) return;
    if (shopPerks.status !== 'guest' && shopPerks.status !== 'ready') return;
    replaceState((current) => current.runId === initialShopRunId
      ? initialArchiveShopPerks(current, shopPerks.equippedCodes) : current);
    setInitialShopRunId(null);
  }, [checkpoint.exclusive, checkpoint.ready, hydrated, initialShopPending, initialShopRunId, replaceState, shopPerks.equippedCodes, shopPerks.status]);
  const dead = state.ended || !hasLivingPartyMember(state);
  const annual = useMemo(() => ({ ...annualSettlementSummary(state), lineageMode: state.lineage?.mode }), [state]);
  const harvest = annual.plan?.harvest;
  const harvestComparisonOpen = Boolean(harvest?.canChooseTrade && harvestComparisonRequest?.runId === state.runId
    && harvestComparisonRequest?.year === harvest.year);
  const harvestComparison = useMemo(() => harvestComparisonOpen ? annualHarvestResponseComparison(state) : null,
    [harvestComparisonOpen, state]);
  const annualMode = annual.annualMode;
  workerComparisonUiGuardRef.current = { hydrated, busy: Boolean(busy), shopControlsBusy,
    checkpoint, activeTabId, actorId, annualMode };
  useEffect(() => {
    const scope = workerChoiceRef.current;
    if (scope.runId !== state.runId || scope.mode !== (annualMode ? 'annual' : 'daily')
      || scope.actorId !== actorId || !isCurrentAuthSession(scope.session)) {
      resetWorkerComparison(state, actorId);
    }
  });
  const canAct = checkpoint.ready && checkpoint.exclusive && !busy && !shopControlsBusy && !dead && state.ap > 0;
  const actorCanAct = canAct && Number(actor?.hp || 0) > 0;
  const exploration = useMemo(() => explorationSummary(state), [state]);
  const regions = exploration.rows;
  const zoneSelectionUnlocked = canSelectActionZone(state);
  const selectedRegion = exploration.selected;
  const activeRegionId = zoneSelectionUnlocked ? selectedRegion?.id || zoneId : zoneId;
  const zone = selectedRegion?.zone || ZONES[0];
  const gatherChance = useMemo(() => regionalActionChance(state, actorId, 'gather', activeRegionId), [state, actorId, activeRegionId]);
  const huntChance = useMemo(() => regionalActionChance(state, actorId, 'hunt', activeRegionId), [state, actorId, activeRegionId]);
  const safeGatherRows = useMemo(() => safeGatherActionRows(state, actorId), [actorId, state]);
  const craftChance = recipe?.unlocked ? actionChance(state, actorId, 'craft', recipe.baseChance - 0.18) : 0;
  const runProgressReport = useMemo(() => getRunProgressReport(state, actorId, overview), [actorId, state, overview]);
  const archiveReport = useMemo(() => archiveCompletionReportForState(state, overview), [state, overview]);
  // The advancement trees and planners are only shown on the growth screen and are
  // the most expensive rows to build, so other screens skip them.
  const growthOpen = activeTabId === 'growth';
  const techs = useMemo(() => (growthOpen ? techRows(state) : NO_ROWS), [growthOpen, state]);
  const civicAdvancements = useMemo(() => (growthOpen ? civicRows(state) : NO_ROWS), [growthOpen, state]);
  const inspirationRows = useMemo(() => (growthOpen ? researchInspirationRows(state) : NO_ROWS), [growthOpen, state]);
  const civicInspirationRows = useMemo(() => (growthOpen ? civicsInspirationRows(state) : NO_ROWS), [growthOpen, state]);
  const plannerRows = useMemo(() => (growthOpen ? researchPlannerRows(state, techs) : NO_ROWS), [growthOpen, state, techs]);
  const civicPlannerRows = useMemo(() => (growthOpen ? civicsPlannerRows(state, civicAdvancements) : NO_ROWS), [growthOpen, state, civicAdvancements]);
  const selectedPlanner = plannerRows.find((tech) => tech.id === state.research.selectedTechId) || plannerRows[0];
  const selectedCivicPlanner = civicPlannerRows.find((civic) => civic.id === state.civics.selectedCivicId) || civicPlannerRows[0];
  const priorityPlannerRows = plannerRows.filter((tech) => !tech.completed).slice(0, 6);
  const priorityCivicRows = civicPlannerRows.filter((civic) => !civic.completed).slice(0, 6);
  const researchMap = useMemo(() => buildResearchMap(techs), [techs]);
  const civicMap = useMemo(() => buildResearchMap(civicAdvancements), [civicAdvancements]);
  const campActions = useMemo(() => campActionRows(state), [state]);
  const campFacilities = useMemo(() => campFacilityRows(state), [state]);
  const completionHelpVersion = actionVersionRef.current;
  const completionHelpSession = captureAuthSession();
  const completionHelpBlocked = !hydrated || !checkpoint.ready || !checkpoint.exclusive
    || Boolean(busy) || shopControlsBusy || Boolean(shopStartRef.current);
  const openCompletionHelp = (request) => {
    const live = annualUiGuardRef.current;
    const current = stateRef.current;
    if (!request || typeof request !== 'object' || request.scope !== 'completion'
      || current !== state || current.runId !== state.runId || current.ended
      || actorSelectionRef.current !== actorId || actionVersionRef.current !== completionHelpVersion
      || !isCurrentAuthSession(completionHelpSession) || !live?.hydrated
      || !live.checkpoint.ready || !live.checkpoint.exclusive || !live.checkpoint.canMutate()
      || live.busy || live.shopControlsBusy || shopStartRef.current) return;
    // Navigation changes view state only; it never selects a paid world action.
    const candidates = completionGuide.candidates;
    const materials = candidates.flatMap(candidate => candidate.materials);
    const openCrafting = (recipeId, processingActionId) => {
      if (current.calendar?.mode === 'annual') {
        if (!processingActionId) {
          selectArchiveTab('tribe', { elementId: 'primitive-archive-workforce' });
          return;
        }
        selectArchiveTab('tribe', { elementId: 'primitive-archive-processing', processingActionId });
        return;
      }
      setRecipeId(recipeId);
      selectArchiveTab('actions', { elementId: 'primitive-archive-action-recipe' });
    };
    if (request.kind === 'target') {
      if (request.candidateKind === 'complete' && completionGuide.status === 'complete') {
        selectArchiveTab('run');
        return;
      }
      const candidate = candidates.find(row => row.kind === request.candidateKind && row.id === request.id);
      if (!candidate || !['camp', 'actions', 'growth', 'tribe'].includes(candidate.targetTab)) return;
      if (candidate.kind === 'book') openCrafting(candidate.recipeId, candidate.processingActionId);
      else if (candidate.kind === 'facility') selectArchiveTab('camp', { elementId: `primitive-archive-camp-action-${candidate.id}` });
      else selectArchiveTab(candidate.targetTab);
    } else if (request.kind === 'recipe') {
      const recipe = materials.flatMap(material => material.crafting).find(row => row.recipeId === request.recipeId);
      if (!recipe) return;
      openCrafting(recipe.recipeId, recipe.processingActionId);
    } else if (request.kind === 'research') {
      if (!candidates.some(candidate => candidate.helpRequests.some(row => row.kind === 'research'
        && row.technologyId === request.technologyId))) return;
      setRequirementHelpRequest({ kind: 'research', runId: current.runId, technologyId: request.technologyId });
      setActiveTabId('growth');
    } else if (request.kind === 'community') {
      if (current.calendar?.mode !== 'annual' || typeof request.actionId !== 'string' || !request.actionId) return;
      const material = materials.find(row => row.resourceId === request.resourceId
        && row.sources.some(source => source.kind === 'community' && source.actionId === request.actionId));
      if (!material) return;
      selectArchiveTab('tribe', { elementId: 'primitive-archive-workforce' });
    } else if (request.kind === 'map') {
      if (current.calendar?.mode === 'annual' || typeof request.regionId !== 'string' || !request.regionId) return;
      const material = materials.find(row => row.resourceId === request.resourceId
        && row.sources.some(source => source.regionId && source.regionId === request.regionId));
      if (!material) return;
      setRequirementHelpRequest({ kind: 'map', runId: current.runId, resourceId: material.resourceId,
        regionId: request.regionId, resourceName: material.name });
      setActiveTabId('map');
    }
  };
  const selectArchiveTab = (tabId, destination) => {
    if (destination && stateRef.current !== state) return;
    if (destination && state.ended && (destination.actorId || destination.technologyId || destination.processingActionId)) return;
    if (destination?.actorId) {
      if (!state.party.some(member => member.id === destination.actorId && member.hp > 0)) return;
      setActorId(destination.actorId);
    }
    if (destination?.technologyId) {
      setRequirementHelpRequest(previous => ({ kind: 'research', runId: state.runId,
        technologyId: destination.technologyId, revision: (previous?.revision || 0) + 1 }));
    } else if (destination?.processingActionId) {
      setRequirementHelpRequest({ kind: 'processing', runId: state.runId, actionId: destination.processingActionId });
    } else {
      setRequirementHelpRequest(null);
    }
    setActiveTabId(tabId);
    setGuidanceFocus(destination?.elementId ? { elementId: destination.elementId } : null);
  };
  const openRequirementHelp = (request) => {
    // Help navigates only. Do not reuse the paid/recorded region or research actions.
    const current = stateRef.current;
    if (!request || typeof request !== 'object' || current !== state || current.runId !== state.runId
      || actorSelectionRef.current !== actorId) return;
    // State identity makes the rendered summaries current. Rebuilding engine
    // summaries here would normalize a run and consume random weather draws.
    const liveRegions = regions;
    let guides;
    if (request.scope === undefined) {
      guides = [...campActions, ...campFacilities]
        .map((action) => campRequirementGuide({ action, regions: liveRegions }));
    } else {
      if (request.scope !== 'processing' && request.scope !== 'education') return;
      const displayedPlan = tribe[request.scope]?.plan;
      const livePlan = request.scope === 'processing'
        ? current.tribe?.processingPlan || { actionId: '', targetStock: 0 }
        : current.tribe?.educationPlan || { teachers: 0 };
      if (!displayedPlan || !livePlan || (request.scope === 'processing'
        ? displayedPlan.actionId !== livePlan.actionId || displayedPlan.targetStock !== livePlan.targetStock
        : displayedPlan.teachers !== livePlan.teachers)) return;
      const liveGuide = productionRequirementGuide({ processing: tribe.processing,
        education: tribe.education, regions: liveRegions })[request.scope];
      if (!liveGuide?.hasHelp) return;
      guides = [liveGuide];
    }
    const materials = [];
    const research = [];
    const collectMaterials = (rows = []) => rows.forEach((material) => {
      materials.push(material);
      (material.sources || []).forEach((source) => {
        research.push(...(source.research || []).filter((row) => !row.completed));
        collectMaterials(source.materialRows);
      });
    });
    guides.forEach((guide) => {
      research.push(...guide.research.filter((row) => !row.completed));
      collectMaterials(guide.materials);
    });
    if (request.kind === 'research') {
      const technology = research.find((row) => row.technologyId === request.technologyId);
      if (!technology) return;
      setRequirementHelpRequest({ kind: 'research', runId: state.runId, technologyId: technology.technologyId });
      setActiveTabId('growth');
    } else if (request.kind === 'map') {
      const material = materials
        .find((row) => row.resourceId === request.resourceId
          && row.sources.some((source) => source.regionId && source.regionId === request.regionId
            && (request.scope === undefined || (source.kind === request.sourceKind && source.actionId === request.actionId))));
      if (!material) return;
      const source = material.sources.find((row) => row.regionId === request.regionId
        && (request.scope === undefined || (row.kind === request.sourceKind && row.actionId === request.actionId)));
      setRequirementHelpRequest({ kind: 'map', runId: state.runId, resourceId: material.resourceId,
        regionId: source.regionId, resourceName: material.name,
        ...(request.scope === undefined ? {} : { scope: request.scope, sourceKind: source.kind, actionId: source.actionId }) });
      setActiveTabId('map');
    }
  };
  const perks = useMemo(() => growthOpen ? perkRows(state) : NO_ROWS, [growthOpen, state]);
  const projects = useMemo(() => projectRows(state), [state]);
  const monumentLegacy = useMemo(() => annualMode && activeTabId === 'tribe'
    ? monumentLegacySummary(state) : null, [activeTabId, annualMode, state]);
  const projectTradition = useMemo(() => projectTraditionSummary(state, actorId), [state, actorId]);
  const processingTradition = useMemo(() => processingTraditionSummary(state, actorId), [state, actorId]);
  const educationTradition = useMemo(() => educationTraditionSummary(state, actorId), [state, actorId]);
  const tribe = useMemo(() => tribeSummary(state), [state]);
  const workerComparison = useMemo(() => activeTabId === 'tribe'
    ? workerAllocationComparison(state, workerChoice) : null,
  [activeTabId, state, workerChoice]);
  const annualPolicyComparison = useMemo(() => annualMode && activeTabId === 'tribe'
    ? annualWorkPolicyComparison(state) : null, [activeTabId, annualMode, state]);
  const annualTradeRoute = useMemo(() => annualMode && activeTabId === 'tribe'
    ? annualTradeRouteSummary(state) : null, [activeTabId, annualMode, state]);
  const outpost = useMemo(() => annualMode && activeTabId === 'map'
    ? annualOutpostSummary(state) : null, [activeTabId, annualMode, state]);
  const currentTradeChoice = tradeComparisonChoice?.runId === state.runId
    && tradeComparisonChoice.projectId === annualTradeRoute?.project?.id ? tradeComparisonChoice : null;
  const projectTradeComparison = useMemo(() => {
    if (!currentTradeChoice) return null;
    return currentTradeChoice.fromJobId ? annualGrainTradeComparison(state, currentTradeChoice.fromJobId)
      : annualProjectTradeComparison(state, currentTradeChoice.rivalId);
  }, [currentTradeChoice, state]);
  const completionGuide = useMemo(() => primitiveArchiveCompletionGuide({
    state, archiveVictory, facilities: campFacilities, recipes, regions, processing: tribe.processing,
  }), [state, archiveVictory, campFacilities, recipes, regions, tribe.processing]);
  const supplies = useMemo(() => survivalSupplySummary(state), [state]);
  const operations = useMemo(() => settlementOperationsSummary(state, annual), [state, annual]);
  const rivals = useMemo(() => activeTabId === 'tribe' ? rivalTribeRows(state, actorId) : NO_ROWS, [activeTabId, actorId, state]);
  const selectedProject = projects.find((project) => project.selected && !project.completed)
    || projects.find((project) => project.available && !project.completed)
    || projects[0];
  const projectEstimate = useMemo(
    () => projectActionEstimate(state, actorId, selectedProject?.id || ''),
    [actorId, selectedProject?.id, state],
  );
  const milestones = useMemo(() => civilizationMilestoneRows(state), [state]);
  const inventoryOpen = activeTabId === 'inventory';
  const currentEquipmentRows = useMemo(() => inventoryOpen ? equipmentRows(state, actorId) : NO_ROWS, [inventoryOpen, state, actorId]);
  const equipmentInventory = useMemo(() => inventoryOpen ? equipmentInventoryRows(state) : NO_ROWS, [inventoryOpen, state]);
  const partyCap = getPartyCap(state);
  const recruitCandidates = useMemo(() => recruitablePartyRows(state), [state]);
  const selectedRecruit = recruitCandidates.find((candidate) => candidate.id === selectedRecruitId) || recruitCandidates[0];
  const insulation = useMemo(() => partyInsulation(state), [state]);
  const currentLogCapacity = logCapacity(state);
  const actionsOpen = activeTabId === 'actions';
  const actionForecasts = useMemo(
    () => actionsOpen || activeTabId === 'developer' ? actionForecastRows(state, actorId, activeRegionId, recipeId) : NO_ROWS,
    [actionsOpen, activeTabId, activeRegionId, actorId, recipeId, state],
  );
  const specializedActions = useMemo(
    () => actionsOpen ? specializedActionRows(state, actorId, activeRegionId) : NO_ROWS,
    [actionsOpen, activeRegionId, actorId, state],
  );
  const utilityActions = useMemo(
    () => actionsOpen || activeTabId === 'tribe' ? utilityActionRows(state, actorId) : NO_ROWS,
    [actionsOpen, activeTabId, actorId, state],
  );
  // Success-rate overrides are for testing. Production players only see them with
  // an admin account; a run that used them is excluded from perks and records.
  const showDeveloperTools = process.env.NODE_ENV !== 'production' || (hydrated && Boolean(user?.isAdmin));
  const developerTools = useMemo(() => developerToolsSummary(state), [state]);
  const baseMusicScene = resolvePrimitiveArchiveBgmScene({
    activeTabId,
    bodyTemp,
    ended: dead,
    hp,
    hunger,
    stamina,
    victory: archiveVictory.victory,
  });

  useEffect(() => {
    if (musicSceneTimerRef.current) window.clearTimeout(musicSceneTimerRef.current);
    musicSceneTimerRef.current = null;
    setMusicScene(baseMusicScene);
  }, [baseMusicScene, setMusicScene]);

  useEffect(() => {
    const current = primitiveMilestoneSnapshot(state, milestones.season.id, milestones.eraId);
    const previous = feedbackRef.current || current;
    const cue = primitiveMilestoneCue(previous, current);
    if (cue) playGameSfx(cue);
    const musicTransition = primitiveArchiveMilestoneMusic(cue);
    if (musicTransition) {
      if (musicSceneTimerRef.current) window.clearTimeout(musicSceneTimerRef.current);
      setMusicScene(musicTransition.theme);
      musicSceneTimerRef.current = window.setTimeout(() => {
        setMusicScene(baseMusicScene);
        musicSceneTimerRef.current = null;
      }, musicTransition.durationMs);
    }
    stateRef.current = state;
    feedbackRef.current = current;
  }, [baseMusicScene, milestones.eraId, milestones.season.id, playGameSfx, setMusicScene, state]);

  useEffect(() => () => {
    if (musicSceneTimerRef.current) window.clearTimeout(musicSceneTimerRef.current);
    setMusicScene('');
  }, [setMusicScene]);

  useEffect(() => () => {
    if (eraArrivalTimerRef.current) window.clearTimeout(eraArrivalTimerRef.current);
  }, []);

  useEffect(() => {
    if (!guidanceFocus) return;
    const element = document.getElementById(guidanceFocus.elementId);
    const featurePanel = document.getElementById('primitive-archive-feature-panel');
    if (!element || !featurePanel?.contains(element)) return;
    for (let parent = element; parent && parent !== featurePanel; parent = parent.parentElement) {
      if (parent.tagName === 'DETAILS') parent.open = true;
    }
    element.focus({ preventScroll: true });
    element.scrollIntoView({ block: 'nearest' });
  }, [guidanceFocus]);

  // The save menu and the other-screens menu are native <details>; close them on an
  // outside press or Escape so an open menu never sits over the play area.
  useEffect(() => {
    const menuSelector = '.primitive-run-tools[open], .primitive-secondary-navigation[open], .primitive-operations__details[open]';
    const closeOnOutsidePress = (event) => {
      document.querySelectorAll(menuSelector).forEach((menu) => {
        if (!menu.contains(event.target)) menu.open = false;
      });
    };
    const closeOnEscape = (event) => {
      if (event.key !== 'Escape') return;
      document.querySelectorAll(menuSelector).forEach((menu) => {
        menu.open = false;
        if (menu.contains(document.activeElement)) menu.querySelector('summary')?.focus();
      });
    };
    document.addEventListener('pointerdown', closeOnOutsidePress);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePress);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, []);

  const partyView = useMemo(() => {
    const nightForecasts = new Map(nightSurvivalRows(state).map((row) => [row.id, row]));
    const rows = state.party.map((member, index) => {
      const chances = {
        gather: actionChance(state, member.id, 'gather', 0.5),
        hunt: actionChance(state, member.id, 'hunt', 0.42),
        craft: recipe?.unlocked ? actionChance(state, member.id, 'craft', recipe.baseChance - 0.18) : 0,
      };
      const basisAction = roleActionForMember(member);
      const basisChance = chances[basisAction];
      const staminaRatio = clampRatio(Number(member.stamina || 0) / 100);
      const hpRatio = clampRatio(Number(member.hp || 0) / 100);
      const hungerSafety = clampRatio((100 - Number(member.hunger || 0)) / 100);
      const recommendScore = basisChance * 0.62 + staminaRatio * 0.22 + hpRatio * 0.08 + hungerSafety * 0.08;
      return {
        member,
        index,
        chances,
        basisAction,
        basisChance,
        staminaRatio,
        recommendScore,
        badges: vitalBadges(member),
        nightSurvival: nightForecasts.get(member.id) || null,
      };
    });

    if (partySort === 'stamina') return rows.sort((a, b) => b.staminaRatio - a.staminaRatio || a.index - b.index);
    if (partySort === 'success') return rows.sort((a, b) => b.basisChance - a.basisChance || a.index - b.index);
    if (partySort === 'recommend') return rows.sort((a, b) => b.recommendScore - a.recommendScore || a.index - b.index);
    return rows;
  }, [partySort, recipe, state]);
  const inventoryRows = Object.entries(state.inventory)
    .filter(([, qty]) => Number(qty || 0) > 0)
    .sort(([a], [b]) => itemName(a).localeCompare(itemName(b), 'ko-KR'));
  const scopedActionFeedback = actionFeedback.runId === state.runId
    ? actionFeedback
    : { key: 'idle', action: 'survival', label: '최근 생존 결과', outcome: 'ready', runId: state.runId, tone: 'ready' };
  const recentActionText = message || actionResult || primitiveRestoredResultText(state, '아직 실행한 행동이 없습니다.');
  const resultPresentation = {
    ...primitiveTextPresentation(recentActionText, scopedActionFeedback),
    inventoryChange: message ? null : scopedActionFeedback.inventoryChange,
  };
  const equipmentAdviceMode = Number(state.weather?.cold || 0) >= 5 || Number(actor?.bodyTemp ?? 37) <= 35.5 ? 'weather' : 'role';
  const equipmentAdviceRows = useMemo(() => {
    if (!actor) return [];
    return currentEquipmentRows
      .map((row) => {
        const choices = equipmentChoicesForSlot(state, actorId, row.slot).filter((choice) => choice.itemId);
        const best = choices
          .map((choice) => ({
            ...choice,
            item: ITEMS[choice.itemId],
            score: equipmentChoiceScore(choice.itemId, actor, equipmentAdviceMode, state.weather),
          }))
          .sort((a, b) => b.score - a.score)[0];
        if (!best?.item) return null;
        return {
          slot: row.slot,
          slotLabel: row.label,
          currentName: row.itemName,
          itemId: best.itemId,
          name: best.name,
          score: Math.round(best.score),
          equipped: best.itemId === row.itemId,
          detail: equipmentSuccessText(best.item),
        };
      })
      .filter(Boolean)
      .sort((a, b) => Number(a.equipped) - Number(b.equipped) || b.score - a.score)
      .slice(0, 5);
  }, [actor, actorId, currentEquipmentRows, equipmentAdviceMode, state]);
  const availableResearchNames = techs
    .filter((tech) => tech.available && !tech.completed)
    .map((tech) => tech.name);
  const selectedResearchHelp = !research.unlocked
    ? research.reason
    : research.selected && !research.selected.completed && !research.selected.available
      ? `${topicParticle(research.selected.name)} 아직 잠긴 연구입니다. 선행 연구: ${(research.selected.missingPrereqs || []).join(', ') || '없음'}. 지금 가능한 연구: ${availableResearchNames.slice(0, 3).join(', ') || '없음'}.`
      : research.selected && !research.selected.completed
        ? research.actionUnlocked
          ? `${research.selected.name} 연구를 진행할 수 있습니다. 자동 RP와 수동 연구 행동을 함께 사용할 수 있습니다.`
          : `${research.selected.name}에 매 행동 턴과 하루 시작 자동 RP가 누적됩니다. ${research.actionReason}`
        : '다음 연구 목표를 선택하면 선행 조건과 유레카 진행도를 여기에서 확인할 수 있습니다.';
  const availableCivicNames = civicAdvancements
    .filter((civic) => civic.available && !civic.completed)
    .map((civic) => civic.name);
  const selectedCivicHelp = !civics.unlocked
    ? civics.reason
    : civics.selected && !civics.selected.completed && !civics.selected.available
      ? `${topicParticle(civics.selected.name)} 아직 잠긴 사회 제도입니다. 선행 발전: ${(civics.selected.missingPrereqs || []).join(', ') || '없음'}. 지금 가능한 제도: ${availableCivicNames.slice(0, 3).join(', ') || '없음'}.`
      : civics.selected && !civics.selected.completed
        ? civics.actionUnlocked
          ? `${civics.selected.name} 제도를 추진할 수 있습니다. 자동 CP와 부족 회의를 함께 사용할 수 있습니다.`
          : `${civics.selected.name}에 매 행동 턴과 하루 시작 자동 CP가 누적됩니다. ${civics.actionReason}`
        : '다음 사회 제도를 선택하면 선행 조건과 영감 진행도를 여기에서 확인할 수 있습니다.';

  const actionOwnerSession = captureAuthSession();
  const applyAction = (label, updater, fallbackText = '', { skipUnchanged = false } = {}) => {
    if (!isCurrentAuthSession(actionOwnerSession) || !checkpoint.ready || !checkpoint.exclusive || !checkpoint.canMutate() || busy || shopControlsBusy || shopStartRef.current) return;
    const previousState = stateRef.current;
    // A run saved while the developer screen was open to everyone keeps its record
    // mark, but its adjustments stop applying once the screen is hidden.
    const actingState = !showDeveloperTools && previousState.devTools?.enabled
      ? updateDeveloperToolsAction(previousState, { enabled: false })
      : previousState;
    const nextState = updater(actingState);
    if (skipUnchanged && nextState === previousState) return;
    actionVersionRef.current += 1;
    const previousMilestones = civilizationMilestoneRows(previousState);
    const nextMilestones = civilizationMilestoneRows(nextState);
    const latest = primitiveActionResultText(previousState, nextState, label, fallbackText);
    const feedback = primitiveActionResultPresentation(previousState, nextState, label, {
      currentEraId: nextMilestones.eraId,
      currentSeasonId: nextMilestones.season.id,
      fallbackText,
      previousEraId: previousMilestones.eraId,
      previousSeasonId: previousMilestones.season.id,
      resultText: latest,
    });
    if (feedback.cue) playGameSfx(feedback.cue);
    const actionMusic = primitiveArchiveActionMusic(feedback.cue);
    if (actionMusic) {
      if (musicSceneTimerRef.current) window.clearTimeout(musicSceneTimerRef.current);
      setMusicScene(actionMusic.theme);
      musicSceneTimerRef.current = window.setTimeout(() => {
        setMusicScene(baseMusicScene);
        musicSceneTimerRef.current = null;
      }, actionMusic.durationMs);
    }
    stateRef.current = nextState;
    setState(nextState);
    if (!nextState.party.some((member) => member.id === actorId)
      || (nextState.calendar?.mode === 'annual' && !nextState.party.some(member => member.id === actorId && member.hp > 0))) {
      const successorId = nextState.lineage?.members?.find((member) => member.actorId === actorId)?.successorId;
      const successor = nextState.party.find((member) => member.id === successorId && member.hp > 0);
      setActorId(successor?.id || nextState.party.find((member) => member.hp > 0)?.id || nextState.party[0]?.id || '');
    }
    setActionResult(latest);
    setMessage('');
    setActionFeedback({ ...feedback, runId: nextState.runId });
    if (nextMilestones.eraId !== previousMilestones.eraId) {
      if (eraArrivalTimerRef.current) window.clearTimeout(eraArrivalTimerRef.current);
      setArrivingEraId(nextMilestones.eraId);
      eraArrivalTimerRef.current = window.setTimeout(() => setArrivingEraId(''), 2600);
    }
  };

  const completeRun = () => requestArchiveCompletion({
    getState: () => stateRef.current,
    ready: hydrated && checkpoint.ready && checkpoint.exclusive,
    busy: Boolean(busy),
    confirm: (message) => window.confirm(message),
    applyAction,
  });

  const runGather = () => {
    if (!canAct) return;
    applyAction('채집', (current) => runGatherAction(current, actorId, activeRegionId));
  };

  const prepareSuccessor = (memberId) => {
    if (stateRef.current.runId !== state.runId) return;
    applyAction('후계 준비', (current) => current.runId === state.runId
      ? prepareSuccessorAction(current, memberId) : current);
  };

  const retireFounder = (memberId) => {
    const successorId = state.lineage?.prepared?.find((candidate) => candidate.mentorId === memberId)?.actor.id;
    if (stateRef.current.runId !== state.runId || stateRef.current.day !== state.day
      || !stateRef.current.lineage?.prepared?.some((candidate) => candidate.mentorId === memberId && candidate.actor.id === successorId)) return;
    applyAction('은퇴 인계', (current) => current.runId === state.runId && current.day === state.day
      && current.lineage?.prepared?.some((candidate) => candidate.mentorId === memberId && candidate.actor.id === successorId)
      ? retireFounderAction(current, memberId) : current);
  };

  const runAncestralRite = (founderId, domain) => {
    if (!actor?.id || stateRef.current.runId !== state.runId || (annualMode && !nationalRequestIsCurrent())) return;
    applyAction('가르침·가호', (current) => current.runId === state.runId
      && (!annualMode || nationalRequestIsCurrent()) ? ancestralRiteAction(current, actor.id, founderId, domain) : current);
  };

  const runSafeGather = (resourceId) => {
    if (!canAct) return;
    const label = resourceId === 'berry' ? '안전하게 베리 줍기'
      : resourceId === 'wood' ? '안전하게 땔감 줍기'
        : safeGatherRows.find((candidate) => candidate.id === resourceId)?.label || '안전 채집';
    applyAction(label, (current) => runSafeGatherAction(current, actorId, resourceId));
  };

  const runHunt = () => {
    if (!canAct) return;
    applyAction('사냥', (current) => runHuntAction(current, actorId, activeRegionId));
  };
  const runSpecialized = (actionId) => {
    if (!canAct) return;
    const row = specializedActions.find((candidate) => candidate.id === actionId);
    applyAction(row?.label || '\uD2B9\uD654 \uC0DD\uC5C5', (current) => (
      runSpecializedAction(current, actorId, actionId, activeRegionId)
    ));
  };

  const runUtility = (actionId) => {
    if (!canAct) return;
    const row = utilityActions.find((candidate) => candidate.id === actionId);
    applyAction(row?.label || '문명 운영', (current) => runUtilityAction(current, actorId, actionId));
  };

  const updateDeveloperTools = (patch) => {
    if (!checkpoint.ready || !checkpoint.exclusive || busy || shopControlsBusy || shopStartRef.current) return;
    replaceState((current) => updateDeveloperToolsAction(current, patch));
  };

  const resetDeveloperTools = () => {
    if (!checkpoint.ready || !checkpoint.exclusive || busy || shopControlsBusy || shopStartRef.current) return;
    replaceState((current) => resetDeveloperToolsAction(current));
  };


  const runCraft = () => {
    if (!canAct || !recipe?.unlocked) return;
    applyAction('제작', (current) => runCraftAction(current, actorId, recipeId));
  };

  const runEat = () => {
    if (!canAct) return;
    applyAction('식사', (current) => runEatAction(current, actorId));
  };

  const runRest = () => {
    if (!canAct) return;
    applyAction('휴식', (current) => runRestAction(current, actorId));
  };

  const runResearch = () => {
    if (!canAct) return;
    applyAction('연구', (current) => runResearchAction(current, actorId));
  };

  const runCivic = () => {
    if (!canAct) return;
    applyAction('부족 회의', (current) => runCivicAction(current, actorId));
  };

  const runCamp = (kind) => {
    if (!canAct) return;
    applyAction('캠프', (current) => runCampAction(current, actorId, kind));
  };

  const selectRegion = (regionId) => {
    const region = regions.find((row) => row.id === regionId);
    setZoneId(regionId);
    applyAction('행동 지역 변경', (current) => selectRegionAction(current, regionId), `행동 지역을 ${directionParticle(region?.name || '새 지역')} 지정했습니다.`);
  };

  const selectProject = (projectId) => {
    const project = projects.find((row) => row.id === projectId);
    applyAction('부족 프로젝트 지정', (current) => selectProjectAction(current, projectId), `${objectParticle(project?.name || '새 프로젝트')} 공동 목표로 지정했습니다.`);
  };

  const runProject = () => {
    if (!canAct || !selectedProject) return;
    applyAction('부족 프로젝트', (current) => runProjectAction(current, actorId, selectedProject.id));
  };

  const reserveProjectTradition = () => {
    if (!hydrated || !projectTradition.canReserve) return;
    const matchesDisplayedPlan = (current) => current.runId === state.runId && current.day === state.day
      && actorSelectionRef.current === actorId
      && current.projects.selectedProjectId === projectTradition.selectedProjectId
      && current.ancestralFaith?.active?.founderId === projectTradition.founderId
      && projectTraditionSummary(current, actorId).canReserve;
    if (!matchesDisplayedPlan(stateRef.current)) return;
    applyAction('전승 공동 작업 예약', (current) => matchesDisplayedPlan(current)
      ? reserveProjectTraditionAction(current, actorId) : current);
  };

  const reserveProcessingTradition = () => {
    if (!hydrated || !processingTradition.canReserve) return;
    const matchesDisplayedPlan = (current) => {
      if (current.runId !== state.runId || current.day !== state.day || current.ended
        || actorSelectionRef.current !== actorId) return false;
      const live = processingTraditionSummary(current, actorId);
      return live.canReserve && live.selectedActionId === processingTradition.selectedActionId
        && live.selectedTargetStock === processingTradition.selectedTargetStock
        && live.founderId === processingTradition.founderId;
    };
    if (!matchesDisplayedPlan(stateRef.current)) return;
    applyAction('가공대 전승 예약', (current) => matchesDisplayedPlan(current)
      ? reserveProcessingTraditionAction(current, actorId) : current);
  };

  const reserveEducationTradition = () => {
    if (!hydrated || !educationTradition.canReserve) return;
    const matchesDisplayedPlan = (current) => {
      if (current.runId !== state.runId || current.day !== state.day || current.ended
        || actorSelectionRef.current !== actorId) return false;
      const live = educationTraditionSummary(current, actorId);
      return live.canReserve && live.selectedTeachers === educationTradition.selectedTeachers
        && live.selectedCivicId === educationTradition.selectedCivicId
        && live.founderId === educationTradition.founderId;
    };
    if (!matchesDisplayedPlan(stateRef.current)) return;
    applyAction('공교육 전승 예약', (current) => matchesDisplayedPlan(current)
      ? reserveEducationTraditionAction(current, actorId) : current);
  };

  const cancelEducationTradition = () => {
    if (!hydrated || !educationTradition.canCancel) return;
    const displayedPending = JSON.stringify(educationTradition.pending);
    const matchesDisplayedReservation = (current) => {
      if (current.runId !== state.runId || current.day !== state.day || current.ended
        || actorSelectionRef.current !== actorId) return false;
      const live = educationTraditionSummary(current, actorId);
      return live.canCancel && JSON.stringify(live.pending) === displayedPending;
    };
    if (!matchesDisplayedReservation(stateRef.current)) return;
    applyAction('공교육 전승 예약 취소', (current) => matchesDisplayedReservation(current)
      ? cancelEducationTraditionAction(current, actorId) : current);
  };

  const workerExpectedState = state;
  const workerExpectedVersion = actionVersionRef.current;
  const workerExpectedSession = captureAuthSession();
  const workerExpectedChoice = workerChoiceRef.current;
  const workerRequestIsCurrent = (requireWriter = false, input = stateRef.current) => {
    const live = workerComparisonUiGuardRef.current;
    const current = stateRef.current;
    return Boolean(live?.hydrated && live.checkpoint.ready)
      && (!requireWriter || Boolean(live.checkpoint.exclusive && live.checkpoint.canMutate()))
      && !live.busy && !live.shopControlsBusy && !shopStartRef.current
      && live.activeTabId === 'tribe' && activeTabId === 'tribe'
      && live.actorId === actorId && actorSelectionRef.current === actorId
      && live.annualMode === annualMode
      && isCurrentAuthSession(workerExpectedSession) && isCurrentAuthSession(workerExpectedChoice.session)
      && current === workerExpectedState && actionVersionRef.current === workerExpectedVersion
      && workerChoiceRef.current === workerExpectedChoice && workerChoiceRef.current.epoch === workerChoiceEpoch
      && workerChoiceRef.current.fromJobId === workerChoice.fromJobId && workerChoiceRef.current.toJobId === workerChoice.toJobId
      && workerExpectedChoice.runId === current.runId && workerExpectedChoice.actorId === actorId
      && workerExpectedChoice.mode === (annualMode ? 'annual' : 'daily')
      && !current.ended && current.runId === state.runId && current.day === state.day
      && current.ap === state.ap && current.updatedAt === state.updatedAt
      && (current.calendar?.mode === 'annual') === annualMode
      && input.runId === current.runId && input.day === current.day && input.ap === current.ap
      && input.updatedAt === current.updatedAt && !input.ended
      && (input.calendar?.mode === 'annual') === annualMode
      && input.tribe?.assignmentSerial === current.tribe?.assignmentSerial
      && input.tribe?.productionSerial === current.tribe?.productionSerial;
  };
  const setWorkerComparisonChoice = (choice) => {
    if (choice.fromJobId === workerChoice.fromJobId && choice.toJobId === workerChoice.toJobId) return;
    workerChoiceRef.current = { ...workerChoiceRef.current, ...choice, epoch: workerChoiceRef.current.epoch + 1 };
    setWorkerChoice(choice);
    setWorkerChoiceEpoch(workerChoiceRef.current.epoch);
  };
  const chooseWorkerComparison = (field, value) => {
    if (!['fromJobId', 'toJobId'].includes(field) || typeof value !== 'string' || !workerRequestIsCurrent()) return;
    const job = workerComparison?.jobs.find(row => row.id === value);
    const valid = field === 'fromJobId' ? value === 'unassigned' || Boolean(job && job.count > 0)
      : value === '' || Boolean(job?.unlocked && value !== workerChoice.fromJobId && value !== 'unassigned');
    if (!valid) return;
    const choice = { ...workerChoice, [field]: value };
    if (choice.fromJobId === choice.toJobId) choice.toJobId = '';
    setWorkerComparisonChoice(choice);
  };
  const chooseIrrigationComparison = () => {
    if (!workerRequestIsCurrent() || !workerComparison?.irrigation?.canMoveFarmer) return;
    setWorkerComparisonChoice({ fromJobId: 'farmer', toJobId: 'builder' });
  };
  const applyWorkerComparison = () => {
    if (!workerComparison?.available || !workerRequestIsCurrent(true)) return;
    applyAction('일손 1명 이동', current => workerRequestIsCurrent(true, current)
      ? transferTribeWorkerAction(current, workerExpectedChoice.fromJobId, workerExpectedChoice.toJobId) : current);
  };
  const workerSelectionBlocked = !hydrated || !checkpoint.ready || Boolean(busy) || shopControlsBusy
    || Boolean(shopStartRef.current) || state.ended || activeTabId !== 'tribe'
    || !isCurrentAuthSession(workerChoiceRef.current.session)
    || workerChoiceRef.current.runId !== state.runId || workerChoiceRef.current.actorId !== actorId
    || workerChoiceRef.current.mode !== (annualMode ? 'annual' : 'daily')
    || workerChoiceRef.current.epoch !== workerChoiceEpoch;
  const workerApplyBlocked = workerSelectionBlocked || !checkpoint.exclusive || !checkpoint.canMutate();
  const workerComparisonControl = activeTabId === 'tribe' ? (
    <PrimitiveArchiveWorkerComparison comparison={workerComparison} choice={workerChoice}
      onChoose={chooseWorkerComparison} onChooseIrrigation={chooseIrrigationComparison} onApply={applyWorkerComparison}
      selectionBlocked={workerSelectionBlocked} applyBlocked={workerApplyBlocked}
      applyBlockedReason={!checkpoint.exclusive ? '다른 탭에서 진행 중이므로 이 탭에서는 비교만 할 수 있습니다.'
        : workerApplyBlocked ? '진행 정보와 저장 상태를 확인한 뒤 배치를 바꿀 수 있습니다.' : ''} />
  ) : null;

  const adjustTribeJob = (jobId, delta) => {
    applyAction('직업 배치', (current) => adjustTribeJobAction(current, jobId, delta));
  };

  const changeTribeWorkPolicy = (policyId) => {
    const option = tribe.workPolicy?.options.find((row) => row.id === policyId);
    if (!option?.canSelect || policyId === tribe.workPolicy.id) return;
    const matchesDisplayedPolicy = (current) => current.runId === state.runId && !current.ended
      && tribeSummary(current).workPolicy?.id === tribe.workPolicy.id;
    if (!matchesDisplayedPolicy(stateRef.current)) return;
    applyAction('운영 방침 변경', (current) => matchesDisplayedPolicy(current)
      ? changeTribeWorkPolicyAction(current, policyId) : current);
  };

  const configureTribeProcess = (patch) => {
    if (!hydrated || !tribe.processing?.canConfigure || !isValidTribeProcessingPlan(patch)) return;
    const displayedPlan = tribe.processing.plan;
    if (patch.actionId === displayedPlan.actionId && patch.targetStock === displayedPlan.targetStock) return;
    const matchesDisplayedPlan = (current) => {
      if (current.runId !== state.runId || current.ended) return false;
      const livePlan = tribeSummary(current).processing?.plan;
      return livePlan?.actionId === displayedPlan.actionId && livePlan?.targetStock === displayedPlan.targetStock;
    };
    if (!matchesDisplayedPlan(stateRef.current)) return;
    const plan = { actionId: patch.actionId, targetStock: patch.targetStock };
    applyAction('가공 계획 변경', (current) => matchesDisplayedPlan(current)
      ? configureTribeProcessAction(current, plan) : current);
  };

  const configureTribeEducation = (patch) => {
    const teachers = patch?.teachers;
    const education = tribe.education;
    if (!hydrated || !education?.canConfigure || !Number.isSafeInteger(teachers)
      || teachers < 0 || teachers > 24 || (!education.unlocked && teachers > 0)
      || teachers === education.plan.teachers) return;
    const displayedTeachers = education.plan.teachers;
    const matchesDisplayedPlan = (current) => current.runId === state.runId && !current.ended
      && tribeEducationSummary(current).plan.teachers === displayedTeachers;
    if (!matchesDisplayedPlan(stateRef.current)) return;
    applyAction('공교육 계획 변경', (current) => matchesDisplayedPlan(current)
      ? configureTribeEducationAction(current, { teachers }) : current);
  };

  const runDiplomacy = (rivalId, actionId) => {
    applyAction(
      '외교',
      (current) => runDiplomacyAction(current, actorId, rivalId, actionId),
    );
  };

  const runRecoveryChoice = (choiceId) => {
    if (!canAct) return;
    const choice = runProgressReport.recoveryChoices?.find((row) => row.id === choiceId);
    applyAction(
      '직접 대응',
      (current) => runRecoveryChoiceAction(current, actorId, choiceId),
      `${choice?.title || '직접 대응'}을 실행했습니다.`,
    );
  };

  const runEventChain = (chainId) => {
    if (!canAct) return;
    const chain = runProgressReport.activeEventChains?.find((row) => row.id === chainId);
    applyAction(
      '탐험 단서 대응',
      (current) => runEventChainAction(current, actorId, chainId),
      `${chain?.title || '탐험 단서'} 대응을 실행했습니다.`,
    );
  };

  const startNewRun = async () => {
    if (!hydrated || !checkpoint.ready || !checkpoint.exclusive || busy || shopStartRef.current || initialShopPending) return;
    if (newRunFounderIds.length !== 3) {
      setMessage('런 관리에서 다음 런의 창건자 3명을 선택하세요.');
      return;
    }
    if (!window.confirm(`현재 진행을 직전 런으로 보관하고 새 런을 시작할까요? 직전 런은 이 브라우저에서 하나만 보관합니다.\n\n새 런에서는 정착 기반이 갖춰진 뒤 생애 활동기가 시작됩니다. 정착 활동기 ${LINEAGE_RULES.warningCycle}기부터 은퇴를 예고하고 ${LINEAGE_RULES.naturalEndCycle}기에 생애가 끝나므로 후계를 준비해야 합니다. 실제 원작 나이를 뜻하지 않습니다.`)) return;
    shopStartRef.current = true;
    setShopStartBusy(true);
    const source = stateRef.current;
    const session = captureAuthSession();
    try {
      const nextState = await prepareArchiveShopRun({
        source,
        getCurrent: () => stateRef.current,
        captureCodes: () => shopPerks.captureForNewRun({ withoutPerks: withoutShopPerks }),
        sessionIsCurrent: () => isCurrentAuthSession(session),
        options: { difficulty: newRunDifficulty, founderIds: [...newRunFounderIds] },
      });
      const replacement = checkpoint.replaceRun(nextState);
      if (!replacement.ok) {
        setMessage(replacement.message);
        return;
      }
      const nextMessage = `${selectedDifficulty.label} 난이도로 새 문명 아카이브 런을 시작했습니다.`;
      const presentation = primitiveTextPresentation(nextMessage);
      setActorId(nextState.party[0].id);
      setZoneId('whisper-woods');
      setRecipeId('twine');
      setSelectedRecruitId('');
      setActionResult(nextMessage);
      setActionFeedback({ ...presentation, runId: nextState.runId });
      setWithoutShopPerks(false);
      setMessage('');
      if (presentation.cue) playGameSfx(presentation.cue);
    } catch (error) {
      setMessage(error?.code === 'ARCHIVE_START_CHANGED' ? error.message : '특전 정보를 확인하지 못해 새 런을 시작하지 않았습니다. 다시 확인하거나 런 관리에서 ‘이번 새 런은 LP 특전 없이 시작’을 선택하세요.');
    } finally {
      shopStartRef.current = false;
      setShopStartBusy(false);
    }
  };
  const restorePreviousRun = () => {
    if (!hydrated || !checkpoint.ready || !checkpoint.exclusive || !checkpoint.hasPrevious || busy || shopControlsBusy || shopStartRef.current) return;
    if (!window.confirm('직전 런을 복구할까요? 현재 런은 직전 런 칸에 보관되어 다시 되돌릴 수 있습니다.')) return;
    const restored = checkpoint.restorePrevious();
    if (!restored.ok) setMessage(restored.message);
    else setMessage('직전 런을 복구했습니다. 바꾸기 전 런도 직전 런 칸에 보관했습니다.');
  };
  const loadServerRun = () => {
    if (!hydrated || !checkpoint.ready || !checkpoint.exclusive || !token || busy || shopControlsBusy || shopStartRef.current) return;
    if (!window.confirm('현재 진행을 직전 런으로 보관한 뒤 서버 저장본을 불러올까요?')) return;
    void loadRun();
  };

  const recruitMember = () => {
    if (!selectedRecruit) return;
    applyAction('합류', (current) => recruitPartyMemberAction(current, selectedRecruit.id), `${subjectParticle(selectedRecruit.name)} 파티에 합류했습니다.`);
  };

  const selectResearchTarget = (techId) => {
    const nextTech = techs.find((tech) => tech.id === techId);
    applyAction('연구 목표 변경', (current) => selectTechAction(current, techId), `연구 목표를 ${directionParticle(nextTech?.name || '새 기술')} 변경했습니다.`);
  };

  const selectCivicTarget = (civicId) => {
    const nextCivic = civicAdvancements.find((civic) => civic.id === civicId);
    applyAction('사회 제도 목표 변경', (current) => selectCivicAction(current, civicId), `사회 제도 목표를 ${directionParticle(nextCivic?.name || '새 제도')} 변경했습니다.`);
  };

  const buyPerk = (perk) => {
    applyAction('특전 구매', (current) => buyPerkAction(current, perk.id), `${perk.name} 특전을 구매했습니다.`);
  };

  const autoEquip = (mode) => {
    applyAction(
      '자동 장착',
      (current) => autoEquipAction(current, mode),
      mode === 'weather' ? '날씨 대응 장비를 자동 장착했습니다.' : '역할 추천 장비를 자동 장착했습니다.',
    );
  };

  const clearEquipment = () => {
    applyAction('장비 해제', (current) => clearAllEquipmentAction(current), '현재 파티의 장비를 모두 해제했습니다.');
  };

  const changeEquipmentSlot = (slot, itemId) => {
    const slotLabel = EQUIPMENT_SLOT_LABELS[slot] || slot;
    const choice = equipmentChoicesForSlot(state, actorId, slot).find((row) => row.itemId === itemId);
    applyAction(
      '장비 변경',
      (current) => setEquipmentSlotAction(current, actorId, slot, itemId),
      `${actor?.name || '대상'}의 ${slotLabel} 장비를 ${directionParticle(choice?.name || '없음')} 변경했습니다.`,
    );
  };

  const discardUnreadableRecord = () => {
    if (!hydrated || checkpoint.status !== 'corrupt' || busy) return;
    if (!window.confirm('이 기기의 읽을 수 없는 저장 기록을 정리하고, 지금 화면의 런부터 다시 자동 저장할까요? 정리한 기록은 이 브라우저에 백업 사본 하나로 남겨 둡니다. 기존 손상 기록 백업이 있다면 이번 기록으로 교체됩니다.')) return;
    const result = checkpoint.discardUnreadable();
    if (!result.ok) setMessage(result.message);
    else setMessage(result.backedUp
      ? '읽을 수 없던 기기 기록을 백업해 두고 지금 런부터 다시 자동 저장합니다.'
      : '읽을 수 없던 기기 기록을 정리하고 지금 런부터 다시 자동 저장합니다.');
  };

  const saveState = saveStateLabel(checkpoint.status);
  const closeRunTools = (event) => {
    if (!event.target.closest('button')) return;
    const menu = event.currentTarget.closest('details');
    if (menu) menu.open = false;
  };
  const playActions = (
    <details className="primitive-run-tools">
      <summary>
        저장·경기 관리
        <span className="primitive-save-state" data-tone={saveState.tone}>{saveState.label}</span>
      </summary>
      <div className="primitive-run-tools__items" onClick={closeRunTools}>
      <GameControlButton action="new" cue="off" onClick={startNewRun} disabled={!hydrated || !checkpoint.ready || !checkpoint.exclusive || Boolean(busy) || shopControlsBusy || newRunFounderIds.length !== 3}>{shopStartBusy ? '새 런 준비 중...' : `${selectedDifficulty.label} 새 런`}</GameControlButton>
      <GameControlButton action="save" onClick={() => void saveRun()} disabled={!hydrated || !checkpoint.ready || !checkpoint.exclusive || !token || Boolean(busy) || shopControlsBusy}>{busy === 'save' ? '저장 중...' : '서버 저장'}</GameControlButton>
      <GameControlButton action="load" onClick={loadServerRun} disabled={!hydrated || !checkpoint.ready || !checkpoint.exclusive || !token || Boolean(busy) || shopControlsBusy}>{busy === 'load' ? '불러오는 중...' : '서버 불러오기'}</GameControlButton>
      <GameControlButton action="load" onClick={restorePreviousRun} disabled={!hydrated || !checkpoint.ready || !checkpoint.exclusive || !checkpoint.hasPrevious || Boolean(busy) || shopControlsBusy}>직전 런 복구</GameControlButton>
      </div>
    </details>
  );
  const settlementDay = settlementDayStatus(state);
  const settlementDayExpected = { runId: state.runId, day: state.day, ap: state.ap, updatedAt: state.updatedAt };
  const settlementDayControl = settlementDay.enabled ? (
    <GameControlButton action="auto" cue="off" className="primitive-settlement-day"
      aria-label={`정착 운영: 남은 개인 행동력 ${state.ap} 포기하고 하루 진행`}
      aria-describedby="primitive-settlement-day-risk"
      onClick={() => applyAction('정착 운영으로 하루 진행', (current) => runSettlementDayAction(current, settlementDayExpected))}
      disabled={!hydrated || !checkpoint.ready || !checkpoint.exclusive || Boolean(busy) || shopControlsBusy || Boolean(shopStartRef.current)}>
      정착 운영 · AP {state.ap} 포기하고 하루 진행
    </GameControlButton>
  ) : null;
  const autoDayExpectedState = state;
  const autoDayExpectedVersion = actionVersionRef.current;
  const autoDayExpectedSession = captureAuthSession();
  const autoDayExpectedGoal = autoDayGoalRef.current;
  const autoDayRequestIsCurrent = (input = stateRef.current) => {
    const live = annualUiGuardRef.current;
    const current = stateRef.current;
    return Boolean(live?.hydrated && live.checkpoint.ready && live.checkpoint.exclusive && live.checkpoint.canMutate())
      && !live.busy && !live.shopControlsBusy && !shopStartRef.current
      && isCurrentAuthSession(autoDayExpectedSession) && isCurrentAuthSession(autoDayExpectedGoal.session)
      && actionVersionRef.current === autoDayExpectedVersion && current === autoDayExpectedState
      && autoDayGoalRef.current === autoDayExpectedGoal
      && autoDayGoalRef.current.id === autoDayGoalId
      && autoDayGoalRef.current.epoch === autoDayExpectedGoal.epoch
      && autoDayGoalRef.current.epoch === autoDayGoalEpoch
      && autoDayGoalRef.current.runId === current.runId
      && current.runId === state.runId && current.day === state.day && current.ap === state.ap
      && current.updatedAt === state.updatedAt && !current.ended && !annualMode
      && current.calendar?.mode !== 'annual'
      && input.runId === current.runId && input.day === current.day && input.ap === current.ap
      && input.updatedAt === current.updatedAt && !input.ended && input.calendar?.mode !== 'annual';
  };
  const changeAutoDayGoal = (value) => {
    if (!AUTO_DAY_GOALS.some(goal => goal.id === value) || !autoDayRequestIsCurrent()) return;
    const id = normalizeAutoDayGoal(value);
    if (id === autoDayGoalRef.current.id) return;
    autoDayGoalRef.current = { ...autoDayGoalRef.current, id, epoch: autoDayGoalRef.current.epoch + 1 };
    setAutoDayGoalEpoch(autoDayGoalRef.current.epoch);
    setAutoDayGoalId(id);
  };
  const runAutoDay = () => {
    if (!canAct || !autoDayRequestIsCurrent()) return;
    let executedState = null;
    let previousState = null;
    applyAction('하루 자동 운영', (current) => {
      if (!autoDayRequestIsCurrent(current) || current.ap <= 0 || !hasLivingPartyMember(current)) return current;
      previousState = current;
      executedState = runAutoDayAction(current, { autoGoal: autoDayExpectedGoal.id });
      return executedState;
    });
    if (executedState && stateRef.current === executedState && isCurrentAuthSession(autoDayExpectedSession)
      && autoDayGoalRef.current === autoDayExpectedGoal) {
      const report = autoDayExecutionReport(previousState, executedState, autoDayExpectedGoal.id);
      if (report) setAutoDayReport({ ...report, session: autoDayExpectedSession });
    }
  };
  const autoDayControlsBlocked = !hydrated || !checkpoint.ready || !checkpoint.exclusive || !checkpoint.canMutate()
    || Boolean(busy) || shopControlsBusy || Boolean(shopStartRef.current) || state.ended || annualMode
    || autoDayGoalRef.current.runId !== state.runId || !isCurrentAuthSession(autoDayGoalRef.current.session)
    || autoDayGoalRef.current.epoch !== autoDayGoalEpoch;
  const autoDayControl = !annualMode ? (
    <GameControlButton action="auto" cue="off" className="primitive-auto-day" onClick={runAutoDay} disabled={!canAct || autoDayControlsBlocked}>하루 자동 운영</GameControlButton>
  ) : null;
  const autoDayGoalControl = !annualMode ? (
    <PrimitiveArchiveAutoDayGoalPanel goalId={autoDayGoalId} onChange={changeAutoDayGoal}
      disabled={autoDayControlsBlocked}
      report={autoDayReport?.runId === state.runId && isCurrentAuthSession(autoDayReport.session) ? autoDayReport : null} />
  ) : null;

  const annualExpected = { runId: state.runId, day: state.day, ap: state.ap, updatedAt: state.updatedAt,
    completedYears: state.calendar?.completedYears ?? null };
  const annualExpectedState = state;
  const annualExpectedVersion = actionVersionRef.current;
  const annualExpectedSession = captureAuthSession();
  const annualRequestIsCurrent = () => {
    const live = annualUiGuardRef.current;
    const current = stateRef.current;
    return Boolean(live?.hydrated && live.checkpoint.ready && live.checkpoint.exclusive && live.checkpoint.canMutate())
      && !live.busy && !live.shopControlsBusy && !shopStartRef.current
      && isCurrentAuthSession(annualExpectedSession)
      && actionVersionRef.current === annualExpectedVersion && current === annualExpectedState
      && current.runId === annualExpected.runId && current.day === annualExpected.day
      && current.ap === annualExpected.ap && current.updatedAt === annualExpected.updatedAt
      && (current.calendar?.completedYears ?? null) === annualExpected.completedYears
      && (current.calendar?.mode === 'annual') === annualMode;
  };
  const startAnnualSettlement = () => {
    if (!annualRequestIsCurrent() || !annual.canStart) return;
    applyAction('공동체 연간 운영 전환', current => startAnnualSettlementAction(current, annualExpected, { observedLifetimeYears: 60 }));
    if (stateRef.current.calendar?.mode === 'annual') setActiveTabId('tribe');
  };
  const runSettlementYear = () => {
    if (!annualRequestIsCurrent() || !annual.canAdvance) return;
    applyAction('공동체 1년 운영', current => runSettlementYearAction(current, annualExpected));
  };
  const runSettlementYears = () => {
    if (!annualRequestIsCurrent() || !annual.canAdvance) return;
    let report;
    applyAction('공동체 연속 운영', current => {
      if (!annualRequestIsCurrent()) return current;
      report = runSettlementYearsAction(current, annualExpected);
      return report.state;
    }, '', { skipUnchanged: true });
    if (report?.stops.length) setAnnualBatchReport({
      records: report.records, stops: report.stops, version: actionVersionRef.current,
    });
  };
  const annualControlsBlocked = !hydrated || !checkpoint.ready || !checkpoint.exclusive
    || Boolean(busy) || shopControlsBusy || Boolean(shopStartRef.current);
  const nationalRequestIsCurrent = () => annualMode && annualRequestIsCurrent()
    && !stateRef.current.ended && actorSelectionRef.current === actorId;
  const selectNationalProject = (projectId) => {
    if (!nationalRequestIsCurrent()) return;
    const row = projectRows(stateRef.current).find(project => project.id === projectId);
    if (!row?.available || row.selected || row.completed) return;
    applyAction('공공사업 목표 지정', current => nationalRequestIsCurrent()
      ? selectProjectAction(current, projectId) : current);
  };
  const adjustNationalTribeJob = (jobId, delta) => {
    if (!nationalRequestIsCurrent()) return;
    applyAction('연간 직업 배치', current => nationalRequestIsCurrent()
      ? adjustTribeJobAction(current, jobId, delta) : current);
  };
  const changeNationalTribeWorkPolicy = (policyId) => {
    if (!nationalRequestIsCurrent()) return;
    const policy = tribeSummary(stateRef.current).workPolicy;
    if (!policy?.options.some(option => option.id === policyId && option.canSelect)
      || policy.id === policyId) return;
    applyAction('연간 운영 방침 변경', current => nationalRequestIsCurrent()
      ? changeTribeWorkPolicyAction(current, policyId) : current);
  };
  const runNationalDiplomacy = (rivalId, actionId) => {
    if (!nationalRequestIsCurrent() || !['trade', 'gift', 'exchange'].includes(actionId)) return;
    applyAction('연간 교섭', current => nationalRequestIsCurrent()
      ? runDiplomacyAction(current, actorId, rivalId, actionId) : current);
  };
  const configureAnnualTradeRoute = (configuration) => {
    if (!nationalRequestIsCurrent()) return;
    applyAction('연간 교역로 설정', current => nationalRequestIsCurrent()
      ? configureAnnualTradeRouteAction(current, configuration) : current);
  };
  const configureAnnualOutpost = (configuration) => {
    if (!nationalRequestIsCurrent()) return;
    applyAction('지방 거점 설정', current => nationalRequestIsCurrent()
      ? configureAnnualOutpostAction(current, configuration) : current, '', { skipUnchanged: true });
  };
  const chooseHarvestTradePause = (pause) => {
    if (!nationalRequestIsCurrent()) return;
    applyAction('흉작 해 교역 방침', current => nationalRequestIsCurrent()
      ? setAnnualHarvestTradePauseAction(current, pause) : current, '', { skipUnchanged: true });
  };
  const assignMonumentLegacy = (request) => {
    if (!nationalRequestIsCurrent()) return;
    applyAction('석조 기념물 전승 과제', current => nationalRequestIsCurrent()
      ? assignMonumentLegacyAction(current, request) : current, '', { skipUnchanged: true });
  };
  const researchMonumentLegacy = () => {
    if (!nationalRequestIsCurrent()) return;
    applyAction('후계자 직접 연구', current => nationalRequestIsCurrent()
      ? runMonumentResearchAction(current) : current, '', { skipUnchanged: true });
  };
  const harvestControls = harvest ? {
    blocked: annualControlsBlocked, comparison: harvestComparison, onChoose: chooseHarvestTradePause,
    onCompare: () => setHarvestComparisonRequest(harvestComparisonOpen ? null : { runId: state.runId, year: harvest.year }),
  } : null;
  const annualStartControl = !annualMode && annual.canStart ? (
    <GameControlButton action="auto" cue="off" className="primitive-settlement-day"
      disabled={annualControlsBlocked} onClick={startAnnualSettlement}>공동체 연간 운영으로 전환</GameControlButton>
  ) : null;
  const annualYearControl = annualMode && !state.ended ? (
    <GameControlButton action="auto" cue="off" className="primitive-settlement-day"
      disabled={annualControlsBlocked || !annual.canAdvance} onClick={runSettlementYear}
      aria-label={`정착 ${annual.year}년 공동체 1년 운영`}>정착 {annual.year}년 · 1년 운영</GameControlButton>
  ) : null;
  const annualBatchControl = annualMode && !state.ended ? (
    <GameControlButton action="auto" cue="off" className="primitive-settlement-day"
      disabled={annualControlsBlocked || !annual.canAdvance} onClick={runSettlementYears}>
      최대 {ANNUAL_OPERATION_LIMIT}년 연속 운영
    </GameControlButton>
  ) : null;

  const playMetrics = annualMode ? [
    { label: '정착 연차', value: annual.canAdvance ? `${annual.year}년 · ${annual.completedYears}년 정산 완료` : `${annual.completedYears}년 정산 완료 · 운영 종료` },
    { label: '공동 배식 인구', value: `${annual.census.total}명 · 필요 ${annual.census.foodNeed}단위` },
    { label: '식량 비축', value: `${tribe.foodStock}단위` },
    { label: '관리 행동력', value: `${state.ap}/${state.apMax}` },
    { label: '공동체 일손', value: `${tribe.population}/${tribe.capacity}명` },
    { label: '사기', value: Math.round(tribe.morale) },
    { label: '핵심 발전', value: `${research.archiveCompleted + civics.archiveCompleted}/${research.archiveTotal + civics.archiveTotal}` },
    { label: '기록서', value: `${archiveReport.grade} · ${archiveReport.archiveScore}%` },
    { label: '점수', value: score.toLocaleString('ko-KR') },
  ] : [
    { label: '일차 · 행동력', value: `${state.day}일 · ${state.ap}/${state.apMax}` },
    { label: '식량', value: `${runProgressReport.foodUnits}단위` },
    { label: '모닥불 연료', value: Number(state.camp.fuel || 0) },
    { label: '생존 대원', value: state.party.filter((member) => member.hp > 0).length },
    { label: '난이도', value: currentDifficulty.label },
    { label: '파티/부족', value: `${state.party.length}/${partyCap} · ${tribe.population}/${tribe.capacity}` },
    { label: '상태', value: `${hp}HP · 허기 ${hunger} · ST ${stamina}` },
    { label: '체온/보온', value: `${bodyTemp.toFixed(1)}도 · ${insulation}` },
    { label: '핵심 발전', value: `${research.archiveCompleted + civics.archiveCompleted}/${research.archiveTotal + civics.archiveTotal}` },
    { label: '기록서', value: `${archiveReport.grade} · ${archiveReport.archiveScore}%` },
    { label: '점수', value: score.toLocaleString('ko-KR') },
  ];

  // Routine save states live in the save menu chip; only problems take a message row.
  const checkpointProblem = CHECKPOINT_PROBLEM_STATUSES.includes(checkpoint.status);
  const playMessages = [
    initialShopPending && checkpoint.ready ? {
      key: 'shop-perks',
      text: shopPerks.status === 'error' ? <>
        LP 특전 정보를 확인하지 못했습니다.
        <button type="button" className="primitive-inline-action" onClick={() => void shopPerks.refresh().catch(() => {})}>다시 확인</button>
        <button type="button" className="primitive-inline-action" onClick={() => settleInitialShopPerks([])}>이번 런은 LP 특전 없이 시작</button>
      </> : '새 런에 적용할 LP 특전을 확인하고 있습니다.',
    } : null,
    checkpointProblem ? {
      key: 'checkpoint',
      tone: 'error',
      text: checkpoint.status === 'corrupt' ? (
        <>
          {checkpoint.message}
          <button type="button" className="primitive-inline-action" onClick={discardUnreadableRecord} disabled={Boolean(busy) || !checkpoint.exclusive}>기기 기록 정리하고 계속</button>
        </>
      ) : checkpoint.message,
    } : null,
    successionGuidance.needsPreparation.length ? {
      key: 'succession-warning',
      tone: 'warning',
      text: <>
        생애 인계 예고: {successionGuidance.needsPreparation.map((member) => member.name).join(' · ')}. {annualMode ? `활동 25년 인계를 위해 후계를 준비하세요. ${annual.observedLifetimeYears === null ? '자동 생애 종료는 없습니다.' : `관찰 생애 ${annual.observedLifetimeYears}년에 생애를 마칩니다.`}` : `정착 활동기 ${LINEAGE_RULES.naturalEndCycle}기 전에 후계를 준비하세요.`}
        <button type="button" className="primitive-inline-action" onClick={() => selectArchiveTab('founders')}>후계 준비 열기</button>
      </>,
    } : null,
    successionGuidance.blockedHandover.length ? {
      key: 'succession-blocked',
      tone: 'warning',
      text: <>
        후계 인계 대기: {successionGuidance.blockedHandover.map((member) => member.name).join(' · ')}. 후계는 준비되었지만 공동체 조건이 충족되지 않아 인계할 수 없습니다. 정착 기반·공동 배식·사기를 확인하세요.
        <button type="button" className="primitive-inline-action" onClick={() => selectArchiveTab('tribe')}>공동체 일손 보기</button>
      </>,
    } : null,
    message ? { key: 'message', text: message } : null,
    archiveVictory.victory ? { key: 'victory', text: '기초 아카이브 완주로 런이 종료되었습니다. 결과를 기록하거나 새 런을 시작하세요.' } : null,
    archiveVictory.canComplete ? { key: 'complete-ready', text: '기초 완주 목표를 달성했습니다. 런 관리에서 완성·종료하거나, 종료하지 않고 문명 발전을 계속할 수 있습니다.' } : null,
    dead && !archiveVictory.victory ? { key: 'dead', tone: 'error', text: '런이 종료 상태입니다. 결과를 기록하거나 새 런을 시작하세요.' } : null,
  ];

  const locationAndCraftAdvice = `${zone.note} 제작 목표는 ${recipe.name}${recipe.unlocked ? '' : ' (잠김)'}입니다.`;
  const coachMessage = primitiveArchiveCoachMessage({
    state,
    nightRows: partyView.map((row) => row.nightSurvival).filter(Boolean),
    fallbackText: locationAndCraftAdvice,
  });
  const guide = {
    title: '생존 코치',
    badge: archiveVictory.victory ? '기초 완주' : dead ? '위험' : `Day ${state.day}`,
    primaryTitle: archiveVictory.victory
      ? '기초 아카이브 완주'
      : dead
        ? '런 종료'
        : canAct
          ? coachMessage.urgent ? coachMessage.title : `${actor?.name || '대원'} 행동 가능`
          : !checkpoint.ready ? '진행 정보 확인 중' : !checkpoint.exclusive ? '이 탭은 보기 전용' : busy ? '서버 작업 중' : 'AP 확인 필요',
    primaryText: archiveVictory.victory
      ? '기초 완주로 종료한 런입니다. 이 런은 더 진행할 수 없으며 결과를 기록하거나 새 런을 시작할 수 있습니다.'
      : dead
        ? state.meta?.lastSettledRunId === state.runId
          ? '결과를 기록하거나 새 런을 시작하세요.'
          : '런 관리에서 보상을 정산할 수 있습니다. 전적 기록은 보상 정산과 별개입니다.'
        : !checkpoint.ready
          ? '이 기기의 진행 정보를 확인한 뒤 행동할 수 있습니다.'
          : !checkpoint.exclusive ? checkpoint.message : busy
            ? '서버 작업이 끝난 뒤 다음 행동을 고를 수 있습니다.'
            : coachMessage.text,
    focusRows: [
      { label: 'HP', value: hp },
      { label: '허기', value: hunger },
      { label: 'ST', value: stamina },
      { label: '체온', value: bodyTemp.toFixed(1) },
    ],
    adviceLines: [
      !dead && coachMessage.urgent ? { kind: '우선', title: coachMessage.title, detail: coachMessage.text } : null,
      hp <= 35 ? { kind: '우선', title: '회복/휴식', detail: 'HP가 낮습니다. 전투보다 캠프와 회복을 먼저 검토하세요.' } : null,
      hunger >= 65 ? { kind: '우선', title: '식량 확보', detail: '허기가 높으면 다음 행동 안정성이 떨어집니다.' } : null,
      tribe.unassigned > 0 ? { kind: '운영', title: '직업 배치', detail: `미배치 부족원 ${tribe.unassigned}명을 생산·건설·연구에 투입할 수 있습니다.` } : null,
      archiveVictory.canComplete ? { kind: '선택', title: '기초 완주 또는 문명 발전', detail: '기초 목표를 달성했습니다. 런 관리에서 완주·종료하거나, 종료 전에 더 높은 시대의 발전을 이어갈 수 있습니다.' } : null,
      { kind: '현재', title: '지역·제작 목표', detail: locationAndCraftAdvice },
      { kind: '진행', title: '연구/제작 병행', detail: `${research.completed}/${research.total} 연구 완료, 기록 점수 ${archiveReport.archiveScore}%입니다.` },
    ],
  };

  const focusPlan = primitiveArchiveFocusPlan({
    state,
    nightRows: partyView.map((row) => row.nightSurvival).filter(Boolean),
    research,
    campActions,
    archiveVictory,
    recruitCandidates,
    partyCap,
    supplies,
    completionGuide,
    ready: checkpoint.ready,
    busy,
  });

  const eraTheme = primitiveArchiveEraTheme(milestones.eraId);
  const eraShellClassName = [
    'primitive-archive-page-shell',
    'primitive-era',
    `primitive-era--${eraTheme.key}`,
    arrivingEraId === milestones.eraId ? 'is-era-arriving' : '',
  ].filter(Boolean).join(' ');
  const eraPlate = (
    <span className="primitive-era-plate">
      <span className="primitive-era-plate__name">{milestones.eraLabel} 시대</span>
      <span className="primitive-era-plate__meta">
        {annualMode ? annual.canAdvance ? `정착 ${annual.year}년 · ${annual.completedYears}년 정산 완료` : `정착 ${annual.completedYears}년 정산 완료 · 운영 종료` : `${milestones.season.name} · ${state.day}일째`}<span className="primitive-era-plate__medium"> · {eraTheme.medium}</span>
      </span>
    </span>
  );

  return (
    <GamePlayShell
      className={eraShellClassName}
      kicker={eraPlate}
      title="문명 아카이브"
      summaryLabel="문명 아카이브 요약"
      summaryDensity="micro"
      primaryMetricLimit={4}
      heroLayout="compact"
      actions={playActions}
      metrics={playMetrics}
      messages={playMessages}
    >
      <PrimitiveArchiveEraDefs theme={eraTheme} />
      <PrimitiveArchiveFocusPanel plan={focusPlan} operations={operations}
        inventoryRows={inventoryRows} ready={checkpoint.ready} ended={state.ended}
        dayControl={annualMode ? null : settlementDayControl} onNavigate={selectArchiveTab}
        onCompletionHelp={openCompletionHelp} completionHelpBlocked={completionHelpBlocked}
        annualBatchControl={annualBatchControl} annualBatchReport={annualBatchReport?.version === actionVersionRef.current ? annualBatchReport : null}
        annual={annual} annualStartControl={annualStartControl} annualYearControl={annualYearControl} harvestControls={harvestControls} />
      <PrimitiveArchiveInventoryBar inventory={state.inventory} inventoryRows={inventoryRows} />

      <PrimitiveArchiveFeatureTabs
        annual={annual}
        annualYearControl={annualYearControl}
        annualBatchControl={annualBatchControl}
        annualPolicyComparisonControl={<PrimitiveArchiveWorkPolicyComparison comparison={annualPolicyComparison} />}
        annualTradeRouteControl={<PrimitiveArchiveTradeRoute tradeRoute={annualTradeRoute} comparison={projectTradeComparison}
          onCompare={rivalId => setTradeComparisonChoice({ rivalId, runId: state.runId, projectId: annualTradeRoute?.project?.id })}
          onCompareGrain={fromJobId => setTradeComparisonChoice({ fromJobId, runId: state.runId, projectId: annualTradeRoute?.project?.id })}
          onOpenMap={() => selectArchiveTab('map')}
          onOpenWorkforce={() => selectArchiveTab('tribe', { elementId: 'primitive-archive-workforce' })}
          onConfigure={configureAnnualTradeRoute} blocked={annualControlsBlocked || state.ended} />}
        monumentLegacyControl={<PrimitiveArchiveMonumentControl key={state.runId} model={monumentLegacy}
          blocked={annualControlsBlocked || state.ended} onAssign={assignMonumentLegacy}
          onResearch={researchMonumentLegacy} onSelectProject={selectNationalProject}
          onOpenResearch={technologyId => selectArchiveTab('growth', { technologyId })} />}
        outpost={outpost}
        outpostSiteId={outpostSiteChoice?.runId === state.runId ? outpostSiteChoice.regionId : ''}
        onSelectOutpostSite={regionId => setOutpostSiteChoice({ runId: state.runId, regionId })}
        onConfigureOutpost={configureAnnualOutpost}
        nationalControlsBlocked={annualControlsBlocked}
        selectNationalProject={selectNationalProject}
        runNationalDiplomacy={runNationalDiplomacy}
        adjustNationalTribeJob={adjustNationalTribeJob}
        changeNationalTribeWorkPolicy={changeNationalTribeWorkPolicy}
        activeTabId={activeTabId}
        actor={actor}
        actorId={actorId}
        actionFeedback={resultPresentation}
        actionForecasts={actionForecasts}
        adjustTribeJob={adjustTribeJob}
        changeTribeWorkPolicy={changeTribeWorkPolicy}
        configureTribeProcess={configureTribeProcess}
        configureTribeEducation={configureTribeEducation}
        applyAction={applyAction}
        autoDayControl={autoDayControl}
        autoDayGoalControl={autoDayGoalControl}
        shopPerkStatus={<PrimitiveArchiveShopPerks state={state} compact />}
        shopPerkSetup={<PrimitiveArchiveShopPerks state={state} context={shopPerks} withoutPerks={withoutShopPerks} onWithoutPerksChange={setWithoutShopPerks} onRetry={() => void shopPerks.refresh().catch(() => {})} busy={Boolean(busy) || shopControlsBusy} />}
        archiveReport={archiveReport}
        archiveVictory={archiveVictory}
        autoEquip={autoEquip}
        buyPerk={buyPerk}
        busy={busy || (shopControlsBusy ? 'shop-perks' : '') || (!checkpoint.ready || !checkpoint.exclusive ? 'checkpoint' : '')}
        campActions={campActions}
        campFacilities={campFacilities}
        onOpenRequirementHelp={openRequirementHelp}
        researchHelpRequest={requirementHelpRequest?.kind === 'research' && requirementHelpRequest.runId === state.runId ? requirementHelpRequest : null}
        processingHelpRequest={requirementHelpRequest?.kind === 'processing' && requirementHelpRequest.runId === state.runId ? requirementHelpRequest : null}
        mapHelpRequest={requirementHelpRequest?.kind === 'map' && requirementHelpRequest.runId === state.runId ? requirementHelpRequest : null}
        canAct={annualMode ? canAct : actorCanAct}
        changeEquipmentSlot={changeEquipmentSlot}
        civicAdvancements={civicAdvancements}
        civicInspirationRows={civicInspirationRows}
        civicMap={civicMap}
        civicPlannerRows={civicPlannerRows}
        civics={civics}
        clearEquipment={clearEquipment}
        completeRun={completeRun}
        craftChance={craftChance}
        currentEquipmentRows={currentEquipmentRows}
        currentDifficulty={currentDifficulty}
        currentLogCapacity={currentLogCapacity}
        developerTools={developerTools}
        showDeveloperTools={showDeveloperTools}
        equipmentAdviceMode={equipmentAdviceMode}
        equipmentAdviceRows={equipmentAdviceRows}
        equipmentInventory={equipmentInventory}
        gatherChance={gatherChance}
        huntChance={huntChance}
        inspirationRows={inspirationRows}
        inventoryRows={inventoryRows}
        exploration={exploration}
        foundersRows={founderHistoryRows(state)}
        lineage={lineage}
        ancestralFaith={ancestralFaithSummary(state)}
        ancestralRows={ancestralFaithRows(state, actor.id)}
        prepareSuccessor={prepareSuccessor}
        retireFounder={retireFounder}
        runAncestralRite={runAncestralRite}
        founderChoices={STUDENTS}
        newRunFounderIds={newRunFounderIds}
        setNewRunFounderIds={setNewRunFounderIds}
        milestones={milestones}
        newRunDifficulty={newRunDifficulty}
        partyCap={partyCap}
        partySort={partySort}
        partyView={partyView}
        perks={perks}
        projectEstimate={projectEstimate}
        projects={projects}
        projectTradition={projectTradition}
        reserveProjectTradition={reserveProjectTradition}
        processingTradition={processingTradition}
        reserveProcessingTradition={reserveProcessingTradition}
        educationTradition={educationTradition}
        reserveEducationTradition={reserveEducationTradition}
        cancelEducationTradition={cancelEducationTradition}
        priorityPlannerRows={priorityPlannerRows}
        priorityCivicRows={priorityCivicRows}
        recentActionText={recentActionText}
        recipe={recipe}
        recipeId={recipeId}
        recipeRows={recipes}
        recruitCandidates={recruitCandidates}
        recruitMember={recruitMember}
        research={research}
        researchMap={researchMap}
        researchPlannerOpen={researchPlannerOpen}
        recordRun={recordRun}
        resetDeveloperTools={resetDeveloperTools}
        rivals={rivals}
        runCamp={runCamp}
        runCivic={runCivic}
        runCraft={runCraft}
        runDiplomacy={runDiplomacy}
        runEat={runEat}
        runGather={runGather}
        runSafeGather={runSafeGather}
        safeGatherRows={safeGatherRows}
        runHunt={runHunt}
        runProject={runProject}
        runEventChain={runEventChain}
        runProgressReport={runProgressReport}
        runRecoveryChoice={runRecoveryChoice}
        runResearch={runResearch}
        runRest={runRest}
        runSpecialized={runSpecialized}
        runUtility={runUtility}
        selectResearchTarget={selectResearchTarget}
        selectCivicTarget={selectCivicTarget}
        selectProject={selectProject}
        selectRegion={selectRegion}
        selectedPlanner={selectedPlanner}
        selectedCivicPlanner={selectedCivicPlanner}
        selectedProject={selectedProject}
        selectedRegion={selectedRegion}
        selectedRecruit={selectedRecruit}
        selectedResearchHelp={selectedResearchHelp}
        selectedCivicHelp={selectedCivicHelp}
        selectedDifficulty={selectedDifficulty}
        setActorId={setActorId}
        setActiveTabId={selectArchiveTab}
        setPartySort={setPartySort}
        setRecipeId={setRecipeId}
        setNewRunDifficulty={setNewRunDifficulty}
        setResearchPlannerOpen={setResearchPlannerOpen}
        setSelectedRecruitId={setSelectedRecruitId}
        regions={regions}
        specializedActions={specializedActions}
        utilityActions={utilityActions}
        state={state}
        startNewRun={startNewRun}
        techs={techs}
        technologyPlannerRows={plannerRows}
        tribe={tribe}
        workerComparisonControl={workerComparisonControl}
        supplies={supplies}
        token={token}
        updateDeveloperTools={updateDeveloperTools}
        hydrated={hydrated}
        zone={zone}
        zoneId={activeRegionId}
        zoneSelectionUnlocked={zoneSelectionUnlocked}
      />
      {!annualMode ? <details className="primitive-guide-details">
        <summary>상세 생존 안내</summary>
        <GameAdvisorPanel {...guide} compact minimal storageKey="primitive-archive-survival-coach" />
      </details> : null}
    </GamePlayShell>
  );
}
