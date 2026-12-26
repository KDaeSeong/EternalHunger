import { ER_SUBJECT_PRESETS } from '../../../utils/erMeta.js';
import { createDefaultCompiledSkill, ACTIVE_CHARACTER_SKILL_SLOTS,
  CHARACTER_ACTIVE_SKILL_TYPE_OPTIONS, SUPPORT_TARGET_SCOPE_OPTIONS,
  getCharacterSkillMovementError } from '../../../utils/characterSkillCompilerCore.js';
import { getCharacterStatusSkillError } from '../../../utils/characterStatusSkillDefinition.js';
import { GUEST_ARCHETYPES, buildGuestDefaultSkills } from '../../simulation/_lib/guestDefaultSkills.js';
import { getCharacterSkillDef } from '../../simulation/_lib/characterSkillDefinitionRuntime.js';
import { roleName } from './characterRoles.js';

export const QUICK_SETUP_OPTIONS = [
  ...GUEST_ARCHETYPES.map(row => ({ ...row, id: row.role, source: 'role', label: roleName(row.role) })),
  ...ER_SUBJECT_PRESETS.map(row => ({
    id: `subject/${row.code}`, source: 'subject', label: row.names[0],
    role: ({ skirmisher: 'duelist', trickster: 'scout', trapper: 'scout', sustain: 'bruiser' })[row.role] || row.role,
    weaponType: row.primaryWeapon, tacticalSkill: row.tacticalSkill,
  })),
];

export function quickSetupChoices(id) {
  const option = QUICK_SETUP_OPTIONS.find(row => row.id === id);
  if (!option) return [];
  const kit = buildGuestDefaultSkills(option.role);
  return [
    { key: 'erRole', label: '역할', text: roleName(option.role), value: option.role },
    { key: 'weaponType', label: '무기 1종', text: option.weaponType, value: option.weaponType },
    { key: 'tacticalSkill', label: '전술 스킬', text: option.tacticalSkill, value: option.tacticalSkill },
    ...ACTIVE_CHARACTER_SKILL_SLOTS.filter(slot => kit[slot]).map(slot => {
      const def = kit[slot];
      return { key: slot, label: slot.toUpperCase(), text: def.name, value: createDefaultCompiledSkill(def, slot) };
    }),
  ];
}

export function hasFixedWeapon(draft) {
  return Object.values(draft?.goalLoadouts || {}).some(row => Boolean(row?.weaponKey));
}

export function applyQuickSetup(draft, id, selected) {
  const patch = {};
  for (const { key, value } of quickSetupChoices(id)) {
    if (!selected.includes(key)) continue;
    if (key === 'weaponType' && hasFixedWeapon(draft)) continue;
    if (ACTIVE_CHARACTER_SKILL_SLOTS.includes(key)) {
      patch.characterSkills ||= { ...draft.characterSkills };
      patch.characterSkills[key] = value;
    } else {
      patch[key] = value;
      if (key === 'weaponType') patch.erWeapons = [value];
    }
  }
  return patch;
}

const anyPositive = (...values) => values.flat().some(value => Number(value) > 0);
const valueLabel = (options, value) => options.find(row => row.value === value)?.label;
const damageNames = { skill: '스킬 피해', basic: '기본 공격 피해', true: '고정 피해' };

// Use the normalized in-game definition. The description itself is never an
// executable effect. The player must compile or enter supported values first.
export function describeSkillSupport(skill = {}, slot = 'q', resource = {}) {
  if (!skill.enabled) return { details: ['사용 중지 · 추천 기술이 자동으로 채워지지 않습니다.'], warnings: [] };
  const warnings = [getCharacterStatusSkillError(skill, slot), getCharacterSkillMovementError(skill, slot)].filter(Boolean);
  const def = getCharacterSkillDef({ localProfile: true, characterSkills: { [slot]: skill } }, slot);
  if (!def) return { details: [], warnings: warnings.length ? warnings : ['기술 이름과 효과를 입력해 주세요.'] };
  if (slot === 'passive') {
    const count = Object.keys(def.statModifiers || {}).length;
    if (!count) warnings.push('패시브 능력치가 비어 있습니다.');
    return { details: [`항상 적용 · 능력치 ${count}종 · 시전·자원 소비 없음`], warnings };
  }
  const support = ['heal_skill', 'shield_skill', 'support_skill'].includes(def.type);
  const enhanced = def.type === 'basic_attack_enhance';
  const target = support ? valueLabel(SUPPORT_TARGET_SCOPE_OPTIONS, def.supportTargetScope) : '적';
  const hasSecond = anyPositive(def.secondFlat, def.secondMaxHpPct, def.secondCurrentHpPct, def.secondSkillAmpScale);
  const recast = enhanced && def.recastWindowSec > 0 && hasSecond;
  const details = [
    [valueLabel(CHARACTER_ACTIVE_SKILL_TYPE_OPTIONS, def.type), target, !support && damageNames[def.damageType],
      recast ? `${def.recastWindowSec}초 안에 최대 2회` : '1회'].filter(Boolean).join(' · '),
    [def.range ? `사거리 ${def.range}m` : '기본 사거리', def.radius && !support ? `반경 ${def.radius}m` : '단일 대상',
      `소비 ${def.resourceCost} / 획득 ${def.resourceGain}`, `기본 재사용 ${def.cooldownSec}초`].join(' · '),
  ];
  if (def.maxTargetHpPct > 0) details.push(`대상 체력 ${Number((100 * def.maxTargetHpPct).toFixed(1))}% 이하`);
  if (def.maxCasterHpPct > 0) details.push(`시전자 체력 ${Number((100 * def.maxCasterHpPct).toFixed(1))}% 이하`);
  if (def.includesMovement) details.push(`${def.movementMode === 'away_from_target' ? '후퇴' : '돌진'} ${def.movementDistance}m · 같은 전장 안에서 발동`);
  if (def.shield.some(Boolean)) details.push(`보호막 ${def.durationSec || 2}초`);
  if (enhanced) details.push(`강화 대기 ${Math.max(1, def.durationSec || 5)}초 · 다음 기본 공격에 적용`);
  for (const status of def.statusEffects) {
    details.push([status.name, status.target === 'self' ? '자신' : '기술 대상', status.durationSec ? `${status.durationSec}초` : '즉시'].join(' · '));
  }
  if ((def.recastWindowSec > 0 || hasSecond) && !recast) warnings.push('재발동은 기본 공격 강화에 재발동 시간과 2차 피해를 모두 지정해야 합니다.');
  if (support && def.radius > 0) warnings.push('지원 기술은 반경을 늘려도 한 대상에게만 적용됩니다.');
  if (!resource.enabled && (def.resourceCost || def.resourceGain)) warnings.push('고유 자원을 먼저 켜 주세요.');
  if (resource.enabled && def.resourceCost > resource.maxValue) warnings.push('소비량이 자원 최대치를 초과해 시전할 수 없습니다.');
  for (const [key, label] of [['range', '사거리'], ['radius', '반경'], ['durationSec', '유지 시간'], ['recastWindowSec', '재발동 시간'],
    ['cooldownSec', '재사용 시간'], ['castDelaySec', '선딜'], ['recoveryDelaySec', '후딜'], ['movementDistance', '이동 거리']]) {
    if (Number(skill[key]) > def[key]) warnings.push(`${label}은 경기에서 최대 ${def[key]}까지 적용됩니다.`);
  }
  return { details, warnings };
}
