import { REAR_CIRCLES, TRIGGER_LABELS } from './cards.js';
import { getCard, cardName } from './decks.js';
import { opponent, pushLog, pushBattleNote, draw, removeFromHand } from './duel.js';

export function boosterFor(circle) {
  if (circle === 'RC_FL') return 'RC_BL';
  if (circle === 'RC_FR') return 'RC_BR';
  if (circle === 'VC') return 'RC_BC';
  return null;
}

export function powerOfUnit(unit) {
  if (!unit) return 0;
  return Number(getCard(unit.cardId)?.power || 0) + Number(unit.powerMod || 0);
}

export function battleAttackPower(duel, battle) {
  const attacker = duel.players[battle.attackerSide].circles[battle.attackerCircle];
  return powerOfUnit(attacker) + Number(battle.boostPower || 0) + Number(battle.attackBonus || 0);
}

function driveCount(unit) {
  const card = getCard(unit?.cardId);
  if (!card) return 0;
  return card.type === 'g-unit' || card.grade >= 3 ? 2 : 1;
}

function applyTrigger(duel, side, trigger, source) {
  const player = duel.players[side];
  const vc = player.circles.VC;
  if (vc) vc.powerMod += 10000;
  pushLog(
    duel,
    side,
    `${TRIGGER_LABELS[trigger] || trigger} 트리거가 발동했습니다. (${source === 'drive' ? '드라이브' : '데미지'} 체크)`,
  );
  pushBattleNote(duel, `[${source}] ${trigger} trigger: VC +10000`);

  if (trigger === 'critical' && vc) {
    vc.critMod += 1;
    pushBattleNote(duel, `[${source}] Critical: VC Critical +1`);
  }
  if (trigger === 'draw') draw(duel, side, 1);
  if (trigger === 'stand') {
    const restRear = REAR_CIRCLES.find((circle) => player.circles[circle]?.isRest);
    if (restRear) {
      player.circles[restRear].isRest = false;
      pushBattleNote(duel, `[${source}] Stand: ${restRear}를 스탠드했습니다.`);
    }
  }
  if (trigger === 'heal') {
    const other = duel.players[opponent(side)];
    if (player.damage.length >= other.damage.length && player.damage.length > 0) {
      const healed = player.damage.pop();
      player.drop.push(healed);
      player.cbUsedTotal = Math.min(player.cbUsedTotal || 0, player.damage.length);
      pushBattleNote(duel, `[${source}] Heal: 데미지 1장을 회복했습니다.`);
    }
  }
}

function addAttackBonuses(duel, battle) {
  const player = duel.players[battle.attackerSide];
  const unit = player.circles[battle.attackerCircle];
  const card = getCard(unit?.cardId);
  if (!unit || !card) return;

  if (card.tags?.includes('attack') && battle.defenderCircle === 'VC') {
    battle.attackBonus += 3000;
    battle.note.push(`${card.name}: VC 공격 보너스 +3000`);
  }
  if (battle.attackerCircle === 'VC' && card.type === 'g-unit') {
    const rearCount = REAR_CIRCLES.filter((circle) => Boolean(player.circles[circle])).length;
    if (card.tags?.includes('stride') && rearCount > 0) {
      const add = rearCount * 3000;
      battle.attackBonus += add;
      battle.note.push(`${card.name}: 리어가드 ${rearCount}장으로 +${add}`);
    }
    if (card.tags?.includes('finisher')) {
      battle.attackBonus += 5000;
      battle.note.push(`${card.name}: 피니셔 보너스 +5000`);
    }
  }
}

export function canAttack(duel, side, circle) {
  const unit = duel.players[side]?.circles?.[circle];
  return Boolean(unit && !unit.isRest && !duel.battle && duel.phase === 'BATTLE' && duel.active === side && !duel.winner);
}

export function declareAttack(duel, attackerCircle, defenderCircle = 'VC') {
  if (duel.winner || duel.phase !== 'BATTLE' || duel.battle) return false;
  if (duel.firstTurnNoDraw && duel.turn === 1 && duel.active === duel.first) {
    pushLog(duel, duel.active, '선공 첫 턴에는 공격할 수 없습니다.');
    return false;
  }

  const attackerSide = duel.active;
  const defenderSide = opponent(attackerSide);
  const attacker = duel.players[attackerSide].circles[attackerCircle];
  const defender = duel.players[defenderSide].circles[defenderCircle];
  if (!attacker || !defender || attacker.isRest) return false;

  attacker.isRest = true;
  const boosterCircle = boosterFor(attackerCircle);
  let boostPower = 0;
  if (boosterCircle) {
    const booster = duel.players[attackerSide].circles[boosterCircle];
    if (booster && !booster.isRest) {
      booster.isRest = true;
      boostPower = powerOfUnit(booster);
    }
  }

  duel.battle = {
    attackerSide,
    attackerCircle,
    defenderSide,
    defenderCircle,
    boosterCircle: boostPower ? boosterCircle : null,
    boostPower,
    attackBonus: 0,
    guardCards: [],
    guardShield: 0,
    perfectGuard: false,
    driveChecks: [],
    damageChecks: [],
    note: [],
    step: 'GUARD',
  };

  if (boostPower) duel.battle.note.push(`부스트: ${boosterCircle} +${boostPower}`);
  addAttackBonuses(duel, duel.battle);
  pushLog(duel, attackerSide, `${cardName(attacker.cardId)}가 ${defenderCircle}를 공격했습니다.`);
  return true;
}

function lowestShieldCard(hand, excludeCardId) {
  return [...hand]
    .filter((cardId) => cardId !== excludeCardId)
    .map((cardId) => ({ cardId, shield: Number(getCard(cardId)?.shield || 0), trigger: getCard(cardId)?.type === 'trigger' }))
    .sort((a, b) => (a.shield === b.shield ? Number(a.trigger) - Number(b.trigger) : a.shield - b.shield))[0]?.cardId || null;
}

function cardSuffix(cardId) {
  return String(cardId || '').replace(/^[A-Z]{3}_/, '');
}

function estimateGGuardianShield(player, guardianId) {
  const card = getCard(guardianId);
  if (!card || card.type !== 'g-guardian') return 0;
  const suffix = cardSuffix(guardianId);
  const base = Number(card.shield || 0);
  if (suffix === 'GG_001') return base + 5000;
  if (guardianId.startsWith('GEH_') && suffix === 'GG_002') return base + 5000;
  if (guardianId.startsWith('TRI_') && suffix === 'GG_002') return base + (player.drop.length > 0 || player.hand.length > 0 ? 10000 : 0);
  if (guardianId.startsWith('MIL_') && suffix === 'GG_002') return base + (player.hand.length >= 2 ? 10000 : 0);
  return base;
}

export function bestGGuardian(player) {
  return player.gzone
    .map((cardId, index) => ({ cardId, index, shield: estimateGGuardianShield(player, cardId) }))
    .filter((row) => getCard(row.cardId)?.type === 'g-guardian')
    .sort((a, b) => b.shield - a.shield)[0] || null;
}

function applyGGuardianShield(player, guardianId, battle) {
  const card = getCard(guardianId);
  const suffix = cardSuffix(guardianId);
  let shield = Number(card?.shield || 0);
  const notes = [];

  if (suffix === 'GG_001') {
    shield += 5000;
    notes.push('bonus +5000');
  } else if (guardianId.startsWith('GEH_') && suffix === 'GG_002') {
    shield += 5000;
    notes.push('bonus +5000');
  } else if (guardianId.startsWith('TRI_') && suffix === 'GG_002') {
    const moved = player.drop.pop();
    if (moved) {
      player.soul.push(moved);
      shield += 10000;
      notes.push(`${cardName(moved)} soul +10000`);
    }
  } else if (guardianId.startsWith('MIL_') && suffix === 'GG_002') {
    const extraCost = lowestShieldCard(player.hand);
    if (extraCost && removeFromHand(player, extraCost)) {
      player.drop.push(extraCost);
      shield += 10000;
      notes.push(`${cardName(extraCost)} extra cost +10000`);
    }
  }

  battle.guardShield += shield;
  return { shield, notes };
}

export function guardAddFromHand(duel, defenderSide, cardId) {
  const battle = duel.battle;
  if (!battle || battle.step !== 'GUARD' || battle.defenderSide !== defenderSide || battle.defenderCircle !== 'VC') return false;
  const player = duel.players[defenderSide];
  const card = getCard(cardId);
  if (!card || !removeFromHand(player, cardId)) return false;

  if (card.type === 'sentinel') {
    const cost = lowestShieldCard(player.hand, cardId);
    if (!cost || !removeFromHand(player, cost)) {
      player.hand.push(cardId);
      return false;
    }
    player.drop.push(cost);
    battle.perfectGuard = true;
    battle.guardCards.push(cardId);
    battle.note.push(`${card.name}: ${cardName(cost)}를 버리고 완전 가드`);
  } else {
    battle.guardShield += Number(card.shield || 0);
    battle.guardCards.push(cardId);
    battle.note.push(`${card.name}: 실드 +${Number(card.shield || 0)}`);
  }

  pushLog(duel, defenderSide, `${card.name}를 가드에 사용했습니다.`);
  return true;
}

export function guardGGuardian(duel, defenderSide, costCardId) {
  const battle = duel.battle;
  if (!battle || battle.step !== 'GUARD' || battle.defenderSide !== defenderSide || battle.defenderCircle !== 'VC') return false;
  const player = duel.players[defenderSide];
  const guardian = bestGGuardian(player);
  if (!guardian) return false;

  const cost = costCardId && player.hand.includes(costCardId) ? costCardId : lowestShieldCard(player.hand);
  if (!cost || !removeFromHand(player, cost)) return false;
  player.drop.push(cost);

  const guardianId = player.gzone.splice(guardian.index, 1)[0];
  const { shield, notes } = applyGGuardianShield(player, guardianId, battle);
  battle.guardCards.push(guardianId);
  battle.note.push(`${cardName(guardianId)}: G 가디언 실드 +${shield} / 비용 ${cardName(cost)}${notes.length ? ` / ${notes.join(', ')}` : ''}`);
  pushLog(duel, defenderSide, `${cardName(guardianId)}를 G 가디언으로 사용했습니다.`);
  return true;
}

export function guardEnd(duel) {
  const battle = duel.battle;
  if (!battle || battle.step !== 'GUARD') return false;
  battle.step = 'RESOLVE';
  resolveBattle(duel);
  battle.step = 'DONE';

  const defender = duel.players[battle.defenderSide];
  battle.guardCards.forEach((cardId) => {
    if (getCard(cardId)?.type === 'g-guardian') defender.gzone.push(cardId);
    else defender.drop.push(cardId);
  });
  duel.battle = null;
  return true;
}

function resolveBattle(duel) {
  const battle = duel.battle;
  const attackerPlayer = duel.players[battle.attackerSide];
  const defenderPlayer = duel.players[battle.defenderSide];
  const attacker = attackerPlayer.circles[battle.attackerCircle];
  const defender = defenderPlayer.circles[battle.defenderCircle];
  if (!attacker || !defender) return;

  if (battle.attackerCircle === 'VC') {
    const checks = driveCount(attacker);
    for (let index = 0; index < checks; index += 1) {
      const top = attackerPlayer.deck.shift();
      if (!top) {
        duel.winner = battle.defenderSide;
        pushLog(duel, battle.attackerSide, '드라이브 체크 중 덱이 비었습니다.');
        return;
      }
      attackerPlayer.hand.push(top);
      battle.driveChecks.push(top);
      const trigger = getCard(top)?.trigger;
      if (trigger) applyTrigger(duel, battle.attackerSide, trigger, 'drive');
    }
  }

  const attackPower = battleAttackPower(duel, battle);
  const defenderPower = powerOfUnit(defender) + (battle.defenderCircle === 'VC' ? battle.guardShield : 0);
  const hit = battle.defenderCircle === 'VC' && battle.perfectGuard ? false : attackPower >= defenderPower;
  battle.note.push(`파워 비교: 공격 ${attackPower} vs 방어 ${defenderPower}`);

  if (!hit) {
    pushLog(duel, battle.attackerSide, '공격이 막혔습니다.');
    return;
  }

  pushLog(duel, battle.attackerSide, '공격이 히트했습니다.');
  if (battle.defenderCircle !== 'VC') {
    defenderPlayer.drop.push(defender.cardId);
    defenderPlayer.circles[battle.defenderCircle] = null;
    pushLog(duel, battle.defenderSide, `${cardName(defender.cardId)}가 퇴각했습니다.`);
    return;
  }

  const critical = 1 + Number(attacker.critMod || 0);
  for (let index = 0; index < critical; index += 1) {
    const top = defenderPlayer.deck.shift();
    if (!top) {
      duel.winner = battle.attackerSide;
      pushLog(duel, battle.defenderSide, '데미지 체크 중 덱이 비었습니다.');
      return;
    }
    defenderPlayer.damage.push(top);
    battle.damageChecks.push(top);
    const trigger = getCard(top)?.trigger;
    if (trigger) applyTrigger(duel, battle.defenderSide, trigger, 'damage');
    if (defenderPlayer.damage.length >= 6) {
      duel.winner = battle.attackerSide;
      pushLog(duel, battle.attackerSide, '6데미지로 승리했습니다.');
      return;
    }
  }
}
