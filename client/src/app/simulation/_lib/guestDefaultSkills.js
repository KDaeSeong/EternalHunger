// Authored once for a fresh built-in guest. Explicit profiles replace the entire
// skill set, so an empty slot remains empty. Keep the saved input compact and
// let the editor/runtime use their ordinary custom-skill normalization paths.
const levels = (base, step = 2) => Array.from({ length: 5 }, (_, i) => base + step * i);
const attack = (name, range, power, extra = {}) => ({
  name, type: 'attack_skill', range, flatDamage: levels(power), ...extra,
});
const guard = (name, base, hp = .7) => ({
  name, type: 'shield_skill', supportTargetScope: 'self', shield: levels(base), maxCasterHpPct: hp, durationSec: 3,
});
const heal = (name, base, range, scope, hp) => ({
  name, type: 'heal_skill', supportTargetScope: scope, heal: levels(base), maxTargetHpPct: hp, range,
});
const slow = () => ({ statusEffects: [{ name: '이동 속도 감소', durationSec: 1.5, moveSpeedBonus: -.2 }] });
const dash = (movementMode, movementDistance) => ({ includesMovement: true, movementMode, movementDistance });
const burst = (name, range, power, maxTargetHpPct) => attack(name, range, power, { maxTargetHpPct });

// Each factory produces independent arrays and nested effects for the three
// guests sharing a role. Hard control is short, single-target and limited to
// two roles. The other six can follow up without extending the lock.
const kits = {
  tank: () => ({
    q: attack('방패 타격', 2, 9),
    w: guard('철벽 태세', 13, .8),
    e: attack('충격 강타', 2.4, 5, { statusEffects: [{ name: '기절', durationSec: .65 }] }),
    r: { name: '결속의 방벽', type: 'shield_skill', range: 5, shield: levels(18),
      supportTargetScope: 'team', maxTargetHpPct: .5, durationSec: 4 },
  }),
  marksman: () => ({
    q: attack('조준 사격', 5.5, 11, { attackPowerScale: .1 }),
    w: attack('견제 사격', 5, 6, slow()),
    e: attack('엄호 이탈', 3, 6, dash('away_from_target', 1.5)),
    r: burst('집중 사격', 6, 22, .6),
  }),
  support: () => ({
    q: attack('공명파', 4.5, 8, { skillAmpScale: .1 }),
    // An explicit target cap would forbid the AI from intercepting a lethal hit.
    // With no cap, routine healing still uses its normal 75% threshold.
    w: heal('응급 처치', 14, 5, 'team', 0),
    e: { name: '구조 방패', type: 'shield_skill', range: 5, shield: levels(9),
      supportTargetScope: 'ally', maxTargetHpPct: .8, durationSec: 3 },
    r: heal('긴급 수혈', 24, 6, 'team', .4),
  }),
  assassin: () => ({
    q: attack('빈틈 찌르기', 1.8, 12),
    w: guard('연막 방어', 8, .6),
    e: attack('그림자 돌진', 3.5, 7, dash('toward_target', 2)),
    r: burst('결정타', 2, 25, .45),
  }),
  bruiser: () => ({
    q: attack('회전 베기', 2, 9, { radius: 1.5 }),
    w: heal('전열 정비', 10, 0, 'self', .6),
    e: attack('묵직한 일격', 2.3, 8, slow()),
    r: attack('지면 강타', 2.5, 17, { radius: 2, maxTargetHpPct: .7 }),
  }),
  mage: () => ({
    q: attack('불꽃 화살', 5, 8, { skillAmpScale: .15 }),
    w: attack('빙결 고리', 4.5, 5, { statusEffects: [{ name: '속박', durationSec: .8 }] }),
    e: guard('마력 장막', 9),
    r: attack('별빛 폭발', 5.5, 16, { skillAmpScale: .2, radius: 2, maxTargetHpPct: .65 }),
  }),
  duelist: () => ({
    q: attack('정밀 찌르기', 2.1, 11),
    w: guard('흘리기', 10, .75),
    e: attack('파고들기', 3, 7, dash('toward_target', 1.2)),
    r: burst('연속 참격', 2.4, 22, .6),
  }),
  scout: () => ({
    q: attack('경계 사격', 4.5, 10),
    w: attack('발목 사격', 4.5, 6, slow()),
    e: attack('후퇴 사격', 3, 5, dash('away_from_target', 1.8)),
    r: attack('신호탄 폭발', 5.5, 16, { radius: 1.8, maxTargetHpPct: .7 }),
  }),
};

const timing = {
  q: { cooldownSec: 8, castDelaySec: .2, recoveryDelaySec: .25 },
  w: { cooldownSec: 14, castDelaySec: .25, recoveryDelaySec: .25 },
  e: { cooldownSec: 16, castDelaySec: .2, recoveryDelaySec: .3 },
  r: { cooldownSec: 48, castDelaySec: .45, recoveryDelaySec: .4 },
};

export function buildGuestDefaultSkills(role) {
  if (!Object.hasOwn(kits, role)) return {};
  return Object.fromEntries(Object.entries(kits[role]()).map(([slot, definition]) => [slot, {
    slot, enabled: true, resourceCost: 0, ...timing[slot], ...definition,
  }]));
}
