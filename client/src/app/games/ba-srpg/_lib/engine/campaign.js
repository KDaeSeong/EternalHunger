import { MISSIONS, MAX_FORMATION_SIZE } from '../baSrpgData.js';
import { normalizeState, normalizeFormationIds, difficultyRule, clamp } from '../baSrpgState.js';
import {
  difficultyLabel, missionChapter, difficultyUnlockState, missionLockInfo, itemName, itemCount,
} from './progression.js';
import { weaponBonus } from './battleRules.js';
import { questRows } from './town.js';
import { missionStarTargetTurn } from './missionRewards.js';

export function battlePower(state) {
  const current = normalizeState(state);
  const bonus = weaponBonus(current);
  return current.battle.units.reduce((sum, unit) => sum + Math.max(0, Number(unit.hp || 0)) + Number(unit.atk || 0) * 4 + Number(unit.def || 0) * 2, 0)
    + bonus.atk * 12
    + bonus.acc * 3;
}

export function getCampaignReport(state, sources = {}) {
  const current = normalizeState(state);
  const power = sources.power ?? battlePower(current);
  const completedSet = new Set(current.completedMissionIds || []);
  const difficultyState = difficultyUnlockState(current);
  const missionRows = MISSIONS.map((mission, index) => {
    const result = current.missionResults?.[mission.id] || {};
    const cleared = completedSet.has(mission.id) || Number(result.clears || 0) > 0;
    const bestStars = Math.max(0, Math.min(3, Number(result.bestStars || 0)));
    const lockInfo = missionLockInfo(current, mission, index);
    const powerGap = power - Number(mission.recommendedPower || 0);
    return {
      ...mission,
      chapter: missionChapter(mission, index),
      order: index + 1,
      cleared,
      locked: lockInfo.locked,
      lockReason: lockInfo.reason,
      recommended: !cleared && !lockInfo.locked,
      bestStars,
      bestTurn: Number(result.bestTurn || 0),
      targetTurn: Number(result.targetTurn || missionStarTargetTurn(mission)),
      allSurvived: Boolean(result.allSurvived),
      fastClear: Boolean(result.fastClear),
      powerGap,
      difficultyLabel: difficultyLabel(mission.difficulty),
      statusLabel: cleared ? `★${bestStars}/3` : lockInfo.locked ? '잠김' : powerGap >= 0 ? '추천' : '전력 부족',
    };
  });
  const clearedCount = missionRows.filter((row) => row.cleared).length;
  const starTotal = missionRows.reduce((sum, row) => sum + row.bestStars, 0);
  const starMax = missionRows.length * 3;
  const nextMission = missionRows.find((row) => row.recommended) || missionRows.find((row) => !row.cleared && !row.locked) || missionRows[0];
  const hardUnlocked = difficultyState.hardUnlocked;
  const veryHardUnlocked = difficultyState.veryHardUnlocked;
  const recommendations = [];
  if (nextMission && !nextMission.cleared) {
    recommendations.push(`${nextMission.name} 진행`);
    if (nextMission.powerGap < 0) recommendations.push(`권장 전투력까지 ${Math.abs(nextMission.powerGap)} 보강`);
  }
  if (Number(current.inventory.con_bandage || 0) <= 0) recommendations.push('상점/의뢰로 붕대 확보');
  if (missionRows.some((row) => row.cleared && row.bestStars < 3)) recommendations.push('클리어 임무 3성 재도전');
  if (!hardUnlocked) recommendations.push(`Hard 해금까지 챕터1 별 ${difficultyState.hardStarsNeeded}개`);
  else if (!veryHardUnlocked) recommendations.push('VeryHard 해금까지 Hard 임무 클리어');
  if (!recommendations.length) recommendations.push('다음 챕터 데이터 확장 대기');

  return {
    clearedCount,
    totalMissions: missionRows.length,
    starTotal,
    starMax,
    progressPct: missionRows.length ? Math.round((clearedCount / missionRows.length) * 100) : 0,
    hardUnlocked,
    veryHardUnlocked,
    chapterOneStars: difficultyState.chapterOneStars,
    hardStarsNeeded: difficultyState.hardStarsNeeded,
    veryHardRequirementText: difficultyState.veryHardRequirementText,
    nextMissionId: nextMission?.id || '',
    nextMissionName: nextMission?.name || '-',
    headline: `${clearedCount}/${missionRows.length}개 임무 클리어, 별 ${starTotal}/${starMax}. ${hardUnlocked ? (veryHardUnlocked ? 'VeryHard 해금 조건을 충족했습니다.' : 'Hard 해금 조건을 충족했습니다.') : '별을 모아 Hard 해금을 노리세요.'}`,
    recommendations: [...new Set(recommendations)].slice(0, 4),
    missionRows,
  };
}

function enemyPatternLabel(enemy) {
  if (Number(enemy.hp || 0) >= 90) return '보스';
  if (Number(enemy.range || 0) >= 5) return '초장거리';
  if (Number(enemy.range || 0) >= 4) return '저격';
  if (Number(enemy.def || 0) >= 7) return '장갑';
  if (Number(enemy.move || 0) >= 4) return '기동';
  if (Number(enemy.range || 0) >= 3) return '사격';
  return '강습';
}

export function getCampaignExpansionReport(state, sources = {}) {
  const current = normalizeState(state);
  const campaign = sources.campaign ?? getCampaignReport(current);
  const power = sources.power ?? battlePower(current);
  const chapterMap = new Map();
  campaign.missionRows.forEach((mission) => {
    const key = Number(mission.chapter || 1);
    const row = chapterMap.get(key) || {
      chapter: key,
      missions: [],
      cleared: 0,
      stars: 0,
      starMax: 0,
      locked: 0,
      recommendedPowerMax: 0,
    };
    row.missions.push(mission);
    row.cleared += mission.cleared ? 1 : 0;
    row.stars += Number(mission.bestStars || 0);
    row.starMax += 3;
    row.locked += mission.locked ? 1 : 0;
    row.recommendedPowerMax = Math.max(row.recommendedPowerMax, Number(mission.recommendedPower || 0));
    chapterMap.set(key, row);
  });

  const chapterRows = [...chapterMap.values()].sort((a, b) => a.chapter - b.chapter).map((row) => {
    const progressPct = row.missions.length ? Math.round((row.cleared / row.missions.length) * 100) : 0;
    const starPct = row.starMax ? Math.round((row.stars / row.starMax) * 100) : 0;
    const nextMission = row.missions.find((mission) => !mission.cleared && !mission.locked)
      || row.missions.find((mission) => !mission.cleared)
      || row.missions[row.missions.length - 1];
    return {
      ...row,
      progressPct,
      starPct,
      nextMissionName: nextMission?.name || '-',
      status: progressPct >= 100 ? '완료' : row.locked >= row.missions.length ? '잠김' : progressPct > 0 ? '진행' : '대기',
      powerGap: power - row.recommendedPowerMax,
      difficultyText: [...new Set(row.missions.map((mission) => mission.difficultyLabel))].join(' / '),
    };
  });

  const patternMap = new Map();
  MISSIONS.forEach((mission, index) => {
    const chapter = missionChapter(mission, index);
    (mission.enemies || []).forEach((enemy) => {
      const label = enemyPatternLabel(enemy);
      const row = patternMap.get(label) || {
        label,
        count: 0,
        chapters: new Set(),
        examples: [],
        maxRange: 0,
        maxMove: 0,
        maxDef: 0,
      };
      row.count += 1;
      row.chapters.add(chapter);
      row.maxRange = Math.max(row.maxRange, Number(enemy.range || 0));
      row.maxMove = Math.max(row.maxMove, Number(enemy.move || 0));
      row.maxDef = Math.max(row.maxDef, Number(enemy.def || 0));
      if (row.examples.length < 3) row.examples.push(enemy.name);
      patternMap.set(label, row);
    });
  });
  const enemyPatterns = [...patternMap.values()]
    .map((row) => ({
      ...row,
      chapters: [...row.chapters].sort((a, b) => a - b),
      chapterText: [...row.chapters].sort((a, b) => a - b).map((chapter) => `CH.${chapter}`).join(', '),
      examplesText: row.examples.join(', '),
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'ko-KR'));

  const difficultyCounts = campaign.missionRows.reduce((acc, mission) => {
    const key = mission.difficultyLabel;
    acc[key] = Number(acc[key] || 0) + 1;
    return acc;
  }, {});
  const chapterThree = chapterRows.find((row) => row.chapter === 3);
  const nextChapter = chapterRows.find((row) => row.progressPct < 100) || chapterRows[chapterRows.length - 1];
  const patternCoveragePct = Math.min(100, Math.round((enemyPatterns.length / 6) * 100));
  const chapterCoveragePct = Math.min(100, Math.round((chapterRows.length / 3) * 100));
  const readinessPct = Math.round(clamp(
    campaign.progressPct * 0.26
      + (campaign.starMax ? (campaign.starTotal / campaign.starMax) * 100 : 0) * 0.22
      + chapterCoveragePct * 0.18
      + patternCoveragePct * 0.18
      + Math.min(100, power / Math.max(1, Number(nextChapter?.recommendedPowerMax || 1)) * 100) * 0.16,
    0,
    100,
  ));

  const balanceRows = [
    {
      id: 'chapter-coverage',
      label: '챕터 커버리지',
      value: `${chapterRows.length}개 챕터`,
      detail: `현재 최고 챕터는 CH.${Math.max(...chapterRows.map((row) => row.chapter))}이며 CH.3 임무 ${chapterThree?.missions.length || 0}개가 포함됩니다.`,
      tone: chapterRows.length >= 3 ? 'good' : 'warn',
    },
    {
      id: 'difficulty-ladder',
      label: '난이도 사다리',
      value: Object.entries(difficultyCounts).map(([key, count]) => `${key} ${count}`).join(' / '),
      detail: `Easy/Normal에서 Hard/VeryHard까지 순차 해금됩니다.`,
      tone: campaign.hardUnlocked || campaign.veryHardUnlocked ? 'good' : 'normal',
    },
    {
      id: 'enemy-patterns',
      label: '적 패턴 다양성',
      value: `${enemyPatterns.length}종`,
      detail: enemyPatterns.slice(0, 4).map((row) => `${row.label} ${row.count}`).join(' / '),
      tone: enemyPatterns.length >= 6 ? 'good' : 'warn',
    },
    {
      id: 'power-curve',
      label: '전투력 곡선',
      value: `${power.toLocaleString('ko-KR')} / ${nextChapter?.recommendedPowerMax || 0}`,
      detail: nextChapter?.powerGap >= 0 ? `${nextChapter.status} 구간 권장 전투력을 충족합니다.` : `CH.${nextChapter?.chapter || 1} 최고 권장 전투력까지 ${Math.abs(nextChapter?.powerGap || 0)} 보강이 필요합니다.`,
      tone: (nextChapter?.powerGap || 0) >= 0 ? 'good' : 'warn',
    },
  ];
  const recommendations = [];
  if (chapterThree && chapterThree.progressPct < 100) recommendations.push(`CH.3 ${chapterThree.nextMissionName} 진행`);
  if (balanceRows.some((row) => row.id === 'power-curve' && row.tone === 'warn')) recommendations.push('장비 제작/상점/의뢰로 전투력 보강');
  if (campaign.missionRows.some((row) => row.cleared && row.bestStars < 3)) recommendations.push('기존 임무 3성 보강으로 별 총량 확보');
  if (!campaign.veryHardUnlocked) recommendations.push('VeryHard 해금 조건 확보');
  if (!recommendations.length) recommendations.push('CH.3 파밍과 전투 예측 기반 최적 턴 단축');

  return {
    headline: `${chapterRows.length}개 챕터 · 적 패턴 ${enemyPatterns.length}종 · 확장 준비도 ${readinessPct}%`,
    readinessPct,
    chapterRows,
    enemyPatterns,
    balanceRows,
    recommendations: [...new Set(recommendations)].slice(0, 4),
  };
}

export function expectedMissionRewardText(mission) {
  const rule = difficultyRule(mission.difficulty);
  const dropPassMul = 1 + Math.max(0, Number(rule.extraDropRolls || 0)) * 0.45;
  return (mission.rewards || []).map((reward) => {
    const min = Number(reward.qtyMin || 0);
    const max = Math.max(min, Number(reward.qtyMax || min));
    const expectedQty = ((min + max) / 2) * Number(reward.chance || 0) * dropPassMul;
    const qtyText = expectedQty >= 1 ? expectedQty.toFixed(1).replace(/\.0$/, '') : '<1';
    return `${itemName(reward.itemId)} ${qtyText}`;
  }).join(' · ') || '보상 없음';
}

export function operationRiskLabel(successPct, locked) {
  if (locked) return '잠김';
  if (successPct >= 82) return '안정';
  if (successPct >= 64) return '권장';
  if (successPct >= 45) return '주의';
  return '위험';
}

function operationSuccessPct(current, mission, power) {
  if (mission.locked) return 0;
  const powerRatio = power / Math.max(1, Number(mission.recommendedPower || 1));
  const formationBonus = normalizeFormationIds(current.selectedStudentIds).length >= MAX_FORMATION_SIZE ? 5 : -8;
  const bandageBonus = Number(current.inventory.con_bandage || 0) > 0 ? 4 : -7;
  const weaponBonusValue = current.weaponUid ? 5 : 0;
  const difficultyPenalty = {
    easy: 0,
    normal: 4,
    hard: 10,
    veryhard: 16,
  }[difficultyRule(mission.difficulty).id] || 4;
  return Math.round(clamp(55 + (powerRatio - 1) * 58 + formationBonus + bandageBonus + weaponBonusValue - difficultyPenalty, 5, 96));
}

function operationPrepList(current, missionRow, successPct) {
  const items = [];
  if (missionRow.locked) items.push(missionRow.lockReason);
  if (!missionRow.locked && missionRow.powerGap < 0) items.push(`전투력 ${Math.abs(missionRow.powerGap)} 보강`);
  if (normalizeFormationIds(current.selectedStudentIds).length < MAX_FORMATION_SIZE) items.push(`편성 ${MAX_FORMATION_SIZE}명 채우기`);
  if (Number(current.inventory.con_bandage || 0) <= 0) items.push('붕대 확보');
  if (!current.weaponUid && itemCount(current, 'eq_knife') > 0) items.push('나이프 장착');
  else if (!current.weaponUid) items.push('무기 제작/구매');
  if (!missionRow.locked && successPct < 45) items.push('하위 임무 재도전으로 별/재화 확보');
  return [...new Set(items)].slice(0, 4);
}

export function getOperationBriefing(state, sources = {}) {
  const current = normalizeState(state);
  const campaign = sources.campaign ?? getCampaignReport(current);
  const power = sources.power ?? battlePower(current);
  const readyQuests = (sources.quests ?? questRows(current)).filter((quest) => quest.done && !quest.claimed);
  const missionRows = campaign.missionRows.map((mission) => {
    const successPct = operationSuccessPct(current, mission, power);
    const prep = operationPrepList(current, mission, successPct);
    const avgCredit = Math.round(((Number(mission.creditMin || 0) + Number(mission.creditMax || 0)) / 2) * Number(difficultyRule(mission.difficulty).rewardMul || 1));
    const repeatValue = mission.cleared && mission.bestStars >= 3 ? '파밍' : mission.cleared ? '3성 보강' : '진행';
    return {
      id: mission.id,
      name: mission.name,
      chapter: mission.chapter,
      difficultyLabel: mission.difficultyLabel,
      locked: mission.locked,
      lockReason: mission.lockReason,
      cleared: mission.cleared,
      bestStars: mission.bestStars,
      recommendedPower: mission.recommendedPower,
      powerGap: mission.powerGap,
      successPct,
      riskLabel: operationRiskLabel(successPct, mission.locked),
      targetTurn: mission.targetTurn,
      avgCredit,
      rewardText: expectedMissionRewardText(mission),
      prep,
      prepText: prep.length ? prep.join(' / ') : '즉시 출정 가능',
      repeatValue,
      sortScore: (mission.locked ? -1000 : 0)
        + (mission.cleared ? 0 : 140)
        + successPct
        + avgCredit / 4
        + (mission.bestStars < 3 ? 30 : 0)
        - Math.max(0, -mission.powerGap) / 2,
    };
  });
  const nextMission = missionRows
    .filter((mission) => !mission.locked && !mission.cleared)
    .sort((a, b) => b.sortScore - a.sortScore)[0]
    || missionRows.filter((mission) => !mission.locked && mission.bestStars < 3).sort((a, b) => b.sortScore - a.sortScore)[0]
    || missionRows.filter((mission) => !mission.locked).sort((a, b) => b.sortScore - a.sortScore)[0]
    || missionRows[0];
  const readinessPct = Math.round(clamp(
    30
      + Math.min(1, power / Math.max(1, Number(nextMission?.recommendedPower || 1))) * 35
      + Math.min(1, Number(current.inventory.con_bandage || 0) / 2) * 10
      + (current.weaponUid ? 10 : 0)
      + Math.min(1, normalizeFormationIds(current.selectedStudentIds).length / MAX_FORMATION_SIZE) * 15,
    0,
    100,
  ));
  const nextAction = nextMission?.prep?.[0]
    || (readyQuests.length ? `${readyQuests[0].title} 보고` : `${nextMission?.name || campaign.nextMissionName} 출정`);

  return {
    headline: nextMission
      ? `${nextMission.name} · 승산 ${nextMission.successPct}% · ${nextMission.riskLabel}`
      : '출정 후보 없음',
    readinessPct,
    nextAction,
    power,
    readyQuests: readyQuests.length,
    bandages: Number(current.inventory.con_bandage || 0),
    weaponEquipped: Boolean(current.weaponUid),
    formationCount: normalizeFormationIds(current.selectedStudentIds).length,
    bestMissionId: nextMission?.id || '',
    missionRows: missionRows.sort((a, b) => b.sortScore - a.sortScore),
  };
}
