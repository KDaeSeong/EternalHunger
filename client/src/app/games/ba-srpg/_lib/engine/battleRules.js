import { COVER_MAX_HP, STATUS_DEFS, COVER } from '../baSrpgData.js';
import { normalizeCombatActor, safeWholeNumber, clamp } from '../baSrpgState.js';
import { getItem } from './progression.js';

export function distance(a, b) {
  return Math.abs(Number(a.x || 0) - Number(b.x || 0)) + Math.abs(Number(a.y || 0) - Number(b.y || 0));
}

export function keyOf(x, y) {
  return `${x},${y}`;
}

export function occupiedBy(units, enemies, x, y, ignoreId = '') {
  return [...units, ...enemies].find((actor) => actor.id !== ignoreId && actor.hp > 0 && actor.x === x && actor.y === y) || null;
}

export function coverDurabilityAt(battle, x, y) {
  const key = keyOf(x, y);
  if (!COVER.has(key)) return 0;
  const value = battle?.coverHp && Object.prototype.hasOwnProperty.call(battle.coverHp, key)
    ? battle.coverHp[key]
    : COVER_MAX_HP;
  return clamp(safeWholeNumber(value, COVER_MAX_HP), 0, COVER_MAX_HP);
}

export function tileDefense(battle, x, y) {
  return coverDurabilityAt(battle, x, y) > 0 ? 2 : 0;
}

export function coverDamageNote(actor, battle) {
  const reduction = tileDefense(battle, actor.x, actor.y);
  return reduction > 0 ? ` (엄폐 피해감소 -${reduction})` : '';
}

export function zoneContains(zone, x, y) {
  return distance(zone, { x, y }) <= Math.max(0, Number(zone?.radius || 0));
}

export function smokeAt(battle, x, y) {
  return (Array.isArray(battle?.zones) ? battle.zones : [])
    .some((zone) => zone.type === 'Smoke' && Number(zone.duration || 0) > 0 && zoneContains(zone, x, y));
}

function smokeAccuracyMod(battle, attacker, defender) {
  if (!attacker || !defender) return 0;
  const zones = (Array.isArray(battle?.zones) ? battle.zones : [])
    .filter((zone) => zone.type === 'Smoke' && Number(zone.duration || 0) > 0);
  const activeZone = zones.find((zone) => zoneContains(zone, attacker.x, attacker.y) || zoneContains(zone, defender.x, defender.y));
  return Number(activeZone?.accuracyMod || 0);
}

export function actorModifierValue(actor, stat) {
  const candidates = (Array.isArray(actor?.modifiers) ? actor.modifiers : [])
    .filter((modifier) => modifier.stat === stat && Number(modifier.duration || 0) > 0)
    .sort((a, b) => Math.abs(Number(b.add || 0)) - Math.abs(Number(a.add || 0)));
  return Number(candidates[0]?.add || 0);
}

export function effectiveMove(actor) {
  return Math.max(0, safeWholeNumber(Number(actor?.move || 0) + actorModifierValue(actor, 'Move'), 0));
}

export function attackAccuracyMod(attacker, defender, battle) {
  return statusAccuracyMod(attacker)
    + actorModifierValue(attacker, 'Accuracy')
    - actorModifierValue(defender, 'Evasion')
    + smokeAccuracyMod(battle, attacker, defender);
}

export function effectiveDefense(actor) {
  return Math.max(0, Number(actor?.def || 0) + actorModifierValue(actor, 'Defense'));
}

function statusAccuracyMod(actor) {
  return (actor?.statuses || []).reduce((sum, status) => {
    const def = STATUS_DEFS[status?.id];
    if (!def || Number(status.duration || 0) <= 0) return sum;
    return sum + Number(def.accuracyMod || 0);
  }, 0);
}

export function selectedUnit(battle) {
  return battle.units.find((unit) => unit.id === battle.selectedUnitId && unit.hp > 0)
    || battle.units.find((unit) => unit.hp > 0)
    || battle.units[0];
}

export function selectedEnemy(battle) {
  return battle.enemies.find((enemy) => enemy.id === battle.targetEnemyId && enemy.hp > 0)
    || battle.enemies.find((enemy) => enemy.hp > 0)
    || battle.enemies[0];
}

export function weaponBonus(state) {
  const weapon = state.equipment.find((item) => item.uid === state.weaponUid);
  const tpl = weapon ? getItem(weapon.itemId) : null;
  return {
    atk: Number(tpl?.stats?.atk || 0),
    acc: Number(tpl?.stats?.acc || 0),
    name: tpl?.name || '',
  };
}

export function hasStatus(actor, statusId) {
  return Array.isArray(actor?.statuses) && actor.statuses.some((status) => status.id === statusId && Number(status.duration || 0) > 0);
}

export function isActionLockedByStatus(actor) {
  return hasStatus(actor, 'st_stun');
}

export function statusActionBlockText(actor) {
  return isActionLockedByStatus(actor) ? `${actor?.name || '대상'}: 기절 상태라 행동할 수 없습니다.` : '';
}

export function canActorTakePlayerAction(actor) {
  return Boolean(actor?.hp > 0 && !actor.acted && Number(actor.ap || 0) > 0 && !isActionLockedByStatus(actor));
}

function statusLabel(status) {
  const def = STATUS_DEFS[status?.id];
  if (!def) return '';
  const stacks = Number(status.stacks || 1) > 1 ? `x${status.stacks}` : '';
  return `${def.name}${stacks}/${status.duration}`;
}

function modifierLabel(modifier) {
  const labels = { Accuracy: '명중', Evasion: '회피', Move: '이동', Defense: '방어' };
  const value = Number(modifier?.add || 0);
  const formatted = ['Accuracy', 'Evasion'].includes(modifier?.stat)
    ? `${value >= 0 ? '+' : ''}${Math.round(value * 100)}%`
    : `${value >= 0 ? '+' : ''}${value}`;
  return `${labels[modifier?.stat] || modifier?.stat} ${formatted}/${modifier?.duration}`;
}

export function actorStatusText(actor) {
  const parts = [];
  if (Number(actor?.shield?.amount || 0) > 0) parts.push(`보호막 ${actor.shield.amount}/${actor.shield.duration}`);
  if (Number(actor?.overwatch?.shots || 0) > 0) parts.push(`오버워치 ${actor.overwatch.shots}/${actor.overwatch.duration}`);
  (actor?.statuses || []).forEach((status) => {
    const label = statusLabel(status);
    if (label) parts.push(label);
  });
  (actor?.modifiers || []).forEach((modifier) => {
    if (Number(modifier.duration || 0) > 0) parts.push(modifierLabel(modifier));
  });
  return parts.join(' · ');
}

export function absorbDamage(actor, amount) {
  const damage = Math.max(0, Math.floor(Number(amount || 0)));
  if (!damage) return { actor, absorbed: 0, hpDamage: 0 };
  const shieldAmount = Number(actor.shield?.amount || 0);
  const absorbed = Math.min(shieldAmount, damage);
  const hpDamage = Math.max(0, damage - absorbed);
  const nextShieldAmount = Math.max(0, shieldAmount - absorbed);
  return {
    actor: {
      ...actor,
      shield: nextShieldAmount > 0 ? { ...actor.shield, amount: nextShieldAmount } : null,
      hp: Math.max(0, Number(actor.hp || 0) - hpDamage),
    },
    absorbed,
    hpDamage,
  };
}

export function applyStatus(actor, statusId, duration = 2) {
  const def = STATUS_DEFS[statusId];
  if (!def) return actor;
  const statuses = Array.isArray(actor.statuses) ? actor.statuses : [];
  const nextDuration = Math.max(1, safeWholeNumber(duration, 1));
  const existing = statuses.find((status) => status.id === statusId);
  if (!existing) {
    return {
      ...actor,
      statuses: [...statuses, { id: statusId, duration: nextDuration, stacks: 1 }],
    };
  }
  return {
    ...actor,
    statuses: statuses.map((status) => {
      if (status.id !== statusId) return status;
      const maxStacks = def.maxStacks || 1;
      const stackGain = def.merge === 'stackLimited' ? 1 : 0;
      return {
        ...status,
        duration: Math.max(Number(status.duration || 1), nextDuration),
        stacks: Math.min(maxStacks, Math.max(1, Number(status.stacks || 1) + stackGain)),
      };
    }),
  };
}

export function applyShield(actor, amount, duration) {
  const nextAmount = Math.max(0, safeWholeNumber(amount, 0));
  const nextDuration = Math.max(1, safeWholeNumber(duration, 1));
  const currentAmount = Number(actor.shield?.amount || 0);
  const currentDuration = Number(actor.shield?.duration || 0);
  return {
    ...actor,
    shield: {
      amount: currentAmount + nextAmount,
      duration: Math.max(currentDuration, nextDuration),
    },
  };
}

export function applyModifier(actor, modifier, source = '') {
  if (!modifier?.stat || !Number(modifier.duration || 0) || !Number(modifier.add || 0)) return actor;
  const id = `${source || 'effect'}:${modifier.stat}`;
  const nextModifier = {
    id,
    stat: modifier.stat,
    add: Number(modifier.add || 0),
    duration: Math.max(1, safeWholeNumber(modifier.duration, 1)),
    source,
  };
  const modifiers = (Array.isArray(actor.modifiers) ? actor.modifiers : [])
    .filter((row) => row.id !== id);
  return { ...actor, modifiers: [...modifiers, nextModifier] };
}

function tickActorStatuses(actor) {
  let next = normalizeCombatActor(actor);
  const messages = [];
  const nextStatuses = [];
  next.statuses.forEach((status) => {
    const def = STATUS_DEFS[status.id];
    if (!def) return;
    const stacks = Math.max(1, Number(status.stacks || 1));
    if (def.kind === 'DoT' && next.hp > 0) {
      const damage = Number(def.tickDamage || 0) * stacks;
      const result = absorbDamage(next, damage);
      next = result.actor;
      messages.push(`${next.name} ${def.name} ${damage} 피해${result.absorbed ? ` (보호막 ${result.absorbed})` : ''}`);
    }
    const duration = Number(status.duration || 1) - 1;
    if (duration > 0 && next.hp > 0) nextStatuses.push({ ...status, duration });
  });
  const shield = next.shield
    ? { ...next.shield, duration: Number(next.shield.duration || 1) - 1 }
    : null;
  const modifiers = (Array.isArray(next.modifiers) ? next.modifiers : [])
    .map((modifier) => ({ ...modifier, duration: Number(modifier.duration || 1) - 1 }))
    .filter((modifier) => modifier.duration > 0);
  const overwatch = next.overwatch
    ? { ...next.overwatch, duration: Number(next.overwatch.duration || 1) - 1 }
    : null;
  return {
    actor: {
      ...next,
      shield: shield && shield.amount > 0 && shield.duration > 0 ? shield : null,
      statuses: nextStatuses,
      modifiers,
      overwatch: overwatch && overwatch.duration > 0 && overwatch.shots > 0 ? overwatch : null,
    },
    messages,
  };
}

export function processRoundEndTicks(battle) {
  const messages = [];
  const units = battle.units.map((unit) => {
    const result = tickActorStatuses(unit);
    messages.push(...result.messages);
    return result.actor;
  });
  const enemies = battle.enemies.map((enemy) => {
    const result = tickActorStatuses(enemy);
    messages.push(...result.messages);
    return result.actor;
  });
  const zones = (Array.isArray(battle.zones) ? battle.zones : [])
    .map((zone) => ({ ...zone, duration: Number(zone.duration || 1) - 1 }))
    .filter((zone) => zone.duration > 0);
  return {
    battle: { ...battle, units, enemies, zones },
    messages,
  };
}

export function statusTickPreview(actor) {
  const statuses = Array.isArray(actor?.statuses) ? actor.statuses : [];
  const rawDamage = statuses.reduce((sum, status) => {
    const def = STATUS_DEFS[status?.id];
    if (!def || def.kind !== 'DoT' || Number(status.duration || 0) <= 0) return sum;
    return sum + (Number(def.tickDamage || 0) * Math.max(1, Number(status.stacks || 1)));
  }, 0);
  const shieldAbsorb = Math.min(Number(actor?.shield?.amount || 0), rawDamage);
  return {
    rawDamage,
    shieldAbsorb,
    hpDamage: Math.max(0, rawDamage - shieldAbsorb),
  };
}

export function battleStatusRows(battle) {
  const rows = [];
  const collect = (actor, side) => {
    const sideLabel = side === 'ally' ? '아군' : '적';
    if (Number(actor?.shield?.amount || 0) > 0) {
      rows.push({
        id: `${side}-${actor.id}-shield`,
        side,
        sideLabel,
        actorId: actor.id,
        actorName: actor.name,
        label: '보호막',
        value: `${actor.shield.amount}`,
        detail: `남은 ${actor.shield.duration}턴 동안 먼저 피해를 흡수합니다.`,
        priority: side === 'ally' ? 58 : 42,
      });
    }
    if (Number(actor?.overwatch?.shots || 0) > 0) {
      rows.push({
        id: `${side}-${actor.id}-overwatch`,
        side,
        sideLabel,
        actorId: actor.id,
        actorName: actor.name,
        label: '오버워치',
        value: `${actor.overwatch.shots}회`,
        detail: `사거리 ${actor.overwatch.range} 안에서 적이 이동하면 반응 사격합니다. 남은 ${actor.overwatch.duration}턴.`,
        priority: side === 'ally' ? 86 : 54,
      });
    }
    const modifierStats = [...new Set((actor?.modifiers || []).map((modifier) => modifier.stat))];
    modifierStats.forEach((stat) => {
      const value = actorModifierValue(actor, stat);
      const active = (actor.modifiers || [])
        .filter((modifier) => modifier.stat === stat && Number(modifier.add || 0) === value)
        .sort((a, b) => Number(b.duration || 0) - Number(a.duration || 0))[0];
      if (!active || !value) return;
      rows.push({
        id: `${side}-${actor.id}-modifier-${stat}`,
        side,
        sideLabel,
        actorId: actor.id,
        actorName: actor.name,
        label: modifierLabel(active),
        value: value > 0 ? '강화' : '약화',
        detail: `동일 스탯 효과 중 가장 강한 수치가 적용됩니다. 남은 ${active.duration}턴.`,
        priority: (side === 'ally' ? 52 : 48) + Math.abs(value) * 10,
      });
    });
    (Array.isArray(actor?.statuses) ? actor.statuses : []).forEach((status) => {
      const def = STATUS_DEFS[status?.id];
      if (!def || Number(status.duration || 0) <= 0) return;
      const stacks = Math.max(1, Number(status.stacks || 1));
      const tickDamage = def.kind === 'DoT' ? Number(def.tickDamage || 0) * stacks : 0;
      const hpDamage = tickDamage ? Math.max(0, tickDamage - Number(actor?.shield?.amount || 0)) : 0;
      const controlDetail = status.id === 'st_stun'
        ? `${sideLabel} ${actor.name}: 이번 행동 순서를 건너뜁니다.`
        : status.id === 'st_confuse'
          ? `명중률 ${Math.abs(Math.round(Number(def.accuracyMod || 0) * 100))}% 감소가 적용됩니다.`
          : `${def.name} 상태가 유지됩니다.`;
      rows.push({
        id: `${side}-${actor.id}-${status.id}`,
        side,
        sideLabel,
        actorId: actor.id,
        actorName: actor.name,
        statusId: status.id,
        label: def.name,
        value: def.kind === 'DoT' ? `${tickDamage} 피해` : `${status.duration}턴`,
        detail: def.kind === 'DoT'
          ? `라운드 종료 때 ${tickDamage} 피해${stacks > 1 ? ` (${stacks}중첩)` : ''}${hpDamage !== tickDamage ? `, 보호막 후 HP ${hpDamage}` : ''}.`
          : controlDetail,
        hpDamage,
        priority: (side === 'ally' ? 60 : 40)
          + (status.id === 'st_stun' ? 28 : 0)
          + (def.kind === 'DoT' ? tickDamage : 0),
      });
    });
  };
  (Array.isArray(battle?.units) ? battle.units : []).filter((unit) => unit.hp > 0).forEach((unit) => collect(unit, 'ally'));
  (Array.isArray(battle?.enemies) ? battle.enemies : []).filter((enemy) => enemy.hp > 0).forEach((enemy) => collect(enemy, 'enemy'));
  (Array.isArray(battle?.zones) ? battle.zones : []).forEach((zone) => {
    rows.push({
      id: `field-${zone.id}`,
      side: 'field',
      sideLabel: '전장',
      actorId: '',
      actorName: `(${zone.x + 1},${zone.y + 1})`,
      label: zone.type === 'Smoke' ? '연막 지대' : zone.type,
      value: `${zone.duration}라운드`,
      detail: `반경 ${zone.radius} 안팎 사격의 명중률이 ${Math.abs(Math.round(Number(zone.accuracyMod || 0) * 100))}% 감소합니다.`,
      priority: 72,
    });
  });
  return rows.sort((a, b) => b.priority - a.priority || a.actorName.localeCompare(b.actorName)).slice(0, 12);
}

export function aliveUnits(battle) {
  return battle.units.filter((unit) => unit.hp > 0);
}

export function aliveEnemies(battle) {
  return battle.enemies.filter((enemy) => enemy.hp > 0);
}

export function allAliveUnitsDone(battle) {
  return aliveUnits(battle).every((row) => row.acted || Number(row.ap || 0) <= 0 || isActionLockedByStatus(row));
}
