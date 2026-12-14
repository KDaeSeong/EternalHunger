import { DEFAULT_RULES, REAR_CIRCLES } from './cards.js';
import { getCard } from './decks.js';
import {
  opponent,
  advancePhase,
  endTurn,
  autoRide,
  callFromHand,
  strideWithAutoCost,
  activateVCAct,
} from './duel.js';
import {
  powerOfUnit,
  battleAttackPower,
  canAttack,
  declareAttack,
  bestGGuardian,
  guardAddFromHand,
  guardGGuardian,
  guardEnd,
} from './battle.js';

function emptyRearCircle(player) {
  return REAR_CIRCLES.find((circle) => !player.circles[circle]) || null;
}

function bestCallFromHand(player) {
  return [...player.hand]
    .map((cardId) => {
      const card = getCard(cardId);
      if (!card || card.type === 'sentinel') return null;
      const triggerPenalty = card.type === 'trigger' ? 1 : 0;
      return { cardId, grade: card.grade, power: Number(card.power || 0), triggerPenalty };
    })
    .filter(Boolean)
    .sort((a, b) => (a.triggerPenalty - b.triggerPenalty) || (b.power - a.power) || (b.grade - a.grade))[0]?.cardId || null;
}

export function autoMainPhaseForSide(duel, side) {
  const player = duel.players[side];
  autoRide(duel, side);
  strideWithAutoCost(duel, side);
  for (let index = 0; index < 2; index += 1) {
    const circle = emptyRearCircle(player);
    const cardId = bestCallFromHand(player);
    if (!circle || !cardId) break;
    callFromHand(duel, side, cardId, circle);
  }
  activateVCAct(duel, side);
}

function canGGuardianBlock(player, defenseTotal, attackPower) {
  const guardian = bestGGuardian(player);
  return Boolean(guardian && player.hand.length > 0 && defenseTotal + guardian.shield > attackPower);
}

function aiGuard(duel) {
  const battle = duel.battle;
  if (!battle || battle.step !== 'GUARD' || battle.defenderSide !== 'opp' || battle.defenderCircle !== 'VC') return false;
  const player = duel.players.opp;
  const defender = player.circles.VC;
  const attackPower = battleAttackPower(duel, battle);
  const baseDefense = powerOfUnit(defender);

  if (baseDefense + battle.guardShield > attackPower) return true;
  const sentinel = player.hand.find((cardId) => getCard(cardId)?.type === 'sentinel');
  const highDamage = player.damage.length >= 4;
  if (highDamage && canGGuardianBlock(player, baseDefense + battle.guardShield, attackPower) && guardGGuardian(duel, 'opp')) return true;
  if (sentinel && player.hand.length >= 2) return guardAddFromHand(duel, 'opp', sentinel);
  if (canGGuardianBlock(player, baseDefense + battle.guardShield, attackPower) && guardGGuardian(duel, 'opp')) return true;

  const guards = [...player.hand]
    .map((cardId) => ({ cardId, shield: Number(getCard(cardId)?.shield || 0), sentinel: getCard(cardId)?.type === 'sentinel' }))
    .filter((row) => row.shield > 0 && !row.sentinel)
    .sort((a, b) => b.shield - a.shield);

  for (const guard of guards) {
    if (baseDefense + battle.guardShield > attackPower) break;
    guardAddFromHand(duel, 'opp', guard.cardId);
  }
  return true;
}

export function autoBattlePhaseForSide(duel, side) {
  if (duel.active !== side || duel.phase !== 'BATTLE' || duel.battle) return false;
  const attackers = ['RC_FL', 'RC_FR', 'VC', 'RC_BL', 'RC_BR', 'RC_BC'];
  for (const circle of attackers) {
    if (!canAttack(duel, side, circle)) continue;
    if (!duel.players[opponent(side)].circles.VC) return false;
    if (!declareAttack(duel, circle, 'VC')) continue;
    return true;
  }
  return false;
}

export function autoGuardPlayer(duel, side) {
  const battle = duel.battle;
  if (!battle || battle.step !== 'GUARD' || battle.defenderSide !== side || battle.defenderCircle !== 'VC') return false;
  const player = duel.players[side];
  const defender = player.circles.VC;
  const attackPower = battleAttackPower(duel, battle);
  const baseDefense = powerOfUnit(defender);
  if (baseDefense + battle.guardShield > attackPower) return true;

  const sentinel = player.hand.find((cardId) => getCard(cardId)?.type === 'sentinel');
  const highDamage = player.damage.length >= 4;
  if (highDamage && canGGuardianBlock(player, baseDefense + battle.guardShield, attackPower) && guardGGuardian(duel, side)) return true;
  if (sentinel && player.hand.length >= 2 && guardAddFromHand(duel, side, sentinel)) return true;
  if (canGGuardianBlock(player, baseDefense + battle.guardShield, attackPower) && guardGGuardian(duel, side)) return true;

  const guards = [...player.hand]
    .map((cardId) => ({ cardId, shield: Number(getCard(cardId)?.shield || 0), sentinel: getCard(cardId)?.type === 'sentinel' }))
    .filter((row) => row.shield > 0 && !row.sentinel)
    .sort((a, b) => b.shield - a.shield);
  for (const guard of guards) {
    if (baseDefense + battle.guardShield > attackPower) break;
    guardAddFromHand(duel, side, guard.cardId);
  }
  return true;
}

export function aiStep(duel, firstTurnNoDraw = DEFAULT_RULES.firstTurnNoDraw, autoGuardMe = false) {
  if (duel.winner) return false;

  if (duel.battle && duel.battle.step === 'GUARD') {
    if (duel.battle.defenderSide === 'opp') {
      aiGuard(duel);
      guardEnd(duel);
      return true;
    }
    if (duel.battle.defenderSide === 'me' && autoGuardMe) {
      autoGuardPlayer(duel, 'me');
      guardEnd(duel);
      return true;
    }
    return false;
  }

  if (duel.active !== 'opp') return false;
  if (duel.phase === 'STAND' || duel.phase === 'DRAW') return advancePhase(duel, firstTurnNoDraw);
  if (duel.phase === 'MAIN') {
    autoMainPhaseForSide(duel, 'opp');
    return advancePhase(duel, firstTurnNoDraw);
  }
  if (duel.phase === 'BATTLE') {
    const attacked = autoBattlePhaseForSide(duel, 'opp');
    if (attacked && autoGuardMe) {
      autoGuardPlayer(duel, 'me');
      guardEnd(duel);
    }
    if (!attacked && !duel.battle) return advancePhase(duel, firstTurnNoDraw);
    return true;
  }
  if (duel.phase === 'END') return endTurn(duel);
  return false;
}
