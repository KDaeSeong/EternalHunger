import {
  ZONES, WORLD_REGIONS, IRRIGATION_PROJECT_ID, RIVAL_TRIBES, clamp, difficultyPreset,
  normalizeExplorationState, normalizeDiplomacyState,
} from '../primitiveArchiveData.js';
import { itemName, objectParticle } from '../primitiveArchiveText.js';
import { recordFounderDeath } from '../primitiveArchiveFounders.js';
import { observeLineageDeaths } from '../primitiveArchiveLineage.js';
import { isAnnualMode } from '../primitiveArchiveCalendar.js';
import {
  normalizeState, addLog, addItems, hasTechPassive, passiveStackCount, getActor, updateActor,
  EVENT_CHAIN_TTL_DAYS, EVENT_CHAIN_DEFS, normalizeEventChains,
} from './state.js';
import { hasCompletedProject, formatGains } from './projects.js';
import { isEquipped } from './equipment.js';
import { actionChance, DRILL_DAMAGE_REDUCTION, drillCharges } from './actionRules.js';

export function contactRivalTribeForRegion(state, regionId) {
  const rival = RIVAL_TRIBES.find((row) => row.homeRegionId === regionId);
  if (!rival) return state;
  const diplomacy = normalizeDiplomacyState(state.diplomacy);
  const contact = diplomacy.contacts[rival.id];
  if (contact?.known) return state;
  return addLog({
    ...state,
    diplomacy: {
      ...diplomacy,
      contacts: {
        ...diplomacy.contacts,
        [rival.id]: { ...contact, known: true },
      },
      lastContactId: rival.id,
      contactSerial: Number(diplomacy.contactSerial || 0) + 1,
    },
  }, `경쟁 부족 접촉: ${rival.name}. ${rival.greeting}`);
}

export function canSelectActionZone(state) {
  if (isAnnualMode(state)) return false;
  return hasTechPassive(state, 'ZONE_SELECTION');
}

export function getRegion(regionId) {
  return WORLD_REGIONS.find((region) => region.id === regionId) || null;
}

export function regionRows(state) {
  const current = normalizeState(state);
  const exploration = normalizeExplorationState(current.exploration);
  const selectionUnlocked = canSelectActionZone(current);
  return WORLD_REGIONS.map((region) => {
    const zone = ZONES.find((row) => row.id === region.zoneId) || ZONES[0];
    const revealed = Boolean(exploration.revealed?.[region.id]);
    return {
      ...region,
      zone,
      zoneName: zone.name,
      revealed,
      visits: Number(exploration.visits?.[region.id] || 0),
      selected: exploration.selectedRegionId === region.id,
      selectable: selectionUnlocked && revealed && !region.safe,
      recentlyDiscovered: exploration.lastDiscoveredId === region.id && Number(exploration.discoverySerial || 0) > 0,
      dangerLabel: region.danger <= 1 ? '안전' : region.danger <= 3 ? '주의' : '위험',
      yieldPct: Math.round(Number(region.yieldBonus || 0) * 100),
      rarePct: Math.round(Number(region.rareBonus || 0) * 100),
    };
  });
}

export function updateActorAfterActionDamage(state, actorId, patch, damage, reason) {
  const before = getActor(state, actorId);
  const hpBefore = Number(before?.hp || 0);
  const next = updateActor(state, actorId, patch);
  const after = getActor(next, actorId);
  if (hpBefore <= 0 || Number(after?.hp || 0) > 0) return next;
  const record = {
    day: Number(state.day || 1),
    source: 'action',
    hpBefore,
    damage: Math.max(0, Number(damage || 0)),
    coldDamage: 0,
    hungerDamage: 0,
    hypothermiaDamage: 0,
    reason,
  };
  return observeLineageDeaths(recordFounderDeath(addLog({
    ...next,
    party: next.party.map((member) => member.id === actorId ? { ...member, deathRecord: record } : member),
  }, `사망: ${after?.name || actorId} HP ${hpBefore}→${Number(after?.hp || 0)} · 원인 ${reason} (피해 ${record.damage}).`), actorId, record));
}

function withEventCounter(state) {
  return {
    ...state,
    counters: {
      ...state.counters,
      events: Number(state.counters?.events || 0) + 1,
    },
  };
}

export function addEventLog(state, message) {
  return addLog(withEventCounter(state), `탐험 사건: ${message}`);
}

export const RARE_RESOURCE_IDS = ['obsidian_shard', 'dino_hide', 'dino_bone', 'mutant_gland', 'rune_shard'];

export function activeEventChains(state) {
  const currentDay = Math.max(1, Number(state?.day || 1));
  return normalizeEventChains(state?.eventChains, currentDay)
    .filter((chain) => !chain.resolved && Number(chain.expiresDay || 0) >= currentDay);
}

function eventChainKindFromRewards(rewards, action = '', zoneId = '') {
  const ids = new Set((Array.isArray(rewards) ? rewards : []).map(([id]) => String(id || '')));
  if (ids.has('rune_shard')) return 'rune_cache';
  if (ids.has('mutant_gland')) return 'mutant_nest';
  if (ids.has('dino_hide') || ids.has('dino_bone')) return 'megafauna_tracks';
  if (ids.has('obsidian_shard')) return 'obsidian_vein';
  if (String(zoneId) === 'plains' && action === 'hunt') return 'megafauna_tracks';
  if (String(zoneId) === 'cave' && action === 'gather') return 'obsidian_vein';
  return '';
}

function openEventChain(state, kind, params = {}) {
  const def = EVENT_CHAIN_DEFS[kind];
  if (!def) return { state, added: false, chain: null };
  const day = Math.max(1, Number(state?.day || 1));
  const chains = normalizeEventChains(state?.eventChains, day);
  const zoneId = String(params.zoneId || '');
  const existing = chains.find((chain) => (
    !chain.resolved
    && chain.kind === kind
    && String(chain.zoneId || '') === zoneId
    && Number(chain.expiresDay || 0) >= day
  ));
  if (existing) return { state: { ...state, eventChains: chains }, added: false, chain: existing };

  const chain = {
    id: `event-chain-${kind}-${zoneId || 'field'}-${day}-${chains.length}`,
    kind,
    zoneId,
    source: String(params.source || ''),
    startedDay: day,
    expiresDay: day + EVENT_CHAIN_TTL_DAYS,
    resolved: false,
    resolvedDay: 0,
  };
  return {
    state: { ...state, eventChains: [chain, ...chains].slice(0, 12) },
    added: true,
    chain,
  };
}

function openEventChainFromRewards(state, rewards, context = {}) {
  const kind = eventChainKindFromRewards(rewards, context.action, context.zoneId);
  if (!kind) return { state, text: '' };
  const opened = openEventChain(state, kind, { zoneId: context.zoneId, source: context.action });
  const def = EVENT_CHAIN_DEFS[kind];
  return {
    state: opened.state,
    text: opened.added && def ? ` 이어지는 단서: ${def.title}.` : '',
  };
}

export function resolveEventChain(state, chainId, ok) {
  const day = Math.max(1, Number(state?.day || 1));
  return {
    ...state,
    eventChains: normalizeEventChains(state?.eventChains, day).map((chain) => (
      String(chain.id) === String(chainId)
        ? { ...chain, resolved: true, resolvedDay: day, ok: Boolean(ok) }
        : chain
    )),
  };
}

export function hasEventSupportGear(state, actorId, action) {
  if (action === 'hunt') {
    return ['bow', 'spear', 'atlatl', 'obsidian_blade', 'hunter_talisman']
      .some((itemId) => isEquipped(state, actorId, itemId));
  }
  if (action === 'gather') {
    return ['stone_axe', 'bone_pick', 'flint_knife', 'gatherer_charm']
      .some((itemId) => isEquipped(state, actorId, itemId));
  }
  return false;
}

export function eventRiskDamage(state, actorId, base, action = '') {
  let damage = Number(base || 0);
  if (action === 'hunt' && hasTechPassive(state, 'MEGAFAUNA_RISK_DOWN')) damage -= 3;
  if (action === 'hunt' && hasTechPassive(state, 'HUNT_RISK_DOWN')) damage -= 2;
  if (action === 'hunt' && hasTechPassive(state, 'HUNT_RISK_DOWN_2')) damage -= 2;
  if (action === 'hunt' && hasTechPassive(state, 'HUNT_RISK_DOWN_3')) damage -= 3;
  if (action === 'hunt' && hasTechPassive(state, 'CHAINMAIL_RISK_DOWN')) damage -= 2;
  if (action === 'hunt' && hasTechPassive(state, 'MILITARY_ORDER_RISK_DOWN')) damage -= 2;
  if (action === 'hunt' && hasTechPassive(state, 'CASTLE_DEFENSE_UP')) damage -= 2;
  if (action === 'hunt' && hasTechPassive(state, 'PLATE_ARMOR_RISK_DOWN')) damage -= 4;
  if (action === 'hunt' && hasTechPassive(state, 'TRACE_FORT_DAMAGE_DOWN')) damage -= 2;
  if (action === 'hunt' && hasTechPassive(state, 'PROFESSIONAL_OFFICERS_RISK_DOWN')) damage -= 3;
  if (action === 'hunt' && hasTechPassive(state, 'SHIP_OF_LINE_DEFENSE_UP')) damage -= 3;
  if (action === 'hunt') {
    damage -= Math.ceil((
      passiveStackCount(state, 'MODERN_MILITARY_TECH_STACK')
      + passiveStackCount(state, 'MODERN_MILITARY_CIVIC_STACK')
    ) / 2);
  }
  if (hasEventSupportGear(state, actorId, action)) damage -= 2;
  if (Number(state.exploration?.patrolCharges || 0) > 0) damage -= 4;
  if (action === 'hunt' && drillCharges(state) > 0) damage -= DRILL_DAMAGE_REDUCTION;
  return Math.max(1, Math.round(damage));
}

export function huntFailureDamage(state) {
  let damage = 11;
  if (hasTechPassive(state, 'MEGAFAUNA_RISK_DOWN')) damage -= 3;
  if (hasTechPassive(state, 'HUNT_RISK_DOWN')) damage -= 2;
  if (hasTechPassive(state, 'HUNT_RISK_DOWN_2')) damage -= 2;
  if (hasTechPassive(state, 'HUNT_RISK_DOWN_3')) damage -= 3;
  if (hasTechPassive(state, 'CHAINMAIL_RISK_DOWN')) damage -= 2;
  if (hasTechPassive(state, 'MILITARY_ORDER_RISK_DOWN')) damage -= 2;
  if (hasTechPassive(state, 'CASTLE_DEFENSE_UP')) damage -= 2;
  if (hasTechPassive(state, 'PLATE_ARMOR_RISK_DOWN')) damage -= 4;
  if (hasTechPassive(state, 'TRACE_FORT_DAMAGE_DOWN')) damage -= 2;
  if (hasTechPassive(state, 'PROFESSIONAL_OFFICERS_RISK_DOWN')) damage -= 3;
  if (hasTechPassive(state, 'SHIP_OF_LINE_DEFENSE_UP')) damage -= 3;
  damage -= Math.ceil((
    passiveStackCount(state, 'MODERN_MILITARY_TECH_STACK')
    + passiveStackCount(state, 'MODERN_MILITARY_CIVIC_STACK')
  ) / 2);
  if (hasCompletedProject(state, 'palisade')) damage -= 2;
  if (Number(state.exploration?.patrolCharges || 0) > 0) damage -= 4;
  if (drillCharges(state) > 0) damage -= DRILL_DAMAGE_REDUCTION;
  return Math.max(2, damage);
}

function chooseWeightedEvent(rng, events) {
  const rows = events.filter(Boolean);
  const total = rows.reduce((sum, event) => sum + Math.max(0.01, Number(event.weight || 1)), 0);
  let roll = rng() * total;
  for (const event of rows) {
    roll -= Math.max(0.01, Number(event.weight || 1));
    if (roll <= 0) return event;
  }
  return rows[0] || null;
}

function zoneGatherEvents(zoneId, state) {
  const late = Number(state.day || 1) >= 6;
  if (zoneId === 'river') {
    return [
      { weight: 3, title: '점토 퇴적층', rewards: [['clay', 2], ['herb', 1]], note: '진흙 아래에 보존 상태가 좋은 점토층을 찾았습니다.' },
      { weight: 1.4, title: '강가 수지 표본', rewards: [['resin', 1], ['clay', 1]], note: '젖은 나무껍질 사이에서 굳은 수지를 떼어냈습니다.' },
    ];
  }
  if (zoneId === 'cave') {
    return [
      { weight: 2.4, title: '검은 유리맥', rewards: [['obsidian_shard', late ? 2 : 1], ['flint', 1]], staminaLoss: 2, note: '동굴 벽 안쪽의 검은 유리맥을 조심스럽게 떼어냈습니다.' },
      { weight: 1.2, title: '마른 뼈층', rewards: [['bone', 2], ['tooth', 1]], note: '오래된 짐승 뼈가 쌓인 층을 발견했습니다.' },
    ];
  }
  if (zoneId === 'plains') {
    return [
      { weight: 2.2, title: '거대 발자국', rewards: [['dino_bone', 1], ['fiber', 1]], staminaLoss: 2, note: '초원에 깊게 남은 발자국 주변에서 공룡 뼈 조각을 찾았습니다.' },
      { weight: 1.8, title: '숨은 베리 군락', rewards: [['berry', 2], ['herb', 1]], note: '풀숲 안쪽에서 먹을 수 있는 베리 군락을 발견했습니다.' },
      late ? { weight: 0.7, title: '룬 파편 반짝임', rewards: [['rune_shard', 1]], note: '해질녘 풀밭 사이에서 이상한 빛을 내는 파편을 주웠습니다.' } : null,
    ];
  }
  return [
    { weight: 2.6, title: '수지 고목', rewards: [['resin', 1], ['wood', 1]], note: '오래된 나무에서 접착에 쓸 수 있는 수지를 얻었습니다.' },
    { weight: 1.6, title: '버섯 그늘', rewards: [['berry', 1], ['herb', 1]], note: '그늘진 나무뿌리 아래에서 약초와 식량을 챙겼습니다.' },
  ];
}

function zoneHuntEvents(zoneId, state) {
  const late = Number(state.day || 1) >= 6;
  if (zoneId === 'plains') {
    return [
      { weight: late ? 2.4 : 1.4, title: '메가파우나 몰이', rewards: [['meat', 3], ['dino_hide', 1], ['dino_bone', 1]], damage: 8, staminaLoss: 4, note: '큰 사냥감을 몰아붙여 귀한 부산물을 확보했습니다.' },
      { weight: 1.8, title: '빠른 초식동물', rewards: [['meat', 2], ['hide', 1], ['sinew', 1]], damage: 3, note: '무리에서 떨어진 초식동물을 짧게 제압했습니다.' },
      late ? { weight: 0.55, title: '룬이 박힌 뼈', rewards: [['rune_shard', 1], ['dino_bone', 1]], damage: 5, note: '이상한 문양이 남은 뼈 조각을 회수했습니다.' } : null,
    ];
  }
  if (zoneId === 'cave') {
    return [
      { weight: 2.1, title: '동굴 포식자 둥지', rewards: [['bone', 2], ['tooth', 1], ['mutant_gland', 1]], damage: 9, staminaLoss: 3, note: '동굴 깊은 곳의 포식자 둥지를 정리했습니다.' },
      { weight: 1.3, title: '낡은 사냥 흔적', rewards: [['hide', 1], ['sinew', 1], ['obsidian_shard', 1]], damage: 4, note: '이전 사냥 흔적에서 쓸 수 있는 재료를 회수했습니다.' },
    ];
  }
  if (zoneId === 'river') {
    return [
      { weight: 2.4, title: '강변 사냥', rewards: [['meat', 2], ['bone', 1]], damage: 2, note: '물을 마시러 온 작은 짐승을 포착했습니다.' },
      { weight: 1.1, title: '젖은 발자국 추적', rewards: [['tooth', 1], ['sinew', 1]], damage: 3, note: '젖은 발자국을 따라가 사냥 부산물을 챙겼습니다.' },
    ];
  }
  return [
    { weight: 2.6, title: '숲속 매복', rewards: [['meat', 1], ['hide', 1], ['sinew', 1]], damage: 3, note: '나무 사이에서 짧은 매복 사냥에 성공했습니다.' },
    { weight: 1.2, title: '날카로운 이빨', rewards: [['tooth', 1], ['hide', 1]], damage: 5, note: '위험한 짐승을 가까스로 제압하고 이빨을 회수했습니다.' },
  ];
}

function fallbackZoneEventReward(zoneId, action) {
  if (action === 'gather') {
    if (zoneId === 'river') return [['herb', 1], ['clay', 1]];
    if (zoneId === 'cave') return [['flint', 1], ['obsidian_shard', 1]];
    if (zoneId === 'plains') return [['berry', 1], ['fiber', 1]];
    return [['resin', 1], ['berry', 1]];
  }
  if (zoneId === 'plains' || zoneId === 'cave') return [['dino_hide', 1], ['dino_bone', 1]];
  return [['tooth', 1], ['sinew', 1]];
}

export function applyExplorationEvent(state, { actorId, action, zoneId = '', ok = true, recipe = null, rng = Math.random } = {}) {
  const chance = ok ? 0.12 : 0.08;
  if (rng() > chance) return state;
  const actor = getActor(state, actorId);
  let next = state;

  if (action === 'gather') {
    if (ok) {
      const event = chooseWeightedEvent(rng, zoneGatherEvents(zoneId, next)) || {};
      const rewards = (event.rewards || fallbackZoneEventReward(zoneId, 'gather')).filter(([, qty]) => qty > 0);
      next = { ...next, inventory: addItems(next.inventory, rewards) };
      const chainResult = openEventChainFromRewards(next, rewards, { action: 'gather', zoneId });
      next = chainResult.state;
      if (Number(event.staminaLoss || 0) > 0) {
        const target = getActor(next, actorId);
        next = updateActor(next, actorId, {
          stamina: clamp(Number(target.stamina || 0) - Number(event.staminaLoss || 0), 0, 100),
        });
      }
      const costText = Number(event.staminaLoss || 0) > 0 ? `, 스태미나 -${Number(event.staminaLoss || 0)}` : '';
      const title = event.title || '숨겨진 흔적';
      return addEventLog(next, `${actor.name} 학생이 ${objectParticle(title)} 발견했습니다. ${event.note || '쓸 만한 단서를 챙겼습니다.'} ${formatGains(rewards)}${costText}.${chainResult.text}`);
    }
    const baseDamage = zoneId === 'cave' ? 4 : zoneId === 'river' ? 2 : 3;
    const damage = eventRiskDamage(next, actorId, baseDamage, 'gather');
    next = updateActorAfterActionDamage(next, actorId,
      { hp: clamp(Number(actor.hp || 0) - damage, 0, 100) }, damage, '탐험 중 피해');
    const failNote = zoneId === 'cave'
      ? '낙석을 피해 물러났습니다'
      : zoneId === 'river'
        ? '진흙에 발이 빠져 몸을 부딪쳤습니다'
        : '가시덤불에 긁혔습니다';
    return addEventLog(next, `${actor.name} 학생이 ${failNote}. HP -${damage}.`);
  }

  if (action === 'hunt') {
    if (ok) {
      const event = chooseWeightedEvent(rng, zoneHuntEvents(zoneId, next)) || {};
      const rewards = event.rewards || fallbackZoneEventReward(zoneId, 'hunt');
      const damage = eventRiskDamage(next, actorId, Number(event.damage || 4), 'hunt');
      const staminaLoss = Math.max(0, Number(event.staminaLoss || 0) - (hasEventSupportGear(next, actorId, 'hunt') ? 1 : 0));
      next = {
        ...next,
        inventory: addItems(next.inventory, rewards),
      };
      const chainResult = openEventChainFromRewards(next, rewards, { action: 'hunt', zoneId });
      next = chainResult.state;
      next = updateActorAfterActionDamage(next, actorId, {
        hp: clamp(Number(actor.hp || 0) - damage, 0, 100),
        stamina: clamp(Number(actor.stamina || 0) - staminaLoss, 0, 100),
      }, damage, '사냥 중 피해');
      const costText = [
        `HP -${damage}`,
        staminaLoss > 0 ? `스태미나 -${staminaLoss}` : '',
      ].filter(Boolean).join(', ');
      const title = event.title || '큰 사냥감의 흔적';
      return addEventLog(next, `${actor.name} 학생이 ${objectParticle(title)} 확보했습니다. ${event.note || '사냥 부산물을 챙겼습니다.'} ${formatGains(rewards)}, ${costText}.${chainResult.text}`);
    }
    const damage = eventRiskDamage(next, actorId, zoneId === 'plains' || zoneId === 'cave' ? 7 : 5, 'hunt');
    const staminaLoss = zoneId === 'plains' || zoneId === 'cave' ? 7 : 6;
    next = updateActorAfterActionDamage(next, actorId, {
      hp: clamp(Number(actor.hp || 0) - damage, 0, 100),
      stamina: clamp(Number(actor.stamina || 0) - staminaLoss, 0, 100),
    }, damage, '사냥 반격');
    const failName = zoneId === 'plains'
      ? '대형 짐승의 돌진'
      : zoneId === 'cave'
        ? '동굴 포식자의 반격'
        : '포식자의 추격';
    return addEventLog(next, `${actor.name} 학생이 ${failName}을 피해 달아났습니다. HP -${damage}, 스태미나 -${staminaLoss}.`);
  }

  if (action === 'craft') {
    if (!ok) return addEventLog(next, `${actor.name} 학생이 실패 원인을 기록했습니다. 다음 제작 판단에 도움이 됩니다.`);
    const [rewardId] = Object.keys(recipe?.reward || {});
    if (!rewardId) return state;
    next = { ...next, inventory: addItems(next.inventory, [[rewardId, 1]]) };
    return addEventLog(next, `${actor.name}의 정교한 마감으로 ${objectParticle(itemName(rewardId))} 추가로 얻었습니다.`);
  }

  if (action === 'camp') {
    next = {
      ...next,
      camp: { ...next.camp, fuel: Number(next.camp.fuel || 0) + 1 },
      party: next.party.map((member) => ({
        ...member,
        stamina: clamp(Number(member.stamina || 0) + 3, 0, 100),
      })),
    };
    return addEventLog(next, '캠프 동선이 안정됐습니다. 연료 +1, 전원 스태미나 +3.');
  }

  return state;
}

export function zoneEntryChance(state, chance = 1, context = {}) {
  const baseChance = Number(chance || 1);
  if (baseChance >= 1) return 1;
  const region = context.region || getRegion(context.regionId);
  return clamp(
    baseChance
      + (hasTechPassive(state, 'RARE_YIELD_UP') ? 0.06 : 0)
      + (hasTechPassive(state, 'RARE_YIELD_UP_2') ? 0.08 : 0)
      + (hasTechPassive(state, 'OPTICAL_SCIENCE_RARE_UP') ? 0.08 : 0)
      + (hasTechPassive(state, 'ADVANCED_METALLURGY_CRAFT_UP') ? 0.03 : 0)
      + (hasTechPassive(state, 'OCEANIC_MAP_RARE_UP') ? 0.08 : 0)
      + (hasTechPassive(state, 'CELESTIAL_NAVIGATION_RARE_UP') ? 0.08 : 0)
      + (hasTechPassive(state, 'MICROSCOPY_RARE_UP') ? 0.08 : 0)
      + Number(region?.rareBonus || 0)
      + (context.zoneId === 'cave' && hasTechPassive(state, 'MINERAL_YIELD_UP') ? 0.08 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'RIVER_YIELD_UP') ? 0.05 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'RIVER_YIELD_UP_2') ? 0.06 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'SHIPBUILDING_RIVER_UP') ? 0.07 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'HULL_RIVER_UP') ? 0.06 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'LATEEN_RIVER_UP') ? 0.04 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'NAVIGATION_RIVER_UP') ? 0.06 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'OCEAN_NAVIGATION_YIELD_UP') ? 0.08 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'DEEP_WATER_SHIPBUILDING_UP') ? 0.1 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'MARITIME_LAW_RESOURCE_UP') ? 0.06 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'GALLEON_RIVER_UP') ? 0.08 : 0),
    0,
    1,
  );
}

export function zoneBonusQuantityChance(state, context = {}) {
  const region = context.region || getRegion(context.regionId);
  return clamp(
    0.18
      + Number(region?.yieldBonus || 0)
      + (hasTechPassive(state, 'RESOURCE_YIELD_UP') ? 0.12 : 0)
      + (hasTechPassive(state, 'RESOURCE_YIELD_UP_2') ? 0.14 : 0)
      + (hasTechPassive(state, 'ROAD_RESOURCE_UP') ? 0.08 : 0)
      + (hasTechPassive(state, 'AQUEDUCT_RESOURCE_UP') ? 0.1 : 0)
      + (hasTechPassive(state, 'GUILD_YIELD_UP') ? 0.1 : 0)
      + (hasTechPassive(state, 'WINDMILL_RESOURCE_UP') ? 0.1 : 0)
      + (hasTechPassive(state, 'DRAINAGE_RESOURCE_UP') ? 0.1 : 0)
      + (hasTechPassive(state, 'STEAM_PUMP_RESOURCE_UP') ? 0.12 : 0)
      + (hasTechPassive(state, 'EARLY_STEAM_ENGINE_PRODUCTION_UP') ? 0.12 : 0)
      + passiveStackCount(state, 'MODERN_ENGINEERING_TECH_STACK') * 0.03
      + passiveStackCount(state, 'MODERN_ENGINEERING_CIVIC_STACK') * 0.02
      + (context.action === 'gather' && hasTechPassive(state, 'PLANT_YIELD_UP') ? 0.08 : 0)
      + (context.action === 'gather' && hasTechPassive(state, 'PLANT_YIELD_UP_2') ? 0.1 : 0)
      + (context.action === 'gather' && hasTechPassive(state, 'CROP_CALENDAR_YIELD_UP') ? 0.08 : 0)
      + (context.action === 'gather' && hasTechPassive(state, 'THREE_FIELD_YIELD_UP') ? 0.08 : 0)
      + (context.action === 'gather' && hasTechPassive(state, 'HEAVY_PLOUGH_YIELD_UP') ? 0.08 : 0)
      + (context.action === 'gather' && hasTechPassive(state, 'CROP_ROTATION_YIELD_UP') ? 0.1 : 0)
      + (context.action === 'gather' && hasTechPassive(state, 'IMPROVED_AGRICULTURE_YIELD_UP') ? 0.14 : 0)
      + (context.action === 'gather' && hasTechPassive(state, 'BOTANY_GATHER_UP') ? 0.08 : 0)
      + (context.action === 'gather' && hasTechPassive(state, 'NEW_CROP_YIELD_UP') ? 0.1 : 0)
      + (context.action === 'gather' && hasTechPassive(state, 'SEED_SELECTION_YIELD_UP') ? 0.12 : 0)
      + (context.action === 'gather' && hasTechPassive(state, 'MODERN_AGRONOMY_YIELD_UP') ? 0.15 : 0)
      + (context.action === 'gather' ? (
        passiveStackCount(state, 'MODERN_SURVIVAL_TECH_STACK')
        + passiveStackCount(state, 'MODERN_SURVIVAL_CIVIC_STACK')
      ) * 0.03 : 0)
      + (context.action === 'gather' && hasCompletedProject(state, IRRIGATION_PROJECT_ID) ? 0.12 : 0)
      + (context.action === 'hunt' && hasTechPassive(state, 'ANIMAL_YIELD_UP') ? 0.1 : 0)
      + (context.action === 'hunt' ? (
        passiveStackCount(state, 'MODERN_MILITARY_TECH_STACK')
        + passiveStackCount(state, 'MODERN_MILITARY_CIVIC_STACK')
      ) * 0.02 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'RIVER_YIELD_UP') ? 0.08 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'RIVER_YIELD_UP_2') ? 0.1 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'SHIPBUILDING_RIVER_UP') ? 0.12 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'HULL_RIVER_UP') ? 0.1 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'LATEEN_RIVER_UP') ? 0.06 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'NAVIGATION_RIVER_UP') ? 0.08 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'OCEAN_NAVIGATION_YIELD_UP') ? 0.1 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'DEEP_WATER_SHIPBUILDING_UP') ? 0.14 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'OCEANIC_MAP_RARE_UP') ? 0.08 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'CELESTIAL_NAVIGATION_RARE_UP') ? 0.08 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'MARITIME_LAW_RESOURCE_UP') ? 0.1 : 0)
      + (context.zoneId === 'river' && hasTechPassive(state, 'GALLEON_RIVER_UP') ? 0.12 : 0),
    0,
    0.9,
  );
}

export function revealedActionRegions(state) {
  const exploration = normalizeExplorationState(state?.exploration);
  return WORLD_REGIONS.filter((region) => exploration.revealed?.[region.id] && !region.safe);
}

export function resolveActionRegion(state, requestedRegionId, rng = Math.random) {
  const revealed = revealedActionRegions(state);
  const fallback = revealed[0] || WORLD_REGIONS.find((region) => !region.safe) || WORLD_REGIONS[0];
  if (canSelectActionZone(state)) {
    const requested = revealed.find((region) => region.id === requestedRegionId)
      || revealed.find((region) => region.zoneId === requestedRegionId)
      || revealed.find((region) => region.id === state.exploration?.selectedRegionId);
    return requested || fallback;
  }
  const index = Math.min(revealed.length - 1, Math.floor(clamp(Number(rng()), 0, 0.999999) * revealed.length));
  return revealed[index] || fallback;
}

export function actionChanceForRegion(state, actorId, action, region) {
  const base = actionChance(state, actorId, action, action === 'hunt' ? 0.42 : 0.5);
  const preset = difficultyPreset(state);
  return clamp(
    base - Number(region?.danger || 0) * 0.012,
    Number(preset.actionChanceFloor ?? 0.08),
    Number(preset.actionChanceCap ?? 0.95),
  );
}

export function regionalActionChanceForNormalizedState(current, actorId, action, requestedRegionId = '') {
  const regions = canSelectActionZone(current)
    ? [resolveActionRegion(current, requestedRegionId, () => 0)]
    : revealedActionRegions(current);
  if (!regions.length) return actionChance(current, actorId, action, action === 'hunt' ? 0.42 : 0.5);
  return regions.reduce((sum, region) => sum + actionChanceForRegion(current, actorId, action, region), 0) / regions.length;
}

export function regionalActionChance(state, actorId, action, requestedRegionId = '') {
  return regionalActionChanceForNormalizedState(
    normalizeState(state),
    actorId,
    action,
    requestedRegionId,
  );
}

export function discoverRegionAfterAction(state, region, ok, rng = Math.random) {
  const exploration = normalizeExplorationState(state.exploration);
  let next = {
    ...state,
    exploration: {
      ...exploration,
      visits: {
        ...exploration.visits,
        [region.id]: Number(exploration.visits?.[region.id] || 0) + 1,
      },
    },
  };
  const directCandidates = (region.neighbors || [])
    .map((regionId) => getRegion(regionId))
    .filter((candidate) => candidate && !exploration.revealed?.[candidate.id]);
  const frontierCandidates = WORLD_REGIONS.filter((candidate) => (
    !exploration.revealed?.[candidate.id]
    && candidate.neighbors.some((neighborId) => exploration.revealed?.[neighborId])
  ));
  const candidates = directCandidates.length ? directCandidates : frontierCandidates;
  if (!candidates.length) return next;
  const discoveryChance = clamp(
    (ok ? 0.28 : 0.08)
      + (hasCompletedProject(state, 'trail-markers') ? 0.18 : 0)
      + (canSelectActionZone(state) ? 0.06 : 0),
    0,
    0.72,
  );
  if (rng() >= discoveryChance) return next;
  const index = Math.min(candidates.length - 1, Math.floor(clamp(Number(rng()), 0, 0.999999) * candidates.length));
  const discovered = candidates[index];
  const rewards = discovered.discoveryReward || [];
  next = {
    ...next,
    inventory: addItems(next.inventory, rewards),
    exploration: {
      ...next.exploration,
      revealed: { ...next.exploration.revealed, [discovered.id]: true },
      lastDiscoveredId: discovered.id,
      discoverySerial: Number(next.exploration.discoverySerial || 0) + 1,
    },
  };
  next = addLog(next, `새 지역 발견: ${discovered.name}. ${discovered.landmark}${rewards.length ? ` · 발견 보상 ${formatGains(rewards)}` : ''}.`);
  return contactRivalTribeForRegion(next, discovered.id);
}

export function rollZoneGains(state, entries, rng = Math.random, context = {}) {
  const bonusChance = zoneBonusQuantityChance(state, context);
  return entries.reduce((gains, [id, qty, chance = 1]) => {
    if (rng() > zoneEntryChance(state, chance, context)) return gains;
    gains.push([id, qty + (rng() < bonusChance ? 1 : 0)]);
    return gains;
  }, []);
}

export function expectedZoneGains(state, action, actorId, requestedRegionId) {
  const regions = canSelectActionZone(state)
    ? [resolveActionRegion(state, requestedRegionId, () => 0)]
    : revealedActionRegions(state);
  const totals = {};
  const regionWeight = regions.length ? 1 / regions.length : 1;
  regions.forEach((region) => {
    const zone = ZONES.find((row) => row.id === region.zoneId) || ZONES[0];
    const successChance = actionChanceForRegion(state, actorId, action, region);
    const context = { action, zoneId: zone.id, regionId: region.id, region };
    const bonusChance = zoneBonusQuantityChance(state, context);
    (zone[action] || []).forEach(([itemId, qty, chance = 1]) => {
      const expected = successChance * regionWeight * zoneEntryChance(state, chance, context) * (Number(qty || 0) + bonusChance);
      totals[itemId] = Number(totals[itemId] || 0) + expected;
    });
  });
  return Object.entries(totals)
    .map(([itemId, expected]) => ({ itemId, name: itemName(itemId), expected }))
    .sort((a, b) => b.expected - a.expected || a.name.localeCompare(b.name, 'ko-KR'));
}

export function expectedGainText(rows, detailed = false) {
  if (!rows.length) return '기대 획득 없음';
  const digits = detailed ? 2 : 1;
  return `1회 평균: ${rows.slice(0, 5).map((row) => `${row.name} ${row.expected.toFixed(digits)}개`).join(' · ')}`;
}

export function consumePatrolCharge(state) {
  const exploration = normalizeExplorationState(state.exploration);
  if (Number(exploration.patrolCharges || 0) <= 0) return state;
  return {
    ...state,
    exploration: { ...exploration, patrolCharges: Math.max(0, Number(exploration.patrolCharges || 0) - 1) },
  };
}

export function consumeDrillCharge(state) {
  const exploration = normalizeExplorationState(state.exploration);
  if (Number(exploration.drillCharges || 0) <= 0) return state;
  return {
    ...state,
    exploration: { ...exploration, drillCharges: Math.max(0, Number(exploration.drillCharges || 0) - 1) },
  };
}

export function consumeIrrigationCharge(state) {
  const exploration = normalizeExplorationState(state.exploration);
  if (Number(exploration.irrigationCharges || 0) <= 0) return state;
  return {
    ...state,
    exploration: { ...exploration, irrigationCharges: Math.max(0, Number(exploration.irrigationCharges || 0) - 1) },
  };
}

export function consumeRoadCharge(state) {
  const exploration = normalizeExplorationState(state.exploration);
  if (Number(exploration.roadCharges || 0) <= 0) return state;
  return {
    ...state,
    exploration: { ...exploration, roadCharges: Math.max(0, Number(exploration.roadCharges || 0) - 1) },
  };
}
