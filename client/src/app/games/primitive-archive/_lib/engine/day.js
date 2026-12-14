import { clamp, difficultyPreset, rollWeather, seasonForDay } from '../primitiveArchiveData.js';
import { itemName } from '../primitiveArchiveText.js';
import { normalizeFounderHistory, recordFounderDeath } from '../primitiveArchiveFounders.js';
import { normalizeLineage, tickLineageDay, observeLineageDeaths } from '../primitiveArchiveLineage.js';
import { isAnnualMode } from '../primitiveArchiveCalendar.js';
import {
  addLog, withNormalizedAcademicSelections, hasTechPassive, averageBodyTemp, getActor, updateActor,
  livingParty,
} from './state.js';
import {
  recordResearchEvent, autoResearchForDay, autoResearchForTurn, autoCivicsForDay, autoCivicsForTurn,
} from './advancement.js';
import { campFireActive, actionBodyTempDelta } from './actionRules.js';
import { autoAssignTribeWorkers } from './workforce.js';
import { settleTribeDay } from './settlement.js';
import { annualActionStamp, runSettlementYearAction } from './annual.js';
import {
  nightSurvivalProjection, nightDeathReason, settlementEveningPlan, SEASON_PLAN_MAX_CHARGES,
  SEASON_PLAN_WEATHER_MULTIPLIER, seasonPlanCharges,
} from './night.js';

export function afterAction(state, actorId, staminaCost, hungerAdd = 3, options = {}) {
  if (isAnnualMode(state)) return withNormalizedAcademicSelections({ ...state, ap: Math.max(0, Number(state.ap || 0) - 1) });
  const actor = getActor(state, actorId);
  const bodyTemp = clamp(
    Number(actor.bodyTemp ?? 37) + actionBodyTempDelta(state, actorId, Number(options.warmthAdd || 0)),
    25,
    39,
  );
  let next = updateActor(state, actorId, {
    stamina: clamp(Number(actor.stamina || 0) - staminaCost, 0, 100),
    hunger: clamp(Number(actor.hunger || 0) + hungerAdd, 0, 100),
    bodyTemp,
  });
  next.ap = Math.max(0, Number(next.ap || 0) - 1);
  next = autoResearchForTurn(next);
  next = autoCivicsForTurn(next);
  if (next.ap <= 0 && !next.ended) next = advanceDay(next, options);
  return withNormalizedAcademicSelections(next);
}

// Advance the existing settlement boundary without inventing personal actions.
export function settlementDayStatus(state) {
  const reason = state.ended ? '종료된 런입니다.'
    : !livingParty(state).length ? '운영을 이어갈 생존 대원이 없습니다.'
      : !state.research?.completed?.SETTLEMENT || !state.research?.completed?.FOOD_STORAGE
        ? '정착과 식량 저장 연구가 필요합니다.'
        : Number(state.camp?.shelterLevel || 0) < 1 || Number(state.tribe?.population || 0) < 1
          || Number(state.tribe?.morale || 0) <= 0 ? '거처와 활동 가능한 공동체가 필요합니다.'
          : !Number.isFinite(state.ap) || state.ap <= 0 ? '포기할 개인 행동력이 없습니다.' : '';
  return { enabled: !reason, reason };
}

export function runSettlementDayAction(state, expected, options = {}) {
  if (isAnnualMode(state)) return runSettlementYearAction(state, expected, options);
  if (!expected || expected.runId !== state.runId || expected.day !== state.day
    || expected.ap !== state.ap || expected.updatedAt !== state.updatedAt
    || !settlementDayStatus(state).enabled) return state;
  const current = state;
  return advanceDay(addLog({ ...current, ap: 0 },
    `정착 운영으로 하루 진행: 남은 개인 AP ${current.ap} 포기. 개인 행동 없이 실제 비축으로 밤을 정산합니다.`), options);
}

export function advanceDay(state, options = {}) {
  if (isAnnualMode(state)) return runSettlementYearAction(state, annualActionStamp(state), options);
  if (state.ended) return state;
  state = { ...state, founderHistory: normalizeFounderHistory(state.founderHistory, state),
    lineage: normalizeLineage(state.lineage, state) };
  // Party meals, crafting and discoveries can change the shared stock after
  // the morning plan. Re-plan automatic workers and allocate unassigned
  // settlers after SETTLEMENT, while preserving every explicitly manual job.
  const settlementWorkforce = Boolean(state.research?.completed?.SETTLEMENT);
  const assignWorkforce = !state.ended && (options.autoWorkforce || settlementWorkforce);
  const current = assignWorkforce
    ? autoAssignTribeWorkers(state, options.autoWorkforce ? 'auto' : 'settlement')
    : state;
  return settleNextDay(current, options);
}

function settleNextDay(state, options) {
  const evening = settlementEveningPlan(state);
  state = evening.state;
  const preset = difficultyPreset(state);
  const weather = rollWeather(state.day + 1, options.rng || Math.random);
  const fireActive = campFireActive(state);
  const fuelSaverNight = hasTechPassive(state, 'CAMP_FUEL_SAVER') && Number(state.day || 1) % 2 === 1;
  const fuelUsed = fireActive && !fuelSaverNight ? 1 : 0;
  const nightDeaths = [];
  const party = state.party.map((member) => {
    const projection = nightSurvivalProjection(state, member);
    const { hp, hunger, bodyTemp } = projection;
    const hpBefore = Number(member.hp || 0);
    const deathRecord = hpBefore > 0 && hp <= 0 ? {
      day: Number(state.day || 1),
      source: 'night',
      hpBefore,
      damage: projection.damage,
      coldDamage: projection.coldDamage,
      hungerDamage: projection.hungerDamage,
      hypothermiaDamage: projection.hypothermiaDamage,
      reason: nightDeathReason(projection),
    } : null;
    if (deathRecord) nightDeaths.push({ id: member.id, name: member.name || member.id, hpBefore, record: deathRecord });
    const shelterRecovery = (34 + Number(state.camp.shelterLevel || 0) * 8) * preset.staminaRecoveryMultiplier;
    return {
      ...member,
      ...(deathRecord ? { deathRecord } : {}),
      stamina: clamp(Number(member.stamina || 0) + shelterRecovery, 0, 100),
      hunger,
      bodyTemp,
      hp,
    };
  });
  const ended = party.every((member) => Number(member.hp || 0) <= 0);
  let next = {
    ...state,
    day: state.day + 1,
    ap: state.apMax,
    weather,
    party,
    camp: { ...state.camp, fuel: Math.max(0, Number(state.camp.fuel || 0) - fuelUsed) },
    exploration: {
      ...state.exploration,
      seasonPlanCharges: Math.max(0, seasonPlanCharges(state) - (seasonPlanCharges(state) > 0 ? 1 : 0)),
    },
    ended,
  };
  for (const death of nightDeaths) next = recordFounderDeath(next, death.id, death.record);
  next = observeLineageDeaths(next);
  next = tickLineageDay(next);
  const tempNote = `평균 체온 ${averageBodyTemp(next).toFixed(1)}도`;
  const note = next.ended
    ? '파티가 더 이상 움직일 수 없습니다. 런을 종료하고 기록을 남기세요.'
    : `새로운 날입니다. 날씨: ${weather.name}, ${weather.temp}도 · ${tempNote}`;
  let logged = addLog(next, fuelUsed ? `${note} 모닥불 연료를 1 소비했습니다.` : note);
  if (evening.meals.length || evening.woodSpent) {
    const meals = evening.meals.map((row) => `${row.name} ${row.items.map(itemName).join('·')}`).join(', ');
    logged = addLog(logged, `정착지 저녁 관리: ${meals ? `배식 ${meals}` : '추가 배식 없음'}${evening.woodSpent ? ` · 나무 ${evening.woodSpent} 소비, 연료 +${evening.fuelAdded}` : ''}. 실제 비축분 사용 · AP 소모 없음.`);
  }
  if (Number(state.camp.fireLevel || 0) > 0 && !fireActive) {
    logged = addLog(logged, '모닥불 연료가 없어 모닥불 보온 없이 밤을 보냈습니다. 대피소와 보온 장비만 추위를 막았습니다.');
  }
  if (seasonPlanCharges(state) > 0) {
    logged = addLog(logged, `계절 대비 계획 적용. 야영 추위 피해 ${Math.round((1 - SEASON_PLAN_WEATHER_MULTIPLIER) * 100)}% 감소 · 남은 대비 ${seasonPlanCharges(state) - 1}/${SEASON_PLAN_MAX_CHARGES}.`);
  }
  for (const death of nightDeaths) {
    const causes = [
      death.record.hypothermiaDamage > 0 ? `저체온 ${death.record.hypothermiaDamage}` : '',
      death.record.hungerDamage > 0 ? `허기 ${death.record.hungerDamage}` : '',
      death.record.coldDamage > 0 ? `추위 ${death.record.coldDamage}` : '',
    ].filter(Boolean).join(' · ');
    logged = addLog(logged, `사망: ${death.name} HP ${death.hpBefore}→0 · 원인 ${causes}.`);
  }
  const previousSeason = seasonForDay(state.day);
  const currentSeason = seasonForDay(next.day);
  if (previousSeason.id !== currentSeason.id) {
    logged = addLog(logged, `계절 전환: ${currentSeason.name}. ${currentSeason.note}`);
  }
  logged = settleTribeDay(logged);
  return withNormalizedAcademicSelections(recordResearchEvent(
    autoCivicsForDay(autoResearchForDay(logged)),
    { kind: 'day', weatherId: weather.id, fireKept: fireActive },
  ));
}
