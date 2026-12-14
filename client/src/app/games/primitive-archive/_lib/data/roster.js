import { ARCHIVE_OFFICIAL_PORTRAITS } from '../primitiveArchivePortraits.js';
import { ITEMS } from './items.js';

export const GAME_SLUG = 'primitive-archive';
export const QUICK_SAVE_SLOT = 'primitive-archive-main';
export const SAVE_VERSION = 'primitive-archive-v1';
export const BASE_LOG_LIMIT = 240;
export const ARCHIVE_LOG_LIMIT_BONUS = 120;
export const ARCHIVE_VICTORY_DAY = 12;

export const EQUIPMENT_SLOT_LABELS = {
  tool: '도구',
  weapon: '무기',
  top: '상의',
  bottom: '하의',
  accessory: '장신구',
  hat: '모자',
  shoes: '신발',
  earmuffs: '귀마개',
  socks: '양말',
  gloves: '장갑',
  armWarmers: '토시',
  leggings: '레깅스',
  pauldron: '견갑',
};

export const EQUIPMENT_SLOTS = Object.keys(EQUIPMENT_SLOT_LABELS);

export const STUDENTS = [
  {
    id: 'shiroko',
    name: '시로코',
    role: '정찰',
    portrait: ARCHIVE_OFFICIAL_PORTRAITS.shiroko.src,
    stats: { gather: 9, hunt: 7, craft: 5, camp: 6 },
    trait: '탐험 피해 감소',
  },
  {
    id: 'hina',
    name: '히나',
    role: '사냥',
    portrait: ARCHIVE_OFFICIAL_PORTRAITS.hina.src,
    stats: { gather: 5, hunt: 10, craft: 4, camp: 6 },
    trait: '사냥 명중률 증가',
  },
  {
    id: 'noa',
    name: '노아',
    role: '제작',
    portrait: ARCHIVE_OFFICIAL_PORTRAITS.noa.src,
    stats: { gather: 6, hunt: 4, craft: 10, camp: 8 },
    trait: '제작 성공률 증가',
  },
  {
    id: 'hoshino',
    name: '호시노',
    role: '지원',
    portrait: ARCHIVE_OFFICIAL_PORTRAITS.hoshino.src,
    stats: { gather: 7, hunt: 6, craft: 5, camp: 9 },
    trait: '휴식 효율 증가',
  },
  {
    id: 'nonomi',
    name: '노노미',
    role: '지원',
    portrait: ARCHIVE_OFFICIAL_PORTRAITS.nonomi.src,
    stats: { gather: 8, hunt: 5, craft: 6, camp: 7 },
    trait: '파티 보정 소폭 증가',
  },
  {
    id: 'ako',
    name: '아코',
    role: '제작',
    portrait: ARCHIVE_OFFICIAL_PORTRAITS.ako.src,
    stats: { gather: 5, hunt: 4, craft: 9, camp: 8 },
    trait: '도구 제작 보너스',
  },
  {
    id: 'fuuka',
    name: '후우카',
    role: '지원',
    portrait: ARCHIVE_OFFICIAL_PORTRAITS.fuuka.src,
    stats: { gather: 6, hunt: 4, craft: 7, camp: 10 },
    trait: '식사와 캠프 관리에 강함',
  },
  {
    id: 'yuuka',
    name: '유우카',
    role: '제작',
    portrait: ARCHIVE_OFFICIAL_PORTRAITS.yuuka.src,
    stats: { gather: 5, hunt: 5, craft: 8, camp: 8 },
    trait: '장비 정비 보정',
  },
];

export const DIALOGUES = {
  shiroko: {
    gather: {
      success: ['쓸 만한 흔적을 찾았어. 다음 루트도 이어갈 수 있어.', '이 정도면 오늘 캠프는 버틸 수 있겠네.'],
      fail: ['발자국이 끊겼어. 조금 돌아가자.', '수풀은 많은데 쓸 만한 건 없네.'],
    },
    hunt: {
      success: ['표적 확인. 사냥감 확보.', '숨을 죽이면 기회는 와.'],
      fail: ['놓쳤어. 다음엔 바람 방향부터 볼게.', '흔적은 맞았는데 거리가 벌어졌어.'],
    },
    craft: {
      success: ['단단하게 묶었어. 바로 써도 될 것 같아.', '도구는 가볍고 튼튼해야 해.'],
      fail: ['매듭이 풀렸어. 재료를 다시 다듬자.', '균형이 안 맞아. 조금 더 손봐야 해.'],
    },
    rest: ['잠깐 호흡을 고를게.', '다음 이동을 위해 힘을 아껴두자.'],
    eat: ['먹을 수 있을 때 먹어두자.', '보급은 생존의 기본이야.'],
    research: ['기록해두면 다음 판단이 빨라져.', '패턴을 알면 위험도 줄어.'],
    camp: ['캠프 동선은 짧을수록 좋아.', '불빛이 너무 멀리 새지 않게 하자.'],
  },
  hina: {
    gather: {
      success: ['필요한 것만 챙기고 이동한다.', '좋아. 낭비 없이 모았다.'],
      fail: ['쓸데없는 소모가 많군. 정리하고 다시 움직여.', '지형이 나쁘다. 다른 방향을 보자.'],
    },
    hunt: {
      success: ['제압 완료. 식량으로 쓸 수 있겠어.', '위험 요소 제거. 계속 간다.'],
      fail: ['반격을 허용했다. 방심하지 마.', '놓쳤다. 다음 교전은 짧게 끝낸다.'],
    },
    craft: {
      success: ['충분히 실전용이다.', '마감은 거칠지만 쓸 수 있어.'],
      fail: ['내구성이 부족해. 다시 만들어라.', '이 상태로는 위험하다.'],
    },
    rest: ['휴식도 작전의 일부다.', '무리해서 쓰러지는 것보다 낫다.'],
    eat: ['체력을 유지해라. 다음 사냥이 남았다.', '배를 채웠다면 바로 정비한다.'],
    research: ['정보를 모아라. 감으로 버틸 수는 없다.', '다음 위협을 예측할 근거가 필요하다.'],
    camp: ['방어선을 먼저 정한다.', '불과 대피소가 안정되면 밤을 넘길 수 있다.'],
  },
  noa: {
    gather: {
      success: ['채집량과 위치를 기록해둘게요.', '이 자원은 제작 동선에 도움이 되겠네요.'],
      fail: ['오늘 이 구역 수율은 낮다고 적어둘게요.', '조건이 좋지 않네요. 표본은 충분해요.'],
    },
    hunt: {
      success: ['사냥 결과를 식량 계획에 반영할게요.', '성공이에요. 위험도도 같이 기록했습니다.'],
      fail: ['부상 가능성이 있었어요. 다음엔 준비를 늘려요.', '실패 원인을 남겨둘게요.'],
    },
    craft: {
      success: ['설계대로 완성됐어요.', '좋아요. 다음 제작 성공률도 조금 기대할 수 있겠어요.'],
      fail: ['재료 손실을 기록했습니다. 다음 배합을 바꿔볼게요.', '실패도 데이터예요. 다시 해봐요.'],
    },
    rest: ['회복량도 기록해둘게요.', '휴식 후 상태 변화를 확인하겠습니다.'],
    eat: ['허기 수치가 안정됐어요.', '섭취 후 상태를 갱신할게요.'],
    research: ['연구 노트에 진척을 남겼어요.', '기록이 쌓이면 생존 확률도 올라가요.'],
    camp: ['캠프 개선 내역을 정리해둘게요.', '시설 상태가 좋아지면 행동 효율도 오를 거예요.'],
  },
};

export function makeParty(founderIds) {
  let selected = STUDENTS.slice(0, 3);
  if (founderIds !== undefined) {
    if (!Array.isArray(founderIds) || founderIds.length !== 3
      || new Set(founderIds).size !== 3
      || !Array.from(founderIds).every((id) => typeof id === 'string'
        && STUDENTS.some((student) => student.id === id))) {
      const error = new RangeError('초대 인물은 목록에서 서로 다른 3명을 선택해야 합니다.');
      error.code = 'ARCHIVE_FOUNDER_SELECTION';
      throw error;
    }
    selected = founderIds.map((id) => STUDENTS.find((student) => student.id === id));
  }
  return selected.map((student) => ({
    ...student,
    hp: 100,
    hunger: 12,
    stamina: 100,
    bodyTemp: 37,
  }));
}

export function emptyEquipmentSlots() {
  return Object.fromEntries(EQUIPMENT_SLOTS.map((slot) => [slot, null]));
}

export function initEquipmentForParty(party) {
  return Object.fromEntries(party.map((member) => [member.id, emptyEquipmentSlots()]));
}

export function normalizeEquipment(value, party) {
  const source = value && typeof value === 'object' ? value : {};
  return Object.fromEntries(party.map((member) => {
    const slots = source[member.id] && typeof source[member.id] === 'object' ? source[member.id] : {};
    return [member.id, Object.fromEntries(EQUIPMENT_SLOTS.map((slot) => {
      const itemId = slots[slot];
      const item = ITEMS[itemId];
      return [slot, item?.type === 'equip' && item.slot === slot ? itemId : null];
    }))];
  }));
}
