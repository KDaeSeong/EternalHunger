import { MISSIONS } from '../schaleIdleData.js';
import { normalizeState } from '../schaleIdleState.js';
import { addLog, addItems, addLifetimeCounters } from './resources.js';
import { titleById, rewardCreditMul, achievementRows } from './progression.js';

export function claimMissionRewardsAction(state) {
  let next = normalizeState(state);
  let claimed = 0;
  let credits = 0;
  let inventory = next.inventory;
  const claimedSet = new Set(next.claimedMissions);
  const rewardMul = rewardCreditMul(next);

  MISSIONS.forEach((mission) => {
    if (claimedSet.has(mission.id)) return;
    if (Number(next.counters[mission.action] || 0) < mission.target) return;
    claimedSet.add(mission.id);
    claimed += 1;
    credits += Math.round(Number(mission.rewardCredits || 0) * rewardMul);
    inventory = addItems(inventory, mission.rewardItems);
  });

  if (!claimed) return addLog(next, '수령 가능한 미션 보상이 없습니다.');
  next = addLifetimeCounters({
    ...next,
    credits: Number(next.credits || 0) + credits,
    inventory,
    claimedMissions: [...claimedSet],
  }, { EARN_CREDITS: credits });
  return addLog(next, `미션 ${claimed}개 보상 수령. +${credits} Cr.`);
}

export function claimAchievementRewardsAction(state) {
  let next = normalizeState(state);
  const rows = achievementRows(next);
  const rewardMul = rewardCreditMul(next);
  let claimed = 0;
  let credits = 0;
  const claims = { ...next.achievementClaims };
  const titleIds = new Set(next.unlockedTitleIds);

  rows.forEach((achievement) => {
    if (!achievement.canClaim) return;
    claims[achievement.id] = true;
    claimed += 1;
    credits += Math.round(Number(achievement.rewardCredits || 0) * rewardMul);
    if (achievement.unlockTitleId) titleIds.add(achievement.unlockTitleId);
  });

  if (!claimed) return addLog(next, '수령 가능한 업적 보상이 없습니다.');
  next = addLifetimeCounters({
    ...next,
    credits: Number(next.credits || 0) + credits,
    achievementClaims: claims,
    unlockedTitleIds: [...titleIds],
  }, { EARN_CREDITS: credits });
  return addLog(next, `업적 ${claimed}개 보상 수령. +${credits} Cr${titleIds.size !== next.unlockedTitleIds.length ? ', 새 칭호 해금' : ''}.`);
}

export function equipTitleAction(state, titleId) {
  const current = normalizeState(state);
  if (!titleId) return addLog({ ...current, equippedTitleId: null }, '칭호를 해제했습니다.');
  const title = titleById(titleId);
  if (!title) return addLog(current, '칭호를 찾을 수 없습니다.');
  if (!current.unlockedTitleIds.includes(title.id)) return addLog(current, `${title.name} 칭호는 아직 해금되지 않았습니다.`);
  return addLog({ ...current, equippedTitleId: title.id }, `${title.name} 칭호를 장착했습니다. ${title.desc}`);
}
