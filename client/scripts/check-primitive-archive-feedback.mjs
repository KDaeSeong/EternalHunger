import { readEngineSources } from './lib/read-engine-sources.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import './lib/register-simulation-modules.mjs';
import {
  primitiveActionFeedback,
  primitiveActionResultPresentation,
  primitiveInventoryChange,
  primitiveMilestoneCue,
  primitiveMilestoneSnapshot,
  primitiveRestoredResultText,
  primitiveTextPresentation,
} from '../src/app/games/primitive-archive/_lib/primitiveArchiveFeedback.js';

const engine = await import('../src/app/games/primitive-archive/_lib/primitiveArchiveEngine.js');

const routeUrl = new URL('../src/app/games/primitive-archive/', import.meta.url);
const componentUrl = new URL('_components/', routeUrl);
const playSource = await readFile(new URL('PrimitiveArchivePlayContent.js', componentUrl), 'utf8');
const engineSource = readEngineSources(new URL('_lib/primitiveArchiveEngine.js', routeUrl));
const { initResearchState, initCivicState } = await import(new URL('_lib/primitiveArchiveData.js', routeUrl));
const actionSource = await readFile(new URL('PrimitiveArchiveActionWorkspace.js', componentUrl), 'utf8');
const developerSource = await readFile(new URL('PrimitiveArchiveDeveloperTab.js', componentUrl), 'utf8');
const campSource = await readFile(new URL('PrimitiveArchiveCampWorkspace.js', componentUrl), 'utf8');
const growthSource = await readFile(new URL('PrimitiveArchiveGrowthTab.js', componentUrl), 'utf8');
const partySource = await readFile(new URL('PrimitiveArchivePartyWorkspace.js', componentUrl), 'utf8');
const projectSource = await readFile(new URL('PrimitiveArchiveProjectsPanel.js', componentUrl), 'utf8');
const researchPreviewSource = await readFile(new URL('PrimitiveArchiveResearchTreePreview.js', componentUrl), 'utf8');
const tribeSource = await readFile(new URL('PrimitiveArchiveTribeTab.js', componentUrl), 'utf8');
const inventorySource = await readFile(new URL('PrimitiveArchiveInventoryTab.js', componentUrl), 'utf8');
const reportSource = await readFile(new URL('PrimitiveArchiveReportTab.js', componentUrl), 'utf8');
const runSource = await readFile(new URL('PrimitiveArchiveRunTab.js', componentUrl), 'utf8');
const turnHorizonSource = await readFile(new URL('PrimitiveArchiveTurnHorizon.js', componentUrl), 'utf8');
const visualSource = await readFile(new URL('PrimitiveArchiveVisuals.js', componentUrl), 'utf8');
const worldMapSource = await readFile(new URL('PrimitiveArchiveWorldMap.js', componentUrl), 'utf8');
const primitiveSource = await readFile(new URL('../src/app/games/_components/GamePlayPrimitives.js', import.meta.url), 'utf8');
const iconSource = await readFile(new URL('../src/app/games/_components/GameActionIcon.js', import.meta.url), 'utf8');
const soundSource = await readFile(new URL('../src/app/games/_lib/gameSfxProfiles.js', import.meta.url), 'utf8');
const audioThemeSource = await readFile(new URL('../src/app/games/_lib/gameAudioThemes.js', import.meta.url), 'utf8');
const styleSource = (await Promise.all(['AppShell', 'PrimitiveArchiveWorkspace'].map(name =>
  readFile(new URL('../src/styles/' + name + '.css', import.meta.url), 'utf8')))).join('\n');

const restoreFixture = engine.createNewState({
  rng: () => 0.5,
  runId: 'feedback-restore-gather-failure',
  now: '2026-10-22T00:00:00.000Z',
});
const restoreActorId = restoreFixture.party[0].id;
let gatherRngCalls = 0;
const failedGather = engine.runGatherAction(restoreFixture, restoreActorId, 'whisper-woods', {
  rng: () => {
    gatherRngCalls += 1;
    return 0.999;
  },
});
const engineGatherFailure = failedGather.log.find((line) => line.includes('채집 실패'));
assert.ok(engineGatherFailure, '실제 엔진 채집 실패 결과가 새 런에서 생성되어야 합니다.');
const immediatelyDisplayedFailure = primitiveActionResultPresentation(restoreFixture, failedGather, '채집').detail;
assert.equal(immediatelyDisplayedFailure, engineGatherFailure, '실제 채집 결과 패널은 생성된 실패 원인을 즉시 보여야 합니다.');
const rngCallsAfterAction = gatherRngCalls;
const beforeRestoreDisplay = JSON.stringify(failedGather);
assert.equal(primitiveRestoredResultText(failedGather), engineGatherFailure, '실패 직후 복원 문구는 최신 채집 실패 원인을 보여야 합니다.');
assert.equal(JSON.stringify(failedGather), beforeRestoreDisplay, '복원 문구 계산은 라이브 런 상태를 바꾸면 안 됩니다.');
assert.equal(gatherRngCalls, rngCallsAfterAction, '복원 문구 계산은 추가 난수 호출을 하면 안 됩니다.');
const restoredGather = JSON.parse(JSON.stringify(failedGather));
assert.equal(primitiveRestoredResultText(restoredGather), immediatelyDisplayedFailure, 'JSON 저장/복원 뒤에도 즉시 표시한 채집 실패 원인이 같아야 합니다.');
assert.equal(JSON.stringify(restoredGather), beforeRestoreDisplay, '복원 문구 계산은 저장된 스냅샷도 바꾸면 안 됩니다.');
assert.equal(gatherRngCalls, rngCallsAfterAction, 'JSON 복원 결과 표시도 추가 난수 호출을 하면 안 됩니다.');

const cookBase = engine.createNewState({
  rng: () => 0.5,
  runId: 'feedback-cook-last-ap',
  now: '2026-10-25T00:00:00.000Z',
});
// The last-AP cooking fixture restores a pre-existing, cause-free casualty save.
delete cookBase.lineage;
delete cookBase.ancestralFaith;
delete cookBase.projectTradition;
const cookAssignments = Object.fromEntries(Object.keys(cookBase.tribe.assignments).map((key) => [key, 0]));
const cookFixture = (ap) => engine.normalizeState({
  ...cookBase,
  day: 102,
  ap,
  apMax: 4,
  weather: { id: 'clear', name: '맑음', cold: 0, temp: 20, actionMod: 0 },
  party: cookBase.party.map((member) => ({
    ...member,
    hp: member.id === 'shiroko' ? 97 : 0,
    hunger: member.id === 'shiroko' ? 51 : 0,
    stamina: 100,
    bodyTemp: 39,
  })),
  inventory: { meat: 1, cooked_meat: 0 },
  camp: { ...cookBase.camp, fireLevel: 1, fuel: 2 },
  tribe: {
    ...cookBase.tribe,
    population: 4,
    assignments: cookAssignments,
    autoAssignments: cookAssignments,
  },
});
const cookLastApBefore = cookFixture(1);
const cookLastApAfter = engine.runCampAction(cookLastApBefore, 'shiroko', 'cook', { rng: () => 0.999 });
const cookLastApResult = primitiveActionResultPresentation(cookLastApBefore, cookLastApAfter, '캠프');
assert.match(cookLastApResult.detail, /고기를 구웠습니다\. 구운 고기 \+1\./,
  '마지막 AP 조리 결과는 다음 날의 일반 연료 정산보다 조리 성공을 먼저 보여야 합니다.');
assert.equal(cookLastApAfter.inventory.cooked_meat, 0, '부족 정산은 조리한 구운 고기를 실제 재고에서 소비해야 합니다.');
assert.equal(cookLastApAfter.tribe.lastProduction.foodSpent.cooked_meat, 1, '정산이 실제로 소비한 구운 고기 수량을 기록해야 합니다.');
assert.match(cookLastApResult.detail, /하루 정산에서 구운 고기 1개를 부족 식량으로 소비했습니다\./,
  '마지막 AP 조리 결과는 실제로 소비된 구운 고기 수량을 밝혀야 합니다.');
assert.deepEqual(cookLastApResult.inventoryChange.rows.map(({ id, delta }) => [id, delta]), [['meat', -1]],
  '재고 변화는 조리와 정산 뒤의 기존 순변화만 보여야 합니다.');

const cookSpareApBefore = cookFixture(2);
const cookSpareApAfter = engine.runCampAction(cookSpareApBefore, 'shiroko', 'cook', { rng: () => 0.999 });
const cookSpareApResult = primitiveActionResultPresentation(cookSpareApBefore, cookSpareApAfter, '캠프');
assert.equal(cookSpareApAfter.inventory.cooked_meat, 1, '하루 정산 전 조리는 구운 고기 1개를 남겨야 합니다.');
assert.deepEqual(cookSpareApResult.inventoryChange.rows.map(({ id, delta }) => [id, delta]), [['cooked_meat', 1], ['meat', -1]],
  '하루 정산 전 재고 변화는 구운 고기 증가와 생고기 감소를 모두 보여야 합니다.');
assert.doesNotMatch(cookSpareApResult.detail, /하루 정산에서 구운 고기/,
  '정산하지 않은 조리에는 과거 정산 소비 안내를 붙이면 안 됩니다.');

const cookNoMeatBefore = cookFixture(2);
cookNoMeatBefore.inventory.meat = 0;
const cookNoMeatAfter = engine.runCampAction(cookNoMeatBefore, 'shiroko', 'cook', { rng: () => 0.999 });
const cookNoMeatResult = primitiveActionResultPresentation(cookNoMeatBefore, cookNoMeatAfter, '캠프');
assert.equal(cookNoMeatAfter.day, cookNoMeatBefore.day, '생고기가 없으면 날짜가 진행되면 안 됩니다.');
assert.equal(cookNoMeatAfter.ap, cookNoMeatBefore.ap, '생고기가 없으면 행동력을 소비하면 안 됩니다.');
assert.match(cookNoMeatResult.detail, /고기 굽기:.*고기.*부족/,
  '생고기 부족 결과를 다음 날의 일반 정산 안내로 덮으면 안 됩니다.');

const cookNoFuelBefore = cookFixture(2);
cookNoFuelBefore.camp.fuel = 0;
const cookNoFuelAfter = engine.runCampAction(cookNoFuelBefore, 'shiroko', 'cook', { rng: () => 0.999 });
const cookNoFuelResult = primitiveActionResultPresentation(cookNoFuelBefore, cookNoFuelAfter, '캠프');
assert.equal(cookNoFuelAfter.ap, cookNoFuelBefore.ap, '연료가 없으면 조리 행동력을 소비하면 안 됩니다.');
assert.match(cookNoFuelResult.detail, /고기 굽기:.*연료.*부족/,
  '연료 부족 결과를 일반 정산 안내보다 우선 보여야 합니다.');

const fireUpgradeBefore = cookFixture(1);
fireUpgradeBefore.inventory = { wood: 2, stone: 2 };
fireUpgradeBefore.camp = { ...fireUpgradeBefore.camp, fireLevel: 0, fuel: 1 };
const fireUpgradeAfter = engine.runCampAction(fireUpgradeBefore, 'shiroko', 'fire', { rng: () => 0.999 });
const fireUpgradeResult = primitiveActionResultPresentation(fireUpgradeBefore, fireUpgradeAfter, '캠프');
assert.match(fireUpgradeResult.detail, /모닥불을 업그레이드했습니다/,
  '다른 캠프 행동도 새날의 일반 연료 안내보다 실제 행동 결과를 먼저 보여야 합니다.');

const staleCookPrevious = {
  ...clone(cookBase),
  runId: 'same-day-cook',
  day: 102,
  ap: 3,
  tribe: { productionSerial: 7, lastProduction: { foodSpent: { cooked_meat: 1 } } },
};
const staleCookCurrent = {
  ...clone(staleCookPrevious),
  ap: 2,
  inventory: { meat: 0, cooked_meat: 1 },
  log: ['Day 102: 시로코가 고기를 구웠습니다. 구운 고기 +1.', ...staleCookPrevious.log],
};
assert.doesNotMatch(primitiveActionResultPresentation(staleCookPrevious, staleCookCurrent, '캠프').detail,
  /하루 정산에서 구운 고기/, '같은 날의 조리는 이전 부족 정산 소비량을 재사용하면 안 됩니다.');

const staleSettlementPrevious = { ...clone(staleCookPrevious), ap: 1 };
const staleSettlementCurrent = {
  ...clone(staleSettlementPrevious),
  day: 103,
  ap: 4,
  log: ['Day 103: 새날', 'Day 102: 시로코가 고기를 구웠습니다. 구운 고기 +1.', ...staleSettlementPrevious.log],
};
assert.doesNotMatch(primitiveActionResultPresentation(staleSettlementPrevious, staleSettlementCurrent, '캠프').detail,
  /하루 정산에서 구운 고기/, '정산 serial이 늘지 않았다면 이전 부족 정산 수량을 재사용하면 안 됩니다.');

const otherRunCookPrevious = { ...clone(staleCookPrevious), runId: 'previous-run', ap: 1 };
const otherRunCookCurrent = {
  ...clone(staleCookCurrent),
  runId: 'new-run',
  day: 103,
  ap: 4,
  tribe: { productionSerial: 8, lastProduction: { foodSpent: { cooked_meat: 1 } } },
  log: ['Day 103: 새날', 'Day 102: 시로코가 고기를 구웠습니다. 구운 고기 +1.'],
};
assert.doesNotMatch(primitiveActionResultPresentation(otherRunCookPrevious, otherRunCookCurrent, '캠프').detail,
  /하루 정산에서 구운 고기/, '다른 런의 재고와 정산 기록을 조리 결과에 합치면 안 됩니다.');

const dialogueLogs = [
  'Day 8: 하루: "큰따옴표 \\"인용\\" 포함 대사"',
  'Day 7: 하루: "이전 대사"',
];
assert.equal(primitiveRestoredResultText({ log: dialogueLogs }), dialogueLogs[0], '모두 대사라면 최신 대사를 유지해야 합니다.');
assert.equal(primitiveRestoredResultText({ log: ['', '   ', dialogueLogs[0]] }, '대체 문구'), dialogueLogs[0], '공백 로그는 건너뛰되 유효 대사는 보존해야 합니다.');
assert.equal(primitiveRestoredResultText({ log: ['', '   '] }, '대체 문구'), '대체 문구', '공백뿐인 로그는 대체 문구를 써야 합니다.');
assert.equal(primitiveRestoredResultText({ log: [] }, '대체 문구'), '대체 문구', '빈 로그는 대체 문구를 써야 합니다.');
assert.equal(primitiveRestoredResultText({}, '대체 문구'), '대체 문구', '로그가 없는 상태는 대체 문구를 써야 합니다.');
const newerNightAndEvent = {
  log: [
    'Day 9: 밤 정산 완료. 부족원이 휴식했습니다.',
    'Day 9: 동굴에서 희귀 흔적을 발견했습니다.',
    engineGatherFailure,
    dialogueLogs[0],
  ],
};
assert.equal(primitiveRestoredResultText(newerNightAndEvent), newerNightAndEvent.log[0], '새 밤 정산/이벤트가 과거 행동보다 앞서면 최신 비대사 로그를 보존해야 합니다.');

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

const base = {
  runId: 'primitive-feedback',
  day: 1,
  ap: 4,
  ended: false,
  victory: false,
  log: ['Day 1: 기존 기록'],
  party: [{ hp: 100 }],
  counters: { gather: 0, hunt: 0, craft: 0, logging: 0, herbal: 0, trap: 0, farm: 0, herd: 0, fish: 0, mine: 0, quarry: 0, survey: 0, patrol: 0, treatment: 0, festival: 0, season_plan: 0, drill: 0, debate: 0, irrigation: 0, kiln: 0, weave: 0, smelt: 0, forge: 0, mill: 0, market: 0, preserve: 0, road: 0, trade_route: 0, settlement: 0, voyage: 0, meals: 0, camp: 0 },
  exploration: { discoverySerial: 0 },
  projects: { completionSerial: 0 },
  research: { completionSerial: 0, eureka: {} },
  civics: { completionSerial: 0, inspiration: {} },
  tribe: { growthSerial: 0 },
  diplomacy: { contactSerial: 0 },
};

const actionRows = [
  { label: '채집', action: 'primitive-gather', cue: 'gather', resultLabel: '채집 성공', log: 'Day 1: 채집 성공', counter: 'gather' },
  { label: '사냥', action: 'primitive-hunt', cue: 'combat', resultLabel: '사냥 성공', log: 'Day 1: 사냥 성공', counter: 'hunt' },
  { label: '제작', action: 'primitive-craft', cue: 'craft', resultLabel: '제작 성공', log: 'Day 1: 제작 성공', counter: 'craft' },
  { label: '벌목', action: 'primitive-logging', cue: 'logging', resultLabel: '벌목 성공', log: 'Day 1: 벌목 성공', counter: 'logging' },
  { label: '약초 채집', action: 'primitive-herbalism', cue: 'herbal', resultLabel: '약초 채집 성공', log: 'Day 1: 약초 채집 성공', counter: 'herbal' },
  { label: '덫 사냥', action: 'primitive-trapping', cue: 'trap', resultLabel: '덫 사냥 성공', log: 'Day 1: 덫 사냥 성공', counter: 'trap' },
  { label: '농업', action: 'primitive-farm', cue: 'farm', resultLabel: '농업 생산', log: 'Day 1: 농업 성공', counter: 'farm' },
  { label: '목축', action: 'primitive-herd', cue: 'herd', resultLabel: '목축 생산', log: 'Day 1: 목축 성공', counter: 'herd' },
  { label: '어로', action: 'primitive-fishing', cue: 'fish', resultLabel: '어로 성공', log: 'Day 1: 어로 성공', counter: 'fish' },
  { label: '채광', action: 'primitive-mining', cue: 'mine', resultLabel: '채광 성공', log: 'Day 1: 채광 성공', counter: 'mine' },
  { label: '채석', action: 'primitive-quarry', cue: 'quarry', resultLabel: '채석 성공', log: 'Day 1: 채석 성공', counter: 'quarry' },
  { label: '지도 답사', action: 'primitive-survey', cue: 'archiveSurvey', resultLabel: '지도 답사 완료', log: 'Day 1: 지도 답사로 새 지역을 발견했습니다.', counter: 'survey' },
  { label: '순찰', action: 'primitive-patrol', cue: 'archivePatrol', resultLabel: '경계 태세 준비', log: 'Day 1: 순찰로 경계 태세를 갖췄습니다.', counter: 'patrol' },
  { label: '치료', action: 'primitive-treatment', cue: 'archiveTreat', resultLabel: '치료 완료', log: 'Day 1: 치료 완료. 약초 1개를 사용했습니다.', counter: 'treatment' },
  { label: '축제', action: 'primitive-festival', cue: 'archiveFestival', resultLabel: '부족 축제 개최', log: 'Day 1: 축제 운영. 식량 3단위를 나눴습니다.', counter: 'festival' },
  { label: '계절 대비', action: 'primitive-season-plan', cue: 'archiveSeasonPlan', resultLabel: '계절 대비 완료', log: 'Day 1: 계절 대비 완료. 다음 야영 3회의 추위 피해를 줄입니다.', counter: 'season_plan' },
  { label: '훈련 태세', action: 'primitive-drill', cue: 'archiveDrill', resultLabel: '훈련 태세 준비', log: 'Day 1: 훈련 태세 완료. 다음 사냥 계열 3회에 보정을 적용합니다.', counter: 'drill' },
  { label: '학술 토론', action: 'primitive-debate', cue: 'archiveDebate', resultLabel: '학술 토론 완료', log: 'Day 1: 학술 토론 완료. 수렵 +5RP · 정착 +3CP.', counter: 'debate' },
  { label: '관개 정비', action: 'primitive-irrigation', cue: 'archiveIrrigation', resultLabel: '관개 정비 완료', log: 'Day 1: 관개 정비 완료. 다음 농업 3회에 관개 효과를 적용합니다.', counter: 'irrigation' },
  { label: '가마 굽기', action: 'primitive-kiln', cue: 'archiveKiln', resultLabel: '가마 굽기 완료', log: 'Day 1: 가마 굽기 완료. 점토를 가공해 토기 2을 생산했습니다.', counter: 'kiln' },
  { label: '방직', action: 'primitive-weave', cue: 'archiveWeave', resultLabel: '방직 완료', log: 'Day 1: 방직 완료. 섬유를 가공해 직물 1을 생산했습니다.', counter: 'weave' },
  { label: '제련', action: 'primitive-smelt', cue: 'archiveSmelt', resultLabel: '제련 완료', log: 'Day 1: 제련 완료. 금속광을 가공해 금속 주괴 1을 생산했습니다.', counter: 'smelt' },
  { label: '단조', action: 'primitive-forge', cue: 'archiveForge', resultLabel: '단조 완료', log: 'Day 1: 단조 완료. 금속 주괴를 가공해 금속 공구 1을 생산했습니다.', counter: 'forge' },
  { label: '제분', action: 'primitive-mill', cue: 'archiveMill', resultLabel: '제분 완료', log: 'Day 1: 제분 완료. 곡물을 가공해 제분 곡물 2을 생산했습니다.', counter: 'mill' },
  { label: '시장 거래', action: 'primitive-market', cue: 'archiveMarket', resultLabel: '시장 거래 완료', log: 'Day 1: 시장 거래 완료. 토기 2을 내주고 약초 3을 확보했습니다.', counter: 'market' },
  { label: '식량 보존', action: 'primitive-preserve', cue: 'archivePreserve', resultLabel: '식량 보존 완료', log: 'Day 1: 식량 보존 완료. 보존 식량 꾸러미 1개를 만들었습니다.', counter: 'preserve' },
  { label: '도로 정비', action: 'primitive-road', cue: 'archiveRoad', resultLabel: '도로 정비 완료', log: 'Day 1: 도로 정비 완료. 다음 현장 행동 4회의 스태미나 소모를 줄입니다.', counter: 'road' },
  { label: '교역로 개설', action: 'primitive-trade-route', cue: 'archiveTradeRoute', resultLabel: '교역로 개설 완료', log: 'Day 1: 교역로 개설 완료. 다음 성공 교역 3회에 교역로 효과를 적용합니다.', counter: 'trade_route' },
  { label: '정착지 확장', action: 'primitive-settlement', cue: 'archiveSettlement', resultLabel: '정착지 확장 완료', log: 'Day 1: 정착지 확장 완료. 부족 수용력 +2.', counter: 'settlement' },
  { label: '항해 답사', action: 'primitive-voyage', cue: 'archiveVoyage', resultLabel: '항해 답사 완료', log: 'Day 1: 항해 답사 완료. 새 지역을 발견했습니다.', counter: 'voyage' },
  { label: '식사', action: 'primitive-meal', cue: 'consume', resultLabel: '식사 완료', log: 'Day 1: 열매를 먹었습니다.', counter: 'meals' },
  { label: '휴식', action: 'primitive-rest', cue: 'rest', resultLabel: '휴식 완료', log: 'Day 1: 휴식했습니다.' },
  { label: '연구', action: 'primitive-research', cue: 'research', resultLabel: '연구 진척', log: 'Day 1: 연구 +4RP' },
  { label: '부족 회의', action: 'primitive-civic', cue: 'policy', resultLabel: '사회 제도 진척', log: 'Day 1: 부족 회의 +4CP' },
  { label: '캠프', action: 'primitive-camp', cue: 'camp', resultLabel: '캠프 작업 완료', log: 'Day 1: 모닥불 연료를 보충했습니다.', counter: 'camp' },
  { label: '부족 프로젝트', action: 'primitive-project', cue: 'project', resultLabel: '프로젝트 작업', log: 'Day 1: 공동 작업 +3' },
  { label: '직접 대응', action: 'primitive-event', cue: 'event', resultLabel: '위기 대응 완료', log: 'Day 1: 비상 배식을 실행했습니다.' },
  { label: '탐험 단서 대응', action: 'primitive-event', cue: 'event', resultLabel: '탐험 단서 처리', log: 'Day 1: 탐험 단서 대응을 완료했습니다.' },
  { label: '하루 자동 운영', action: 'primitive-day', cue: 'auto', resultLabel: '하루 자동 운영', log: 'Day 2: 하루 자동 운영 정산', day: 2 },
  { label: '행동 지역 변경', action: 'primitive-region', cue: 'confirm', resultLabel: '행동 지역 지정', log: 'Day 1: 행동 지역을 숲으로 지정했습니다.', noSpend: true },
  { label: '부족 프로젝트 지정', action: 'primitive-project', cue: 'project', resultLabel: '공동 목표 지정', log: 'Day 1: 공동 목표 프로젝트를 지정했습니다.', noSpend: true },
  { label: '직업 배치', action: 'primitive-job', cue: 'assign', resultLabel: '부족원 배치 변경', log: 'Day 1: 채집꾼 배치를 변경했습니다.', noSpend: true },
  { label: '외교', action: 'primitive-diplomacy', cue: 'diplomacy', resultLabel: '부족 외교 완료', log: 'Day 1: 경쟁 부족과 교역했습니다.', noSpend: true },
  { label: '합류', action: 'primitive-recruit', cue: 'recruit', resultLabel: '파티 합류', log: 'Day 1: 노아가 파티에 합류했습니다.', noSpend: true },
  { label: '연구 목표 변경', action: 'primitive-research', cue: 'confirm', resultLabel: '연구 목표 변경', log: 'Day 1: 연구 목표를 수렵으로 변경했습니다.', noSpend: true },
  { label: '사회 제도 목표 변경', action: 'primitive-civic', cue: 'confirm', resultLabel: '사회 제도 목표 변경', log: 'Day 1: 사회 제도 목표를 정착으로 변경했습니다.', noSpend: true },
  { label: '특전 구매', action: 'primitive-perk', cue: 'upgrade', resultLabel: '특전 구매 완료', log: 'Day 1: 생존 특전을 구매했습니다.', noSpend: true },
  { label: '자동 장착', action: 'primitive-equip', cue: 'equip', resultLabel: '추천 장비 장착', log: 'Day 1: 역할 추천 장비를 자동 장착했습니다.', noSpend: true },
  { label: '장비 해제', action: 'primitive-equip', cue: 'equip', resultLabel: '장비 해제 완료', log: 'Day 1: 장비를 모두 해제했습니다.', noSpend: true },
  { label: '장비 변경', action: 'primitive-equip', cue: 'equip', resultLabel: '장비 변경 완료', log: 'Day 1: 무기 장비를 변경했습니다.', noSpend: true },
];

for (const row of actionRows) {
  const current = clone(base);
  current.log = [row.log, ...current.log];
  if (row.day) current.day = row.day;
  else if (!row.noSpend) current.ap -= 1;
  if (row.counter) current.counters[row.counter] += 1;
  const presentation = primitiveActionResultPresentation(base, current, row.label);
  assert.equal(presentation.action, row.action, `${row.label} 결과 아이콘이 맞아야 합니다.`);
  assert.equal(presentation.cue, row.cue, `${row.label} 결과음이 맞아야 합니다.`);
  assert.equal(presentation.label, row.resultLabel, `${row.label} 결과 라벨이 맞아야 합니다.`);
  assert.equal(presentation.tone, 'success', `${row.label} 성공은 성공 톤이어야 합니다.`);
  assert.equal(presentation.detail, row.log, `${row.label} 결과에는 해당 행동 로그가 표시되어야 합니다.`);
}

const repeatedGatherLine = 'Day 1: 채집 성공. 나무 2을 얻었습니다.';
const repeatedGatherPrevious = {
  ...clone(base),
  inventory: { wood: 2, berries: 3 },
  log: [repeatedGatherLine, 'Day 1: 이전 행동'],
};
const repeatedGatherCurrent = {
  ...clone(repeatedGatherPrevious),
  ap: 3,
  counters: { ...repeatedGatherPrevious.counters, gather: 1 },
  log: [repeatedGatherLine, repeatedGatherLine, 'Day 1: 이전 행동'],
};
const repeatedGatherResult = primitiveActionResultPresentation(repeatedGatherPrevious, repeatedGatherCurrent, '채집');
assert.equal(repeatedGatherResult.detail, repeatedGatherLine, '같은 날 같은 성공 로그가 다시 추가되어도 새 행동 결과를 보여야 합니다.');
assert.equal(repeatedGatherResult.outcome, 'success', '반복된 성공 로그에서도 실제 채집 카운터 증가를 성공으로 판정해야 합니다.');

const cappedPreviousLog = [
  repeatedGatherLine,
  ...Array.from({ length: 239 }, (_, index) => `Day 1: 오래된 기록 ${index}`),
];
const cappedCurrentLog = [
  repeatedGatherLine,
  repeatedGatherLine,
  ...cappedPreviousLog.slice(1, 239),
];
const cappedPrevious = {
  ...clone(base),
  inventory: { wood: 2, berries: 3 },
  log: cappedPreviousLog,
};
const cappedCurrent = {
  ...clone(cappedPrevious),
  ap: 3,
  counters: { ...cappedPrevious.counters, gather: 1 },
  log: cappedCurrentLog,
};
assert.equal(cappedPreviousLog.length, 240, '이전 로그는 기본 용량으로 차 있어야 합니다.');
assert.equal(cappedCurrentLog.length, 240, '새 로그도 기본 용량으로 잘려야 합니다.');
assert.notEqual(cappedPreviousLog.at(-1), cappedCurrentLog.at(-1), '용량 제한으로 가장 오래된 꼬리가 밀려나야 합니다.');
assert.equal(
  primitiveActionResultPresentation(cappedPrevious, cappedCurrent, '채집').detail,
  repeatedGatherLine,
  '로그가 가득 차고 이전 최상단과 새 로그가 같아도 새 결과를 유지해야 합니다.',
);

const identicalCappedLog = Array(240).fill(repeatedGatherLine);
const identicalCappedPrevious = {
  ...clone(base),
  inventory: { wood: 2 },
  log: identicalCappedLog,
};
const identicalCappedCurrent = {
  ...clone(identicalCappedPrevious),
  ap: 3,
  counters: { ...identicalCappedPrevious.counters, gather: 1 },
  log: [...identicalCappedLog],
};
assert.deepEqual(identicalCappedCurrent.log, identicalCappedPrevious.log, '같은 내용의 로그가 용량을 채운 상태를 만들어야 합니다.');
assert.equal(
  primitiveActionResultPresentation(identicalCappedPrevious, identicalCappedCurrent, '채집').detail,
  repeatedGatherLine,
  'AP가 소모된 뒤 로그 배열이 완전히 같아도 반복된 현재 결과를 보여야 합니다.',
);

const noOpPrevious = {
  ...clone(base),
  inventory: { wood: 2 },
  log: [repeatedGatherLine, 'Day 1: 다른 과거 기록'],
};
const noOpCurrent = clone(noOpPrevious);
const noOpResult = primitiveActionResultPresentation(noOpPrevious, noOpCurrent, '채집');
assert.notEqual(noOpResult.outcome, 'success', '상태가 전혀 바뀌지 않은 no-op을 성공으로 판정하면 안 됩니다.');
assert.notEqual(noOpResult.detail, repeatedGatherLine, '상태 변화 없는 no-op에서 과거 성공 문구를 새 결과처럼 보여주면 안 됩니다.');
assert.equal(Object.hasOwn(noOpResult, 'inventoryChange'), false, '재고와 지출이 바뀌지 않은 no-op에는 재고 차이를 붙이면 안 됩니다.');

const inventoryBefore = {
  ...clone(base),
  inventory: { wood: 2, berries: 3, unchanged: 7, removedItem: 1 },
  day: 1,
};
const inventoryAfter = {
  ...clone(inventoryBefore),
  inventory: { wood: 4, berries: 3, unchanged: 7, customRelic: 2 },
};
assert.deepEqual(primitiveInventoryChange(inventoryBefore, inventoryAfter), {
  rows: [
    { id: 'customRelic', before: 0, after: 2, delta: 2 },
    { id: 'removedItem', before: 1, after: 0, delta: -1 },
    { id: 'wood', before: 2, after: 4, delta: 2 },
  ],
  dayChanged: false,
  beforeDay: 1,
  afterDay: 1,
}, '재고 차이는 추가·삭제·사용자 정의 항목을 포함하고 변경되지 않은 항목은 제외해야 합니다.');
assert.equal(primitiveInventoryChange({ ...inventoryBefore, inventory: undefined }, inventoryAfter), null, '한쪽 재고가 없으면 재고 차이를 계산하지 않아야 합니다.');
assert.equal(primitiveInventoryChange(inventoryBefore, { ...inventoryAfter, runId: 'another-run' }), null, '서로 다른 비어 있지 않은 런의 재고를 비교하지 않아야 합니다.');
assert.deepEqual(primitiveInventoryChange(inventoryBefore, { ...inventoryBefore, inventory: { ...inventoryBefore.inventory } }), {
  rows: [],
  dayChanged: false,
  beforeDay: 1,
  afterDay: 1,
}, '재고가 그대로면 변경 행은 비어 있어야 합니다.');

const paidNoInventoryDelta = {
  ...clone(inventoryBefore),
  ap: 3,
  log: ['Day 1: 연구 +4RP', ...inventoryBefore.log],
};
const paidNoInventoryResult = primitiveActionResultPresentation(inventoryBefore, paidNoInventoryDelta, '연구');
assert.deepEqual(paidNoInventoryResult.inventoryChange?.rows, [], '재고 변화 없는 유료 행동에도 0 변화 상태를 전달해야 합니다.');

const attemptedGatherNoGain = {
  ...clone(inventoryBefore),
  ap: 3,
  log: ['Day 1: 채집 실패', ...inventoryBefore.log],
};
const attemptedGatherResult = primitiveActionResultPresentation(inventoryBefore, attemptedGatherNoGain, '채집');
assert.deepEqual(attemptedGatherResult.inventoryChange?.rows, [], '획득이 없는 채집 시도는 0 재고 변화로 표현할 수 있어야 합니다.');

const midnightFoodBefore = {
  ...clone(base),
  inventory: { berries: 2, wood: 4 },
  day: 1,
};
const midnightFoodAfter = {
  ...clone(midnightFoodBefore),
  inventory: { berries: 1, wood: 6 },
  day: 2,
};
const midnightNetChange = primitiveInventoryChange(midnightFoodBefore, midnightFoodAfter);
assert.deepEqual(midnightNetChange, {
  rows: [
    { id: 'berries', before: 2, after: 1, delta: -1 },
    { id: 'wood', before: 4, after: 6, delta: 2 },
  ],
  dayChanged: true,
  beforeDay: 1,
  afterDay: 2,
}, '날짜 경계 재고 안내는 야간 소비를 포함한 순변화여야 하며 획득량만 표시하면 안 됩니다.');
const restoredInventoryBefore = JSON.parse(JSON.stringify(midnightFoodBefore));
const restoredInventoryAfter = JSON.parse(JSON.stringify(midnightFoodAfter));
assert.deepEqual(primitiveInventoryChange(restoredInventoryBefore, restoredInventoryAfter), midnightNetChange, 'JSON 복원 상태에서도 재고 순변화를 일관되게 계산해야 합니다.');

const gatherFailure = clone(base);
gatherFailure.ap = 3;
gatherFailure.log = ['Day 1: 채집 실패', ...gatherFailure.log];
const gatherFailureResult = primitiveActionResultPresentation(base, gatherFailure, '채집');
assert.equal(gatherFailureResult.action, 'primitive-survival-fail', '실패는 생존 실패 아이콘을 사용해야 합니다.');
assert.equal(gatherFailureResult.cue, 'survivalFail', '실패는 전용 생존 실패음을 사용해야 합니다.');
assert.equal(gatherFailureResult.tone, 'warning', '피해 없는 실패는 경고 톤이어야 합니다.');
const huntDamage = clone(gatherFailure);
huntDamage.log = ['Day 1: 사냥 실패', ...base.log];
huntDamage.party[0].hp = 75;
assert.equal(primitiveActionFeedback(base, huntDamage, '사냥').tone, 'danger', 'HP 피해를 입은 실패는 위험 톤이어야 합니다.');

function expectMilestone(current, options, expected) {
  const result = primitiveActionResultPresentation(base, current, '하루 자동 운영', options);
  assert.equal(result.action, expected.action, `${expected.label} 이정표 아이콘이 맞아야 합니다.`);
  assert.equal(result.label, expected.label, `${expected.label} 이정표 라벨이 맞아야 합니다.`);
  assert.equal(result.outcome, 'milestone', `${expected.label}은 이정표 결과여야 합니다.`);
  assert.equal(result.cue, '', `${expected.label}은 효과 훅과 기본 행동음을 겹쳐 재생하면 안 됩니다.`);
  if (expected.detail) assert.equal(result.detail, expected.detail, `${expected.label} 해금 상세가 맞아야 합니다.`);
}

expectMilestone({ ...clone(base), exploration: { discoverySerial: 1 } }, {}, { action: 'primitive-discovery', label: '새 지역 발견' });
expectMilestone({ ...clone(base), projects: { completionSerial: 1 } }, {}, { action: 'primitive-project', label: '부족 프로젝트 완성' });
expectMilestone({ ...clone(base), research: { completionSerial: 1, eureka: {} } }, {}, { action: 'primitive-research', label: '기술 연구 완료' });
expectMilestone({
  ...clone(base),
  research: {
    completionSerial: 1,
    eureka: {},
    lastCompletedTechName: '농업',
    lastUnlockText: '행동 농업 · 효과 식물 자원 수익 증가',
    lastUnlockedActions: ['농업'],
  },
}, {}, {
  action: 'primitive-action-unlock',
  label: '농업 · 새 행동 해금',
  detail: '기술 완료: 농업 · 행동 농업 · 효과 식물 자원 수익 증가',
});
expectMilestone({
  ...clone(base),
  research: {
    completionSerial: 1,
    eureka: {},
    lastCompletedTechName: '기초 수학',
    lastUnlockText: '효과 수학 연구 보너스',
    lastUnlockedActions: [],
  },
}, {}, {
  action: 'primitive-research',
  label: '기초 수학 연구 완료',
  detail: '기술 완료: 기초 수학 · 효과 수학 연구 보너스',
});
expectMilestone({ ...clone(base), civics: { completionSerial: 1, inspiration: {} } }, {}, { action: 'primitive-civic', label: '사회 제도 완성' });
expectMilestone({
  ...clone(base),
  civics: {
    completionSerial: 1,
    inspiration: {},
    lastCompletedCivicName: '정착',
    lastUnlockText: '행동 정착지 건설 · 효과 캠프 점수',
    lastUnlockedActions: ['정착지 건설'],
  },
}, {}, {
  action: 'primitive-action-unlock',
  label: '정착 · 새 행동 해금',
  detail: '사회 제도 완료: 정착 · 행동 정착지 건설 · 효과 캠프 점수',
});
expectMilestone({ ...clone(base), research: { completionSerial: 0, eureka: { HUNTING: true } } }, {}, { action: 'primitive-eureka', label: '유레카 촉발' });
expectMilestone({ ...clone(base), civics: { completionSerial: 0, inspiration: { SETTLEMENT: true } } }, {}, { action: 'primitive-inspiration', label: '영감 촉발' });
expectMilestone({ ...clone(base), tribe: { growthSerial: 1 } }, {}, { action: 'primitive-growth', label: '부족 인구 성장' });
expectMilestone({ ...clone(base), diplomacy: { contactSerial: 1 } }, {}, { action: 'primitive-diplomacy', label: '새 부족 접촉' });
expectMilestone(clone(base), { previousSeasonId: 'spring', currentSeasonId: 'summer' }, { action: 'primitive-season', label: '계절 전환' });
expectMilestone(clone(base), { previousEraId: 'ANCIENT', currentEraId: 'CLASSICAL' }, { action: 'primitive-era', label: '새 시대 진입' });
expectMilestone({ ...clone(base), ended: true, victory: true }, {}, { action: 'primitive-victory', label: '아카이브 완성' });
expectMilestone({ ...clone(base), ended: true }, {}, { action: 'primitive-defeat', label: '생존 런 종료' });

const milestoneBase = primitiveMilestoneSnapshot(base, 'spring', 'ANCIENT');
assert.equal(primitiveMilestoneCue(milestoneBase, { ...milestoneBase, seasonId: 'summer' }), 'season', '계절 전환음을 선택해야 합니다.');
assert.equal(primitiveMilestoneCue(milestoneBase, { ...milestoneBase, eraId: 'CLASSICAL' }), 'eraAdvance', '시대 전환음을 선택해야 합니다.');

assert.equal(primitiveTextPresentation('매우 쉬움 난이도로 새 문명 아카이브 런을 시작했습니다.').cue, 'start', '새 런은 시작음을 사용해야 합니다.');
assert.equal(primitiveTextPresentation('로그인하면 런을 저장할 수 있습니다.').action, 'primitive-survival-fail', '비로그인 안내는 생존 실패 아이콘이어야 합니다.');
assert.equal(primitiveTextPresentation('저장된 런을 불러왔습니다.').action, 'load', '불러오기는 폴더 아이콘이어야 합니다.');
assert.equal(primitiveTextPresentation('런을 저장했습니다.').action, 'save', '저장은 저장 아이콘이어야 합니다.');
assert.equal(primitiveTextPresentation('런 결과를 전적에 기록하고 정산했습니다.').action, 'archive', '전적 정산은 기록 아이콘이어야 합니다.');

for (const cue of [
  'start', 'gather', 'combat', 'craft', 'logging', 'herbal', 'trap', 'farm', 'herd', 'fish', 'mine', 'quarry',
  'archiveSurvey', 'archivePatrol', 'archiveTreat', 'archiveFestival', 'archiveSeasonPlan', 'archiveDrill', 'archiveDebate', 'archiveIrrigation', 'archiveKiln', 'archiveWeave', 'archiveSmelt', 'archiveForge', 'archiveMill', 'archiveMarket', 'archivePreserve', 'archiveRoad', 'archiveTradeRoute', 'archiveSettlement', 'archiveVoyage', 'archiveTune', 'archiveSwitch', 'consume', 'rest', 'research', 'policy', 'camp',
  'project', 'event', 'auto', 'assign', 'diplomacy', 'recruit', 'upgrade', 'equip',
  'survivalFail', 'champion', 'defeat', 'eraAdvance', 'projectComplete', 'actionUnlock', 'civicComplete',
  'complete', 'inspiration', 'discover', 'season', 'growth',
]) {
  assert.match(soundSource, new RegExp(`\\n {2,4}${cue}: \\[`), `${cue} 결과음 프로필이 있어야 합니다.`);
}

for (const icon of [
  'primitive-action-unlock', 'primitive-camp', 'primitive-civic', 'primitive-craft', 'primitive-day', 'primitive-defeat',
  'primitive-diplomacy', 'primitive-discovery', 'primitive-equip', 'primitive-era',
  'primitive-eureka', 'primitive-event', 'primitive-gather', 'primitive-growth',
  'primitive-logging', 'primitive-herbalism', 'primitive-trapping',
  'primitive-farm', 'primitive-herd', 'primitive-fishing', 'primitive-mining', 'primitive-quarry',
  'primitive-survey', 'primitive-patrol', 'primitive-treatment', 'primitive-festival', 'primitive-season-plan', 'primitive-drill', 'primitive-debate', 'primitive-irrigation', 'primitive-kiln', 'primitive-weave', 'primitive-smelt', 'primitive-forge', 'primitive-mill', 'primitive-market', 'primitive-preserve', 'primitive-road', 'primitive-trade-route', 'primitive-settlement', 'primitive-voyage',
  'primitive-hunt', 'primitive-inspiration', 'primitive-job', 'primitive-meal',
  'primitive-perk', 'primitive-project', 'primitive-recruit', 'primitive-region',
  'primitive-research', 'primitive-rest', 'primitive-season', 'primitive-survival-fail',
  'primitive-victory',
]) {
  assert.match(iconSource, new RegExp(`\\n  '${icon}': `), `${icon} 결과 아이콘 매핑이 있어야 합니다.`);
}

for (const icon of [
  'analysis', 'archive', 'complete', 'formation', 'guide', 'inventory',
  'lock', 'logs', 'settings', 'status', 'target',
]) {
  assert.match(iconSource, new RegExp(`\\n  ${icon}: `), `${icon} 문명 아카이브 UI 아이콘 매핑이 있어야 합니다.`);
}

assert.deepEqual(initResearchState().lastUnlockedActions, [], '연구 상태는 마지막 해금 행동 목록을 저장해야 합니다.');
assert.deepEqual(initCivicState().lastUnlockedActions, [], '사회 제도 상태는 마지막 해금 행동 목록을 저장해야 합니다.');
assert.match(engineSource, /lastUnlockText: unlockGroups\.unlockText/, '완료 처리에서 해금 효과 요약을 저장해야 합니다.');
assert.match(engineSource, /lastUnlockedActions: unlockGroups\.actions/, '완료 처리에서 새 행동 이름을 저장해야 합니다.');
assert.match(engineSource, /DEVELOPER_ACTION_IDS = \['gather', 'hunt', 'craft'/, '개발자 도구는 제작 성공률 보정을 포함해야 합니다.');
assert.match(developerSource, /<GameActionIcon action=\{row\.action\}/, '개발자 행동 보정 행은 행동별 아이콘을 표시해야 합니다.');
assert.match(developerSource, /현재 \$\{forecast\.chancePct\}%/, '개발자 행동 보정 행은 현재 예상 성공률을 표시해야 합니다.');
assert.match(developerSource, /data-game-sfx-change="archiveTune"/, '개발자 보정 슬라이더는 전용 조정음을 사용해야 합니다.');
assert.equal([...developerSource.matchAll(/cue="archiveTune"/g)].length, 3, '개발자 환경 프리셋 3종은 전용 조정음을 사용해야 합니다.');
assert.match(developerSource, /data-game-sfx-change="archiveSwitch"/, '개발자 토글은 전용 전환음을 사용해야 합니다.');
assert.match(styleSource, /\.primitive-developer-action/, '개발자 행동 아이콘과 예상 성공률 레이아웃이 필요합니다.');
assert.match(playSource, /const stateRef = useRef\(state\)/, '빠른 연속 행동은 최신 상태 참조를 사용해야 합니다.');
assert.match(playSource, /const replaceState = useCallback/, '불러온 런은 상태와 이정표 기준을 함께 교체해야 합니다.');
assert.match(playSource, /primitiveActionResultPresentation\(previousState, nextState, label/, '모든 행동은 공통 결과 프레젠테이션을 계산해야 합니다.');
assert.match(playSource, /actionFeedback=\{resultPresentation\}/, '모든 기능 탭에 공통 결과 프레젠테이션을 전달해야 합니다.');
assert.match(playSource, /action="new" cue="off"/, '새 런 버튼은 시작음과 클릭음이 겹치지 않아야 합니다.');
assert.match(playSource, /action="auto" cue="off"/, '자동 운영 버튼은 결과음과 클릭음이 겹치지 않아야 합니다.');
assert.match(playSource, /useGameSfx\(\{ theme: 'civilization' \}\)/, '플레이 화면은 문명 전용 효과음 테마를 사용해야 합니다.');
assert.match(audioThemeSource, /\['primitive-archive', 'civilization'\]/, '문명 아카이브 라우트는 문명 전용 효과음 테마에 매핑되어야 합니다.');

for (const source of [actionSource, campSource, growthSource, projectSource, tribeSource, inventorySource]) {
  assert.match(source, /actionFeedback\?\.label/, '행동이 있는 탭은 동적 결과 라벨을 표시해야 합니다.');
  assert.match(source, /actionFeedback\?\.tone/, '행동이 있는 탭은 동적 결과 톤을 표시해야 합니다.');
}
assert.match(actionSource, /action="research" cue="off"/, '연구 버튼은 결과음과 클릭음이 겹치지 않아야 합니다.');
assert.match(actionSource, /기술 해금 운영/, '행동 화면에는 기술 해금 운영 구역이 있어야 합니다.');
const actionResultPosition = actionSource.indexOf('<div className="primitive-action-result">');
const firstTechnologyListPosition = actionSource.indexOf('<details className="primitive-specialized-actions');
assert.ok(actionResultPosition >= 0 && firstTechnologyListPosition > actionResultPosition, '행동 결과는 기술 해금 목록보다 먼저 보여야 합니다.');
const foldableActionPanels = [...actionSource.matchAll(/<details className="primitive-specialized-actions[^"]*"([^>]*)>([\s\S]*?)<\/details>/g)];
assert.equal(foldableActionPanels.length, 2, '기술 해금 생업과 운영은 각각 독립 폴더블 영역이어야 합니다.');
for (const [, attributes, panel] of foldableActionPanels) {
  assert.doesNotMatch(attributes, /\bopen\b/, '기술 목록은 첫 화면을 복잡하게 만들지 않도록 기본 닫힘이어야 합니다.');
  const summary = panel.match(/<summary className="primitive-specialized-actions__header">([\s\S]*?)<\/summary>/)?.[1];
  assert.ok(summary, '폴더블 제목은 마우스와 키보드로 조작할 수 있는 기본 summary 요소여야 합니다.');
  assert.match(summary, /primitive-specialized-actions__meta/, '접힌 상태에서도 해금 현황은 제목에 남아 있어야 합니다.');
  assert.match(summary, /접기 ▴[\s\S]*펼치기 ▾/, '제목에는 현재 상태에 맞는 접기와 펼치기 표시가 있어야 합니다.');
  assert.doesNotMatch(summary, /ActionButton|runSpecialized|runUtility/, '접고 펼치기만으로 게임 행동이 실행되어서는 안 됩니다.');
  assert.match(panel, /<\/summary>\s+<div className="primitive-specialized-actions__content">/, '행동 버튼과 잠금 안내는 접히는 본문 안에 있어야 합니다.');
}
assert.doesNotMatch(actionSource, /<details[^>]*\bname=/, '한 영역을 펼쳐도 다른 영역이 강제로 닫혀서는 안 됩니다.');
assert.match(styleSource, /\.primitive-specialized-actions__header:focus-visible/, '키보드 사용자는 접기 제목의 초점 위치를 볼 수 있어야 합니다.');
assert.match(styleSource, /\.primitive-specialized-actions\[open\] \.primitive-specialized-actions__when-closed/, '펼친 상태에서 펼치기 표시는 숨겨져야 합니다.');
assert.match(styleSource, /\.primitive-specialized-actions:not\(\[open\]\) \.primitive-specialized-actions__when-open/, '접힌 상태에서 접기 표시는 숨겨져야 합니다.');
assert.match(actionSource, /runUtility\(row\.id\)/, '기술 해금 운영 버튼은 실행 핸들러에 연결되어야 합니다.');
assert.match(actionSource, /action=\{row\.icon\}\s+cue="off"/, '기술 해금 운영 버튼은 결과음과 클릭음이 겹치지 않아야 합니다.');
assert.match(actionSource, /\{row\.label\} · \{row\.available/, '특화 생업 버튼의 구분점은 실제 문자로 렌더링되어야 합니다.');
assert.match(campSource, /action="event" cue="off"/, '탐험 사건 버튼은 결과음과 클릭음이 겹치지 않아야 합니다.');
assert.match(projectSource, /action="project"\s+cue="off"/, '프로젝트 작업은 결과음과 클릭음이 겹치지 않아야 합니다.');
assert.match(tribeSource, /data-game-sfx="off"/, '직업 배치 스테퍼는 배치 결과음만 재생해야 합니다.');
assert.match(inventorySource, /action="equip" cue="off"/, '자동 장착은 장비 결과음만 재생해야 합니다.');
assert.match(primitiveSource, /SmallStat\(\{ icon = '', label, value \}\)/, '소형 통계는 의미 아이콘을 지원해야 합니다.');
assert.equal([...campSource.matchAll(/<SmallStat icon=/g)].length >= 14, true, '캠프와 런 리포트에 최소 14개 의미 아이콘이 필요합니다.');
assert.equal([...reportSource.matchAll(/<SmallStat icon=/g)].length >= 11, true, '기록서 요약에 최소 11개 의미 아이콘이 필요합니다.');
assert.match(reportSource, /CHAPTER_ICONS/, '기록서 챕터마다 의미 아이콘을 선택해야 합니다.');
assert.equal([...reportSource.matchAll(/game-save-row game-save-row--icon/g)].length >= 2, true, '인계와 챕터 행에 아이콘 레이아웃이 필요합니다.');

const semanticSources = [
  actionSource,
  campSource,
  growthSource,
  inventorySource,
  partySource,
  projectSource,
  reportSource,
  researchPreviewSource,
  runSource,
  tribeSource,
  turnHorizonSource,
  worldMapSource,
].join('\n');
const semanticPanelTitles = [...semanticSources.matchAll(/<PrimitiveArchivePanelTitle\b/g)].length;
const semanticIconRows = [...semanticSources.matchAll(/<PrimitiveArchiveIconRow\b/g)].length;
assert.equal(semanticPanelTitles, 30, '공공사업 목표와 연간 정산을 포함한 문명 아카이브 패널 제목 30개가 의미 아이콘을 사용해야 합니다.');
assert.equal(semanticIconRows, 6, '문명 아카이브 핵심 정보 행 6개가 의미 아이콘을 사용해야 합니다.');
assert.doesNotMatch(semanticSources, /className="games-panel-title"/, '아이콘 없는 원시 패널 제목을 남기면 안 됩니다.');
assert.doesNotMatch(semanticSources, /className="game-save-row"/, '아이콘 없는 원시 핵심 정보 행을 남기면 안 됩니다.');
assert.match(visualSource, /export function PrimitiveArchivePanelTitle/, '문명 아카이브 공통 패널 제목 컴포넌트가 필요합니다.');
assert.match(visualSource, /export function PrimitiveArchiveIconRow/, '문명 아카이브 공통 정보 행 컴포넌트가 필요합니다.');
assert.match(visualSource, /export function primitiveItemAction/, '인벤토리 항목 종류별 아이콘 선택기가 필요합니다.');
assert.match(styleSource, /\.primitive-archive-panel-title__copy/, '패널 제목 아이콘 레이아웃 스타일이 필요합니다.');
assert.match(styleSource, /\.game-save-row\.primitive-archive-icon-row/, '정보 행 아이콘 레이아웃 스타일이 필요합니다.');
assert.match(styleSource, /\.primitive-archive-icon-row\.is-locked/, '잠긴 발전 후보의 시각 상태가 필요합니다.');

const resultPanels = [actionSource, campSource, growthSource, projectSource, tribeSource, inventorySource]
  .reduce((sum, source) => sum + [...source.matchAll(/<RecentActionResult\b/g)].length, 0);
assert.equal(resultPanels, 7, '행동 화면 전반에 7개 결과 패널이 있어야 합니다.');
assert.match(playSource, /setActionResult\(primitiveRestoredResultText\(nextState\)\)/, '런 복원 핸들러는 대사 로그를 걸러내는 결과 문구 도우미를 사용해야 합니다.');
assert.match(playSource, /primitiveRestoredResultText\(state, '아직 실행한 행동이 없습니다\.'\)/, '화면 결과 fallback도 동일한 결과 문구 도우미를 사용해야 합니다.');

console.log(JSON.stringify({
  actionProfiles: actionRows.length,
  milestoneProfiles: 15,
  resultPanels,
  semanticIconRows,
  semanticPanelTitles,
  semanticStatIcons: 25,
  developerActionRows: 11,
  developerCues: 2,
  latestStateWrapper: true,
  foldableActionPanels: foldableActionPanels.length,
  restoredResultTextCases: 13,
}, null, 2));
