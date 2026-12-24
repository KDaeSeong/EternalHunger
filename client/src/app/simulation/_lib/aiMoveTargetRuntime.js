import { simulationRandom } from '../../../utils/simulationRandom.js';
import { squadStrategy } from './squadStrategyRuntime.js';
import {
  hash32,
} from './simulationCommon';
import { getTimeOfDayFromPhase, isAtOrAfterWorldTime } from './worldTime';
import {
  canUseKioskAtWorldTime,
} from './marketRuntime';
import {
  listKioskZoneIdsForMap,
  uniqStrings,
} from './mapTargeting';
import {
  classifySpecialByName,
} from './craftRuntime';
import { pickGoalResourceZoneTargets } from './resourceTargetingRuntime';
import { getActorTeamId } from './teamRuntime';
import { getKioskMovementTargets } from './kioskMovementRuntime.js';
import { canReceiveItem, inferItemCategory } from './inventoryRules.js';
import { getLegendaryCoreCandidates } from './legendaryRuntime.js';
import { findSpecialResourceItem } from './specialResourceRuntime.js';
import { findBossPrimaryDrop } from './bossRewardRuntime.js';
import { getCombatSpaceId, WORLD_COMBAT_SPACE } from '../../../utils/combatSpaceLogic.js';
import {
  markObjectiveTarget,
  scoreWildlifeZoneForActor,
} from './aiMoveTargetScoringRuntime';

// Use only announced sources and actual graph edges. The squad planner still
// checks the whole party's safety and can try another source of the same type.
function chooseLocalContest({ actor, style, zoneGraph, coreNodes, crates, bosses, day, phase, forbiddenIds, ruleset, publicItems }) {
  const here = String(actor.zoneId || '');
  const near = style === 'attack' ? new Set((zoneGraph[here] || []).map(String)) : new Set();
  const distance = zone => zone === here ? 0 : near.has(zone) ? 1 : 2;
  const eligible = row => row?.zoneId && !forbiddenIds.has(String(row.zoneId))
    && Number(row.spawnedDay || 0) <= day && Object.hasOwn(zoneGraph, String(row.zoneId));
  const time = getTimeOfDayFromPhase(phase);
  const possible = (zone, chances) => Number(chances?.[time]?.[zone === here ? 'stay' : 'moved'] ?? 1) > 0;
  const fits = item => item?._id && canReceiveItem(actor.inventory, item, String(item._id), 1, ruleset);
  const plans = [];
  const offer = (targets, reason, type, kind) => {
    const zones = uniqStrings(targets).sort((a, b) => distance(a) - distance(b));
    if (zones.length && distance(zones[0]) < 2) plans.push({ zones, reason, type, kind });
  };
  const world = ruleset.worldSpawns || {};
  for (const [key, label, unlockDay, unlockPhase] of [
    ['weakline', '위클라인', 5, 'day'], ['omega', '오메가', 4, 'day'], ['alpha', '알파', 2, 'night'],
  ]) {
    const boss = bosses[key];
    if (!boss?.alive || !eligible(boss) || distance(String(boss.zoneId)) > 1 || boss.engagedBy
      || !isAtOrAfterWorldTime(day, phase, unlockDay, unlockPhase) || !findBossPrimaryDrop(key, publicItems, ruleset)?._id) continue;
    offer([String(boss.zoneId)], label + (style === 'ambush' ? ' 매복' : ' 선점'), 'boss', key);
  }
  if (isAtOrAfterWorldTime(day, phase, 1, 'night')) {
    const sources = coreNodes.filter(n => n?.id && !n.picked && eligible(n)
      && (world.core?.alwaysPick !== false || possible(String(n.zoneId), world.core?.pickChance)));
    if (sources.some(n => distance(String(n.zoneId)) < 2)) {
      const zones = sources.filter(n => {
        const item = findSpecialResourceItem(publicItems, n.kind);
        // Same built-in material IDs as pickupSpawnedCore when a map has no catalogue row.
        const fallback = n.kind === 'meteor' ? 'SIM_MATERIAL_METEOR' : n.kind === 'life_tree' ? 'SIM_MATERIAL_LIFETREE' : '';
        return fits(item || { _id: fallback, type: '재료' });
      }).map(n => String(n.zoneId));
      offer(zones, style === 'ambush' ? '특수 재료 매복' : '특수 재료 선점', 'natural_core', 'core');
    }
  }
  if (isAtOrAfterWorldTime(day, phase, 2, 'night')) {
    const rule = world.legendaryCrate;
    const zones = crates.filter(c => (c?.id || c?.crateId) && !c.opened && eligible(c)
      && possible(String(c.zoneId), rule?.openChance)).map(c => String(c.zoneId));
    if (zones.some(zone => distance(zone) < 2) && getLegendaryCoreCandidates(publicItems, rule?.dropWeightsByKey).some(row => fits(row.item))) {
      offer(zones, style === 'ambush' ? '전설 상자 매복' : '전설 상자 선점', 'legendary_crate', 'legendary_material');
    }
  }
  const selected = plans.sort((a, b) => distance(a.zones[0]) - distance(b.zones[0]))[0];
  const plan = selected && markObjectiveTarget({ targets: selected.zones, reason: selected.reason }, actor, selected.type, selected.kind);
  // A rejected nearby source must not come back through the random roaming fallback.
  const untested = row => row && distance(String(row.zoneId)) === 2;
  return { plan, untested };
}

export function chooseAiMoveTargets({ actor, craftGoal, upgradeNeed, mapObj, zoneGraph, spawnState, forbiddenIds, day, phase, kiosks, publicItems = [], itemMetaById = null, itemNameById = null, nowSec, ruleset = {}, isSoloMatch = false }) {
  const miss = Array.isArray(craftGoal?.missing) ? craftGoal.missing : [];
  const hasGoal = !!craftGoal?.target && miss.length > 0;

  const s = spawnState && typeof spawnState === 'object' ? spawnState : null;
  const bosses = s?.bosses || {};
  let coreNodes = Array.isArray(s?.coreNodes) ? s.coreNodes : [];
  let crates = Array.isArray(s?.legendaryCrates) ? s.legendaryCrates : [];
  const transcendCrates = Array.isArray(s?.transcendCrates) ? s.transcendCrates : [];

  const result = { targets: [], reason: '' };

  // Shared with the team leader planner: grouped squads must be able to choose
  // the objective too, not only the old individual random-movement override.
  const teamId = getActorTeamId(actor);
  const rifts = (s?.dimensionRifts || []).filter((rift) => Number(rift.day) === Number(day) && String(rift.phase) === String(phase));
  const usedRift = rifts.find((rift) => (rift.entrantTeamIds || []).includes(teamId));
  const enteringRifts = rifts.filter((rift) => !rift.resolved && !forbiddenIds.has(String(rift.zoneId))
    && (nowSec == null || rift.entryClosesAtSec == null || Number(nowSec) < rift.entryClosesAtSec)
    && (!usedRift || usedRift.id === rift.id)
    && ((rift.entrantTeamIds || []).includes(teamId) || (rift.entrantTeamIds || []).length < Number(rift.maxTeams || 2)));
  const riftChance = Number(ruleset.worldSpawns?.dimensionRift?.contestChance ?? 0.38);
  const openingGrowth = actor?._growthPlan && !actor._growthPlan.openingComplete && !actor._growthPlan.blocked;
  if (!isSoloMatch && ruleset.worldSpawns?.dimensionRift?.enabled !== false && !openingGrowth && enteringRifts.length
    && ((hash32(`rift:${teamId}:${day}:${phase}`) % 10000) / 10000 < Math.max(0, Math.min(1, riftChance)))) {
    return { targets: enteringRifts.map((rift) => String(rift.zoneId)), reason: 'dimension_rift',
      objectiveType: 'dimension_rift', objectiveSubkind: 'aglaia', contestPressure: 0.45 };
  }

  const growth = actor?._growthPlan;
  if (growth?.stage === 'late' && growth.targetId && !growth.blocked && growth.nextStep
    && !forbiddenIds.has(String(growth.nextStep))) {
    return { targets: [growth.nextStep], reason: growth.readyCraftId ? 'growth_craft' : 'growth_farm' };
  }

  const kioskZones = listKioskZoneIdsForMap(mapObj, kiosks, forbiddenIds);

  const up = (upgradeNeed && typeof upgradeNeed === 'object') ? upgradeNeed : null;
  const wantLegendAny = !!up?.wantLegend;
  const wantTransAny = !!up?.wantTrans;
  const shouldDeferVfForLegend = Number(up?.goalTier || 0) >= 6 && Math.max(0, Number(up?.minTier || 0)) < 5;
  const hasLegendMatAny = !!up?.hasLegendMatAny;
  const hasVfAny = !!up?.hasVf;
  const farmCredits = !!up?.farmCredits;
  const spendSurplus = !!up?.spendSurplus;

  const needKeys = new Set(
    miss
      .map((m) => String(m?.special || classifySpecialByName(m?.name) || ''))
      .filter(Boolean)
  );

  const needVf = (needKeys.has('vf') && !shouldDeferVfForLegend) || (wantTransAny && !hasVfAny);
  const needMeteor = needKeys.has('meteor');
  const needLife = needKeys.has('life_tree');
  const needMithril = needKeys.has('mithril');
  const needForce = needKeys.has('force_core');
  const hasNamedRareNeed = needKeys.size > 0;
  const kioskMove = (reason, desiredKeys, desiredItemIds = []) => {
    const targets = getKioskMovementTargets({ zoneIds: kioskZones, mapObj, kiosks, actor,
      craftGoal, publicItems, ruleset, day, phase, upgradeNeed: up, desiredKeys, desiredItemIds });
    const hasAuthoredShop = targets.some(zoneId => kiosks?.some(shop =>
      String(shop.mapId?._id || shop.mapId || '') === String(mapObj?._id || '')
      && String(shop.zoneId || '') === String(zoneId) && shop.catalog?.length));
    return targets.length ? { targets, reason: hasAuthoredShop ? '키오스크 조달 검토' : reason, requiresRequote: true } : null;
  };
  const pickWildlifeTargets = () => {
    if (!s?.wildlife || typeof s.wildlife !== 'object') return [];
    return Object.entries(s.wildlife)
      .map(([z, c]) => ({
        z: String(z),
        c: Math.max(0, Number(c || 0)),
        score: scoreWildlifeZoneForActor(s, z, actor),
      }))
      .filter((x) => x.z && !forbiddenIds.has(String(x.z)) && (x.c > 0 || x.score > 0))
      .sort((a, b) => (b.score - a.score) || (b.c - a.c) || a.z.localeCompare(b.z))
      .slice(0, 6)
      .map((x) => x.z)
      .filter(Boolean);
  };

  if (kioskZones.length) {
    // An authored recipe may need a material outside the six default names.
    // Quote its exact shop ID only after real field sources are unavailable;
    // the shop must not acquire invented default stock for that custom need.
    if (hasGoal && canUseKioskAtWorldTime(day, phase)) {
      const customIds = (growth?.missing || []).filter(row => {
        const item = publicItems.find(candidate => String(candidate._id) === String(row.itemId));
        return !row.zones?.length && inferItemCategory(item) === 'material' && !classifySpecialByName(item?.name);
      }).map(row => row.itemId);
      if (customIds.length) {
        const move = kioskMove('키오스크 조달 검토', [], customIds);
        if (move) return move;
      }
    }
    if (needVf && isAtOrAfterWorldTime(day, phase, 4, 'day')) {
      const move = kioskMove('VF(키오스크 구매)', ['vf']);
      if (move) return move;
    }

    if ((needMeteor || needLife || needMithril || needForce) && canUseKioskAtWorldTime(day, phase)) {
      const move = kioskMove(needForce ? '포스코어(키오스크 구매)' : '전설 재료(키오스크 구매)', [...needKeys]);
      if (move) return move;
    }

    if (!shouldDeferVfForLegend && wantTransAny && !hasVfAny && isAtOrAfterWorldTime(day, phase, 4, 'day')) {
      const move = kioskMove('초월 목표 VF 구매', ['vf']);
      if (move) return move;
    }

    if (wantLegendAny && !hasLegendMatAny && canUseKioskAtWorldTime(day, phase)) {
      const move = kioskMove('전설 목표 재료 구매', ['meteor', 'life_tree', 'mithril', 'force_core']);
      if (move) return move;
    }
  }

  if (wantTransAny && !shouldDeferVfForLegend) {
    const transTargets = uniqStrings(
      transcendCrates
        .filter((c) => c && !c.opened && c.zoneId)
        .map((c) => String(c.zoneId))
        .filter((zid) => zid && !forbiddenIds.has(String(zid)))
    );
    if (isAtOrAfterWorldTime(day, phase, 4, 'night') && transTargets.length) {
      result.targets = transTargets;
      result.reason = '초월 장비 선택 상자';
      markObjectiveTarget(result, actor, 'transcend_crate', 'transcend_pick');
      return result;
    }
  }

  const style = squadStrategy(actor);
  const discretionary = !openingGrowth && !hasNamedRareNeed && !hasGoal && !s?.endgame && !needVf;
  if (discretionary && zoneGraph && !isSoloMatch && !craftGoal?.target && !farmCredits && !spendSurplus
    && getCombatSpaceId(actor) === WORLD_COMBAT_SPACE
    && (style === 'ambush' || (style === 'attack' && actor.hp > .65 * actor.maxHp))) {
    const { plan, untested } = chooseLocalContest({ actor, style, zoneGraph, coreNodes, crates, bosses, day, phase, forbiddenIds, ruleset, publicItems });
    if (plan) return plan;
    coreNodes = coreNodes.filter(untested);
    crates = crates.filter(untested);
  }
  const activeCoreZones = uniqStrings(
    coreNodes
      .filter((n) => n && !n.picked && n.zoneId)
      .filter((n) => !hasNamedRareNeed || (needMeteor && n.kind === 'meteor') || (needLife && n.kind === 'life_tree'))
      .map((n) => String(n.zoneId))
      .filter((zid) => zid && !forbiddenIds.has(String(zid)))
  );
  // Only divert discretionary roaming. A named recipe, opening route or
  // expiring rift keeps its existing precedence.
  if (discretionary) {
    const here = String(actor?.zoneId || '');
    if (!zoneGraph && style === 'ambush' && activeCoreZones.includes(here) && isAtOrAfterWorldTime(day, phase, 1, 'night')) {
      return markObjectiveTarget({ targets: [here], reason: '특수 재료 매복' }, actor, 'natural_core', 'core');
    }
    if (style === 'attack' && actor.hp > .65 * actor.maxHp) {
      for (const [key, unlockDay, unlockPhase] of [['omega', 4, 'day'], ['alpha', 2, 'night']]) {
        const boss = bosses[key];
        if (!boss?.alive || !boss.zoneId || forbiddenIds.has(String(boss.zoneId))
          || (zoneGraph && (boss.engagedBy || Number(boss.spawnedDay || 0) > day || !findBossPrimaryDrop(key, publicItems, ruleset)?._id))
          || !isAtOrAfterWorldTime(day, phase, unlockDay, unlockPhase)) continue;
        return markObjectiveTarget({ targets: [String(boss.zoneId)], reason: key === 'omega' ? '오메가 선점' : '알파 선점' }, actor, 'boss', key);
      }
    }
  }
  if (isAtOrAfterWorldTime(day, phase, 1, 'night') && activeCoreZones.length) {
    const key = String(actor?._id || actor?.id || actor?.name || '');
    const roll = (hash32(key) % 100) / 100;
    const forceContest = (wantLegendAny && !hasLegendMatAny) || needMeteor || needLife || needMithril || needForce || needVf;
    const contest = forceContest || roll < 0.90;
    if (contest) {
      result.targets = activeCoreZones;
      result.reason = '특수 재료 오브젝트';
      markObjectiveTarget(result, actor, 'natural_core', 'core');
      return result;
    }
  }

  if (farmCredits && s?.wildlife && typeof s.wildlife === 'object') {
    const top = pickWildlifeTargets();
    if (top.length) {
      result.targets = top;
      result.reason = '크레딧 파밍(야생동물)';
      return result;
    }
  }

  const hasStrategicFarmGoal = hasGoal
    || needVf
    || needMeteor
    || needLife
    || needMithril
    || needForce
    || (wantLegendAny && !hasLegendMatAny)
    || (wantTransAny && !hasVfAny);
  if (!hasStrategicFarmGoal && isAtOrAfterWorldTime(day, phase, 1, 'night')) {
    const top = pickWildlifeTargets();
    if (top.length && simulationRandom() < 0.46) {
      result.targets = top;
      result.reason = '야생동물 사냥';
      return result;
    }
  }

  if (spendSurplus && canUseKioskAtWorldTime(day, phase) && kioskZones.length) {
    const move = kioskMove('surplus credits kiosk', ['meteor', 'life_tree', 'mithril', 'force_core', 'vf']);
    if (move) return move;
  }

  if (needVf) {
    if (isAtOrAfterWorldTime(day, phase, 5, 'day') && bosses?.weakline?.alive && bosses.weakline.zoneId && !forbiddenIds.has(String(bosses.weakline.zoneId))) {
      result.targets = [String(bosses.weakline.zoneId)];
      result.reason = 'VF(위클라인)';
      markObjectiveTarget(result, actor, 'boss', 'weakline');
      return result;
    }
    if (isAtOrAfterWorldTime(day, phase, 4, 'day') && kioskZones.length) {
      const move = kioskMove('VF(키오스크)', ['vf']);
      if (move) return move;
    }
  }

  if (wantLegendAny && !hasLegendMatAny && !hasNamedRareNeed) {
    const crateTargetsAny = uniqStrings(
      crates
        .filter((c) => c && !c.opened && c.zoneId)
        .map((c) => String(c.zoneId))
        .filter((zid) => zid && !forbiddenIds.has(String(zid)))
    );
    if (isAtOrAfterWorldTime(day, phase, 2, 'night') && crateTargetsAny.length) {
      result.targets = crateTargetsAny;
      result.reason = '특수재료(전설상자)';
      markObjectiveTarget(result, actor, 'legendary_crate', 'legendary_material');
      return result;
    }

    const coreTargetsAny = uniqStrings(
      coreNodes
        .filter((n) => n && !n.picked && n.zoneId)
        .map((n) => String(n.zoneId))
        .filter((zid) => zid && !forbiddenIds.has(String(zid)))
    );
    if (isAtOrAfterWorldTime(day, phase, 1, 'night') && coreTargetsAny.length) {
      result.targets = coreTargetsAny;
      result.reason = '특수 재료 오브젝트';
      markObjectiveTarget(result, actor, 'natural_core', 'core');
      return result;
    }

    if (isAtOrAfterWorldTime(day, phase, 2, 'night') && bosses?.alpha?.alive && bosses.alpha.zoneId && !forbiddenIds.has(String(bosses.alpha.zoneId))) {
      result.targets = [String(bosses.alpha.zoneId)];
      result.reason = '특수재료(알파)';
      markObjectiveTarget(result, actor, 'boss', 'alpha');
      return result;
    }
    if (isAtOrAfterWorldTime(day, phase, 4, 'day') && bosses?.omega?.alive && bosses.omega.zoneId && !forbiddenIds.has(String(bosses.omega.zoneId))) {
      result.targets = [String(bosses.omega.zoneId)];
      result.reason = '특수재료(오메가)';
      markObjectiveTarget(result, actor, 'boss', 'omega');
      return result;
    }

    if (canUseKioskAtWorldTime(day, phase) && kioskZones.length) {
      const move = kioskMove('특수재료(키오스크)', ['meteor', 'life_tree', 'mithril', 'force_core']);
      if (move) return move;
    }
  }

  if (needMeteor || needLife) {
    const kinds = [];
    if (needMeteor) kinds.push('meteor');
    if (needLife) kinds.push('life_tree');

    const targets = coreNodes
      .filter((n) => n && !n.picked && kinds.includes(String(n.kind)) && n.zoneId)
      .map((n) => String(n.zoneId))
      .filter((zid) => zid && !forbiddenIds.has(String(zid)));
    const uniq = uniqStrings(targets);

    if (uniq.length) {
      result.targets = uniq;
      result.reason = needMeteor && needLife ? '특수 재료(운석/생명의 나무)' : needMeteor ? '특수 재료(운석)' : '특수 재료(생명의 나무)';
      markObjectiveTarget(result, actor, 'natural_core', needMeteor && needLife ? 'core' : needMeteor ? 'meteor' : 'life_tree');
      return result;
    }

    if (canUseKioskAtWorldTime(day, phase) && kioskZones.length) {
      const move = kioskMove('특수 재료(키오스크)', kinds);
      if (move) return move;
    }
  }

  if (needMithril) {
    if (isAtOrAfterWorldTime(day, phase, 2, 'night') && bosses?.alpha?.alive && bosses.alpha.zoneId && !forbiddenIds.has(String(bosses.alpha.zoneId))) {
      result.targets = [String(bosses.alpha.zoneId)];
      result.reason = '미스릴(알파)';
      markObjectiveTarget(result, actor, 'boss', 'alpha');
      return result;
    }

    const crateTargets = uniqStrings(
      crates
        .filter((c) => c && !c.opened && c.zoneId)
        .map((c) => String(c.zoneId))
        .filter((zid) => zid && !forbiddenIds.has(String(zid)))
    );
    if (isAtOrAfterWorldTime(day, phase, 2, 'night') && crateTargets.length) {
      result.targets = crateTargets;
      result.reason = '미스릴(전설상자)';
      markObjectiveTarget(result, actor, 'legendary_crate', 'legendary_material');
      return result;
    }

    if (canUseKioskAtWorldTime(day, phase) && kioskZones.length) {
      const move = kioskMove('미스릴(키오스크)', ['mithril']);
      if (move) return move;
    }
  }

  if (needForce) {
    if (isAtOrAfterWorldTime(day, phase, 4, 'day') && bosses?.omega?.alive && bosses.omega.zoneId && !forbiddenIds.has(String(bosses.omega.zoneId))) {
      result.targets = [String(bosses.omega.zoneId)];
      result.reason = '포스코어(오메가)';
      markObjectiveTarget(result, actor, 'boss', 'omega');
      return result;
    }

    const crateTargets = uniqStrings(
      crates
        .filter((c) => c && !c.opened && c.zoneId)
        .map((c) => String(c.zoneId))
        .filter((zid) => zid && !forbiddenIds.has(String(zid)))
    );
    if (isAtOrAfterWorldTime(day, phase, 2, 'night') && crateTargets.length) {
      result.targets = crateTargets;
      result.reason = '포스코어(전설상자)';
      markObjectiveTarget(result, actor, 'legendary_crate', 'legendary_material');
      return result;
    }

    if (canUseKioskAtWorldTime(day, phase) && kioskZones.length) {
      const move = kioskMove('포스코어(키오스크)', ['force_core']);
      if (move) return move;
    }
  }

  if (hasGoal) {
    const zonesForGoal = pickGoalResourceZoneTargets(mapObj, s, forbiddenIds, miss, itemMetaById, itemNameById);
    if (zonesForGoal.length) {
      result.targets = zonesForGoal;
      result.reason = '재료 파밍(목표)';
      return result;
    }
  }

  const crateTargets = uniqStrings(
      crates
        .filter((c) => c && !c.opened && c.zoneId)
        .map((c) => String(c.zoneId))
        .filter((zid) => zid && !forbiddenIds.has(String(zid)))
    );
  if (isAtOrAfterWorldTime(day, phase, 2, 'night') && crateTargets.length && simulationRandom() < 0.30) {
    result.targets = crateTargets;
    result.reason = '전설상자 탐색';
    markObjectiveTarget(result, actor, 'legendary_crate', 'legendary_material');
    return result;
  }

  const coreTargets = uniqStrings(
    coreNodes
      .filter((n) => n && !n.picked && n.zoneId)
      .map((n) => String(n.zoneId))
      .filter((zid) => zid && !forbiddenIds.has(String(zid)))
  );
  if (isAtOrAfterWorldTime(day, phase, 1, 'night') && coreTargets.length && simulationRandom() < 0.32) {
    result.targets = coreTargets;
    result.reason = '특수 재료 탐색';
    markObjectiveTarget(result, actor, 'natural_core', 'core');
    return result;
  }

  return result;
}
