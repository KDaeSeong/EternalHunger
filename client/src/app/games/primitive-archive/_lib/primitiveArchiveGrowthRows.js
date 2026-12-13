import { TECHNOLOGY_TREE, CIVIC_TREE, normalizeResearch, normalizeCivics } from './primitiveArchiveData.js';
import { objectParticle } from './primitiveArchiveText.js';
import {
  getTech, prereqsMet, missingPrereqNames, researchUnlockGroups, researchSystemStatus, civicsSystemStatus,
  breakthroughStatusForTech, eurekaStatusForTech, civicInspirationStatus, researchEurekaActionText,
} from './primitiveArchiveResearch.js';

// Which advancements list a given id as a prerequisite, in tree order.
function followersIn(tree) {
  const index = new Map();
  for (const candidate of tree) {
    for (const prereqId of new Set(candidate.prereqs || [])) {
      if (!index.has(prereqId)) index.set(prereqId, []);
      index.get(prereqId).push(candidate);
    }
  }
  return index;
}

const TECHNOLOGY_FOLLOWER_ROWS = followersIn(TECHNOLOGY_TREE);

const TECHNOLOGY_FOLLOWERS = new Map([...TECHNOLOGY_FOLLOWER_ROWS].map(([id, rows]) => [id, rows.map((row) => row.id)]));

const CIVIC_FOLLOWERS_OF = followersIn(CIVIC_TREE);

// Order depends only on the fixed catalog. Hidden tabs need counts and one
// selected row, not two complete trees of descriptions and prerequisites.
const compareAdvancement = (a, b) => (
  Number(a.tier || 1) - Number(b.tier || 1)
    || String(a.tags?.[0] || '').localeCompare(String(b.tags?.[0] || ''))
    || a.name.localeCompare(b.name, 'ko-KR')
);
const orderedTechnologies = [...TECHNOLOGY_TREE].sort(compareAdvancement);
const orderedCivics = [...CIVIC_TREE].sort(compareAdvancement);

function summarize(tree, current, progress, selectedId, systemStatus, describe) {
  let selected, firstAvailable;
  let completed = 0, available = 0, archiveCompleted = 0, archiveTotal = 0;
  for (const entry of tree) {
    const done = Boolean(progress.completed?.[entry.id]);
    if (entry.id === selectedId) selected = entry;
    if (done) completed++;
    if (entry.archiveRequired) {
      archiveTotal++;
      if (done) archiveCompleted++;
    }
    if (!done && systemStatus.unlocked && prereqsMet(current.research, entry)) {
      available++;
      firstAvailable ??= entry;
    }
  }
  const target = selected || firstAvailable || tree[0];
  return {
    completed, total: tree.length, archiveCompleted, archiveTotal,
    selected: target && describe(target), available,
    unlocked: systemStatus.unlocked,
    actionUnlocked: systemStatus.actionUnlocked,
    gateCompleted: systemStatus.completed,
    gateTotal: systemStatus.total,
    actionCompleted: systemStatus.actionCompleted,
    actionTotal: systemStatus.actionTotal,
    gateRows: systemStatus.gateRows,
    actionGateRows: systemStatus.actionGateRows,
    headline: systemStatus.headline,
    reason: systemStatus.reason,
    actionReason: systemStatus.actionReason,
  };
}

export function buildTechRows(current, summaryOnly = false) {
  const systemStatus = researchSystemStatus(current);
  const research = normalizeResearch(current.research);
  const normalized = { research };
  function describe(tech) {
    const progress = Math.min(tech.cost, Number(current.research.progress?.[tech.id] || 0));
    const completed = Boolean(current.research.completed?.[tech.id]);
    const available = systemStatus.unlocked && !completed && prereqsMet(current.research, tech);
    const eurekaStatus = eurekaStatusForTech(current, tech, normalized);
    const nextTechIds = TECHNOLOGY_FOLLOWERS.get(tech.id) || [];
    const nextCrossTrackRows = (CIVIC_FOLLOWERS_OF.get(tech.id) || [])
      .map((candidate) => ({
        id: candidate.id,
        name: candidate.name,
        completed: Boolean(current.research.completed?.[candidate.id]),
        track: 'civics',
      }));
    return {
      ...tech,
      progress,
      completed,
      available,
      selected: current.research.selectedTechId === tech.id,
      eurekaDone: Boolean(current.research.eureka?.[tech.id]),
      eurekaStatus,
      nextTechIds,
      nextCrossTrackRows,
      prereqRows: (tech.prereqs || []).map((techId) => ({
        id: techId,
        name: getTech(techId)?.name || techId,
        completed: Boolean(current.research.completed?.[techId]),
      })),
      missingPrereqs: missingPrereqNames(current.research, tech),
      progressPct: Math.round((progress / tech.cost) * 100),
    };
  }
  return summaryOnly
    ? summarize(orderedTechnologies, current, current.research, current.research.selectedTechId, systemStatus, describe)
    : orderedTechnologies.map(describe);
}

export function buildCivicRows(current, summaryOnly = false) {
  const systemStatus = civicsSystemStatus(current);
  const research = normalizeResearch(current.research);
  const civics = normalizeCivics(current.civics, research);
  const normalized = { research, civics };
  function describe(civic) {
    const progress = Math.min(civic.cost, Number(civics.progress?.[civic.id] || 0));
    const completed = Boolean(civics.completed?.[civic.id]);
    const available = systemStatus.unlocked && !completed && prereqsMet(current.research, civic);
    const inspirationStatus = civicInspirationStatus(current, civic, normalized);
    const nextTechIds = (CIVIC_FOLLOWERS_OF.get(civic.id) || []).map((candidate) => candidate.id);
    const nextCrossTrackRows = (TECHNOLOGY_FOLLOWER_ROWS.get(civic.id) || [])
      .map((candidate) => ({
        id: candidate.id,
        name: candidate.name,
        completed: Boolean(current.research.completed?.[candidate.id]),
        track: 'technology',
      }));
    return {
      ...civic,
      progress,
      completed,
      available,
      selected: civics.selectedCivicId === civic.id,
      inspirationDone: Boolean(civics.inspiration?.[civic.id]),
      inspirationStatus,
      nextTechIds,
      nextCrossTrackRows,
      prereqRows: (civic.prereqs || []).map((techId) => ({
        id: techId,
        name: getTech(techId)?.name || techId,
        completed: Boolean(current.research.completed?.[techId]),
      })),
      missingPrereqs: missingPrereqNames(current.research, civic),
      progressPct: Math.round((progress / civic.cost) * 100),
    };
  }
  return summaryOnly
    ? summarize(orderedCivics, current, civics, civics.selectedCivicId, systemStatus, describe)
    : orderedCivics.map(describe);
}

export function researchInspirationRows(current) {
  const { unlocked } = researchSystemStatus(current);
  const normalized = { research: normalizeResearch(current.research) };
  return TECHNOLOGY_TREE
    .flatMap((tech) => ['eureka'].flatMap((kind) => {
      const trigger = tech[kind];
      if (!trigger) return [];
      const status = breakthroughStatusForTech(current, tech, kind, normalized);
      const breakthroughDone = Boolean(current.research[kind]?.[tech.id]);
      return [{
        id: `${kind}-${tech.id}`,
        kind,
        kindLabel: kind === 'inspiration' ? '영감' : '유레카',
        techId: tech.id,
        techName: tech.name,
        desc: trigger.desc || '',
        completed: Boolean(current.research.completed?.[tech.id]),
        breakthroughDone,
        eurekaDone: breakthroughDone,
        available: unlocked && prereqsMet(current.research, tech),
        blocked: status.blocked,
        statusLabel: status.statusLabel,
        note: status.note,
        missingPrereqs: status.missingPrereqs,
        current: status.current,
        target: status.target,
        progressPct: Math.round((Math.min(status.current, status.target) / status.target) * 100),
      }];
    }))
    .sort((a, b) => (
      Number(a.completed) - Number(b.completed)
      || Number(b.available) - Number(a.available)
      || Number(a.breakthroughDone) - Number(b.breakthroughDone)
      || b.progressPct - a.progressPct
      || a.techName.localeCompare(b.techName, 'ko-KR')
    ));
}

function ancientResearchPressure(current, tech, vitals, foodUnits) {
  if (tech?.era !== 'ANCIENT' || current.research.completed?.[tech.id]) {
    return { bonus: 0, reasons: [] };
  }

  const reasons = [];
  let bonus = 0;
  const day = Number(current.day || 1);
  const { hp, hunger, bodyTemp } = vitals;
  const alive = Math.max(1, current.party.filter((member) => Number(member.hp || 0) > 0).length);
  const weatherSeen = Object.values(current.research?.counters?.weatherSeen || {})
    .filter((value) => Number(value || 0) > 0).length;

  if (tech.id === 'FOOD_STORAGE' && (hunger >= 48 || foodUnits <= alive * 2 || day >= 7)) {
    bonus += 18;
    reasons.push('식량 압박');
  }
  if (tech.id === 'WRITING' && (Number(current.camp.archiveRoomLevel || 0) > 0 || day >= 7)) {
    bonus += 12;
    reasons.push('기록 시설 연계');
  }
  if (tech.id === 'BOOKCRAFT' && Number(current.inventory?.clay || 0) >= 2) {
    bonus += 10;
    reasons.push('책 재료 확보');
  }
  if (tech.id === 'LIBRARY' && (Number(current.inventory?.book_camp_manual || 0) > 0 || Number(current.camp.scribeDeskLevel || 0) > 0)) {
    bonus += 14;
    reasons.push('상위 연구 가속');
  }
  if (tech.id === 'ADVANCED_CARVING' && Number(current.counters?.craft || 0) >= 4) {
    bonus += 10;
    reasons.push('제작 루프 강화');
  }
  if (tech.id === 'OBSIDIAN_KNAPPING' && Number(current.inventory?.obsidian_shard || 0) > 0) {
    bonus += 16;
    reasons.push('희귀 재료 활용');
  }
  if (tech.id === 'MEGAFAUNA_HIDE' && (Number(current.inventory?.dino_hide || 0) > 0 || hp < 62)) {
    bonus += 16;
    reasons.push(hp < 62 ? '대형 사냥 위험 완화' : '공룡 가죽 활용');
  }
  if (tech.id === 'CLAY_TABLETS' && Number(current.inventory?.clay || 0) >= 3) {
    bonus += 12;
    reasons.push('기록판 재료 확보');
  }
  if (tech.id === 'WEATHER_LORE' && (bodyTemp <= 35.8 || Number(current.weather?.cold || 0) >= 8 || weatherSeen >= 3)) {
    bonus += 15;
    reasons.push('날씨 대응');
  }

  return {
    bonus,
    reasons,
  };
}

export function researchPlannerRows(current, rows, vitals, foodUnits, systemStatus) {
  return rows.map((tech) => {
    const unlockGroups = researchUnlockGroups(tech);
    const eurekaTarget = Math.max(0, Number(tech.eurekaStatus?.target || 0));
    const eurekaCurrent = Math.min(eurekaTarget, Math.max(0, Number(tech.eurekaStatus?.current || 0)));
    const eurekaPct = eurekaTarget ? Math.round((eurekaCurrent / eurekaTarget) * 100) : 0;
    const inspirationTarget = Math.max(0, Number(tech.inspirationStatus?.target || 0));
    const inspirationCurrent = Math.min(inspirationTarget, Math.max(0, Number(tech.inspirationStatus?.current || 0)));
    const inspirationPct = inspirationTarget ? Math.round((inspirationCurrent / inspirationTarget) * 100) : 0;
    const missing = tech.missingPrereqs || [];
    const pressure = ancientResearchPressure(current, tech, vitals, foodUnits);
    const priorityScore = tech.completed
      ? -1000
      : Math.round(
        (tech.selected ? 70 : 0)
        + (tech.available ? 55 : 0)
        + (tech.eurekaDone ? 24 : eurekaPct * 0.22)
        + (tech.inspirationDone ? 16 : inspirationPct * 0.14)
        + Number(tech.progressPct || 0) * 0.35
        + unlockGroups.actions.length * 12
        + unlockGroups.recipes.length * 8
        + unlockGroups.camps.length * 10
        + unlockGroups.passives.length * 4
        + pressure.bonus
        - missing.length * 18,
      );
    const nextAction = tech.completed
      ? '완료된 연구입니다. 후속 연구를 선택하세요.'
      : !tech.available
        ? missing.length
          ? `${missing.join(', ')} 연구를 먼저 완료하세요. ${researchEurekaActionText(tech, tech.eurekaStatus)}`
          : researchEurekaActionText(tech, tech.eurekaStatus)
        : !systemStatus.actionUnlocked
          ? `${researchEurekaActionText(tech, tech.eurekaStatus)} 지정 목표에는 매 행동 턴과 하루 시작에 자동 RP가 누적됩니다.`
          : tech.eurekaDone
            ? '유레카가 적용됐습니다. 연구 실행으로 마무리하세요.'
            : researchEurekaActionText(tech, tech.eurekaStatus);
    return {
      ...tech,
      ...unlockGroups,
      eurekaCurrent,
      eurekaTarget,
      eurekaPct,
      eurekaText: tech.eureka?.desc || '유레카 없음',
      inspirationCurrent,
      inspirationTarget,
      inspirationPct,
      inspirationText: tech.inspiration?.desc || '영감 없음',
      nextAction,
      blockerText: !systemStatus.unlocked
        ? systemStatus.reason
        : missing.length
          ? `선행: ${missing.join(', ')}`
          : '선행 조건 충족',
      pressureBonus: pressure.bonus,
      pressureReasons: pressure.reasons,
      pressureLabel: pressure.reasons.length ? `후반 보정 +${pressure.bonus}: ${pressure.reasons.join(', ')}` : '후반 보정 없음',
      priorityScore,
      priorityLabel: tech.completed
        ? '완료'
        : tech.selected
          ? '선택 목표'
          : tech.available
            ? '진행 가능'
            : tech.eurekaStatus?.blocked
              ? '단서 확보'
              : '잠김',
    };
  }).sort((a, b) => (
    b.priorityScore - a.priorityScore
      || Number(b.available) - Number(a.available)
      || Number(a.completed) - Number(b.completed)
      || Number(a.tier || 1) - Number(b.tier || 1)
      || a.cost - b.cost
      || a.name.localeCompare(b.name, 'ko-KR')
  ));
}

export function civicsInspirationRows(current) {
  const { unlocked } = civicsSystemStatus(current);
  const civics = normalizeCivics(current.civics, current.research);
  const inspirationResearch = normalizeResearch(current.research);
  const normalized = { research: inspirationResearch, civics: normalizeCivics(current.civics, inspirationResearch) };
  return CIVIC_TREE.flatMap((civic) => {
    const trigger = civic.inspiration;
    if (!trigger) return [];
    const status = civicInspirationStatus(current, civic, normalized);
    const inspirationDone = Boolean(civics.inspiration?.[civic.id]);
    return [{
      id: `inspiration-${civic.id}`,
      kind: 'inspiration',
      kindLabel: '영감',
      techId: civic.id,
      techName: civic.name,
      desc: trigger.desc || '',
      completed: Boolean(civics.completed?.[civic.id]),
      breakthroughDone: inspirationDone,
      inspirationDone,
      available: unlocked && prereqsMet(current.research, civic),
      blocked: status.blocked,
      statusLabel: status.statusLabel,
      note: status.note,
      missingPrereqs: status.missingPrereqs,
      current: status.current,
      target: status.target,
      progressPct: status.target ? Math.round((Math.min(status.current, status.target) / status.target) * 100) : 0,
    }];
  }).sort((a, b) => (
    Number(a.completed) - Number(b.completed)
      || Number(b.available) - Number(a.available)
      || Number(a.breakthroughDone) - Number(b.breakthroughDone)
      || b.progressPct - a.progressPct
      || a.techName.localeCompare(b.techName, 'ko-KR')
  ));
}

export function civicsPlannerRows(rows, systemStatus) {
  return rows.map((civic) => {
    const unlockGroups = researchUnlockGroups(civic);
    const target = Math.max(0, Number(civic.inspirationStatus?.target || 0));
    const current = Math.min(target, Math.max(0, Number(civic.inspirationStatus?.current || 0)));
    const inspirationPct = target ? Math.round((current / target) * 100) : 0;
    const missing = civic.missingPrereqs || [];
    const priorityScore = civic.completed
      ? -1000
      : Math.round(
        (civic.selected ? 72 : 0)
          + (civic.available ? 56 : 0)
          + (civic.inspirationDone ? 30 : inspirationPct * 0.3)
          + Number(civic.progressPct || 0) * 0.38
          + unlockGroups.actions.length * 12
          + unlockGroups.recipes.length * 8
          + unlockGroups.camps.length * 10
          + unlockGroups.passives.length * 5
          - missing.length * 18,
      );
    const nextAction = civic.completed
      ? '확립된 사회 제도입니다. 다음 제도를 선택하세요.'
      : !civic.available
        ? `${objectParticle(missing.join(', ') || '부족 발전')} 먼저 완료하세요. 영감: ${civic.inspiration?.desc || '없음'}.`
        : !systemStatus.actionUnlocked
          ? `영감 조건을 진행하면서 자동 CP를 축적하세요. ${systemStatus.actionReason}`
          : civic.inspirationDone
            ? '영감이 적용됐습니다. 부족 회의로 제도를 확립하세요.'
            : `영감 조건: ${civic.inspiration?.desc || '없음'}. 부족 회의로도 직접 추진할 수 있습니다.`;
    return {
      ...civic,
      ...unlockGroups,
      inspirationCurrent: current,
      inspirationTarget: target,
      inspirationPct,
      inspirationText: civic.inspiration?.desc || '영감 없음',
      nextAction,
      blockerText: !systemStatus.unlocked
        ? systemStatus.reason
        : missing.length
          ? `선행 발전: ${missing.join(', ')}`
          : '선행 조건 충족',
      priorityScore,
      priorityLabel: civic.completed
        ? '확립'
        : civic.selected
          ? '선택 목표'
          : civic.available
            ? '추진 가능'
            : civic.inspirationStatus?.blocked
              ? '영감 확보'
              : '잠김',
    };
  }).sort((a, b) => (
    b.priorityScore - a.priorityScore
      || Number(b.available) - Number(a.available)
      || Number(a.completed) - Number(b.completed)
      || Number(a.tier || 1) - Number(b.tier || 1)
      || a.cost - b.cost
      || a.name.localeCompare(b.name, 'ko-KR')
  ));
}
