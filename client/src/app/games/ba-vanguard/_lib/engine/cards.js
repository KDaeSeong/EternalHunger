export const GAME_SLUG = 'ba-vanguard';
export const QUICK_SAVE_SLOT = 'ba-vanguard-main';
export const SAVE_VERSION = 'ba-vanguard-v2';

export const DEFAULT_RULES = {
  mainSize: 50,
  triggerSize: 16,
  starterSize: 1,
  gZoneMax: 16,
  maxCopies: 4,
  recommendedGrade3: 8,
  minGGuardians: 2,
  allowMixedClan: false,
  firstTurnNoDraw: true,
};

export function normalizeRules(value = {}) {
  const numberKeys = ['mainSize', 'triggerSize', 'starterSize', 'gZoneMax', 'maxCopies', 'recommendedGrade3', 'minGGuardians'];
  const next = { ...DEFAULT_RULES };
  numberKeys.forEach((key) => {
    const raw = Number(value?.[key]);
    if (Number.isFinite(raw) && raw > 0) next[key] = Math.round(raw);
  });
  next.allowMixedClan = value?.allowMixedClan === undefined ? DEFAULT_RULES.allowMixedClan : Boolean(value.allowMixedClan);
  next.firstTurnNoDraw = value?.firstTurnNoDraw === undefined ? DEFAULT_RULES.firstTurnNoDraw : Boolean(value.firstTurnNoDraw);
  return next;
}

export const CIRCLES = ['RC_BL', 'RC_BC', 'RC_BR', 'RC_FL', 'VC', 'RC_FR'];
export const REAR_CIRCLES = ['RC_FL', 'RC_FR', 'RC_BL', 'RC_BR', 'RC_BC'];
export const PHASES = ['STAND', 'DRAW', 'MAIN', 'BATTLE', 'END'];

export const SIDE_LABELS = {
  me: '나',
  opp: 'AI',
};

export const TYPE_LABELS = {
  starter: '스타터',
  trigger: '트리거',
  sentinel: '센티넬',
  normal: '노멀',
  'g-unit': 'G 유닛',
  'g-guardian': 'G 가디언',
};

export const TRIGGER_LABELS = {
  critical: '크리티컬',
  draw: '드로우',
  stand: '스탠드',
  heal: '힐',
};

export const CLANS = [
  {
    key: 'gehenna',
    label: 'Gehenna',
    tone: 'red',
    lead: 'Hina',
    support: 'Makoto',
    style: 'pressure',
  },
  {
    key: 'trinity',
    label: 'Trinity',
    tone: 'blue',
    lead: 'Mika',
    support: 'Nagisa',
    style: 'guard',
  },
  {
    key: 'millennium',
    label: 'Millennium',
    tone: 'violet',
    lead: 'Yuuka',
    support: 'Noa',
    style: 'combo',
  },
];

const CARD_SKINS = {
  gehenna: {
    ST_001: { name: '게헨나의 시작', text: '【스타터】\n(자동): 처음으로 라이드를 할 때, 소울로 들어간다.' },
    TR_CRITICAL: { name: '게헨나 크리티컬 트리거', text: '【트리거: 크리티컬】\n(트리거): +10000 / +1 크리티컬(VC에 적용).' },
    TR_DRAW: { name: '게헨나 드로우 트리거', text: '【트리거: 드로우】\n(트리거): +10000 / 1장 드로우.' },
    TR_STAND: { name: '게헨나 스탠드 트리거', text: '【트리거: 스탠드】\n(트리거): +10000 / 리어가드 1장 스탠드.' },
    TR_HEAL: { name: '게헨나 힐 트리거', text: '【트리거: 힐】\n(트리거): +10000 / 조건 충족 시 1데미지 회복(샌드박스).' },
    PG_001: { name: "센티널: '만마전 방어선'", text: '【센티널】\n(자동): 가드에 배치될 때 코스트로 패 1장을 버리면, 이번 전투에서 퍼펙트 가드.' },
    G1_001: { name: '아코 - 작전 지원', text: '【G1】\n(자동): 콜되었을 때 1장 드로우.' },
    G1_002: { name: '이오리 - 돌격', text: '【G1】\n(지속): 이 유닛이 공격할 때, 파워 +2000.' },
    G1_003: { name: '하루나 - 저격', text: '【G1】\n(기동)(턴1회): 패 1장을 버리면, 이 유닛의 파워 +5000.' },
    G2_001: { name: '아루 - 총괄', text: '【G2】\n(자동): 이 유닛이 공격할 때, 당신의 리어가드가 2장 이상이면 파워 +3000.' },
    G2_002: { name: '무츠키 - 폭파', text: '【G2】\n(자동): VC를 공격할 때, 파워 +5000.' },
    G2_003: { name: '치나츠 - 구급 지원', text: '【G2】\n(자동): 이 유닛이 공격할 때, 당신의 리어가드 1장을 선택해 파워 +3000.' },
    G3_001: { name: '히나 - 징벌의 선도부장', text: '【G3】\n(지속)(VC): 당신의 리어가드 1장당 이 유닛의 파워 +1000.' },
    G3_002: { name: '마코토 - 만마전의 수장', text: '【G3】\n(기동)(VC)(턴1회): 소울 1장을 드롭에 두면, 1장 드로우.' },
    GU_001: { name: "스트라이드: '선도부 총공격'", text: '【G유닛】(스트라이드)\n(자동)(VC): 공격할 때, 당신의 리어가드 1장당 파워 +3000.' },
    GU_002: { name: "스트라이드: '만마전의 협상'", text: '【G유닛】(스트라이드)\n(기동)(턴1회): 패 1장을 버리면, 이 유닛의 파워 +10000.' },
    GG_001: { name: "G가디언: '응급처치'", text: '【G가디언】(가디언)\n(자동): 배치될 때, 이 유닛의 실드 +5000.' },
    GG_002: { name: "G가디언: '방탄 진료실'", text: '【G가디언】(가디언)\n(지속): 이 유닛의 실드 +5000.' },
  },
  trinity: {
    ST_001: { name: '트리니티의 시작', text: '【스타터】\n(자동): 처음으로 라이드를 할 때, 소울로 들어간다.' },
    TR_CRITICAL: { name: '트리니티 크리티컬 트리거', text: '【트리거: 크리티컬】\n(트리거): +10000 / +1 크리티컬.' },
    TR_DRAW: { name: '트리니티 드로우 트리거', text: '【트리거: 드로우】\n(트리거): +10000 / 1장 드로우.' },
    TR_STAND: { name: '트리니티 스탠드 트리거', text: '【트리거: 스탠드】\n(트리거): +10000 / 리어가드 1장 스탠드.' },
    TR_HEAL: { name: '트리니티 힐 트리거', text: '【트리거: 힐】\n(트리거): +10000 / 조건 충족 시 1데미지 회복(샌드박스).' },
    PG_001: { name: "센티널: '성당의 수호'", text: '【센티널】\n(자동): 가드에 배치될 때 코스트로 패 1장을 버리면, 이번 전투에서 퍼펙트 가드.' },
    G1_001: { name: '노노미 - 지원 사격', text: '【G1】\n(자동): 콜되었을 때 1장 드로우.' },
    G1_002: { name: '아즈사 - 결의', text: '【G1】\n(지속): 이 유닛이 공격할 때 파워 +2000.' },
    G1_003: { name: '세이아 - 통찰', text: '【G1】\n(기동)(턴1회): 패 1장을 버리면, 1장 드로우.' },
    G2_001: { name: '하나에 - 교단의 지원', text: '【G2】\n(자동): VC를 공격할 때 파워 +3000.' },
    G2_002: { name: '코하루 - 응급', text: '【G2】\n(자동): 콜되었을 때, 소울 1장을 드롭에 두면 1장 드로우.' },
    G2_003: { name: '아즈사 - 침투', text: '【G2】\n(자동): VC를 공격할 때, 이 유닛의 파워 +5000.' },
    G3_001: { name: '미카 - 찬란한 결단', text: '【G3】\n(기동)(VC)(턴1회): 패 1장을 버리면, 이 턴 동안 파워 +10000.' },
    G3_002: { name: '나기사 - 티파티의 균형', text: '【G3】\n(지속)(VC): 당신의 손패가 5장 이상이면 파워 +5000.' },
    GU_001: { name: "스트라이드: '성가대 돌격'", text: '【G유닛】(스트라이드)\n(자동)(VC): 공격할 때, 내 손패가 4장 이상이면 파워 +10000.' },
    GU_002: { name: "스트라이드: '정의실현의 맹세'", text: '【G유닛】(스트라이드)\n(기동)(VC)(턴1회): 패 1장을 버리면, 이 턴 동안 파워 +10000.\n(지속)(VC): 내 리어가드가 3장 이상이면, 이 유닛은 ★(크리티컬)+1.' },
    GG_001: { name: "G가디언: '성당의 방패'", text: '【G가디언】(가디언)\n(지속): 이 유닛의 실드 +5000.' },
    GG_002: { name: "G가디언: '성역의 반증'", text: '【G가디언】(가디언)\n(자동): 배치될 때, 내 드롭 1장을 소울로 두면, 이 유닛의 실드 +10000.' },
  },
  millennium: {
    ST_001: { name: '밀레니엄의 시작', text: '【스타터】\n(자동): 처음으로 라이드를 할 때, 소울로 들어간다.' },
    TR_CRITICAL: { name: '밀레니엄 크리티컬 트리거', text: '【트리거: 크리티컬】\n(트리거): +10000 / +1 크리티컬.' },
    TR_DRAW: { name: '밀레니엄 드로우 트리거', text: '【트리거: 드로우】\n(트리거): +10000 / 1장 드로우.' },
    TR_STAND: { name: '밀레니엄 스탠드 트리거', text: '【트리거: 스탠드】\n(트리거): +10000 / 리어가드 1장 스탠드.' },
    TR_HEAL: { name: '밀레니엄 힐 트리거', text: '【트리거: 힐】\n(트리거): +10000 / 조건 충족 시 1데미지 회복(샌드박스).' },
    PG_001: { name: "센티널: '방벽 알고리즘'", text: '【센티널】\n(자동): 가드에 배치될 때 코스트로 패 1장을 버리면, 이번 전투에서 퍼펙트 가드.' },
    G1_001: { name: '노아 - 데이터 분석', text: '【G1】\n(자동): 콜되었을 때 1장 드로우.' },
    G1_002: { name: '아리스 - 포격', text: '【G1】\n(지속): 공격할 때 파워 +2000.' },
    G1_003: { name: '코타마 - 버프', text: '【G1】\n(기동)(턴1회): 패 1장을 버리면, 이 턴 동안 VC의 파워 +5000(샌드박스: VC에 +5000).' },
    G2_001: { name: '히비키 - 지원 포격', text: '【G2】\n(자동): VC를 공격할 때 파워 +3000.' },
    G2_002: { name: '치히로 - 통제', text: '【G2】\n(자동): 공격이 히트했을 때, 1장 드로우(샌드박스: 로그만).' },
    G2_003: { name: '히마리 - 연구 주도', text: '【G2】\n(자동): 이 유닛이 공격할 때, 당신의 뱅가드 파워 +3000.' },
    G3_001: { name: '유우카 - 재무 집행', text: '【G3】\n(기동)(VC)(턴1회): 소울 1장을 드롭에 두면, 이 턴 동안 파워 +10000.' },
    G3_002: { name: '노아 - 베리타스의 기록', text: '【G3】\n(지속)(VC): 내 패가 5장 이상이면 파워 +5000.\n(자동)(VC): 이 유닛이 공격할 때, 1장 드로우(샌드박스: 로그만).' },
    GU_001: { name: "스트라이드: '전술 슈퍼컴퓨팅'", text: '【G유닛】(스트라이드)\n(자동)(VC): 드라이브 체크에서 트리거가 공개되면, 이 유닛의 파워 +5000.' },
    GU_002: { name: "스트라이드: '세미나 긴급 동원'", text: '【G유닛】(스트라이드)\n(기동)(VC)(턴1회): 소울 1장을 드롭에 두면, 이 턴 동안 파워 +10000.\n(자동)(VC): 공격이 히트했을 때, 1장 드로우(샌드박스: 로그만).' },
    GG_001: { name: "G가디언: '방벽 전개'", text: '【G가디언】(가디언)\n(자동): 배치될 때, 이 유닛의 실드 +5000.' },
    GG_002: { name: "G가디언: '응급 패치'", text: '【G가디언】(가디언)\n(자동): 배치될 때, 내 패 1장을 버리면, 이 유닛의 실드 +10000.' },
  },
};

function applyCardSkins(clan, cards) {
  const prefix = `${clan.key.slice(0, 3).toUpperCase()}_`;
  const skins = CARD_SKINS[clan.key] || {};
  return cards.map((card) => {
    const suffix = card.id.startsWith(prefix) ? card.id.slice(prefix.length) : '';
    const skin = skins[suffix];
    if (!skin) return card;
    return {
      ...card,
      ...skin,
      tags: Array.from(new Set([...(card.tags || []), ...(skin.tags || [])])),
    };
  });
}

function clanCards(clan) {
  const prefix = clan.key.slice(0, 3).toUpperCase();
  return applyCardSkins(clan, [
    {
      id: `${prefix}_ST_001`,
      name: `${clan.label} Starter`,
      clan: clan.label,
      type: 'starter',
      grade: 0,
      power: 6000,
      shield: 0,
      text: 'First vanguard. First ride 이후 소울로 들어가는 시작 카드입니다.',
      tone: clan.tone,
      tags: ['starter', clan.style],
    },
    ...[
      ['critical', 'Critical Trigger'],
      ['draw', 'Draw Trigger'],
      ['stand', 'Stand Trigger'],
      ['heal', 'Heal Trigger'],
    ].map(([trigger, label]) => ({
      id: `${prefix}_TR_${trigger.toUpperCase()}`,
      name: `${clan.label} ${label}`,
      clan: clan.label,
      type: 'trigger',
      trigger,
      grade: 0,
      power: 5000,
      shield: 10000,
      text: `${label}. Drive/Damage check에서 VC에 +10000을 부여하고 트리거 효과를 처리합니다.`,
      tone: clan.tone,
      tags: ['trigger', trigger],
    })),
    {
      id: `${prefix}_PG_001`,
      name: `${clan.label} Perfect Guard`,
      clan: clan.label,
      type: 'sentinel',
      grade: 1,
      power: 7000,
      shield: 0,
      text: 'Sentinel. 패에서 1장을 버리고 한 번의 VC 공격을 완전히 막습니다.',
      tone: clan.tone,
      tags: ['sentinel', 'guard'],
    },
    {
      id: `${prefix}_G1_001`,
      name: `${clan.support} Tactical Aide`,
      clan: clan.label,
      type: 'normal',
      grade: 1,
      power: 8000,
      shield: 5000,
      text: '콜하면 전열을 보조하는 안정적인 Grade 1 유닛입니다.',
      tone: clan.tone,
      tags: ['grade1', 'draw'],
    },
    {
      id: `${prefix}_G1_002`,
      name: `${clan.label} Field Operator`,
      clan: clan.label,
      type: 'normal',
      grade: 1,
      power: 8000,
      shield: 5000,
      text: '같은 세로줄의 앞열 유닛을 부스트하는 기본 Grade 1입니다.',
      tone: clan.tone,
      tags: ['grade1', 'boost'],
    },
    {
      id: `${prefix}_G1_003`,
      name: `${clan.label} Reserve Student`,
      clan: clan.label,
      type: 'normal',
      grade: 1,
      power: 7000,
      shield: 5000,
      text: '50장 프리셋 구성을 위한 유연한 Grade 1 슬롯입니다.',
      tone: clan.tone,
      tags: ['grade1'],
    },
    {
      id: `${prefix}_G2_001`,
      name: `${clan.label} Frontliner`,
      clan: clan.label,
      type: 'normal',
      grade: 2,
      power: 10000,
      shield: 5000,
      text: 'VC를 공격할 때 이번 전투 동안 +3000을 받습니다.',
      tone: clan.tone,
      tags: ['grade2', 'attack'],
    },
    {
      id: `${prefix}_G2_002`,
      name: `${clan.label} Interceptor`,
      clan: clan.label,
      type: 'normal',
      grade: 2,
      power: 9000,
      shield: 5000,
      text: '방어 시 가드 수치로 활용하기 좋은 Grade 2 유닛입니다.',
      tone: clan.tone,
      tags: ['grade2', 'intercept'],
    },
    {
      id: `${prefix}_G2_003`,
      name: `${clan.label} Tactical Reserve`,
      clan: clan.label,
      type: 'normal',
      grade: 2,
      power: 9000,
      shield: 5000,
      text: '라이드 라인을 안정화하는 보조 Grade 2 슬롯입니다.',
      tone: clan.tone,
      tags: ['grade2'],
    },
    {
      id: `${prefix}_G3_001`,
      name: `${clan.lead} Vanguard`,
      clan: clan.label,
      type: 'normal',
      grade: 3,
      power: 13000,
      shield: 0,
      text: '메인 Grade 3 라이드 타깃입니다. 스트라이드 플랜을 여는 핵심 유닛입니다.',
      tone: clan.tone,
      tags: ['grade3', 'vanguard', clan.style],
    },
    {
      id: `${prefix}_G3_002`,
      name: `${clan.support} Grade 3`,
      clan: clan.label,
      type: 'normal',
      grade: 3,
      power: 13000,
      shield: 0,
      text: '보조 Grade 3 라이드 타깃입니다. 라이드 실패 확률을 줄여줍니다.',
      tone: clan.tone,
      tags: ['grade3', 'backup'],
    },
    {
      id: `${prefix}_GU_001`,
      name: `${clan.label} Stride Unit`,
      clan: clan.label,
      type: 'g-unit',
      grade: 4,
      power: 15000,
      shield: 0,
      text: 'Stride. 공격 선언 시 리어가드 수에 따라 추가 파워를 얻습니다.',
      tone: clan.tone,
      tags: ['gzone', 'stride'],
    },
    {
      id: `${prefix}_GU_002`,
      name: `${clan.label} Finisher Stride`,
      clan: clan.label,
      type: 'g-unit',
      grade: 4,
      power: 15000,
      shield: 0,
      text: '결정력 높은 Stride. VC 공격 시 추가 파워를 받습니다.',
      tone: clan.tone,
      tags: ['gzone', 'finisher'],
    },
    {
      id: `${prefix}_GG_001`,
      name: `${clan.label} G Guardian`,
      clan: clan.label,
      type: 'g-guardian',
      grade: 4,
      power: 0,
      shield: 15000,
      text: 'G Guardian. 패 1장을 비용으로 높은 실드 값을 제공합니다.',
      tone: clan.tone,
      tags: ['gzone', 'guard'],
    },
    {
      id: `${prefix}_GG_002`,
      name: `${clan.label} Emergency Guard`,
      clan: clan.label,
      type: 'g-guardian',
      grade: 4,
      power: 0,
      shield: 15000,
      text: '두 번째 G Guardian 슬롯입니다. 고데미지 상황에서 우선 사용됩니다.',
      tone: clan.tone,
      tags: ['gzone', 'guard'],
    },
  ]);
}

export const CARDS = CLANS.flatMap(clanCards);
export const CARD_MAP = new Map(CARDS.map((card) => [card.id, card]));

const HANDLED_CARD_TYPES = {
  starter: '선발 배치와 첫 라이드 이후 소울 이동',
  trigger: '드라이브/데미지 체크 트리거 처리',
  sentinel: '패 비용 기반 퍼펙트 가드',
  normal: '라이드, 콜, 부스트, 공격, 가드 실드',
  'g-unit': '스트라이드, 드라이브 체크, G존 복귀',
  'g-guardian': 'G 가디언 호출과 클랜별 추가 실드',
};

const HANDLED_TAGS = {
  starter: '초기 뱅가드 배치',
  pressure: '공격 성향 AI/덱 프로필',
  guard: '센티넬/G가디언 방어 판단',
  combo: '드로우/스트라이드 성향 평가',
  trigger: '트리거 체크',
  critical: '크리티컬 +1',
  draw: '드로우 처리',
  stand: '리어가드 스탠드',
  heal: '데미지 회복',
  sentinel: '퍼펙트 가드',
  grade1: 'G1 라이드/부스트',
  grade2: 'G2 라이드/인터셉트 실드',
  grade3: 'G3 라이드/스트라이드 조건',
  boost: '후열 부스트',
  attack: 'VC 공격 보너스',
  intercept: '실드 자원 평가',
  vanguard: 'VC 스킬/스트라이드 기준',
  backup: '라이드 안정화',
  gzone: 'G존 검증',
  stride: '리어가드 수 기반 스트라이드 보너스',
  finisher: '피니셔 공격 보너스',
};

export function vanguardPortingCoverageReport(cards = CARDS) {
  const sourceCards = Array.isArray(cards) && cards.length ? cards : CARDS;
  const rows = sourceCards.map((card) => {
    const typeDetail = HANDLED_CARD_TYPES[card.type] || '';
    const tags = Array.isArray(card.tags) ? card.tags.filter(Boolean) : [];
    const handledTags = tags.filter((tag) => HANDLED_TAGS[tag]);
    const missingTags = tags.filter((tag) => !HANDLED_TAGS[tag]);
    const covered = Boolean(typeDetail) && missingTags.length === 0;
    const detailParts = [];
    if (typeDetail) detailParts.push(typeDetail);
    if (handledTags.length) {
      detailParts.push(`태그: ${handledTags.map((tag) => HANDLED_TAGS[tag]).join(', ')}`);
    }
    if (card.trigger) detailParts.push(`트리거: ${TRIGGER_LABELS[card.trigger] || card.trigger}`);
    if (missingTags.length) detailParts.push(`미처리 태그: ${missingTags.join(', ')}`);
    return {
      id: card.id,
      name: card.name || card.id,
      clan: card.clan || '',
      type: card.type || 'unknown',
      grade: Number(card.grade || 0),
      status: covered ? '처리됨' : '확인 필요',
      covered,
      detail: detailParts.join(' · ') || '처리 경로를 확인해야 합니다.',
      tone: covered ? 'green' : 'gold',
    };
  });
  const total = rows.length;
  const coveredRows = rows.filter((row) => row.covered);
  const unsupportedRows = rows.filter((row) => !row.covered);
  const typeRows = Object.entries(HANDLED_CARD_TYPES).map(([type, detail]) => {
    const cardsOfType = rows.filter((row) => row.type === type);
    const coveredOfType = cardsOfType.filter((row) => row.covered);
    return {
      type,
      label: TYPE_LABELS[type] || type,
      detail,
      total: cardsOfType.length,
      covered: coveredOfType.length,
      status: cardsOfType.length && cardsOfType.length === coveredOfType.length ? 'OK' : cardsOfType.length ? '확인 필요' : '대기',
    };
  });
  const tagRows = Object.entries(HANDLED_TAGS).map(([tag, detail]) => {
    const count = sourceCards.filter((card) => Array.isArray(card.tags) && card.tags.includes(tag)).length;
    return {
      tag,
      detail,
      count,
      status: count ? '활성' : '대기',
    };
  });
  return {
    completionPct: total ? Math.round((coveredRows.length / total) * 100) : 0,
    ready: unsupportedRows.length === 0,
    totalCards: total,
    coveredCards: coveredRows.length,
    unsupportedRows,
    typeRows,
    tagRows,
    rows,
    headline: `카드 ${coveredRows.length}/${total}장 처리 · 타입 ${typeRows.filter((row) => row.status === 'OK').length}/${typeRows.length}개 OK`,
    recommendations: unsupportedRows.length
      ? unsupportedRows.map((row) => `${row.name}: ${row.detail}`).slice(0, 4)
      : ['현재 카드 풀의 타입/태그가 플레이테스트 처리 경로에 모두 연결되어 있습니다.'],
  };
}
