import { PHASES, PLAYER_LABELS, ZONE_SIZE, opponent, emit, cardType } from './cards.js';
import { drawCards, canMainPhase, isLocked, removeHandCard } from './state.js';

export function normalSummon(state, instanceId, slot) {
  const player = state.turnPlayer;
  if (isLocked(state) || !canMainPhase(state)) return emit(state, 'PROMPT', player, 'MAIN 페이즈에만 소환할 수 있습니다.');
  const ps = state.players[player];
  if (ps.flags.normalSummoned) return emit(state, 'PROMPT', player, '이번 턴에는 이미 일반 소환했습니다.');
  if (slot < 0 || slot >= ZONE_SIZE || ps.monster[slot]) return emit(state, 'PROMPT', player, '해당 몬스터 존을 사용할 수 없습니다.');
  const picked = removeHandCard(ps, instanceId);
  if (!picked) return state;
  if (cardType(picked.card) !== 'Monster') return emit(state, 'PROMPT', player, '몬스터 카드만 소환할 수 있습니다.');

  const monster = ps.monster.slice();
  monster[slot] = {
    ...picked.card,
    face: 'up',
    position: 'ATK',
    currentHealth: Math.max(1, Number(picked.card.health || 1)),
    hasAttacked: false,
  };

  let next = {
    ...state,
    players: {
      ...state.players,
      [player]: {
        ...ps,
        hand: picked.hand,
        monster,
        flags: { ...ps.flags, normalSummoned: true },
      },
    },
  };
  next = emit(next, 'SUMMON', player, `${picked.card.name} 일반 소환`);
  if (picked.card.id === 'MIL-YUUKA-01') {
    next = {
      ...next,
      prompt: {
        kind: 'TRIGGER_CONFIRM',
        player,
        title: `${picked.card.name}: 덱에서 마법 1장을 패에 넣겠습니까?`,
        slot,
      },
    };
  }
  return next;
}

export function setSpellTrap(state, instanceId, slot) {
  const player = state.turnPlayer;
  if (isLocked(state) || !canMainPhase(state)) return emit(state, 'PROMPT', player, 'MAIN 페이즈에만 세트할 수 있습니다.');
  const ps = state.players[player];
  if (slot < 0 || slot >= ZONE_SIZE || ps.spellTrap[slot]) return emit(state, 'PROMPT', player, '해당 마법/함정 존을 사용할 수 없습니다.');
  const picked = removeHandCard(ps, instanceId);
  if (!picked) return state;
  if (cardType(picked.card) === 'Monster') return emit(state, 'PROMPT', player, '마법/함정 카드만 세트할 수 있습니다.');

  const spellTrap = ps.spellTrap.slice();
  spellTrap[slot] = { ...picked.card, face: 'down' };
  return emit({
    ...state,
    players: {
      ...state.players,
      [player]: {
        ...ps,
        hand: picked.hand,
        spellTrap,
      },
    },
  }, 'SET', player, `${picked.card.name} 세트`);
}

export function advancePhase(state) {
  if (state.winner) return state;
  if (state.prompt.kind !== 'NONE') return emit(state, 'PROMPT', state.turnPlayer, '선택/응답을 먼저 처리하세요.');
  if (state.chain.length) return emit(state, 'PROMPT', state.turnPlayer, '체인을 먼저 해결하세요.');
  const currentIndex = PHASES.indexOf(state.phase);
  const player = state.turnPlayer;

  if (state.phase === 'END' || currentIndex === PHASES.length - 1) {
    const nextPlayer = opponent(player);
    let next = {
      ...state,
      turn: state.turn + 1,
      turnPlayer: nextPlayer,
      phase: 'MAIN1',
      players: {
        ...state.players,
        [nextPlayer]: readyPlayer(state.players[nextPlayer]),
        [player]: resetFlags(state.players[player]),
      },
    };
    next = emit(next, 'TURN_START', nextPlayer, `${PLAYER_LABELS[nextPlayer]} 턴 시작`);
    return drawCards(next, nextPlayer, 1);
  }

  const nextPhase = PHASES[currentIndex + 1] || 'END';
  if (state.turn === 1 && player === 'player' && state.phase === 'MAIN1') {
    return emit({ ...state, phase: 'END' }, 'PHASE', player, '선공 첫 턴은 배틀 페이즈 없이 END로 이동합니다.');
  }
  return emit({ ...state, phase: nextPhase }, 'PHASE', player, `${nextPhase} 페이즈로 이동했습니다.`);
}

function readyPlayer(ps) {
  return resetFlags({
    ...ps,
    monster: ps.monster.map((card) => (card ? { ...card, hasAttacked: false } : null)),
  });
}

function resetFlags(ps) {
  return {
    ...ps,
    flags: {
      normalSummoned: false,
      usedEffects: {},
    },
  };
}
