import { ITEMS, RECIPES, clamp } from '../primitiveArchiveData.js';
import { itemName } from '../primitiveArchiveText.js';
import { recordFounderDeed } from '../primitiveArchiveFounders.js';
import { consumeAncestralFavor } from '../primitiveArchiveAncestralFaith.js';
import { isAnnualMode } from '../primitiveArchiveCalendar.js';
import {
  normalizeState, addLog, spendResources, addItems, hasResources, getActor, EVENT_CHAIN_DEFS,
  normalizeEventChains, livingParty, livingPartyVitals,
} from './state.js';
import { formatRequires, formatGains } from './projects.js';
import { recordResearchEvent } from './advancement.js';
import { buildEquipmentPool, autoEquipAction } from './equipment.js';
import { actionChance, actionBodyTempDelta } from './actionRules.js';
import {
  FOOD_RECOVERY_IDS, medicineResearchHealBonus, foodUnitCount, recoveryActionActorId,
  consumeRecoveryFood, mealRecoveryFields, recoveryFoodPlan, foodRecoveryPriorityText,
} from './food.js';
import { afterAction } from './day.js';
import {
  canSelectActionZone, updateActorAfterActionDamage, addEventLog, RARE_RESOURCE_IDS, activeEventChains,
  resolveEventChain, hasEventSupportGear, eventRiskDamage, revealedActionRegions,
} from './regions.js';
import { recipeUnlockInfo } from './camp.js';
import { runGatherAction, runHuntAction, runCraftAction } from './actions.js';

export function eventChainRows(state, actorId = '') {
  if (isAnnualMode(state)) return [];
  const current = normalizeState(state);
  return activeEventChains(current).map((chain) => {
    const def = EVENT_CHAIN_DEFS[chain.kind] || {};
    const actingActorId = recoveryActionActorId(current, actorId, def.action || 'gather');
    const actor = getActor(current, actingActorId);
    const hp = Number(actor?.hp || 0);
    const stamina = Number(actor?.stamina || 0);
    const chance = actionChance(current, actingActorId, def.action || 'gather', Number(def.baseChance || 0.45));
    const daysLeft = Math.max(0, Number(chain.expiresDay || 0) - Number(current.day || 1));
    return {
      ...chain,
      title: def.title || chain.kind,
      detail: def.detail || '',
      actionLabel: def.actionLabel || '대응',
      costText: `${def.costText || 'AP 1'} · ${Math.round(chance * 100)}%`,
      rewardText: def.rewardText || '',
      actorId: actingActorId,
      actorName: actor?.name || '',
      chance,
      daysLeft,
      stageLabel: daysLeft > 0 ? `${daysLeft}일 남음` : '오늘 만료',
      enabled: !current.ended && Number(current.ap || 0) > 0 && hp > 0 && stamina >= 12,
    };
  });
}

function stripExplorationEventLine(line) {
  return String(line || '')
    .replace(/^Day\s+\d+:\s*/i, '')
    .replace(/^탐험 사건:\s*/, '')
    .trim();
}

export function explorationEventRowsFromLog(state, limit = 3) {
  return (Array.isArray(state?.log) ? state.log : [])
    .filter((line) => String(line || '').includes('탐험 사건:'))
    .slice(0, Math.max(0, Number(limit || 0)))
    .map((line, index) => {
      const day = String(line || '').match(/^Day\s+(\d+):/i)?.[1] || '';
      const summary = stripExplorationEventLine(line);
      const firstSentence = summary.split('.').map((part) => part.trim()).filter(Boolean)[0] || summary;
      return {
        id: `event-${day || 'n'}-${index}-${summary.slice(0, 12)}`,
        day,
        title: firstSentence,
        summary,
      };
    });
}

function rareResourceRows(state) {
  return RARE_RESOURCE_IDS.map((id) => ({
    id,
    name: itemName(id),
    qty: Number(state?.inventory?.[id] || 0),
  }));
}

function rareResourceLabel(rows) {
  const owned = (Array.isArray(rows) ? rows : [])
    .filter((row) => Number(row.qty || 0) > 0)
    .map((row) => `${row.name} ${row.qty}`);
  return owned.length ? owned.join(' / ') : '희귀 재료 없음';
}

export function explorationEventPressure(state) {
  const rows = rareResourceRows(state);
  const rareTotal = rows.reduce((sum, row) => sum + Number(row.qty || 0), 0);
  const eventCount = Number(state?.counters?.events || 0);
  const activeChains = activeEventChains(state);
  const resolvedChains = normalizeEventChains(state?.eventChains, Number(state?.day || 1))
    .filter((chain) => chain.resolved).length;
  const recentEvents = explorationEventRowsFromLog(state, 3);
  const eventPct = Math.min(100, Math.round(eventCount * 12 + rareTotal * 8 + activeChains.length * 6 + resolvedChains * 5));
  const advice = [];

  if (Number(state?.day || 1) >= 5 && eventCount < 2) {
    advice.push('후반 장비 소재를 위해 동굴/초원 사건을 더 노리세요');
  }
  if (Number(state?.day || 1) >= 6 && rareTotal < 2) {
    advice.push('흑요석·공룡 소재·룬 파편 확보가 늦습니다');
  }
  if (Number(state?.inventory?.dino_hide || 0) > 0 || Number(state?.inventory?.obsidian_shard || 0) > 0) {
    advice.push('희귀 소재 장비 제작으로 사냥/추위 압박을 낮추세요');
  }
  if (activeChains.length) {
    advice.push(`활성 탐험 단서 ${activeChains.length}개 대응`);
  }
  if (livingPartyVitals(state).hp < 70 && Number(state?.inventory?.herb_tonic || 0) > 0) {
    advice.push('약초 달임으로 부상 회복 후 메가파우나를 노리세요');
  }

  return {
    eventCount,
    eventPct,
    activeChains,
    resolvedChains,
    recentEvents,
    rareResources: rows,
    rareTotal,
    rareLabel: rareResourceLabel(rows),
    eventLabel: `${eventCount}회 · 희귀 ${rareTotal}개`,
    advice,
  };
}

const RARE_GEAR_RECIPE_PRIORITY = [
  'dino_scale_vest',
  'obsidian_blade',
  'weather_totem',
  'fur_coat',
  'fur_pants',
  'fur_hat',
  'fur_boots',
  'hunter_talisman',
];

function pickBestRareGearRecipe(state) {
  return RARE_GEAR_RECIPE_PRIORITY
    .map((id) => RECIPES.find((recipe) => recipe.id === id))
    .find((recipe) => recipe && recipeUnlockInfo(state, recipe.id).unlocked && hasResources(state.inventory, recipe.requires))
    || null;
}

function hasAnyEquipInPool(state) {
  return Object.entries(buildEquipmentPool(state))
    .some(([itemId, qty]) => Number(qty || 0) > 0 && ITEMS[itemId]?.type === 'equip');
}

function rareTrackingPlan(state, pressure = explorationEventPressure(state)) {
  const needsObsidian = pressure.rareTotal < 2 || Number(state.inventory.obsidian_shard || 0) < 1;
  const action = needsObsidian ? 'gather' : 'hunt';
  const zoneId = needsObsidian ? 'cave' : 'plains';
  const zoneName = needsObsidian ? '동굴' : '초원';
  const actionLabel = `${zoneName} ${needsObsidian ? '채집' : '사냥'}`;
  const region = revealedActionRegions(state).find((entry) => entry.zoneId === zoneId);
  const blockedReason = !canSelectActionZone(state)
    ? `${actionLabel}을 지정하려면 지도 제작 연구가 필요합니다. 연구 전에는 행동 지역을 지정할 수 없습니다.`
    : !region
      ? `${zoneName} 지역을 먼저 발견해야 ${actionLabel}을 실행할 수 있습니다. 지도 답사나 일반 탐험으로 지역을 발견하세요.`
      : '';
  return {
    action,
    region,
    actionLabel,
    title: needsObsidian ? '희귀 흔적 추적' : '메가파우나 추적',
    blockedReason,
    detail: blockedReason || `${region.name}에서 ${needsObsidian ? '채집으로 희귀 자원 사건' : '사냥으로 대형 사냥감 부산물'}을 노립니다. 사건 발생은 보장되지 않으며, HP와 스태미나가 낮으면 먼저 회복하세요.`,
  };
}

export function recoveryChoiceRows(state, actorId = '') {
  if (isAnnualMode(state)) return [];
  const current = normalizeState(state);
  const eventPressure = explorationEventPressure(current);
  const living = livingParty(current);
  const livingAverage = (key, fallback = 0) => living.length
    ? living.reduce((sum, member) => sum + Number(member[key] || 0), 0) / living.length
    : fallback;
  const hp = livingAverage('hp');
  const recoveryHp = living.length ? Math.min(...living.map((member) => Number(member.hp || 0))) : 100;
  const recoveryHunger = living.length ? Math.max(...living.map((member) => Number(member.hunger || 0))) : 0;
  const stamina = livingAverage('stamina');
  const bodyTemp = living.length
    ? living.reduce((sum, member) => sum + Number(member.bodyTemp ?? 37), 0) / living.length
    : 37;
  const foodUnits = foodUnitCount(current);
  const partySize = living.length;
  const bestRareRecipe = pickBestRareGearRecipe(current);
  const hasTonic = Number(current.inventory.herb_tonic || 0) > 0;
  const canBrewTonic = recipeUnlockInfo(current, 'herb_tonic').unlocked && hasResources(current.inventory, { herb: 2, berry: 1 });
  const canFeed = FOOD_RECOVERY_IDS.some((id) => Number(current.inventory[id] || 0) > 0);
  const mealTargets = recoveryFoodPlan(current, actorId);
  const tonicHeal = hasTonic ? 14 + medicineResearchHealBonus(current) : 8;
  const tonicStamina = hasTonic ? 5 : 3;
  const tonicWarmth = hasTonic ? 0.3 : 0.18;
  const tonicHasBenefit = tonicActionHasUsefulRecovery(current, actorId, tonicHeal, tonicStamina, tonicWarmth);
  const canWarm = Number(current.inventory.wood || 0) > 0 || Number(current.camp.fuel || 0) > 0;
  const canGear = Boolean(bestRareRecipe) || hasAnyEquipInPool(current);
  const canTrack = Number(current.ap || 0) > 0 && hp >= 45 && stamina >= 30;
  const tracking = rareTrackingPlan(current, eventPressure);
  const rows = [
    {
      id: 'field_tonic',
      tone: recoveryHp < 55 ? 'danger' : 'normal',
      title: hasTonic ? '응급 처치' : '현장 약초 처치',
      detail: hasTonic
        ? `약초 달임 1개로 생존 대원의 HP 최대 +${tonicHeal}, ST 최대 +${tonicStamina}, 체온 최대 +${tonicWarmth}을 회복합니다.`
        : `약초 2개와 베리 1개로 생존 대원의 HP 최대 +${tonicHeal}, ST 최대 +${tonicStamina}, 체온 최대 +${tonicWarmth}을 회복합니다.`,
      costText: hasTonic ? '약초 달임 1' : '약초 2 · 베리 1',
      enabled: tonicHasBenefit && (recoveryHp < 78 || eventPressure.eventCount > 0) && (hasTonic || canBrewTonic),
      priority: tonicHasBenefit ? Math.max(0, 80 - recoveryHp) + eventPressure.eventCount * 4 + (hasTonic ? 8 : 0) : 0,
    },
    {
      id: 'ration_break',
      tone: recoveryHunger > 65 ? 'danger' : 'normal',
      title: '비상 배식',
      detail: '굶주린 위독 대원을 먼저, 그 외에는 허기 순으로 배식합니다. 보존식/구운 고기/육포를 우선 사용합니다.',
      costText: `식량 ${mealTargets.length}개`,
      enabled: mealTargets.length > 0 && (recoveryHunger >= 42 || foodUnits <= partySize + 1) && canFeed,
      priority: mealTargets.length ? recoveryHunger + Math.max(0, partySize + 2 - foodUnits) * 10 : 0,
    },
    {
      id: 'warm_watch',
      tone: bodyTemp < 35.5 ? 'danger' : 'normal',
      title: '온기 확보',
      detail: '나무나 연료를 써서 체온과 스태미나를 보정하고 다음 사냥 피해를 버틸 여유를 만듭니다.',
      costText: Number(current.inventory.wood || 0) > 0 ? '나무 1' : '연료 1',
      enabled: (bodyTemp < 36.4 || Number(current.weather?.cold || 0) >= 8 || Number(current.camp.fuel || 0) <= 1) && canWarm,
      priority: Math.max(0, 37 - bodyTemp) * 18 + Number(current.weather?.cold || 0),
    },
    {
      id: 'rare_gear',
      tone: bestRareRecipe ? 'normal' : 'low',
      title: bestRareRecipe ? '희귀 장비 제작' : '위험 장비 정비',
      detail: bestRareRecipe
        ? `${bestRareRecipe.name} 제작 재료가 준비됐습니다. 제작 후 장비를 자동 정비합니다.`
        : '보유 장비를 역할/날씨 기준으로 다시 배치해 희귀 자원 회수와 대형 사냥 리스크를 낮춥니다.',
      costText: bestRareRecipe ? formatRequires(bestRareRecipe.requires) : '보유 장비 재배치',
      enabled: canGear && (eventPressure.rareTotal > 0 || Number(current.day || 1) >= 5 || Number(current.weather?.cold || 0) >= 8),
      priority: eventPressure.rareTotal * 16 + (bestRareRecipe ? 24 : 4) + Number(current.weather?.cold || 0),
    },
    {
      id: 'risk_track',
      tone: eventPressure.rareTotal < 2 && Number(current.day || 1) >= 6 ? 'danger' : 'normal',
      title: tracking.title,
      detail: tracking.detail,
      costText: `AP 1 · ${tracking.actionLabel}`,
      enabled: canTrack && !tracking.blockedReason && (Number(current.day || 1) >= 5 || eventPressure.eventCount < 2 || eventPressure.rareTotal < 2),
      priority: (Number(current.day || 1) >= 6 ? 18 : 0) + Math.max(0, 2 - eventPressure.rareTotal) * 14 + Math.max(0, 2 - eventPressure.eventCount) * 8,
    },
  ];

  return rows
    .filter((row) => row.enabled || row.priority > 0)
    .sort((a, b) => Number(b.enabled) - Number(a.enabled) || b.priority - a.priority)
    .slice(0, 5);
}

function updateLivingParty(state, mapper) {
  return {
    ...state,
    party: state.party.map((member) => (
      Number(member.hp || 0) > 0 ? mapper(member) : member
    )),
  };
}

function finishRecoveryAction(state, actorId, options = {}, actionOptions = {}) {
  return afterAction(
    state,
    recoveryActionActorId(state, actorId, options.action || 'gather'),
    Math.max(0, Number(options.staminaCost || 0)),
    Math.max(0, Number(options.hungerAdd || 0)),
    { ...actionOptions, warmthAdd: Number(options.warmthAdd || 0) },
  );
}

function tonicActionHasUsefulRecovery(state, actorId, heal, staminaGain, warmthGain) {
  const actionActorId = recoveryActionActorId(state, actorId, 'craft');
  if (!actionActorId) return false;
  return livingParty(state).some((member) => {
    const hpBefore = Number(member.hp || 0);
    const staminaBefore = Number(member.stamina || 0);
    const bodyTempBefore = Number(member.bodyTemp ?? 37);
    const hpAfter = clamp(hpBefore + heal, 0, 100);
    const staminaAfterTonic = clamp(staminaBefore + staminaGain, 0, 100);
    const isActionActor = member.id === actionActorId;
    const staminaAfter = isActionActor ? clamp(staminaAfterTonic - 4, 0, 100) : staminaAfterTonic;
    const bodyTempAfterTonic = clamp(bodyTempBefore + warmthGain, 25, 39);
    const bodyTempAfter = isActionActor
      ? clamp(bodyTempAfterTonic + actionBodyTempDelta(state, actionActorId), 25, 39)
      : bodyTempAfterTonic;
    return hpAfter > hpBefore
      || staminaAfter > staminaBefore
      || (bodyTempBefore < 37 && bodyTempAfter > bodyTempBefore);
  });
}

export function runRecoveryChoiceAction(state, actorId, choiceId, options = {}) {
  if (isAnnualMode(state)) return state;
  const current = normalizeState(state);
  if (current.ended || Number(current.ap || 0) <= 0) return addLog(current, '대응 행동을 실행할 AP가 부족합니다.');
  const id = String(choiceId || '');

  if (id === 'field_tonic') {
    const hasTonic = Number(current.inventory.herb_tonic || 0) > 0;
    const canBrewTonic = recipeUnlockInfo(current, 'herb_tonic').unlocked && hasResources(current.inventory, { herb: 2, berry: 1 });
    if (!hasTonic && !canBrewTonic) return addLog(current, '응급 처치에 필요한 약초 달임이나 약초/베리가 부족합니다.');
    const heal = hasTonic ? 14 + medicineResearchHealBonus(current) : 8;
    const staminaGain = hasTonic ? 5 : 3;
    const warmthGain = hasTonic ? 0.3 : 0.18;
    const actionActorId = recoveryActionActorId(current, actorId, 'craft');
    const hasUsefulTarget = tonicActionHasUsefulRecovery(current, actionActorId, heal, staminaGain, warmthGain);
    if (!hasUsefulTarget) return addLog(current, '응급 처치로 회복할 생존 대원이 없습니다.');
    const inventory = hasTonic
      ? spendResources(current.inventory, { herb_tonic: 1 })
      : spendResources(current.inventory, { herb: 2, berry: 1 });
    let next = updateLivingParty({ ...current, inventory }, (member) => ({
      ...member,
      hp: clamp(Number(member.hp || 0) + heal, 0, 100),
      stamina: clamp(Number(member.stamina || 0) + staminaGain, 0, 100),
      bodyTemp: clamp(Number(member.bodyTemp ?? 37) + (hasTonic ? 0.3 : 0.18), 25, 39),
    }));
    next = addLog(next, `${hasTonic ? '약초 달임' : '현장 약초 처치'} 회복량(행동 비용 전): 생존 대원별 HP 최대 +${heal}, ST 최대 +${staminaGain}, 체온 최대 +${warmthGain}.`);
    next = recordFounderDeed(next, { actorId: actionActorId, kind: 'recovery', success: true, target: id });
    return finishRecoveryAction(next, actionActorId, { action: 'craft', staminaCost: 4, hungerAdd: 1 }, options);
  }

  if (id === 'ration_break') {
    const actionActorId = recoveryActionActorId(current, actorId, 'camp');
    const plan = recoveryFoodPlan(current, actionActorId);
    let inventory = { ...current.inventory };
    const updates = {};
    const used = [];
    plan.forEach(({ member, foodId }) => {
      const consumed = consumeRecoveryFood(inventory, current, foodId);
      if (!consumed) return;
      inventory = consumed.inventory;
      used.push(consumed.foodId);
      updates[member.id] = {
        ...member,
        ...mealRecoveryFields(member, consumed),
      };
    });
    if (!used.length) return addLog(current, '비상 배식에 사용할 식량이 없습니다.');
    let next = {
      ...current,
      inventory,
      counters: { ...current.counters, meals: Number(current.counters?.meals || 0) + used.length },
      party: current.party.map((member) => updates[member.id] || member),
    };
    const names = used.map(itemName).join(', ');
    const priority = foodRecoveryPriorityText(plan[0]?.member);
    next = addLog(next, `비상 배식 완료: ${names}. ${priority || '허기가 높은 팀원부터'} ${used.length}명에게 배분했습니다.`);
    next = recordFounderDeed(next, { actorId: actionActorId, kind: 'recovery', success: true, target: id });
    return finishRecoveryAction(next, actionActorId, { action: 'camp', staminaCost: 3, hungerAdd: 0 }, options);
  }

  if (id === 'warm_watch') {
    const hasWood = Number(current.inventory.wood || 0) > 0;
    const hasFuel = Number(current.camp.fuel || 0) > 0;
    if (!hasWood && !hasFuel) return addLog(current, '온기를 확보할 나무나 연료가 부족합니다.');
    let next = hasWood
      ? {
        ...current,
        inventory: spendResources(current.inventory, { wood: 1 }),
        camp: { ...current.camp, fuel: Number(current.camp.fuel || 0) + 1 },
      }
      : {
        ...current,
        camp: { ...current.camp, fuel: Math.max(0, Number(current.camp.fuel || 0) - 1) },
      };
    const tempGain = hasWood ? 0.45 : 0.75;
    const staminaGain = hasWood ? 6 : 8;
    next = updateLivingParty(next, (member) => ({
      ...member,
      stamina: clamp(Number(member.stamina || 0) + staminaGain, 0, 100),
      bodyTemp: clamp(Number(member.bodyTemp ?? 37) + tempGain, 25, 39),
    }));
    next = addLog(next, `${hasWood ? '나무 1개를 쪼개 연료를 보강' : '비축 연료 1개를 사용'}했습니다. 전원 체온 +${tempGain.toFixed(1)}, ST +${staminaGain}.`);
    next = recordFounderDeed(next, { actorId: recoveryActionActorId(next, actorId, 'camp'), kind: 'recovery', success: true, target: id });
    return finishRecoveryAction(next, actorId, { action: 'camp', staminaCost: 2, hungerAdd: 1, warmthAdd: 0.15 }, options);
  }

  if (id === 'rare_gear') {
    const recipe = pickBestRareGearRecipe(current);
    if (recipe) {
      const craftActorId = recoveryActionActorId(current, actorId, 'craft');
      const crafted = runCraftAction(current, craftActorId, recipe.id, options);
      if (crafted.ended) return crafted;
      return autoEquipAction(crafted, Number(crafted.weather?.cold || 0) >= 5 ? 'weather' : 'role');
    }
    if (hasAnyEquipInPool(current)) {
      return autoEquipAction(current, Number(current.weather?.cold || 0) >= 5 ? 'weather' : 'role');
    }
    return addLog(current, '정비할 희귀 장비나 보유 장비가 없습니다.');
  }

  if (id === 'risk_track') {
    const tracking = rareTrackingPlan(current);
    if (tracking.blockedReason) return addLog(current, tracking.blockedReason);
    const trackingActorId = recoveryActionActorId(current, actorId, tracking.action);
    return tracking.action === 'gather'
      ? runGatherAction(current, trackingActorId, tracking.region.id, options)
      : runHuntAction(current, trackingActorId, tracking.region.id, options);
  }

  return addLog(current, '대응 선택지를 찾을 수 없습니다.');
}

export function runEventChainAction(state, actorId, chainId, options = {}) {
  if (isAnnualMode(state)) return state;
  const current = normalizeState(state);
  if (current.ended || Number(current.ap || 0) <= 0) return addLog(current, '대응을 실행할 AP가 부족합니다.');

  const row = eventChainRows(current, actorId).find((entry) => String(entry.id) === String(chainId));
  if (!row) return addLog(current, '대응 가능한 탐험 단서를 찾을 수 없습니다.');
  if (!row.enabled) return addLog(current, `${row.title} 대응 조건이 부족합니다. AP, HP, 스태미나를 먼저 회복하세요.`);

  const def = EVENT_CHAIN_DEFS[row.kind] || {};
  const action = def.action || 'gather';
  const actingActorId = row.actorId;
  const actor = getActor(current, actingActorId);
  const rng = options.rng || Math.random;
  const ok = rng() < Number(row.chance || 0);
  let next = consumeAncestralFavor(resolveEventChain(current, row.id, ok), action, { attempted: true });

  if (ok) {
    next = {
      ...next,
      inventory: addItems(next.inventory, def.rewards || []),
    };
    next = recordFounderDeed(next, { actorId: actingActorId, kind: ['gather', 'hunt', 'craft'].includes(action) ? action : 'specialized', success: true, target: row.kind, gains: def.rewards || [] });
    next = addEventLog(next, `${actor?.name || '파티'}가 ${row.title} 대응에 성공했습니다. ${formatGains(def.rewards || [])}.`);
  } else {
    const target = getActor(next, actingActorId);
    const damage = eventRiskDamage(next, actingActorId, Number(def.failDamage || 6), action);
    const staminaLoss = Math.max(4, Number(def.failStamina || 8) - (hasEventSupportGear(next, actingActorId, action) ? 2 : 0));
    next = updateActorAfterActionDamage(next, actingActorId, {
      hp: clamp(Number(target.hp || 0) - damage, 0, 100),
      stamina: clamp(Number(target.stamina || 0) - staminaLoss, 0, 100),
    }, damage, '탐험 중 피해');
    next = addEventLog(next, `${actor?.name || '파티'}가 ${row.title} 대응에 실패했습니다. HP -${damage}, 스태미나 -${staminaLoss}.`);
  }

  return afterAction(
    recordResearchEvent(next, { kind: 'action', action, ok }),
    actingActorId,
    Math.max(1, Number(def.staminaCost || 14)),
    Math.max(1, Number(def.hungerAdd || 3)),
    options,
  );
}
