import {
  STONE_MONUMENT_PROJECT_ID, TRIBE_PROJECTS, TECH_TREE, TECHNOLOGY_TREE, normalizeProjectState,
  normalizeTribeState, seasonForDay,
} from '../primitiveArchiveData.js';
import { topicParticle, directionParticle } from '../primitiveArchiveText.js';
import { getTechnology, getCivic, prereqsMet, researchSystemStatus } from '../primitiveArchiveResearch.js';
import {
  normalizeAncestralFaith, consumeAncestralFavor, ancestralFaithRows,
} from '../primitiveArchiveAncestralFaith.js';
import {
  normalizeProjectTradition, reserveProjectTradition, projectTraditionReason, reserveProcessingTradition,
  processingTraditionReason, educationTraditionReason,
} from '../primitiveArchiveProjectTradition.js';
import { isAnnualMode } from '../primitiveArchiveCalendar.js';
import { activeMonumentSuccessor, monumentEvidence } from '../primitiveArchiveMonument.js';
import { normalizeState, addLog, hasResources, missingPrereqMessage, livingActorForAction } from './state.js';
import { projectPrereqsMet, projectRows, projectRowsForNormalizedState } from './projects.js';
import { CIVILIZATION_ACTION_DEFS, tribeProcessingCalculation } from './production.js';
import { canSelectActionZone, regionRows } from './regions.js';
import { runResearchAction, civicsSummary } from './researchActions.js';

export function selectProjectAction(state, projectId) {
  const current = normalizeState(state);
  const row = projectRows(current).find((project) => project.id === projectId);
  if (!row) return current;
  if (row.completed) return addLog(current, `${topicParticle(row.name)} 이미 완성된 프로젝트입니다.`);
  if (!row.available) return addLog(current, `${row.name} 착수에 필요한 기술: ${row.missingPrereqs.join(', ') || '없음'}.`);
  return addLog({
    ...current,
    projects: { ...current.projects, selectedProjectId: row.id },
  }, `부족 프로젝트 목표를 ${directionParticle(row.name)} 지정했습니다.`);
}

export function projectTraditionSummary(state, actorId = '') {
  const annualMode = isAnnualMode(state);
  const nextSettlement = annualMode ? '다음 연간 정산' : '다음 아침';
  const duePeriod = day => annualMode && day > state.calendar.startedDay ? `정착 ${day - state.calendar.startedDay}년` : `${day}일차 아침`;
  const tradition = normalizeProjectTradition(state.projectTradition, state);
  const faith = normalizeAncestralFaith(state.ancestralFaith, state);
  const projects = normalizeProjectState(state.projects);
  const tribe = normalizeTribeState(state.tribe);
  const project = TRIBE_PROJECTS.find(row => row.id === projects.selectedProjectId);
  const actor = actorId ? livingActorForAction(state, actorId) : state.party.find(row => Number(row.hp || 0) > 0);
  const sourceId = faith.active?.founderId || tradition.pending?.founderId || '';
  const source = sourceId ? ancestralFaithRows(state).find(row => row.founderId === sourceId) : null;
  const builders = Number(tribe.assignments.builder || 0);
  const progress = Number(projects.progress?.[project?.id] || 0);
  const remainingWork = Math.max(0, Number(project?.work || 0) - progress);
  const baseWork = Math.min(builders, remainingWork);
  const enabled = tradition.origin === 'new_run';
  const reason = state.ended ? '종료된 런에서는 전승 사업을 예약할 수 없습니다.'
    : !enabled ? '이전 저장은 전승 사업을 새로 활성화하지 않습니다. 기존 진행과 사업은 유지합니다.'
      : !actor ? '현재 활동 중인 생존 대원을 선택해야 합니다.'
        : Number(state.ap || 0) < 1 ? '예약에 AP를 소비하지 않지만, 활동할 행동력 1 이상이 남아 있어야 합니다.'
          : tradition.pending ? tradition.pending.kind === 'processing'
            ? '이미 다음 아침의 가공 전승이 예약되어 있습니다. 사업과 가공은 하루 한 건을 함께 사용합니다.'
            : '이미 다음 아침의 전승 사업이 예약되어 있습니다. 선택을 바꿔도 예약을 옮기거나 환급하지 않습니다.'
            : tradition.lastReservedDay === state.day ? '전승 사업은 하루 한 건만 예약할 수 있습니다.'
              : faith.origin !== 'new_run' || faith.active?.domain !== 'craft' || !(faith.active.remaining >= 1)
                ? `${annualMode ? '올해' : '오늘'} 유효한 제작·건설 가르침 또는 가호의 남은 사용권 1회가 필요합니다.`
                : !source || source.status === 'unconfirmed' ? '전승 제공자의 실제 생애와 기여를 확인할 수 없습니다.'
                  : !project ? '현재 선택된 공동 사업이 없습니다.'
                    : projects.completed?.[project.id] ? '현재 선택한 사업은 이미 완성되었습니다.'
                      : !projectPrereqsMet(state, project) ? '현재 선택한 사업의 선행 연구가 필요합니다.'
                        : builders < 1 ? '현재 배치에 실제 건설대 일손이 1명 이상 필요합니다.'
                          : !projects.resourceCommitted?.[project.id] && !hasResources(state.inventory, project.cost || {})
                            ? '현재 선택한 사업에 투입할 실제 착수 자재가 부족합니다.'
                            : remainingWork <= baseWork ? '남은 작업을 기본 건설대 작업만으로 채울 수 있어 추가 전승 작업을 예약하지 않습니다.' : '';
  const nameOf = id => state.founderHistory?.members?.find(row => row.actorId === id)?.name || id;
  const projectNameOf = id => TRIBE_PROJECTS.find(row => row.id === id)?.name || '선택된 사업 없음';
  const pending = tradition.pending;
  const receipt = tradition.lastSettlement;
  const processingNameOf = id => CIVILIZATION_ACTION_DEFS.find(row => row.id === id)?.label || '가공 계획 없음';
  return { enabled, canReserve: !reason, reason,
    costText: '제작·건설 전승 사용권 1회 · AP/ST 소모 0 · 보유 AP 1 이상 필요 · 기존 사업 자재와 실제 건설대 일손 별도',
    effectText: '바로 다음 아침, 같은 사업의 실제 기본 건설 작업이 있을 때만 남은 필요량 안에서 작업 최대 +1. 하루 한 건이며 선택 변경·일손 0·자재 부족·완성 시 만료합니다. 이월·환급·추가 완성 보상은 없습니다.',
    summaryText: state.ended ? '런이 종료되어 예약된 추가 전승 작업은 실행되지 않습니다.'
      : pending?.kind === 'education' ? `${nameOf(pending.founderId)}의 전승을 ${getCivic(pending.civicId)?.name || '공교육'}의 ${duePeriod(pending.dueDay)} 교육에 예약했습니다.`
        : pending?.kind === 'processing' ? `${nameOf(pending.founderId)}의 전승을 ${processingNameOf(pending.actionId)}의 ${duePeriod(pending.dueDay)} 가공에 예약했습니다.`
        : pending ? `${nameOf(pending.founderId)}의 전승을 ${projectNameOf(pending.projectId)}의 ${duePeriod(pending.dueDay)} 공동 작업에 예약했습니다.`
      : reason || `${source.name}의 제작·건설 사용권 1회를 ${project.name}의 ${nextSettlement} 공동 작업에 맡길 수 있습니다.`,
    evidenceText: source ? `${source.name}의 실제 제작 ${Number(source.tallies.craft || 0)}회 · 캠프 관리 ${Number(source.tallies.camp || 0)}회 · 공동 사업 ${Number(source.tallies.project || 0)}회가 제작·건설 전승의 근거입니다. 살아 있는 인물은 가르침, 확인된 사망자는 가호로 이어집니다.`
      : '실제 제작·캠프 관리·공동 사업 기여가 합계 3회 이상인 창건자의 당일 제작·건설 전승이 필요합니다.',
    pending: pending ? { ...pending } : null,
    pendingText: pending?.kind === 'education'
      ? `${pending.dueDay}일차 아침 공교육 전승이 예약되어 있어 사업 전승을 함께 예약할 수 없습니다.`
      : pending?.kind === 'processing'
      ? `${state.ended ? '런 종료로 예약 실행 안 됨. ' : ''}${pending.reservedDay}일차 예약 · ${pending.dueDay}일차 아침 · ${processingNameOf(pending.actionId)} 목표 ${pending.targetStock}개 · ${nameOf(pending.founderId)} · 추가 가공 최대 1묶음. 사업과 가공의 예약은 하루 한 건을 공유합니다.`
      : pending ? `${state.ended ? '런 종료로 추가 작업은 실행되지 않습니다. ' : ''}${pending.reservedDay}일차 예약 · ${pending.dueDay}일차 아침 · ${projectNameOf(pending.projectId)} · ${nameOf(pending.founderId)} · 추가 작업 최대 1. 현재 사업 선택을 바꿔도 예약 대상은 바뀌지 않습니다.` : '',
    lastSettlement: receipt ? { ...receipt } : null,
    lastSettlementText: receipt?.kind === 'education'
      ? `${receipt.day}일차 공교육 · ${nameOf(receipt.founderId)} · ${educationTraditionReason(receipt.reason)}`
      : receipt?.kind === 'processing'
      ? `${receipt.day}일차 아침 · ${processingNameOf(receipt.actionId)} · ${nameOf(receipt.founderId)} · ${processingTraditionReason(receipt.reason)}`
      : receipt ? `${receipt.day}일차 아침 · 예약 ${projectNameOf(receipt.reservedProjectId)} · 실제 정산 ${projectNameOf(receipt.projectId)} · ${nameOf(receipt.founderId)} · 기본 작업 ${receipt.baseWork} + 전승 ${receipt.bonusWork} · 진행 ${receipt.progressBefore} → ${receipt.progressAfter}. ${projectTraditionReason(receipt.reason)}` : '',
    records: tradition.records.map(row => ({ ...row, projectName: projectNameOf(row.projectId), founderName: nameOf(row.founderId),
      text: `${projectNameOf(row.projectId)} · ${nameOf(row.founderId)}의 실제 공동 작업 전승 ${row.appliedWork} · ${row.firstDay}~${row.lastDay}일차 적용${row.completedDay ? ` · ${row.completedDay}일차 완성` : ' · 사업 진행 중'}` })),
    selectedProjectId: project?.id || '', selectedProjectName: project?.name || '',
    founderId: source?.founderId || '', founderName: source?.name || '',
    availableCharges: faith.active?.domain === 'craft' ? faith.active.remaining : 0,
    baseWork, remainingWork, bonusWork: reason ? 0 : 1 };
}

export function reserveProjectTraditionAction(state, actorId) {
  const summary = projectTraditionSummary(state, actorId || '');
  if (!livingActorForAction(state, actorId)) return addLog(state, '현재 활동 중인 생존 대원을 선택해야 합니다.');
  if (!summary.canReserve) return addLog(state, summary.reason);
  const reserved = reserveProjectTradition(consumeAncestralFavor(state, 'craft', { attempted: true }),
    { projectId: summary.selectedProjectId, founderId: summary.founderId });
  return addLog(reserved, `${summary.founderName}의 제작·건설 전승 1회를 ${summary.selectedProjectName}의 ${state.day + 1}일차 아침 실제 공동 작업에 예약했습니다. AP·ST·시간은 소비하지 않습니다.`);
}

export function processingTraditionSummary(state, actorId = '') {
  const tradition = normalizeProjectTradition(state.projectTradition, state);
  const faith = normalizeAncestralFaith(state.ancestralFaith, state);
  const calculation = tribeProcessingCalculation(state);
  const { plan, profile, workers, batches, materialBatches, neededBatches, safeStockBatches } = calculation;
  const actor = actorId ? livingActorForAction(state, actorId) : state.party.find(row => Number(row.hp || 0) > 0);
  const pending = tradition.pending;
  const receipt = tradition.lastSettlement;
  const sourceId = faith.active?.founderId || pending?.founderId || (receipt?.kind === 'processing' ? receipt.founderId : '') || '';
  const source = sourceId ? ancestralFaithRows(state).find(row => row.founderId === sourceId) : null;
  const enabled = tradition.origin === 'new_run';
  const reason = state.ended ? '종료된 런에서는 가공 전승을 예약할 수 없습니다.'
    : !enabled ? '이전 저장은 가공 전승을 새로 활성화하지 않습니다. 기존 생산과 기록은 유지합니다.'
      : !actor ? '현재 활동 중인 생존 대원을 선택해야 합니다.'
        : Number(state.ap || 0) < 1 ? '예약에 AP를 소비하지 않지만, 활동할 행동력 1 이상이 남아 있어야 합니다.'
          : pending ? '이미 다음 아침의 전승 투자가 예약되어 있습니다. 사업과 가공은 하루 한 건을 함께 사용합니다.'
            : tradition.lastReservedDay === state.day ? '사업과 가공 전승은 하루 한 건만 예약할 수 있습니다.'
              : faith.origin !== 'new_run' || faith.active?.domain !== 'craft' || !(faith.active.remaining >= 1)
                ? '오늘 유효한 제작·건설 가르침 또는 가호의 남은 사용권 1회가 필요합니다.'
                : !source || source.status === 'unconfirmed' ? '전승 제공자의 실제 생애와 기여를 확인할 수 없습니다.'
                  : calculation.blockedReason ? calculation.blockedReason
                    : batches < 1 || workers < 1 ? '실제 가공대 일손과 기본 가공 1묶음 이상이 필요합니다.'
                      : neededBatches <= batches ? '기본 가공만으로 목표 재고에 도달하여 추가 전승 묶음을 예약하지 않습니다.'
                        : materialBatches <= batches ? '기본 가공 뒤 추가 1묶음에 지불할 실제 재료가 부족합니다.'
                          : safeStockBatches <= batches ? '추가 묶음이 안전한 재고 수량 한도를 넘습니다.' : '';
  const nameOf = id => state.founderHistory?.members?.find(row => row.actorId === id)?.name || id;
  const actionNameOf = id => CIVILIZATION_ACTION_DEFS.find(row => row.id === id)?.label || '가공 계획 없음';
  const processingPending = pending?.kind === 'processing' ? pending : null;
  const processingReceipt = receipt?.kind === 'processing' ? receipt : null;
  const pendingText = processingPending
    ? `${state.ended ? '런 종료로 예약 실행 안 됨. ' : ''}${processingPending.reservedDay}일차 예약 · ${processingPending.dueDay}일차 아침 · ${actionNameOf(processingPending.actionId)} 목표 ${processingPending.targetStock}개 · ${nameOf(processingPending.founderId)} · 실제 기본 가공과 별도 재료 지불이 있을 때 추가 최대 1묶음. 대상 변경 시 이월·환급하지 않습니다.`
    : pending?.kind === 'education' ? `${pending.dueDay}일차 아침 공교육 전승이 예약되어 있어 가공 전승을 함께 예약할 수 없습니다.`
      : pending ? `${pending.dueDay}일차 아침의 ${TRIBE_PROJECTS.find(row => row.id === pending.projectId)?.name || '공동 사업'} 전승이 예약되어 있어 가공 전승을 함께 예약할 수 없습니다.` : '';
  const lastSettlementText = processingReceipt
    ? `${processingReceipt.day}일차 아침 · 예약 ${actionNameOf(processingReceipt.reservedActionId)} 목표 ${processingReceipt.reservedTargetStock}개 · ${nameOf(processingReceipt.founderId)} · 기본 ${processingReceipt.baseBatches} + 전승 ${processingReceipt.bonusBatches}묶음 · 재고 ${processingReceipt.stockBefore ?? '확인 불가'} → ${processingReceipt.stockAfter ?? '확인 불가'}. ${processingTraditionReason(processingReceipt.reason)}`
    : receipt?.kind === 'education' ? '직전 전승 정산은 공교육 기록입니다. 가공 실기여로 합산하지 않습니다.'
      : receipt ? '직전 전승 정산은 공동 사업 기록입니다. 가공 실기여로 합산하지 않습니다.' : '';
  return { enabled, canReserve: !reason, reason,
    costText: '기존 제작·건설 전승 사용권 1회 · 예약 시 정확히 1회 소모 · AP/ST 소모 0 · 보유 AP 1 이상 · 추가 묶음 재료 전액 별도',
    effectText: '같은 공정과 목표의 바로 다음 아침 실제 기본 가공이 1묶음 이상일 때만 남은 목표·실제 재료·수량 한도 안에서 추가 최대 1묶음. 사업과 하루 한 건을 공유하며 실패 시 이월·환급하지 않습니다.',
    evidenceText: source ? `${source.name}의 실제 제작 ${Number(source.tallies.craft || 0)}회 · 캠프 관리 ${Number(source.tallies.camp || 0)}회 · 공동 사업 ${Number(source.tallies.project || 0)}회가 제작·건설 전승의 근거입니다. ${source.status === 'deceased' ? '확인된 사망자의 가호' : '살아 있는 인물의 가르침'}도 같은 1묶음 한도를 사용합니다.`
      : '실제 제작·캠프 관리·공동 사업 기여가 합계 3회 이상인 창건자의 당일 제작·건설 전승이 필요합니다.',
    summaryText: state.ended ? '런 종료로 남은 예약은 실행되지 않습니다. 실제 아침 정산이 없으면 새 정산 기록을 만들지 않습니다.'
      : pendingText || reason || `${source.name}의 사용권 1회를 ${profile.label}의 다음 아침 추가 가공에 투자할 수 있습니다.`,
    pending: pending ? { ...pending } : null, pendingText, lastSettlement: processingReceipt ? { ...processingReceipt } : null,
    lastSettlementText, records: (tradition.processingRecords || []).map(row => ({ ...row,
      text: `${actionNameOf(row.actionId)} · ${nameOf(row.founderId)}의 실제 추가 가공 ${row.appliedBatches}묶음 · ${row.firstDay}~${row.lastDay}일차 적용` })),
    selectedActionId: plan.actionId, selectedActionName: profile?.label || '가공 계획 없음', selectedTargetStock: plan.targetStock,
    founderId: source?.founderId || '', founderName: source?.name || '',
    modeLabel: source ? source.status === 'deceased' ? '시조신의 가호' : source.status === 'unconfirmed' ? '제공 인물 확인 불가' : '생전 가르침' : '',
    executorName: actor?.name || '',
    availableCharges: faith.active?.domain === 'craft' ? faith.active.remaining : 0,
    workers, baseBatches: batches, bonusBatches: reason ? 0 : 1 };
}

export function reserveProcessingTraditionAction(state, actorId) {
  const summary = processingTraditionSummary(state, actorId || '');
  if (!livingActorForAction(state, actorId)) return addLog(state, '현재 활동 중인 생존 대원을 선택해야 합니다.');
  if (!summary.canReserve) return addLog(state, summary.reason);
  const reserved = reserveProcessingTradition(consumeAncestralFavor(state, 'craft', { attempted: true }),
    { actionId: summary.selectedActionId, targetStock: summary.selectedTargetStock, founderId: summary.founderId });
  return addLog(reserved, `${summary.founderName}의 제작·건설 전승 1회를 ${summary.selectedActionName} 목표 ${summary.selectedTargetStock}개의 ${state.day + 1}일차 아침 가공에 예약했습니다. 추가 묶음의 실제 재료는 별도로 지불합니다.`);
}

export function explorationSummary(state) {
  const rows = regionRows(state);
  const revealedRows = rows.filter((region) => region.revealed);
  const selected = rows.find((region) => region.selected && region.revealed && !region.safe)
    || revealedRows.find((region) => !region.safe)
    || rows[0];
  return {
    rows,
    selected,
    revealed: revealedRows.length,
    total: rows.length,
    frontier: rows.filter((region) => !region.revealed && region.neighbors.some((neighborId) => rows.find((row) => row.id === neighborId)?.revealed)).length,
    selectionUnlocked: canSelectActionZone(state),
    label: `${revealedRows.length}/${rows.length} 지역 발견`,
  };
}

export function selectRegionAction(state, regionId) {
  const current = normalizeState(state);
  if (!canSelectActionZone(current)) return addLog(current, '지도 제작 연구를 완료하면 행동 지역을 지정할 수 있습니다.');
  const region = regionRows(current).find((row) => row.id === regionId);
  if (!region?.revealed || region.safe) return addLog(current, '아직 행동 지역으로 지정할 수 없는 곳입니다.');
  return addLog({
    ...current,
    exploration: { ...current.exploration, selectedRegionId: region.id },
  }, `행동 지역을 ${directionParticle(region.name)} 지정했습니다.`);
}

export function civilizationMilestoneRows(state) {
  const current = normalizeState(state);
  const season = isAnnualMode(current)
    ? { id: 'annual', name: '연간 공동체 운영', note: '공동체 생산과 배식을 한 해씩 정산하고, 예고된 흉작은 해당 연도의 곡물 수확에 반영합니다.' }
    : seasonForDay(current.day);
  const eraOrder = ['PRIMITIVE', 'NEOLITHIC', 'ANCIENT', 'CLASSICAL', 'MEDIEVAL', 'EARLY_MODERN', 'MODERN_EARLY', 'MODERN_LATE'];
  const eraLabels = { PRIMITIVE: '원시', NEOLITHIC: '신석기', ANCIENT: '고대', CLASSICAL: '고전', MEDIEVAL: '중세', EARLY_MODERN: '근세', MODERN_EARLY: '전기 근대', MODERN_LATE: '후기 근대' };
  const completedEras = TECH_TREE
    .filter((tech) => current.research.completed?.[tech.id])
    .map((tech) => tech.era);
  const eraId = eraOrder.reduce((latest, era) => (completedEras.includes(era) ? era : latest), 'PRIMITIVE');
  const selectedTech = getTechnology(current.research.selectedTechId);
  const researchProgress = Number(current.research.progress?.[selectedTech?.id] || 0);
  const civicSummary = civicsSummary(current);
  const selectedCivic = civicSummary.selected;
  const projects = projectRows(current);
  const selectedProject = projects.find((project) => project.selected && !project.completed)
    || projects.find((project) => project.available && !project.completed);
  const exploration = explorationSummary(current);
  return {
    season,
    eraId,
    eraLabel: eraLabels[eraId] || eraId,
    rows: [
      {
        id: 'season', action: 'season', label: `${season.name} ${season.dayInSeason}/${season.length}일`,
        value: season.daysRemaining ? `${season.daysRemaining}일 후 계절 전환` : '다음 날 계절 전환', detail: season.note,
      },
      {
        id: 'research', action: 'research', label: selectedTech?.name || '연구 목표 없음',
        value: selectedTech ? `${Math.max(0, Number(selectedTech.cost || 0) - researchProgress)} RP 남음` : '목표를 지정하세요',
        detail: selectedTech ? `현재 ${researchProgress}/${selectedTech.cost}` : '부족 발전 후 연구가 해금됩니다.',
      },
      {
        id: 'civics', action: 'policy', label: selectedCivic?.name || '사회 제도 목표 없음',
        value: selectedCivic ? `${Math.max(0, Number(selectedCivic.cost || 0) - Number(selectedCivic.progress || 0))} CP 남음` : '목표를 지정하세요',
        detail: selectedCivic ? `영감 ${selectedCivic.inspirationStatus?.current || 0}/${selectedCivic.inspirationStatus?.target || 0}` : '부족 발전 후 사회 제도가 해금됩니다.',
      },
      {
        id: 'project', action: 'project', label: selectedProject?.name || '다음 부족 프로젝트',
        value: selectedProject ? `${Math.max(0, selectedProject.work - selectedProject.progress)} 작업 남음` : '진행 가능한 사업 없음',
        detail: selectedProject?.effectText || '연구를 진행해 새 공동 사업을 해금하세요.',
      },
      {
        id: 'exploration', action: 'discover', label: '세계 탐사', value: exploration.label,
        detail: exploration.frontier ? `인접한 미탐사 지역 ${exploration.frontier}곳` : '현재 확인 가능한 경계를 모두 조사했습니다.',
      },
    ],
  };
}

export function selectTechAction(state, techId) {
  const current = normalizeState(state);
  const researchStatus = researchSystemStatus(current);
  if (!researchStatus.unlocked) return addLog(current, researchStatus.reason);
  const tech = getTechnology(techId);
  if (!tech) return current;
  if (current.research.completed[tech.id]) return addLog(current, `${topicParticle(tech.name)} 이미 완료된 연구입니다.`);
  if (!prereqsMet(current.research, tech)) return addLog(current, missingPrereqMessage(current.research, tech));
  return addLog({
    ...current,
    research: { ...current.research, selectedTechId: tech.id },
  }, `연구 목표를 ${directionParticle(tech.name)} 변경했습니다.`);
}

export function monumentLegacySummary(state) {
  if (!isAnnualMode(state) || !state.projects?.completed?.[STONE_MONUMENT_PROJECT_ID]) return null;
  const entry = state.monumentLegacy;
  const founders = state.founderHistory?.foundersKnown ? state.founderHistory.members.filter(member => member.isFounder) : [];
  const successors = state.party.filter(actor => activeMonumentSuccessor(state, actor.id))
    .map(actor => ({ id: actor.id, name: actor.name }));
  const deedDate = day => day > state.calendar.startedDay ? `정착 ${day - state.calendar.startedDay}년` : `${day}일차`;
  const evidence = entry ? monumentEvidence(entry.deed) : null;
  const researchStatus = researchSystemStatus(state);
  const projects = projectRowsForNormalizedState(state);
  const targetProject = evidence?.kind === 'project' ? projects.find(row => row.id === entry.targetId) : null;
  const targetTech = evidence?.kind === 'research' ? getTechnology(entry.targetId) : null;
  const assignee = entry ? successors.find(person => person.id === entry.successorId) : null;
  const done = Boolean(entry && entry.completedYear !== null);
  const canRetask = Boolean(targetTech && !done && entry.directResearchPoints === 0
    && (state.research.completed?.[targetTech.id] || !assignee));
  const canAssign = !state.ended && (!entry || canRetask);
  const deeds = !entry ? founders.flatMap(founder => founder.recentDeeds.flatMap((deed, index) => {
    const option = monumentEvidence(deed);
    return option ? [{ ...option, id: JSON.stringify([founder.actorId, index, deed.day, deed.kind, deed.target]),
      founderId: founder.actorId, founderName: founder.name, date: deedDate(deed.day), deed }] : [];
  })) : [];
  const projectTargets = canAssign && !entry ? projects.filter(row => row.available).map(row => ({
    id: row.id, label: row.name, detail: row.committed ? `자재 투입 완료 · ${row.progress}/${row.work} 작업` : `착수 자재 ${row.costText}`,
  })) : [];
  const researchTargets = canAssign && researchStatus.actionUnlocked ? TECHNOLOGY_TREE
    .filter(tech => !state.research.completed?.[tech.id] && prereqsMet(state.research, tech))
    .map(tech => ({ id: tech.id, label: tech.name, detail: `${state.research.progress?.[tech.id] || 0}/${tech.cost} RP` })) : [];
  const techDone = Boolean(targetTech && state.research.completed?.[targetTech.id]);
  const record = entry ? {
    ...entry, kind: evidence?.kind, deedLabel: evidence?.label, deedDate: deedDate(entry.deed.day),
    founderName: founders.find(founder => founder.actorId === entry.founderId)?.name,
    successorName: assignee?.name || state.founderHistory.members.find(member => member.actorId === entry.successorId)?.name,
    targetName: targetProject?.name || targetTech?.name, targetSelected: Boolean(targetProject?.selected),
    materialPaid: Boolean(targetProject?.committed), targetDone: Boolean(targetProject?.completed || techDone),
    progress: targetProject?.progress ?? Number(state.research.progress?.[entry.targetId] || 0),
    total: targetProject?.work ?? targetTech?.cost,
    canStudy: !state.ended && !done && Boolean(targetTech && !techDone && assignee
      && state.ap > 0 && researchStatus.actionUnlocked && prereqsMet(state.research, targetTech)),
  } : null;
  return { deeds, successors, targets: { project: projectTargets, research: researchTargets },
    record, canAssign, canRetask, ended: state.ended };
}

export function assignMonumentLegacyAction(state, request) {
  if (!request || typeof request !== 'object') return state;
  const summary = monumentLegacySummary(state);
  if (!summary?.canAssign || !summary.successors.some(row => row.id === request.successorId)) return state;
  const prior = state.monumentLegacy;
  const selected = prior ? { ...monumentEvidence(prior.deed), founderId: prior.founderId, deed: prior.deed }
    : summary.deeds.find(row => row.id === request.deedId);
  if (!selected || !summary.targets[selected.kind]?.some(row => row.id === request.targetId)) return state;
  const { founderId, deed } = selected;
  const { targetId, successorId } = request;
  const next = selected.kind === 'project' ? selectProjectAction(state, targetId) : selectTechAction(state, targetId);
  const monumentLegacy = {
    version: 1, founderId, deed: { ...deed, gains: deed.gains.map(row => [...row]) }, successorId,
    assignedYear: state.calendar.completedYears, targetId, directResearchPoints: 0, completedYear: null,
  };
  return addLog({ ...next, monumentLegacy }, prior ? '기념물의 연구 과제 담당과 목표를 다시 지정했습니다.'
    : '석조 기념물에 시조의 업적을 새기고 후계자에게 전승 과제를 맡겼습니다.');
}

export function runMonumentResearchAction(state, options = {}) {
  const record = monumentLegacySummary(state)?.record;
  if (!record?.canStudy) return state;
  const ready = state.research.selectedTechId === record.targetId ? state : selectTechAction(state, record.targetId);
  return runResearchAction(ready, record.successorId, options);
}
