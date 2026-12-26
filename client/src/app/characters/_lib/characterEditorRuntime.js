import {
  WEAPON_TYPES_KO,
  normalizeWeaponType,
  normalizeWeaponTypes,
} from '../../../utils/equipmentCatalog';
import { apiGet } from '../../../utils/api';
import { DEFAULT_ER_STATS, normalizeErStats } from '../../../utils/erStats';
import {
  CHARACTER_SKILL_SLOTS,
  createDefaultCompiledSkill,
  normalizeCharacterSkillMovementMode,
  normalizeCharacterSkillType,
  normalizeSupportTargetScope,
} from '../../../utils/characterSkillCompiler';
import { normalizeSupportedTacSkill } from '../../simulation/tacticalSkillTable';
import { normalizeUniqueResourceDefinition } from '../../simulation/_lib/uniqueResourceRuntime.js';
import { normalizeHungerTraits } from '../../../utils/hungerTraits.js';
import { HP_DAMAGE_PERCENT_UNIT, normalizeHpDamagePercent } from '../../../utils/characterSkillHpDamageUnit.js';
import { applyErSubjectPreset } from '../../../utils/erMeta.js';

const SKILL_LEVEL_COUNT = 5;

function cleanNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function normalizeSkillLevelArray(value, fallback = 0, opts = {}) {
  const raw = Array.isArray(value) ? value : String(value ?? '').split(/[,\s/]+/).filter(Boolean);
  const src = raw.length ? raw : [fallback];
  const out = [];
  for (let index = 0; index < SKILL_LEVEL_COUNT; index += 1) {
    const picked = src[index] ?? src[src.length - 1] ?? fallback;
    let number = cleanNumber(picked, fallback);
    if (opts.percent) number = normalizeHpDamagePercent(number, opts.percentUnit);
    out.push(opts.integer ? Math.round(number) : Number(number.toFixed(3)));
  }
  return out;
}

function normalizeCharacterSkillLevels(levels) {
  const src = levels && typeof levels === 'object' ? levels : {};
  return {
    q: Math.max(1, Math.min(5, Math.floor(cleanNumber(src.q, 1)))),
    w: Math.max(1, Math.min(5, Math.floor(cleanNumber(src.w, 1)))),
    e: Math.max(1, Math.min(5, Math.floor(cleanNumber(src.e, 1)))),
    r: Math.max(1, Math.min(5, Math.floor(cleanNumber(src.r, 1)))),
  };
}

function normalizeSkillSlot(slot) {
  const key = String(slot || 'q').trim().toLowerCase();
  return CHARACTER_SKILL_SLOTS.includes(key) ? key : 'q';
}

function cleanStatModifiers(statModifiers) {
  const src = statModifiers && typeof statModifiers === 'object' ? statModifiers : {};
  return Object.fromEntries(Object.entries(src)
    .map(([key, value]) => [key, cleanNumber(value, 0)])
    .filter(([, value]) => Number.isFinite(value) && value !== 0));
}

function cleanPctInput(value, fallback = 0) {
  const number = cleanNumber(value, fallback);
  if (number <= 0) return 0;
  return number > 1 ? number / 100 : number;
}

function createDefaultCharacterSkill(overrides = {}, slot = 'q') {
  const skillSlot = normalizeSkillSlot(overrides.slot || slot);
  return createDefaultCompiledSkill({ enabled: false, ...overrides, slot: skillSlot }, skillSlot);
}

function normalizeCharacterSkillForEditor(skills, slot = 'q') {
  const skillSlot = normalizeSkillSlot(slot);
  const raw = skills?.[skillSlot] && typeof skills[skillSlot] === 'object' ? skills[skillSlot] : {};
  const normalized = createDefaultCharacterSkill({
    enabled: raw.enabled === true,
    slot: skillSlot,
    type: normalizeCharacterSkillType(raw.type, skillSlot),
    trigger: String(raw.trigger || ''),
    name: String(raw.name || ''),
    sourceText: String(raw.sourceText || ''),
    cooldownSec: Math.max(skillSlot === 'passive' ? 0 : 1, cleanNumber(raw.cooldownSec, skillSlot === 'q' ? 7 : 12)),
    cooldownFixed: raw.cooldownFixed === true,
    resourceCost: skillSlot === 'passive' ? 0 : Math.max(0, cleanNumber(raw.resourceCost, 0)),
    resourceGain: skillSlot === 'passive' ? 0 : Math.max(0, cleanNumber(raw.resourceGain, 0)),
    recastWindowSec: Math.max(0, cleanNumber(raw.recastWindowSec, 0)),
    range: Math.max(0, cleanNumber(raw.range, 0)),
    includesMovement: skillSlot !== 'passive' && raw.includesMovement === true,
    movementMode: normalizeCharacterSkillMovementMode(raw.movementMode),
    movementDistance: skillSlot === 'passive' || raw.includesMovement !== true
      ? 0
      : Math.max(0, Math.min(10, cleanNumber(raw.movementDistance, 0))),
    damageType: ['basic', 'skill', 'true'].includes(raw.damageType) ? raw.damageType : 'skill',
    attackPowerScale: Math.max(0, cleanNumber(raw.attackPowerScale ?? raw.firstAttackPowerScale, 0)),
    secondAttackPowerScale: Math.max(0, cleanNumber(raw.secondAttackPowerScale, 0)),
    castDelaySec: Math.max(0, cleanNumber(raw.castDelaySec, 0)),
    recoveryDelaySec: Math.max(0, cleanNumber(raw.recoveryDelaySec, 0)),
    useCondition: String(raw.useCondition || 'auto'),
    targetPriority: String(raw.targetPriority || 'auto'),
    supportTargetScope: normalizeSupportTargetScope(raw.supportTargetScope),
    minExpectedDamage: Math.max(0, cleanNumber(raw.minExpectedDamage, 1)),
    minSplashTargets: Math.max(0, Math.floor(cleanNumber(raw.minSplashTargets, 0))),
    minCasterHpPct: cleanPctInput(raw.minCasterHpPct, 0),
    maxCasterHpPct: cleanPctInput(raw.maxCasterHpPct, 0),
    minTargetHpPct: cleanPctInput(raw.minTargetHpPct, 0),
    maxTargetHpPct: cleanPctInput(raw.maxTargetHpPct, 0),
    radius: Math.max(0, cleanNumber(raw.radius, 0)),
    durationSec: Math.max(0, cleanNumber(raw.durationSec, 0)),
    statusEffects: raw.statusEffects,
    hpDamagePercentUnit: HP_DAMAGE_PERCENT_UNIT,
    firstFlat: normalizeSkillLevelArray(raw.firstFlat, 0, { integer: true }),
    secondFlat: normalizeSkillLevelArray(raw.secondFlat, 0, { integer: true }),
    flatDamage: normalizeSkillLevelArray(raw.flatDamage ?? raw.firstFlat, 0, { integer: true }),
    maxHpPct: normalizeSkillLevelArray(raw.maxHpPct, 0, { percent: true, percentUnit: raw.hpDamagePercentUnit }),
    currentHpPct: normalizeSkillLevelArray(raw.currentHpPct, 0, { percent: true, percentUnit: raw.hpDamagePercentUnit }),
    secondMaxHpPct: normalizeSkillLevelArray(raw.secondMaxHpPct, 0, { percent: true, percentUnit: raw.hpDamagePercentUnit }),
    secondCurrentHpPct: normalizeSkillLevelArray(raw.secondCurrentHpPct, 0, { percent: true, percentUnit: raw.hpDamagePercentUnit }),
    heal: normalizeSkillLevelArray(raw.heal, 0, { integer: true }),
    shield: normalizeSkillLevelArray(raw.shield, 0, { integer: true }),
    firstSkillAmpScale: Math.max(0, cleanNumber(raw.firstSkillAmpScale, 0)),
    secondSkillAmpScale: Math.max(0, cleanNumber(raw.secondSkillAmpScale, 0)),
    skillAmpScale: Math.max(0, cleanNumber(raw.skillAmpScale ?? raw.firstSkillAmpScale, 0)),
    statModifiers: cleanStatModifiers(raw.statModifiers),
    tags: Array.isArray(raw.tags) ? raw.tags.map((tag) => String(tag || '').trim()).filter(Boolean).slice(0, 16) : [],
  }, skillSlot);
  if (skillSlot === 'q' && !raw.type) normalized.type = 'basic_attack_enhance';
  return normalized;
}

function createDefaultQSkill(overrides = {}) {
  return createDefaultCharacterSkill(overrides, 'q');
}

function normalizeQSkillForEditor(skills) {
  return normalizeCharacterSkillForEditor(skills, 'q');
}

function normalizeCharacterSkillsForEditor(skills) {
  return Object.fromEntries(CHARACTER_SKILL_SLOTS.map((slot) => [slot, normalizeCharacterSkillForEditor(skills, slot)]));
}

function normalizeCharacterEditorList(data) {
  return (Array.isArray(data) ? data : []).map((character) => {
    const weaponType = normalizeWeaponType(character?.weaponType);
    const configuredWeapons = normalizeWeaponTypes(character?.erWeapons);
    const erWeapons = configuredWeapons.length ? configuredWeapons : (weaponType ? [weaponType] : []);
    return {
      ...character,
      hungerTraits: normalizeHungerTraits(character?.hungerTraits),
      stats: normalizeErStats(character?.stats),
      weaponType: erWeapons[0] || weaponType,
      erWeapons,
      characterSkillLevels: normalizeCharacterSkillLevels(character?.characterSkillLevels),
      characterSkills: normalizeCharacterSkillsForEditor(character?.characterSkills),
      uniqueResource: normalizeUniqueResourceDefinition(character?.uniqueResource),
      goalGearTier: 6,
      tacticalSkill: normalizeSupportedTacSkill(character?.tacticalSkill),
    };
  });
}

function formatSaveMismatchMessage(mismatches) {
  const sample = (Array.isArray(mismatches) ? mismatches : [])
    .slice(0, 5)
    .map((mismatch) => `${mismatch.field}:${String(mismatch.id || '').slice(-6)}`)
    .join(', ');
  return `저장 후 서버 값이 요청 값과 어긋났습니다.${sample ? ` (${sample})` : ''}`;
}

function freshCharactersUrl() {
  return `/characters?view=editor&_fresh=${Date.now()}`;
}

async function loadCharactersAfterSave(result) {
  if (Array.isArray(result?.characters)) return result.characters;
  return apiGet(freshCharactersUrl(), { timeoutMs: 30000 });
}

function syncTokenCookie() {
  // HttpOnly session cookies are issued and cleared by the server.
}

function characterId(character) {
  return character?._id || character?.id;
}

function gearTierLabel() {
  return '초월';
}

// Preserve in-progress descriptions and invalid values for the existing save
// validator. A bulk enable must never normalize away an unfinished draft.
function enableAllCharacterSkills(skills = {}) {
  return { ...skills, ...Object.fromEntries(CHARACTER_SKILL_SLOTS.map(slot => [slot, {
    ...(skills?.[slot] || createDefaultCharacterSkill({}, slot)), enabled: true,
  }])) };
}

// Editable stats are the authored base, not a runtime actor. The actual roster
// applies preset stat bias once using the selected ruleset. Do not normalize or
// reverse-subtract here: old unmarked values may also be deliberate edits.
function applyErPresetForEditing(character) {
  const configured = applyErSubjectPreset(character, {
    replaceDefaultTactical: true, statBiasScale: 0, allowFallback: false, byName: true,
  });
  return configured === character ? character : { ...configured, stats: character.stats };
}

function createBlankCharacter(id) {
  return {
    id,
    name: '',
    gender: '여',
    stats: { ...DEFAULT_ER_STATS },
    image: null,
    previewImage: null,
    summary: '',
    weaponType: '',
    erWeapons: [],
    characterTemplateId: '',
    characterSkillCode: '',
    characterSkillLevel: 1,
    characterSkillLevels: { q: 1, w: 1, e: 1, r: 1 },
    characterSkills: normalizeCharacterSkillsForEditor(),
    uniqueResource: normalizeUniqueResourceDefinition(),
    goalGearTier: 6,
    tacticalSkill: normalizeSupportedTacSkill('블링크'),
  };
}

export {
  SKILL_LEVEL_COUNT,
  WEAPON_TYPES_KO,
  applyErPresetForEditing,
  characterId,
  cleanNumber,
  createBlankCharacter,
  createDefaultCharacterSkill,
  createDefaultQSkill,
  enableAllCharacterSkills,
  formatSaveMismatchMessage,
  gearTierLabel,
  loadCharactersAfterSave,
  normalizeCharacterEditorList,
  normalizeCharacterSkillLevels,
  normalizeCharacterSkillForEditor,
  normalizeCharacterSkillsForEditor,
  normalizeQSkillForEditor,
  normalizeSkillLevelArray,
  syncTokenCookie,
};
