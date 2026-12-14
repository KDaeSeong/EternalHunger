import {
  DEFAULT_TCG_CHARACTERS, FALLBACK_DECK_CARD_IDS, FALLBACK_TCG_CARDS, buildDeckFromIds, hasKeyword,
  normalizeCards, normalizeTcgCharacters,
} from '../tcgCatalog.js';
import {
  ENGINE_VERSION, PHASES, PLAYERS, PLAYER_LABELS, MAX_EVENTS, MAX_LOG, LP_START, ZONE_SIZE,
  ENEMY_DECK_CARD_IDS, nowId, opponent, emit,
} from './cards.js';

export function cloneZone() {
  return Array.from({ length: ZONE_SIZE }, () => null);
}

function makeInstance(card, owner, index = 0) {
  return {
    ...card,
    instanceId: `${owner}-${card.id}-${index}-${Math.random().toString(36).slice(2, 6)}`,
    owner,
    face: 'up',
    position: 'ATK',
    currentHealth: Math.max(1, Number(card.health || 1)),
    hasAttacked: false,
    shield: Boolean(card.shield || hasKeyword(card, 'shield')),
    protectedUntilTurn: 0,
  };
}

function makeDeck(cardIds, cards, owner, fallbackIds = FALLBACK_DECK_CARD_IDS) {
  const deck = buildDeckFromIds(cardIds, cards);
  const source = deck.length ? deck : buildDeckFromIds(fallbackIds, cards);
  const expanded = [];
  while (expanded.length < Math.max(20, source.length)) {
    const row = source[expanded.length % source.length];
    expanded.push(makeInstance(row, owner, expanded.length));
  }
  return expanded;
}

export function buildEnemyDeck(cards = FALLBACK_TCG_CARDS) {
  return makeDeck(ENEMY_DECK_CARD_IDS, cards, 'enemy', ENEMY_DECK_CARD_IDS);
}

function emptyPlayerState(deck = []) {
  return {
    lp: LP_START,
    deck,
    hand: [],
    grave: [],
    banished: [],
    monster: cloneZone(),
    spellTrap: cloneZone(),
    field: null,
    flags: {
      normalSummoned: false,
      usedEffects: {},
    },
  };
}

export function createDuelState({
  deckCardIds = FALLBACK_DECK_CARD_IDS,
  enemyDeckCardIds = ENEMY_DECK_CARD_IDS,
  cardCatalog = FALLBACK_TCG_CARDS,
  characters = DEFAULT_TCG_CHARACTERS,
} = {}) {
  const cards = normalizeCards(cardCatalog);
  let state = {
    matchId: nowId('match'),
    startedAt: new Date().toISOString(),
    version: ENGINE_VERSION,
    turn: 1,
    turnPlayer: 'player',
    phase: 'MAIN1',
    winner: '',
    players: {
      player: emptyPlayerState(makeDeck(deckCardIds, cards, 'player')),
      enemy: emptyPlayerState(makeDeck(enemyDeckCardIds, cards, 'enemy', ENEMY_DECK_CARD_IDS)),
    },
    chain: [],
    prompt: { kind: 'NONE' },
    characters: normalizeTcgCharacters(characters),
    log: [],
    events: [],
  };
  state = emit(state, 'GREET', 'player', '듀얼을 시작했습니다. 선공은 드로우와 배틀 없이 MAIN1에서 시작합니다.');
  state = emit(state, 'GREET', 'enemy', '상대가 준비했습니다.');
  state = drawCards(state, 'player', 5);
  state = drawCards(state, 'enemy', 5);
  return state;
}

export function normalizeDuelState(value, fallback = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const base = createDuelState(fallback);
  const normalizePlayer = (raw, basePlayer) => ({
    ...basePlayer,
    ...(raw && typeof raw === 'object' ? raw : {}),
    lp: Math.max(0, Math.min(99999, Number(raw?.lp ?? basePlayer.lp))),
    deck: Array.isArray(raw?.deck) ? raw.deck : basePlayer.deck,
    hand: Array.isArray(raw?.hand) ? raw.hand : basePlayer.hand,
    grave: Array.isArray(raw?.grave) ? raw.grave : [],
    banished: Array.isArray(raw?.banished) ? raw.banished : [],
    monster: Array.isArray(raw?.monster) ? [...raw.monster, ...cloneZone()].slice(0, ZONE_SIZE) : cloneZone(),
    spellTrap: Array.isArray(raw?.spellTrap) ? [...raw.spellTrap, ...cloneZone()].slice(0, ZONE_SIZE) : cloneZone(),
    field: raw?.field || null,
    flags: {
      normalSummoned: Boolean(raw?.flags?.normalSummoned),
      usedEffects: raw?.flags?.usedEffects && typeof raw.flags.usedEffects === 'object' ? raw.flags.usedEffects : {},
    },
  });

  return {
    ...base,
    ...value,
    turn: Math.max(1, Number(value.turn || 1)),
    turnPlayer: PLAYERS.includes(value.turnPlayer) ? value.turnPlayer : 'player',
    phase: PHASES.includes(value.phase) ? value.phase : 'MAIN1',
    winner: PLAYERS.includes(value.winner) ? value.winner : '',
    players: {
      player: normalizePlayer(value.players?.player, base.players.player),
      enemy: normalizePlayer(value.players?.enemy, base.players.enemy),
    },
    chain: Array.isArray(value.chain) ? value.chain.slice(0, 8) : [],
    prompt: value.prompt && typeof value.prompt === 'object' ? value.prompt : { kind: 'NONE' },
    characters: normalizeTcgCharacters(value.characters || base.characters),
    log: Array.isArray(value.log) ? value.log.slice(0, MAX_LOG) : [],
    events: Array.isArray(value.events) ? value.events.slice(0, MAX_EVENTS) : [],
  };
}

export function serializeDuelState(state) {
  return {
    matchId: state.matchId,
    startedAt: state.startedAt,
    version: state.version || ENGINE_VERSION,
    turn: state.turn,
    turnPlayer: state.turnPlayer,
    phase: state.phase,
    winner: state.winner,
    players: state.players,
    chain: state.chain,
    prompt: state.prompt,
    characters: normalizeTcgCharacters(state.characters),
    log: state.log,
    events: state.events,
  };
}

export function drawCards(state, player, count = 1) {
  let next = state;
  for (let index = 0; index < count; index += 1) {
    const ps = next.players[player];
    if (!ps.deck.length) {
      return finishGame(emit(next, 'LOSE', player, '덱이 비어 패배했습니다.'), opponent(player));
    }
    const [top, ...deck] = ps.deck;
    const drawn = { ...top, face: 'up' };
    next = {
      ...next,
      players: {
        ...next.players,
        [player]: {
          ...ps,
          deck,
          hand: [...ps.hand, drawn],
        },
      },
    };
  }
  return emit(next, 'DRAW', player, `${count}장 드로우했습니다.`);
}

export function canMainPhase(state) {
  return state.phase === 'MAIN1' || state.phase === 'MAIN2';
}

export function isLocked(state) {
  return Boolean(state.winner || state.prompt.kind !== 'NONE' || state.chain.length > 0);
}

export function updatePlayer(state, player, updater) {
  return {
    ...state,
    players: {
      ...state.players,
      [player]: updater(state.players[player]),
    },
  };
}

export function effectUsed(ps, key) {
  return Boolean(ps?.flags?.usedEffects?.[key]);
}

export function markEffectUsed(ps, key) {
  return {
    ...ps,
    flags: {
      ...ps.flags,
      usedEffects: {
        ...ps.flags.usedEffects,
        [key]: true,
      },
    },
  };
}

export function finishGame(state, winner) {
  if (!PLAYERS.includes(winner) || state.winner) return state;
  const won = emit({
    ...state,
    winner,
  }, 'WIN', winner, `${PLAYER_LABELS[winner]} 승리`);
  return emit(won, 'LOSE', opponent(winner), `${PLAYER_LABELS[opponent(winner)]} 패배`);
}

export function firstEmpty(zone) {
  return zone.findIndex((row) => !row);
}

export function removeHandCard(ps, instanceId) {
  const index = ps.hand.findIndex((card) => card.instanceId === instanceId);
  if (index < 0) return null;
  const hand = ps.hand.slice();
  const [card] = hand.splice(index, 1);
  return { card, hand };
}
