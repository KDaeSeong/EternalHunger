import { getGrowthRecipeWork } from './growthPlanRuntime.js';
import { commitProcurementTransaction } from './procurementTransactionRuntime.js';
import { invQty } from './inventoryRules.js';
import { classifySpecialByName, isSpecialCoreKind } from './craftRuntime.js';
import { isPreparedRunCatalog } from './lateGrowthTargetRuntime.js';
import { isDefaultKioskItem } from '../../../utils/marketItemPolicy.js';
import { isAtOrAfterWorldTime } from './worldTime.js';
import { canUseKioskAtWorldTime, kioskLegendaryPrice } from './marketRuntime.js';
import { applyPerkDiscount, getActorPerkEffects } from './perkRuntime.js';
import { resolveKioskSpecialItems, resolveKioskExchangeInputs } from './aiKioskSpecialItemsRuntime.js';
import { pickKioskPrioritySpecialAction } from './aiKioskPriorityRuntime.js';
import { pickKioskSurplusBuyAction } from './aiKioskSurplusRuntime.js';

// Preview the same atomic receipt as settlement, then account for every
// remaining recipe step. Quotes never pay, reserve, consume or draw randomness.
export function createKioskRecipeOfferValidator({ actor, targetId = '', publicItems = [],
  ruleset, day = 1, requireComplete = false, validateWithoutRecipe = true, reserveAvailableCredits = false } = {}) {
  // A validator belongs to one synchronous quote decision, before actor changes.
  let beforeWork;
  const isBlocked = work => work.blocked && !(reserveAvailableCredits && work.blocked === 'insufficient_credits');
  return (offer, followingOffer = null) => {
    if (!ruleset || (!targetId && !validateWithoutRecipe)) return true;
    if (targetId) {
      beforeWork ??= getGrowthRecipeWork(actor, publicItems, targetId, { ruleset });
      // A surplus refund may release a slot that currently blocks crafting.
      // Capacity must recover in the settled preview below.
      if (isBlocked(beforeWork) && !(reserveAvailableCredits && beforeWork.blocked === 'inventory_full')) return false;
    }
    const preview = { ...actor, _procurementActionKey: undefined };
    const steps = followingOffer ? [offer, followingOffer] : [offer];
    for (const step of steps) {
      // These are separate future actions; only the preview's dedup key resets.
      preview._procurementActionKey = undefined;
      const receipt = commitProcurementTransaction({ actor: preview, offer: step, day, ruleset,
        actionType: step.kind === 'exchange' ? 'kioskExchange' : step.kind === 'sell' ? 'kioskSell' : 'kioskBuy' });
      if (!receipt.ok) return false;
    }
    if (!targetId) return true;
    const afterWork = getGrowthRecipeWork(preview, publicItems, targetId, { ruleset });
    const outstanding = new Map(beforeWork.missing.map(row => [row.itemId, row.need]));
    // Side trades preserve any funds already available for fees. Fundraising
    // and direct component/target purchases may improve an existing shortfall.
    const feesCovered = reserveAvailableCredits
      ? Math.max(0, afterWork.plannedCredits - preview.simCredits)
        <= Math.max(0, beforeWork.plannedCredits - Number(actor.simCredits || 0))
      : afterWork.plannedCredits <= preview.simCredits;
    // Only acquiring outstanding crafted work can replace its reserved inputs.
    // A raw component output must not excuse reversing a held recipe branch,
    // even when that extra crafting happens to have a zero-credit fee.
    const replacesRecipeWork = steps.some(step => step.kind !== 'sell'
      && (step.itemId === targetId || beforeWork.craftIds.includes(step.itemId)))
      && afterWork.plannedCredits <= beforeWork.plannedCredits
      && afterWork.craftIds.every(id => beforeWork.craftIds.includes(id))
      && Object.entries(afterWork.reservedQtyById).every(([id, qty]) =>
        qty <= (beforeWork.reservedQtyById[id] || 0));
    const keepsReservedStock = !reserveAvailableCredits || replacesRecipeWork
      || Object.entries(beforeWork.reservedQtyById).every(([id, qty]) =>
        invQty(preview.inventory, id) >= Math.min(qty, invQty(actor.inventory, id)));
    return !isBlocked(afterWork) && feesCovered && keepsReservedStock
      && afterWork.missing.every(row => row.need <= (outstanding.get(row.itemId) || 0))
      && (!requireComplete || (!afterWork.missing.length && !!afterWork.readyCraftId));
  };
}

// Only the run's detached, recursively frozen catalogue is stable. Editor
// arrays (even shallow-frozen ones) may be modified between quotes.
const preparedKioskRows = new WeakMap();

function defaultKioskRows(items) {
  const cached = preparedKioskRows.get(items);
  if (cached) return cached;
  const rows = [];
  for (const item of items) {
    if (!isDefaultKioskItem(item)) continue;
    const keys = [classifySpecialByName(item.name), ...(Array.isArray(item.tags) ? item.tags : []).map(tag => String(tag).toLowerCase())];
    rows.push({ item, vf: keys.includes('vf'), legendary: keys.some(isSpecialCoreKind) });
  }
  if (isPreparedRunCatalog(items)) preparedKioskRows.set(items, rows);
  return rows;
}

export function getAvailableDefaultKioskItems(publicItems = [], marketRules, day, phase) {
  const categories = marketRules?.kiosk?.categories || {};
  const available = [];
  for (const { item, vf, legendary } of defaultKioskRows(publicItems)) {
    if (vf ? categories.vf !== false && isAtOrAfterWorldTime(day, phase, 4, 'day')
      : !legendary || categories.legendary !== false) available.push(item);
  }
  return available;
}

export function quoteDefaultKioskGoalAction({ actor, craftGoal, publicItems = [], ruleset,
  marketRules = ruleset?.market, day, phase, upgradeNeed = null, shouldDeferVfForLegend, includeSurplus = false } = {}) {
  if (!canUseKioskAtWorldTime(day, phase)) return null;
  const mr = marketRules?.kiosk || {}, perk = getActorPerkEffects(actor);
  const discount = value => applyPerkDiscount(value, perk.kioskDiscountPct, perk.marketDiscountPct);
  const missingSpecialKeys = new Set((craftGoal?.missing || [])
    .map(row => String(row.special || classifySpecialByName(row.name) || '')).filter(Boolean));
  const availableItems = getAvailableDefaultKioskItems(publicItems, marketRules, day, phase);
  const specialItems = resolveKioskSpecialItems(availableItems, craftGoal?.missing);
  const exchangeInputs = missingSpecialKeys.size
    ? resolveKioskExchangeInputs(availableItems, actor?.inventory, specialItems) : null;
  const isOfferUsable = createKioskRecipeOfferValidator({ actor, targetId: String(craftGoal?.target?._id || ''),
    publicItems, ruleset, day });
  const priority = pickKioskPrioritySpecialAction({ missingSpecialKeys, specialItems, exchangeInputs,
    inv: actor?.inventory, simCredits: Number(actor?.simCredits || 0), up: upgradeNeed,
    curDay: day, curPhase: phase, allowVf: mr.categories?.vf !== false,
    allowLegendary: mr.categories?.legendary !== false,
    shouldDeferVfForLegend: shouldDeferVfForLegend ?? (Number(upgradeNeed?.goalTier || 0) >= 6
      && Math.max(0, Number(upgradeNeed?.minTier || 0)) < 5),
    kioskSpecialPrice: key => discount(key === 'vf' ? Number(mr.prices?.vf ?? 500)
      : kioskLegendaryPrice(key, mr.prices?.legendaryByKey)),
    isOfferUsable });
  if (priority !== undefined || !includeSurplus) return priority;
  return pickKioskSurplusBuyAction({ ...specialItems, spendSurplus: upgradeNeed?.spendSurplus,
    mr, simCredits: Number(actor?.simCredits || 0), inv: actor?.inventory, ruleset, up: upgradeNeed,
    curDay: day, curPhase: phase, allowVf: mr.categories?.vf !== false,
    allowLegendary: mr.categories?.legendary !== false, applyKioskCost: discount,
    tacIsLvMax: String(ruleset?.ai?.tacModuleUpgradeMode || 'level') === 'level'
      && Number(actor?.tacticalSkillLevel || 1) >= 2,
    quoteOnly: true, isOfferUsable });
}
