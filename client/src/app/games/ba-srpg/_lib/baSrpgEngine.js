import { COVER_MAX_HP, OBSTACLES, COVER } from './baSrpgData.js';
import { normalizeState, normalizeFormationIds, getMission } from './baSrpgState.js';
import { activeMonthlyEdict } from './engine/progression.js';
import { keyOf, coverDurabilityAt, zoneContains } from './engine/battleRules.js';
import { questRows, propertyRows, guildRankInfo, townSummary } from './engine/town.js';
import { tacticalSkillRows } from './engine/playerTurn.js';
import { getBattleForecast } from './engine/forecast.js';
import {
  battlePower, getCampaignReport, getCampaignExpansionReport, getOperationBriefing,
} from './engine/campaign.js';
import { getBattlePresentationReport } from './engine/presentation.js';

export {
  createNewState,
  normalizeState,
  getMission,
} from './baSrpgState.js';
export {
  GAME_SLUG,
  QUICK_SAVE_SLOT,
  SAVE_VERSION,
  GRID,
  COVER_MAX_HP,
  ITEMS,
  MISSIONS,
  MISSION_OBJECTIVES,
  MISSION_EVENTS,
  ENEMY_PATTERNS,
  STUDENTS,
  MAX_FORMATION_SIZE,
  DEFAULT_FORMATION_IDS,
  FORMATION_SPAWNS,
  DIFFICULTY_RULES,
  STATUS_DEFS,
  TACTICAL_SKILLS,
  RECIPES,
  SHOP_ITEMS,
  ECONOMY,
  PROPERTIES,
  EDICTS,
  QUESTS,
  OBSTACLES,
  COVER,
  AI_RULES,
  AI_COVER_HP_RATIO,
} from './baSrpgData.js';
export { difficultyLabel, getItem, itemName } from './engine/progression.js';
export { coverDurabilityAt, smokeAt, actorModifierValue, actorStatusText } from './engine/battleRules.js';
export { formationPresetRows, applyFormationPresetAction, formationRows } from './engine/formation.js';
export {
  restAction, craftRecipeAction, equipWeaponAction, buyItemAction, refreshShopAction, inventoryRows,
  equipmentRows, shopRows, recipeRows,
} from './engine/shop.js';
export {
  claimQuestAction, buyPropertyAction, rentPropertyAction, cancelRentPropertyAction,
  toggleLeasePropertyAction, upgradePropertyAction, enactEdictAction, questRows, propertyRows, edictRows,
  guildRankInfo, townSummary,
} from './engine/town.js';
export {
  startMissionAction, setFormationAction, selectUnitAction, selectEnemyAction, moveSelectedAction,
  attackSelectedAction, executeSkillAction, consumeBandageAction, waitSelectedUnitAction, endTurnAction,
  autoPlayerTurnAction, tacticalSkillRows,
} from './engine/playerTurn.js';
export { getBattleForecast } from './engine/forecast.js';
export {
  battlePower, getCampaignReport, getCampaignExpansionReport, getOperationBriefing,
} from './engine/campaign.js';
export { getBattleMissionOverlay, getBattlePresentationReport } from './engine/presentation.js';

export function scoreState(state, sources = {}) {
  const current = normalizeState(state);
  const properties = propertyRows(current);
  const rank = guildRankInfo(current);
  return Math.max(0, Math.round(
    Number(current.credit || 0)
    + Number(current.guildRep || 0) * 12
    + Number(current.battleWins || 0) * 180
    + Object.keys(current.questClaims || {}).length * 90
    + properties.filter((property) => property.owned).length * 220
    + properties.filter((property) => property.active).length * 80
    + properties.reduce((sum, property) => sum + Number(property.level || 0) * 90, 0)
    + (activeMonthlyEdict(current) ? 120 : 0)
    + rank.rep * 2
    + (sources.power ?? battlePower(current)) * 3
  ));
}

export function getPlayTimeSec(state) {
  const start = new Date(state.startedAt || '').getTime();
  if (!Number.isFinite(start)) return 0;
  return Math.max(0, Math.floor((Date.now() - start) / 1000));
}

export function buildBaSrpgReports(state) {
  const power = battlePower(state);
  const campaign = getCampaignReport(state, { power });
  const expansion = getCampaignExpansionReport(state, { campaign, power });
  const quests = questRows(state);
  const operation = getOperationBriefing(state, { campaign, power, quests });
  const forecast = getBattleForecast(state);
  const skills = tacticalSkillRows(state);
  const presentation = getBattlePresentationReport(state, { skills, forecast, expansion });
  return { power, campaign, expansion, quests, operation, forecast, skills, presentation, score: scoreState(state, { power }) };
}

export function summaryForState(state) {
  const current = normalizeState(state);
  const town = townSummary(current);
  const rank = guildRankInfo(current);
  const { campaign, expansion, operation, forecast, presentation, score } = buildBaSrpgReports(current);
  return {
    day: current.day,
    mission: getMission(current.selectedMissionId).name,
    formation: normalizeFormationIds(current.selectedStudentIds).length,
    battleWins: current.battleWins,
    credit: current.credit,
    guildRep: current.guildRep,
    guildRank: rank.rank,
    campaignStars: `${campaign.starTotal}/${campaign.starMax}`,
    hardUnlocked: campaign.hardUnlocked,
    veryHardUnlocked: campaign.veryHardUnlocked,
    campaignExpansion: {
      headline: expansion.headline,
      readinessPct: expansion.readinessPct,
      chapterCount: expansion.chapterRows.length,
      enemyPatternCount: expansion.enemyPatterns.length,
      riskCount: expansion.balanceRows.filter((row) => row.tone === 'warn').length,
    },
    quests: Object.keys(current.questClaims || {}).length,
    properties: town.activeProperties,
    edict: town.activeEdictName,
    operationBriefing: {
      headline: operation.headline,
      readinessPct: operation.readinessPct,
      nextAction: operation.nextAction,
      bestMissionId: operation.bestMissionId,
    },
    battleForecast: {
      headline: forecast.headline,
      threatLevel: forecast.threatLevel,
      incomingTotal: forecast.incomingTotal,
      highThreatCount: forecast.highThreatCount,
      bestAttack: forecast.bestAttack ? `${forecast.selectedUnitName} -> ${forecast.bestAttack.enemyName}` : '',
    },
    battlePresentation: {
      headline: presentation.headline,
      completionPct: presentation.completionPct,
      cutInTone: presentation.cutInTone,
      latestCue: presentation.latestCue.title,
      readyRows: presentation.presentationRows.filter((row) => row.ready).length,
      totalRows: presentation.presentationRows.length,
    },
    score,
  };
}

export function cellContent(state, x, y) {
  const current = normalizeState(state);
  const smokeZone = current.battle.zones.find((zone) => zone.type === 'Smoke' && zoneContains(zone, x, y)) || null;
  const missionObjective = current.battle.objective;
  const objective = missionObjective && missionObjective.x === x && missionObjective.y === y ? missionObjective : null;
  const unit = current.battle.units.find((row) => row.hp > 0 && row.x === x && row.y === y);
  if (unit) return { type: 'unit', actor: unit, zone: smokeZone, objective };
  const enemy = current.battle.enemies.find((row) => row.hp > 0 && row.x === x && row.y === y);
  if (enemy) return { type: 'enemy', actor: enemy, zone: smokeZone, objective };
  if (OBSTACLES.has(keyOf(x, y))) return { type: 'obstacle', zone: smokeZone };
  if (COVER.has(keyOf(x, y))) {
    const coverHp = coverDurabilityAt(current.battle, x, y);
    if (coverHp > 0) return { type: 'cover', coverHp, coverMaxHp: COVER_MAX_HP, zone: smokeZone };
    return { type: smokeZone ? 'smoke' : 'empty', destroyedCover: true, coverHp: 0, coverMaxHp: COVER_MAX_HP, zone: smokeZone };
  }
  if (objective) return { type: 'objective', objective, zone: smokeZone };
  if (smokeZone) return { type: 'smoke', zone: smokeZone };
  return { type: 'empty' };
}
