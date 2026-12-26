import { getErWeaponProfile } from '../../../utils/erMeta.js';
import { roleName } from '../../characters/_lib/characterRoles.js';
import { SQUAD_STRATEGIES, squadStrategy } from './squadStrategyRuntime.js';

export const STRATEGY_NOTES = Object.freeze({
  balanced: '균형 · 장비와 전투력을 함께 살피고 불리하면 물러납니다.',
  attack: '공세 · 이길 만한 교전에 먼저 들어가고, 체력이 더 떨어지면 후퇴합니다.',
  growth: '장비 성장 · 필요한 재료가 많은 길을 우선하며, 위험해지면 제작보다 생존을 택합니다.',
  ambush: '매복 · 현 위치에서 목표를 지키고 적이 모이면 광역기를 우선합니다. 위험하면 자리를 내줍니다.',
  avoid: '생존 · 적이 적은 경로와 이른 후퇴를 우선합니다. 안전하게 빠질 길이 없다면 싸울 수 있습니다.',
});

const actorId = (actor) => String(actor?._id || actor?.id || '');
const actorName = (actor) => actor?.name || actor?.nickname || '이름 없음';
const cleanIds = (ids) => Array.isArray(ids) ? ids.filter(Boolean).map(String) : [];
const distinct = (rows) => [...new Set(rows)];
const label = (map, id) => map.get(id) || (id === '__default__' ? '자동 배치' : id);

// Display existing opening plans only. Never call a route generator or consume
// the simulation's random stream while a player browses the roster.
export function buildPregameIndex(map, items = []) {
  const zones = new Map((map?.zones || []).map(zone => [String(zone.zoneId || zone._id || zone.id), zone.name]));
  const itemNames = new Map();
  for (const item of items || []) {
    for (const id of [item?._id, item?.itemKey, item?.externalId]) {
      if (id && !itemNames.has(String(id))) itemNames.set(String(id), item.name || String(id));
    }
  }
  return { zones, itemNames };
}

export function describeTeamPlan(members, index) {
  const materials = new Map(), visits = new Map();
  const rows = members.map((actor, position) => {
    const start = String(actor.zoneId || '');
    const route = cleanIds(actor.routePlanZoneIds);
    if (start && route[0] !== start) route.unshift(start);
    for (const zone of distinct(route)) {
      if (zone === '__default__' || index.zones.size && !index.zones.has(zone)) continue;
      const visit = visits.get(zone) || { zone, count: 0, steps: 0, endings: 0 };
      visit.count++;
      visit.steps += route.indexOf(zone);
      if (route.at(-1) === zone) visit.endings++;
      visits.set(zone, visit);
    }
    const quantities = actor.routePlanRequiredQtyById || {};
    const name = members.some((other) => other !== actor && actorName(other) === actorName(actor))
      ? `${actorName(actor)} (${position + 1}번)` : actorName(actor);
    for (const id of distinct([...cleanIds(actor.routePlanRequiredItemIds), ...Object.keys(quantities)])) {
      const item = materials.get(id) || { id, name: label(index.itemNames, id), users: [], qty: 0 };
      item.users.push(name);
      item.qty += Math.max(1, Number(quantities[id]) || 1);
      materials.set(id, item);
    }
    const weapon = actor.runWeaponType || actor.weaponType;
    const range = Number(actor.stats?.attackRange || 0);
    const target = actor.routePlanTargetNamesBySlot?.weapon;
    return {
      id: actorId(actor), name, role: roleName(actor.erRole), weapon: weapon || '무기 자동',
      distance: weapon ? (getErWeaponProfile(weapon).ranged ? '원거리' : '근거리') : '',
      range: range > 0 ? `기본 ${Number(range.toFixed(2))}m` : '',
      route: route.map(zone => label(index.zones, zone)).join(' → ') || '출발지 자동 배치',
      target: target || '', start,
    };
  });
  // Shared stops rank first. A common finish needs less backtracking than a
  // common start. Without overlap show the best individual endpoint as a hint.
  const candidate = [...visits.values()].sort((a, b) => b.count - a.count || b.endings - a.endings || a.steps - b.steps)[0];
  const overlap = [...materials.values()].filter(item => item.users.length > 1)
    .sort((a, b) => b.users.length - a.users.length || b.qty - a.qty);
  const split = distinct(rows.map(row => row.start).filter(Boolean)).length > 1;
  const distances = distinct(rows.map(row => row.distance).filter(Boolean));
  return {
    rows, overlap, split, composition: distances.length > 1 ? '근거리·원거리 혼합' : distances[0] || '사거리 미정',
    rally: candidate && rows.length > 1 ? {
      zone: label(index.zones, candidate.zone), count: candidate.count,
      reason: candidate.count > 1 ? `${candidate.count}명의 경로가 겹침` : '공통 경로 없음 · 개별 경로 종착지',
    } : null,
  };
}

export function capturePregameChoices({ teams, matchMode, activeMap, settings, characterSkillsEnabled,
  winnerPredictionId, sponsorTeamId, withoutPerks, runSeed, observedTeamId }) {
  const solo = matchMode === 'solo';
  return {
    fields: {
      '경기 방식': matchMode, '지도': activeMap?._id || activeMap?.id || activeMap?.name, '규칙': settings?.rulesetId,
      '캐릭터 스킬': characterSkillsEnabled, '승자 예측': winnerPredictionId, '후원 대상': sponsorTeamId,
      '특전 적용': withoutPerks, '경기 시드': runSeed, '관전 대상': observedTeamId,
    },
    teams: (teams || []).map(team => ({
      id: team.id, name: team.name, strategy: solo ? '' : squadStrategy(team.members[0]),
      ids: team.members.map(actorId),
      loadout: team.members.map(actor => JSON.stringify([actor.name, actor.weaponType, actor.erRole,
        actor.tacticalSkill, actor.goalLoadouts, actor.characterSkills, actor.characterSkillLevels, actor.uniqueResource])),
    })),
  };
}

export function describePregameChanges(before, now) {
  const changes = Object.keys(now.fields).filter(key => before.fields[key] !== now.fields[key]);
  if (before.fields['경기 방식'] !== now.fields['경기 방식']) return [...changes, '팀 재배정'];
  for (const team of now.teams) {
    const old = before.teams.find(other => other.id === team.id);
    if (!old || JSON.stringify(old.ids) !== JSON.stringify(team.ids)) changes.push(`${team.name} 편성`);
    else if (team.loadout.some((value, i) => value !== old.loadout[i])) changes.push(`${team.name} 캐릭터 설정`);
    if (old && old.strategy !== team.strategy) {
      changes.push(`${team.name} ${SQUAD_STRATEGIES[old.strategy]} → ${SQUAD_STRATEGIES[team.strategy]}`);
    }
  }
  return changes;
}
