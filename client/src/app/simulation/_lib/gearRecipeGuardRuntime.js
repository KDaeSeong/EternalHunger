// Do not let compactIO silently drop invalid rows or turn zero into one.
export function getValidRecipeIngredients(item) {
  const id = String(item?._id || '');
  if (!id || id.startsWith('wpn_') || id.startsWith('eq_') || item?.lockedByAdmin === 'deleted') return null;
  const rows = item?.recipe?.ingredients;
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const totals = new Map();
  for (const row of rows) {
    const itemId = typeof row?.itemId === 'string' ? row.itemId : '';
    const rawQty = row?.qty === undefined ? 1 : row.qty;
    const qty = typeof rawQty === 'number' || (typeof rawQty === 'string' && rawQty.trim()) ? Number(rawQty) : NaN;
    const total = (totals.get(itemId) || 0) + qty;
    if (!itemId.trim() || itemId === id || !Number.isSafeInteger(qty) || qty <= 0 || !Number.isSafeInteger(total)) return null;
    totals.set(itemId, total);
  }
  return [...totals].map(([itemId, qty]) => ({ itemId, qty }));
}

// Only detached JSON catalogue rows owned and deep-frozen by a run are eligible.
// A shallow Object.freeze on an editor item does not make its recipe immutable.
const preparedTerms = new WeakMap();
const pendingTerms = Symbol('unread recipe');
const craftIndexes = new WeakMap();

export function registerPreparedRecipes(items) {
  for (const item of items) {
    if (item && typeof item === 'object' && Object.isFrozen(item)) preparedTerms.set(item, pendingTerms);
  }
}

// Only the private, sorted catalogue built for a prepared run is stable.
// Inventory quantities, tier and budget decisions are always read live.
export function indexPreparedCraftables(items) {
  if (!items.every(item => preparedTerms.has(item))) return items;
  const ingredients = new Map(), goals = new Map(), legacy = [];
  const add = (index, key, position) => {
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(position);
  };
  items.forEach((item, position) => {
    const terms = getCraftRecipeTerms(item);
    // Invalid strict recipes may still have a partial preview.
    if (!terms) { legacy.push(position); return; }
    for (const { itemId } of terms.ingredients) add(ingredients, itemId, position);
    const key = String(item.itemKey || item.externalId || '').trim();
    if (key) add(goals, key, position);
  });
  craftIndexes.set(items, { ingredients, goals, legacy });
  return Object.freeze(items);
}

export function craftCandidates(items, materialIds, goalKeys = []) {
  const index = craftIndexes.get(items);
  if (!index) return Array.isArray(items) ? items : [];
  const positions = new Set(index.legacy);
  for (const id of materialIds) {
    const matches = index.ingredients.get(id);
    if (matches) for (const position of matches) positions.add(position);
  }
  for (const key of goalKeys) {
    const matches = index.goals.get(key);
    if (matches) for (const position of matches) positions.add(position);
  }
  // Preserve catalogue order on score ties, even for repeated entries.
  return [...positions].sort((a, b) => a - b).map(position => items[position]);
}

export function getPreparedIngredients(item) {
  return preparedTerms.has(item) ? getCraftRecipeTerms(item)?.ingredients : undefined;
}

export function getCraftRecipeTerms(item) {
  const cached = preparedTerms.get(item);
  if (cached === undefined) return parseRecipeTerms(item);
  if (cached !== pendingTerms) return cached;
  const terms = parseRecipeTerms(item);
  if (terms) {
    for (const ingredient of terms.ingredients) Object.freeze(ingredient);
    Object.freeze(terms.ingredients);
    Object.freeze(terms);
  }
  preparedTerms.set(item, terms);
  return terms;
}

function parseRecipeTerms(item) {
  const ingredients = getValidRecipeIngredients(item);
  const numeric = (value) => typeof value === 'number' || (typeof value === 'string' && value.trim()) ? Number(value) : NaN;
  const resultQty = numeric(item?.recipe?.resultQty === undefined ? 1 : item.recipe.resultQty);
  const creditsCost = numeric(item?.recipe?.creditsCost === undefined ? 0 : item.recipe.creditsCost);
  if (!ingredients || !Number.isSafeInteger(resultQty) || resultQty <= 0
    || !Number.isSafeInteger(creditsCost) || creditsCost < 0) return null;
  return { ingredients, resultQty, creditsCost };
}

export function unavailableGearRecipe(actor, reason, text, itemId = '') {
  const key = `${reason}:${itemId}`;
  const repeated = actor?._gearRecipeNoticeKey === key;
  if (actor && typeof actor === 'object') actor._gearRecipeNoticeKey = key;
  return { changed: false, reason, pvpBonus: 0,
    logs: repeated ? [] : [`⚠️ [${actor?.name || '실험체'}] ${text} (재료·장비 보존)`] };
}
