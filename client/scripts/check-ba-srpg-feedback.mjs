import { readEngineSources } from './lib/read-engine-sources.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  baSrpgFeedbackCue,
  baSrpgFeedbackImpacts,
  baSrpgFeedbackPresentation,
  createBaSrpgFeedbackSnapshot,
} from '../src/app/games/ba-srpg/_lib/baSrpgFeedback.js';
import {
  COVER_MAX_HP,
  COVER,
  ENEMY_PATTERNS,
  GRID,
  MISSIONS,
  MISSION_EVENTS,
  MISSION_OBJECTIVES,
  OBSTACLES,
  STUDENTS,
  TACTICAL_SKILLS,
  actorModifierValue,
  buyPropertyAction,
  cellContent,
  coverDurabilityAt,
  createNewState,
  enactEdictAction,
  endTurnAction,
  executeSkillAction,
  getBattleForecast,
  getBattleMissionOverlay,
  moveSelectedAction,
  normalizeState,
  rentPropertyAction,
  restAction,
  toggleLeasePropertyAction,
  upgradePropertyAction,
} from '../src/app/games/ba-srpg/_lib/baSrpgEngine.js';

const componentSource = await readFile(new URL('../src/app/games/ba-srpg/_components/BaSrpgBattleTab.js', import.meta.url), 'utf8');
const inventorySource = await readFile(new URL('../src/app/games/ba-srpg/_components/BaSrpgInventoryTab.js', import.meta.url), 'utf8');
const missionSource = await readFile(new URL('../src/app/games/ba-srpg/_components/BaSrpgMissionTab.js', import.meta.url), 'utf8');
const townSource = await readFile(new URL('../src/app/games/ba-srpg/_components/BaSrpgTownTab.js', import.meta.url), 'utf8');
const featureSource = await readFile(new URL('../src/app/games/ba-srpg/_components/BaSrpgFeatureTabs.js', import.meta.url), 'utf8');
const campaignSource = await readFile(new URL('../src/app/games/ba-srpg/_components/BaSrpgCampaignExpansionTab.js', import.meta.url), 'utf8');
const visualsSource = await readFile(new URL('../src/app/games/ba-srpg/_components/BaSrpgVisuals.js', import.meta.url), 'utf8');
const pageSource = await readFile(new URL('../src/app/games/ba-srpg/play/page.js', import.meta.url), 'utf8');
const iconSource = await readFile(new URL('../src/app/games/_components/GameActionIcon.js', import.meta.url), 'utf8');
const sfxSource = await readFile(new URL('../src/app/games/_lib/gameSfxProfiles.js', import.meta.url), 'utf8');
const engineSource = readEngineSources(new URL('../src/app/games/ba-srpg/_lib/baSrpgEngine.js', import.meta.url), ['baSrpgState.js']);
const cssSource = await readFile(new URL('../src/styles/AppShell.css', import.meta.url), 'utf8');

function state(overrides = {}) {
  return {
    runId: 'run-a',
    battleWins: 0,
    battle: {
      missionId: 'm001',
      phase: 'player',
      turn: 1,
      lastResult: '',
      units: [{ id: 'ally-a', hp: 30 }, { id: 'ally-b', hp: 25 }],
      enemies: [{ id: 'enemy-a', hp: 20 }, { id: 'enemy-b', hp: 20 }],
      ...overrides.battle,
    },
    ...overrides,
  };
}

const base = createBaSrpgFeedbackSnapshot(state());
assert.equal(base.aliveAllies, 2, '생존 아군 수를 계산해야 합니다.');
assert.equal(base.aliveEnemies, 2, '생존 적 수를 계산해야 합니다.');
assert.equal(baSrpgFeedbackCue(null, base), '', '첫 렌더에서는 결과음을 재생하면 안 됩니다.');
assert.equal(baSrpgFeedbackCue(base, { ...base }), '', '선택만 바뀐 상태는 결과음을 재생하면 안 됩니다.');

const impactBase = { ...base, allyShield: 12, enemyShield: 8, allyAp: 4 };
const impactAfter = {
  ...impactBase,
  aliveEnemies: 1,
  enemyHp: 12,
  allyHp: 45,
  allyShield: 0,
  enemyShield: 0,
  allyAp: 2,
  objectiveCaptured: true,
  lastResult: '노아 -> 드론 28 피해 격파',
};
const impactRows = baSrpgFeedbackImpacts(impactBase, impactAfter);
assert.deepEqual(impactRows.map((row) => row.label), ['목표', '적 격파', '적 HP', '아군 HP'], '핵심 변화량을 우선순위대로 네 칸에 표시해야 합니다.');
assert.equal(impactRows.find((row) => row.label === '적 HP')?.value, '-28', '적 HP 감소량을 부호와 함께 표시해야 합니다.');
assert.equal(impactRows.find((row) => row.label === '아군 HP')?.value, '-10', '아군 HP 감소량을 부호와 함께 표시해야 합니다.');
const apImpactRows = baSrpgFeedbackImpacts(
  { ...base, allyAp: 4 },
  { ...base, allyAp: 2, lastResult: '유우카 이동' },
);
assert.deepEqual(apImpactRows[0], { action: 'turn', label: '아군 AP', value: '-2', tone: 'ready' }, '행동 후 AP 소비량을 표시해야 합니다.');
const missImpactRows = baSrpgFeedbackImpacts(
  base,
  { ...base, lastResult: '미카 공격 빗나감' },
);
assert.equal(missImpactRows[0]?.value, '수치 변화 없음', '빗나감처럼 수치가 바뀌지 않은 행동도 결과를 명시해야 합니다.');
assert.equal(baSrpgFeedbackCue(impactBase, { ...impactBase, enemyHp: 15, lastResult: '노아 -> 드론 25 피해' }), 'heavyHit', '큰 피해는 일반 교전음보다 무거운 타격음을 사용해야 합니다.');
assert.equal(baSrpgFeedbackCue(impactBase, { ...impactBase, allyHp: 45, lastResult: '저격수 -> 유우카 10 피해' }), 'allyHit', '아군 피격은 공격 성공음과 다른 경고음을 사용해야 합니다.');
assert.equal(baSrpgFeedbackCue(impactBase, { ...impactBase, allyShield: 0, lastResult: '저격수 -> 유우카 보호막 피해' }), 'shieldBreak', '보호막 소진은 전용 파괴음을 사용해야 합니다.');

assert.equal(
  baSrpgFeedbackCue(base, { ...base, missionId: 'm002' }),
  'deploy',
  '새 미션 출정은 배치 효과음을 사용해야 합니다.',
);
assert.equal(
  baSrpgFeedbackCue(base, { ...base, aliveEnemies: 1, lastResult: '노아 -> 드론 12 피해 격파' }),
  'elimination',
  '적 생존 수 감소는 격파 효과음을 사용해야 합니다.',
);
assert.equal(
  baSrpgFeedbackCue(base, { ...base, aliveAllies: 1, lastResult: '저격수 -> 유우카 20 피해' }),
  'unitDown',
  '아군 생존 수 감소는 전투불능 효과음을 사용해야 합니다.',
);
assert.equal(
  baSrpgFeedbackCue(base, { ...base, phase: 'cleared', aliveEnemies: 0, lastResult: '승리' }),
  'victory',
  '클리어는 격파음보다 승리음을 우선해야 합니다.',
);
assert.equal(
  baSrpgFeedbackCue(base, { ...base, phase: 'failed', aliveAllies: 0, lastResult: '패배' }),
  'defeat',
  '전멸은 전투불능음보다 패배음을 우선해야 합니다.',
);
assert.equal(
  baSrpgFeedbackCue(base, { ...base, lastResult: '미카 공격 빗나감' }),
  'attackMiss',
  '빗나감은 전용 효과음을 사용해야 합니다.',
);
assert.equal(
  baSrpgFeedbackCue(base, { ...base, lastResult: '호시노 보호막 +18' }),
  'guard',
  '보호막은 방어 효과음을 사용해야 합니다.',
);
assert.equal(
  baSrpgFeedbackCue(base, { ...base, lastResult: '세리나 HP +16' }),
  'consume',
  '회복은 회복 효과음을 사용해야 합니다.',
);
assert.equal(
  baSrpgFeedbackCue(base, { ...base, lastResult: '노아 -> 드론 12 피해' }),
  'combat',
  '피해 발생은 교전 효과음을 사용해야 합니다.',
);
assert.equal(
  baSrpgFeedbackCue(base, { ...base, lastResult: '호시노 오버워치. 오버워치 전개, 반응 사격 1회 대기' }),
  'overwatch',
  '오버워치 준비는 감시 태세 효과음을 사용해야 합니다.',
);
assert.equal(
  baSrpgFeedbackCue(base, { ...base, lastResult: '[오버워치] 호시노 반응 사격 → 강습병 HP 8 피해' }),
  'reactionShot',
  '오버워치 반응 사격은 준비음과 다른 사격 효과음을 사용해야 합니다.',
);
assert.equal(
  baSrpgFeedbackCue(base, { ...base, lastResult: '시로코 연막 전개. 연막 지대 전개' }),
  'smoke',
  '연막 전개는 전용 효과음을 사용해야 합니다.',
);
assert.equal(
  baSrpgFeedbackCue(base, { ...base, lastResult: '호시노 엄폐 파쇄탄 · 엄폐 6 피해 · 엄폐 파괴' }),
  'coverBreak',
  '엄폐 파괴는 전용 파쇄 효과음을 사용해야 합니다.',
);
assert.equal(
  baSrpgFeedbackCue(base, { ...base, lastResult: '유우카 사기 고양. 2명 명중 +10% 강화' }),
  'buff',
  '아군 강화는 전용 상승 효과음을 사용해야 합니다.',
);
assert.equal(
  baSrpgFeedbackCue(base, { ...base, lastResult: '노아 표식 · 회피 -10% 1명 적용' }),
  'debuff',
  '적 약화는 전용 하강 효과음을 사용해야 합니다.',
);
assert.equal(
  baSrpgFeedbackCue(base, { ...base, lastResult: '이오리 섬광 투척 · 기절 부여 2명' }),
  'statusApply',
  '상태 이상 부여는 전용 효과음을 사용해야 합니다.',
);
assert.equal(
  baSrpgFeedbackCue(base, { ...base, lastResult: '이오리 섬광 투척 · 기절 저항 1명' }),
  'statusResist',
  '상태 이상 저항은 부여음과 구분해야 합니다.',
);
assert.equal(
  baSrpgFeedbackCue(base, { ...base, lastResult: '히나 점사 · 2/2회 명중 · HP 14 피해' }),
  'burst',
  '점사는 두 발 리듬의 전용 효과음을 사용해야 합니다.',
);
assert.equal(
  baSrpgFeedbackCue(base, { ...base, turn: 2 }),
  'turn',
  '다른 사건이 없는 턴 증가는 턴 효과음을 사용해야 합니다.',
);
assert.equal(
  baSrpgFeedbackCue(base, { ...base, runId: 'run-b', phase: 'cleared' }),
  '',
  '새 런을 불러올 때 이전 런과 비교해 결과음을 내면 안 됩니다.',
);

const clearPresentation = baSrpgFeedbackPresentation({ ...base, phase: 'cleared', lastResult: '승리' });
assert.deepEqual(
  { action: clearPresentation.action, label: clearPresentation.label, tone: clearPresentation.tone },
  { action: 'victory', label: '임무 클리어', tone: 'success' },
  '클리어 신호는 승리 아이콘과 성공 톤을 사용해야 합니다.',
);
const missPresentation = baSrpgFeedbackPresentation({ ...base, lastResult: '미카 공격 빗나감' });
assert.equal(missPresentation.action, 'miss', '빗나감 신호는 전용 아이콘을 사용해야 합니다.');
const objectivePresentation = baSrpgFeedbackPresentation({ ...base, latestLog: '[목표 확보: 정찰 표식] 시로코: 정찰 기록 확보' });
assert.equal(objectivePresentation.action, 'srpg-objective-command', '목표 확보는 전용 목표 아이콘을 사용해야 합니다.');
const objectivePendingPresentation = baSrpgFeedbackPresentation({ ...base, latestLog: '[목표 대기: 정찰 표식] 목표 타일 확보 필요' });
assert.equal(objectivePendingPresentation.action, 'srpg-objective-recon', '목표 대기는 미확보 목표 아이콘을 사용해야 합니다.');
assert.equal(objectivePendingPresentation.cue, 'objectivePending', '목표 대기는 일반 경고와 다른 전술 신호음을 사용해야 합니다.');
assert.equal(
  baSrpgFeedbackCue(base, { ...base, latestLog: '[목표 대기: 정찰 표식] 목표 타일 확보 필요' }),
  'objectivePending',
  '목표 대기 상태 전환은 전용 전술 신호음을 재생해야 합니다.',
);
assert.equal(
  baSrpgFeedbackCue(base, { ...base, objectiveCaptured: true, lastResult: '[목표 확보: 정찰 표식]' }),
  'objectiveCapture',
  '목표 확보는 전용 완료 효과음을 사용해야 합니다.',
);
assert.equal(
  baSrpgFeedbackCue(base, { ...base, missionEventKey: '2:sensor-smoke', missionEventCue: 'missionEventSmoke' }),
  'missionEventSmoke',
  '미션 사건은 사건 종류별 효과음을 사용해야 합니다.',
);
assert.equal(
  baSrpgFeedbackCue(base, { ...base, enemyPatternKey: '2:e_scout:targetLock', enemyPatternCue: 'enemyMark' }),
  'enemyMark',
  '적 전용 패턴은 패턴별 효과음을 사용해야 합니다.',
);

function feedbackForLog(log) {
  return { ...base, latestLog: log };
}

const nonCombatSignals = [
  ['편성 변경: 시로코, 유우카', 'formation', 'formation'],
  ['여관에서 하루를 쉬었습니다. 학생 HP가 회복됐습니다. -50 Cr', 'rest', 'rest'],
  ['부동산 구매: 상가 키오스크 · -900 Cr', 'property-buy', 'propertyBuy'],
  ['부동산 임차: 여관 전용 객실 · 3일 · -180 Cr', 'property-rent', 'propertyRent'],
  ['상가 키오스크 임대를 시작했습니다. 하루 +40 Cr', 'property-lease', 'propertyLease'],
  ['상가 키오스크 업그레이드 Lv.1. 가격 안정화 (-260 Cr)', 'property-upgrade', 'propertyUpgrade'],
  ['월간 칙령 발령: 상업 장려령', 'edict', 'edict'],
  ['상점을 무료로 갱신했습니다.', 'refresh', 'shopRefresh'],
  ['제식 소총 구매. -320 Cr', 'shop', 'shop'],
  ['붕대 제작 완료. -30 Cr', 'craft', 'craftComplete'],
  ['장비 장착: 제식 소총', 'equip', 'equip'],
  ['주간 의뢰 완료. +200 Cr, 평판 +30', 'claim', 'claim'],
  ['부동산 구매 크레딧이 부족합니다.', 'warning', 'warning'],
];

nonCombatSignals.forEach(([log, action, cue]) => {
  const next = feedbackForLog(log);
  assert.equal(baSrpgFeedbackPresentation(next).action, action, `${log} 결과 아이콘이 필요합니다.`);
  assert.equal(baSrpgFeedbackCue(base, next), cue, `${log} 결과 효과음이 필요합니다.`);
});

const townBase = { ...createNewState({ runId: 'town-feedback' }), credit: 5000 };
const townBaseSnapshot = createBaSrpgFeedbackSnapshot(townBase);
const boughtProperty = buyPropertyAction(townBase, 'prop_shop_kiosk');
const boughtSnapshot = createBaSrpgFeedbackSnapshot(boughtProperty);
assert.equal(baSrpgFeedbackCue(townBaseSnapshot, boughtSnapshot), 'propertyBuy', '실제 시설 구매가 구매 효과음을 내야 합니다.');
assert.equal(baSrpgFeedbackPresentation(boughtSnapshot).action, 'property-buy', '실제 시설 구매가 구매 아이콘을 갱신해야 합니다.');

const rentedProperty = rentPropertyAction(townBase, 'prop_inn_room');
assert.equal(
  baSrpgFeedbackCue(townBaseSnapshot, createBaSrpgFeedbackSnapshot(rentedProperty)),
  'propertyRent',
  '실제 시설 임차가 열쇠 효과음을 내야 합니다.',
);
const leasedProperty = toggleLeasePropertyAction(boughtProperty, 'prop_shop_kiosk');
assert.equal(
  baSrpgFeedbackCue(boughtSnapshot, createBaSrpgFeedbackSnapshot(leasedProperty)),
  'propertyLease',
  '실제 시설 임대가 임대 수익 효과음을 내야 합니다.',
);
const upgradedProperty = upgradePropertyAction(boughtProperty, 'prop_shop_kiosk');
assert.equal(
  baSrpgFeedbackCue(boughtSnapshot, createBaSrpgFeedbackSnapshot(upgradedProperty)),
  'propertyUpgrade',
  '실제 시설 강화가 건설 효과음을 내야 합니다.',
);
const enactedEdict = enactEdictAction(townBase, 'ed_shop_discount_5');
assert.equal(
  baSrpgFeedbackCue(townBaseSnapshot, createBaSrpgFeedbackSnapshot(enactedEdict)),
  'edict',
  '실제 칙령 발령이 칙령 효과음을 내야 합니다.',
);
const rested = restAction(townBase);
assert.equal(
  baSrpgFeedbackCue(townBaseSnapshot, createBaSrpgFeedbackSnapshot(rested)),
  'rest',
  '실제 여관 휴식이 회복 효과음을 내야 합니다.',
);

const clearedThenPurchased = baSrpgFeedbackPresentation({
  ...boughtSnapshot,
  phase: 'cleared',
  lastResult: '승리',
});
assert.equal(
  clearedThenPurchased.action,
  'property-buy',
  '클리어 뒤 도시 행동을 하면 고정 승리 결과 대신 최신 도시 결과를 보여야 합니다.',
);

const initialForecast = getBattleForecast(createNewState({ runId: 'feedback-check' }));
assert.ok(initialForecast.actionRows.length > 0, '초기 전술 HUD에 행동 후보가 있어야 합니다.');
assert.ok(
  initialForecast.actionRows.every((row) => Number.isFinite(row.score)),
  '사거리 밖 행동을 포함한 모든 전술 HUD 점수는 유한값이어야 합니다.',
);

function combatActor(studentId, x, y, overrides = {}) {
  const student = STUDENTS.find((row) => row.id === studentId);
  assert.ok(student, `${studentId} 학생 데이터가 필요합니다.`);
  return {
    ...student,
    x,
    y,
    hp: student.hp,
    maxHp: student.hp,
    ap: 2,
    acted: false,
    shield: null,
    statuses: [],
    modifiers: [],
    overwatch: null,
    ...overrides,
  };
}

function enemyActor(id, x, y, overrides = {}) {
  return {
    id,
    name: overrides.name || id,
    x,
    y,
    hp: 40,
    maxHp: 40,
    atk: 8,
    def: 1,
    range: 1,
    move: 2,
    ap: 2,
    shield: null,
    statuses: [],
    modifiers: [],
    overwatch: null,
    ...overrides,
  };
}

function tacticalState({
  runId,
  units,
  enemies,
  selectedUnitId,
  targetEnemyId = '',
  coverHp,
  zones = [],
  missionId = 'm001',
  turn = 1,
  objective,
  triggeredEventIds = [],
}) {
  const fresh = createNewState({ runId });
  return normalizeState({
    ...fresh,
    selectedStudentIds: units.map((unit) => unit.id),
    battle: {
      ...fresh.battle,
      missionId,
      turn,
      units,
      enemies,
      selectedUnitId: selectedUnitId || units[0]?.id || '',
      targetEnemyId: targetEnemyId || enemies[0]?.id || '',
      coverHp,
      zones,
      objective,
      triggeredEventIds,
    },
  });
}

MISSIONS.forEach((mission) => {
  const objective = MISSION_OBJECTIVES[mission.id];
  assert.ok(objective, `${mission.name}에 목표 타일이 필요합니다.`);
  assert.ok(objective.x >= 0 && objective.x < GRID.width && objective.y >= 0 && objective.y < GRID.height, `${mission.name} 목표 타일은 전장 안에 있어야 합니다.`);
  const objectiveKey = `${objective.x},${objective.y}`;
  assert.equal(OBSTACLES.has(objectiveKey), false, `${mission.name} 목표 타일은 장애물과 겹치면 안 됩니다.`);
  assert.equal(COVER.has(objectiveKey), false, `${mission.name} 목표 타일은 엄폐물과 겹치면 안 됩니다.`);
  assert.equal(mission.enemies.some((enemy) => enemy.x === objective.x && enemy.y === objective.y), false, `${mission.name} 목표 타일은 초기 적 배치와 겹치면 안 됩니다.`);
  assert.ok((MISSION_EVENTS[mission.id] || []).length > 0, `${mission.name}에 미션 사건이 필요합니다.`);
  (MISSION_EVENTS[mission.id] || []).forEach((event) => {
    if (event.x === undefined || event.y === undefined) return;
    assert.ok(event.x >= 0 && event.x < GRID.width && event.y >= 0 && event.y < GRID.height, `${event.label} 좌표는 전장 안에 있어야 합니다.`);
  });

  const fresh = createNewState({ runId: `mission-data-${mission.id}` });
  const missionState = normalizeState({
    ...fresh,
    battle: {
      ...fresh.battle,
      missionId: mission.id,
      enemies: mission.enemies,
      objective: undefined,
      triggeredEventIds: [],
    },
  });
  assert.ok(missionState.battle.enemies.every((enemy) => ENEMY_PATTERNS[enemy.patternId]), `${mission.name}의 모든 적에 전용 패턴이 연결되어야 합니다.`);
  const objectiveCell = cellContent(missionState, objective.x, objective.y);
  assert.equal(objectiveCell.type, 'objective', `${mission.name} 목표 타일은 전투판 셀로 노출되어야 합니다.`);
  const overlay = getBattleMissionOverlay(missionState);
  assert.equal(overlay.objectiveStatus.id, objective.id, `${mission.name} 오버레이가 목표 상태를 제공해야 합니다.`);
  assert.equal(overlay.eventRows.length, MISSION_EVENTS[mission.id].length, `${mission.name} 오버레이가 사건 일정을 제공해야 합니다.`);
  assert.equal(overlay.enemyPatternRows.length, missionState.battle.enemies.length, `${mission.name} 오버레이가 생존 적 패턴을 제공해야 합니다.`);
});

const objectivePendingBase = tacticalState({
  runId: 'objective-clear-check',
  units: [combatActor('s_shiroko', 3, 0)],
  enemies: [],
  selectedUnitId: 's_shiroko',
});
const objectivePending = endTurnAction(objectivePendingBase);
assert.equal(objectivePending.battle.phase, 'player', '적을 전멸시켜도 목표 타일을 확보하기 전에는 클리어되면 안 됩니다.');
assert.match(objectivePending.battle.lastResult, /목표 대기/, '남은 목표를 전투 결과에 안내해야 합니다.');
const objectiveCaptured = moveSelectedAction(objectivePending, 1, 0);
assert.equal(objectiveCaptured.battle.objective.captured, true, '학생이 목표 타일에 들어가면 목표를 확보해야 합니다.');
assert.equal(objectiveCaptured.battle.phase, 'cleared', '적 전멸과 목표 확보를 모두 달성하면 임무가 완료되어야 합니다.');

const missionEventBase = tacticalState({
  runId: 'mission-event-check',
  turn: 2,
  units: [combatActor('s_hoshino', 0, 2, { hp: 80, maxHp: 80 })],
  enemies: [enemyActor('event-assault', 7, 5, { move: 0, patternId: 'assault' })],
  selectedUnitId: 's_hoshino',
});
const missionEventResolved = endTurnAction(missionEventBase);
assert.ok(missionEventResolved.battle.triggeredEventIds.includes('sensor-smoke'), '예정 턴의 미션 사건은 한 번 발생해야 합니다.');
assert.ok(missionEventResolved.battle.zones.some((zone) => zone.id === 'mission-event-sensor-smoke'), '센서 교란 사건은 실제 연막 지대를 만들어야 합니다.');
assert.ok(missionEventResolved.log.some((line) => line.includes('[미션 사건: 센서 교란]')), '미션 사건은 전투 로그에 남아야 합니다.');
const missionEventSecondTurn = endTurnAction(missionEventResolved);
assert.equal(missionEventSecondTurn.battle.triggeredEventIds.filter((id) => id === 'sensor-smoke').length, 1, '같은 미션 사건은 저장 상태에서 중복 발생하면 안 됩니다.');

const enemyPatternBase = tacticalState({
  runId: 'enemy-pattern-check',
  turn: 2,
  units: [combatActor('s_hoshino', 0, 2, { hp: 80, maxHp: 80 })],
  enemies: [enemyActor('pattern-drone', 3, 2, { move: 0, range: 3, patternId: 'targetLock' })],
  selectedUnitId: 's_hoshino',
  triggeredEventIds: ['sensor-smoke'],
});
const patternForecast = getBattleForecast(enemyPatternBase).enemyPlans[0];
assert.equal(patternForecast.patternId, 'targetLock', '적 턴 예측은 준비된 전용 패턴을 우선 표시해야 합니다.');
assert.equal(patternForecast.patternName, '표적 분석', '적 턴 예측에 패턴 이름이 필요합니다.');
const enemyPatternResolved = endTurnAction(enemyPatternBase);
assert.equal(enemyPatternResolved.battle.lastEnemyPattern?.patternId, 'targetLock', '예정 주기의 적 전용 패턴이 실제로 실행되어야 합니다.');
assert.equal(actorModifierValue(enemyPatternResolved.battle.units[0], 'Evasion'), -0.12, '표적 분석은 학생 회피를 12% 낮춰야 합니다.');
assert.ok(enemyPatternResolved.log.some((line) => line.includes('[적 스킬: 표적 분석]')), '적 전용 패턴은 전투 로그에 남아야 합니다.');

const rallyBase = tacticalState({
  runId: 'rally-check',
  units: [
    combatActor('s_yuuka', 0, 2),
    combatActor('s_hoshino', 1, 2, { modifiers: [{ id: 'old', stat: 'Accuracy', add: 0.05, duration: 3, source: 'old' }] }),
  ],
  enemies: [enemyActor('rally-enemy', 7, 5, { move: 0 })],
  selectedUnitId: 's_yuuka',
});
const rallied = executeSkillAction(rallyBase, 'sk_rally');
assert.equal(actorModifierValue(rallied.battle.units.find((unit) => unit.id === 's_yuuka'), 'Accuracy'), 0.1, '사기 고양은 시전자 명중을 10% 높여야 합니다.');
assert.equal(actorModifierValue(rallied.battle.units.find((unit) => unit.id === 's_hoshino'), 'Accuracy'), 0.1, '동일 스탯 강화는 가장 강한 수치가 적용되어야 합니다.');
assert.equal(rallied.battle.units.find((unit) => unit.id === 's_hoshino').modifiers.length, 2, '약한 기존 강화도 남아 강한 효과 만료 뒤 다시 활성화될 수 있어야 합니다.');
const rallyTicked = endTurnAction(rallied);
assert.equal(actorModifierValue(rallyTicked.battle.units.find((unit) => unit.id === 's_yuuka'), 'Accuracy'), 0.1, '2턴 강화는 첫 라운드 종료 뒤에도 유지되어야 합니다.');

const smokeBase = tacticalState({
  runId: 'smoke-check',
  units: [combatActor('s_shiroko', 0, 2), combatActor('s_hoshino', 1, 2)],
  enemies: [enemyActor('smoke-enemy', 3, 2, { move: 0 })],
  selectedUnitId: 's_shiroko',
});
const normalHitChance = getBattleForecast(smokeBase).selectedAttacks[0].hitChancePct;
const smoked = executeSkillAction(smokeBase, 'sk_smoke_grenade');
assert.equal(smoked.battle.zones.length, 1, '연막 스킬은 전장에 지대를 생성해야 합니다.');
assert.equal(smoked.battle.zones[0].duration, 2, '다른 아군 행동이 남아 있으면 연막 지속시간이 즉시 감소하면 안 됩니다.');
const smokeHitChance = getBattleForecast({
  ...smokeBase,
  battle: { ...smokeBase.battle, zones: smoked.battle.zones },
}).selectedAttacks[0].hitChancePct;
assert.equal(normalHitChance - smokeHitChance, 20, '연막 안팎 사격은 명중률을 20% 낮춰야 합니다.');

const overwatchBase = tacticalState({
  runId: 'overwatch-check',
  units: [combatActor('s_hoshino', 0, 2, { range: 4 })],
  enemies: [enemyActor('moving-enemy', 4, 2, { hp: 40, maxHp: 40, move: 2 })],
  selectedUnitId: 's_hoshino',
});
const overwatchResolved = executeSkillAction(overwatchBase, 'sk_overwatch');
assert.ok(overwatchResolved.log.some((line) => line.includes('[오버워치]')), '적 이동 중 오버워치 반응 사격 로그가 남아야 합니다.');
assert.equal(overwatchResolved.battle.units[0].overwatch, null, '반응 사격을 사용하면 대기 중인 사격 횟수가 소모되어야 합니다.');

const coverHp = Object.fromEntries([['2,0', COVER_MAX_HP], ['2,4', COVER_MAX_HP], ['5,3', COVER_MAX_HP]]);
const breachBase = tacticalState({
  runId: 'breach-check',
  units: [combatActor('s_iori', 0, 3)],
  enemies: [enemyActor('cover-enemy', 5, 3, { hp: 80, maxHp: 80, move: 0 })],
  selectedUnitId: 's_iori',
  coverHp,
});
const breached = executeSkillAction(breachBase, 'sk_breach_shot');
assert.equal(coverDurabilityAt(breached.battle, 5, 3), 2, '엄폐 파쇄탄은 피해 판정 전에 엄폐 내구도를 6 깎아야 합니다.');
const breachedAgain = normalizeState({
  ...breached,
  battle: {
    ...breached.battle,
    phase: 'player',
    units: breached.battle.units.map((unit) => ({ ...unit, ap: 2, acted: false })),
  },
});
const destroyedCover = executeSkillAction(breachedAgain, 'sk_breach_shot');
assert.equal(coverDurabilityAt(destroyedCover.battle, 5, 3), 0, '두 번째 파쇄탄은 남은 엄폐를 파괴해야 합니다.');
assert.ok(destroyedCover.log.some((line) => line.includes('엄폐 파괴')), '엄폐 파괴 결과를 전투 로그에 명시해야 합니다.');

const flashBase = tacticalState({
  runId: 'flash-check',
  units: [combatActor('s_iori', 0, 3), combatActor('s_hoshino', 0, 2)],
  enemies: [enemyActor('flash-a', 3, 3), enemyActor('flash-b', 3, 4)],
  selectedUnitId: 's_iori',
  targetEnemyId: 'flash-a',
});
const flashPreview = getBattleForecast(flashBase).skillPreviews.find((row) => row.skillId === 'sk_grenade_flash');
assert.match(flashPreview?.detail || '', /최대 2명/, '섬광 투척 예측은 반경 안의 복수 대상을 알려야 합니다.');

const burstBase = tacticalState({
  runId: 'burst-check',
  units: [combatActor('s_hina', 0, 0), combatActor('s_hoshino', 0, 2)],
  enemies: [enemyActor('burst-enemy', 3, 0, { hp: 80, maxHp: 80 })],
  selectedUnitId: 's_hina',
});
const burstResolved = executeSkillAction(burstBase, 'sk_burst');
assert.match(burstResolved.battle.lastResult, /\/2회 명중/, '점사는 두 번의 독립 명중 판정을 결과에 표시해야 합니다.');

assert.ok(TACTICAL_SKILLS.some((skill) => skill.id === 'sk_mark_target' && skill.modifier?.stat === 'Evasion'), '표식은 회피 약화 데이터로 연결되어야 합니다.');
assert.match(componentSource, /is-smoke-zone/, '전투판은 연막 지대를 시각적으로 표시해야 합니다.');
assert.match(componentSource, /coverHp/, '전투판은 엄폐 내구도를 표시해야 합니다.');
assert.match(pageSource, /action=\{resultPresentation\.action\}/, '전역 작전 결과는 상황별 아이콘을 표시해야 합니다.');
assert.match(pageSource, /tone=\{resultPresentation\.tone\}/, '전역 작전 결과는 성공, 경고, 실패 톤을 구분해야 합니다.');
['deploy', 'map', 'property', 'combat', 'inventory'].forEach((action) => {
  assert.ok(featureSource.includes(`icon: '${action}'`), `${action} 기능 탭 아이콘이 필요합니다.`);
});
[
  'srpgTabMission',
  'srpgTabCampaign',
  'srpgTabTown',
  'srpgTabBattle',
  'srpgTabInventory',
].forEach((cue) => {
  assert.ok(featureSource.includes(`cue: '${cue}'`), `${cue} 기능 탭 전용 효과음 연결이 필요합니다.`);
  assert.ok(sfxSource.includes(`${cue}: [`), `${cue} 기능 탭 전용 효과음 프로필이 필요합니다.`);
});
['srpgUnitSelect', 'srpgTargetSelect'].forEach((cue) => {
  assert.ok(componentSource.includes(`'${cue}'`), `${cue} 전투판 선택 효과음 연결이 필요합니다.`);
  assert.ok(sfxSource.includes(`${cue}: [`), `${cue} 전투판 선택 효과음 프로필이 필요합니다.`);
});
assert.match(pageSource, /moveSelectedAction\(current, dx, dy\)/, '전투판 인접 칸 클릭은 실제 이동 행동으로 연결되어야 합니다.');
assert.match(pageSource, /Math\.abs\(dx\) \+ Math\.abs\(dy\) !== 1/, '전투판 클릭 이동은 인접한 한 칸만 허용해야 합니다.');
assert.match(componentSource, /const movable = Boolean\(/, '전투판은 선택 유닛 기준 이동 가능 칸을 계산해야 합니다.');
assert.match(componentSource, /className="srpg-cell-move-marker"/, '이동 가능 칸에는 의미 이동 아이콘을 표시해야 합니다.');
assert.match(componentSource, /disabled=\{!content\.actor && !movable\}/, '행동할 수 없는 빈 칸은 클릭되지 않아야 합니다.');
assert.match(cssSource, /\.srpg-cell\.is-movable/, '이동 가능 칸의 전술 강조 스타일이 필요합니다.');
['overwatch', 'smoke', 'cover-break', 'buff', 'debuff', 'status', 'burst'].forEach((action) => {
  assert.ok(iconSource.includes(`${action.includes('-') ? `'${action}'` : action}:`), `${action} 전용 행동 아이콘이 필요합니다.`);
});
['property-buy', 'property-rent', 'property-lease', 'property-upgrade'].forEach((action) => {
  assert.ok(iconSource.includes(`'${action}':`), `${action} 도시 행동 아이콘이 필요합니다.`);
});
['overwatch', 'reactionShot', 'smoke', 'coverBreak', 'buff', 'debuff', 'statusApply', 'statusResist', 'burst'].forEach((cue) => {
  assert.ok(sfxSource.includes(`${cue}: [`), `${cue} 전용 효과음 프로필이 필요합니다.`);
});
['propertyBuy', 'propertyRent', 'propertyLease', 'propertyUpgrade'].forEach((cue) => {
  assert.ok(sfxSource.includes(`${cue}: [`), `${cue} 도시 결과 효과음 프로필이 필요합니다.`);
});
[
  'srpg-objective-recon',
  'srpg-objective-supply',
  'srpg-objective-route',
  'srpg-objective-breach',
  'srpg-objective-data',
  'srpg-objective-artillery',
  'srpg-objective-command',
  'srpg-event-smoke',
  'srpg-event-reinforcement',
  'srpg-event-supply',
  'srpg-event-command',
  'srpg-event-hazard',
  'srpg-enemy-mark',
  'srpg-enemy-suppress',
  'srpg-enemy-bulwark',
  'srpg-enemy-barrage',
  'srpg-enemy-command',
  'srpg-enemy-assault',
].forEach((action) => {
  assert.ok(iconSource.includes(`'${action}':`), `${action} 목표, 사건, 패턴 아이콘이 필요합니다.`);
});
[
  'objectivePending',
  'objectiveCapture',
  'missionEvent',
  'missionEventSmoke',
  'reinforcement',
  'missionEventSupply',
  'missionEventCommand',
  'missionEventHazard',
  'enemyMark',
  'enemySuppress',
  'enemyBulwark',
  'enemyBarrage',
  'enemyCommand',
  'enemyAssault',
].forEach((cue) => {
  assert.ok(sfxSource.includes(`${cue}: [`), `${cue} 미션 전용 효과음 프로필이 필요합니다.`);
});
assert.match(componentSource, /srpg-cell-objective-marker/, '목표 위에 유닛이 있어도 목표 아이콘을 표시해야 합니다.');
assert.match(componentSource, /battleMissionOverlay\.eventRows/, '미션 오버레이는 사건 일정을 표시해야 합니다.');
assert.match(componentSource, /battleMissionOverlay\.enemyPatternRows/, '미션 오버레이는 적 전용 패턴을 표시해야 합니다.');
assert.match(componentSource, /plan\.patternAction/, '적 턴 예상은 패턴별 아이콘을 표시해야 합니다.');
assert.match(townSource, /FACILITY_PRESENTATION/, '도시 시설은 시설 종류별 아이콘과 선택음을 사용해야 합니다.');
assert.match(townSource, /<GameActionIcon action=\{facilityPresentation\.action\}/, '시설 타일은 한 글자 대신 사물 아이콘을 표시해야 합니다.');
assert.doesNotMatch(townSource, /property\.icon\s*\|\|/, '시설 타일이 데이터의 한 글자 아이콘으로 돌아가면 안 됩니다.');
assert.match(townSource, /action="property-buy" cue="off"/, '시설 구매는 예비 클릭음 없이 결과음만 재생해야 합니다.');
assert.match(townSource, /action="property-rent" cue="off"/, '시설 임차는 예비 클릭음 없이 결과음만 재생해야 합니다.');
assert.match(townSource, /action="property-lease" cue="off"/, '시설 임대는 예비 클릭음 없이 결과음만 재생해야 합니다.');
assert.match(townSource, /action="property-upgrade" cue="off"/, '시설 강화는 예비 클릭음 없이 결과음만 재생해야 합니다.');
assert.match(componentSource, /action="craft" cue="off"/, '제작은 예비 클릭음 없이 결과음만 재생해야 합니다.');
assert.match(componentSource, /action="shop" cue="off"/, '상점 행동은 예비 클릭음 없이 결과음만 재생해야 합니다.');
assert.match(inventorySource, /action="equip" cue="off"/, '장착은 예비 클릭음 없이 결과음만 재생해야 합니다.');
assert.match(inventorySource, /action="claim" cue="off"/, '의뢰 보고는 예비 클릭음 없이 결과음만 재생해야 합니다.');
assert.match(missionSource, /action="deploy" cue="off"/, '출정은 예비 클릭음 없이 결과음만 재생해야 합니다.');
assert.match(missionSource, /data-game-sfx="off"/, '방향 패드는 이동 결과음과 중복되는 예비음을 내면 안 됩니다.');
assert.doesNotMatch(engineSource, /은\(는\)|이\(가\)|을\(를\)/, 'BA SRPG 플레이어 문구에 병기형 조사가 남으면 안 됩니다.');

const visualSources = [componentSource, campaignSource, inventorySource, missionSource, townSource];
const semanticPanelTitles = visualSources.reduce((sum, source) => sum + [...source.matchAll(/<BaSrpgPanelTitle\b/g)].length, 0);
const semanticIconRows = visualSources.reduce((sum, source) => sum + [...source.matchAll(/<BaSrpgIconRow\b/g)].length, 0);
assert.equal(semanticPanelTitles, 32, 'BA SRPG의 32개 패널 제목에 전술 의미 아이콘이 있어야 합니다.');
assert.equal(semanticIconRows, 25, '전투, 캠페인, 장비 핵심 행 25곳에 의미 아이콘이 있어야 합니다.');
assert.ok(visualSources.every((source) => !source.includes('className="games-panel-title"')), '원시 패널 제목 마크업이 남아 있으면 안 됩니다.');
assert.ok(visualSources.every((source) => !source.includes('className="game-save-row"')), '핵심 목록이 의미 없는 원시 행으로 돌아가면 안 됩니다.');
assert.match(visualsSource, /export function BaSrpgPanelTitle/, 'SRPG 공용 패널 제목 컴포넌트가 필요합니다.');
assert.match(visualsSource, /export function BaSrpgIconRow/, 'SRPG 공용 의미 아이콘 행 컴포넌트가 필요합니다.');
assert.match(cssSource, /\.ba-srpg-panel-title h2/, 'SRPG 패널 제목 아이콘 레이아웃이 필요합니다.');
assert.match(cssSource, /\.game-save-row\.srpg-icon-row/, 'SRPG 의미 아이콘 행 레이아웃이 필요합니다.');
assert.match(pageSource, /className="srpg-impact-strip"/, '최근 행동 아래에 변화량 스트립을 표시해야 합니다.');
assert.equal([...pageSource.matchAll(/setResultImpacts\(\[\]\)/g)].length, 2, '불러오기와 새 런은 이전 변화량을 초기화해야 합니다.');
assert.match(pageSource, /<GameActionIcon action=\{impact\.action\}/, '변화량마다 의미 아이콘을 표시해야 합니다.');
assert.match(cssSource, /\.srpg-impact-chip/, 'BA SRPG 변화량 칩 레이아웃이 필요합니다.');
['heavyHit', 'allyHit', 'shieldBreak'].forEach((cue) => {
  assert.ok(sfxSource.includes(`${cue}: [`), `${cue} 전용 전투 효과음 프로필이 필요합니다.`);
});

console.log(JSON.stringify({
  message: 'BA SRPG tactical feedback checks passed.',
  skills: TACTICAL_SKILLS.length,
  tacticalCues: 33,
  boardInteractionCues: 2,
  featureTabCues: 5,
  clickToMove: true,
  townCues: 4,
  impactRows: impactRows.length,
  semanticPanelTitles,
  semanticIconRows,
  missionsWithObjectives: Object.keys(MISSION_OBJECTIVES).length,
  missionEvents: Object.values(MISSION_EVENTS).flat().length,
  enemyPatterns: Object.keys(ENEMY_PATTERNS).length,
  nonCombatSignals: nonCombatSignals.length,
  coverAfterFirstBreach: coverDurabilityAt(breached.battle, 5, 3),
  smokeAccuracyPenalty: normalHitChance - smokeHitChance,
}, null, 2));
