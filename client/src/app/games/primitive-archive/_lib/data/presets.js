export const PERK_DEFS = [
  { id: 'perk_supply_pack', name: '보급 꾸러미', desc: '새 탐험 시작 시 베리 +3, 나무 +2, 돌 +2.', cost: 2, maxLevel: 1 },
  { id: 'perk_craft_cache', name: '제작 재료 꾸러미', desc: '새 탐험 시작 시 레벨마다 섬유, 가죽, 뼈를 1개씩 더 받습니다.', cost: 2, maxLevel: 2 },
  { id: 'perk_rations', name: '건조 식량', desc: '새 탐험 시작 시 레벨마다 구운 고기 1개와 육포 1개를 받습니다.', cost: 1, maxLevel: 3 },
  { id: 'perk_medicine_pouch', name: '약초 주머니', desc: '새 탐험 시작 시 약초 2개, 베리 1개, 약초 달임 1개를 받습니다.', cost: 2, maxLevel: 1 },
  { id: 'perk_extra_ap', name: '추가 행동력', desc: '새 탐험 시작 시 현재 AP와 최대 AP가 각각 1 증가합니다.', cost: 3, maxLevel: 1 },
  { id: 'perk_start_fuel', name: '마른 장작', desc: '새 탐험 시작 시 캠프 연료 +6.', cost: 1, maxLevel: 1 },
];

export const WEATHER = [
  { id: 'clear', name: '맑음', temp: 16, actionMod: 0, cold: 0 },
  { id: 'rain', name: '비', temp: 10, actionMod: -0.06, cold: 4 },
  { id: 'cold-wind', name: '차가운 바람', temp: 4, actionMod: -0.08, cold: 9 },
  { id: 'snow', name: '눈', temp: -3, actionMod: -0.12, cold: 14 },
  { id: 'heat', name: '더위', temp: 28, actionMod: -0.04, cold: 0 },
];

export const DIFFICULTY_PRESETS = {
  veryeasy: {
    key: 'veryeasy',
    label: '매우 쉬움',
    startLabel: '이야기',
    recommendation: '실패 부담 없이 흐름을 익히는 첫 플레이용',
    desc: '행동 성공률을 보정하고 생존 부담을 크게 낮춥니다.',
    ruleSummary: '행동 성공률 +20%p · 최저 90% · AP와 시작 보급이 가장 넉넉합니다.',
    apMax: 6,
    hungerMultiplier: 0.55,
    coldMultiplier: 0.45,
    staminaRecoveryMultiplier: 1.3,
    actionChanceBonus: 0.2,
    actionChanceFloor: 0.9,
    actionChanceCap: 0.99,
    scoreMultiplier: 0.65,
    startInventory: { berry: 8, wood: 4, fiber: 1, meat: 1 },
  },
  easy: {
    key: 'easy',
    label: '쉬움',
    startLabel: '입문',
    recommendation: '첫 플레이와 시스템 확인용',
    desc: 'AP가 많고 추위와 허기 부담이 낮습니다.',
    ruleSummary: '행동 여유가 있고 시작 보급이 넉넉합니다.',
    apMax: 5,
    hungerMultiplier: 0.75,
    coldMultiplier: 0.65,
    staminaRecoveryMultiplier: 1.15,
    scoreMultiplier: 0.85,
    startInventory: { berry: 6, wood: 3 },
  },
  normal: {
    key: 'normal',
    label: '보통',
    startLabel: '표준',
    recommendation: '기본 밸런스 확인용',
    desc: '기본 생존 밸런스입니다.',
    ruleSummary: '보정 없이 문명 아카이브 기본 흐름으로 시작합니다.',
    apMax: 4,
    hungerMultiplier: 1,
    coldMultiplier: 1,
    staminaRecoveryMultiplier: 1,
    scoreMultiplier: 1,
    startInventory: { berry: 4, wood: 2 },
  },
  hard: {
    key: 'hard',
    label: '어려움',
    startLabel: '압박',
    recommendation: '루트 최적화 연습용',
    desc: '허기와 추위가 빠르게 누적됩니다.',
    ruleSummary: '초반 식량이 줄고 생존 압박이 강해집니다.',
    apMax: 4,
    hungerMultiplier: 1.2,
    coldMultiplier: 1.25,
    staminaRecoveryMultiplier: 0.9,
    scoreMultiplier: 1.2,
    startInventory: { berry: -1 },
  },
  nightmare: {
    key: 'nightmare',
    label: '악몽',
    startLabel: '극한',
    recommendation: '숙련자 도전용',
    desc: '원본의 생존 압박을 더 강하게 재현합니다.',
    ruleSummary: 'AP와 보급이 줄고 허기/추위 페널티가 크게 올라갑니다.',
    apMax: 3,
    hungerMultiplier: 1.45,
    coldMultiplier: 1.6,
    staminaRecoveryMultiplier: 0.78,
    scoreMultiplier: 1.45,
    startInventory: { berry: -1, fiber: -1 },
  },
};

export function difficultyRows() {
  return Object.values(DIFFICULTY_PRESETS);
}

export function difficultyKey(value = 'normal') {
  return DIFFICULTY_PRESETS[value] ? value : 'normal';
}

export function difficultyPreset(stateOrKey) {
  const key = typeof stateOrKey === 'string' ? stateOrKey : stateOrKey?.difficulty;
  return DIFFICULTY_PRESETS[difficultyKey(key)];
}
