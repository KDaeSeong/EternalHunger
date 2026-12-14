import {
  PLAYER_LABELS, nowId, opponent, emit, cardType, spellSubType, effectKey, effectAmount,
} from './cards.js';
import {
  drawCards, canMainPhase, isLocked, updatePlayer, effectUsed, markEffectUsed, finishGame,
  removeHandCard,
} from './state.js';

export function makeChainLink(owner, source, card, meta = {}) {
  return {
    chainId: nowId('chain'),
    owner,
    source,
    cardId: card.id,
    cardName: card.name,
    negated: false,
    meta,
  };
}

function openResponse(state, link) {
  return {
    ...state,
    chain: [link, ...state.chain],
    prompt: { kind: 'RESPOND', player: opponent(link.owner), toChainId: link.chainId },
  };
}

export function activateFromHand(state, instanceId, slot = 0) {
  const player = state.turnPlayer;
  if (isLocked(state) || !canMainPhase(state)) return emit(state, 'PROMPT', player, 'MAIN 페이즈에만 발동할 수 있습니다.');
  const ps = state.players[player];
  const picked = removeHandCard(ps, instanceId);
  if (!picked) return state;
  const type = cardType(picked.card);
  if (type === 'Monster') return emit(state, 'PROMPT', player, '몬스터는 소환해야 합니다.');
  if (type === 'Trap') return emit(state, 'PROMPT', player, '함정은 먼저 세트해야 합니다.');

  const subtype = spellSubType(picked.card);
  let next;
  let source;
  if (subtype === 'Field') {
    const grave = [...ps.grave];
    if (ps.field) grave.push({ ...ps.field, face: 'up' });
    next = {
      ...state,
      players: {
        ...state.players,
        [player]: {
          ...ps,
          hand: picked.hand,
          field: { ...picked.card, face: 'up' },
          grave,
        },
      },
    };
    source = { zone: 'field', slot: 0 };
  } else {
    next = {
      ...state,
      players: {
        ...state.players,
        [player]: {
          ...ps,
          hand: picked.hand,
          grave: [...ps.grave, { ...picked.card, face: 'up' }],
        },
      },
    };
    source = { zone: 'hand', slot };
  }

  const link = makeChainLink(player, source, picked.card, { effect: effectKey(picked.card), fromHand: true });
  next = emit(next, 'EFFECT_ACTIVATE', player, `${picked.card.name} 발동`);
  return openResponse(next, link);
}

export function activateSetCard(state, slot) {
  const player = state.turnPlayer;
  if (isLocked(state) || !canMainPhase(state)) return emit(state, 'PROMPT', player, 'MAIN 페이즈에만 발동할 수 있습니다.');
  const ps = state.players[player];
  const card = ps.spellTrap[slot];
  if (!card) return state;
  if (cardType(card) === 'Trap' && spellSubType(card) === 'Counter') {
    return emit(state, 'PROMPT', player, '카운터 함정은 체인 응답 창에서만 발동합니다.');
  }
  const spellTrap = ps.spellTrap.slice();
  spellTrap[slot] = { ...card, face: 'up' };
  let next = updatePlayer(state, player, (current) => ({ ...current, spellTrap }));
  const link = makeChainLink(player, { zone: 'spellTrap', slot }, card, { effect: effectKey(card) });
  next = emit(next, 'EFFECT_ACTIVATE', player, `${card.name} 발동`);
  return openResponse(next, link);
}

export function activateCounterTrap(state, player, slot) {
  if (state.prompt.kind !== 'RESPOND' || state.prompt.player !== player || !state.chain.length) return state;
  const ps = state.players[player];
  const card = ps.spellTrap[slot];
  if (!card || cardType(card) !== 'Trap' || spellSubType(card) !== 'Counter') return emit(state, 'PROMPT', player, '발동 가능한 카운터 함정이 아닙니다.');
  const spellTrap = ps.spellTrap.slice();
  spellTrap[slot] = { ...card, face: 'up' };
  let next = updatePlayer(state, player, (current) => ({ ...current, spellTrap }));
  const link = makeChainLink(player, { zone: 'spellTrap', slot }, card, {
    effect: 'counter-negate',
    targetChainId: state.prompt.toChainId,
  });
  next = emit(next, 'EFFECT_ACTIVATE', player, `${card.name} 카운터 발동`);
  return {
    ...next,
    chain: [link, ...state.chain],
    prompt: { kind: 'RESPOND', player: opponent(player), toChainId: link.chainId },
  };
}

export function passResponse(state) {
  if (state.prompt.kind !== 'RESPOND') return state;
  return {
    ...state,
    prompt: { kind: 'NONE' },
  };
}

export function confirmTrigger(state, accept) {
  if (state.prompt.kind !== 'TRIGGER_CONFIRM') return state;
  const { player, slot } = state.prompt;
  let next = { ...state, prompt: { kind: 'NONE' } };
  if (!accept) return emit(next, 'PROMPT', player, '유우카 트리거를 넘겼습니다.');
  const ps = next.players[player];
  const monster = ps.monster[slot];
  if (!monster || monster.id !== 'MIL-YUUKA-01') return emit(next, 'PROMPT', player, '유우카가 필드에 없습니다.');
  const key = 'MIL-YUUKA-01:YUUKA_TRIGGER_1';
  if (effectUsed(ps, key)) return emit(next, 'PROMPT', player, '이번 턴 이미 사용한 효과입니다.');
  const options = ps.deck
    .map((card, deckIndex) => ({ card, deckIndex }))
    .filter(({ card }) => cardType(card) === 'Spell' && String(card.academy || '').includes('밀레니엄'))
    .map(({ card, deckIndex }) => ({
      deckIndex,
      cardId: card.id,
      label: `${card.name} (${cardKindLabel(card)})`,
    }));
  if (!options.length) return emit(next, 'PROMPT', player, '덱에 가져올 밀레니엄 마법 카드가 없습니다.');
  const link = makeChainLink(player, { zone: 'monster', slot }, monster, { effect: 'yuuka-search' });
  next = updatePlayer(next, player, (current) => markEffectUsed(current, key));
  next = emit(
    next,
    'EFFECT_ACTIVATE',
    player,
    `${monster.name} ① 발동: 덱에서 밀레니엄 마법을 선택합니다.`,
    { effect: 'yuuka-search' },
  );
  return {
    ...next,
    chain: [link, ...next.chain],
    prompt: { kind: 'SELECT_FROM_DECK', player, chainId: link.chainId, title: '유우카 ①: 덱에서 밀레니엄 마법 1장 선택', options },
  };
}

function cardKindLabel(card) {
  const kind = cardType(card);
  const subtype = spellSubType(card);
  return kind === 'Monster' ? kind : `${kind}/${subtype}`;
}

export function chooseFromDeck(state, deckIndex) {
  if (state.prompt.kind !== 'SELECT_FROM_DECK') return state;
  const { player, chainId } = state.prompt;
  const picked = state.prompt.options.find((option) => Number(option.deckIndex) === Number(deckIndex));
  if (!picked) return emit(state, 'PROMPT', player, '선택할 수 없는 카드입니다.');
  const chain = state.chain.map((link) => (
    link.chainId === chainId
      ? { ...link, meta: { ...link.meta, deckIndex: picked.deckIndex, pickedCardId: picked.cardId } }
      : link
  ));
  return resolveChain({
    ...state,
    chain,
    prompt: { kind: 'NONE' },
  });
}

export function activateHinaIgnition(state, slot) {
  const player = state.turnPlayer;
  if (isLocked(state) || !canMainPhase(state)) return emit(state, 'PROMPT', player, 'MAIN 페이즈에만 히나 효과를 사용할 수 있습니다.');
  const ps = state.players[player];
  const card = ps.monster[slot];
  if (!card || card.id !== 'GEH-HINA-01') return emit(state, 'PROMPT', player, '해당 몬스터 존에 히나가 없습니다.');
  const key = 'GEH-HINA-01:HINA_IGNITION_2';
  if (effectUsed(ps, key)) return emit(state, 'PROMPT', player, '히나 ②는 이번 턴 이미 사용했습니다.');
  if (ps.lp <= 800) return emit(state, 'PROMPT', player, '히나 ②를 사용하려면 LP가 801 이상 필요합니다.');
  const paid = updatePlayer(state, player, (current) => markEffectUsed({ ...current, lp: current.lp - 800 }, key));
  const link = makeChainLink(player, { zone: 'monster', slot }, card, { effect: 'hina-destroy-any' });
  const options = targetOptions(paid, player, 'hina-destroy-any');
  let next = emit(
    paid,
    'EFFECT_ACTIVATE',
    player,
    `${card.name} ② 발동: LP 800을 지불하고 필드 카드 1장을 파괴합니다.`,
    { effect: 'hina-destroy-any', lpCost: 800 },
  );
  if (!options.length) return emit(next, 'PROMPT', player, '파괴할 카드가 없습니다.');
  return {
    ...next,
    chain: [link, ...next.chain],
    prompt: { kind: 'SELECT_TARGET', player, chainId: link.chainId, title: '히나 ②: 파괴할 카드 선택', options },
  };
}

export function activateYuukaQuick(state, slot) {
  const player = state.turnPlayer;
  if (isLocked(state) || !canMainPhase(state)) return emit(state, 'PROMPT', player, 'MAIN 페이즈에만 유우카 효과를 사용할 수 있습니다.');
  const ps = state.players[player];
  const card = ps.monster[slot];
  if (!card || card.id !== 'MIL-YUUKA-01') return emit(state, 'PROMPT', player, '해당 몬스터 존에 유우카가 없습니다.');
  const key = 'MIL-YUUKA-01:YUUKA_IGNITION_2';
  if (effectUsed(ps, key)) return emit(state, 'PROMPT', player, '유우카 ②는 이번 턴 이미 사용했습니다.');
  const marked = updatePlayer(state, player, (current) => markEffectUsed(current, key));
  const link = makeChainLink(player, { zone: 'monster', slot }, card, { effect: 'yuuka-data-shield' });
  const options = targetOptions(marked, player, 'own-card');
  let next = emit(
    marked,
    'EFFECT_ACTIVATE',
    player,
    `${card.name} ② 발동: 자신 필드 카드에 DATA와 대상 보호를 부여합니다.`,
    { effect: 'yuuka-data-shield' },
  );
  if (!options.length) return emit(next, 'PROMPT', player, '대상으로 선택할 자신 필드 카드가 없습니다.');
  return {
    ...next,
    chain: [link, ...next.chain],
    prompt: { kind: 'SELECT_TARGET', player, chainId: link.chainId, title: '유우카 ②: DATA와 대상 보호를 부여할 카드 선택', options },
  };
}

function findTargetForEffect(state, owner, effect) {
  const op = opponent(owner);
  if (effect === 'destroy-enemy-unit') {
    const slot = weakestMonsterSlot(state.players[op].monster);
    return slot >= 0 ? { player: op, zone: 'monster', slot } : null;
  }
  if (effect === 'banish-enemy-card') {
    const monsterSlot = strongestMonsterSlot(state.players[op].monster);
    if (monsterSlot >= 0) return { player: op, zone: 'monster', slot: monsterSlot };
    const stSlot = state.players[op].spellTrap.findIndex(Boolean);
    if (stSlot >= 0) return { player: op, zone: 'spellTrap', slot: stSlot };
    if (state.players[op].field) return { player: op, zone: 'field', slot: 0 };
  }
  if (effect === 'hina-destroy-any') {
    const enemyMonsterSlot = strongestMonsterSlot(state.players[op].monster);
    if (enemyMonsterSlot >= 0) return { player: op, zone: 'monster', slot: enemyMonsterSlot };
    const enemyStSlot = state.players[op].spellTrap.findIndex(Boolean);
    if (enemyStSlot >= 0) return { player: op, zone: 'spellTrap', slot: enemyStSlot };
    if (state.players[op].field) return { player: op, zone: 'field', slot: 0 };
  }
  return null;
}

export function weakestMonsterSlot(zone) {
  let best = -1;
  zone.forEach((card, index) => {
    if (!card) return;
    if (best < 0 || Number(card.currentHealth || card.health || 0) < Number(zone[best].currentHealth || zone[best].health || 0)) best = index;
  });
  return best;
}

function strongestMonsterSlot(zone) {
  let best = -1;
  zone.forEach((card, index) => {
    if (!card) return;
    const value = Number(card.attack || 0) + Number(card.currentHealth || card.health || 0);
    const bestValue = best >= 0 ? Number(zone[best].attack || 0) + Number(zone[best].currentHealth || zone[best].health || 0) : -1;
    if (value > bestValue) best = index;
  });
  return best;
}

export function chooseTarget(state, target) {
  if (state.prompt.kind !== 'SELECT_TARGET') return state;
  return resolveChain({
    ...state,
    chain: state.chain.map((link) => (
      link.chainId === state.prompt.chainId ? { ...link, meta: { ...link.meta, target } } : link
    )),
    prompt: { kind: 'NONE' },
  });
}

function removePersistentSource(state, link) {
  const owner = link.owner;
  const ps = state.players[owner];
  if (link.source.zone === 'spellTrap') {
    const current = ps.spellTrap[link.source.slot];
    if (!current || current.id !== link.cardId) return state;
    const spellTrap = ps.spellTrap.slice();
    spellTrap[link.source.slot] = null;
    return updatePlayer(state, owner, (player) => ({ ...player, spellTrap, grave: [...player.grave, { ...current, face: 'up' }] }));
  }
  if (link.source.zone === 'monster') {
    const current = ps.monster[link.source.slot];
    if (!current || current.id !== link.cardId) return state;
    const monster = ps.monster.slice();
    monster[link.source.slot] = null;
    return updatePlayer(state, owner, (player) => ({ ...player, monster, grave: [...player.grave, { ...current, face: 'up' }] }));
  }
  if (link.source.zone === 'field') {
    const current = ps.field;
    if (!current || current.id !== link.cardId) return state;
    return updatePlayer(state, owner, (player) => ({ ...player, field: null, grave: [...player.grave, { ...current, face: 'up' }] }));
  }
  return state;
}

function applySimpleEffect(state, owner, card, target, effectOverride = '', meta = {}) {
  const op = opponent(owner);
  const effect = effectOverride || effectKey(card);
  if (effect === 'yuuka-search') {
    const deckIndex = Number(meta.deckIndex);
    const ps = state.players[owner];
    const picked = ps.deck[deckIndex];
    if (!picked) return emit(state, 'EFFECT_ACTIVATE', owner, `${card.name} 효과로 가져올 카드가 없습니다.`, { effect: 'yuuka-search' });
    const deck = ps.deck.slice();
    const [drawn] = deck.splice(deckIndex, 1);
    return emit(
      updatePlayer(state, owner, (player) => ({ ...player, deck, hand: [...player.hand, { ...drawn, face: 'up' }] })),
      'EFFECT_ACTIVATE',
      owner,
      `유우카 ①: ${drawn.name}를 패에 넣었습니다.`,
      { effect: 'yuuka-search', cardId: drawn.id, cardName: drawn.name },
    );
  }
  if (effect === 'damage') {
    const amount = effectAmount(card, 3) * 400;
    const nextLp = Math.max(0, state.players[op].lp - amount);
    let next = updatePlayer(state, op, (player) => ({ ...player, lp: nextLp }));
    next = emit(next, 'DAMAGE_TAKEN', op, `${card.name} 효과로 ${amount} LP 피해`);
    return nextLp <= 0 ? finishGame(next, owner) : next;
  }
  if (effect === 'heal') {
    const amount = effectAmount(card, 3) * 400;
    return emit(updatePlayer(state, owner, (player) => ({ ...player, lp: Math.min(99999, player.lp + amount) })), 'EFFECT_ACTIVATE', owner, `${card.name} 효과로 ${amount} LP 회복`);
  }
  if (effect === 'draw' || effect === 'draw-heal') {
    let next = drawCards(state, owner, effectAmount(card, 1));
    if (effect === 'draw-heal') next = updatePlayer(next, owner, (player) => ({ ...player, lp: player.lp + 400 }));
    return emit(next, 'EFFECT_ACTIVATE', owner, `${card.name} 효과를 처리했습니다.`);
  }
  if (effect === 'shield') {
    const slot = weakestMonsterSlot(state.players[owner].monster);
    if (slot >= 0) {
      const monster = state.players[owner].monster.slice();
      monster[slot] = { ...monster[slot], shield: true, protectedUntilTurn: state.turn };
      return emit(updatePlayer(state, owner, (player) => ({ ...player, monster })), 'EFFECT_ACTIVATE', owner, `${monster[slot].name}에 보호막을 부여했습니다.`, { effect: 'shield' });
    }
    return updatePlayer(state, owner, (player) => ({ ...player, lp: player.lp + 400 }));
  }
  if (effect === 'yuuka-data-shield') {
    if (!target) return emit(state, 'EFFECT_ACTIVATE', owner, `${card.name} 효과 대상이 없습니다.`);
    return applyDataShield(state, target, owner, card.name);
  }
  if (effect === 'destroy-enemy-unit' || effect === 'banish-enemy-card' || effect === 'hina-destroy-any') {
    const actualTarget = target || findTargetForEffect(state, owner, effect);
    if (!actualTarget) return emit(state, 'EFFECT_ACTIVATE', owner, `${card.name} 효과 대상이 없습니다.`);
    return removeTarget(state, actualTarget, effect === 'banish-enemy-card' ? 'banish' : 'destroy', owner, card.name, effect);
  }
  return emit(state, 'EFFECT_ACTIVATE', owner, `${card.name} 효과를 처리했습니다.`);
}

function applyDataShield(state, target, actor, sourceName) {
  const ps = state.players[target.player];
  const applyToCard = (card) => ({
    ...card,
    dataCounters: Number(card?.dataCounters || 0) + 1,
    shield: true,
    protectedUntilTurn: state.turn,
  });
  if (target.zone === 'monster') {
    const monster = ps.monster.slice();
    const card = monster[target.slot];
    if (!card) return state;
    monster[target.slot] = applyToCard(card);
    return emit(
      updatePlayer(state, target.player, (player) => ({ ...player, monster })),
      'EFFECT_ACTIVATE',
      actor,
      `${sourceName}: ${card.name}에 DATA +1 / 대상 보호`,
      { effect: 'yuuka-data-shield', targetCardName: card.name },
    );
  }
  if (target.zone === 'spellTrap') {
    const spellTrap = ps.spellTrap.slice();
    const card = spellTrap[target.slot];
    if (!card) return state;
    spellTrap[target.slot] = applyToCard(card);
    return emit(
      updatePlayer(state, target.player, (player) => ({ ...player, spellTrap })),
      'EFFECT_ACTIVATE',
      actor,
      `${sourceName}: ${card.name}에 DATA +1 / 대상 보호`,
      { effect: 'yuuka-data-shield', targetCardName: card.name },
    );
  }
  if (target.zone === 'field') {
    const card = ps.field;
    if (!card) return state;
    return emit(
      updatePlayer(state, target.player, (player) => ({ ...player, field: applyToCard(card) })),
      'EFFECT_ACTIVATE',
      actor,
      `${sourceName}: ${card.name}에 DATA +1 / 대상 보호`,
      { effect: 'yuuka-data-shield', targetCardName: card.name },
    );
  }
  return state;
}

function removeTarget(state, target, mode, actor, sourceName, effect = '') {
  const ps = state.players[target.player];
  if (target.zone === 'monster') {
    const monster = ps.monster.slice();
    const card = monster[target.slot];
    if (!card) return state;
    monster[target.slot] = null;
    return emit(updatePlayer(state, target.player, (player) => ({
      ...player,
      monster,
      [mode === 'banish' ? 'banished' : 'grave']: [...player[mode === 'banish' ? 'banished' : 'grave'], { ...card, face: 'up' }],
    })), 'EFFECT_ACTIVATE', actor, `${sourceName}: ${card.name} ${mode === 'banish' ? '제외' : '파괴'}`, { effect, targetCardName: card.name });
  }
  if (target.zone === 'spellTrap') {
    const spellTrap = ps.spellTrap.slice();
    const card = spellTrap[target.slot];
    if (!card) return state;
    spellTrap[target.slot] = null;
    return emit(updatePlayer(state, target.player, (player) => ({
      ...player,
      spellTrap,
      [mode === 'banish' ? 'banished' : 'grave']: [...player[mode === 'banish' ? 'banished' : 'grave'], { ...card, face: 'up' }],
    })), 'EFFECT_ACTIVATE', actor, `${sourceName}: ${card.name} ${mode === 'banish' ? '제외' : '파괴'}`, { effect, targetCardName: card.name });
  }
  if (target.zone === 'field') {
    const card = ps.field;
    if (!card) return state;
    return emit(updatePlayer(state, target.player, (player) => ({
      ...player,
      field: null,
      [mode === 'banish' ? 'banished' : 'grave']: [...player[mode === 'banish' ? 'banished' : 'grave'], { ...card, face: 'up' }],
    })), 'EFFECT_ACTIVATE', actor, `${sourceName}: ${card.name} ${mode === 'banish' ? '제외' : '파괴'}`, { effect, targetCardName: card.name });
  }
  return state;
}

export function resolveChain(state) {
  if (!state.chain.length) return state;
  if (state.prompt.kind !== 'NONE') return state;
  let next = state;
  const links = [...next.chain];
  next = { ...next, chain: [] };

  const negated = new Map();
  for (const link of links) {
    if (negated.has(link.chainId)) {
      const negatedBy = negated.get(link.chainId);
      next = emit(next, 'EFFECT_ACTIVATE', link.owner, `${link.cardName} 효과가 무효화되고 발동 카드가 파괴되었습니다.`, {
        effect: negatedBy === 'mika-negate' ? 'mika-negate' : 'chain-negated',
        cardName: link.cardName,
      });
      next = removePersistentSource(next, link);
      continue;
    }
    if ((link.meta?.effect === 'counter-negate' || link.meta?.effect === 'mika-negate') && link.meta?.targetChainId) {
      negated.set(link.meta.targetChainId, link.meta.effect);
      const isMika = link.meta.effect === 'mika-negate';
      next = emit(
        next,
        'EFFECT_ACTIVATE',
        link.owner,
        isMika ? '미카 ②로 상대 효과의 발동을 무효로 하고 파괴합니다.' : `${link.cardName}로 체인 효과를 무효화했습니다.`,
        { effect: isMika ? 'mika-negate' : 'counter-negate', targetChainId: link.meta.targetChainId },
      );
      if (!isMika) next = removePersistentSource(next, link);
      continue;
    }

    const owner = link.owner;
    const card = findCardByInstanceOrId(next, owner, link.cardId, link.source) || { id: link.cardId, name: link.cardName };
    const effect = link.meta?.effect || effectKey(card);
    if ((effect === 'destroy-enemy-unit' || effect === 'banish-enemy-card' || effect === 'hina-destroy-any' || effect === 'yuuka-data-shield') && !link.meta?.target) {
      const options = targetOptions(next, owner, effect);
      if (options.length) {
        return {
          ...next,
          chain: [link, ...links.filter((row) => row.chainId !== link.chainId)],
          prompt: { kind: 'SELECT_TARGET', player: owner, chainId: link.chainId, title: `${link.cardName} 대상 선택`, options },
        };
      }
    }
    next = applySimpleEffect(next, owner, card, link.meta?.target, effect, link.meta);
    if (link.source.zone === 'spellTrap' && spellSubType(card) !== 'Continuous') next = removePersistentSource(next, link);
  }
  return next;
}

function findCardByInstanceOrId(state, owner, cardId, source) {
  const ps = state.players[owner];
  const zones = [ps.hand, ps.grave, ps.banished, ps.deck, ps.monster, ps.spellTrap, [ps.field]];
  for (const zone of zones) {
    for (const row of zone) {
      if (row && row.cardId === cardId) return row;
      if (row && row.id === cardId) return row;
    }
  }
  if (source?.zone === 'field' && ps.field?.id === cardId) return ps.field;
  return null;
}

export function targetOptions(state, owner, effect) {
  const op = opponent(owner);
  const result = [];
  const addMonster = (player) => {
    state.players[player].monster.forEach((card, slot) => {
      if (!card || (player !== owner && Number(card.protectedUntilTurn || 0) === Number(state.turn))) return;
      result.push({ player, zone: 'monster', slot, label: `${PLAYER_LABELS[player]} 몬스터 ${slot + 1}: ${card.name}` });
    });
  };
  const addCards = (player) => {
    addMonster(player);
    state.players[player].spellTrap.forEach((card, slot) => {
      if (!card || (player !== owner && Number(card.protectedUntilTurn || 0) === Number(state.turn))) return;
      result.push({ player, zone: 'spellTrap', slot, label: `${PLAYER_LABELS[player]} 마법/함정 ${slot + 1}: ${card.name}` });
    });
    if (state.players[player].field && !(player !== owner && Number(state.players[player].field.protectedUntilTurn || 0) === Number(state.turn))) {
      result.push({ player, zone: 'field', slot: 0, label: `${PLAYER_LABELS[player]} 필드: ${state.players[player].field.name}` });
    }
  };
  if (effect === 'destroy-enemy-unit') addMonster(op);
  if (effect === 'banish-enemy-card') addCards(op);
  if (effect === 'hina-destroy-any') {
    addCards(op);
    addCards(owner);
  }
  if (effect === 'own-card' || effect === 'yuuka-data-shield') addCards(owner);
  return result;
}
