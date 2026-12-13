import { TECH_TREE, TECHNOLOGY_TREE, CIVIC_TREE, RECIPES, normalizeResearch, normalizeCivics } from './primitiveArchiveData.js';
import { itemName } from './primitiveArchiveText.js';

export function getTech(techId) {
  return TECH_TREE.find((tech) => tech.id === techId) || null;
}

export function getTechnology(techId) {
  return TECHNOLOGY_TREE.find((tech) => tech.id === techId) || null;
}

export function getCivic(civicId) {
  return CIVIC_TREE.find((civic) => civic.id === civicId) || null;
}

export function prereqsMet(research, tech) {
  return (tech?.prereqs || []).every((techId) => research.completed?.[techId]);
}

export function missingPrereqNames(research, tech) {
  return (tech?.prereqs || [])
    .filter((techId) => !research.completed?.[techId])
    .map((techId) => getTech(techId)?.name || techId);
}

const RESEARCH_CAMP_LABELS = {
  fire: '모닥불',
  shelter: '대피소',
  workbench: '작업대',
  archive_room: '기록실',
  scribe_desk: '필사대',
  library_shelf: '서가',
};

const RESEARCH_ACTION_LABELS = {
  gather: '채집',
  hunt: '사냥',
  craft: '제작',
  camp: '캠프',
  rest: '휴식',
  eat: '식사',
  research: '연구',
  logging: '벌목',
  herbal: '약초 채집',
  trap: '덫 사냥',
  farm: '농업',
  herd: '목축',
  fish: '어로',
  mine: '채광',
  quarry: '채석',
  survey: '지도 답사',
  patrol: '순찰',
  treatment: '치료',
  festival: '축제',
  season_plan: '계절 대비',
  drill: '훈련 태세',
  debate: '학술 토론',
  irrigation: '관개 정비',
  kiln: '가마 굽기',
  weave: '방직',
  smelt: '제련',
  forge: '단조',
  mill: '제분',
  market: '시장 거래',
  preserve: '식량 보존',
  road: '도로 정비',
  trade_route: '교역로 개설',
  settlement: '정착지 확장',
  voyage: '항해 답사',
};

function recipeName(recipeId) {
  return RECIPES.find((recipe) => recipe.id === recipeId)?.name || recipeId;
}

function passiveLabel(passiveId) {
  const labels = {
    GATHER_SUCCESS_UP: '채집 성공률',
    HUNT_SUCCESS_UP: '사냥 성공률',
    CRAFT_SUCCESS_UP: '제작 성공률',
    COOKING_RECOVERY_UP: '요리 회복',
    REST_HEAL_UP: '휴식 회복',
    RESEARCH_NOTE_UP: '일일 연구',
    HUNT_RISK_DOWN: '사냥 위험 감소',
    BOW_HUNT_UP: '활 사냥 보정',
    CAMP_SCORE_UP: '캠프 점수',
    PARTY_CAP_UP: '파티 정원',
    RESEARCH_POINT_BONUS: '연구 보너스',
    ARCHIVE_LOG_UP: '로그 저장량',
    BOOK_SYSTEM_UNLOCK: '책 시스템',
    BOOK_BONUS_UP: '책 보너스',
    RESEARCH_POINT_BONUS_2: '상위 연구 보너스',
    STORAGE_RATIONS_UP: '보존식 효율',
    ADVANCED_CRAFT_UP: '정밀 제작',
    OBSIDIAN_HUNT_UP: '흑요석 사냥',
    MEGAFAUNA_RISK_DOWN: '대형 사냥 위험 감소',
    TABLET_RESEARCH_UP: '기록판 연구',
    WEATHER_LORE_UP: '날씨 해석',
    CAMP_FUEL_SAVER: '연료 절약',
    COOKING_RECOVERY_UP_2: '화덕 조리 보너스',
    ZONE_SELECTION: '행동 구역 선택',
    WEATHER_FORECAST_UP: '날씨 예측',
    ADVANCED_CRAFT_UP_2: '상위 정밀 제작',
    MYSTIC_RECOVERY_UP: '의식 회복',
    HUNT_RISK_DOWN_2: '사냥 위험 추가 감소',
    STATE_RESEARCH_UP: '조직 연구',
    PARTY_CAP_UP_2: '파티 정원 추가',
    REST_HEAL_UP_2: '휴식 회복 추가',
    RESOURCE_YIELD_UP: '행동 수익 증가',
    ARCHIVE_LOG_UP_2: '역사 로그 확장',
    RESEARCH_POINT_BONUS_3: '수학 연구 보너스',
    EUREKA_BONUS_UP: '유레카 보너스 강화',
    CAMP_ACTION_STAMINA_DOWN: '캠프 행동 피로 감소',
    WEATHER_DAMAGE_DOWN: '날씨 피해 감소',
    RARE_YIELD_UP: '희귀 자원 발견',
    HUNT_RISK_DOWN_3: '사냥 위험 대폭 감소',
    WEATHER_LORE_UP_2: '천문 기후 보정',
    RARE_YIELD_UP_2: '희귀 자원 정밀 발견',
    FORECAST_DETAIL_UP: '기대수익 정밀도',
    HUNT_SUCCESS_UP_2: '사냥 성공률 추가',
    WEATHER_DAMAGE_DOWN_2: '날씨 피해 추가 감소',
    CAMP_SCORE_UP_2: '캠프 점수 추가',
    RIVER_YIELD_UP: '강가 수익 증가',
    RIVER_YIELD_UP_2: '강가 수익 추가 증가',
    SHIPBUILDING_RIVER_UP: '조선 강가 수익 증가',
    PLANT_YIELD_UP: '식물 자원 수익 증가',
    PLANT_YIELD_UP_2: '식물 자원 수익 추가 증가',
    ANIMAL_YIELD_UP: '동물 자원 수익 증가',
    MINERAL_YIELD_UP: '광물 발견 증가',
    ADVANCED_CRAFT_UP_3: '금속 정밀 제작',
    RESEARCH_POINT_BONUS_4: '고전 연구 보너스',
    INSPIRATION_BONUS_UP: '영감 보너스 강화',
    DRAMA_SCORE_UP: '드라마 기록 점수',
    ART_SCORE_UP: '미술 기록 점수',
    REST_HEAL_UP_3: '음악 휴식 회복',
    HUNT_SUCCESS_UP_3: '기마 사냥 성공률',
    IRON_CRAFT_UP: '철제 제작 성공률',
    RESOURCE_YIELD_UP_2: '화폐 자원 수익 증가',
    ROAD_RESOURCE_UP: '도로 운반 수익 증가',
    CLASSICAL_MEDICINE_UP: '고전 의학 회복 보너스',
    LEVER_CRAFT_UP: '지레 제작 보정',
    CROP_CALENDAR_YIELD_UP: '경작력 채집 보정',
    AQUEDUCT_RESOURCE_UP: '수도교 자원 수익 증가',
    QUENCHING_CRAFT_UP: '담금질 제작 보정',
    HULL_RIVER_UP: '선체 골조 수변 수익',
    SURGICAL_RECOVERY_UP: '외과 도구 회복 보너스',
    REPUBLIC_COUNCIL_CP_UP: '공화정 사회 제도 보너스',
    CIVIC_RITUAL_RECOVERY_UP: '시민 의례 회복 보너스',
    PUBLIC_DEBATE_INSPIRATION_UP: '공개 토론 영감 강화',
    ATHLETIC_MORALE_UP: '경기 제전 공동체 보너스',
    RHETORIC_CULTURE_UP: '수사학 문화 보너스',
    CIVIC_LAW_PARTY_CAP_UP: '시민법 파티 정원',
    IMPERIAL_ADMIN_AUTO_UP: '제국 행정 자동 연구 보너스',
    CLASSICAL_EDUCATION_RESEARCH_UP: '고전 교육 연구 보너스',
    THREE_FIELD_YIELD_UP: '삼포농법 수익 증가',
    BLOOMERY_CRAFT_UP: '괴철로 제작 보정',
    LATEEN_RIVER_UP: '삼각돛 수변 수익 증가',
    HERBAL_MEDICINE_UP: '약초 의학 회복',
    MONASTIC_RECOVERY_UP: '수도 규율 회복',
    FEUDAL_PARTY_CAP_UP: '봉건 파티 정원',
    EPIC_CULTURE_UP: '서사 문화 증가',
    HEAVY_PLOUGH_YIELD_UP: '중경 식물 수익 증가',
    STEEL_CRAFT_UP: '강철 도구 제작 보정',
    WATERMILL_RESEARCH_UP: '수차 연구 보너스',
    NAVIGATION_RIVER_UP: '항해 수변 수익 증가',
    SCHOLASTIC_RESEARCH_UP: '스콜라 연구 보너스',
    CHIVALRY_HUNT_UP: '기사도 사냥 보정',
    COURT_CULTURE_UP: '궁정 문화 증가',
    CROP_ROTATION_YIELD_UP: '윤작 식물 수익 증가',
    MECHANICAL_CLOCK_RESEARCH_UP: '시계 연구 보너스',
    MASONRY_WEATHER_DOWN: '석조 기후 피해 감소',
    CHAINMAIL_RISK_DOWN: '사슬 갑옷 부상 감소',
    CATHEDRAL_RESEARCH_UP: '성당 학교 연구 보너스',
    GUILD_YIELD_UP: '길드 자원 수익 증가',
    CHRONICLE_LOG_UP: '연대기 로그 확장',
    PAPER_RESEARCH_UP: '제지 연구 보너스',
    OPTICAL_SCIENCE_RARE_UP: '광학 희귀 발견 증가',
    WINDMILL_RESOURCE_UP: '풍차 자원 수익 증가',
    CASTLE_DEFENSE_UP: '성곽 방어 보정',
    NATURAL_PHILOSOPHY_EUREKA_UP: '자연 철학 유레카 강화',
    MILITARY_ORDER_RISK_DOWN: '기사단 부상 감소',
    SACRED_MUSIC_RECOVERY_UP: '성가 회복과 문화',
    PRINTING_RESEARCH_UP: '목판 인쇄 연구 보너스',
    MEDIEVAL_MEDICINE_UP: '중세 의학 회복',
    ADVANCED_METALLURGY_CRAFT_UP: '고급 제철 제작 보정',
    OCEAN_NAVIGATION_YIELD_UP: '원양 항해 수변 수익',
    UNIVERSITY_RESEARCH_UP: '대학 연구 보너스',
    URBAN_CAMP_SCORE_UP: '도시 캠프 점수',
    ROMANCE_INSPIRATION_UP: '기사 문학 영감 강화',
    MECHANICAL_ENGINEERING_UP: '기계 공학 제작·작업 보정',
    PLATE_ARMOR_RISK_DOWN: '판금 갑옷 부상 감소',
    DEEP_WATER_SHIPBUILDING_UP: '원양 조선 수변 수익',
    IMPROVED_AGRICULTURE_YIELD_UP: '개량 농업 수익 증가',
    HUMANISM_BREAKTHROUGH_UP: '인문주의 발견 보너스',
    ESTATES_PARTY_CAP_UP: '의회 파티 정원',
    CODIFIED_THEOLOGY_RECOVERY_UP: '교리 회복과 문화',
    MOVABLE_TYPE_RESEARCH_UP: '활판 인쇄 연구 보너스',
    GUNPOWDER_HUNT_UP: '화약 사냥 보정',
    ANATOMY_RECOVERY_UP: '해부학 회복 보너스',
    OCEANIC_MAP_RARE_UP: '대양 지도 희귀 발견',
    ARQUEBUS_HUNT_UP: '조총 사냥 보정',
    PRINT_WORKSHOP_RESEARCH_UP: '인쇄 공방 연구 보너스',
    BOTANY_GATHER_UP: '식물 분류 채집 보정',
    CELESTIAL_NAVIGATION_RARE_UP: '천문 항법 희귀 발견',
    TRACE_FORT_DAMAGE_DOWN: '성형 요새 피해 감소',
    MICROSCOPY_RARE_UP: '현미경 희귀 발견',
    DRAINAGE_RESOURCE_UP: '배수 펌프 자원 수익',
    NEW_CROP_YIELD_UP: '신작물 재배 수익',
    SCIENTIFIC_METHOD_EUREKA_UP: '과학적 방법 유레카 강화',
    GALLEON_RIVER_UP: '갤리온 수변 수익',
    FIELD_ARTILLERY_HUNT_UP: '야전 포병 사냥 보정',
    PHARMACOPOEIA_RECOVERY_UP: '약전 회복 보너스',
    STEAM_PUMP_RESOURCE_UP: '증기 펌프 자원 수익',
    PRECISION_CLOCK_RESEARCH_UP: '정밀 시계 연구 보너스',
    SEED_SELECTION_YIELD_UP: '종자 선별 수익',
    COPPERPLATE_CULTURE_UP: '동판 인쇄 문화 보너스',
    EARLY_STEAM_ENGINE_PRODUCTION_UP: '초기 증기기관 생산 보정',
    CLASSICAL_MECHANICS_RESEARCH_UP: '고전 역학 연구 보너스',
    SHIP_OF_LINE_DEFENSE_UP: '전열함 방어 보정',
    MODERN_AGRONOMY_YIELD_UP: '근대 농학 수익',
    REFORMATION_CULTURE_UP: '종교 개혁 문화 보너스',
    RENAISSANCE_HUMANISM_BREAKTHROUGH_UP: '르네상스 인문주의 발견 보너스',
    STANDING_ARMY_PARTY_CAP_UP: '상비군 파티 정원',
    EMPIRICISM_EUREKA_UP: '경험 철학 유레카 강화',
    PATRONAGE_CULTURE_UP: '후원 문화 보너스',
    TOLERANCE_RECOVERY_UP: '교파 공존 회복 보너스',
    BUREAUCRACY_AUTO_RESEARCH_UP: '관료제 자동 연구 보너스',
    MARITIME_LAW_RESOURCE_UP: '해양법 수변 수익',
    MILITARY_REVOLUTION_HUNT_UP: '군사 혁신 사냥 보정',
    SCIENTIFIC_SOCIETY_RESEARCH_UP: '과학 학회 연구 보너스',
    PUBLIC_SPHERE_INSPIRATION_UP: '공론장 영감 강화',
    POOR_RELIEF_RECOVERY_UP: '빈민 구휼 회복 보너스',
    ENLIGHTENED_THEOLOGY_CULTURE_UP: '계몽 신학 문화 보너스',
    SOCIAL_CONTRACT_PARTY_CAP_UP: '사회 계약 파티 정원',
    PROFESSIONAL_OFFICERS_RISK_DOWN: '직업 장교단 위험 감소',
    ENLIGHTENMENT_BREAKTHROUGH_UP: '계몽주의 발견 보너스',
    CONSTITUTIONAL_ASSEMBLY_SCORE_UP: '입헌 의회 기록 점수',
    PUBLIC_HEALTH_RECOVERY_UP: '공중 보건 회복 보너스',
    MODERN_ENGINEERING_TECH_STACK: '산업 공학 누적 보너스',
    MODERN_SCIENCE_TECH_STACK: '근대 과학 누적 보너스',
    MODERN_SURVIVAL_TECH_STACK: '근대 생존 기술 누적 보너스',
    MODERN_MILITARY_TECH_STACK: '근대 군사 기술 누적 보너스',
    MODERN_MEDIA_TECH_STACK: '근대 기록 기술 누적 보너스',
    MODERN_MEDICAL_TECH_STACK: '근대 의료 기술 누적 보너스',
    MODERN_ENGINEERING_CIVIC_STACK: '산업 제도 누적 보너스',
    MODERN_SCIENCE_CIVIC_STACK: '전문 학술 제도 누적 보너스',
    MODERN_SURVIVAL_CIVIC_STACK: '공공 생존 제도 누적 보너스',
    MODERN_MILITARY_CIVIC_STACK: '국민 군사 제도 누적 보너스',
    MODERN_MEDIA_CIVIC_STACK: '대중 문화 제도 누적 보너스',
    MODERN_FAITH_CIVIC_STACK: '인도주의 제도 누적 보너스',
  };
  return labels[passiveId] || passiveId.replaceAll('_', ' ');
}

export function researchUnlockGroups(tech) {
  const unlocks = tech?.unlocks || {};
  const actions = (unlocks.actions || []).map((actionId) => RESEARCH_ACTION_LABELS[actionId] || actionId);
  const recipes = (unlocks.recipes || []).map(recipeName);
  const items = (unlocks.items || []).map(itemName);
  const camps = (unlocks.camp || []).map((campId) => RESEARCH_CAMP_LABELS[campId] || campId);
  const passives = (unlocks.passives || []).map(passiveLabel);
  return {
    actions,
    recipes,
    items,
    camps,
    passives,
    unlockText: [
      actions.length ? `행동 ${actions.join(', ')}` : '',
      recipes.length ? `제작 ${recipes.join(', ')}` : '',
      items.length ? `아이템 ${items.join(', ')}` : '',
      camps.length ? `시설 ${camps.join(', ')}` : '',
      passives.length ? `효과 ${passives.join(', ')}` : '',
    ].filter(Boolean).join(' · ') || '기본 연구 보너스',
  };
}

const RESEARCH_SYSTEM_REQUIREMENTS = [
  { id: 'fire', label: '모닥불 Lv.1', key: 'fireLevel', target: 1 },
  { id: 'shelter', label: '대피소 Lv.1', key: 'shelterLevel', target: 1 },
  { id: 'workbench', label: '작업대 Lv.1', key: 'workbenchLevel', target: 1 },
];

const RESEARCH_ACTION_TECH_IDS = [
  'GATHERING',
  'HUNTING',
];

export function researchSystemStatus(state) {
  const research = normalizeResearch(state?.research);
  const gateRows = RESEARCH_SYSTEM_REQUIREMENTS.map((requirement) => {
    const current = Math.max(0, Number(state?.camp?.[requirement.key] || 0));
    return {
      ...requirement,
      current,
      done: current >= requirement.target,
    };
  });
  const actionGateRows = RESEARCH_ACTION_TECH_IDS.map((techId) => {
    const tech = getTech(techId);
    return {
      id: techId,
      label: tech?.name || techId,
      done: Boolean(research.completed?.[techId]),
    };
  });
  const unlocked = gateRows.every((row) => row.done);
  const actionUnlocked = unlocked && actionGateRows.every((row) => row.done);
  const completed = gateRows.filter((row) => row.done).length;
  const actionCompleted = actionGateRows.filter((row) => row.done).length;
  return {
    unlocked,
    actionUnlocked,
    completed,
    total: gateRows.length,
    actionCompleted,
    actionTotal: actionGateRows.length,
    gateRows,
    actionGateRows,
    headline: unlocked ? '부족 연구 체계가 활성화되었습니다.' : `부족 발전 ${completed}/${gateRows.length}`,
    reason: unlocked
      ? '기술을 지정하면 매 행동 턴과 하루 시작에 연구 포인트가 누적됩니다.'
      : `연구 시작 조건: ${gateRows.filter((row) => !row.done).map((row) => row.label).join(', ')}`,
    actionReason: actionUnlocked
      ? '수동 연구 행동을 사용할 수 있습니다.'
      : `T1 기초 연구 완료 시 직접 연구 해금 ${actionCompleted}/${actionGateRows.length}: ${actionGateRows.filter((row) => !row.done).map((row) => row.label).join(', ') || '완료'}`,
  };
}

export function civicsSystemStatus(state) {
  const researchStatus = researchSystemStatus(state);
  const civics = normalizeCivics(state?.civics, state?.research);
  const research = normalizeResearch(state?.research);
  const available = CIVIC_TREE.filter((civic) => (
    !civics.completed?.[civic.id] && prereqsMet(research, civic)
  )).length;
  return {
    unlocked: researchStatus.unlocked,
    actionUnlocked: researchStatus.actionUnlocked,
    completed: researchStatus.completed,
    total: researchStatus.total,
    actionCompleted: researchStatus.actionCompleted,
    actionTotal: researchStatus.actionTotal,
    gateRows: researchStatus.gateRows,
    actionGateRows: researchStatus.actionGateRows,
    available,
    headline: researchStatus.unlocked ? '부족의 사회 제도 논의가 시작되었습니다.' : researchStatus.headline,
    reason: researchStatus.unlocked
      ? '사회 제도를 지정하면 매 행동 턴과 하루 시작에 문화 포인트가 누적됩니다.'
      : researchStatus.reason.replace('연구 시작 조건', '발전 시작 조건'),
    actionReason: researchStatus.actionUnlocked
      ? '부족 회의를 열어 선택한 사회 제도를 직접 추진할 수 있습니다.'
      : researchStatus.actionReason,
  };
}

// Row builders pass `normalized` so a whole tree shares one normalized research
// (and civics) object instead of rebuilding it for every row.
export function breakthroughStatusForTech(state, tech, kind, normalized = null) {
  const trigger = tech?.[kind];
  const kindLabel = kind === 'inspiration' ? '영감' : '유레카';
  if (!trigger) {
    return {
      current: 0,
      target: 0,
      done: false,
      blocked: false,
      statusLabel: `${kindLabel} 없음`,
      note: `이 기술은 별도 ${kindLabel} 조건이 없습니다.`,
      missingPrereqs: [],
    };
  }
  const research = normalized?.research || normalizeResearch(state.research);
  const progress = researchTriggerProgress(state, trigger, research);
  const missingPrereqs = missingPrereqNames(research, tech);
  const completed = Boolean(research.completed?.[tech.id]);
  const breakthroughDone = Boolean(research[kind]?.[tech.id]);
  const blocked = progress.done && !completed && missingPrereqs.length > 0;
  let statusLabel = '진행 중';
  if (completed) statusLabel = '연구 완료';
  else if (breakthroughDone) statusLabel = `${kindLabel} 적용`;
  else if (blocked) statusLabel = '단서 확보 · 선행 연구 필요';
  else if (progress.done) statusLabel = '적용 대기';
  const note = blocked
    ? `조건은 충족했지만 ${missingPrereqs.join(', ')} 연구 완료 후 ${kindLabel} 보너스가 적용됩니다.`
    : trigger.desc || '';
  return {
    ...progress,
    blocked,
    statusLabel,
    note,
    missingPrereqs,
  };
}

export function eurekaStatusForTech(state, tech, normalized = null) {
  return breakthroughStatusForTech(state, tech, 'eureka', normalized);
}

export function civicInspirationStatus(state, civic, normalized = null) {
  const trigger = civic?.inspiration;
  if (!trigger) {
    return {
      current: 0,
      target: 0,
      done: false,
      blocked: false,
      statusLabel: '영감 없음',
      note: '이 사회 제도는 별도 영감 조건이 없습니다.',
      missingPrereqs: [],
    };
  }
  const research = normalized?.research || normalizeResearch(state.research);
  const civics = normalized?.civics || normalizeCivics(state.civics, research);
  const progress = researchTriggerProgress(state, trigger, research);
  const missingPrereqs = missingPrereqNames(research, civic);
  const completed = Boolean(civics.completed?.[civic.id]);
  const inspirationDone = Boolean(civics.inspiration?.[civic.id]);
  const blocked = progress.done && !completed && missingPrereqs.length > 0;
  let statusLabel = '진행 중';
  if (completed) statusLabel = '제도 확립';
  else if (inspirationDone) statusLabel = '영감 적용';
  else if (blocked) statusLabel = '영감 확보 · 선행 발전 필요';
  else if (progress.done) statusLabel = '적용 대기';
  return {
    ...progress,
    blocked,
    statusLabel,
    note: blocked
      ? `조건은 충족했지만 ${missingPrereqs.join(', ')} 완료 후 영감 보너스가 적용됩니다.`
      : trigger.desc || '',
    missingPrereqs,
  };
}

export function researchTriggerProgress(state, trigger, research = normalizeResearch(state.research)) {
  const counters = research.counters || {};
  const target = Math.max(1, Number(trigger?.count || 1));
  let current = 0;
  if (trigger.type === 'actionSuccess') current = Number(counters.actionSuccess?.[trigger.action] || 0);
  if (trigger.type === 'actionFail') current = Number(counters.actionFail?.[trigger.action] || 0);
  if (trigger.type === 'recipeCraft') current = Number(counters.recipeCraft?.[trigger.recipeId] || 0);
  if (trigger.type === 'campAction') current = Number(counters.campAction?.[trigger.kind] || 0);
  if (trigger.type === 'haveItem') current = Number(state.inventory?.[trigger.itemId] || 0);
  if (trigger.type === 'surviveDays') current = Number(state.day || 1);
  if (trigger.type === 'campLevel') current = Number(state.camp?.[trigger.key] || 0);
  if (trigger.type === 'weatherSeen') current = Number(counters.weatherSeen?.[trigger.weatherId] || 0);
  if (trigger.type === 'weatherTypes') {
    current = Object.values(counters.weatherSeen || {}).filter((value) => Number(value || 0) > 0).length;
  }
  if (trigger.type === 'campFireDays') current = Number(counters.campFireDays || 0);
  return {
    current,
    target,
    done: current >= target,
  };
}

export function researchEurekaActionText(tech, status) {
  const trigger = tech.eureka;
  if (!trigger) return '유레카 조건 없음. 연구 행동으로 바로 진행하세요.';
  if (status.done) return status.blocked ? '단서는 확보했습니다. 선행 연구를 먼저 완료하세요.' : '유레카 단서 확보 완료.';
  const remain = Math.max(0, Number(status.target || 0) - Number(status.current || 0));
  if (trigger.type === 'actionSuccess') return `${RESEARCH_ACTION_LABELS[trigger.action] || trigger.action} 성공 ${remain}회 필요`;
  if (trigger.type === 'actionFail') return `${RESEARCH_ACTION_LABELS[trigger.action] || trigger.action} 실패 ${remain}회 필요`;
  if (trigger.type === 'recipeCraft') return `${recipeName(trigger.recipeId)} 제작 ${remain}회 필요`;
  if (trigger.type === 'haveItem') return `${itemName(trigger.itemId)} ${remain}개 더 확보`;
  if (trigger.type === 'campAction') return `캠프 ${RESEARCH_ACTION_LABELS[trigger.kind] || trigger.kind} 행동 ${remain}회 필요`;
  if (trigger.type === 'weatherTypes') return `새 날씨 관찰 ${remain}종 필요`;
  if (trigger.type === 'surviveDays') return `${remain}일 더 생존`;
  if (trigger.type === 'campLevel') return `${RESEARCH_CAMP_LABELS[trigger.key?.replace('Level', '')] || trigger.key || '캠프'} Lv.${trigger.count} 달성 필요`;
  if (trigger.type === 'campFireDays') return `모닥불 유지 밤 ${remain}회 필요`;
  return trigger.desc || '유레카 조건을 진행하세요.';
}
