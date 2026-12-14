import { COSMETICS, COSMETIC_SLOT_LABELS } from '../tonkatsuTeacherData.js';
import { normalizeState, addLog } from './state.js';

export function cosmeticPrice(cosmetic) {
  const rarity = Math.max(1, Number(cosmetic?.rarity || 1));
  if (rarity <= 1) return { gold: 220, recipeShards: 0 };
  if (rarity === 2) return { gold: 520, recipeShards: 2 };
  return { gold: 1200, recipeShards: 6 };
}

function effectPercent(value) {
  return `${Math.round(Number(value || 0) * 1000) / 10}%`;
}

export function cosmeticEffectText(cosmetic) {
  const lines = (cosmetic?.effects || []).map((effect) => {
    if (effect.type === 'goldMultFromOrders') return `주문 골드 x${Number(effect.value || 1).toFixed(2)}`;
    if (effect.type === 'deliveryGoldMult') return `배달 골드 x${Number(effect.value || 1).toFixed(2)}`;
    if (effect.type === 'deliveryMaterialChance') return `배달 재료 확률 +${effectPercent(effect.value)}`;
    if (effect.type === 'rareDropPct') return `희귀 보상 +${effectPercent(effect.value)}`;
    if (effect.type === 'tokenBonusChance') return `보너스 메뉴 +${effectPercent(effect.chance)}`;
    if (effect.type === 'production_mult') return `${effect.tag || '해당'} 생산 x${Number(effect.value || 1).toFixed(2)}`;
    if (effect.type === 'failPctAdd') return `제작 실패율 ${Number(effect.value || 0) >= 0 ? '+' : ''}${effectPercent(effect.value)}`;
    if (effect.type === 'contestScoreMult') return `대회 점수 x${Number(effect.value || 1).toFixed(2)}`;
    if (effect.type === 'recipeShardBonus') return `일일 조각 +${Math.round(Number(effect.value || 0))}`;
    return '특수 효과';
  });
  return lines.length ? lines.join(' · ') : '효과 없음';
}

export function cosmeticRows(state) {
  const current = normalizeState(state);
  const unlocked = new Set(current.cosmeticsUnlocked || []);
  return COSMETICS.map((cosmetic) => {
    const price = cosmeticPrice(cosmetic);
    const owned = unlocked.has(cosmetic.id);
    const equipped = current.equippedCosmetics?.[cosmetic.slot] === cosmetic.id;
    return {
      ...cosmetic,
      slotLabel: COSMETIC_SLOT_LABELS[cosmetic.slot] || cosmetic.slot,
      price,
      owned,
      equipped,
      canBuy: !owned && Number(current.gold || 0) >= price.gold && Number(current.recipeShards || 0) >= price.recipeShards,
      canEquip: owned && !equipped,
      effectText: cosmeticEffectText(cosmetic),
    };
  }).sort((a, b) => (
    a.slot.localeCompare(b.slot)
      || Number(a.rarity || 1) - Number(b.rarity || 1)
      || a.name.localeCompare(b.name, 'ko-KR')
  ));
}

export function buyCosmeticAction(state, cosmeticId) {
  const current = normalizeState(state);
  const cosmetic = COSMETICS.find((item) => item.id === cosmeticId);
  if (!cosmetic) return addLog(current, '코스메틱 구매 실패. 존재하지 않는 항목입니다.');
  if (current.cosmeticsUnlocked.includes(cosmetic.id)) return addLog(current, `${cosmetic.name}은 이미 보유 중입니다.`);
  const price = cosmeticPrice(cosmetic);
  if (Number(current.gold || 0) < price.gold) return addLog(current, `${cosmetic.name} 구매 실패. ${price.gold}G가 필요합니다.`);
  if (Number(current.recipeShards || 0) < price.recipeShards) return addLog(current, `${cosmetic.name} 구매 실패. 레시피 조각 ${price.recipeShards}개가 필요합니다.`);
  return addLog({
    ...current,
    gold: Number(current.gold || 0) - price.gold,
    recipeShards: Number(current.recipeShards || 0) - price.recipeShards,
    cosmeticsUnlocked: [...current.cosmeticsUnlocked, cosmetic.id],
    counters: { ...current.counters, cosmeticsBought: Number(current.counters.cosmeticsBought || 0) + 1 },
  }, `${cosmetic.name}을 구매했습니다. ${COSMETIC_SLOT_LABELS[cosmetic.slot] || cosmetic.slot} 슬롯에서 장착할 수 있습니다.`);
}

export function equipCosmeticAction(state, cosmeticId) {
  const current = normalizeState(state);
  const cosmetic = COSMETICS.find((item) => item.id === cosmeticId);
  if (!cosmetic) return addLog(current, '코스메틱 장착 실패. 존재하지 않는 항목입니다.');
  if (!current.cosmeticsUnlocked.includes(cosmetic.id)) return addLog(current, `${cosmetic.name}을 먼저 구매해야 합니다.`);
  if (current.equippedCosmetics?.[cosmetic.slot] === cosmetic.id) return addLog(current, `${cosmetic.name}은 이미 장착 중입니다.`);
  const previous = COSMETICS.find((item) => item.id === current.equippedCosmetics?.[cosmetic.slot]);
  return addLog({
    ...current,
    equippedCosmetics: {
      ...current.equippedCosmetics,
      [cosmetic.slot]: cosmetic.id,
    },
  }, `${cosmetic.name}을 장착했습니다.${previous ? ` 기존 ${previous.name}을 교체했습니다.` : ''} 효과: ${cosmeticEffectText(cosmetic)}`);
}
