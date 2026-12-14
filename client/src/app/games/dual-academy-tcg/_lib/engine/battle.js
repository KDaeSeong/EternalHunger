import { hasKeyword } from '../tcgCatalog.js';
import { opponent, emit } from './cards.js';
import { drawCards, canMainPhase, isLocked, updatePlayer, finishGame } from './state.js';
import { monsterAtk, monsterHealth } from './turnAdvisor.js';

function battleAttack(card) {
  return monsterAtk(card) + (card?.id === 'TRI-MIKA-01' ? 3 : 0);
}

function applyBattleSignatureFeedback(state, player, card, attack, destroyedOpponent = false) {
  let next = state;
  if (card?.id === 'TRI-MIKA-01') {
    next = emit(
      next,
      'EFFECT_ACTIVATE',
      player,
      `미카 ①: 데미지 계산 동안 ATK +1200 (간소화 수치 ${attack}).`,
      { effect: 'mika-battle-boost', attack },
    );
  }
  if (card?.id === 'GEH-HINA-01' && destroyedOpponent) {
    next = updatePlayer(next, player, (current) => ({ ...current, lp: Math.min(99999, current.lp + 400) }));
    next = emit(next, 'EFFECT_ACTIVATE', player, '히나 ③: 전투로 몬스터를 파괴해 400 LP를 회복했습니다.', {
      effect: 'hina-battle-heal',
      amount: 400,
    });
  }
  return next;
}

function monsterDefense(card) {
  return Math.max(0, monsterHealth(card));
}

function monsterHasPierce(card) {
  return Boolean(card?.pierce || card?.status?.pierce || hasKeyword(card, 'pierce'));
}

export function changeMonsterPosition(state, slot) {
  const player = state.turnPlayer;
  if (isLocked(state) || !canMainPhase(state)) return emit(state, 'PROMPT', player, 'MAIN 페이즈에서만 표시를 변경할 수 있습니다.');
  const ps = state.players[player];
  const card = ps.monster[slot];
  if (!card) return emit(state, 'PROMPT', player, '해당 몬스터 존에 카드가 없습니다.');
  if (card.face === 'down') return emit(state, 'PROMPT', player, '앞면 몬스터만 표시를 변경할 수 있습니다.');
  const monster = ps.monster.slice();
  const nextPosition = card.position === 'DEF' ? 'ATK' : 'DEF';
  monster[slot] = { ...card, position: nextPosition };
  return emit(updatePlayer(state, player, (current) => ({ ...current, monster })), 'POSITION_CHANGE', player, `${card.name} 표시 변경: ${nextPosition}`);
}

export function declareAttack(state, attackerSlot, targetSlot = null) {
  const player = state.turnPlayer;
  if (state.winner || state.prompt.kind !== 'NONE' || state.chain.length) return state;
  if (state.phase !== 'BATTLE') return emit(state, 'PROMPT', player, 'BATTLE 페이즈에만 공격할 수 있습니다.');
  const ps = state.players[player];
  const op = state.players[opponent(player)];
  const attacker = ps.monster[attackerSlot];
  if (!attacker || attacker.hasAttacked) return state;
  if (attacker.position === 'DEF') return emit(state, 'PROMPT', player, 'DEF 표시 몬스터는 공격할 수 없습니다.');

  const defender = targetSlot == null ? null : op.monster[targetSlot];
  if (!defender && op.monster.some(Boolean)) {
    return emit(state, 'PROMPT', player, '상대 몬스터가 있으면 직접 공격할 수 없습니다.');
  }
  const guarded = op.monster.some((card) => card && hasKeyword(card, 'guard'));
  if (defender && guarded && !hasKeyword(defender, 'guard')) {
    return emit(state, 'PROMPT', player, '가드 몬스터를 먼저 공격해야 합니다.');
  }

  const monster = ps.monster.slice();
  monster[attackerSlot] = { ...attacker, hasAttacked: true };
  let next = updatePlayer(state, player, (current) => ({ ...current, monster }));

  if (!defender) {
    const damage = battleAttack(attacker);
    const nextLp = Math.max(0, op.lp - damage);
    next = updatePlayer(next, opponent(player), (current) => ({ ...current, lp: nextLp }));
    next = emit(next, 'ATTACK_DECLARE', player, `${attacker.name} 직접 공격: ${damage} LP 피해`);
    next = applyBattleSignatureFeedback(next, player, attacker, damage);
    return nextLp <= 0 ? finishGame(next, player) : next;
  }

  if (defender?.position === 'DEF') {
    const attack = battleAttack(attacker);
    const defense = monsterDefense(defender);
    const nextMyMonster = monster.slice();
    const nextOppMonster = op.monster.slice();
    if (attack > defense) {
      const excess = attack - defense;
      nextOppMonster[targetSlot] = null;
      next = updatePlayer(next, opponent(player), (current) => ({
        ...current,
        monster: nextOppMonster,
        grave: [...current.grave, { ...defender, face: 'up' }],
      }));
      next = updatePlayer(next, player, (current) => ({ ...current, monster: nextMyMonster }));
      next = emit(next, 'ATTACK_DECLARE', player, `${attacker.name} ATK ${attack} > DEF ${defense}: ${defender.name} 파괴`);
      if (monsterHasPierce(attacker) && excess > 0) {
        const nextLp = Math.max(0, next.players[opponent(player)].lp - excess);
        next = updatePlayer(next, opponent(player), (current) => ({ ...current, lp: nextLp }));
        next = emit(next, 'DAMAGE_TAKEN', opponent(player), `${attacker.name} 관통: ${excess} LP 피해`);
        next = applyBattleSignatureFeedback(next, player, attacker, attack, true);
        return nextLp <= 0 ? finishGame(next, player) : next;
      }
      return applyBattleSignatureFeedback(next, player, attacker, attack, true);
    }
    if (attack < defense) {
      const damage = defense - attack;
      const nextLp = Math.max(0, next.players[player].lp - damage);
      next = updatePlayer(next, player, (current) => ({ ...current, monster: nextMyMonster, lp: nextLp }));
      next = emit(next, 'DAMAGE_TAKEN', player, `${attacker.name} ATK ${attack} < DEF ${defense}: ${damage} LP 피해`);
      next = applyBattleSignatureFeedback(next, player, attacker, attack);
      return nextLp <= 0 ? finishGame(next, opponent(player)) : next;
    }
    next = updatePlayer(next, player, (current) => ({ ...current, monster: nextMyMonster }));
    next = emit(next, 'ATTACK_DECLARE', player, `${attacker.name} ATK ${attack} = DEF ${defense}: 전투 피해 없음`);
    return applyBattleSignatureFeedback(next, player, attacker, attack);
  }

  const damageToDefender = battleAttack(attacker);
  const damageToAttacker = battleAttack(defender);
  const nextAttacker = applyMonsterDamage(monster[attackerSlot], damageToAttacker);
  const nextDefender = applyMonsterDamage(defender, damageToDefender);
  const nextMyMonster = monster.slice();
  const nextOppMonster = op.monster.slice();
  const attackerDestroyed = monsterHealth(nextAttacker) <= 0;
  const defenderDestroyed = monsterHealth(nextDefender) <= 0;
  if (attackerDestroyed) {
    nextMyMonster[attackerSlot] = null;
    next = updatePlayer(next, player, (current) => ({ ...current, grave: [...current.grave, { ...nextAttacker, face: 'up' }] }));
  } else {
    nextMyMonster[attackerSlot] = nextAttacker;
  }
  if (defenderDestroyed) {
    nextOppMonster[targetSlot] = null;
    next = updatePlayer(next, opponent(player), (current) => ({ ...current, grave: [...current.grave, { ...nextDefender, face: 'up' }] }));
  } else {
    nextOppMonster[targetSlot] = nextDefender;
  }
  next = updatePlayer(next, player, (current) => ({ ...current, monster: nextMyMonster }));
  next = updatePlayer(next, opponent(player), (current) => ({ ...current, monster: nextOppMonster }));
  next = emit(next, 'ATTACK_DECLARE', player, `${attacker.name}가 ${defender.name}와 전투했습니다.`);
  next = applyBattleSignatureFeedback(next, player, attacker, damageToDefender, defenderDestroyed);
  return applyBattleSignatureFeedback(next, opponent(player), defender, damageToAttacker, attackerDestroyed);
}

function applyMonsterDamage(card, damage) {
  if (!card) return card;
  if (damage > 0 && card.shield) return { ...card, shield: false };
  return {
    ...card,
    currentHealth: monsterHealth(card) - Math.max(0, damage),
  };
}

export function activateFieldIgnition(state, player = state.turnPlayer) {
  if (isLocked(state) || !canMainPhase(state)) return state;
  const ps = state.players[player];
  const field = ps.field;
  if (!field) return emit(state, 'PROMPT', player, '필드 카드가 없습니다.');
  const key = `${field.instanceId || field.id}:IGNITION`;
  if (ps.flags.usedEffects[key]) return emit(state, 'PROMPT', player, '이번 턴에 이미 필드 효과를 사용했습니다.');
  let next = updatePlayer(state, player, (current) => ({
    ...current,
    flags: { ...current.flags, usedEffects: { ...current.flags.usedEffects, [key]: true } },
  }));
  if (field.id === 'MIL-FIELD-01') {
    next = drawCards(next, player, 1);
    return emit(next, 'EFFECT_ACTIVATE', player, `${field.name}: 1장 드로우`);
  }
  if (field.id === 'GEH-FIELD-01') {
    const op = opponent(player);
    const nextLp = Math.max(0, next.players[op].lp - 600);
    next = updatePlayer(next, op, (current) => ({ ...current, lp: nextLp }));
    next = emit(next, 'DAMAGE_TAKEN', op, `${field.name}: 600 LP 피해`);
    return nextLp <= 0 ? finishGame(next, player) : next;
  }
  return emit(next, 'EFFECT_ACTIVATE', player, `${field.name} 필드 효과를 처리했습니다.`);
}
