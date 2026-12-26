import {
  CHARACTER_ACTIVE_SKILL_TYPE_OPTIONS,
  CHARACTER_SKILL_MOVEMENT_MODE_OPTIONS,
  CHARACTER_SKILL_SLOT_LABELS,
  CHARACTER_SKILL_SLOTS,
  SUPPORT_TARGET_SCOPE_OPTIONS,
  normalizeCharacterSkillType,
  normalizeCharacterSkillMovementMode,
  normalizeSupportTargetScope,
} from '../../../utils/characterSkillCompiler';
import {
  SKILL_LEVEL_COUNT,
  cleanNumber,
  normalizeSkillLevelArray,
} from '../_lib/characterEditorRuntime';

import CharacterStatusEffectFields from './CharacterStatusEffectFields';

const LEVEL_FIELDS = [
  ['firstFlat', '1차 피해', 1],
  ['currentHpPct', '1차 현재 체력 %', 0.001],
  ['maxHpPct', '1차 최대 체력 %', 0.001],
  ['secondFlat', '재발동 피해', 1],
  ['secondCurrentHpPct', '재발동 현재 체력 %', 0.001],
  ['secondMaxHpPct', '재발동 최대 체력 %', 0.001],
  ['heal', '회복량', 1],
  ['shield', '보호막', 1],
];

const PASSIVE_STAT_FIELDS = [
  ['maxHp', '체력', 1],
  ['attackPower', '공격력', 0.5],
  ['skillAmp', '스킬증폭', 0.5],
  ['defense', '방어력', 0.5],
  ['attackRange', '사정거리', 0.1],
  ['sightRange', '시야', 0.1],
  ['moveSpeed', '이동 속도 (m/s)', 0.1],
  ['attackSpeed', '공격속도', 0.01],
  ['cooldownReduction', '쿨다운 감소 (0.1 = 10%)', 0.01],
  ['ultimateCooldownReduction', '궁극기 쿨다운 감소 (0.1 = 10%)', 0.01],
  ['tacticalCooldownReduction', '전술 스킬 쿨다운 감소 (0.1 = 10%)', 0.01],
  ['ccDurationReduction', '방해 효과 저항 (0.1 = 10%)', 0.01],
  ['slowDurationReduction', '둔화 지속 시간 감소 (0.1 = 10%)', 0.01],
];

const TARGET_PRIORITY_OPTIONS = [
  ['auto', '자동'],
  ['damage', '피해량'],
  ['killable', '처치 가능'],
  ['lowest_hp', '낮은 체력'],
  ['highest_max_hp', '높은 최대 체력'],
  ['cluster', '광역 가치'],
];

const USE_CONDITION_OPTIONS = [
  ['auto', '자동'],
  ['harass', '견제'],
  ['finish', '마무리'],
  ['defensive', '방어적'],
];

export function normalizeSkillSlot(slot) {
  const key = String(slot || 'q').trim().toLowerCase();
  return CHARACTER_SKILL_SLOTS.includes(key) ? key : 'q';
}

export function skillPlaceholder(slot) {
  if (slot === 'passive') {
    return '패시브: 공격력 +10, 스킬증폭 +15, 시야 +1';
  }
  return `${CHARACTER_SKILL_SLOT_LABELS[slot]}: 적 1인에게 10/20/30/40/50 피해, 쿨타임 7초, 5초 안에 다시 발동하면 20/30/40/50/60 피해, 범위 1, 대상 현재 체력의 1/1/2/2/3% 추가 피해`;
}

export function CharacterActiveSkillFields({
  disabled,
  onUpdateSkill,
  onUpdateSkillLevelValue,
  skill = {},
  slot,
}) {
  const skillType = normalizeCharacterSkillType(skill.type, slot);
  const primaryAmpLabel = skillType === 'heal_skill'
    ? '회복 스증 계수'
    : skillType === 'shield_skill'
      ? '보호막 스증 계수'
      : '1차 스증 계수';
  const supportsRecastAmp = skillType !== 'heal_skill' && skillType !== 'shield_skill';
  // 기존 캐릭터와 간편 설정은 flatDamage만 가진 경우도 있어 실제 1차 피해를 기준으로 편집한다.
  const flatDamage = normalizeSkillLevelArray(skill.flatDamage, 0, { integer: true });
  const firstDamage = normalizeSkillLevelArray(skill.firstFlat, 0, { integer: true })
    .map((value, index) => Math.max(0, value, flatDamage[index]));
  const primaryAmp = supportsRecastAmp
    ? skill.skillAmpScale || skill.firstSkillAmpScale || 0
    : skill.skillAmpScale ?? skill.firstSkillAmpScale ?? 0;

  function updateLevel(field, index, value) {
    if (field !== 'firstFlat') return onUpdateSkillLevelValue(slot, field, index, value);
    const next = [...firstDamage];
    next[index] = Math.max(0, cleanNumber(value, 0));
    onUpdateSkill(slot, field, next);
  }

  return (
    <>
      <div className="character-skill-inline-grid">
        <label>
          타입
          <select
            value={normalizeCharacterSkillType(skill.type, slot)}
            onChange={(event) => onUpdateSkill(slot, 'type', event.target.value)}
            disabled={disabled}
          >
            {CHARACTER_ACTIVE_SKILL_TYPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>

        <label>
          쿨타임(초)
          <input
            type="number"
            min="1"
            step="0.5"
            value={skill.cooldownSec ?? 7}
            onChange={(event) => onUpdateSkill(slot, 'cooldownSec', Math.max(1, cleanNumber(event.target.value, 7)))}
            disabled={disabled}
          />
        </label>

        <label>
          재발동 시간(초)
          <input
            type="number"
            min="0"
            step="0.5"
            value={skill.recastWindowSec ?? 0}
            onChange={(event) => onUpdateSkill(slot, 'recastWindowSec', Math.max(0, cleanNumber(event.target.value, 0)))}
            disabled={disabled}
          />
        </label>

        <label className="character-skill-inline-toggle">
          <input
            type="checkbox"
            checked={skill.cooldownFixed === true}
            onChange={(event) => onUpdateSkill(slot, 'cooldownFixed', event.target.checked)}
            disabled={disabled}
          />
          쿨다운 고정
        </label>

        <label>
          고유 자원 소비
          <input
            type="number"
            min="0"
            max="10000"
            step="1"
            value={skill.resourceCost ?? 0}
            onChange={(event) => onUpdateSkill(slot, 'resourceCost', Math.max(0, cleanNumber(event.target.value, 0)))}
            disabled={disabled}
          />
        </label>

        <label>
          발동 성공 시 획득
          <input
            type="number"
            min="0"
            max="10000"
            step="1"
            value={skill.resourceGain ?? 0}
            onChange={(event) => onUpdateSkill(slot, 'resourceGain', Math.max(0, cleanNumber(event.target.value, 0)))}
            disabled={disabled}
          />
        </label>

        <label>
          광역 범위
          <input
            type="number"
            min="0"
            step="0.5"
            value={skill.radius ?? 0}
            onChange={(event) => onUpdateSkill(slot, 'radius', Math.max(0, cleanNumber(event.target.value, 0)))}
            disabled={disabled}
          />
        </label>
      </div>

      <div className="character-skill-inline-grid">
        <label className="character-skill-inline-toggle">
          <input
            type="checkbox"
            checked={skill.includesMovement === true}
            onChange={(event) => {
              const enabled = event.target.checked;
              onUpdateSkill(slot, 'includesMovement', enabled);
              if (enabled && !(Number(skill.movementDistance) > 0)) onUpdateSkill(slot, 'movementDistance', 3);
            }}
            disabled={disabled}
          />
          실제 좌표 이동
        </label>

        {skill.includesMovement ? (
          <>
            <label>
              이동 방향
              <select
                value={normalizeCharacterSkillMovementMode(skill.movementMode)}
                onChange={(event) => onUpdateSkill(slot, 'movementMode', event.target.value)}
                disabled={disabled}
              >
                {CHARACTER_SKILL_MOVEMENT_MODE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>

            <label>
              이동 거리(m)
              <input
                type="number"
                min="0.1"
                max="10"
                step="0.1"
                value={skill.movementDistance ?? 3}
                onChange={(event) => onUpdateSkill(slot, 'movementDistance', Math.max(0, cleanNumber(event.target.value, 0)))}
                disabled={disabled}
              />
            </label>
          </>
        ) : null}
      </div>
      <small>이동은 스킬이 실제 발동할 때 같은 지역·전장 안에서 적용됩니다. 돌진은 대상을 넘지 않고, 후퇴는 24m 전장 경계에서 멈춥니다.</small>

      <div className="character-skill-inline-grid">
        <label>
          사거리
          <input
            type="number"
            min="0"
            step="0.1"
            value={skill.range ?? 0}
            onChange={(event) => onUpdateSkill(slot, 'range', Math.max(0, cleanNumber(event.target.value, 0)))}
            disabled={disabled}
          />
        </label>

        <label>
          선딜(초)
          <input
            type="number"
            min="0"
            step="0.05"
            value={skill.castDelaySec ?? 0}
            onChange={(event) => onUpdateSkill(slot, 'castDelaySec', Math.max(0, cleanNumber(event.target.value, 0)))}
            disabled={disabled}
          />
        </label>

        <label>
          후딜(초)
          <input
            type="number"
            min="0"
            step="0.05"
            value={skill.recoveryDelaySec ?? 0}
            onChange={(event) => onUpdateSkill(slot, 'recoveryDelaySec', Math.max(0, cleanNumber(event.target.value, 0)))}
            disabled={disabled}
          />
        </label>

        <label>
          대상 AI
          <select
            value={skill.targetPriority || 'auto'}
            onChange={(event) => onUpdateSkill(slot, 'targetPriority', event.target.value)}
            disabled={disabled}
          >
            {TARGET_PRIORITY_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
      </div>

      <div className="character-skill-inline-grid">
        <label>
          지원 대상
          <select
            value={normalizeSupportTargetScope(skill.supportTargetScope)}
            onChange={(event) => onUpdateSkill(slot, 'supportTargetScope', event.target.value)}
            disabled={disabled}
          >
            {SUPPORT_TARGET_SCOPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>

        <label>
          사용 조건
          <select
            value={skill.useCondition || 'auto'}
            onChange={(event) => onUpdateSkill(slot, 'useCondition', event.target.value)}
            disabled={disabled}
          >
            {USE_CONDITION_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>

        <label>
          최소 기대 피해
          <input
            type="number"
            min="0"
            step="1"
            value={skill.minExpectedDamage ?? 1}
            onChange={(event) => onUpdateSkill(slot, 'minExpectedDamage', Math.max(0, cleanNumber(event.target.value, 1)))}
            disabled={disabled}
          />
        </label>

        <label>
          최소 광역 대상
          <input
            type="number"
            min="0"
            step="1"
            value={skill.minSplashTargets ?? 0}
            onChange={(event) => onUpdateSkill(slot, 'minSplashTargets', Math.max(0, Math.floor(cleanNumber(event.target.value, 0))))}
            disabled={disabled}
          />
        </label>
      </div>

      <CharacterStatusEffectFields skill={skill} slot={slot} disabled={disabled} onUpdateSkill={onUpdateSkill} />

      {LEVEL_FIELDS.map(([field, label, step]) => (
        <div className="character-skill-level-editor" key={`${slot}-${field}`}>
          <span>{label}</span>
          <div className="character-skill-level-grid">
            {Array.from({ length: SKILL_LEVEL_COUNT }).map((_, index) => (
              <label key={`${field}-${index}`}>
                Lv.{index + 1}
                <input
                  type="number"
                  min="0"
                  step={String(step)}
                  value={field === 'firstFlat' ? firstDamage[index] : skill?.[field]?.[index] ?? 0}
                  onChange={(event) => updateLevel(field, index, event.target.value)}
                  disabled={disabled}
                />
              </label>
            ))}
          </div>
        </div>
      ))}

      <div className="character-skill-inline-grid">
        <label>
          {primaryAmpLabel}
          <input
            type="number"
            min="0"
            step="0.05"
            value={primaryAmp}
            onChange={(event) => onUpdateSkill(slot, 'firstSkillAmpScale', Math.max(0, cleanNumber(event.target.value, 0)))}
            disabled={disabled}
          />
        </label>

        {supportsRecastAmp ? (
          <label>
            재발동 스증 계수
            <input
              type="number"
              min="0"
              step="0.05"
              value={skill.secondSkillAmpScale ?? 0}
              onChange={(event) => onUpdateSkill(slot, 'secondSkillAmpScale', Math.max(0, cleanNumber(event.target.value, 0)))}
              disabled={disabled}
            />
          </label>
        ) : null}
      </div>
    </>
  );
}

export function CharacterPassiveSkillFields({
  disabled,
  onUpdateSkill,
  skill = {},
  slot,
}) {
  const updatePassiveStat = (stat, value) => {
    onUpdateSkill(slot, 'statModifiers', {
      ...(skill.statModifiers || {}),
      [stat]: cleanNumber(value, 0),
    });
  };

  return (
    <div className="character-skill-level-editor">
      <span>패시브 스탯</span>
      <div className="character-skill-level-grid passive">
        {PASSIVE_STAT_FIELDS.map(([field, label, step]) => (
          <label key={field}>
            {label}
            <input
              type="number"
              step={String(step)}
              value={skill.statModifiers?.[field] ?? 0}
              onChange={(event) => updatePassiveStat(field, event.target.value)}
              disabled={disabled}
            />
          </label>
        ))}
      </div>
    </div>
  );
}
