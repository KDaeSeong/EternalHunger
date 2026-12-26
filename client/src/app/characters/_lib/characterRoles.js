export const ROLE_NAMES = Object.freeze({
  tank: '방어', marksman: '사수', support: '지원', assassin: '암살', bruiser: '전사',
  mage: '마법', duelist: '결투', scout: '정찰', skirmisher: '기동', trickster: '교란',
  trapper: '함정', sustain: '지속 전투',
});

export function roleName(role) {
  return Object.hasOwn(ROLE_NAMES, role) ? ROLE_NAMES[role] : '역할 미정';
}
