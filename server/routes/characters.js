// server/routes/characters.js
const express = require('express');
const router = express.Router();
const Character = require('../models/Characters');
const Item = require('../models/Item');
const { buildItemNameMap, normalizeInventory } = require('../utils/inventory');
const { scopedFilter } = require('../utils/requestScope');
const { verifyToken } = require('../middleware/authMiddleware'); // ★ 추가
const mongoose = require('mongoose');
const { normalizeHungerTraits } = require('../utils/hungerTraits');

// 모든 요청에 대해 토큰 검증
router.use(verifyToken);

const SAVE_FIELDS = [
  'name',
  'previewImage',
  'summary',
  'hungerTraits',
  'gender',
  'weaponType',
  'characterTemplateId',
  'characterSkillCode',
  'characterSkillLevel',
  'characterSkillLevels',
  'characterSkills',
  'uniqueResource',
  'goalGearTier',
  'tacticalSkill',
  'tacticalSkillLevel',
  'erSubject',
  'erRole',
  'erTrait',
  'erWeapons',
  'goalLoadouts',
  'stats',
  'inventory',
  'specialSkill',
  // `records` is server-owned: only POST /api/game/end may change it.
];

const SIMPLE_VERIFY_FIELDS = [
  'name',
  'previewImage',
  'summary',
  'gender',
  'weaponType',
  'characterTemplateId',
  'characterSkillCode',
  'characterSkillLevel',
  'goalGearTier',
  'tacticalSkill',
  'tacticalSkillLevel',
  'erSubject',
  'erRole',
  'erTrait',
];

const DEFAULT_STATS = {
  maxHp: 100,
  hpGrowth: 4,
  attackPower: 24,
  attackPowerGrowth: 1.4,
  skillAmp: 0,
  skillAmpGrowth: 1.1,
  defense: 14,
  defenseGrowth: 0.8,
  attackSpeed: 0.72,
  attackSpeedGrowth: 0.015,
  attackRange: 1.5,
  sightRange: 8,
  cooldownReduction: 0,
  ultimateCooldownReduction: 0,
  tacticalCooldownReduction: 0,
};
const STAT_KEYS = Object.keys(DEFAULT_STATS);
const LOADOUT_TIERS = ['hero', 'legend', 'transcend'];
const LOADOUT_KEYS = ['weaponKey', 'headKey', 'clothesKey', 'armKey', 'shoesKey'];
const ACTIVE_SKILL_SLOTS = ['q', 'w', 'e', 'r'];
const CHARACTER_SKILL_SLOTS = [...ACTIVE_SKILL_SLOTS, 'passive'];
const SKILL_LEVEL_ARRAY_FIELDS = [
  'firstFlat',
  'secondFlat',
  'flatDamage',
  'maxHpPct',
  'currentHpPct',
  'secondMaxHpPct',
  'secondCurrentHpPct',
  'heal',
  'shield',
];
const SUPPORTED_TAC_SKILLS = new Set([
  '블링크',
  '치유의 바람',
  '붉은 폭풍',
  '스트라이더 A-13',
  '퀘이크',
  '프로토콜 위반',
  '초월',
  '아티팩트',
  '무효화',
  '강한 결속',
  '진실의 칼날',
  '라이트 윙',
  '리펄서 미사일',
  '플라즈마 대시',
]);
const TAC_SKILL_REPLACEMENTS = {
  '라이트닝 쉴드': '초월',
  '블래스터': '진실의 칼날',
  '블래스터 탄환': '진실의 칼날',
  '거짓 서약': '진실의 칼날',
  '빛의 수호': '라이트 윙',
  '아스테니아': '플라즈마 대시',
  '부착 / 추적': '블링크',
  '부착/추적': '블링크',
  '힘껏펀치': '퀘이크',
  '임펄스': '블링크',
  '메테오': '진실의 칼날',
  '중력장': '퀘이크',
  '롤링썬더': '스트라이더 A-13',
};
const TAC_SKILL_ALIASES = {
  blink: '블링크',
  'healing wind': '치유의 바람',
  healingwind: '치유의 바람',
  'red storm': '붉은 폭풍',
  'electric shift': '붉은 폭풍',
  'lightning shield': '라이트닝 쉴드',
  shield: '라이트닝 쉴드',
  '스트라이더 - A13': '스트라이더 A-13',
  '스트라이더-A13': '스트라이더 A-13',
  '스트라이더 A13': '스트라이더 A-13',
  'strider a13': '스트라이더 A-13',
  'strider a-13': '스트라이더 A-13',
  strider: '스트라이더 A-13',
  blaster: '블래스터',
  quake: '퀘이크',
  'protocol violation': '프로토콜 위반',
  'false oath': '거짓 서약',
  artifact: '아티팩트',
  nullification: '무효화',
  transcendence: '초월',
  'wings of light': '라이트 윙',
  'light wing': '라이트 윙',
  'repulsor missiles': '리펄서 미사일',
  'plasma dash': '플라즈마 대시',
  asthenia: '아스테니아',
  'attach track': '블링크',
  'attach / track': '블링크',
  impulse: '블링크',
  meteor: '진실의 칼날',
  gravity: '퀘이크',
  'gravity field': '퀘이크',
  'rolling thunder': '스트라이더 A-13',
};

function parseCharacterSaveBody(body) {
  const parsed = (typeof body === 'string') ? (() => { try { return JSON.parse(body); } catch { return null; } })() : body;
  if (Array.isArray(parsed)) return parsed;
  if (Array.isArray(parsed?.characters)) return parsed.characters;
  return null;
}

// Deletions are explicit. Older clients sent the whole list and the server
// deleted every character missing from it, so a stale tab could wipe others.
function parseCharacterDeleteRequest(body) {
  const parsed = (typeof body === 'string') ? (() => { try { return JSON.parse(body); } catch { return null; } })() : body;
  const source = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  const deletedIds = (Array.isArray(source.deletedIds) ? source.deletedIds : [])
    .map((id) => String(id || '').trim())
    .filter((id) => mongoose.Types.ObjectId.isValid(id));
  return { deletedIds: [...new Set(deletedIds)], replaceAll: source.replaceAll === true };
}

function pickCharacterSavePayload(raw, itemNameMap) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  const id = String(src._id || '').trim();
  if (id && mongoose.Types.ObjectId.isValid(id)) out._id = id;

  for (const field of SAVE_FIELDS) {
    if (src[field] !== undefined) out[field] = src[field];
  }

  out.goalGearTier = 6;
  if (out.inventory) out.inventory = normalizeInventory(out.inventory, itemNameMap, { merge: true });
  if (out.tacticalSkill !== undefined) out.tacticalSkill = normalizeTacticalSkill(out.tacticalSkill);
  if (out.uniqueResource !== undefined) out.uniqueResource = cleanComparableUniqueResource(out.uniqueResource);
  if (out.characterSkills !== undefined) out.characterSkills = cleanComparableCharacterSkills(out.characterSkills);
  if (out.hungerTraits !== undefined) out.hungerTraits = normalizeHungerTraits(out.hungerTraits);
  return out;
}

function normalizeTacticalSkill(value) {
  const raw = String(value || '').trim();
  if (!raw) return '블링크';
  if (SUPPORTED_TAC_SKILLS.has(raw)) return raw;
  const replaced = TAC_SKILL_REPLACEMENTS[raw];
  if (replaced && SUPPORTED_TAC_SKILLS.has(replaced)) return replaced;
  const key = raw.toLowerCase().replace(/\s+/g, ' ').trim();
  const alias = TAC_SKILL_ALIASES[raw] || TAC_SKILL_ALIASES[key] || TAC_SKILL_ALIASES[key.replace(/[-_]/g, ' ')];
  const aliasReplacement = TAC_SKILL_REPLACEMENTS[alias] || alias;
  return SUPPORTED_TAC_SKILLS.has(aliasReplacement) ? aliasReplacement : '블링크';
}

function getCharacterResourceError(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  if (source.hungerTraits !== undefined && (!Array.isArray(source.hungerTraits) || source.hungerTraits.length > 32
    || source.hungerTraits.some((key) => typeof key !== 'string' || !/^[a-z][a-z0-9_]{0,63}$/.test(key.trim().toLowerCase())))) {
    return '헝거게임 특성은 올바른 특성 키 32개 이내로 입력해 주세요.';
  }
  const resource = source.uniqueResource && typeof source.uniqueResource === 'object' ? source.uniqueResource : {};
  if (resource.enabled === true) {
    const maxValue = Number(resource.maxValue);
    const startValue = Number(resource.startValue);
    const regenPerSec = Number(resource.regenPerSec);
    if (!String(resource.name || '').trim()) return '고유 자원 이름을 입력해 주세요.';
    if (!Number.isFinite(maxValue) || maxValue < 1 || maxValue > 10000) return '고유 자원 최대치는 1~10000이어야 합니다.';
    if (!Number.isFinite(startValue) || startValue < 0 || startValue > maxValue) return '고유 자원 시작치는 0 이상 최대치 이하여야 합니다.';
    if (!Number.isFinite(regenPerSec) || regenPerSec < 0 || regenPerSec > 100) return '고유 자원 초당 회복은 0~100이어야 합니다.';
  }
  for (const slot of CHARACTER_SKILL_SLOTS) {
    const skill = source.characterSkills?.[slot];
    if (!skill || skill.enabled !== true) continue;
    const cost = Number(skill.resourceCost || 0);
    const gain = Number(skill.resourceGain || 0);
    if (slot === 'passive' && (cost > 0 || gain > 0)) return '패시브 슬롯에는 고유 자원 소비·획득을 설정할 수 없습니다.';
    if (!Number.isFinite(cost) || !Number.isFinite(gain) || cost < 0 || gain < 0 || cost > 10000 || gain > 10000) {
      return `${slot.toUpperCase()}의 고유 자원 소비·획득은 0~10000이어야 합니다.`;
    }
    if (resource.enabled !== true && (cost > 0 || gain > 0)) return `${slot.toUpperCase()}의 고유 자원 설정과 자원 사용 여부가 맞지 않습니다.`;
    const rawDistance = Number(skill.movementDistance || 0);
    if (slot === 'passive' && (skill.includesMovement === true || rawDistance > 0)) return '패시브 슬롯에는 이동을 설정할 수 없습니다.';
    if (slot !== 'passive' && skill.includesMovement === true) {
      if (!['toward_target', 'away_from_target'].includes(String(skill.movementMode || ''))) {
        return `${slot.toUpperCase()}의 이동 방향이 올바르지 않습니다.`;
      }
      if (!Number.isFinite(rawDistance) || rawDistance <= 0 || rawDistance > 10) {
        return `${slot.toUpperCase()}의 이동 거리는 0보다 크고 10m 이하여야 합니다.`;
      }
    }
  }
  return '';
}

function cleanComparableString(value, fallback = '') {
  if (value === undefined || value === null) return fallback;
  return String(value);
}

function cleanComparableNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function cleanComparableStats(stats) {
  const src = stats && typeof stats === 'object' ? stats : {};
  const out = {};
  for (const key of STAT_KEYS) out[key] = cleanComparableNumber(src[key], DEFAULT_STATS[key] || 0);
  return out;
}

function cleanComparableLoadouts(loadouts) {
  const src = loadouts && typeof loadouts === 'object' ? loadouts : {};
  const out = {};
  for (const tier of LOADOUT_TIERS) {
    const tierSrc = src[tier] && typeof src[tier] === 'object' ? src[tier] : {};
    out[tier] = {};
    for (const key of LOADOUT_KEYS) out[tier][key] = cleanComparableString(tierSrc[key], '');
  }
  return out;
}

function cleanComparableSkillLevels(levels) {
  const src = levels && typeof levels === 'object' ? levels : {};
  const out = {};
  for (const key of ['q', 'w', 'e', 'r']) {
    out[key] = Math.max(1, Math.min(5, cleanComparableNumber(src[key], 1)));
  }
  return out;
}

function cleanComparableLevelArray(value, fallback = 0) {
  const raw = Array.isArray(value)
    ? value
    : String(value ?? '').split(/[,\s/]+/).filter(Boolean);
  const src = raw.length ? raw : [fallback];
  const out = [];
  for (let i = 0; i < 5; i += 1) {
    const picked = src[i] ?? src[src.length - 1] ?? fallback;
    out.push(cleanComparableNumber(picked, fallback));
  }
  return out;
}

function cleanComparableSkillStatModifiers(statModifiers) {
  const src = statModifiers && typeof statModifiers === 'object' ? statModifiers : {};
  const out = {};
  for (const key of STAT_KEYS) {
    const value = cleanComparableNumber(src[key], 0);
    if (value !== 0) out[key] = value;
  }
  return out;
}

function cleanComparablePctInput(value, fallback = 0) {
  const n = cleanComparableNumber(value, fallback);
  if (n <= 0) return 0;
  return n > 1 ? n / 100 : n;
}

function cleanComparableUniqueResource(value) {
  const src = value && typeof value === 'object' ? value : {};
  const maxValue = Math.max(1, Math.min(10000, cleanComparableNumber(src.maxValue, 100)));
  return {
    enabled: src.enabled === true,
    name: (cleanComparableString(src.name, '고유 자원').trim().slice(0, 30) || '고유 자원'),
    maxValue,
    startValue: Math.max(0, Math.min(maxValue, cleanComparableNumber(src.startValue, 0))),
    regenPerSec: Math.max(0, Math.min(100, cleanComparableNumber(src.regenPerSec, 0))),
  };
}

function cleanComparableStatusEffects(value) {
  return (Array.isArray(value) ? value : []).slice(0, 4).map((raw) => ({
    name: cleanComparableString(raw?.name, ''),
    target: raw?.target === 'self' ? 'self' : 'target',
    durationSec: Math.max(0, cleanComparableNumber(raw?.durationSec, 0)),
    ...(raw && Object.prototype.hasOwnProperty.call(raw, 'wakeDamagePct')
      ? { wakeDamagePct: Math.max(0, Math.min(1, cleanComparableNumber(raw.wakeDamagePct, 0))) } : {}),
    ...(raw && Object.prototype.hasOwnProperty.call(raw, 'moveSpeedBonus')
      ? { moveSpeedBonus: Math.max(-0.75, Math.min(0, cleanComparableNumber(raw.moveSpeedBonus, 0))) } : {}),
  })).filter((effect) => effect.name);
}

function cleanComparableCharacterSkill(raw, slot) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const isPassive = slot === 'passive';
  const defaultType = isPassive ? 'passive_stat' : slot === 'q' ? 'basic_attack_recast' : 'combat_effect';
  const defaultCooldown = slot === 'r' ? 60 : slot === 'e' ? 18 : slot === 'w' ? 12 : slot === 'q' ? 7 : 0;
  const includesMovement = !isPassive && src.includesMovement === true;
  const out = {
    enabled: src.enabled === true,
    slot,
    type: cleanComparableString(src.type, defaultType) || defaultType,
    trigger: cleanComparableString(src.trigger, isPassive ? 'always' : 'basic_attack') || (isPassive ? 'always' : 'basic_attack'),
    name: cleanComparableString(src.name, ''),
    sourceText: cleanComparableString(src.sourceText, ''),
    cooldownSec: Math.max(isPassive ? 0 : 1, cleanComparableNumber(src.cooldownSec, defaultCooldown)),
    cooldownFixed: src.cooldownFixed === true,
    resourceCost: isPassive ? 0 : Math.max(0, Math.min(10000, cleanComparableNumber(src.resourceCost, 0))),
    resourceGain: isPassive ? 0 : Math.max(0, Math.min(10000, cleanComparableNumber(src.resourceGain, 0))),
    recastWindowSec: Math.max(0, cleanComparableNumber(src.recastWindowSec, slot === 'q' ? 5 : 0)),
    range: Math.max(0, cleanComparableNumber(src.range, 0)),
    includesMovement,
    movementMode: includesMovement && src.movementMode === 'away_from_target' ? 'away_from_target' : 'toward_target',
    movementDistance: includesMovement ? Math.max(0, Math.min(10, cleanComparableNumber(src.movementDistance, 0))) : 0,
    damageType: ['basic', 'skill', 'true'].includes(src.damageType) ? src.damageType : 'skill',
    attackPowerScale: Math.max(0, cleanComparableNumber(src.attackPowerScale ?? src.firstAttackPowerScale, 0)),
    secondAttackPowerScale: Math.max(0, cleanComparableNumber(src.secondAttackPowerScale, 0)),
    castDelaySec: Math.max(0, cleanComparableNumber(src.castDelaySec, 0)),
    recoveryDelaySec: Math.max(0, cleanComparableNumber(src.recoveryDelaySec, 0)),
    useCondition: cleanComparableString(src.useCondition, 'auto') || 'auto',
    targetPriority: cleanComparableString(src.targetPriority, 'auto') || 'auto',
    supportTargetScope: ['self', 'ally', 'team'].includes(String(src.supportTargetScope || '').toLowerCase())
      ? String(src.supportTargetScope).toLowerCase()
      : 'auto',
    minExpectedDamage: Math.max(0, cleanComparableNumber(src.minExpectedDamage, 1)),
    minSplashTargets: Math.max(0, Math.floor(cleanComparableNumber(src.minSplashTargets, 0))),
    minCasterHpPct: cleanComparablePctInput(src.minCasterHpPct, 0),
    maxCasterHpPct: cleanComparablePctInput(src.maxCasterHpPct, 0),
    minTargetHpPct: cleanComparablePctInput(src.minTargetHpPct, 0),
    maxTargetHpPct: cleanComparablePctInput(src.maxTargetHpPct, 0),
    radius: Math.max(0, cleanComparableNumber(src.radius, 0)),
    durationSec: Math.max(0, cleanComparableNumber(src.durationSec, 0)),
    statusEffects: cleanComparableStatusEffects(src.statusEffects),
    ...(src.hpDamagePercentUnit === 'percent' ? { hpDamagePercentUnit: 'percent' } : {}),
    firstSkillAmpScale: Math.max(0, cleanComparableNumber(src.firstSkillAmpScale, 0)),
    secondSkillAmpScale: Math.max(0, cleanComparableNumber(src.secondSkillAmpScale, 0)),
    skillAmpScale: Math.max(0, cleanComparableNumber(src.skillAmpScale ?? src.firstSkillAmpScale, 0)),
    statModifiers: cleanComparableSkillStatModifiers(src.statModifiers),
    tags: (Array.isArray(src.tags) ? src.tags : []).map((tag) => cleanComparableString(tag, '')).filter(Boolean).slice(0, 16),
  };
  for (const field of SKILL_LEVEL_ARRAY_FIELDS) {
    out[field] = cleanComparableLevelArray(src[field], 0);
  }
  if (!isPassive && !src.flatDamage && src.firstFlat) out.flatDamage = cleanComparableLevelArray(src.firstFlat, 0);
  return out;
}

function cleanComparableCharacterSkills(skills) {
  const src = skills && typeof skills === 'object' ? skills : {};
  return Object.fromEntries(
    CHARACTER_SKILL_SLOTS.map((slot) => [slot, cleanComparableCharacterSkill(src[slot], slot)])
  );
}

function comparableValue(value, field) {
  if (field === 'hungerTraits') return normalizeHungerTraits(value);
  if (field === 'goalGearTier') return 6;
  if (field === 'characterSkillLevel') {
    return Math.max(1, Math.min(5, cleanComparableNumber(value, 1)));
  }
  if (field === 'characterSkillLevels') return cleanComparableSkillLevels(value);
  if (field === 'characterSkills') return cleanComparableCharacterSkills(value);
  if (field === 'uniqueResource') return cleanComparableUniqueResource(value);
  if (field === 'tacticalSkillLevel') {
    return Math.max(1, Math.min(2, cleanComparableNumber(value, 1)));
  }
  if (field === 'tacticalSkill') return normalizeTacticalSkill(value);
  if (field === 'stats') return cleanComparableStats(value);
  if (field === 'goalLoadouts') return cleanComparableLoadouts(value);
  if (field === 'erWeapons') {
    return (Array.isArray(value) ? value : []).map((x) => cleanComparableString(x, '')).filter(Boolean);
  }
  return cleanComparableString(value, field === 'name' ? 'Unnamed' : '');
}

function sameComparableValue(a, b, field) {
  return JSON.stringify(comparableValue(a, field)) === JSON.stringify(comparableValue(b, field));
}

function collectSaveVerificationMismatches(saveInputs, saveResults, savedCharacters, { expectExactCount = false } = {}) {
  const savedById = new Map(
    (Array.isArray(savedCharacters) ? savedCharacters : [])
      .map((doc) => [String(doc?._id || '').trim(), doc])
      .filter(([id]) => Boolean(id))
  );
  const savedIdByClientId = new Map(
    (Array.isArray(saveResults) ? saveResults : [])
      .map((row) => [String(row?.clientId || '').trim(), String(row?._id || '').trim()])
      .filter(([clientId, id]) => Boolean(clientId) && Boolean(id))
  );

  const mismatches = [];
  const expectedCount = Array.isArray(saveInputs) ? saveInputs.length : 0;
  const savedCount = Array.isArray(savedCharacters) ? savedCharacters.length : 0;
  // Only a full replacement must leave exactly the sent characters; normal saves
  // keep characters this client did not know about (e.g. made in another tab).
  if (expectExactCount && savedCount !== expectedCount) {
    mismatches.push({ id: 'collection', field: '__count', expected: expectedCount, actual: savedCount });
  }

  for (const entry of Array.isArray(saveInputs) ? saveInputs : []) {
    const payload = entry?.payload || {};
    const requestId = String(entry?.clientId || payload?._id || '').trim();
    const savedId = String(payload?._id || savedIdByClientId.get(requestId) || '').trim();
    const saved = savedById.get(savedId);

    if (!saved) {
      mismatches.push({ id: requestId || savedId, field: '_id' });
      continue;
    }

    for (const field of SIMPLE_VERIFY_FIELDS) {
      if (payload[field] !== undefined && !sameComparableValue(payload[field], saved[field], field)) {
        mismatches.push({ id: requestId || savedId, field });
      }
    }
    for (const field of ['stats', 'goalLoadouts', 'erWeapons', 'hungerTraits', 'characterSkillLevels', 'characterSkills', 'uniqueResource']) {
      if (payload[field] !== undefined && !sameComparableValue(payload[field], saved[field], field)) {
        mismatches.push({ id: requestId || savedId, field });
      }
    }
  }
  return mismatches;
}

function getUserIdOrRespond(req, res) {
  const raw = req.user?.id ?? req.user?._id ?? req.user?.userId;
  const s = raw != null ? String(raw) : '';
  if (!s || !mongoose.Types.ObjectId.isValid(s)) {
    res.status(401).json({ error: '로그인이 필요합니다.(토큰 userId 오류)' });
    return null;
  }
  return new mongoose.Types.ObjectId(s);
}

const CHARACTER_LIST_SELECTS = {
  editor: [
    'name',
    'hungerTraits',
    'previewImage',
    'summary',
    'gender',
    'weaponType',
    'characterTemplateId',
    'characterSkillCode',
    'characterSkillLevel',
    'characterSkillLevels',
    'characterSkills',
    'uniqueResource',
    'goalGearTier',
    'tacticalSkill',
    'erSubject',
    'erRole',
    'erTrait',
    'erWeapons',
    'goalLoadouts',
    'stats',
    'createdAt',
  ].join(' '),
  stats: [
    'name',
    'hungerTraits',
    'previewImage',
    'gender',
    'weaponType',
    'characterTemplateId',
    'characterSkillCode',
    'characterSkillLevel',
    'characterSkillLevels',
    'characterSkills',
    'uniqueResource',
    'goalGearTier',
    'tacticalSkill',
    'erSubject',
    'erRole',
    'erTrait',
    'erWeapons',
    'goalLoadouts',
    'stats',
    'createdAt',
  ].join(' '),
  simulation: [
    'name',
    'hungerTraits',
    'previewImage',
    'gender',
    'weaponType',
    'characterTemplateId',
    'characterSkillCode',
    'characterSkillLevel',
    'characterSkillLevels',
    'characterSkills',
    'uniqueResource',
    'goalGearTier',
    'tacticalSkill',
    'tacticalSkillLevel',
    'erSubject',
    'erRole',
    'erTrait',
    'erWeapons',
    'goalLoadouts',
    'stats',
    'inventory',
    'specialSkill',
    'createdAt',
  ].join(' '),
};

function getCharacterListSelect(req) {
  const view = String(req?.query?.view || '').trim().toLowerCase();
  return CHARACTER_LIST_SELECTS[view] || '';
}

// 1. 캐릭터 목록 불러오기 (내 것만)
router.get('/', async (req, res) => {
  try {
    const userId = getUserIdOrRespond(req, res);
    if (!userId) return;
    const select = getCharacterListSelect(req);
    let query = Character.find({ userId }).sort({ createdAt: -1 });
    if (select) query = query.select(select);
    const characters = await query.lean();
    res.json(characters);
  } catch (err) {
    res.status(500).json({ error: "불러오기 실패" });
  }
});

// 2. 캐릭터 저장 (userId 부여)
router.post('/save', async (req, res) => {
  try {
    const rawCharList = parseCharacterSaveBody(req.body);
    if (!rawCharList) {
      return res.status(400).json({ error: '캐릭터 저장 payload 형식이 올바르지 않습니다.' });
    }
    const userId = getUserIdOrRespond(req, res);
    if (!userId) return;
    const resourceError = rawCharList.map(getCharacterResourceError).find(Boolean);
    if (resourceError) return res.status(400).json({ error: resourceError });

    // ✅ 인벤토리 정규화(legacy -> itemId)
    const items = await Item.find(scopedFilter(req), '_id name');
    const itemNameMap = buildItemNameMap(items);
    const saveInputs = rawCharList.map((raw) => ({
      raw,
      payload: pickCharacterSavePayload(raw, itemNameMap),
      clientId: String(raw?._id || raw?.id || '').trim(),
    }));
    const charList = saveInputs.map((entry) => entry.payload);

    const incomingIdsRaw = charList.filter(c => c && c._id).map(c => String(c._id));
    const incomingIds = incomingIdsRaw.filter((id) => mongoose.Types.ObjectId.isValid(id)).map((id) => new mongoose.Types.ObjectId(id));

    if (incomingIds.length > 0) {
      const existing = await Character.find({ userId, _id: { $in: incomingIds } }).select('_id').lean();
      const existingIds = new Set(existing.map((doc) => String(doc._id)));
      const missingIds = incomingIdsRaw.filter((id) => !existingIds.has(String(id)));
      if (missingIds.length > 0) {
        return res.status(409).json({
          error: '일부 캐릭터를 찾을 수 없어 저장하지 않았습니다. 새로고침 후 다시 저장해주세요.',
          missingIds,
        });
      }
    }
    
    const { deletedIds, replaceAll } = parseCharacterDeleteRequest(req.body);
    const incomingIdSet = new Set(incomingIdsRaw);
    if (deletedIds.some((id) => incomingIdSet.has(id))) {
      return res.status(400).json({ error: '같은 캐릭터를 저장과 삭제에 함께 지정할 수 없습니다.' });
    }
    // replaceAll은 관리자 이식(덮어쓰기)처럼 "목록 전체 교체"를 명시한 경우에만 허용합니다.
    // 오래된 탭이나 잘못된 클라이언트가 보낸 replaceAll로 목록이 지워지지 않도록 관리자만 허용합니다.
    if (replaceAll && !req.user?.isAdmin) {
      return res.status(403).json({ error: '목록 전체 교체는 관리자만 사용할 수 있습니다.', code: 'REPLACE_ALL_ADMIN_ONLY' });
    }
    const deleteFilter = replaceAll
      ? { userId, _id: { $nin: incomingIds } }
      : { userId, _id: { $in: deletedIds.map((id) => new mongoose.Types.ObjectId(id)) } };

    let updatedCount = 0;
    let createdCount = 0;
    let deleteResult = { deletedCount: 0 };
    const saveResults = [];
    // 삭제·수정·생성을 한 트랜잭션으로 묶어, 중간 실패 시 삭제만 반영되는 일을 막습니다.
    const missingDuringSave = await Character.db.transaction(async (session) => {
      updatedCount = 0;
      createdCount = 0;
      saveResults.length = 0;
      deleteResult = (replaceAll || deletedIds.length > 0)
        ? await Character.deleteMany(deleteFilter, { session })
        : { deletedCount: 0 };
      for (const entry of saveInputs) {
        const char = entry.payload;
        if (char._id) {
          const { _id, ...updateData } = char;
          const updated = await Character.findOneAndUpdate(
            { _id, userId },
            { $set: updateData },
            { new: true, runValidators: true, session }
          );
          if (!updated) {
            const error = new Error('CHARACTER_MISSING');
            error.missingId = _id;
            throw error;
          }
          updatedCount += 1;
          saveResults.push({ action: 'updated', clientId: entry.clientId || _id, _id: String(updated._id) });
        } else {
          const { id, _id, ...newCharData } = char;
          const [created] = await Character.create([{ ...newCharData, userId }], { session }); // ★ userId 부여 필수!
          createdCount += 1;
          saveResults.push({ action: 'created', clientId: entry.clientId || '', _id: String(created._id) });
        }
      }
      return null;
    }).catch((error) => {
      if (error?.message === 'CHARACTER_MISSING') return error.missingId;
      throw error;
    });
    if (missingDuringSave) {
      return res.status(409).json({
        error: '캐릭터 저장 중 대상이 사라졌습니다. 새로고침 후 다시 저장해주세요.',
        missingIds: [missingDuringSave],
      });
    }
    const savedCharacters = await Character.find({ userId }).sort({ createdAt: -1 }).lean();
    const verificationMismatches = collectSaveVerificationMismatches(saveInputs, saveResults, savedCharacters, { expectExactCount: replaceAll });
    if (verificationMismatches.length > 0) {
      return res.status(500).json({
        error: '저장 후 DB 반영 검증에 실패했습니다. 다시 저장하거나 새로고침 후 시도해주세요.',
        receivedCount: charList.length,
        updatedCount,
        createdCount,
        deletedCount: Number(deleteResult?.deletedCount || 0),
        saveResults,
        mismatches: verificationMismatches.slice(0, 20),
      });
    }

    res.json({
      message: "저장 완료",
      receivedCount: charList.length,
      updatedCount,
      createdCount,
      deletedCount: Number(deleteResult?.deletedCount || 0),
      saveResults,
      characters: savedCharacters,
    });
  } catch (err) {
    res.status(500).json({ error: "저장 실패: " + err.message });
  }
});

// ✅ 인벤토리 정규화 단독 엔드포인트(요청: legacy -> itemId 매핑)
// POST /api/characters/normalize-inventory { characterId? }
router.post('/normalize-inventory', async (req, res) => {
  try {
    const userId = getUserIdOrRespond(req, res);
    if (!userId) return;
    const characterId = req.body?.characterId;

    const items = await Item.find(scopedFilter(req), '_id name');
    const itemNameMap = buildItemNameMap(items);

    const query = { userId };
    if (characterId) query._id = characterId;

    const chars = await Character.find(query);
    let updated = 0;

    for (const ch of chars) {
      const before = JSON.stringify(ch.inventory || []);
      ch.inventory = normalizeInventory(ch.inventory, itemNameMap, { merge: true });
      ch.markModified('inventory');
      const after = JSON.stringify(ch.inventory || []);
      if (before !== after) {
        await ch.save();
        updated++;
      }
    }

    res.json({ message: '정규화 완료', updated, total: chars.length });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '정규화 실패' });
  }
});

module.exports = router;
