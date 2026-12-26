import './lib/register-simulation-modules.mjs';
const { compileNaturalSkillDescription } = await import('../src/utils/characterSkillCompiler.js');
const { applyCharacterSkillOnBasicAttack } = await import('../src/app/simulation/_lib/characterSkillRuntime.js');
const { getCharacterSkillDef } = await import('../src/app/simulation/_lib/characterSkillDefinitionRuntime.js');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function allZero(list) {
  return Array.isArray(list) && list.every((value) => Number(value || 0) === 0);
}

function sameList(actual, expected) {
  return Array.isArray(actual)
    && actual.length === expected.length
    && actual.every((value, index) => Number(value) === Number(expected[index]));
}

const singleStage = compileNaturalSkillDescription(
  '적 1인에게 10/10/20/20/30 피해 + 최대 체력의 5/5/5/5/5% 피해',
  {},
  'q'
).skill;
assert(singleStage.type === 'attack_skill', 'single-stage damage should compile as attack_skill');
assert(sameList(singleStage.firstFlat, [10, 10, 20, 20, 30]), 'single-stage flat damage parse failed');
assert(sameList(singleStage.maxHpPct, [5, 5, 5, 5, 5]), 'single-stage max HP percent parse failed');
assert(allZero(singleStage.secondFlat), 'single-stage text must not create second flat damage');
assert(allZero(singleStage.secondMaxHpPct), 'single-stage text must not create second max HP percent damage');
assert(allZero(singleStage.secondCurrentHpPct), 'single-stage text must not create second current HP percent damage');
assert(Number(singleStage.recastWindowSec || 0) === 0, 'single-stage text must not create recast window');

const recast = compileNaturalSkillDescription(
  'Q: 적 1인에게 10/20/30/40/50 피해, 쿨타임 7초, 5초 안에 다시 발동하면 20/30/40/50/60 피해, 범위 1, 대상 현재 체력의 1/1/2/2/3% 추가 피해',
  {},
  'q'
).skill;
assert(recast.type === 'basic_attack_enhance', 'recast text should compile as basic_attack_enhance');
assert(Number(recast.recastWindowSec || 0) === 5, 'recast window parse failed');
assert(sameList(recast.secondFlat, [20, 30, 40, 50, 60]), 'recast second flat damage parse failed');
assert(sameList(recast.secondCurrentHpPct, [1, 1, 2, 2, 3]), 'recast second current HP percent parse failed');

const passive = compileNaturalSkillDescription('패시브: 공격력 +10, 스킬증폭 +15, 시야 +1', {}, 'passive').skill;
assert(passive.type === 'passive_stat', 'passive should compile as passive_stat');
assert(Number(passive.statModifiers.attackPower || 0) === 10, 'passive attackPower parse failed');
assert(Number(passive.statModifiers.skillAmp || 0) === 15, 'passive skillAmp parse failed');
assert(Number(passive.statModifiers.sightRange || 0) === 1, 'passive sightRange parse failed');

const heal = compileNaturalSkillDescription('회복 스킬: 아군을 10/20/30/40/50 회복, 쿨타임 12초', {}, 'w').skill;
assert(heal.type === 'heal_skill', 'heal text should compile as heal_skill');
assert(sameList(heal.heal, [10, 20, 30, 40, 50]), 'heal amount parse failed');
assert(heal.supportTargetScope === 'ally', 'ally heal text should compile with ally support scope');

const shield = compileNaturalSkillDescription('보호막 스킬: 자신에게 보호막 20/30/40/50/60, 3초 지속', {}, 'e').skill;
assert(shield.type === 'shield_skill', 'shield text should compile as shield_skill');
assert(sameList(shield.shield, [20, 30, 40, 50, 60]), 'shield amount parse failed');
assert(shield.supportTargetScope === 'self', 'self shield text should compile with self support scope');

assert(getCharacterSkillDef({ name: '비형' }, 'q') === null, 'a display name must not grant a builtin skill');
const bihyungQ = getCharacterSkillDef({ name: '비형', erSubject: 'bihyung' }, 'q');
assert(bihyungQ?.name === '비형 Q', 'builtin Bihyung Q should resolve with an explicit preset');
assert(Number(bihyungQ?.recastWindowSec || 0) === 5, 'builtin Bihyung Q recast window changed');

function makeActor(extra = {}) {
  return {
    _id: extra._id || `actor-${Math.random()}`,
    name: extra.name || 'actor',
    hp: extra.hp ?? 100,
    maxHp: extra.maxHp ?? 100,
    zoneId: extra.zoneId || 'school',
    _spatial: { zoneId: extra.zoneId || 'school', x: 4, y: 4 },
    stats: {
      maxHp: extra.maxHp ?? 100,
      attackPower: 30,
      skillAmp: 0,
      defense: 10,
      attackSpeed: 1,
      attackRange: 1.5,
      sightRange: 8,
      ...(extra.stats || {}),
    },
    ...(extra || {}),
  };
}

const healCaster = makeActor({
  _id: 'heal-caster',
  hp: 60,
  characterSkills: {
    q: {
      enabled: true,
      slot: 'q',
      type: 'heal_skill',
      name: '런타임 회복',
      cooldownSec: 10,
      castDelaySec: 0.2,
      recoveryDelaySec: 0.3,
      heal: [25, 25, 25, 25, 25],
      minExpectedDamage: 1,
    },
  },
});
const healTarget = makeActor({ _id: 'heal-target' });
const healResult = applyCharacterSkillOnBasicAttack(healCaster, healTarget, 0, {
  settings: { skills: { characterSkills: true } },
  nowSec: 100,
});
assert(healResult.applied === true, 'heal skill should apply even when base damage is 0');
assert(healCaster.hp === 85, 'heal skill should restore caster HP');
assert(Math.abs(Number(healResult.actionLockSec || 0) - 0.5) < 0.001, 'heal skill action lock should aggregate cast/recovery delay');
assert(Number(healCaster.skillState?.q?.cooldownUntil || 0) === 110, 'heal skill cooldown should be tracked');

const allyHealCaster = makeActor({
  _id: 'ally-heal-caster',
  hp: 100,
  teamId: 'team-a',
  characterSkills: {
    w: {
      enabled: true,
      slot: 'w',
      type: 'heal_skill',
      name: '아군 회복',
      cooldownSec: 10,
      heal: [25, 25, 25, 25, 25],
    },
  },
});
const woundedAlly = makeActor({ _id: 'wounded-ally', hp: 20, maxHp: 100, teamId: 'team-a' });
const lessWoundedAlly = makeActor({ _id: 'less-wounded-ally', hp: 70, maxHp: 100, teamId: 'team-a' });
const allyHealEnemy = makeActor({ _id: 'ally-heal-enemy', teamId: 'team-b' });
const allyHealResult = applyCharacterSkillOnBasicAttack(allyHealCaster, allyHealEnemy, 0, {
  settings: { skills: { characterSkills: true } },
  nowSec: 150,
  supportTargets: [lessWoundedAlly, woundedAlly],
});
assert(allyHealResult.applied === true, 'heal skill should apply to support targets');
assert(allyHealCaster.hp === 100, 'support heal should not heal the caster when an injured ally is better');
assert(woundedAlly.hp === 45, 'support heal should pick the lowest HP ally');
assert(lessWoundedAlly.hp === 70, 'support heal should not heal the less urgent ally');
assert(allyHealResult.results?.[0]?.targetId === 'wounded-ally', 'support heal should report the ally target');

const selfShieldCaster = makeActor({
  _id: 'self-shield-caster',
  hp: 100,
  teamId: 'team-a',
  characterSkills: {
    e: {
      enabled: true,
      slot: 'e',
      type: 'shield_skill',
      name: '자기 보호막',
      cooldownSec: 10,
      supportTargetScope: 'self',
      shield: [20, 20, 20, 20, 20],
    },
  },
});
const shieldableAlly = makeActor({ _id: 'shieldable-ally', hp: 10, maxHp: 100, teamId: 'team-a' });
const selfShieldResult = applyCharacterSkillOnBasicAttack(selfShieldCaster, allyHealEnemy, 0, {
  settings: { skills: { characterSkills: true } },
  nowSec: 180,
  supportTargets: [shieldableAlly],
});
assert(selfShieldResult.applied === true, 'self support shield should still apply');
assert(selfShieldResult.results?.[0]?.targetId === 'self-shield-caster', 'self support shield should target caster only');
assert(Array.isArray(selfShieldCaster.activeEffects) && selfShieldCaster.activeEffects.some((eff) => Number(eff?.shieldValue || 0) === 20), 'self support shield should shield caster');
assert(!Array.isArray(shieldableAlly.activeEffects) || !shieldableAlly.activeEffects.some((eff) => Number(eff?.shieldValue || 0) === 20), 'self support shield must not shield ally');

const shieldCaster = makeActor({
  _id: 'shield-caster',
  stats: { skillAmp: 20 },
  characterSkills: {
    w: {
      enabled: true,
      slot: 'w',
      type: 'shield_skill',
      name: '런타임 보호막',
      cooldownSec: 12,
      shield: [30, 30, 30, 30, 30],
      durationSec: 3,
      minExpectedDamage: 1,
    },
  },
});
const shieldResult = applyCharacterSkillOnBasicAttack(shieldCaster, healTarget, 0, {
  settings: { skills: { characterSkills: true, bihyungQFirstSkillAmpScale: 0.5 } },
  nowSec: 200,
});
assert(shieldResult.applied === true, 'shield skill should apply even when base damage is 0');
assert(Number(shieldResult.extraDamage || 0) === 0, 'shield skill should not report attack damage');
assert(Number(shieldResult.shield || 0) === 30, 'legacy attack scaling settings must not leak into shield scaling');
assert(Array.isArray(shieldCaster.activeEffects) && shieldCaster.activeEffects.some((eff) => Number(eff?.shieldValue || 0) === 30), 'shield skill should add shield effect');

const ampShieldCaster = makeActor({
  _id: 'amp-shield-caster',
  teamId: 'team-a',
  stats: { skillAmp: 20 },
  characterSkills: {
    e: {
      enabled: true,
      slot: 'e',
      type: 'shield_skill',
      name: '증폭 보호막',
      cooldownSec: 10,
      supportTargetScope: 'ally',
      shield: [30, 30, 30, 30, 30],
      firstSkillAmpScale: 0.5,
      radius: 2,
    },
  },
});
const ampShieldAlly = makeActor({ _id: 'amp-shield-ally', hp: 70, teamId: 'team-a' });
const ampShieldEnemy = makeActor({ _id: 'amp-shield-enemy', hp: 100, teamId: 'team-b' });
const ampShieldResult = applyCharacterSkillOnBasicAttack(ampShieldCaster, ampShieldEnemy, 1, {
  settings: { skills: { characterSkills: true } },
  nowSec: 220,
  supportTargets: [ampShieldAlly],
  splashTargets: [ampShieldEnemy],
});
assert(ampShieldResult.applied === true, 'skill amp shield should apply');
assert(ampShieldResult.damage === 1 && ampShieldResult.extraDamage === 0, 'shield skill amp must not become attack damage');
assert(ampShieldResult.splashHits.length === 0, 'shield skill must not create a damage hit against its support target');
assert(ampShieldAlly.hp === 70, 'shield skill must not damage its ally target');
assert(Number(ampShieldResult.shield || 0) === 40, 'shield skill amp should increase shield amount');
assert(Array.isArray(ampShieldAlly.activeEffects) && ampShieldAlly.activeEffects.some((eff) => Number(eff?.shieldValue || 0) === 40), 'skill amp shield should be applied to ally');

const disabledCaster = makeActor({
  _id: 'disabled-caster',
  characterSkills: {
    q: {
      enabled: true,
      slot: 'q',
      type: 'attack_skill',
      name: '꺼진 스킬',
      cooldownSec: 5,
      firstFlat: [50, 50, 50, 50, 50],
      flatDamage: [50, 50, 50, 50, 50],
    },
  },
});
const disabledResult = applyCharacterSkillOnBasicAttack(disabledCaster, healTarget, 10, {
  settings: { skills: { characterSkills: false } },
  nowSec: 300,
});
assert(disabledResult.applied === false && disabledResult.damage === 10, 'disabled character skill mode should preserve base damage only');

const basicZeroCaster = makeActor({
  _id: 'basic-zero-caster',
  characterSkills: {
    q: {
      enabled: true,
      slot: 'q',
      type: 'basic_attack_enhance',
      name: '기본 공격 강화',
      cooldownSec: 7,
      firstFlat: [10, 10, 10, 10, 10],
      flatDamage: [10, 10, 10, 10, 10],
      recastWindowSec: 5,
      secondFlat: [20, 20, 20, 20, 20],
    },
  },
});
const basicZeroResult = applyCharacterSkillOnBasicAttack(basicZeroCaster, healTarget, 0, {
  settings: { skills: { characterSkills: true } },
  nowSec: 400,
});
assert(basicZeroResult.applied === false, 'basic attack enhancement should not trigger without a base hit');

const bihyung = makeActor({ _id: 'bihyung', name: '비형', characterSkillCode: 'bihyung', hp: 100 });
const enemy = makeActor({ _id: 'enemy', name: '상대', hp: 80, maxHp: 100 });
const splashEnemy = makeActor({ _id: 'splash', name: '광역 대상', hp: 50, maxHp: 100 });
const firstQ = applyCharacterSkillOnBasicAttack(bihyung, enemy, 10, {
  settings: { skills: { characterSkills: true } },
  nowSec: 500,
  splashTargets: [splashEnemy],
});
assert(firstQ.applied === true && firstQ.stage === 1, 'Bihyung Q first cast should apply as stage 1');
assert(firstQ.damage === 19, '10 raw skill damage against 10 defense must add 9 HP damage to the supplied base hit');
assert(Array.isArray(firstQ.splashHits) && firstQ.splashHits.length === 0, 'Bihyung Q first cast must not splash');
assert(Number(bihyung.skillState?.q?.recastUntil || 0) === 505, 'Bihyung Q first cast should open recast window');

const secondQ = applyCharacterSkillOnBasicAttack(bihyung, enemy, 10, {
  settings: { skills: { characterSkills: true } },
  nowSec: 503,
  splashTargets: [splashEnemy],
});
assert(secondQ.applied === true && secondQ.stage === 2, 'Bihyung Q second cast should apply as stage 2 inside recast window');
assert(secondQ.currentHpDamage === 1, 'Bihyung Q second cast should add current HP percent damage');
assert(Array.isArray(secondQ.splashHits) && secondQ.splashHits.length === 1, 'Bihyung Q second cast should create splash hit');
assert(Number(secondQ.splashHits[0]?.damage || 0) === 19, '21 raw splash damage against 10 defense must deal 19 HP damage');

console.log('character skill compiler/runtime checks passed');
