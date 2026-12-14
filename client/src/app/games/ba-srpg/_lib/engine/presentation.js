import { MISSION_EVENTS, OBSTACLES, COVER } from '../baSrpgData.js';
import { normalizeState, normalizeBattle, createMissionObjective, getMission } from '../baSrpgState.js';
import { difficultyLabel } from './progression.js';
import { missionStarTargetTurn, missionStarResult } from './missionRewards.js';
import { enemyPattern, enemyPatternReady } from './enemyPhase.js';
import { tacticalSkillRows } from './playerTurn.js';
import { getBattleForecast } from './forecast.js';
import {
  battlePower, getCampaignReport, getCampaignExpansionReport, expectedMissionRewardText,
  operationRiskLabel, getOperationBriefing,
} from './campaign.js';

export function getBattleMissionOverlay(state, sources = {}) {
  const current = normalizeState(state);
  const battle = normalizeBattle(current.battle, current.selectedStudentIds);
  const mission = getMission(battle.missionId);
  const campaign = sources.campaign ?? getCampaignReport(current);
  const campaignRow = campaign.missionRows.find((row) => row.id === mission.id) || {};
  const operation = sources.operation ?? getOperationBriefing(current, { campaign });
  const operationRow = operation.missionRows.find((row) => row.id === mission.id) || {};
  const forecast = sources.forecast ?? getBattleForecast(current);
  const targetTurn = missionStarTargetTurn(mission);
  const turn = Math.max(1, Math.floor(Number(battle.turn || 1)));
  const remainingTurns = Math.max(0, targetTurn - turn);
  const units = Array.isArray(battle.units) ? battle.units : [];
  const enemies = Array.isArray(battle.enemies) ? battle.enemies : [];
  const aliveUnitCount = units.filter((unit) => Number(unit.hp || 0) > 0).length;
  const aliveEnemyCount = enemies.filter((enemy) => Number(enemy.hp || 0) > 0).length;
  const objective = battle.objective || createMissionObjective(mission.id);
  const triggeredEventIds = new Set(battle.triggeredEventIds || []);
  const eventRows = (MISSION_EVENTS[mission.id] || []).map((event) => ({
    id: event.id,
    label: event.label,
    detail: event.detail,
    turn: Number(event.turn || 1),
    kind: event.kind,
    action: event.action,
    cue: event.cue,
    triggered: triggeredEventIds.has(event.id),
    due: !triggeredEventIds.has(event.id) && Number(event.turn || 1) <= turn,
  }));
  const enemyPatternRows = enemies
    .filter((enemy) => enemy.hp > 0)
    .map((enemy) => {
      const pattern = enemyPattern(enemy);
      return pattern ? {
        id: `${enemy.id}-${pattern.id}`,
        enemyId: enemy.id,
        enemyName: enemy.name,
        patternId: pattern.id,
        name: pattern.name,
        detail: pattern.detail,
        interval: pattern.interval,
        action: pattern.action,
        cue: pattern.cue,
        ready: enemyPatternReady(enemy, battle),
        nextTurn: Number(battle.turn || 1) + ((pattern.interval - (Number(battle.turn || 1) % pattern.interval)) % pattern.interval),
      } : null;
    })
    .filter(Boolean);
  const rangedThreats = enemies
    .filter((enemy) => Number(enemy.hp || 0) > 0)
    .map((enemy) => ({
      id: enemy.id,
      name: enemy.name,
      range: Number(enemy.range || 1),
      atk: Number(enemy.atk || 0),
      hp: Number(enemy.hp || 0),
      priority: Number(enemy.range || 1) * 12 + Number(enemy.atk || 0) + Number(enemy.hp || 0) * 0.15,
    }))
    .sort((a, b) => b.priority - a.priority || b.range - a.range)
    .slice(0, 3);
  const starResult = missionStarResult(mission, battle);
  const fastClearDone = battle.phase === 'cleared' ? starResult.fastClear : turn <= targetTurn;
  const allSurvivedDone = battle.phase === 'cleared' ? starResult.allSurvived : aliveUnitCount === units.length;
  const headline = `${mission.name} · ${difficultyLabel(mission.difficulty)} · ${battle.phase === 'player' ? `${turn}턴 진행` : battle.phase}`;
  const turnTone = battle.phase === 'cleared'
    ? '완료'
    : remainingTurns <= 0
      ? '초과'
      : remainingTurns <= 2
        ? '압박'
        : '여유';
  const starRows = [
    {
      id: 'clear',
      label: '클리어',
      value: battle.phase === 'cleared' ? '완료' : `${aliveEnemyCount}/${enemies.length} 적 생존`,
      done: battle.phase === 'cleared',
    },
    {
      id: 'survive',
      label: '전원 생존',
      value: `${aliveUnitCount}/${units.length}`,
      done: allSurvivedDone,
    },
    {
      id: 'fast',
      label: `${targetTurn}턴 이내`,
      value: `${turn}턴 · ${turnTone}`,
      done: fastClearDone,
    },
  ];
  const recommendations = [];
  if (battle.phase === 'cleared') {
    recommendations.push(`별 ${starResult.stars}/3. ${starResult.fastClear ? '턴 조건까지 충족했습니다.' : `${targetTurn}턴 조건은 다음 재도전 목표입니다.`}`);
  } else {
    if (!objective.captured) recommendations.push(`${objective.label}: (${objective.x + 1},${objective.y + 1}) 목표 칸에 학생을 이동시키십시오.`);
    const nextEvent = eventRows.find((event) => !event.triggered);
    if (nextEvent) recommendations.push(`${nextEvent.turn}턴 사건 예고: ${nextEvent.label}. ${nextEvent.detail}`);
    if (remainingTurns <= 2 && aliveEnemyCount > 0) recommendations.push(`턴 조건이 빡빡합니다. 남은 적 ${aliveEnemyCount}명을 먼저 줄이세요.`);
    if (forecast.bestAction?.enabled) recommendations.push(`즉시 행동: ${forecast.bestAction.label} - ${forecast.bestAction.title}.`);
    if (forecast.highThreatCount > 0) recommendations.push(`고위험 아군 ${forecast.highThreatCount}명 보호가 우선입니다.`);
    if (operationRow.powerGap < 0) recommendations.push(`권장 전투력보다 ${Math.abs(operationRow.powerGap)} 낮습니다. 붕대/엄폐를 적극 활용하세요.`);
    if (rangedThreats[0]?.range >= 4) recommendations.push(`${rangedThreats[0].name}의 사거리 ${rangedThreats[0].range}을 먼저 의식하세요.`);
  }
  if (!recommendations.length) recommendations.push(mission.caution || '현재 임무 주의사항을 확인하세요.');

  return {
    headline,
    objective: mission.objective,
    caution: mission.caution,
    region: mission.region,
    difficultyLabel: difficultyLabel(mission.difficulty),
    targetTurn,
    turn,
    remainingTurns,
    turnTone,
    recommendedPower: Number(mission.recommendedPower || 0),
    currentPower: sources.power ?? battlePower(current),
    powerGap: Number(campaignRow.powerGap ?? operationRow.powerGap ?? 0),
    successPct: Number(operationRow.successPct || 0),
    riskLabel: operationRow.riskLabel || operationRiskLabel(operationRow.successPct || 0, false),
    rewardText: operationRow.rewardText || expectedMissionRewardText(mission),
    enemyCount: enemies.length,
    aliveEnemyCount,
    aliveUnitCount,
    unitCount: units.length,
    coverCount: COVER.size,
    obstacleCount: OBSTACLES.size,
    objectiveStatus: {
      ...objective,
      positionText: `(${objective.x + 1},${objective.y + 1})`,
      stateLabel: objective.captured ? '확보 완료' : '확보 필요',
    },
    eventRows,
    enemyPatternRows,
    starRows,
    threatRows: rangedThreats,
    recommendations: [...new Set(recommendations)].slice(0, 4),
  };
}

function latestPresentationCue(current, battle) {
  const latestLine = String(battle.lastResult || current.log?.[0] || '').trim();
  const phaseLabel = battle.phase === 'player'
    ? '플레이어 턴'
    : battle.phase === 'enemy'
      ? '적 턴'
      : battle.phase === 'cleared'
        ? '임무 클리어'
        : battle.phase === 'failed'
          ? '임무 실패'
          : '전투 대기';

  if (!latestLine) {
    return {
      title: phaseLabel,
      detail: '아직 표시할 행동 결과가 없습니다. 첫 행동 후 이 영역에 결과 컷이 고정됩니다.',
      tone: 'standby',
    };
  }
  if (latestLine.includes('격파') || latestLine.includes('클리어') || latestLine.includes('승리')) {
    return {
      title: '결정타 컷',
      detail: latestLine,
      tone: 'finish',
    };
  }
  if (latestLine.includes('빗나감')) {
    return {
      title: '회피 컷',
      detail: latestLine,
      tone: 'miss',
    };
  }
  if (latestLine.includes('[오버워치]') || latestLine.includes('오버워치')) {
    return {
      title: latestLine.includes('[오버워치]') ? '반응 사격 컷' : '감시 태세 컷',
      detail: latestLine,
      tone: 'overwatch',
    };
  }
  if (latestLine.includes('연막')) {
    return {
      title: '연막 전개 컷',
      detail: latestLine,
      tone: 'smoke',
    };
  }
  if (latestLine.includes('엄폐 파괴')) {
    return {
      title: '엄폐 파괴 컷',
      detail: latestLine,
      tone: 'breach',
    };
  }
  if (latestLine.includes('사기 고양') || latestLine.includes('표식') || latestLine.includes('제압 사격')) {
    return {
      title: latestLine.includes('사기 고양') ? '강화 컷' : '약화 컷',
      detail: latestLine,
      tone: latestLine.includes('사기 고양') ? 'buff' : 'debuff',
    };
  }
  if (latestLine.includes('HP +') || latestLine.includes('붕대') || latestLine.includes('처치')) {
    return {
      title: '회복 컷',
      detail: latestLine,
      tone: 'support',
    };
  }
  if (latestLine.includes('보호막') || latestLine.includes('방어')) {
    return {
      title: '방어 컷',
      detail: latestLine,
      tone: 'guard',
    };
  }
  if (latestLine.includes('이동')) {
    return {
      title: '이동 컷',
      detail: latestLine,
      tone: 'move',
    };
  }
  if (latestLine.includes('피해') || latestLine.includes('공격') || latestLine.includes('스킬')) {
    return {
      title: '공격 컷',
      detail: latestLine,
      tone: 'attack',
    };
  }
  return {
    title: phaseLabel,
    detail: latestLine,
    tone: 'standby',
  };
}

export function getBattlePresentationReport(state, sources = {}) {
  const current = normalizeState(state);
  const battle = normalizeBattle(current.battle, current.selectedStudentIds);
  const skills = sources.skills ?? tacticalSkillRows(current);
  const forecast = sources.forecast ?? getBattleForecast(current);
  const expansion = sources.expansion ?? getCampaignExpansionReport(current);
  const latestCue = latestPresentationCue(current, battle);
  const usableSkills = skills.filter((skill) => skill.canUse);
  const skillNames = skills.slice(0, 3).map((skill) => skill.name).join(' / ');
  const highRiskRows = forecast.unitThreats.filter((unit) => unit.riskScore >= 70 || unit.lethal);
  const warnBalanceRows = expansion.balanceRows.filter((row) => row.tone === 'warn');

  const presentationRows = [
    {
      id: 'action-result',
      label: '행동 결과 고정',
      value: latestCue.title,
      detail: latestCue.detail,
      ready: Boolean(latestCue.title),
    },
    {
      id: 'skill-cut-in',
      label: '스킬 컷인',
      value: `${skills.length}종 · 사용 가능 ${usableSkills.length}종`,
      detail: skillNames ? `대표 스킬: ${skillNames}` : '스킬 데이터가 없습니다.',
      ready: skills.length >= 3,
    },
    {
      id: 'enemy-forecast',
      label: '적 턴 예고',
      value: `${forecast.enemyPlans.length}개 행동 · ${forecast.threatLevel}`,
      detail: forecast.enemyPlans[0]
        ? `${forecast.enemyPlans[0].enemyName} → ${forecast.enemyPlans[0].targetName}`
        : '현재 예고할 적 행동이 없습니다.',
      ready: forecast.enemyPlans.length > 0 && forecast.unitThreats.length > 0,
    },
    {
      id: 'campaign-balance',
      label: '장기 밸런스 감사',
      value: `${expansion.readinessPct}% · 점검 ${warnBalanceRows.length}건`,
      detail: expansion.headline,
      ready: expansion.chapterRows.length >= 3 && expansion.enemyPatterns.length >= 6 && expansion.balanceRows.length >= 4,
    },
  ];
  const readyRows = presentationRows.filter((row) => row.ready).length;
  const completionPct = Math.round((readyRows / Math.max(1, presentationRows.length)) * 100);
  const recommendations = [];
  if (usableSkills.length) recommendations.push(`${usableSkills[0].name} 컷인을 우선 표시할 수 있습니다.`);
  if (highRiskRows.length) recommendations.push(`${highRiskRows[0].unitName} 위험 컷을 먼저 띄우는 구성이 좋습니다.`);
  if (warnBalanceRows.length) recommendations.push(`${warnBalanceRows[0].label} 항목은 장기 튜닝 점검 대상으로 유지됩니다.`);
  if (!recommendations.length) recommendations.push('현재 전투 연출, 위협 예고, 장기 밸런스 감사가 모두 연결되어 있습니다.');

  return {
    completionPct,
    ready: completionPct >= 100,
    headline: `${latestCue.title} · 연출 감사 ${completionPct}% · 위협 ${forecast.threatLevel}`,
    cutInTone: latestCue.tone,
    latestCue,
    presentationRows,
    recommendations: [...new Set(recommendations)].slice(0, 4),
  };
}
