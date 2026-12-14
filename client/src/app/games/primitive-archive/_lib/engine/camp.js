import {
  BASE_LOG_LIMIT, ARCHIVE_LOG_LIMIT_BONUS, RECIPES, TECH_TREE, normalizeResearch,
} from '../primitiveArchiveData.js';
import { objectParticle, topicParticle } from '../primitiveArchiveText.js';
import { prereqsMet, missingPrereqNames } from '../primitiveArchiveResearch.js';
import { isAnnualMode } from '../primitiveArchiveCalendar.js';
import { normalizeState, materialRequirementRows, materialRequirementText } from './state.js';
import { formatRequires } from './projects.js';

function recipeUnlockTech(recipeId) {
  return TECH_TREE.find((tech) => (tech.unlocks?.recipes || []).includes(recipeId)) || null;
}

function canPrototypeRecipeForEureka(research, tech, recipeId) {
  const eureka = tech?.eureka || {};
  return eureka.type === 'recipeCraft'
    && eureka.recipeId === recipeId
    && prereqsMet(research, tech);
}

export function recipeUnlockInfo(state, recipeId) {
  const research = normalizeResearch(state?.research);
  const recipe = RECIPES.find((row) => row.id === recipeId) || null;
  if (!recipe) {
    return {
      recipe: null,
      unlocked: false,
      prototype: false,
      techId: '',
      techName: '',
      statusLabel: '알 수 없는 레시피',
      lockedReason: '선택한 제작 레시피를 찾을 수 없습니다.',
    };
  }

  const tech = recipeUnlockTech(recipe.id);
  if (!tech) {
    return {
      recipe,
      unlocked: true,
      prototype: false,
      techId: '',
      techName: '',
      statusLabel: '기본 제작',
      lockedReason: '',
    };
  }

  const completed = Boolean(research.completed?.[tech.id]);
  const prototype = !completed && canPrototypeRecipeForEureka(research, tech, recipe.id);
  const unlocked = completed || prototype;
  const missing = missingPrereqNames(research, tech);
  return {
    recipe,
    unlocked,
    prototype,
    techId: tech.id,
    techName: tech.name,
    statusLabel: completed ? `${tech.name} 완료` : prototype ? `${tech.name} 시제품` : `${tech.name} 필요`,
    lockedReason: unlocked
      ? ''
      : missing.length
        ? `${topicParticle(recipe.name)} ${tech.name} 연구 계열 제작물입니다. 먼저 선행 연구 ${objectParticle(missing.join(', '))} 완료하세요.`
        : `${topicParticle(recipe.name)} ${tech.name} 연구 완료 후 제작할 수 있습니다.`,
  };
}

export function hasTechCampUnlock(state, campId) {
  const research = normalizeResearch(state.research);
  return TECH_TREE.some((tech) => research.completed?.[tech.id] && (tech.unlocks?.camp || []).includes(campId));
}

const BASE_CAMP_ACTION_DEFS = [
  { id: 'fuel', action: 'fuel', label: '연료 넣기', cost: { wood: 1 } },
  { id: 'fire', action: 'camp', label: '모닥불 강화', cost: { wood: 2, stone: 2 }, levelKey: 'fireLevel', maxLevel: 3 },
  { id: 'shelter', action: 'camp', label: '대피소 강화', cost: { wood: 3, fiber: 2, hide: 1 }, levelKey: 'shelterLevel', maxLevel: 3 },
  { id: 'workbench', action: 'craft', label: '작업대 제작', cost: { wood: 4, stone: 2 }, levelKey: 'workbenchLevel', maxLevel: 2 },
  { id: 'cook', action: 'consume', label: '고기 굽기', cost: { meat: 1 }, requiresFire: true, fuelCost: 1 },
];

export function campActionRows(state) {
  const current = normalizeState(state);
  return BASE_CAMP_ACTION_DEFS.filter(definition => !isAnnualMode(current) || !['fuel', 'fire', 'cook'].includes(definition.id)).map((definition) => {
    const materialRows = materialRequirementRows(current.inventory, definition.cost);
    if (definition.fuelCost) {
      const fuel = Number(current.camp.fuel || 0);
      materialRows.push({
        id: 'camp_fuel',
        name: '연료',
        current: fuel,
        required: definition.fuelCost,
        met: fuel >= definition.fuelCost,
      });
    }
    const level = definition.levelKey ? Number(current.camp[definition.levelKey] || 0) : 0;
    const maxed = Boolean(definition.maxLevel && level >= definition.maxLevel);
    const fireReady = !definition.requiresFire || Number(current.camp.fireLevel || 0) > 0;
    const materialsReady = materialRows.every((row) => row.met);
    const missing = materialRows.filter((row) => !row.met).map((row) => row.name);
    const reason = maxed
      ? `최대 Lv.${definition.maxLevel} 달성`
      : !fireReady
        ? '모닥불을 먼저 강화해야 합니다.'
        : missing.length
          ? `${missing.join(', ')} 부족`
          : '제작 가능';
    return {
      ...definition,
      level,
      maxed,
      fireReady,
      materialRows,
      materialText: materialRequirementText(materialRows),
      materialsReady,
      enabled: !maxed && fireReady && materialsReady && (!isAnnualMode(current) || (!current.ended && current.ap > 0)),
      reason,
    };
  });
}

export function campFacilityRows(state) {
  const current = normalizeState(state);
  const facilities = [
    {
      id: 'archive_room',
      action: 'archive',
      name: '기록실',
      desc: `로그 저장량 ${BASE_LOG_LIMIT} -> ${BASE_LOG_LIMIT + ARCHIVE_LOG_LIMIT_BONUS}, 일일 연구 +1`,
      level: Number(current.camp.archiveRoomLevel || 0),
      maxLevel: 1,
      cost: { wood: 5, stone: 3, fiber: 3, hide: 1 },
      unlocked: hasTechCampUnlock(current, 'archive_room'),
      buildLabel: '기록실 짓기',
      maxedLabel: '기록실 완성',
      lockedLabel: '기록실 잠김 · 기록 보관 연구 필요',
    },
    {
      id: 'scribe_desk',
      action: 'scribe',
      name: '필사대',
      desc: '일일 연구 +1, 연구 행동 피로 -1',
      level: Number(current.camp.scribeDeskLevel || 0),
      maxLevel: 1,
      cost: { wood: 2, stone: 2, clay: 2, fiber: 2 },
      unlocked: hasTechCampUnlock(current, 'scribe_desk'),
      buildLabel: '필사대 만들기',
      maxedLabel: '필사대 완성',
      lockedLabel: '필사대 잠김 · 문자 연구 필요',
    },
    {
      id: 'library_shelf',
      action: 'library',
      name: '서가',
      desc: '일일 연구 +1, 책 보너스 강화, 기록 점수 증가',
      level: Number(current.camp.libraryShelfLevel || 0),
      maxLevel: 1,
      cost: { wood: 4, fiber: 4, resin: 2, clay: 2 },
      unlocked: hasTechCampUnlock(current, 'library_shelf'),
      buildLabel: '서가 세우기',
      maxedLabel: '서가 완성',
      lockedLabel: '서가 잠김 · 서가 정리 연구 필요',
    },
  ];
  return facilities.map((facility) => {
    const maxed = facility.level >= facility.maxLevel;
    const materialRows = materialRequirementRows(current.inventory, facility.cost);
    const materialsReady = materialRows.every((row) => row.met);
    return {
      ...facility,
      desc: isAnnualMode(current) ? facility.desc.replace('일일', '연간') : facility.desc,
      maxed,
      materialRows,
      materialsReady,
      materialText: materialRequirementText(materialRows),
      costText: formatRequires(facility.cost),
      enabled: facility.unlocked && !maxed && materialsReady && (!isAnnualMode(current) || (!current.ended && current.ap > 0)),
      reason: maxed
        ? facility.maxedLabel
        : !facility.unlocked
          ? facility.lockedLabel
          : materialsReady
            ? '제작 가능'
            : `${materialRows.filter((row) => !row.met).map((row) => row.name).join(', ')} 부족`,
      buttonLabel: maxed
        ? facility.maxedLabel
        : facility.unlocked
          ? facility.buildLabel
          : facility.lockedLabel,
    };
  });
}
