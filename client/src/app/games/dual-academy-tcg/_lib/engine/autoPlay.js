import { getTcgCharacter, hasKeyword, normalizeTcgCharacters } from '../tcgCatalog.js';
import { PLAYERS, opponent, cardType, spellSubType, effectKey } from './cards.js';
import { firstEmpty } from './state.js';
import { monsterAtk, monsterHealth } from './turnAdvisor.js';
import { normalSummon, setSpellTrap, advancePhase } from './field.js';
import {
  activateFromHand, activateCounterTrap, passResponse, confirmTrigger, chooseFromDeck,
  weakestMonsterSlot, chooseTarget, resolveChain,
} from './effects.js';
import { isFaceUp, mikaQuickReadiness, activateMikaQuick, chooseMikaNegateCost } from './responses.js';
import { declareAttack } from './battle.js';

function playableHandCards(ps, type = null) {
  return ps.hand
    .map((card) => ({ card, type: cardType(card), subtype: spellSubType(card) }))
    .filter((row) => !type || row.type === type);
}

function boundedChance(value) {
  return Math.max(0.05, Math.min(0.95, Number(value || 0)));
}

function aiProfileFor(state, player = 'enemy') {
  const id = normalizeTcgCharacters(state.characters)[player];
  return getTcgCharacter(id, player === 'enemy' ? 'HINA' : 'YUUKA');
}

function aiUnitScore(card, ai) {
  return monsterAtk(card) * (1 + Number(ai.aggressive || 0))
    + monsterHealth(card) * (0.8 + Number(ai.control || 0) * 0.45)
    + Number(card?.cost || 0) * 0.25
    + (hasKeyword(card, 'quick') ? Number(ai.risk || 0) * 2 : 0)
    + (hasKeyword(card, 'guard') ? Number(ai.control || 0) * 2 : 0)
    + (hasKeyword(card, 'pierce') ? Number(ai.aggressive || 0) * 1.5 : 0);
}

function mikaCostValue(state, player, option) {
  const ps = state.players[player];
  if (option.zone === 'field') return 1000;
  if (option.zone === 'spellTrap') {
    const card = ps.spellTrap[option.slot];
    return card ? (isFaceUp(card) ? 80 : 35) + Number(card.cost || 0) * 10 : 9999;
  }
  const card = ps.monster[option.slot];
  return card ? monsterAtk(card) * 12 + monsterHealth(card) * 8 + Number(card.cost || 0) * 5 : 9999;
}

function resolveAutoPrompt(state, player, ai) {
  if (state.prompt.kind === 'RESPOND' && state.prompt.player === player) {
    const counterSlot = state.players[player].spellTrap.findIndex((card) => card && cardType(card) === 'Trap' && spellSubType(card) === 'Counter');
    const counterChance = boundedChance(0.18 + Number(ai.control || 0) * 0.45 - Number(ai.risk || 0) * 0.12);
    if (counterSlot >= 0 && Math.random() < counterChance) return activateCounterTrap(state, player, counterSlot);
    const mika = mikaQuickReadiness(state, player);
    const mikaChance = boundedChance(0.22 + Number(ai.control || 0) * 0.3 + Number(ai.combo || 0) * 0.24 + Number(ai.risk || 0) * 0.08);
    if (mika.canActivate && Math.random() < mikaChance) return activateMikaQuick(state);
    return passResponse(state);
  }
  if (state.prompt.kind === 'TRIGGER_CONFIRM' && state.prompt.player === player) {
    const acceptChance = boundedChance(0.44 + Number(ai.combo || 0) * 0.32 + Number(ai.control || 0) * 0.18);
    return confirmTrigger(state, Math.random() < acceptChance);
  }
  if (state.prompt.kind === 'SELECT_FROM_DECK' && state.prompt.player === player) {
    const option = state.prompt.options[0];
    return option ? chooseFromDeck(state, option.deckIndex) : { ...state, prompt: { kind: 'NONE' } };
  }
  if (state.prompt.kind === 'SELECT_COST_MIKA_NEGATE' && state.prompt.player === player) {
    const option = [...state.prompt.options].sort((a, b) => mikaCostValue(state, player, a) - mikaCostValue(state, player, b))[0];
    return option ? chooseMikaNegateCost(state, option) : { ...state, prompt: { kind: 'NONE' } };
  }
  if (state.prompt.kind === 'SELECT_TARGET' && state.prompt.player === player) {
    const option = state.prompt.options[0];
    return option ? chooseTarget(state, option) : { ...state, prompt: { kind: 'NONE' } };
  }
  return state;
}

export function autoPlayEnemy(state) {
  return autoPlayFor(state, 'enemy');
}

export function autoPlayPlayer(state) {
  return autoPlayFor(state, 'player');
}

export function autoPlayFor(state, actor = state.turnPlayer) {
  if (state.winner) return state;
  const player = PLAYERS.includes(actor) ? actor : state.turnPlayer;
  const rival = opponent(player);
  const profile = aiProfileFor(state, player);
  const ai = profile.ai || {};
  const prompted = resolveAutoPrompt(state, player, ai);
  if (prompted !== state) return prompted;
  if (state.prompt.kind !== 'NONE') return state;
  if (state.chain.length) return resolveChain(state);
  if (state.turnPlayer !== player) return state;

  let next = state;
  let guard = 0;
  while (!next.winner && next.turnPlayer === player && guard < 40) {
    guard += 1;
    const promptedNext = resolveAutoPrompt(next, player, ai);
    if (promptedNext !== next) {
      next = promptedNext;
      continue;
    }
    if (next.prompt.kind !== 'NONE') break;
    if (next.chain.length) {
      next = resolveChain(next);
      continue;
    }
    if (next.phase === 'MAIN1') {
      const side = next.players[player];
      const monsterSlot = firstEmpty(side.monster);
      const unit = playableHandCards(side, 'Monster').sort((a, b) => aiUnitScore(b.card, ai) - aiUnitScore(a.card, ai))[0]?.card;
      if (monsterSlot >= 0 && unit && !side.flags.normalSummoned) {
        next = normalSummon(next, unit.instanceId, monsterSlot);
        continue;
      }
      const field = side.hand.find((card) => cardType(card) === 'Spell' && spellSubType(card) === 'Field');
      const fieldChance = boundedChance(0.28 + Number(ai.combo || 0) * 0.36 + Number(ai.control || 0) * 0.18);
      if (field && !side.field && Math.random() < fieldChance) {
        next = activateFromHand(next, field.instanceId);
        if (next.prompt.kind === 'RESPOND') next = resolveChain(passResponse(next));
        continue;
      }
      const removal = side.hand.find((card) => cardType(card) === 'Spell' && ['destroy-enemy-unit', 'banish-enemy-card', 'damage', 'draw', 'draw-heal'].includes(effectKey(card)));
      const spellChance = boundedChance(0.3 + Number(ai.aggressive || 0) * 0.22 + Number(ai.combo || 0) * 0.2 + Number(ai.control || 0) * 0.12);
      if (removal && Math.random() < spellChance && (effectKey(removal) !== 'destroy-enemy-unit' || next.players[rival].monster.some(Boolean))) {
        next = activateFromHand(next, removal.instanceId);
        if (next.prompt.kind === 'RESPOND') next = resolveChain(passResponse(next));
        if (next.prompt.kind === 'SELECT_TARGET') {
          const opt = next.prompt.options[0];
          if (opt) next = chooseTarget(next, opt);
        }
        continue;
      }
      const settable = side.hand.find((card) => cardType(card) === 'Trap');
      const stSlot = firstEmpty(side.spellTrap);
      const setChance = boundedChance(0.22 + Number(ai.control || 0) * 0.45 - Number(ai.aggressive || 0) * 0.14);
      if (settable && stSlot >= 0 && Math.random() < setChance) {
        next = setSpellTrap(next, settable.instanceId, stSlot);
        continue;
      }
      next = advancePhase(next);
      continue;
    }
    if (next.phase === 'BATTLE') {
      const attackerSlot = next.players[player].monster.findIndex((card) => card && !card.hasAttacked);
      if (attackerSlot >= 0) {
        const targetSlot = weakestMonsterSlot(next.players[rival].monster);
        next = declareAttack(next, attackerSlot, targetSlot >= 0 ? targetSlot : null);
        continue;
      }
      next = advancePhase(next);
      continue;
    }
    next = advancePhase(next);
  }
  return next;
}
