import { opponent, emit } from './cards.js';
import { updatePlayer, effectUsed, markEffectUsed } from './state.js';
import { makeChainLink } from './effects.js';

const MIKA_QUICK_EFFECT_KEY = 'TRI-MIKA-01:MIKA_QUICK_2';

export function isFaceUp(card) {
  return Boolean(card) && card.face !== 'down' && card.face !== 'FaceDown';
}

function isTrinityCard(card) {
  return String(card?.academy || '').includes('트리니티') || card?.tags?.includes('trinity');
}

export function mikaNegateCostOptions(state, player, mikaSlot) {
  const ps = state.players[player];
  if (!ps) return [];
  const options = [];
  ps.monster.forEach((card, slot) => {
    if (!card || slot === mikaSlot || !isTrinityCard(card)) return;
    options.push({ zone: 'monster', slot, label: `몬스터 ${slot + 1}: ${card.name}` });
  });
  ps.spellTrap.forEach((card, slot) => {
    if (!card || !isTrinityCard(card)) return;
    options.push({
      zone: 'spellTrap',
      slot,
      label: `마법/함정 ${slot + 1}: ${card.name} (${isFaceUp(card) ? '앞면' : '세트'})`,
    });
  });
  if (ps.field && isTrinityCard(ps.field)) {
    options.push({ zone: 'field', slot: 0, label: `필드: ${ps.field.name}` });
  }
  return options;
}

export function mikaQuickReadiness(state, player = state.prompt?.player) {
  if (state.prompt?.kind !== 'RESPOND' || state.prompt.player !== player) {
    return { canActivate: false, reason: '상대 효과의 체인 응답 창에서만 발동할 수 있습니다.', mikaSlot: -1, options: [] };
  }
  const ps = state.players[player];
  const mikaSlot = ps?.monster?.findIndex((card) => isFaceUp(card) && card.id === 'TRI-MIKA-01') ?? -1;
  if (mikaSlot < 0) return { canActivate: false, reason: '앞면 표시의 미카가 없습니다.', mikaSlot, options: [] };
  if (effectUsed(ps, MIKA_QUICK_EFFECT_KEY)) {
    return { canActivate: false, reason: '미카 ②는 이번 턴 이미 사용했습니다.', mikaSlot, options: [] };
  }
  const targetChainId = state.prompt.toChainId;
  const targetLink = state.chain.find((link) => link.chainId === targetChainId);
  if (!targetLink || targetLink.owner === player) {
    return { canActivate: false, reason: '무효로 할 상대 체인 효과가 없습니다.', mikaSlot, options: [] };
  }
  const options = mikaNegateCostOptions(state, player, mikaSlot);
  if (!options.length) {
    return { canActivate: false, reason: '묘지로 보낼 다른 트리니티 카드가 없습니다.', mikaSlot, options };
  }
  return { canActivate: true, reason: '', mikaSlot, targetChainId, options };
}

export function activateMikaQuick(state) {
  const player = state.prompt?.player;
  const readiness = mikaQuickReadiness(state, player);
  if (!readiness.canActivate) return emit(state, 'PROMPT', player || state.turnPlayer, readiness.reason);
  return {
    ...state,
    prompt: {
      kind: 'SELECT_COST_MIKA_NEGATE',
      player,
      mikaSlot: readiness.mikaSlot,
      targetChainId: readiness.targetChainId,
      title: '미카 ②: 묘지로 보낼 트리니티 카드 선택',
      options: readiness.options,
    },
  };
}

function sendMikaCostToGrave(state, player, option) {
  const ps = state.players[player];
  if (option.zone === 'monster') {
    const card = ps.monster[option.slot];
    if (!card) return null;
    const monster = ps.monster.slice();
    monster[option.slot] = null;
    return {
      card,
      state: updatePlayer(state, player, (current) => ({
        ...current,
        monster,
        grave: [...current.grave, { ...card, face: 'up' }],
      })),
    };
  }
  if (option.zone === 'spellTrap') {
    const card = ps.spellTrap[option.slot];
    if (!card) return null;
    const spellTrap = ps.spellTrap.slice();
    spellTrap[option.slot] = null;
    return {
      card,
      state: updatePlayer(state, player, (current) => ({
        ...current,
        spellTrap,
        grave: [...current.grave, { ...card, face: 'up' }],
      })),
    };
  }
  if (option.zone === 'field') {
    const card = ps.field;
    if (!card) return null;
    return {
      card,
      state: updatePlayer(state, player, (current) => ({
        ...current,
        field: null,
        grave: [...current.grave, { ...card, face: 'up' }],
      })),
    };
  }
  return null;
}

export function chooseMikaNegateCost(state, target) {
  if (state.prompt.kind !== 'SELECT_COST_MIKA_NEGATE') return state;
  const { player, mikaSlot, targetChainId } = state.prompt;
  const option = state.prompt.options.find((row) => row.zone === target?.zone && Number(row.slot) === Number(target?.slot));
  if (!option) return emit(state, 'PROMPT', player, '선택할 수 없는 미카 효과 코스트입니다.');
  const ps = state.players[player];
  const mika = ps.monster[mikaSlot];
  if (!isFaceUp(mika) || mika.id !== 'TRI-MIKA-01') return emit(state, 'PROMPT', player, '미카가 필드에서 벗어났습니다.');
  if (effectUsed(ps, MIKA_QUICK_EFFECT_KEY)) return emit(state, 'PROMPT', player, '미카 ②는 이번 턴 이미 사용했습니다.');
  const targetLink = state.chain.find((link) => link.chainId === targetChainId);
  if (!targetLink || targetLink.owner === player) return emit(state, 'PROMPT', player, '무효로 할 상대 체인 효과가 없습니다.');
  const currentCostOptions = mikaNegateCostOptions(state, player, mikaSlot);
  if (!currentCostOptions.some((row) => row.zone === option.zone && row.slot === option.slot)) {
    return emit(state, 'PROMPT', player, '선택한 트리니티 카드가 더 이상 필드에 없습니다.');
  }
  const paid = sendMikaCostToGrave(state, player, option);
  if (!paid) return emit(state, 'PROMPT', player, '미카 효과 코스트를 지불하지 못했습니다.');
  let next = updatePlayer(paid.state, player, (current) => markEffectUsed(current, MIKA_QUICK_EFFECT_KEY));
  const link = makeChainLink(player, { zone: 'monster', slot: mikaSlot }, mika, {
    effect: 'mika-negate',
    targetChainId,
    cost: { zone: option.zone, slot: option.slot, cardId: paid.card.id, cardName: paid.card.name },
  });
  next = emit(
    next,
    'EFFECT_ACTIVATE',
    player,
    `미카 ②: ${paid.card.name}을(를) 묘지로 보내고 ${targetLink.cardName}의 발동을 무효로 합니다.`,
    { effect: 'mika-negate', costCardName: paid.card.name, targetCardName: targetLink.cardName, targetChainId },
  );
  return {
    ...next,
    chain: [link, ...next.chain],
    prompt: { kind: 'RESPOND', player: opponent(player), toChainId: link.chainId },
  };
}
