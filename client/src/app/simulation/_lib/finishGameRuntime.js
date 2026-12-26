import { apiPost, captureAuthSession, captureStoredUserSnapshot, getUser, isCurrentAuthSession,
  isCurrentStoredUserSnapshot, refreshStoredAuthSession, updateStoredUser } from '../../../utils/api';
import { LEGACY_HOF_KEY, emitHallOfFameSync, writeHallOfFameState } from '../../../utils/hallOfFame';
import { getMatchConfig, normalizeMatchMode } from './matchRosterRuntime';
import { buildLpRewardSummary, formatLpRewardBreakdown } from './lpRewardRuntime';
import { saveLocalSimulationRunBackup } from './localRunHistoryRuntime';
import { dedupeRuntimeParticipants, getRuntimeActorKey } from './runtimeParticipantRuntime';
import {
  getActorTeamId,
  getActorTeamName,
  getAliveTeams,
  getWinningTeam,
} from './teamRuntime';
import { mergeStoredUserProgress, saveLocalHallOfFameBackup } from './userProgress';
import { readTacticalEffectReceipt } from './tacticalEffectEvidenceRuntime';
import { isCurrentSimulationOwner } from './simulationRestart';
import { simulationRecordPolicy } from '../../../../../shared/simulationRecordPolicy.cjs';

function hashRunIdentity(value) {
  const input = String(value || '');
  let left = 0x811c9dc5;
  let right = 0x9e3779b9;
  for (let index = 0; index < input.length; index += 1) {
    const code = input.charCodeAt(index);
    left = Math.imul(left ^ code, 0x01000193);
    right = Math.imul(right ^ (code + index), 0x85ebca6b);
  }
  return `${(left >>> 0).toString(16).padStart(8, '0')}${(right >>> 0).toString(16).padStart(8, '0')}`;
}

export async function finishSimulationGame(opts = {}) {
  const {
    finalSurvivors,
    latestAssistCounts,
    latestKillCounts,
    options = {},
    refs = {},
    state = {},
    actions = {},
  } = opts;

  const { fullLogsRef, isFinishingRef } = refs;
  const {
    assistCounts,
    day,
    dead,
    devRunTainted,
    killCounts,
    matchSec,
    runEvents,
    runSeed,
    settings,
    winnerPredictionId,
  } = state;
  const {
    addLog,
    setAutoPlay,
    setCredits,
    setIsGameOver,
    setResultSummary,
    setShowResultModal,
    setWinner,
  } = actions;

  if (isFinishingRef?.current) return;
  if (isFinishingRef) isFinishingRef.current = true;

  setAutoPlay?.(false);
  const finalKills = latestKillCounts || killCounts;
  const finalAssists = latestAssistCounts || assistCounts;
  const finalAlive = Array.isArray(finalSurvivors) ? finalSurvivors : [];
  const finalDead = Array.isArray(options?.finalDead) ? options.finalDead : dead;
  // React's phase-start closure can lag the engine's final second and day.
  const ending = options.ending || null;
  const finishedDay = Number(ending?.day ?? day ?? 0);
  const finishedMatchSec = Number(ending?.atSec ?? matchSec ?? 0);
  const winningTeam = getWinningTeam(finalAlive, finalKills, finalAssists);
  const winner = winningTeam?.representative || finalAlive[0];
  const participants = dedupeRuntimeParticipants([
    ...finalAlive,
    ...(Array.isArray(finalDead) ? finalDead : []),
  ]);
  const matchCfgForResult = getMatchConfig(settings);
  const totalTeamCount = new Set(
    participants.map((p) => String(p?.teamId || p?.matchTeamId || p?._id || p?.id || '').trim()).filter(Boolean)
  ).size;

  const winnerId = getRuntimeActorKey(winner);
  const myKills = winnerId ? Number(finalKills[winnerId] || 0) : 0;
  const myAssists = winnerId ? Number(finalAssists[winnerId] || 0) : 0;
  const isDevRunTainted = Boolean(devRunTainted);
  const lpRewardSummary = buildLpRewardSummary({
    getActorKey: getRuntimeActorKey,
    isDevRunTainted,
    participants,
    predictedWinnerId: winnerPredictionId,
    winner,
    winningTeam,
  });
  const projectedRewardLP = lpRewardSummary.totalLP;
  const clientRunId = `eh-${hashRunIdentity(JSON.stringify({
    day: finishedDay,
    eventCount: Array.isArray(runEvents) ? runEvents.length : 0,
    firstEvent: Array.isArray(runEvents) ? runEvents[0]?.at || runEvents[0]?.kind || '' : '',
    matchSec: finishedMatchSec,
    participantIds: participants.map((actor) => getRuntimeActorKey(actor)).filter(Boolean).sort(),
    runSeed: String(runSeed || ''),
    winnerId,
  }))}`;
  const topKillLeader = [...participants]
    .sort((a, b) => {
      const aId = getRuntimeActorKey(a);
      const bId = getRuntimeActorKey(b);
      return (Number(finalKills?.[bId] || 0) - Number(finalKills?.[aId] || 0)) ||
        (Number(finalAssists?.[bId] || 0) - Number(finalAssists?.[aId] || 0));
    })[0] || null;
  const winnerTeamAliveCount = winningTeam ? Math.max(0, Number(winningTeam?.aliveCount || winningTeam?.members?.length || 0)) : 0;
  const winnerTeamOriginalSize = winningTeam ? Math.max(winnerTeamAliveCount, Number(winningTeam?.originalSize || winnerTeamAliveCount || 1)) : 0;
  const winnerTeamMissingCount = Math.max(0, winnerTeamOriginalSize - winnerTeamAliveCount);
  const winnerTeamRosterNames = Array.isArray(winningTeam?.rosterNames) && winningTeam.rosterNames.length
    ? winningTeam.rosterNames
    : participants
      .filter((p) => winningTeam?.teamId && getActorTeamId(p) === winningTeam.teamId)
      .map((p) => String(p?.name || '').trim())
      .filter(Boolean);

  setWinner?.(winner);
  setIsGameOver?.(true);
  setShowResultModal?.(true);
  setResultSummary?.({
    ending,
    rewardLP: 0,
    projectedRewardLP,
    rewardBaseLP: 0,
    rewardPredictionBonusLP: 0,
    rewardStatus: 'unverified',
    winnerPrediction: {
      predictedId: lpRewardSummary.predictedWinnerId,
      predictedName: lpRewardSummary.predictedName,
      correct: lpRewardSummary.predictionCorrect,
      bonusLP: lpRewardSummary.predictionBonusLP,
    },
    myKills,
    myAssists,
    participantsCount: participants.length,
    saveStatus: isDevRunTainted
      ? { hallOfFame: 'skipped_devtools', localRun: 'skipped_devtools', userStats: 'skipped_devtools' }
      : { hallOfFame: winner ? 'pending' : 'skipped', localRun: 'pending', userStats: 'unverified' },
    userProgress: null,
    devRunTainted: isDevRunTainted,
    matchMode: matchCfgForResult.matchMode,
    teamSize: matchCfgForResult.teamSize,
    maxTeams: matchCfgForResult.maxTeams,
    teamCount: totalTeamCount,
    aliveTeamCount: getAliveTeams(finalAlive).length,
    winnerTeam: winningTeam
      ? {
          teamId: winningTeam.teamId,
          teamName: winningTeam.teamName,
          aliveCount: winnerTeamAliveCount,
          originalSize: winnerTeamOriginalSize,
          missingCount: winnerTeamMissingCount,
          capacity: Number(winningTeam?.capacity || matchCfgForResult.teamSize || winnerTeamOriginalSize || 1),
          rosterNames: winnerTeamRosterNames,
          members: winningTeam.members.map((member) => ({
            id: getRuntimeActorKey(member),
            name: member?.name,
            hp: Number(member?.hp || 0),
            teamSlot: Number(member?.matchTeamSlot || member?.teamSlot || 0),
          })),
        }
      : null,
    topKillLeader: topKillLeader
      ? {
          id: getRuntimeActorKey(topKillLeader),
          name: topKillLeader.name,
          kills: Number(finalKills?.[getRuntimeActorKey(topKillLeader)] || 0),
          assists: Number(finalAssists?.[getRuntimeActorKey(topKillLeader)] || 0),
        }
      : null,
  });

  if (winner) {
    const matchModeNow = normalizeMatchMode(settings?.matchMode);
    addLog?.(
      matchModeNow === 'solo'
        ? `🏆 게임 종료! 최후의 생존자: [${winner.name}]`
        : `🏆 게임 종료! 최후의 팀: ${winningTeam?.teamName || getActorTeamName(winner)} (생존 ${winnerTeamAliveCount}/${winnerTeamOriginalSize}) / 대표 생존자: [${winner.name}]`,
      'highlight'
    );
  } else {
    addLog?.('💀 생존자가 아무도 없습니다...', 'death');
  }

  // Capture synchronously before a guest return or account persistence awaits.
  // The replay task owns its separate storage status and never grants rewards.
  void actions.completeReplay?.();
  if (state.replayMode || state.evaluationMode) {
    setResultSummary?.((prev) => ({ ...prev, rewardLP: 0, projectedRewardLP: 0,
      rewardStatus: state.replayMode ? 'replay' : 'evaluation',
      saveStatus: { hallOfFame: 'skipped', localRun: 'skipped', userStats: 'skipped' } }));
    return;
  }

  if (isDevRunTainted) {
    addLog?.('개발자 도구 조작이 감지되어 명예의 전당 기록과 보상 지급을 건너뜁니다.', 'system');
    return;
  }

  const currentUser = getUser();
  const hasAuthenticatedUser = Boolean(currentUser?.username || currentUser?.id || currentUser?._id);
  if (!isCurrentSimulationOwner(state.runInput)) {
    addLog?.('경기 준비 후 계정이 바뀌었습니다. 다른 계정에 기록이나 보상을 적용하지 않습니다.', 'system');
    setResultSummary?.((prev) => ({ ...prev, projectedRewardLP: 0, rewardStatus: 'owner_changed',
      saveStatus: { hallOfFame: 'skipped', localRun: 'skipped', userStats: 'skipped' } }));
    return;
  }
  const eligibility = simulationRecordPolicy({ winnerId, participantCount: participants.length, guestMode: !hasAuthenticatedUser });
  const resultSession = captureAuthSession();
  const resultUserSnapshot = captureStoredUserSnapshot();
  try {
    const username = currentUser?.username || currentUser?.id || currentUser?._id || 'guest';
    saveLocalHallOfFameBackup(winner, finalKills, finalAssists, participants);

    if (winner) {
      writeHallOfFameState({ username }, (current) => {
        const nextHallOfFameState = { ...(current || {}), chars: { ...(current?.chars || {}) } };
        if (nextHallOfFameState._migratedFromPlayerV1) return nextHallOfFameState;
        try {
          const legacyRaw = localStorage.getItem(LEGACY_HOF_KEY);
          const legacy = legacyRaw ? JSON.parse(legacyRaw) : null;
          const legacyWins = Number(legacy?.wins?.[username] || 0);
          const legacyKills = Number(legacy?.kills?.[username] || 0);
          if (legacyWins > 0 || legacyKills > 0) {
            const wid = String(winner?._id ?? winner?.id ?? '');
            if (wid) {
              const entry = nextHallOfFameState.chars[wid] || { name: winner?.name || wid, wins: 0, kills: 0, assists: 0 };
              entry.wins = Number(entry.wins || 0) + legacyWins;
              entry.kills = Number(entry.kills || 0) + legacyKills;
              nextHallOfFameState.chars[wid] = entry;
            }
          }
        } catch {}
        nextHallOfFameState._migratedFromPlayerV1 = true;
        return nextHallOfFameState;
      }, { migratedLegacy: true });
    }

    if (winner) {
      const raw = localStorage.getItem(LEGACY_HOF_KEY);
      const data = raw ? JSON.parse(raw) : { wins: {}, kills: {} };
      if (!data.wins) data.wins = {};
      if (!data.kills) data.kills = {};
      const winnerKey = String(winner?._id ?? winner?.id ?? '');
      const kills = Number(finalKills?.[winnerKey] || 0);
      data.wins[username] = Number(data.wins[username] || 0) + 1;
      data.kills[username] = Number(data.kills[username] || 0) + kills;
      localStorage.setItem(LEGACY_HOF_KEY, JSON.stringify(data));
    }
    emitHallOfFameSync({ username }, { reason: 'finishGame' });
  } catch (error) {
    console.error('hall of fame sync failed', error);
  }

  const localRunResult = saveLocalSimulationRunBackup({
    clientRunId,
    finishedAt: Date.now(),
    runSeed,
    day: finishedDay,
    matchSec: finishedMatchSec,
    ending,
    matchMode: matchCfgForResult.matchMode,
    teamSize: matchCfgForResult.teamSize,
    winnerId,
    winnerName: winner?.name,
    winnerTeamId: winner ? (winningTeam?.teamId || getActorTeamId(winner)) : '',
    winnerTeamName: winner ? (winningTeam?.teamName || getActorTeamName(winner)) : '',
    participants,
    killCounts: finalKills,
    assistCounts: finalAssists,
    settings,
  }, undefined, resultSession.scope);
  setResultSummary?.((prev) => ({
    ...(prev || {}),
    eligibility,
    projectedRewardLP: eligibility.reward ? projectedRewardLP : 0,
    rewardStatus: !hasAuthenticatedUser ? 'local_unverified' : winner ? prev?.rewardStatus : 'no_winner',
    localRunId: localRunResult?.record?.clientRunId || '',
    saveStatus: {
      ...(prev?.saveStatus || {}),
      localRun: localRunResult.ok ? 'success' : 'error',
      ...(!winner ? { userStats: 'skipped' } : {}),
      ...(!hasAuthenticatedUser
        ? {
            hallOfFame: winner ? (localRunResult.ok ? 'local' : 'error') : 'skipped',
            userStats: localRunResult.ok ? 'local' : 'error',
          }
        : {}),
    },
  }));

  if (!hasAuthenticatedUser) {
    addLog?.(
      localRunResult.ok
        ? '💾 비로그인 완주 기록과 참가 로스터·설정을 이 브라우저에 저장했습니다.'
        : '⚠️ 비로그인 완주 기록을 브라우저에 저장하지 못했습니다.',
      localRunResult.ok ? 'system' : 'death'
    );
    return;
  }

  actions.onResultReady?.();
  let retryAccountSave = null;
  function reportAccountFailure() {
    if (actions.isCurrentRun && !actions.isCurrentRun()) return;
    const current = isCurrentAuthSession(resultSession);
    addLog?.(!current ? '계정이 바뀌었거나 세션이 만료되어 정산을 확인할 수 없습니다.'
      : localRunResult.ok ? '⚠️ 서버 경기 기록 저장 실패 · 로컬 완주 기록은 유지됩니다.'
        : '⚠️ 서버와 로컬 경기 기록 저장에 모두 실패했습니다.', 'death');
    setResultSummary?.((prev) => ({
      ...prev, rewardStatus: current ? 'save_failed' : 'owner_changed',
      retryAccountSave: current ? retryAccountSave : null,
      saveStatus: { ...(prev?.saveStatus || {}), hallOfFame: 'error', userStats: 'error' },
    }));
  }
  try {
    if (winner) {
      const aliveIds = new Set(finalAlive.map((actor) => getRuntimeActorKey(actor)).filter(Boolean));
      const compactParticipants = participants.map((participant) => {
        const id = getRuntimeActorKey(participant);
        return {
          _id: id,
          id,
          charId: id,
          name: String(participant?.name || participant?.nickname || participant?.charName || id || 'Unknown'),
          killCount: Number(finalKills?.[id] || 0),
          assistCount: Number(finalAssists?.[id] || 0),
          alive: aliveIds.has(id),
          teamId: getActorTeamId(participant),
          teamName: getActorTeamName(participant),
          teamSlot: Number(participant?.matchTeamSlot || participant?.teamSlot || 0),
          rosterIds: Array.isArray(participant?.matchTeamRosterIds) ? participant.matchTeamRosterIds : [],
          rosterNames: Array.isArray(participant?.matchTeamRosterNames) ? participant.matchTeamRosterNames : [],
        };
      });
      const compactFullLogs = (Array.isArray(fullLogsRef?.current) ? fullLogsRef.current : [])
        .slice(-350)
        .map((line) => String(line || '').slice(0, 600));
      // 서버가 전적·LP를 한 번에 반영합니다. LP 금액은 서버 규칙으로만 계산되며
      // (기본 50 + 승자 예측 성공 100), 여기서 보내는 값은 예측 대상뿐입니다.
      const applyGameEndReceipt = (res) => {
        if (!isCurrentAuthSession(resultSession)) { reportAccountFailure(); return; }
        if (!res || (res.clientRunId && res.clientRunId !== clientRunId)) throw new Error('경기 영수증을 확인할 수 없습니다.');
        const lpApplied = Math.max(0, Number(res?.lpEarnedApplied || 0));
        const breakdown = res?.lpBreakdown || {};
        if (res?.user && typeof res.user === 'object') {
          const applied = isCurrentStoredUserSnapshot(resultUserSnapshot)
            ? updateStoredUser((storedUser) => mergeStoredUserProgress(storedUser, res.user), { session: resultSession })
            : null;
          // A concurrent session refresh or another receipt may retire this
          // snapshot without changing accounts. Fetch fresh progress rather
          // than leave the header stale or apply an older account's receipt.
          if (!applied && getUser()) void refreshStoredAuthSession().catch(() => {});
        }
        // The account receipt remains valid after a new match starts, but its
        // logs and result panel belong only to the finished originating run.
        if (actions.isCurrentRun && !actions.isCurrentRun()) return;
        addLog?.(
          res?.duplicate
            ? `✅ 이미 저장된 경기입니다 · LP +${lpApplied} (중복 지급 없음)`
            : `💾 [전적 저장 완료] LP +${lpApplied} 획득 (${formatLpRewardBreakdown({ baseLP: breakdown.base, predictionBonusLP: breakdown.predictionBonus })})${typeof res?.user?.lp === 'number' ? ` (현재 총 LP: ${res.user.lp})` : ''}`,
          'system'
        );
        setResultSummary?.((prev) => ({
          ...(prev || {}),
          rewardLP: lpApplied,
          rewardBaseLP: Number(breakdown.base || 0),
          rewardPredictionBonusLP: Number(breakdown.predictionBonus || 0),
          rewardStatus: res?.rewardStatus || 'client_reported',
          retryAccountSave: null,
          eligibility: res.eligibility || eligibility,
          receiptDuplicate: Boolean(res.duplicate),
          receiptId: res.gameLogId || '',
          userProgress: res?.user
            ? { lp: Number(res.user.lp || 0), credits: Number(res.user.credits || 0), statistics: res.user.statistics || {} }
            : prev?.userProgress || null,
          saveStatus: { ...(prev?.saveStatus || {}), hallOfFame: 'success', userStats: 'success' },
        }));
      };
      const compactRunEvents = (Array.isArray(runEvents) ? runEvents : [])
        .slice(-1500)
        .map((event) => {
          if (!event || typeof event !== 'object') return null;
          const out = {};
          [
            'kind',
            'subkind',
            'who',
            'whoId',
            'whoName',
            'name',
            'source',
            'sourceKind',
            'src',
            'itemId',
            'itemName',
            'qty',
            'tier',
            'chosen',
            'reason',
            'outcome',
            'objectiveType',
            'objectiveSubkind',
            'zoneId',
            'from',
            'to',
            'fromMapId',
            'toMapId',
            'toZoneId',
            'chaserId',
            'chaserName',
            'skill',
            'slot',
            'phase',
            'mode',
            'movementMode',
            'movementDistance',
            'requestedDistance',
            'actualDistance',
            'castId',
            'equipmentEffectId', 'effectId', 'effectKind', 'stage', 'delaySec', 'dueAtSec', 'cooldownUntil', 'radius', 'baseDamage',
            'centerPosition', 'targetPosition',
            'targetId',
            'combatSpaceId',
            'stoppedAtTarget',
            'clipped',
            'heal', 'satiety', 'remainingQty', 'effects',
            'damage',
            'a',
            'b',
            'winner',
            'lethal',
            'health',
            'receiptVersion', 'actionKey', 'actionType', 'paidCost', 'gainedCredits', 'receivedQty',
            'consumed', 'beforeCredits', 'afterCredits',
            'hpDamage',
            'absorbed',
            'hpBefore',
            'hpAfter',
            'maxHpBefore',
            'maxHpAfter',
            'teamId',
            'teamName',
            'participants',
            'aliveCount',
            'protectedCount',
            'status',
            'previousStatus',
            'resourceName',
            'resourceCost',
            'resourceGain',
            'resourceAfter',
            'delta',
            'before',
            'after',
            'maxValue',
            'pEscape',
            'pChase',
            'pCatch',
            'preDamage',
            'tacUsed',
            'fatal',
            'escaped',
            'caught',
          ].forEach((key) => {
            if (event[key] !== undefined) out[key] = event[key];
          });
          if (event.at && typeof event.at === 'object') out.at = { day: event.at.day, phase: event.at.phase, sec: event.at.sec };
          if (Array.isArray(event.blockedReasons)) out.blockedReasons = event.blockedReasons.slice(0, 6).map(String);
          if (event.tacticalEffect) {
            const receipt = readTacticalEffectReceipt(event);
            if (receipt) {
              if (typeof event.opponentId === 'string') out.opponentId = event.opponentId.slice(0, 180);
              out.tacticalEffect = Object.fromEntries([
                'schema', 'level', 'hpBefore', 'hpAfter', 'hpSpent', 'hpRecovered', 'cooldownBefore', 'cooldownUntil',
                'damageBefore', 'damageAfter', 'damagePrevented', 'damageAdded', 'existingShieldAbsorbed',
                'movementDistance', 'lethalPrevented',
              ].map((key) => [key, receipt[key]]));
            }
          }
          return out;
        })
        .filter(Boolean);
      const payload = {
        clientRunId,
        expectedUserId: currentUser.id || currentUser._id,
        engineVersion: state.runInput?.engineVersion || '',
        winnerId,
        winnerTeamId: winningTeam?.teamId || getActorTeamId(winner),
        matchMode: matchCfgForResult.matchMode,
        teamSize: matchCfgForResult.teamSize,
        killCounts: finalKills,
        assistCounts: finalAssists,
        fullLogs: compactFullLogs,
        runEvents: compactRunEvents,
        participants: compactParticipants,
        predictedWinnerId: lpRewardSummary.predictedWinnerId,
        devRunTainted: false,
      };
      let busy = false;
      let applied = false;
      retryAccountSave = async () => {
        if (busy || applied || (actions.isCurrentRun && !actions.isCurrentRun())) return;
        if (!isCurrentAuthSession(resultSession)) { reportAccountFailure(); return; }
        busy = true;
        try {
          const receipt = await apiPost('/game/end', payload);
          applyGameEndReceipt(receipt);
          applied = true;
        } catch {
          reportAccountFailure();
        } finally { busy = false; }
      };
      await retryAccountSave();
    }
  } catch {
    reportAccountFailure();
  }
}
