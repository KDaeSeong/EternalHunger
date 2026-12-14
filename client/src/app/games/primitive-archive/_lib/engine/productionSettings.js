import { normalizeTribeState } from '../primitiveArchiveData.js';
import { itemName } from '../primitiveArchiveText.js';
import { getTechnology, getCivic } from '../primitiveArchiveResearch.js';
import {
  normalizeAncestralFaith, consumeAncestralFavor, ancestralFaithRows, studyContributionBonus,
} from '../primitiveArchiveAncestralFaith.js';
import {
  normalizeProjectTradition, reserveEducationTradition, settleEducationTradition,
  educationTraditionReason,
} from '../primitiveArchiveProjectTradition.js';
import { isAnnualMode } from '../primitiveArchiveCalendar.js';
import { isValidTribeProcessingPlan, normalizeTribeProcessingPlan } from '../primitiveArchiveProcessing.js';
import { isValidTribeEducationPlan, normalizeTribeEducationPlan } from '../primitiveArchiveEducation.js';
import { addLog, livingActorForAction } from './state.js';
import { formatRequires, formatGains } from './projects.js';
import {
  annualCommunitySupplySources, productionReceiptPeriod, PRODUCTION_ACTION_RECIPES,
  CIVILIZATION_ACTION_DEFS, processingPlanFor, productionGuideResearchRequirements, educationPlanFor,
  tribeEducationUnlocked, tribeEducationCalculation, tribeProcessingCalculation,
} from './production.js';
import { SPECIALIZED_ACTION_DEFS } from './communityActions.js';

function productionGuideInventoryQuantity(inventory, itemId) {
  const quantity = Object.hasOwn(inventory || {}, itemId) ? inventory[itemId] : 0;
  return typeof quantity === 'number' && Number.isFinite(quantity)
    && quantity >= 0 && quantity <= Number.MAX_SAFE_INTEGER ? quantity : null;
}

function productionGuideMaterialRows(state, cost) {
  return Object.entries(cost).map(([id, required]) => {
    const current = productionGuideInventoryQuantity(state.inventory, id);
    return { id, name: itemName(id), current, required, met: current !== null && current >= required };
  });
}

export function configureTribeEducationAction(state, plan) {
  if (state.ended || !isValidTribeEducationPlan(plan)
    || (plan.teachers > 0 && !tribeEducationUnlocked(state))) return state;
  if (educationPlanFor(state).teachers === plan.teachers) return state;
  const selected = normalizeTribeEducationPlan(plan);
  return addLog({ ...state, tribe: { ...state.tribe, educationPlan: selected } }, selected.teachers
    ? `공교육 계획: 기록대 중 교원 최대 ${selected.teachers}명. 다음 아침 기존 종이를 소비해 사회 제도를 연구하며, 수업에 참여한 인원은 일반 기술 연구에서 제외됩니다.`
    : '공교육 계획을 껐습니다. 기록대 배치는 그대로 유지합니다.');
}

export function tribeEducationSummary(state) {
  return tribeEducationSummaryFor(state, normalizeTribeState(state.tribe));
}

export function educationTraditionSummary(state, actorId = '') {
  const tradition = normalizeProjectTradition(state.projectTradition, state);
  const faith = normalizeAncestralFaith(state.ancestralFaith, state);
  const calculation = tribeEducationCalculation(state, normalizeTribeState(state.tribe));
  const { plan, civic, teachers, progressBefore, expectedPoints } = calculation;
  const actor = actorId ? livingActorForAction(state, actorId) : state.party.find(row => Number(row.hp || 0) > 0);
  const pending = tradition.pending;
  const receipt = tradition.lastSettlement;
  const sourceId = faith.active?.founderId || pending?.founderId || (receipt?.kind === 'education' ? receipt.founderId : '') || '';
  const source = sourceId ? ancestralFaithRows(state).find(row => row.founderId === sourceId) : null;
  const enabled = tradition.origin === 'new_run';
  const bonusPoints = civic ? studyContributionBonus(expectedPoints, Math.max(0, civic.cost - progressBefore)) : 0;
  const reason = state.ended ? '종료된 런에서는 교육 전승을 예약할 수 없습니다.'
    : !enabled ? '이전 저장은 교육 전승을 새로 활성화하지 않습니다. 기존 교육과 기록은 유지합니다.'
      : !actor ? '현재 활동 중인 생존 대원을 선택해야 합니다.'
        : Number(state.ap || 0) < 1 ? '예약은 AP를 소비하지 않지만 활동할 행동력 1 이상이 필요합니다.'
          : pending ? '이미 다음 아침의 전승이 예약되어 있습니다. 사업·가공·교육은 하루 한 건을 공유합니다.'
            : tradition.lastReservedDay === state.day ? '사업·가공·교육 전승은 하루 한 건만 예약할 수 있습니다.'
              : faith.origin !== 'new_run' || faith.active?.domain !== 'study' || !(faith.active.remaining >= 1)
                ? '오늘 유효한 연구·회의 가르침 또는 가호의 남은 사용권 1회가 필요합니다.'
                : !source || source.status === 'unconfirmed' ? '전승 제공자의 실제 생애와 기여를 확인할 수 없습니다.'
                  : calculation.blockedReason ? calculation.blockedReason
                    : teachers < 1 || expectedPoints <= 0 ? '실제 교원·기존 종이와 기본 수업 진척이 필요합니다.'
                      : bonusPoints <= 0 ? '기본 수업만으로 대상 제도가 완성되어 추가 전승을 예약하지 않습니다.' : '';
  const nameOf = id => state.founderHistory?.members?.find(row => row.actorId === id)?.name || id;
  const educationPending = pending?.kind === 'education' ? pending : null;
  const educationReceipt = receipt?.kind === 'education' ? receipt : null;
  const pendingText = educationPending
    ? `${educationPending.reservedDay}일차 예약 · ${educationPending.dueDay}일차 아침 · ${getCivic(educationPending.civicId)?.name || educationPending.civicId} · 교원 상한 ${educationPending.teachers}명 · ${nameOf(educationPending.founderId)}. 사용권은 이미 소비했으며 실제 기본 수업 뒤에만 남은 필요량 안에서 전승을 적용합니다. 취소·조건 변경·미실행은 이월·환급하지 않습니다.`
    : pending ? `${pending.dueDay}일차 아침의 다른 전승이 예약되어 있어 교육 전승을 함께 예약할 수 없습니다.` : '';
  const lastSettlementText = educationReceipt
    ? `${educationReceipt.day}일차 교육 전승 · ${getCivic(educationReceipt.civicId || educationReceipt.reservedCivicId)?.name || '대상 없음'} · ${nameOf(educationReceipt.founderId)} · 실제 교원 ${educationReceipt.teachers}명 · 종이 ${educationReceipt.paperSpent}장 · 기본 ${educationReceipt.basePoints} + 전승 ${educationReceipt.bonusPoints}CP. ${educationTraditionReason(educationReceipt.reason)}`
    : receipt ? '직전 전승 정산은 다른 공동 작업입니다. 교육 실기여로 합산하지 않습니다.' : '';
  return { enabled, canReserve: !reason, canCancel: Boolean(!state.ended && actor && state.ap >= 1
      && educationPending && educationPending.reservedDay === state.day), reason,
    costText: '기존 연구·회의 전승 사용권 1회 · 예약 시 선소비 · AP/ST·재료·시간 소모 0 · 보유 AP 1 이상',
    effectText: '바로 다음 아침 같은 교원 상한·같은 제도의 실제 기본 수업 뒤에만 기존 전승 최대 +2CP. 교원마다 지급하지 않으며 다른 제도로 넘기지 않습니다. 사업·가공과 하루 한 건을 공유하고 취소·만료는 무환급입니다.',
    evidenceText: source ? `${source.name}의 실제 연구·회의·외교·공동 운영 기여가 전승의 근거입니다. ${source.status === 'deceased' ? '확인된 사망자의 가호' : '살아 있는 인물의 가르침'}도 같은 한도를 사용합니다.`
      : '실제 연구·회의·외교·공동 운영 공로를 가진 창건자의 당일 연구·회의 전승이 필요합니다.',
    summaryText: state.ended ? '런 종료로 예약을 실행하지 않습니다. 실제 정산 없이 성과를 만들지 않습니다.' : pendingText || reason || '기존 사용권 1회를 다음 아침의 실제 공교육에 예약할 수 있습니다.',
    pending: pending ? { ...pending } : null, pendingText, lastSettlement: educationReceipt ? { ...educationReceipt } : null,
    lastSettlementText, records: (tradition.educationRecords || []).map(row => ({ ...row,
      text: `${getCivic(row.civicId)?.name || row.civicId} · ${nameOf(row.founderId)} · 실제 적용 ${row.applications}회 / 전승 ${row.appliedPoints}CP · ${row.firstDay}~${row.lastDay}일차` })),
    selectedCivicId: civic?.id || '', selectedCivicName: civic?.name || '', selectedTeachers: plan.teachers,
    founderId: source?.founderId || '', founderName: source?.name || '',
    modeLabel: source ? source.status === 'deceased' ? '시조신의 가호' : source.status === 'unconfirmed' ? '제공 인물 확인 불가' : '생전 가르침' : '',
    executorName: actor?.name || '', availableCharges: faith.active?.domain === 'study' ? faith.active.remaining : 0,
    teachers, basePoints: expectedPoints, bonusPoints: reason ? 0 : bonusPoints };
}

export function reserveEducationTraditionAction(state, actorId) {
  const summary = educationTraditionSummary(state, actorId || '');
  if (!livingActorForAction(state, actorId)) return addLog(state, '현재 활동 중인 생존 대원을 선택해야 합니다.');
  if (!summary.canReserve) return addLog(state, summary.reason);
  const paid = consumeAncestralFavor(state, 'study', { attempted: true });
  const reserved = reserveEducationTradition(paid,
    { civicId: summary.selectedCivicId, teachers: summary.selectedTeachers, founderId: summary.founderId });
  if (reserved === paid) return state;
  return addLog(reserved, `${summary.founderName}의 연구·회의 전승 1회를 ${summary.selectedCivicName} 공교육의 ${state.day + 1}일차 아침에 예약했습니다. 사용권은 선소비하며 실제 기본 수업에만 전승을 적용합니다. 취소·만료는 무환급입니다.`);
}

export function cancelEducationTraditionAction(state, actorId) {
  const summary = educationTraditionSummary(state, actorId || '');
  if (!livingActorForAction(state, actorId) || !summary.canCancel) return state;
  return addLog(settleEducationTradition(state, { cancelled: true }),
    '교육 전승 예약을 취소했습니다. 사용권과 오늘의 예약 기회는 환급하지 않습니다. AP·ST·재료·시간은 추가 소비하지 않습니다.');
}

export function tribeEducationSummaryFor(state, tribe) {
  const calculation = tribeEducationCalculation(state, tribe);
  const { plan, scholars, paperStock, unlocked, civic, teachers, generalScholars,
    requestedPoints, expectedPoints, blockedReason, statusText } = calculation;
  const receipt = tribe.lastProduction?.education || null;
  const receiptText = receipt
    ? `${productionReceiptPeriod(state)} 공교육 · 교원 ${receipt.teachers}/${receipt.teachersRequested}명 · 종이 ${receipt.spent.paper || 0}장 소비 · ${getCivic(receipt.civicId)?.name || '대상 없음'} 실제 +${receipt.appliedPoints}CP · 일반 연구 일손 ${receipt.generalScholars}명 · ${receipt.reason}`
    : '이전 공교육 정산 미기록';
  return { plan: { ...plan }, unlocked, canConfigure: !state.ended, scholars, teachers, generalScholars,
    paperStock, requestedPoints, expectedPoints, civicId: civic?.id || '', civicName: civic?.name || '',
    materialRows: [{ id: 'paper', name: itemName('paper'), current: productionGuideInventoryQuantity(state.inventory, 'paper'),
      required: null, supplyOnly: true }], researchRequirements: [],
    blockedReason, statusText, receipt, receiptText,
    timingText: isAnnualMode(state)
      ? '현재 배치와 기존 종이만의 연간 전망입니다. 다음 연간 정산의 건설 후 일반 기록대 연구 전에, 실제 교원 1명이 종이 1장을 소비해 최대 2CP를 생산합니다. 뒤에 가공한 종이는 다음 연간 운영부터 쓰며 개인 AP·ST는 소비하지 않습니다.'
      : '현재 배치와 기존 종이 비축만으로 계산한 전망입니다. 다음 아침 건설 후, 일반 기록대 연구 전에 실제로 정산합니다. 교원 1명은 종이 1장을 소비해 최대 2CP를 생산하며, 남은 진척만 적용합니다. 같은 아침 뒤에 가공한 종이는 다음 날부터 사용합니다. 개인 AP·ST는 소비하지 않습니다.' };
}

export function configureTribeProcessAction(state, plan) {
  if (state.ended || !isValidTribeProcessingPlan(plan)) return state;
  const current = processingPlanFor(state);
  if (current.actionId === plan.actionId && current.targetStock === plan.targetStock) return state;
  const selected = normalizeTribeProcessingPlan(plan);
  const label = CIVILIZATION_ACTION_DEFS.find(row => row.id === selected.actionId)?.label;
  return addLog({ ...state, tribe: { ...state.tribe, processingPlan: selected } }, selected.actionId
    ? `공동체 가공 계획: ${label} · 목표 재고 ${selected.targetStock}개. 직접 배치한 가공대가 다음 아침 실제 재료로 집행합니다.`
    : '공동체 가공 계획을 껐습니다. 가공대 수동 배치는 그대로 유지합니다.');
}

export function tribeProcessingSummary(state) {
  return tribeProcessingSummaryFor(state, normalizeTribeState(state.tribe));
}

export function tribeProcessingSummaryFor(state, tribe) {
  const calculation = tribeProcessingCalculation(state, tribe);
  const { plan, workers, recipe, currentStock, batches, outputQuantity, reason } = calculation;
  const options = CIVILIZATION_ACTION_DEFS.filter(row => PRODUCTION_ACTION_RECIPES[row.id]
    && (!row.annualOnly || isAnnualMode(state))).map(profile => {
    const actual = PRODUCTION_ACTION_RECIPES[profile.id];
    const unlocked = Boolean(state.research?.completed?.SETTLEMENT && state.research?.completed?.[profile.techId]);
    return { id: profile.id, label: profile.label, unlocked,
      lockedReason: unlocked ? '' : !state.research?.completed?.SETTLEMENT ? '정착 연구가 필요합니다.'
        : `${getTechnology(profile.techId)?.name || profile.techId} 연구가 필요합니다.`,
      costText: formatRequires(actual.cost), outputText: formatGains(actual.reward),
      materialRows: productionGuideMaterialRows(state, actual.cost),
      researchRequirements: productionGuideResearchRequirements(state, ['SETTLEMENT', profile.techId]),
      outputItemId: actual.reward[0][0], outputQuantity: actual.reward[0][1] };
  });
  const selected = options.find(option => option.id === plan.actionId);
  const acquisitionActions = isAnnualMode(state) ? [] : SPECIALIZED_ACTION_DEFS.map(profile => ({ id: profile.id, label: profile.label,
    zoneIds: [...profile.zoneIds], gains: profile.gains.map(gain => [...gain]),
    researchRequirements: productionGuideResearchRequirements(state, [profile.techId]) }));
  const receipt = state.tribe?.lastProduction?.processing || null;
  const receiptProfile = receipt ? CIVILIZATION_ACTION_DEFS.find(row => row.id === receipt.actionId) : null;
  const receiptText = receipt
    ? `${productionReceiptPeriod(state)} ${receiptProfile?.label || '공동체 가공'} · 가공대 ${receipt.workers}명 · ${receipt.batches}묶음${receipt.bonusBatches ? ` (기본 ${receipt.batches - receipt.bonusBatches} + 전승 ${receipt.bonusBatches})` : ''} · 투입 ${formatRequires(receipt.spent)} · 산출 ${formatGains(Object.entries(receipt.gains))} · ${receipt.reason}`
    : '이전 가공 정산 미기록';
  return { plan: { ...plan }, options, workers, currentStock,
    materialRows: selected?.materialRows || [], researchRequirements: selected?.researchRequirements || [], acquisitionActions,
    costText: recipe ? formatRequires(recipe.cost) : '', outputText: recipe ? formatGains(recipe.reward) : '',
    expectedBatches: batches, expectedOutput: batches * outputQuantity,
    canConfigure: !state.ended, blockedReason: batches > 0 ? '' : reason, statusText: reason,
    timingText: isAnnualMode(state)
      ? '현재 실제 재고만의 연간 가공 전망입니다. 다음 연간 생산·건설·교육·연구·전체 인구 배식 뒤 가공대 1명당 최대 1묶음을 집행합니다. 전승 추가 1묶음도 재료 전액을 소비하며 개인 AP·ST는 쓰지 않습니다.'
      : '현재 재고만의 미리보기입니다. 다음 아침 원재료 생산·건설·연구·공동체와 가구 배식 후 남은 실제 재료로 집행합니다. 가공대 1명당 하루 최대 1묶음이며, 전승 예약은 추가 재료를 전액 지불해 최대 1묶음을 더 생산합니다. 묶음 생산으로 목표를 조금 넘을 수 있습니다. 개인 AP·ST를 쓰지 않습니다.',
    receipt, receiptText,
    ...(isAnnualMode(state) ? { annualMode: true, communitySources: annualCommunitySupplySources(state) } : {}) };
}
