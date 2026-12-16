import { updateEffects } from '../../../utils/statusLogic';
import { isDimensionRiftDefeated } from '../../../utils/dimensionRiftDefeatLogic.js';
import {
  normalizeRuntimeEffect,
  normalizeRuntimeSurvivor,
  shouldLogRuntimeEffectExpiry,
  shouldLogRuntimeEffectTick,
} from './simulationEngine';

// The cycle owns the rows returned by the preceding clock step. Growth
// invalidates the whole set. A combat upsert replaces a row, while in-place
// rewards or relocations replace individual fields. Never retain input
// actors, editor rows, or earlier phases here.
export function createElapsedActorBoundary() {
  const prior = new Map();
  return {
    clear() { prior.clear(); },
    accept(rows) {
      prior.clear();
      for (const actor of rows) {
        const { inventory, equipped, stats, mastery, maxHp, zoneId, mapId, uniqueResource } = actor;
        prior.set(actor, { inventory, equipped, stats, mastery, maxHp, zoneId, mapId, uniqueResource });
      }
    },
    canTransfer(actor) {
      const row = prior.get(actor);
      return !!row && actor.inventory === row.inventory && actor.equipped === row.equipped
        && actor.stats === row.stats && actor.mastery === row.mastery && actor.maxHp === row.maxHp
        && actor.zoneId === row.zoneId && actor.mapId === row.mapId && actor.uniqueResource === row.uniqueResource;
    },
  };
}

export function applyActorPhaseStatusTick({
  actions = {},
  state = {},
} = {}) {
  const {
    actor,
    canReviveThisMatch,
    elapsedSec,
    phaseIdxNow,
    reviveCutoffIdx,
    startSec,
  } = state;
  const {
    addLog = () => {},
    emitDeathRunEventOnce = () => {},
    setDeathMetadata = () => {},
    emitRunEvent = () => {},
    atNow = () => null,
  } = actions;

  const beforeHp = Number(actor?.hp || 0);
  if (Number(elapsedSec) === 0) return { actor: normalizeRuntimeSurvivor(actor), died: false };
  // An empty effect list cannot tick or expire. Preserve updateEffects' HP
  // cap and six-decimal rounding by taking this path only for settled HP.
  if (Array.isArray(actor?.activeEffects) && !actor.activeEffects.length
    && beforeHp > 0 && beforeHp <= Number(actor.maxHp)
    && Math.round(beforeHp * 1e6) / 1e6 === beforeHp) {
    if (state.elapsedActors?.canTransfer(actor)) {
      // The clock writes cooldowns and detaches skill slots itself. Keep the
      // interval-start actor intact and canonicalize a cleared travel target.
      return { actor: { ...actor, activeEffects: [], cooldowns: { ...actor.cooldowns },
        aiTargetZoneId: String(actor.aiTargetZoneId || '') }, died: false };
    }
    return { actor: normalizeRuntimeSurvivor(actor), died: false };
  }
  const beforeEffects = Array.isArray(actor?.activeEffects)
    ? actor.activeEffects.map((effect) => normalizeRuntimeEffect(effect)).filter(Boolean)
    : [];
  const statusTick = updateEffects({ ...actor, activeEffects: beforeEffects }, { returnMeta: true, elapsedSec, startSec });
  const updated = normalizeRuntimeSurvivor(statusTick?.character || actor);
  const newlyDefeated = !isDimensionRiftDefeated(actor) && isDimensionRiftDefeated(updated);
  if (newlyDefeated) {
    const defeat = updated._dimensionRiftDefeat;
    const at = atNow();
    emitRunEvent('dimension_rift_defeat', { ...defeat, zoneId: String(updated.zoneId || '') },
      Number.isFinite(defeat.atSec) ? { ...(at || {}), sec: defeat.atSec } : at);
    addLog(`🌀 [${updated.name}] ${defeat.cause}로 차원의 틈 전투 불능 · 실제 HP 감소 ${Math.max(0, beforeHp - updated.hp)}`, 'highlight');
  }

  (Array.isArray(statusTick?.ticks) ? statusTick.ticks : []).forEach((tick) => {
    if (newlyDefeated) return; // Aggregate rates are not actual HP loss after the defeat cap.
    if (tick?.type !== 'heal' && !shouldLogRuntimeEffectTick(tick)) return;
    const amount = Math.max(0, Number(tick?.amount || 0));
    if (amount <= 0) return;
    const name = String(tick?.name || '효과');
    const secText = Number(tick?.seconds || 0) > 1 ? ` (${Math.max(1, Math.floor(Number(tick.seconds)))}초)` : '';
    if (tick?.type === 'damage') addLog(`⏱️ [${updated.name}] ${name}: HP -${amount}${secText}`, 'highlight');
    else if (tick?.type === 'heal') {
      addLog(`✨ [${updated.name}] ${name}: 체력 회복 HP +${amount}${secText}`, 'system');
      emitRunEvent('heal', { who: String(updated._id || ''), name, heal: amount,
        source: 'status', zoneId: String(updated.zoneId || '') }, atNow());
    }
  });

  (Array.isArray(statusTick?.expired) ? statusTick.expired : []).forEach((effect) => {
    if (!shouldLogRuntimeEffectExpiry(effect)) return;
    const name = String(effect?.name || '효과');
    addLog(`⌛ [${updated.name}] ${name} 종료`, 'system');
  });

  const afterHp = Number(updated.hp || 0);
  if (beforeHp > 0 && afterHp <= 0) {
    updated.hp = 0;
    const visibleDamageTick = (Array.isArray(statusTick?.ticks) ? statusTick.ticks : [])
      .find((tick) => Number(tick?.amount || 0) > 0 && shouldLogRuntimeEffectTick(tick));
    const cause = visibleDamageTick
      ? String(visibleDamageTick?.name || '상태 이상')
      : '지속 피해';
    setDeathMetadata(updated, 'status_effect', { causeName: cause });
    updated.deadAtPhaseIdx = phaseIdxNow;
    updated.reviveEligible = canReviveThisMatch && phaseIdxNow <= reviveCutoffIdx;
    emitDeathRunEventOnce(updated, { reason: 'status_effect', cause });
    addLog(`💀 [${updated.name}] ${cause}로 사망했습니다.`, 'death');
    return {
      actor: updated,
      died: true,
    };
  }

  return {
    actor: updated,
    died: false,
  };
}
