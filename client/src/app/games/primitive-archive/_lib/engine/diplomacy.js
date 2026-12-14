import { RIVAL_TRIBES, clamp, normalizeDiplomacyState } from '../primitiveArchiveData.js';
import { objectParticle } from '../primitiveArchiveText.js';
import { researchSystemStatus } from '../primitiveArchiveResearch.js';
import { recordFounderDeed } from '../primitiveArchiveFounders.js';
import { isAnnualMode } from '../primitiveArchiveCalendar.js';
import { normalizeState, addLog, spendResources, addItems, hasResources } from './state.js';
import { exchangeTechnology, formatRequires, formatGains } from './projects.js';
import { addResearchProgress } from './advancement.js';
import { afterAction } from './day.js';
import { updateActorAfterActionDamage } from './regions.js';
import {
  TRADE_ROUTE_MAX_CHARGES, TRADE_ROUTE_RELATION_BONUS, tradeRouteCharges, effectiveTradeCost,
} from './communityActions.js';

function relationStatus(value) {
  const relation = Number(value || 0);
  if (relation <= -40) return { label: '적대', tone: 'hostile' };
  if (relation < 0) return { label: '경계', tone: 'wary' };
  if (relation < 20) return { label: '중립', tone: 'neutral' };
  if (relation < 50) return { label: '우호', tone: 'friendly' };
  return { label: '동맹', tone: 'allied' };
}

function diplomacyActor(state, actorId = '') {
  const requested = String(actorId || '').trim();
  const actor = requested
    ? state.party.find((member) => member.id === requested)
    : state.party.find((member) => Number(member.hp || 0) > 0);
  return actor && Number(actor.hp || 0) > 0 ? actor : null;
}

export function rivalTribeRows(state, actorId = '') {
  const current = normalizeState(state);
  const diplomacy = normalizeDiplomacyState(current.diplomacy);
  const researchStatus = researchSystemStatus(current);
  const actor = diplomacyActor(current, actorId);
  const exchangeTech = exchangeTechnology(current);
  return RIVAL_TRIBES.map((rival) => {
    const contact = diplomacy.contacts[rival.id];
    const relation = relationStatus(contact.relation);
    const actedToday = Number(contact.lastActionDay || 0) === Number(current.day || 1);
    const commonReady = contact.known && !current.ended && Number(current.ap || 0) > 0 && !actedToday && Boolean(actor);
    const routeCharges = tradeRouteCharges(current);
    const tradeCost = effectiveTradeCost(rival.tradeCost, routeCharges > 0);
    return {
      ...rival,
      ...contact,
      relationLabel: relation.label,
      relationTone: relation.tone,
      relationPct: clamp((Number(contact.relation || 0) + 100) / 2, 0, 100),
      actedToday,
      actorId: actor?.id || '',
      actorName: actor?.name || '',
      canAct: commonReady,
      statusText: !contact.known
        ? '미접촉'
        : current.ended
          ? '경기 종료'
          : actedToday
            ? '오늘 교섭 완료'
            : Number(current.ap || 0) <= 0
              ? '행동력 부족'
              : !actor ? '살아 있는 교섭 대원을 선택해야 합니다.' : '교섭 가능',
      tradeCostText: formatRequires(tradeCost),
      baseTradeCostText: formatRequires(rival.tradeCost),
      tradeRewardText: formatGains(Object.entries(rival.tradeReward)),
      tradeRouteActive: routeCharges > 0,
      tradeRouteCharges: routeCharges,
      giftCostText: formatRequires(rival.giftCost),
      exchangeCostText: formatRequires(rival.exchangeCost),
      exchangeBlockedReason: !researchStatus.unlocked
        ? '연구 체계가 아직 열리지 않아 지식을 기록할 수 없습니다.'
        : !exchangeTech ? '교류로 진행할 연구가 없습니다.' : '',
      canTrade: commonReady && hasResources(current.inventory, tradeCost),
      canGift: commonReady && hasResources(current.inventory, rival.giftCost),
      canExchange: commonReady
        && Number(contact.relation || 0) >= 20
        && researchStatus.unlocked
        && Boolean(exchangeTech)
        && hasResources(current.inventory, rival.exchangeCost),
      canRaid: !isAnnualMode(current) && commonReady && Boolean(current.research.completed?.HUNTING),
      raidBlockedReason: isAnnualMode(current) ? '개인 원정 전투는 일일 운영에서만 실행합니다.' : '',
    };
  });
}

export function runDiplomacyAction(state, actorId, rivalId, actionId, options = {}) {
  if (isAnnualMode(state) && actionId === 'raid') return state;
  const current = normalizeState(state);
  if (current.ended || Number(current.ap || 0) <= 0) return addLog(current, '외교 행동에 사용할 행동력이 부족합니다.');
  const rival = RIVAL_TRIBES.find((row) => row.id === rivalId);
  const row = rivalTribeRows(current, actorId).find((item) => item.id === rivalId);
  if (!rival || !row?.known) return addLog(current, '아직 접촉하지 않은 부족입니다.');
  if (row.actedToday) return addLog(current, `${rival.name}과(와)는 오늘 이미 교섭했습니다.`);
  if (!['trade', 'gift', 'exchange', 'raid'].includes(actionId)) return current;

  const actor = diplomacyActor(current, actorId);
  if (!actor) return addLog(current, '살아 있는 교섭 대원을 선택해야 합니다.');
  const diplomacy = normalizeDiplomacyState(current.diplomacy);
  const contact = diplomacy.contacts[rival.id];
  const activeTradeRouteCharges = tradeRouteCharges(current);
  const tradeRouteApplied = actionId === 'trade' && activeTradeRouteCharges > 0;
  const tradeCost = effectiveTradeCost(rival.tradeCost, tradeRouteApplied);
  let next = current;
  let relationDelta = 0;
  let trustDelta = 0;
  let tradesDelta = 0;
  let staminaCost = 7;
  let outcome = '';
  let deedSucceeded = actionId !== 'raid';

  if (actionId === 'trade') {
    if (!hasResources(next.inventory, tradeCost)) return addLog(next, `교역 자원이 부족합니다. 필요: ${formatRequires(tradeCost)}.`);
    const rewardEntries = Object.entries(rival.tradeReward).map(([itemId, qty], index) => [
      itemId,
      Number(qty || 0) + (index === 0 && next.research.completed?.FOREIGN_TRADE ? 1 : 0),
    ]);
    next = {
      ...next,
      inventory: addItems(spendResources(next.inventory, tradeCost), rewardEntries),
    };
    relationDelta = 6 + (tradeRouteApplied ? TRADE_ROUTE_RELATION_BONUS : 0);
    trustDelta = 2;
    tradesDelta = 1;
    outcome = `${rival.name} 교역: ${formatRequires(tradeCost)} 제공 · ${formatGains(rewardEntries)}${tradeRouteApplied ? ` · 교역로 효과 관계 +${TRADE_ROUTE_RELATION_BONUS}, 남은 교역 ${activeTradeRouteCharges - 1}/${TRADE_ROUTE_MAX_CHARGES}` : ''}.`;
  }

  if (actionId === 'gift') {
    if (!hasResources(next.inventory, rival.giftCost)) return addLog(next, `선물 자원이 부족합니다. 필요: ${formatRequires(rival.giftCost)}.`);
    next = { ...next, inventory: spendResources(next.inventory, rival.giftCost) };
    relationDelta = 12;
    trustDelta = 4;
    staminaCost = 5;
    outcome = `${rival.name}에 ${objectParticle(formatRequires(rival.giftCost))} 선물했습니다. 관계 +${relationDelta}.`;
  }

  if (actionId === 'exchange') {
    if (Number(contact.relation || 0) < 20) return addLog(next, '지식 교류는 관계 20 이상의 우호 부족과만 가능합니다.');
    if (!researchSystemStatus(next).unlocked) return addLog(next, '연구 체계가 아직 열리지 않아 지식을 기록할 수 없습니다.');
    if (!hasResources(next.inventory, rival.exchangeCost)) return addLog(next, `지식 교류 자원이 부족합니다. 필요: ${formatRequires(rival.exchangeCost)}.`);
    const tech = exchangeTechnology(next);
    if (!tech) return addLog(next, '교류로 진행할 연구가 없습니다.');
    next = { ...next, inventory: spendResources(next.inventory, rival.exchangeCost) };
    next = addResearchProgress(next, tech.id, rival.exchangePoints, `${rival.name} 지식 교류`);
    relationDelta = 5;
    trustDelta = 3;
    staminaCost = 6;
    outcome = `${rival.name}과(와) ${tech.name} 지식을 교류했습니다. +${rival.exchangePoints}RP.`;
  }

  if (actionId === 'raid') {
    if (!next.research.completed?.HUNTING) return addLog(next, '약탈을 시도하려면 수렵 연구가 필요합니다.');
    const huntSkill = Number(actor?.stats?.hunt || 5);
    const successChance = clamp(0.34 + huntSkill * 0.035, 0.42, 0.78);
    const success = (options.rng || Math.random)() < successChance;
    relationDelta = success ? -26 : -18;
    trustDelta = success ? -12 : -8;
    staminaCost = success ? 14 : 18;
    if (success) {
      deedSucceeded = true;
      const rewards = Object.entries(rival.raidReward);
      next = { ...next, inventory: addItems(next.inventory, rewards) };
      outcome = `${rival.name} 약탈 성공: ${formatGains(rewards)} · 관계 ${relationDelta}.`;
    } else {
      next = updateActorAfterActionDamage(next, actor.id,
        { hp: clamp(Number(actor.hp || 0) - 14, 0, 100) }, 14, '약탈 반격');
      outcome = `${rival.name} 약탈 실패: ${actor?.name || '대원'} HP -14 · 관계 ${relationDelta}.`;
    }
  }

  const nextContact = {
    ...contact,
    known: true,
    relation: clamp(Number(contact.relation || 0) + relationDelta, -100, 100),
    trust: clamp(Number(contact.trust || 0) + trustDelta, 0, 100),
    trades: Number(contact.trades || 0) + tradesDelta,
    lastActionDay: Number(current.day || 1),
  };
  next = {
    ...next,
    diplomacy: {
      ...diplomacy,
      contacts: { ...diplomacy.contacts, [rival.id]: nextContact },
      actionSerial: Number(diplomacy.actionSerial || 0) + 1,
      tradeRouteCharges: tradeRouteApplied ? activeTradeRouteCharges - 1 : activeTradeRouteCharges,
      lastOutcome: outcome,
    },
  };
  next = recordFounderDeed(next, { actorId: actor.id, kind: 'diplomacy', success: deedSucceeded, target: `${rival.id}:${actionId}` });
  next = addLog(next, outcome);
  return afterAction(next, actor.id, staminaCost, 2, options);
}
