import {
  ARCHIVE_VICTORY_DAY, STONE_MONUMENT_PROJECT_ID, TECHNOLOGY_TREE, CIVIC_TREE, clamp, difficultyPreset,
  normalizeEquipment, normalizeDiplomacyState, normalizeTribeState,
} from '../primitiveArchiveData.js';
import { buildTechRows, buildCivicRows } from '../primitiveArchiveGrowthRows.js';
import {
  normalizeState, hasTechPassive, passiveStackCount, averageParty, averageBodyTemp, livingPartyVitals,
} from './state.js';
import { hasCompletedProject } from './projects.js';
import { totalCarryWeight, partyInsulation, equipmentInventoryRows } from './equipment.js';
import { foodUnitCount } from './food.js';
import {
  eventChainRows, explorationEventRowsFromLog, explorationEventPressure, recoveryChoiceRows,
} from './recovery.js';

function advancementCounts(current) {
  return { research: buildTechRows(current, true), civics: buildCivicRows(current, true) };
}

export function archiveObjectiveRows(state) {
  const current = normalizeState(state);
  return buildObjectives(current, advancementCounts(current));
}

function buildObjectives(current, { research, civics }) {
  const alive = current.party.filter((member) => Number(member.hp || 0) > 0).length;
  const books = Number(current.inventory.book_craft_guide || 0) + Number(current.inventory.book_camp_manual || 0);
  const facilities = Number(current.camp.archiveRoomLevel || 0)
    + Number(current.camp.scribeDeskLevel || 0)
    + Number(current.camp.libraryShelfLevel || 0);
  return [
    {
      id: 'survive',
      label: '생존일',
      current: current.day,
      target: ARCHIVE_VICTORY_DAY,
      done: current.day >= ARCHIVE_VICTORY_DAY,
    },
    {
      id: 'research',
      label: '핵심 발전',
      current: research.archiveCompleted + civics.archiveCompleted,
      target: research.archiveTotal + civics.archiveTotal,
      done: research.archiveCompleted + civics.archiveCompleted >= research.archiveTotal + civics.archiveTotal,
    },
    {
      id: 'facilities',
      label: '기록 시설',
      current: facilities,
      target: 3,
      done: facilities >= 3,
    },
    {
      id: 'books',
      label: '책',
      current: books,
      target: 2,
      done: Number(current.inventory.book_craft_guide || 0) > 0 && Number(current.inventory.book_camp_manual || 0) > 0,
    },
    {
      id: 'survivors',
      label: '생존 파티',
      current: alive,
      target: 3,
      done: alive >= 3,
    },
  ];
}

export function archiveVictorySummary(state) {
  const current = normalizeState(state);
  return buildVictory(current, advancementCounts(current));
}

function buildVictory(current, counts) {
  const rows = buildObjectives(current, counts);
  const completed = rows.filter((row) => row.done).length;
  return {
    rows,
    completed,
    total: rows.length,
    canComplete: completed === rows.length && !current.ended,
    victory: Boolean(current.victory),
    label: current.victory ? '아카이브 완성' : `${completed}/${rows.length}`,
  };
}

export function runRecordStatus(state) {
  const current = normalizeState(state);
  const survivors = current.party.filter((member) => Number(member.hp || 0) > 0).length;

  if (current.devTools.used) {
    return {
      canRecord: false,
      result: current.ended && current.victory ? 'clear' : survivors === 0 ? 'fail' : 'none',
      reason: '개발자 보정을 사용한 런은 전적에 남기지 않습니다.',
      label: '기록 제외',
    };
  }

  if (current.ended && current.victory) {
    return {
      canRecord: true,
      result: 'clear',
      reason: '아카이브 완성 기록을 저장할 수 있습니다.',
      label: '아카이브 완성',
    };
  }

  if (survivors === 0) {
    return {
      canRecord: true,
      result: 'fail',
      reason: '파티가 전멸했습니다. 실패 기록을 저장할 수 있습니다.',
      label: '실패',
    };
  }

  if (current.ended) {
    return {
      canRecord: true,
      result: 'none',
      reason: '미완성 런의 정산 기록을 저장할 수 있습니다.',
      label: '미완성 정산',
    };
  }

  const victory = archiveVictorySummary(current);
  return {
    canRecord: false,
    result: 'none',
    reason: victory.canComplete
      ? '기록하려면 먼저 아카이브 완성을 선택하세요.'
      : '기록하려면 먼저 런 정산을 선택하세요.',
    label: '진행 중',
  };
}

// One render or save can share this snapshot. Do not cache normalized state
// by object identity: callers are allowed to modify the same object between reads.
export function createArchiveOverview(state) {
  const current = normalizeState(state);
  const counts = advancementCounts(current);
  return { ...counts, victory: buildVictory(current, counts), score: calculateScore(state, counts) };
}

export function scoreState(state) {
  return calculateScore(state, advancementCounts(normalizeState(state)));
}

function calculateScore(state, { research, civics }) {
  const hp = averageParty(state, 'hp');
  const hunger = averageParty(state, 'hunger');
  const tribe = normalizeTribeState(state.tribe);
  const diplomacy = normalizeDiplomacyState(state.diplomacy);
  const knownContacts = Object.values(diplomacy.contacts).filter((contact) => contact.known).length;
  const positiveRelations = Object.values(diplomacy.contacts).reduce(
    (sum, contact) => sum + (contact.known ? Math.max(0, Number(contact.relation || 0)) : 0),
    0,
  );
  const preset = difficultyPreset(state);
  const equipmentCount = Object.values(normalizeEquipment(state.equipment, state.party)).reduce((sum, slots) => (
    sum + Object.values(slots || {}).filter(Boolean).length
  ), 0);
  return Math.max(0, Math.round(
    (state.day * 120
    + Number(state.counters.gather || 0) * 18
    + Number(state.counters.hunt || 0) * 48
    + Number(state.counters.craft || 0) * 34
    + Number(state.camp.fireLevel || 0) * 80
    + Number(state.camp.shelterLevel || 0) * 90
    + Number(state.camp.workbenchLevel || 0) * 70
    + Number(state.camp.archiveRoomLevel || 0) * 95
    + Number(state.camp.scribeDeskLevel || 0) * 90
    + Number(state.camp.libraryShelfLevel || 0) * 105
    + research.completed * 120
    + civics.completed * 130
    + (hasTechPassive(state, 'CAMP_SCORE_UP') ? 150 : 0)
    + (hasTechPassive(state, 'CAMP_SCORE_UP_2') ? 300 : 0)
    + (hasTechPassive(state, 'DRAMA_SCORE_UP') ? 180 : 0)
    + (hasTechPassive(state, 'ART_SCORE_UP') ? 180 : 0)
    + (hasTechPassive(state, 'EPIC_CULTURE_UP') ? 220 : 0)
    + (hasTechPassive(state, 'COURT_CULTURE_UP') ? 220 : 0)
    + (hasTechPassive(state, 'CHRONICLE_LOG_UP') ? 260 : 0)
    + (hasTechPassive(state, 'URBAN_CAMP_SCORE_UP') ? 350 : 0)
    + (hasTechPassive(state, 'HUMANISM_BREAKTHROUGH_UP') ? 280 : 0)
    + (hasTechPassive(state, 'PATRONAGE_CULTURE_UP') ? 250 : 0)
    + (hasTechPassive(state, 'COPPERPLATE_CULTURE_UP') ? 280 : 0)
    + (hasTechPassive(state, 'CONSTITUTIONAL_ASSEMBLY_SCORE_UP') ? 500 : 0)
    + passiveStackCount(state, 'MODERN_ENGINEERING_TECH_STACK') * 90
    + passiveStackCount(state, 'MODERN_SCIENCE_TECH_STACK') * 100
    + passiveStackCount(state, 'MODERN_SURVIVAL_TECH_STACK') * 90
    + passiveStackCount(state, 'MODERN_MILITARY_TECH_STACK') * 100
    + passiveStackCount(state, 'MODERN_MEDIA_TECH_STACK') * 100
    + passiveStackCount(state, 'MODERN_MEDICAL_TECH_STACK') * 100
    + passiveStackCount(state, 'MODERN_ENGINEERING_CIVIC_STACK') * 110
    + passiveStackCount(state, 'MODERN_SCIENCE_CIVIC_STACK') * 110
    + passiveStackCount(state, 'MODERN_SURVIVAL_CIVIC_STACK') * 110
    + passiveStackCount(state, 'MODERN_MILITARY_CIVIC_STACK') * 120
    + passiveStackCount(state, 'MODERN_MEDIA_CIVIC_STACK') * 120
    + passiveStackCount(state, 'MODERN_FAITH_CIVIC_STACK') * 120
    + (hasCompletedProject(state, STONE_MONUMENT_PROJECT_ID) ? 400 : 0)
    + Math.max(0, Number(tribe.population || 4) - 4) * 90
    + knownContacts * 120
    + positiveRelations * 2
    + equipmentCount * 45
    + partyInsulation(state) * 35
    + (state.victory ? 700 : 0)
    + hp * 2
    + (100 - hunger))
    * preset.scoreMultiplier
  ));
}

export function getPlayTimeSec(state) {
  const start = new Date(state.startedAt || '').getTime();
  if (!Number.isFinite(start)) return 0;
  return Math.max(0, Math.floor((Date.now() - start) / 1000));
}

export function recentExplorationEvents(state, limit = 4) {
  return explorationEventRowsFromLog(normalizeState(state), limit);
}

export function summaryForState(state) {
  const preset = difficultyPreset(state);
  const overview = createArchiveOverview(state);
  const { victory, research, civics, score } = overview;
  const archiveReport = archiveCompletionReportForState(state, overview);
  return {
    day: state.day,
    difficulty: preset.label,
    hp: averageParty(state, 'hp'),
    hunger: averageParty(state, 'hunger'),
    bodyTemp: averageBodyTemp(state),
    ap: state.ap,
    camp: `불 ${state.camp.fireLevel} / 대피소 ${state.camp.shelterLevel} / 작업대 ${state.camp.workbenchLevel} / 기록실 ${state.camp.archiveRoomLevel || 0} / 필사대 ${state.camp.scribeDeskLevel || 0} / 서가 ${state.camp.libraryShelfLevel || 0}`,
    research: `${research.completed}/${TECHNOLOGY_TREE.length}`,
    civics: `${civics.completed}/${CIVIC_TREE.length}`,
    objectives: `${victory.completed}/${victory.total}`,
    victory: victory.victory,
    perkPoints: Number(state.meta?.perkPoints || 0),
    weight: totalCarryWeight(state),
    insulation: partyInsulation(state),
    score,
    archiveReport: archiveReport.recordSummary,
  };
}

export function getRunProgressReport(state, actorId = '', overview = createArchiveOverview(state)) {
  const current = normalizeState(state);
  const { victory, research, civics } = overview;
  const { hp, hunger, stamina, bodyTemp, count: partySize } = livingPartyVitals(current);
  const foodUnits = foodUnitCount(current);
  const fuel = Number(current.camp.fuel || 0);
  const weight = totalCarryWeight(current);
  const insulation = partyInsulation(current);
  const eventPressure = explorationEventPressure(current);
  const pendingObjectives = victory.rows.filter((row) => !row.done);
  const objectivePct = victory.total ? Math.round((victory.completed / victory.total) * 100) : 0;
  const daysLeft = Math.max(0, ARCHIVE_VICTORY_DAY - Number(current.day || 1));
  let riskScore = 0;
  if (hp < 55) riskScore += 3;
  else if (hp < 75) riskScore += 1;
  if (hunger > 70) riskScore += 3;
  else if (hunger > 45) riskScore += 1;
  if (stamina < 35) riskScore += 2;
  else if (stamina < 55) riskScore += 1;
  if (bodyTemp < 35.6 || bodyTemp > 38.5) riskScore += 2;
  if (foodUnits <= partySize) riskScore += 2;
  if (fuel <= 1 && current.weather.temp <= 8) riskScore += 2;
  if (current.ap <= 1 && pendingObjectives.length >= 3) riskScore += 1;

  const riskLevel = riskScore >= 7 ? '위험' : riskScore >= 4 ? '주의' : '안정';
  const riskTone = riskScore >= 7 ? 'danger' : riskScore >= 4 ? 'warning' : 'stable';
  const blockers = [];
  if (foodUnits <= partySize) blockers.push(`식량 ${foodUnits}개`);
  if (fuel <= 1) blockers.push(`연료 ${fuel}`);
  if (research.selected && !research.selected.completed) {
    blockers.push(`연구 ${research.selected.name} ${research.selected.progress}/${research.selected.cost}`);
  }
  if (civics.selected && !civics.selected.completed) {
    blockers.push(`사회 제도 ${civics.selected.name} ${civics.selected.progress}/${civics.selected.cost}`);
  }
  if (weight >= 24) blockers.push(`무게 ${weight}`);
  if (insulation < Math.max(2, Math.ceil((12 - current.weather.temp) / 3))) blockers.push(`보온 ${insulation}`);
  if (Number(current.day || 1) >= 5 && eventPressure.eventCount < 2) blockers.push(`탐험 사건 ${eventPressure.eventCount}회`);
  if (Number(current.day || 1) >= 6 && eventPressure.rareTotal < 2) blockers.push(`희귀 재료 ${eventPressure.rareTotal}개`);

  const recommendations = [];
  if (hp < 70 && Number(current.inventory?.herb_tonic || 0) > 0) recommendations.push('약초 달임으로 부상 회복');
  else if (hp < 70 && Number(current.inventory?.herb || 0) >= 2 && Number(current.inventory?.berry || 0) >= 1) recommendations.push('약초 달임 제작 후 회복');
  if (hp < 65 || stamina < 45) recommendations.push('파티 회복을 위해 휴식 우선');
  if (foodUnits <= partySize + 1) recommendations.push('식량 확보를 위해 채집/사냥 우선');
  if (fuel <= 1 || bodyTemp < 36) recommendations.push('연료 확보 후 모닥불 유지');
  if (research.available && research.selected && !research.selected.completed) recommendations.push(`${research.selected.name} 연구 진행`);
  if (civics.available && civics.selected && !civics.selected.completed) recommendations.push(`${civics.selected.name} 사회 제도 추진`);
  if (pendingObjectives.some((row) => row.id === 'facilities')) recommendations.push('기록 시설 제작 재료 확보');
  if (pendingObjectives.some((row) => row.id === 'books')) recommendations.push('책 제작 루트 점검');
  recommendations.push(...eventPressure.advice);
  if (!recommendations.length) recommendations.push(victory.canComplete ? '아카이브 완성 가능' : '현재 운영 유지');

  return {
    objectivePct,
    objectiveLabel: `${victory.completed}/${victory.total}`,
    daysLeft,
    riskLevel,
    riskTone,
    riskScore,
    foodUnits,
    eventCount: eventPressure.eventCount,
    eventLabel: eventPressure.eventLabel,
    eventPct: eventPressure.eventPct,
    fuel,
    insulation,
    rareResourceLabel: eventPressure.rareLabel,
    rareResourceTotal: eventPressure.rareTotal,
    activeEventChains: eventChainRows(current, actorId),
    recoveryChoices: recoveryChoiceRows(current, actorId),
    recentEvents: eventPressure.recentEvents,
    weight,
    pendingObjectives: pendingObjectives.map((row) => row.label),
    blockers: blockers.slice(0, 5),
    recommendations: [...new Set(recommendations)].slice(0, 4),
    headline: victory.victory
      ? '아카이브가 완성된 런입니다.'
      : victory.canComplete
        ? '목표 조건이 모두 충족됐습니다. 아카이브 완성을 누르세요.'
        : `${daysLeft}일 생존 목표까지 남았고, 현재 위험도는 ${riskLevel}입니다.`,
  };
}

function archiveReportStatus(done, victory, ended) {
  if (victory) return '완성';
  if (ended) return done ? '정산 완료' : '미완성';
  return done ? '완성 가능' : '진행 중';
}

export function archiveCompletionReportForState(state, overview) {
  const current = normalizeState(state);
  const counts = overview ?? advancementCounts(current);
  const { research, civics } = counts;
  const victory = overview?.victory ?? buildVictory(current, counts);
  // Report scoring includes restored civic passives even for legacy saves.
  const score = calculateScore(current, counts);
  const objectives = victory.rows;
  const hp = averageParty(current, 'hp');
  const hunger = averageParty(current, 'hunger');
  const stamina = averageParty(current, 'stamina');
  const facilities = Number(current.camp.archiveRoomLevel || 0)
    + Number(current.camp.scribeDeskLevel || 0)
    + Number(current.camp.libraryShelfLevel || 0);
  const books = Number(current.inventory.book_craft_guide || 0) + Number(current.inventory.book_camp_manual || 0);
  const equipmentCount = equipmentInventoryRows(current).reduce((sum, row) => sum + Number(row.qty || 0), 0);
  const eventPressure = explorationEventPressure(current);
  const objectivePct = victory.total ? Math.round((victory.completed / victory.total) * 100) : 0;
  const advancementTotal = research.total + civics.total;
  const advancementCompleted = research.completed + civics.completed;
  const researchPct = advancementTotal ? Math.round((advancementCompleted / advancementTotal) * 100) : 0;
  const survivalPct = Math.min(100, Math.round((Number(current.day || 1) / ARCHIVE_VICTORY_DAY) * 100));
  const stabilityPct = Math.round(clamp((hp * 0.45) + ((100 - hunger) * 0.25) + (stamina * 0.2) + Math.min(10, partyInsulation(current) * 2), 0, 100));
  const archiveScore = Math.round(clamp(
    objectivePct * 0.32
      + researchPct * 0.21
      + survivalPct * 0.17
      + stabilityPct * 0.13
      + Math.min(100, facilities * 30 + books * 5) * 0.08
      + eventPressure.eventPct * 0.05
      + Math.min(100, score / 28) * 0.04,
    0,
    100,
  ));
  const grade = archiveScore >= 95 ? 'S'
    : archiveScore >= 85 ? 'A'
      : archiveScore >= 70 ? 'B'
        : archiveScore >= 50 ? 'C'
          : 'D';
  const chapters = [
    {
      id: 'survival',
      title: '생존 기록',
      pct: survivalPct,
      status: archiveReportStatus(current.day >= ARCHIVE_VICTORY_DAY, victory.victory, current.ended),
      detail: `Day ${current.day}, 생존 파티 ${current.party.filter((member) => Number(member.hp || 0) > 0).length}/${current.party.length}, 평균 체온 ${averageBodyTemp(current).toFixed(1)}도입니다.`,
    },
    {
      id: 'research',
      title: '기술과 사회 제도',
      pct: researchPct,
      status: archiveReportStatus(advancementCompleted >= advancementTotal, victory.victory, current.ended),
      detail: `기술 ${research.completed}/${research.total}, 사회 제도 ${civics.completed}/${civics.total}, 현재 목표는 ${research.selected?.name || '없음'} / ${civics.selected?.name || '없음'}입니다.`,
    },
    {
      id: 'facilities',
      title: '기록 시설',
      pct: Math.min(100, Math.round((facilities / 3) * 100)),
      status: archiveReportStatus(facilities >= 3, victory.victory, current.ended),
      detail: `기록실 Lv.${Number(current.camp.archiveRoomLevel || 0)}, 필사대 Lv.${Number(current.camp.scribeDeskLevel || 0)}, 서가 Lv.${Number(current.camp.libraryShelfLevel || 0)}입니다.`,
    },
    {
      id: 'books',
      title: '문자/책 보존',
      pct: Math.min(100, Math.round((books / 2) * 100)),
      status: archiveReportStatus(books >= 2, victory.victory, current.ended),
      detail: `제작 안내서 ${Number(current.inventory.book_craft_guide || 0)}권, 야영 매뉴얼 ${Number(current.inventory.book_camp_manual || 0)}권입니다.`,
    },
    {
      id: 'exploration_events',
      title: '탐험 사건과 희귀 소재',
      pct: eventPressure.eventPct,
      status: archiveReportStatus(eventPressure.eventPct >= 60, victory.victory, current.ended),
      detail: `탐험 사건 ${eventPressure.eventCount}회, ${eventPressure.rareLabel}. 최근 기록은 ${eventPressure.recentEvents[0]?.title || '아직 없습니다'}.`,
    },
    {
      id: 'party',
      title: '파티와 장비',
      pct: stabilityPct,
      status: archiveReportStatus(stabilityPct >= 70, victory.victory, current.ended),
      detail: `평균 HP ${hp}, 허기 ${hunger}, 스태미나 ${stamina}, 보온 ${partyInsulation(current)}, 장비 ${equipmentCount}개입니다.`,
    },
  ];
  const handoff = [];
  if (!victory.victory && victory.canComplete) handoff.push('아카이브 완성을 눌러 완성 기록서를 확정하세요.');
  if (!victory.canComplete && !current.ended) {
    const pending = objectives.filter((row) => !row.done).map((row) => row.label);
    handoff.push(`남은 목표: ${pending.join(', ') || '없음'}`);
  }
  if (current.ended && !victory.victory) handoff.push('정산된 미완성 런입니다. 특전으로 다음 런을 강화하세요.');
  if (victory.victory) handoff.push('완성 런입니다. 전적 기록 후 새 런에서 특전을 이어받으세요.');
  if (Number(current.meta?.perkPoints || 0) > 0) handoff.push(`사용 가능 특전 ${Number(current.meta.perkPoints || 0)}pt가 있습니다.`);

  return {
    status: victory.victory ? 'complete' : current.ended ? 'settled' : victory.canComplete ? 'ready' : 'active',
    title: victory.victory ? '문명 아카이브 완성본' : victory.canComplete ? '완성 대기 기록서' : current.ended ? '탐험 정산 기록서' : '탐험 진행 기록서',
    grade,
    archiveScore,
    objectivePct,
    score,
    chapters,
    handoff: handoff.slice(0, 4),
    recordSummary: {
      day: current.day,
      grade,
      archiveScore,
      objectivePct,
      researchPct,
      eventCount: eventPressure.eventCount,
      eventPct: eventPressure.eventPct,
      rareResourceTotal: eventPressure.rareTotal,
      survivalPct,
      stabilityPct,
      victory: victory.victory,
      score,
    },
  };
}
