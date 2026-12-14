import { RECIPES, SHOP_ITEMS } from '../baSrpgData.js';
import { normalizeState, createShopState, normalizeShopState } from '../baSrpgState.js';
import {
  getItem, itemName, addLog, addItem, hasItems, spendItems, shopRefreshCost, hasOwnedActiveFacility,
  adjustedShopPrice, innRestCost, craftCost, settlePropertyDay,
} from './progression.js';

export function restAction(state) {
  const current = normalizeState(state);
  const nextDay = Number(current.day || 1) + 1;
  const restCost = innRestCost(current);
  const settled = settlePropertyDay({ ...current, credit: Math.max(0, Number(current.credit || 0) - restCost) }, nextDay);
  const parts = [`여관에서 하루를 쉬었습니다. 학생 HP가 회복됐습니다. -${restCost} Cr`];
  if (settled.leaseIncome) parts.push(`임대 수익 +${settled.leaseIncome} Cr`);
  if (settled.rentPaid) parts.push(`임차 유지비 -${settled.rentPaid} Cr`);
  if (settled.expiredCount) parts.push(`임차 만료 ${settled.expiredCount}건`);
  if (settled.rentCanceled) parts.push(`유지비 부족으로 임차 종료 ${settled.rentCanceled}건`);
  return addLog({
    ...current,
    day: nextDay,
    battle: {
      ...current.battle,
      units: current.battle.units.map((unit) => ({
        ...unit,
        hp: unit.maxHp,
        ap: 2,
        acted: false,
        shield: null,
        statuses: [],
        modifiers: [],
        overwatch: null,
      })),
      enemies: current.battle.enemies.map((enemy) => ({ ...enemy, shield: null, statuses: [], modifiers: [], overwatch: null })),
      zones: [],
      phase: current.battle.phase === 'failed' ? 'player' : current.battle.phase,
    },
    credit: settled.credit,
    properties: settled.properties,
    shopState: createShopState(current.runId, nextDay),
  }, parts.join(' / '));
}

export function craftRecipeAction(state, recipeId) {
  const current = normalizeState(state);
  const recipe = RECIPES.find((item) => item.id === recipeId) || RECIPES[0];
  const costCredit = craftCost(current, recipe);
  if (Number(current.credit || 0) < costCredit) return addLog(current, '제작 비용이 부족합니다.');
  if (!hasItems(current.inventory, recipe.inputs)) return addLog(current, '제작 재료가 부족합니다.');
  let inventory = spendItems(current.inventory, recipe.inputs);
  let equipment = current.equipment;
  recipe.outputs.forEach((output) => {
    const item = getItem(output.itemId);
    if (item?.kind === 'equipment') {
      equipment = [...equipment, { uid: `${item.id}-${Date.now().toString(36)}`, itemId: item.id }];
    } else {
      inventory = addItem(inventory, output.itemId, output.qty);
    }
  });
  return addLog({
    ...current,
    credit: Number(current.credit || 0) - costCredit,
    inventory,
    equipment,
  }, `${recipe.name} 완료. -${costCredit} Cr`);
}

export function equipWeaponAction(state, uid) {
  const current = normalizeState(state);
  const inst = current.equipment.find((item) => item.uid === uid);
  const item = inst ? getItem(inst.itemId) : null;
  if (!item?.stats?.atk && !item?.stats?.acc) return addLog(current, '무기로 장착할 수 없는 장비입니다.');
  return addLog({ ...current, weaponUid: uid }, `장비 장착: ${item.name}`);
}

export function buyItemAction(state, itemId) {
  const current = normalizeState(state);
  const shop = shopRows(current);
  const line = shop.find((item) => item.itemId === itemId) || shop[0];
  const price = line.price;
  if (line.stock != null && Number(line.stock || 0) <= 0) return addLog(current, '상점 재고가 없습니다.');
  if (Number(current.credit || 0) < price) return addLog(current, '크레딧이 부족합니다.');
  const item = getItem(line.itemId);
  const nextShopState = {
    ...current.shopState,
    rows: current.shopState.rows.map((row) => (
      row.itemId === line.itemId && row.stock != null
        ? { ...row, stock: Math.max(0, Number(row.stock || 0) - 1) }
        : row
    )),
  };
  if (item?.kind === 'equipment') {
    return addLog({
      ...current,
      credit: Number(current.credit || 0) - price,
      shopState: nextShopState,
      equipment: [...current.equipment, { uid: `${item.id}-${Date.now().toString(36)}`, itemId: item.id }],
    }, `${item.name} 구매. -${price} Cr`);
  }
  return addLog({
    ...current,
    credit: Number(current.credit || 0) - price,
    shopState: nextShopState,
    inventory: addItem(current.inventory, line.itemId, 1),
  }, `${itemName(line.itemId)} 구매. -${price} Cr`);
}

export function refreshShopAction(state, useFree = false) {
  const current = normalizeState(state);
  const shopState = normalizeShopState(current.shopState, current.runId, current.day);
  const freeAvailable = hasOwnedActiveFacility(current, 'shop') && !shopState.freeRefreshUsed;
  const paidCost = shopRefreshCost(current);
  if (useFree && !freeAvailable) return addLog(current, '사용 가능한 무료 상점 갱신이 없습니다.');
  if (!useFree && Number(current.credit || 0) < paidCost) return addLog(current, '상점 갱신 크레딧이 부족합니다.');

  const nextPaidRefreshCount = useFree ? shopState.paidRefreshCount : shopState.paidRefreshCount + 1;
  const nextFreeRefreshUsed = useFree ? true : shopState.freeRefreshUsed;
  const nextShopState = createShopState(
    current.runId,
    current.day,
    shopState.refreshCount + 1,
    nextPaidRefreshCount,
    nextFreeRefreshUsed,
  );
  return addLog({
    ...current,
    credit: useFree ? current.credit : Number(current.credit || 0) - paidCost,
    shopState: nextShopState,
  }, useFree ? '상점을 무료로 갱신했습니다.' : `상점을 갱신했습니다. -${paidCost} Cr`);
}

export function inventoryRows(state) {
  const current = normalizeState(state);
  return Object.entries(current.inventory)
    .filter(([, qty]) => Number(qty || 0) > 0)
    .map(([itemId, qty]) => ({ itemId, name: itemName(itemId), qty, kind: getItem(itemId)?.kind || 'item' }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko-KR'));
}

export function equipmentRows(state) {
  const current = normalizeState(state);
  return current.equipment.map((entry) => {
    const item = getItem(entry.itemId);
    return {
      ...entry,
      name: item?.name || entry.itemId,
      stats: item?.stats || {},
      equipped: current.weaponUid === entry.uid,
    };
  });
}

export function shopRows(state) {
  const current = normalizeState(state);
  const shopState = normalizeShopState(current.shopState, current.runId, current.day);
  return SHOP_ITEMS.map((line) => {
    const generated = shopState.rows.find((row) => row.itemId === line.itemId) || { price: line.price, stock: line.stock ?? null };
    const pricedLine = { ...line, price: generated.price };
    return {
      ...line,
      item: getItem(line.itemId),
      name: itemName(line.itemId),
      price: adjustedShopPrice(current, pricedLine),
      dailyPrice: generated.price,
      basePrice: line.price,
      stock: generated.stock,
    };
  });
}

export function recipeRows(state) {
  const current = normalizeState(state);
  return RECIPES.map((recipe) => ({
    ...recipe,
    costCredit: craftCost(current, recipe),
    baseCostCredit: recipe.costCredit,
  }));
}
