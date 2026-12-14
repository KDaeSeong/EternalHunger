import { RECIPES, OFFLINE_CAP_MS, OFFLINE_WAVE_MS, SLOT_LABELS } from '../schaleIdleData.js';
import { normalizeState, getItem } from '../schaleIdleState.js';
import { slotLabel, clamp } from './resources.js';
import { getEquippedList, salvageSummary } from './equipment.js';
import { rewardCreditMul, achievementRows, teamPower, upgradeRows, missionRows } from './progression.js';
import { dutyDifficulty, towerDifficulty, winProb } from './duty.js';

export function progressRatio(progress, target) {
  const denominator = Math.max(1, Number(target || 1));
  return clamp(Number(progress || 0) / denominator, 0, 1);
}

function progressPct(progress, target) {
  return Math.round(progressRatio(progress, target) * 100);
}

export function nextTargetFromList(value, targets, fallbackStep) {
  const current = Math.max(0, Number(value || 0));
  return targets.find((target) => current < target) || (Math.floor(current / fallbackStep) + 1) * fallbackStep;
}

function buildGrowthAction(id, title, detail, priority = 'normal') {
  return { id, title, detail, priority };
}

function roadmapStatus(pct) {
  if (pct >= 100) return 'complete';
  if (pct >= 70) return 'close';
  return 'active';
}

export function buildRoadmapStep({ id, phase, title, detail, progress, target, priority = 'normal', action = '' }) {
  const pct = progressPct(progress, target);
  return {
    id,
    phase,
    title,
    detail,
    progress: Math.max(0, Math.round(Number(progress || 0))),
    target: Math.max(1, Math.round(Number(target || 1))),
    pct,
    priority,
    status: roadmapStatus(pct),
    action,
  };
}

export function missingRecipeForSlot(slot) {
  return RECIPES.find((recipe) => {
    const produced = getItem(recipe.produces?.itemId);
    return produced?.equip?.slot === slot;
  }) || null;
}

export function growthReportForState(state) {
  const current = normalizeState(state);
  const power = teamPower(current);
  const floor = Math.max(1, Math.floor(Number(current.floor || 1)));
  const maxFloor = Math.max(0, Math.floor(Number(current.maxClearedFloor || 0)));
  const towerFloor = Math.max(1, Math.floor(Number(current.towerFloor || 1)));
  const towerMaxFloor = Math.max(0, Math.floor(Number(current.towerMaxCleared || 0)));
  const towerLossStreak = Math.max(0, Math.floor(Number(current.towerLossStreak || 0)));
  const towerCatchup = 1 + Math.min(0.24, towerLossStreak * 0.06);
  const mainProb = winProb(power, dutyDifficulty(floor));
  const towerProb = winProb(power * towerCatchup, towerDifficulty(towerFloor), 1.7);
  const mainTarget = nextTargetFromList(maxFloor, [20, 50, 100, 200, 300, 500], 100);
  const towerTarget = nextTargetFromList(towerMaxFloor, [10, 20, 50, 100, 150, 200], 50);
  const equipped = getEquippedList(current);
  const missingSlots = Object.keys(SLOT_LABELS).filter((slot) => !current.equipment?.[slot]);
  const upgrades = upgradeRows(current);
  const readyUpgrades = upgrades.filter((upgrade) => upgrade.canUpgrade);
  const missions = missionRows(current);
  const claimableMissions = missions.filter((mission) => mission.done && !mission.claimed);
  const activeMission = missions
    .filter((mission) => !mission.claimed)
    .sort((a, b) => progressRatio(b.progress, b.target) - progressRatio(a.progress, a.target))[0] || null;
  const achievements = achievementRows(current);
  const claimableAchievements = achievements.filter((achievement) => achievement.canClaim);
  const activeAchievement = achievements
    .filter((achievement) => !achievement.claimed)
    .sort((a, b) => progressRatio(b.progress, b.target) - progressRatio(a.progress, a.target))[0] || null;
  const salvageInfo = salvageSummary(current);
  const towerKeys = Number(current.inventory.itm_tower_key || 0);
  const towerTokens = Number(current.inventory.itm_tower_token || 0);
  const floorBase = Math.max(1, Math.floor(Number(current.towerMaxCleared || current.maxClearedFloor || current.floor || 1)));
  const creditsPerWave = Math.round((15 + floorBase * 2) * rewardCreditMul(current));
  const offlineHourlyCredits = creditsPerWave * Math.floor(60 * 60 * 1000 / OFFLINE_WAVE_MS);
  const offlineHourlyTokens = Math.floor(Math.floor(60 * 60 * 1000 / OFFLINE_WAVE_MS) / 10);

  const blockers = [];
  const recommendations = [];

  if (claimableMissions.length || claimableAchievements.length) {
    recommendations.push(buildGrowthAction(
      'claim-rewards',
      '보상 먼저 수령',
      `미션 ${claimableMissions.length}개, 업적 ${claimableAchievements.length}개 보상이 대기 중입니다.`,
      'high',
    ));
  }
  if (Number(current.stamina || 0) < 35) {
    blockers.push('스태미나 부족');
    recommendations.push(buildGrowthAction('rest', '재정비', '스태미나가 낮아 정산 효율과 승률이 같이 떨어집니다.', 'high'));
  }
  if (missingSlots.length) {
    const firstSlot = missingSlots[0];
    const recipe = missingRecipeForSlot(firstSlot);
    blockers.push(`${slotLabel(firstSlot)} 미장착`);
    recommendations.push(buildGrowthAction(
      'craft-missing-slot',
      `${slotLabel(firstSlot)} 확보`,
      recipe
        ? `${recipe.name}으로 빈 슬롯을 먼저 채우세요.`
        : `${slotLabel(firstSlot)} 슬롯 장비가 비어 있습니다.`,
      'high',
    ));
  }
  if (readyUpgrades.length) {
    recommendations.push(buildGrowthAction(
      'upgrade',
      '상시 연구 진행',
      `${readyUpgrades[0].name} Lv.${readyUpgrades[0].level} -> Lv.${readyUpgrades[0].nextLevel} 연구가 가능합니다.`,
      'normal',
    ));
  }
  if (salvageInfo.executableCount > 0) {
    recommendations.push(buildGrowthAction(
      'salvage',
      '분해 대기열 정리',
      `실행 가능한 후보 ${salvageInfo.executableCount}개가 있어 재료 회수가 가능합니다.`,
      'normal',
    ));
  }
  if (mainProb < 0.42) {
    blockers.push('메인 정산 승률 낮음');
    recommendations.push(buildGrowthAction('main-power', '전투력 보강', `현재 층 승률이 ${Math.round(mainProb * 100)}%라 연구/강화가 먼저입니다.`, 'high'));
  } else if (Number(current.stamina || 0) >= 35) {
    recommendations.push(buildGrowthAction('duty', '2시간 정산', `현재 층 승률 ${Math.round(mainProb * 100)}%로 메인 웨이브를 밀기 좋습니다.`, 'normal'));
  }
  if (towerKeys <= 0) {
    blockers.push('탑 열쇠 부족');
    recommendations.push(buildGrowthAction('tower-key', '탑 열쇠 확보', '탑 상점 구매나 열쇠 제작 후 등반을 재개하세요.', 'normal'));
  } else if (towerProb >= 0.55) {
    recommendations.push(buildGrowthAction('tower', '탑 배치 도전', `탑 ${towerFloor}층 예상 승률이 ${Math.round(towerProb * 100)}%입니다.`, 'normal'));
  } else {
    recommendations.push(buildGrowthAction('tower-delay', '탑은 보류', `탑 ${towerFloor}층 승률이 ${Math.round(towerProb * 100)}%라 메인 성장 후 재도전이 낫습니다.`, 'low'));
  }

  const statusTone = blockers.length >= 3 || mainProb < 0.35 ? 'danger' : blockers.length ? 'warn' : 'good';
  const headline = recommendations[0]?.title || '메인 정산 유지';
  const overallPct = Math.round(clamp(
    18
      + progressRatio(maxFloor, mainTarget) * 18
      + progressRatio(towerMaxFloor, towerTarget) * 14
      + Math.min(1, equipped.length / Object.keys(SLOT_LABELS).length) * 16
      + Math.min(1, upgrades.reduce((sum, upgrade) => sum + Number(upgrade.level || 0), 0) / 15) * 12
      + Math.min(1, achievements.filter((achievement) => achievement.claimed).length / Math.max(1, achievements.length)) * 12
      + Math.min(1, towerTokens / 60) * 10,
    0,
    100,
  ));

  return {
    statusTone,
    headline,
    overallPct,
    summary: `${headline} · 성장도 ${overallPct}%`,
    combat: {
      power,
      floor,
      mainProbabilityPct: Math.round(mainProb * 100),
      mainTarget,
      mainTargetPct: progressPct(maxFloor, mainTarget),
      towerFloor,
      towerProbabilityPct: Math.round(towerProb * 100),
      towerTarget,
      towerTargetPct: progressPct(towerMaxFloor, towerTarget),
      towerCatchupPct: Math.round((towerCatchup - 1) * 100),
    },
    resources: {
      credits: Number(current.credits || 0),
      stamina: Number(current.stamina || 0),
      towerKeys,
      towerTokens,
      equippedCount: equipped.length,
      missingSlots: missingSlots.map((slot) => slotLabel(slot)),
      salvageCandidates: salvageInfo.executableCount,
      readyUpgrades: readyUpgrades.length,
      claimableRewards: claimableMissions.length + claimableAchievements.length,
    },
    nextMission: activeMission ? {
      name: activeMission.name,
      progress: activeMission.progress,
      target: activeMission.target,
      pct: progressPct(activeMission.progress, activeMission.target),
    } : null,
    nextAchievement: activeAchievement ? {
      name: activeAchievement.name,
      progress: activeAchievement.progress,
      target: activeAchievement.target,
      pct: progressPct(activeAchievement.progress, activeAchievement.target),
    } : null,
    offlineProjection: {
      creditsPerWave,
      hourlyCredits: offlineHourlyCredits,
      hourlyTokens: offlineHourlyTokens,
      capHours: Math.round(OFFLINE_CAP_MS / (60 * 60 * 1000)),
    },
    blockers,
    recommendations: recommendations.slice(0, 6),
  };
}

export function growthRoadmapForState(state) {
  const current = normalizeState(state);
  const report = growthReportForState(current);
  const missions = missionRows(current);
  const achievements = achievementRows(current);
  const upgrades = upgradeRows(current);
  const equippedCount = getEquippedList(current).length;
  const slotCount = Object.keys(SLOT_LABELS).length;
  const dailyMissions = missions.filter((mission) => mission.type === 'daily');
  const weeklyMissions = missions.filter((mission) => mission.type === 'weekly');
  const dailyClaimed = dailyMissions.filter((mission) => mission.claimed).length;
  const dailyReady = dailyMissions.filter((mission) => mission.done && !mission.claimed).length;
  const weeklyProgress = weeklyMissions.reduce((sum, mission) => sum + progressRatio(mission.progress, mission.target), 0);
  const totalUpgradeLevel = upgrades.reduce((sum, upgrade) => sum + Number(upgrade.level || 0), 0);
  const readyUpgrade = upgrades.find((upgrade) => upgrade.canUpgrade);
  const claimableRewards = Number(report.resources.claimableRewards || 0);
  const salvageInfo = salvageSummary(current);
  const nextRecommendation = report.recommendations.find((item) => item.priority !== 'low') || report.recommendations[0] || null;

  const sections = [
    {
      id: 'today',
      label: '오늘',
      steps: [
        buildRoadmapStep({
          id: 'daily-reward',
          phase: '오늘',
          title: '일일 미션 보상 회수',
          detail: claimableRewards
            ? `수령 대기 보상 ${claimableRewards}개가 있습니다.`
            : `완료 ${dailyClaimed}/${Math.max(1, dailyMissions.length)}개, 대기 ${dailyReady}개입니다.`,
          progress: dailyClaimed + dailyReady * 0.7,
          target: Math.max(1, dailyMissions.length),
          priority: claimableRewards ? 'high' : 'normal',
          action: claimableRewards ? '보상 수령' : '당직/탑/강화 루프 진행',
        }),
        buildRoadmapStep({
          id: 'slot-fill',
          phase: '오늘',
          title: '장비 슬롯 완성',
          detail: report.resources.missingSlots.length
            ? `빈 슬롯: ${report.resources.missingSlots.join(', ')}`
            : '모든 기본 장비 슬롯을 채웠습니다.',
          progress: equippedCount,
          target: slotCount,
          priority: report.resources.missingSlots.length ? 'high' : 'normal',
          action: report.resources.missingSlots.length ? '제작/상점으로 빈 슬롯 보강' : '강화와 옵션 재련',
        }),
        buildRoadmapStep({
          id: 'stamina-loop',
          phase: '오늘',
          title: '스태미나 운영',
          detail: Number(current.stamina || 0) < 35
            ? '스태미나가 낮아 재정비 후 정산하는 편이 좋습니다.'
            : '현재 스태미나는 정산 루프를 이어갈 수 있는 수준입니다.',
          progress: Number(current.stamina || 0),
          target: 100,
          priority: Number(current.stamina || 0) < 35 ? 'high' : 'normal',
          action: Number(current.stamina || 0) < 35 ? '재정비' : '2시간 정산',
        }),
      ],
    },
    {
      id: 'weekly',
      label: '이번 주',
      steps: [
        buildRoadmapStep({
          id: 'weekly-missions',
          phase: '이번 주',
          title: '주간 미션 진행',
          detail: weeklyMissions.length
            ? `주간 미션 평균 진행률 ${Math.round((weeklyProgress / Math.max(1, weeklyMissions.length)) * 100)}%입니다.`
            : '등록된 주간 미션이 없습니다.',
          progress: weeklyProgress,
          target: Math.max(1, weeklyMissions.length),
          priority: 'normal',
          action: '메인/보스/탑 목표 병행',
        }),
        buildRoadmapStep({
          id: 'research-15',
          phase: '이번 주',
          title: '상시 연구 Lv.15',
          detail: readyUpgrade
            ? `${readyUpgrade.name} Lv.${readyUpgrade.level} -> Lv.${readyUpgrade.nextLevel} 연구가 가능합니다.`
            : `현재 총 연구 레벨은 ${totalUpgradeLevel}입니다.`,
          progress: totalUpgradeLevel,
          target: 15,
          priority: readyUpgrade ? 'high' : 'normal',
          action: readyUpgrade ? '상시 연구 진행' : '재료/크레딧 확보',
        }),
        buildRoadmapStep({
          id: 'tower-target',
          phase: '이번 주',
          title: `탑 ${report.combat.towerTarget}층 돌파`,
          detail: `현재 최고 ${current.towerMaxCleared}층, 다음 도전 승률 ${report.combat.towerProbabilityPct}%입니다.`,
          progress: current.towerMaxCleared,
          target: report.combat.towerTarget,
          priority: report.combat.towerProbabilityPct >= 55 && Number(current.inventory.itm_tower_key || 0) > 0 ? 'normal' : 'low',
          action: report.combat.towerProbabilityPct >= 55 ? '탑 배치 도전' : '전투력 보강 후 도전',
        }),
      ],
    },
    {
      id: 'long',
      label: '장기',
      steps: [
        buildRoadmapStep({
          id: 'main-target',
          phase: '장기',
          title: `메인 F${report.combat.mainTarget} 도달`,
          detail: `현재 최고 F${current.maxClearedFloor}, 다음 층 승률 ${report.combat.mainProbabilityPct}%입니다.`,
          progress: current.maxClearedFloor,
          target: report.combat.mainTarget,
          priority: report.combat.mainProbabilityPct < 42 ? 'high' : 'normal',
          action: report.combat.mainProbabilityPct < 42 ? '강화/연구 먼저' : '2시간 정산 반복',
        }),
        buildRoadmapStep({
          id: 'achievements',
          phase: '장기',
          title: '업적/칭호 수집',
          detail: `업적 ${achievements.filter((achievement) => achievement.claimed).length}/${achievements.length}개를 수령했습니다.`,
          progress: achievements.filter((achievement) => achievement.claimed).length,
          target: Math.max(1, achievements.length),
          priority: achievements.some((achievement) => achievement.canClaim) ? 'high' : 'normal',
          action: achievements.some((achievement) => achievement.canClaim) ? '업적 보상 수령' : '목표 미션 진행',
        }),
        buildRoadmapStep({
          id: 'salvage-economy',
          phase: '장기',
          title: '분해 경제 안정화',
          detail: salvageInfo.executableCount
            ? `분해 실행 후보 ${salvageInfo.executableCount}개, 위험 후보 ${salvageInfo.highRiskCount}개입니다.`
            : '현재 분해 대기열은 안정적입니다.',
          progress: Math.min(10, Number(current.counters.SALVAGE || 0) + Math.max(0, 10 - salvageInfo.executableCount)),
          target: 10,
          priority: salvageInfo.executableCount ? 'normal' : 'low',
          action: salvageInfo.executableCount ? '후보만 분해 실행' : '장비 파밍 유지',
        }),
      ],
    },
  ].map((section) => {
    const sectionPct = Math.round(section.steps.reduce((sum, step) => sum + step.pct, 0) / Math.max(1, section.steps.length));
    return {
      ...section,
      pct: sectionPct,
      done: section.steps.filter((step) => step.status === 'complete').length,
      total: section.steps.length,
    };
  });

  const allSteps = sections.flatMap((section) => section.steps);
  const priorityRank = { high: 0, normal: 1, low: 2 };
  const nextStep = allSteps
    .filter((step) => step.status !== 'complete')
    .sort((a, b) => (priorityRank[a.priority] ?? 1) - (priorityRank[b.priority] ?? 1) || a.pct - b.pct)[0] || allSteps[0] || null;
  const completionPct = Math.round(sections.reduce((sum, section) => sum + section.pct, 0) / Math.max(1, sections.length));

  return {
    headline: nextStep ? `${nextStep.phase}: ${nextStep.title}` : '로드맵 완료',
    completionPct,
    nextAction: nextStep ? {
      title: nextStep.title,
      detail: nextRecommendation?.detail || nextStep.detail,
      action: nextStep.action,
      priority: nextStep.priority,
    } : null,
    sections,
  };
}
