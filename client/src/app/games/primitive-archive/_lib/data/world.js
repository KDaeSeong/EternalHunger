export const ZONES = [
  { id: 'forest', name: '숲', gather: [['wood', 2], ['fiber', 1], ['berry', 1], ['resin', 1, 0.35]], hunt: [['hide', 1], ['meat', 1], ['sinew', 1, 0.22]], note: '나무와 섬유가 안정적으로 나오고, 수지를 찾을 수 있습니다.' },
  { id: 'river', name: '강가', gather: [['stone', 2], ['clay', 1], ['herb', 1], ['resin', 1, 0.18]], hunt: [['meat', 1], ['bone', 1], ['tooth', 1, 0.16]], note: '돌과 약초를 모으기 좋고, 작은 사냥감의 이빨을 얻을 수 있습니다.' },
  { id: 'cave', name: '동굴', gather: [['stone', 2], ['flint', 1], ['obsidian_shard', 1, 0.22]], hunt: [['bone', 2], ['hide', 1], ['tooth', 1, 0.24], ['mutant_gland', 1, 0.08]], note: '부싯돌과 뼈가 잘 나오지만 위험합니다. 드물게 흑요석과 변이체 부산물이 나옵니다.' },
  { id: 'plains', name: '초원', gather: [['fiber', 2], ['berry', 1], ['herb', 1, 0.25]], hunt: [['meat', 2], ['hide', 1], ['sinew', 1, 0.28], ['dino_hide', 1, 0.14], ['dino_bone', 1, 0.12], ['rune_shard', 1, 0.05]], note: '식량과 대형 사냥감 기회가 있습니다. 희귀한 공룡 소재도 노릴 수 있습니다.' },
];

export const SEASONS = [
  { id: 'spring', name: '봄', length: 6, note: '비와 새싹이 늘어 채집이 유리합니다.', gatherMod: 0.03, huntMod: 0 },
  { id: 'summer', name: '여름', length: 6, note: '긴 낮 덕분에 사냥이 쉬워지지만 더위가 찾아옵니다.', gatherMod: 0, huntMod: 0.03 },
  { id: 'autumn', name: '가을', length: 6, note: '수확량이 늘어 겨울 비축에 가장 중요한 시기입니다.', gatherMod: 0.02, huntMod: 0.01 },
  { id: 'winter', name: '겨울', length: 6, note: '채집과 사냥이 어려워지고 추위 대비가 필요합니다.', gatherMod: -0.05, huntMod: -0.04 },
];

export const WORLD_REGIONS = [
  {
    id: 'camp-heart', name: '부족 중심지', zoneId: 'forest', x: 500, y: 320, neighbors: ['whisper-woods', 'river-ford', 'sun-meadow'],
    revealedAtStart: true, safe: true, danger: 0, yieldBonus: 0, landmark: '모닥불과 첫 대피소', yieldHint: '행동 거점', discoveryReward: [],
  },
  {
    id: 'whisper-woods', name: '속삭임 숲', zoneId: 'forest', x: 310, y: 245, neighbors: ['camp-heart', 'old-grove', 'echo-cave', 'sun-meadow'],
    revealedAtStart: true, danger: 1, yieldBonus: 0.04, landmark: '수지 맺힌 고목', yieldHint: '나무·섬유·수지', discoveryReward: [['wood', 2], ['fiber', 1]],
  },
  {
    id: 'river-ford', name: '얕은 여울', zoneId: 'river', x: 690, y: 245, neighbors: ['camp-heart', 'clay-bank', 'red-cliffs', 'sun-meadow'],
    revealedAtStart: true, danger: 1, yieldBonus: 0.04, landmark: '건널 수 있는 물길', yieldHint: '돌·점토·약초', discoveryReward: [['stone', 2], ['herb', 1]],
  },
  {
    id: 'sun-meadow', name: '햇살 초원', zoneId: 'plains', x: 500, y: 455, neighbors: ['camp-heart', 'whisper-woods', 'river-ford', 'bone-field', 'wind-plains'],
    danger: 2, yieldBonus: 0.06, landmark: '대형 짐승의 이동로', yieldHint: '베리·고기·가죽', discoveryReward: [['berry', 2], ['meat', 1]],
  },
  {
    id: 'old-grove', name: '태고의 숲', zoneId: 'forest', x: 170, y: 115, neighbors: ['whisper-woods', 'north-ridge'],
    danger: 2, yieldBonus: 0.08, rareBonus: 0.04, landmark: '거대한 연륜목', yieldHint: '나무·수지·희귀 흔적', discoveryReward: [['resin', 1], ['wood', 2]],
  },
  {
    id: 'echo-cave', name: '메아리 동굴', zoneId: 'cave', x: 135, y: 390, neighbors: ['whisper-woods', 'obsidian-hollow', 'bone-field'],
    danger: 3, yieldBonus: 0.08, rareBonus: 0.06, landmark: '벽면의 오래된 긁힌 자국', yieldHint: '부싯돌·뼈·흑요석', discoveryReward: [['flint', 1], ['bone', 1]],
  },
  {
    id: 'clay-bank', name: '붉은 점토톱', zoneId: 'river', x: 835, y: 115, neighbors: ['river-ford', 'north-ridge', 'marsh-delta'],
    danger: 2, yieldBonus: 0.07, landmark: '붉은 점토층', yieldHint: '점토·돌·약초', discoveryReward: [['clay', 2], ['stone', 1]],
  },
  {
    id: 'red-cliffs', name: '붉은 절벽', zoneId: 'cave', x: 865, y: 390, neighbors: ['river-ford', 'marsh-delta', 'wind-plains'],
    danger: 4, yieldBonus: 0.1, rareBonus: 0.08, landmark: '노출된 검은 암맥', yieldHint: '돌·흑요석·변이 소재', discoveryReward: [['obsidian_shard', 1], ['stone', 2]],
  },
  {
    id: 'bone-field', name: '뼈의 들판', zoneId: 'plains', x: 305, y: 555, neighbors: ['sun-meadow', 'echo-cave', 'obsidian-hollow'],
    danger: 3, yieldBonus: 0.08, rareBonus: 0.04, landmark: '거대 생물의 골격', yieldHint: '뼈·가죽·공룡 소재', discoveryReward: [['bone', 2], ['hide', 1]],
  },
  {
    id: 'wind-plains', name: '바람 초원', zoneId: 'plains', x: 695, y: 555, neighbors: ['sun-meadow', 'red-cliffs', 'marsh-delta'],
    danger: 3, yieldBonus: 0.09, rareBonus: 0.05, landmark: '끝없이 이어진 짐승길', yieldHint: '고기·가죽·룬 파편', discoveryReward: [['meat', 2], ['sinew', 1]],
  },
  {
    id: 'obsidian-hollow', name: '흑요석 함몰지', zoneId: 'cave', x: 95, y: 585, neighbors: ['echo-cave', 'bone-field'],
    danger: 5, yieldBonus: 0.12, rareBonus: 0.12, landmark: '검은 유리질 지층', yieldHint: '흑요석·희귀 광물', discoveryReward: [['obsidian_shard', 2]],
  },
  {
    id: 'marsh-delta', name: '안개 삼각주', zoneId: 'river', x: 905, y: 585, neighbors: ['clay-bank', 'red-cliffs', 'wind-plains'],
    danger: 4, yieldBonus: 0.11, rareBonus: 0.07, landmark: '안개 속 석조 기둥', yieldHint: '약초·점토·룬 파편', discoveryReward: [['herb', 2], ['clay', 1]],
  },
  {
    id: 'north-ridge', name: '북쪽 하늘마루', zoneId: 'cave', x: 500, y: 70, neighbors: ['old-grove', 'clay-bank'],
    danger: 5, yieldBonus: 0.12, rareBonus: 0.1, landmark: '별을 관측하기 좋은 석대', yieldHint: '돌·흑요석·천문 단서', discoveryReward: [['rune_shard', 1], ['stone', 2]],
  },
];

export const IRRIGATION_PROJECT_ID = 'irrigation-ditch';
export const STONE_MONUMENT_PROJECT_ID = 'stone-monument';

export const TRIBE_PROJECTS = [
  {
    id: 'drying-rack', name: '공동 건조대', era: 'PRIMITIVE', prereqs: ['GATHERING'], work: 5,
    cost: { wood: 3, fiber: 2 }, effectId: 'FOOD_RESERVE', reward: { jerky: 1 },
    description: '식량을 말리고 분배하는 공동 시설입니다.', effectText: '식량 회복 +2 · 완성 시 육포 1개',
  },
  {
    id: 'trail-markers', name: '탐사 표식망', era: 'NEOLITHIC', prereqs: ['CARTOGRAPHY'], work: 6,
    cost: { wood: 3, fiber: 3, resin: 1 }, effectId: 'DISCOVERY_NETWORK', reward: { fiber: 2 },
    description: '나무 표식과 매듭으로 탐사 경로를 연결합니다.', effectText: '새 지역 발견 확률 증가',
  },
  {
    id: IRRIGATION_PROJECT_ID, name: '공동 관개수로', era: 'ANCIENT', prereqs: ['AGRICULTURE'], work: 8,
    cost: { wood: 4, stone: 4, clay: 2 }, effectId: 'PROJECT_GATHER_UP', reward: { berry: 3, herb: 2 },
    description: '물길을 정리해 계절과 무관하게 식물 자원을 확보합니다.', effectText: '채집 성공률·추가 수확 증가',
  },
  {
    id: 'council-fire', name: '부족 회의 화덕', era: 'ANCIENT', prereqs: ['ORAL_RECORDS'], work: 7,
    cost: { wood: 4, stone: 2, resin: 1 }, effectId: 'PROJECT_RESEARCH_UP', reward: { clay: 2 },
    description: '하루의 경험을 모아 다음 세대에 전하는 회의 장소입니다.', effectText: '턴·일일 자동 연구 +1RP · 문화 +1CP',
  },
  {
    id: 'palisade', name: '목책 방어선', era: 'ANCIENT', prereqs: ['EARLY_CONSTRUCTION'], work: 9,
    cost: { wood: 7, stone: 3, hide: 2 }, effectId: 'PROJECT_DEFENSE_UP', reward: { hide: 1 },
    description: '짐승과 악천후로부터 정착지를 지키는 방어선입니다.', effectText: '사냥 실패·날씨 피해 감소',
  },
  {
    id: STONE_MONUMENT_PROJECT_ID, name: '부족 석조 기념물', era: 'CLASSICAL', prereqs: ['CLASSICAL_PHILOSOPHY'], work: 12,
    cost: { stone: 10, clay: 5, rune_shard: 1 }, effectId: 'PROJECT_ARCHIVE_SCORE', reward: { rune_shard: 1 },
    description: '부족의 역사와 지식을 돌에 새기는 장기 사업입니다.', effectText: '기록 점수 +400',
  },
  {
    id: 'early-modern-trade-route', name: '근세 교역로', era: 'EARLY_MODERN', annualOnly: true,
    prereqs: ['OCEANIC_CARTOGRAPHY'], work: 12,
    cost: { wood: 8, fiber: 4, hide: 2 }, effectId: 'ANNUAL_TRADE_ROUTE', reward: {},
    description: '접촉한 이웃과 매년 실제 물자를 교환하는 교역로를 정비합니다.',
    effectText: '연간 교역로 1개 개설 · 건설대 또는 기록대 일손 1명 전용',
  },
];

export const TRIBE_JOBS = [
  {
    id: 'forager', name: '채집대', action: 'gather',
    description: '캠프 주변에서 목재, 섬유, 식량을 꾸준히 확보합니다.',
    outputText: '나무 중심 · 섬유와 베리 보조',
  },
  {
    id: 'hunter', name: '수렵대', action: 'combat',
    description: '짐승의 흔적을 추적해 고기와 가죽을 조달합니다.',
    outputText: '고기 중심 · 가죽 주기 생산',
  },
  {
    id: 'logger', name: '벌목대', action: 'primitive-logging', techId: 'STONE_TOOLS',
    description: '석기 도구로 굵은 나무를 베어 목재와 수지를 안정적으로 확보합니다.',
    outputText: '나무 중심 · 수지와 섬유 보조',
  },
  {
    id: 'herbalist', name: '약초대', action: 'primitive-herbalism', techId: 'HERBALISM',
    description: '약초 군락을 식별해 약초와 베리, 수지를 채집합니다.',
    outputText: '약초 중심 · 베리와 수지 보조',
  },
  {
    id: 'trapper', name: '덫사냥대', action: 'primitive-trapping', techId: 'TRAPPING',
    description: '숲과 평원에 덫을 놓아 고기와 가죽, 힘줄을 조달합니다.',
    outputText: '고기 중심 · 가죽과 힘줄 보조',
  },
  {
    id: 'farmer', name: '농경대', action: 'primitive-farm', techId: 'AGRICULTURE',
    description: '정착지 경작지를 돌보며 곡물과 약초를 안정적으로 생산합니다.',
    outputText: '곡물 중심 · 약초 주기 생산',
  },
  {
    id: 'herder', name: '목축대', action: 'primitive-herd', techId: 'ANIMAL_HUSBANDRY',
    description: '가축을 돌보며 우유와 고기, 가죽을 지속적으로 확보합니다.',
    outputText: '우유 중심 · 고기와 가죽 보조',
  },
  {
    id: 'fisher', name: '어로대', action: 'primitive-fishing', techId: 'FISHING',
    description: '강과 얕은 여울에서 물고기를 잡아 식량원을 다변화합니다.',
    outputText: '물고기 중심 · 뼈 주기 생산',
  },
  {
    id: 'miner', name: '채광대', action: 'primitive-mining', techId: 'MINING',
    description: '암반과 광맥을 캐서 돌, 부싯돌, 흑요석을 조달합니다.',
    outputText: '돌 중심 · 희귀 광물 보조',
  },
  {
    id: 'quarryman', name: '채석대', action: 'primitive-quarry', techId: 'EARLY_CONSTRUCTION',
    description: '노천 암반을 정리해 대량의 돌과 점토, 부싯돌을 공급합니다.',
    outputText: '돌 중심 · 점토와 부싯돌 보조',
  },
  {
    id: 'builder', name: '건설대', action: 'project',
    description: '선택한 공동 프로젝트에 매일 작업량을 투입합니다.',
    outputText: '1명당 프로젝트 작업 +1',
  },
  {
    id: 'scholar', name: '기록대', action: 'research',
    description: '현재 목표 기술에 매일 연구 포인트를 투입합니다.',
    outputText: '1명당 목표 기술 +1RP',
  },
  {
    id: 'artisan', name: '가공대', action: 'primitive-kiln', techId: 'SETTLEMENT',
    description: '수동 배치한 일손으로 선택한 가공 계획에 따라 실제 재료를 가공합니다.',
    outputText: '1명당 최대 1회 가공 · 실제 재료 소비',
  },
];

export const RIVAL_TRIBES = [
  {
    id: 'ember-grove', name: '잿불숲 부족', homeRegionId: 'old-grove',
    temperament: '전통 중시', specialty: '나무와 수지', startRelation: 8,
    tradeCost: { stone: 2 }, tradeReward: { wood: 3, resin: 1 },
    giftCost: { berry: 2, meat: 1 }, exchangeCost: { clay: 1 }, exchangePoints: 4,
    raidReward: { wood: 4, resin: 2 },
    greeting: '오래된 숲의 불씨를 지키는 이들이 교역 표식을 남겼습니다.',
  },
  {
    id: 'river-clay', name: '붉은강 부족', homeRegionId: 'clay-bank',
    temperament: '실리 추구', specialty: '점토와 석재', startRelation: 2,
    tradeCost: { wood: 2, fiber: 1 }, tradeReward: { clay: 3, stone: 2 },
    giftCost: { cooked_meat: 1, berry: 1 }, exchangeCost: { resin: 1 }, exchangePoints: 5,
    raidReward: { clay: 4, stone: 3 },
    greeting: '강변의 토기 제작자들이 물길 건너편에서 거래 조건을 제시했습니다.',
  },
  {
    id: 'sky-ridge', name: '하늘마루 부족', homeRegionId: 'north-ridge',
    temperament: '신중한 탐구', specialty: '흑요석과 천문 지식', startRelation: -4,
    tradeCost: { hide: 2, resin: 1 }, tradeReward: { obsidian_shard: 2, rune_shard: 1 },
    giftCost: { herb: 2, jerky: 1 }, exchangeCost: { rune_shard: 1 }, exchangePoints: 7,
    raidReward: { obsidian_shard: 3, rune_shard: 1 },
    greeting: '별을 읽는 이들이 능선 위에서 이쪽의 의도를 살피고 있습니다.',
  },
];

export const TRIBE_FOOD_VALUES = [
  ['berry', 1],
  ['meat', 1],
  ['grain', 1],
  ['milled_grain', 2],
  ['fish', 1],
  ['milk', 1],
  ['jerky', 2],
  ['cooked_meat', 2],
  ['packed_ration', 3],
];

export function tribeFoodStock(inventory = {}) {
  return TRIBE_FOOD_VALUES.reduce(
    (sum, [itemId, value]) => sum + Number(inventory[itemId] || 0) * value,
    0,
  );
}

export function consumeTribeFood(inventory, need) {
  let remaining = Math.max(0, Number(need || 0));
  let provided = 0;
  const spent = {};
  const next = { ...inventory };
  TRIBE_FOOD_VALUES.forEach(([itemId, value]) => {
    while (remaining > 0 && Number(next[itemId] || 0) > 0) {
      next[itemId] = Number(next[itemId] || 0) - 1;
      spent[itemId] = Number(spent[itemId] || 0) + 1;
      provided += value;
      remaining -= value;
    }
  });
  return { inventory: next, provided, shortage: Math.max(0, remaining), spent };
}
