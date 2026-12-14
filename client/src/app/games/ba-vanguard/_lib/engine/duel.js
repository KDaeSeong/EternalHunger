import { DEFAULT_RULES, PHASES, SIDE_LABELS } from './cards.js';
import { expandEntries, getCard, cardName, shuffle } from './decks.js';

export function opponent(side) {
  return side === 'me' ? 'opp' : 'me';
}

function emptyCircles() {
  return {
    VC: null,
    RC_FL: null,
    RC_FR: null,
    RC_BL: null,
    RC_BR: null,
    RC_BC: null,
  };
}

function createUnit(cardId) {
  return {
    uid: `${cardId}-${Math.random().toString(36).slice(2, 8)}`,
    cardId,
    isRest: false,
    powerMod: 0,
    critMod: 0,
  };
}

export function pushLog(duel, side, message) {
  const label = SIDE_LABELS[side] || side;
  duel.log = [`[${label}] ${message}`, ...(duel.log || [])].slice(0, 200);
}

export function pushBattleNote(duel, message) {
  if (duel.battle) duel.battle.note.push(message);
}

export function initPlayerState(deckMain, deckG, seed) {
  return {
    deck: shuffle(deckMain, seed),
    hand: [],
    soul: [],
    damage: [],
    drop: [],
    removed: [],
    gzone: shuffle(deckG, seed + 1337),
    circles: emptyCircles(),
    heart: null,
    isStrided: false,
    rideTurn: 0,
    usedAct: {},
    cbUsedTotal: 0,
  };
}

function placeStarterFromDeck(duel, side) {
  const player = duel.players[side];
  if (player.circles.VC) return false;
  let index = player.deck.findIndex((cardId) => getCard(cardId)?.type === 'starter');
  if (index < 0) index = 0;
  const cardId = player.deck.splice(index, 1)[0];
  if (!cardId) return false;
  player.circles.VC = createUnit(cardId);
  pushLog(duel, side, `${cardName(cardId)}를 시작 VC에 배치했습니다.`);
  return true;
}

export function initDuelState({
  meDeck,
  oppDeck,
  seed = Date.now(),
  first = 'me',
  firstTurnNoDraw = DEFAULT_RULES.firstTurnNoDraw,
}) {
  const duel = {
    players: {
      me: initPlayerState(expandEntries(meDeck?.main), expandEntries(meDeck?.gzone), Number(seed || 1)),
      opp: initPlayerState(expandEntries(oppDeck?.main), expandEntries(oppDeck?.gzone), Number(seed || 1) + 777),
    },
    active: first,
    first,
    firstTurnNoDraw,
    turn: 1,
    phase: 'STAND',
    battle: null,
    log: [],
    winner: null,
    mulliganDone: { me: false, opp: false },
  };

  placeStarterFromDeck(duel, 'me');
  placeStarterFromDeck(duel, 'opp');
  draw(duel, 'me', 5);
  draw(duel, 'opp', 5);
  pushLog(duel, 'me', '듀얼을 시작했습니다.');
  pushLog(duel, 'opp', '상대가 준비되었습니다.');
  return duel;
}

export function draw(duel, side, count = 1) {
  if (duel.winner) return false;
  const player = duel.players[side];
  let drawn = 0;
  for (let index = 0; index < count; index += 1) {
    const top = player.deck.shift();
    if (!top) {
      duel.winner = opponent(side);
      pushLog(duel, side, '덱이 비어 패배했습니다.');
      return false;
    }
    player.hand.push(top);
    drawn += 1;
  }
  if (drawn > 0) pushLog(duel, side, `${drawn}장 드로우했습니다.`);
  return true;
}

export function mulliganAll(duel, side) {
  if (duel.winner || duel.turn !== 1 || duel.phase !== 'STAND' || duel.battle || duel.mulliganDone?.[side]) return false;
  const player = duel.players[side];
  const count = player.hand.length;
  player.deck = shuffle([...player.hand, ...player.deck], duel.turn * 1000 + count + (side === 'me' ? 17 : 31));
  player.hand = [];
  draw(duel, side, count);
  duel.mulliganDone[side] = true;
  pushLog(duel, side, `멀리건으로 ${count}장을 교체했습니다.`);
  return true;
}

export function removeFromHand(player, cardId) {
  const index = player.hand.indexOf(cardId);
  if (index < 0) return false;
  player.hand.splice(index, 1);
  return true;
}

function standAll(player) {
  Object.values(player.circles).forEach((unit) => {
    if (unit) unit.isRest = false;
  });
}

function resetMods(player) {
  Object.values(player.circles).forEach((unit) => {
    if (!unit) return;
    unit.powerMod = 0;
    unit.critMod = 0;
  });
  if (player.heart) {
    player.heart.powerMod = 0;
    player.heart.critMod = 0;
  }
}

export function advancePhase(duel, firstTurnNoDraw = DEFAULT_RULES.firstTurnNoDraw) {
  if (duel.winner || (duel.battle && duel.battle.step !== 'DONE')) return false;
  const index = PHASES.indexOf(duel.phase);
  const next = PHASES[Math.min(index + 1, PHASES.length - 1)] || 'STAND';
  const side = duel.active;
  duel.phase = next;

  if (next === 'STAND') {
    standAll(duel.players[side]);
    pushLog(duel, side, '스탠드 페이즈에 진입했습니다.');
  }
  if (next === 'DRAW') {
    const skip = firstTurnNoDraw && duel.turn === 1 && side === duel.first;
    if (skip) pushLog(duel, side, '선공 첫 턴 드로우를 생략했습니다.');
    else draw(duel, side, 1);
  }
  if (next === 'MAIN') pushLog(duel, side, '메인 페이즈에 진입했습니다.');
  if (next === 'BATTLE') {
    const skip = firstTurnNoDraw && duel.turn === 1 && side === duel.first;
    if (skip) {
      duel.phase = 'END';
      pushLog(duel, side, '선공 첫 턴 배틀 페이즈를 생략했습니다.');
    } else {
      pushLog(duel, side, '배틀 페이즈에 진입했습니다.');
    }
  }
  if (next === 'END') pushLog(duel, side, '엔드 페이즈에 진입했습니다.');
  return true;
}

export function endTurn(duel) {
  if (duel.winner || (duel.battle && duel.battle.step !== 'DONE')) return false;
  const player = duel.players[duel.active];
  if (player.isStrided && player.heart && player.circles.VC) {
    const gUnit = player.circles.VC.cardId;
    player.gzone.push(gUnit);
    player.circles.VC = player.heart;
    player.heart = null;
    player.isStrided = false;
    pushLog(duel, duel.active, `${cardName(gUnit)}가 G존으로 돌아갔습니다.`);
  }
  resetMods(player);
  player.usedAct = {};

  duel.active = opponent(duel.active);
  duel.turn += 1;
  duel.phase = 'STAND';
  const nextPlayer = duel.players[duel.active];
  resetMods(nextPlayer);
  standAll(nextPlayer);
  pushLog(duel, duel.active, `턴 ${duel.turn}을 시작합니다.`);
  return true;
}

function rideContextReadiness(duel, side) {
  const player = duel?.players?.[side];
  if (!player) return { canRide: false, reason: '플레이어 상태를 찾을 수 없습니다.' };
  if (duel.winner) return { canRide: false, reason: '종료된 듀얼에서는 라이드할 수 없습니다.' };
  if (duel.active !== side) return { canRide: false, reason: '현재 차례의 플레이어만 라이드할 수 있습니다.' };
  if (duel.phase !== 'MAIN') return { canRide: false, reason: '메인 페이즈에만 라이드할 수 있습니다.' };
  if (duel.battle) return { canRide: false, reason: '진행 중인 배틀을 먼저 해결해야 합니다.' };
  if (player.isStrided) return { canRide: false, reason: '스트라이드 중에는 라이드할 수 없습니다.' };
  if (Number(player.rideTurn || 0) === Number(duel.turn || 0)) {
    return { canRide: false, reason: '이번 턴에는 이미 라이드했습니다.' };
  }
  return { canRide: true, player };
}

export function rideReadiness(duel, side, cardId) {
  const context = rideContextReadiness(duel, side);
  if (!context.canRide) return context;

  const { player } = context;
  if (!cardId) return { canRide: false, reason: '패에서 라이드할 카드를 선택하세요.' };
  if (!player.hand.includes(cardId)) return { canRide: false, reason: '선택한 카드가 패에 없습니다.' };

  const card = getCard(cardId);
  if (!card || card.type !== 'normal') {
    return { canRide: false, reason: '노멀 유닛만 뱅가드에 라이드할 수 있습니다.' };
  }

  const currentGrade = Number(getCard(player.circles.VC?.cardId)?.grade ?? -1);
  const cardGrade = Number(card.grade ?? -1);
  const canMatchGrade = cardGrade === currentGrade;
  const canAdvanceGrade = cardGrade === currentGrade + 1;
  if (!canMatchGrade && !canAdvanceGrade) {
    const gradeLabel = currentGrade >= 3
      ? `Grade ${currentGrade}`
      : `Grade ${currentGrade} 또는 ${currentGrade + 1}`;
    return {
      canRide: false,
      reason: `현재 VC에는 ${gradeLabel} 노멀 유닛만 라이드할 수 있습니다.`,
      currentGrade,
      cardGrade,
    };
  }

  return {
    canRide: true,
    card,
    cardId,
    cardGrade,
    currentGrade,
    detail: `${card.name} (Grade ${cardGrade}) 라이드 가능`,
  };
}

function rideAssistSwapIndex(player, wantGrade) {
  return player.hand
    .map((cardId, index) => {
      const card = getCard(cardId);
      const grade = Number(card?.grade ?? -1);
      const priority = card?.type === 'normal' && grade > wantGrade
        ? 0
        : card?.type === 'normal'
          ? 10
          : card?.type === 'trigger'
            ? 20
            : 30;
      return { grade, index, priority };
    })
    .sort((a, b) => (a.priority - b.priority) || (b.grade - a.grade) || (a.index - b.index))[0]?.index ?? -1;
}

export function autoRideReadiness(duel, side) {
  const context = rideContextReadiness(duel, side);
  if (!context.canRide) return context;

  const { player } = context;
  const currentGrade = Number(getCard(player.circles.VC?.cardId)?.grade ?? -1);
  const wantGrade = Math.min(Math.max(currentGrade + 1, 0), 3);
  const handCandidate = player.hand.find((cardId) => {
    const card = getCard(cardId);
    return card?.type === 'normal' && Number(card.grade) === wantGrade;
  });
  if (handCandidate) {
    return {
      canRide: true,
      candidateId: handCandidate,
      currentGrade,
      wantGrade,
      source: 'hand',
      detail: `${cardName(handCandidate)} (Grade ${wantGrade}) 자동 라이드 가능`,
    };
  }

  const deckIndex = player.deck.findIndex((cardId) => {
    const card = getCard(cardId);
    return card?.type === 'normal' && Number(card.grade) === wantGrade;
  });
  const swapIndex = rideAssistSwapIndex(player, wantGrade);
  if (deckIndex >= 0 && swapIndex >= 0) {
    const candidateId = player.deck[deckIndex];
    return {
      canRide: true,
      candidateId,
      currentGrade,
      deckIndex,
      swapIndex,
      wantGrade,
      source: 'assist',
      detail: `라이드 어시스트로 ${cardName(candidateId)} (Grade ${wantGrade}) 확보 가능`,
    };
  }

  return {
    canRide: false,
    currentGrade,
    wantGrade,
    reason: `Grade ${wantGrade} 노멀 유닛이 패와 덱에 없습니다.`,
  };
}

export function rideFromHand(duel, side, cardId) {
  const readiness = rideReadiness(duel, side, cardId);
  if (!readiness.canRide) {
    if (duel?.players?.[side]) pushLog(duel, side, `라이드 실패: ${readiness.reason}`);
    return false;
  }

  const player = duel.players[side];
  if (!removeFromHand(player, cardId)) return false;
  const prev = player.circles.VC;
  if (prev) player.soul.push(prev.cardId);
  player.circles.VC = createUnit(cardId);
  player.isStrided = false;
  player.heart = null;
  player.rideTurn = duel.turn;
  pushLog(duel, side, `${cardName(cardId)}에 라이드했습니다.`);
  return true;
}

export function autoRide(duel, side) {
  const readiness = autoRideReadiness(duel, side);
  if (!readiness.canRide) {
    if (duel?.players?.[side]) pushLog(duel, side, `자동 라이드 실패: ${readiness.reason}`);
    return false;
  }

  const player = duel.players[side];
  if (readiness.source === 'assist') {
    const replacedCardId = player.hand[readiness.swapIndex];
    player.hand[readiness.swapIndex] = readiness.candidateId;
    player.deck[readiness.deckIndex] = replacedCardId;
    pushLog(duel, side, `라이드 어시스트로 ${cardName(readiness.candidateId)}을 확보했습니다.`);
  }
  return rideFromHand(duel, side, readiness.candidateId);
}

export function callFromHand(duel, side, cardId, circle) {
  if (duel.winner || duel.phase !== 'MAIN' || duel.active !== side || circle === 'VC') return false;
  const player = duel.players[side];
  if (player.circles[circle]) return false;
  if (!removeFromHand(player, cardId)) return false;
  player.circles[circle] = createUnit(cardId);
  pushLog(duel, side, `${cardName(cardId)}를 ${circle}에 콜했습니다.`);
  return true;
}

export function retireCircle(duel, side, circle) {
  if (duel.winner || duel.phase !== 'MAIN' || duel.active !== side || circle === 'VC') return false;
  const player = duel.players[side];
  const unit = player.circles[circle];
  if (!unit) return false;
  player.drop.push(unit.cardId);
  player.circles[circle] = null;
  pushLog(duel, side, `${cardName(unit.cardId)}를 퇴각시켰습니다.`);
  return true;
}

function gradeOf(cardId) {
  return getCard(cardId)?.grade ?? 0;
}

export function strideWithAutoCost(duel, side) {
  if (duel.winner || duel.phase !== 'MAIN' || duel.active !== side) return false;
  const player = duel.players[side];
  const vc = player.circles.VC;
  const vcCard = getCard(vc?.cardId);
  if (!vc || !vcCard || vcCard.grade < 3 || player.isStrided) {
    pushLog(duel, side, '스트라이드 조건을 만족하지 못했습니다.');
    return false;
  }

  const gIndex = player.gzone.findIndex((cardId) => getCard(cardId)?.type === 'g-unit');
  if (gIndex < 0) {
    pushLog(duel, side, 'G존에 사용할 G 유닛이 없습니다.');
    return false;
  }

  const costs = [...player.hand].sort((a, b) => gradeOf(a) - gradeOf(b));
  const discard = [];
  let totalGrade = 0;
  for (const cardId of costs) {
    discard.push(cardId);
    totalGrade += gradeOf(cardId);
    if (totalGrade >= 3) break;
  }
  if (totalGrade < 3) {
    pushLog(duel, side, '스트라이드 비용이 부족합니다.');
    return false;
  }

  discard.forEach((cardId) => {
    removeFromHand(player, cardId);
    player.drop.push(cardId);
  });

  const gUnit = player.gzone.splice(gIndex, 1)[0];
  player.heart = vc;
  player.circles.VC = createUnit(gUnit);
  player.isStrided = true;
  pushLog(duel, side, `${cardName(gUnit)}로 스트라이드했습니다. 비용 ${discard.length}장을 버렸습니다.`);
  return true;
}

export function activateVCAct(duel, side, costCardId) {
  if (duel.winner || duel.phase !== 'MAIN' || duel.active !== side) return false;
  const player = duel.players[side];
  const vc = player.circles.VC;
  const card = getCard(vc?.cardId);
  if (!vc || !card) return false;
  const key = `${vc.cardId}-ACT`;
  if (player.usedAct[key] === duel.turn) {
    pushLog(duel, side, '이번 턴에 이미 VC 스킬을 사용했습니다.');
    return false;
  }

  let paid = false;
  if (costCardId && player.hand.includes(costCardId)) {
    removeFromHand(player, costCardId);
    player.drop.push(costCardId);
    paid = true;
  } else if (player.soul.length > 0) {
    const soul = player.soul.pop();
    player.drop.push(soul);
    paid = true;
  }

  if (!paid) {
    pushLog(duel, side, 'VC 스킬 비용으로 사용할 패 또는 소울이 없습니다.');
    return false;
  }

  player.usedAct[key] = duel.turn;
  if (card.clan === 'Gehenna') {
    draw(duel, side, 1);
    pushLog(duel, side, `${card.name} 스킬: 비용을 지불하고 1장 드로우했습니다.`);
  } else {
    vc.powerMod += card.type === 'g-unit' ? 10000 : 5000;
    pushLog(duel, side, `${card.name} 스킬: 이번 턴 VC 파워가 상승했습니다.`);
  }
  return true;
}
