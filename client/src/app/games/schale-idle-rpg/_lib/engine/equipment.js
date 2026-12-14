import { SLOT_LABELS, RARITY_RANK } from '../schaleIdleData.js';
import {
  MAX_SALVAGE_QUEUE, normalizeState, getItem, createRng, computeRollsFromAffixes, rollAffixes,
  cloneEquipmentInstance, cloneEquipmentUidMap, normalizeEquipmentPresets, makeSalvageEntry,
  equipmentScore,
} from '../schaleIdleState.js';
import { slotLabel, addLog, bumpCounter, rarityRank } from './resources.js';

function salvageValue(equip) {
  const rank = rarityRank(equip.rarity);
  const enhance = Number(equip.enhance || 0);
  return {
    scrap: 8 + rank * 8 + enhance * 4,
    stone: rank >= RARITY_RANK.RARE ? 1 + Math.floor(enhance / 3) : Math.floor(enhance / 4),
    ticket: rank >= RARITY_RANK.EPIC && enhance >= 6 ? 1 : 0,
  };
}

function isHighRiskSalvageEntry(entry) {
  return rarityRank(entry?.rarity) >= RARITY_RANK.RARE
    || Number(entry?.enhance || 0) >= 3
    || Number(entry?.score || 0) >= 120;
}

function isProtectedSalvageEntry(entry) {
  return Boolean(entry?.equipped || entry?.locked || entry?.favorite);
}

export function salvageTargetRows(rows = [], candidateOnly = true) {
  return rows.filter((entry) => (
    !isProtectedSalvageEntry(entry)
    && (!candidateOnly || !isHighRiskSalvageEntry(entry))
  ));
}

export function salvageTotals(rows = []) {
  return rows.reduce((sum, entry) => {
    const value = salvageValue(entry);
    return {
      scrap: sum.scrap + value.scrap,
      stone: sum.stone + value.stone,
      ticket: sum.ticket + value.ticket,
    };
  }, { scrap: 0, stone: 0, ticket: 0 });
}

function salvageRewardText(totals) {
  return `고철 ${totals.scrap}${totals.stone ? `, 강화석 ${totals.stone}` : ''}${totals.ticket ? `, 리롤권 ${totals.ticket}` : ''}`;
}

export function normalizeSelectedSalvageUids(selectedUids = []) {
  if (!Array.isArray(selectedUids)) return new Set();
  return new Set(selectedUids.filter((uid) => typeof uid === 'string' && uid.trim()));
}

export function removeEquipmentUids(equipmentInventory, uidSet) {
  return Object.fromEntries(Object.entries(equipmentInventory || {})
    .filter(([uid]) => !uidSet.has(uid)));
}

export function queueSalvage(salvageQueue, equip, reason) {
  if (!equip) return salvageQueue;
  return [
    makeSalvageEntry(equip, reason),
    ...salvageQueue.filter((entry) => entry?.uid !== equip.uid),
  ].slice(0, MAX_SALVAGE_QUEUE);
}

export function syncSalvageQueueEquipment(salvageQueue, equip) {
  return salvageQueue.map((entry) => (
    entry?.uid === equip.uid
      ? { ...makeSalvageEntry(equip, entry.reason), createdAt: entry.createdAt }
      : entry
  ));
}

export function putEquipmentOrQueue(equipment, equipmentInventory, salvageQueue, equip, reason = '입수') {
  const oldUid = equipment[equip.slot];
  const old = oldUid ? equipmentInventory[oldUid] : null;
  const nextInventory = { ...equipmentInventory, [equip.uid]: equip };
  if (!old || equipmentScore(equip) >= equipmentScore(old)) {
    return {
      equipment: { ...equipment, [equip.slot]: equip.uid },
      equipmentInventory: nextInventory,
      salvageQueue: old ? queueSalvage(salvageQueue, old, '교체 장비') : salvageQueue,
      equipped: true,
    };
  }
  return {
    equipment,
    equipmentInventory: nextInventory,
    salvageQueue: queueSalvage(salvageQueue, equip, reason),
    equipped: false,
  };
}

export function makeEquipment(itemId, enhance = 0, rng = createRng(`${itemId}|${Date.now()}`)) {
  const def = getItem(itemId);
  const slot = def?.equip?.slot || 'WEAPON';
  const rarity = def?.rarity || 'COMMON';
  const uidSeed = Math.floor(rng() * 1000000000).toString(36);
  const affixes = rollAffixes(rng, rarity, slot);
  return {
    uid: `${itemId}-${Date.now().toString(36)}-${uidSeed}`,
    itemId,
    name: def?.name || itemId,
    rarity,
    slot,
    enhance,
    rolls: computeRollsFromAffixes(affixes),
    affixes,
    rerollCount: 0,
  };
}

export function getEquippedList(state) {
  const current = normalizeState(state);
  return Object.values(current.equipment)
    .map((uid) => current.equipmentInventory?.[uid])
    .filter(Boolean)
    .sort((a, b) => slotLabel(a.slot).localeCompare(slotLabel(b.slot), 'ko-KR'));
}

export function getEquipmentByUid(state, uid) {
  const current = normalizeState(state);
  return uid ? current.equipmentInventory?.[uid] || null : null;
}

export function getEquippedEquipment(state, slot) {
  const current = normalizeState(state);
  const uid = slot ? current.equipment?.[slot] : '';
  return uid ? current.equipmentInventory?.[uid] || null : null;
}

function makeEquipmentPresetId(state) {
  return `preset-${Date.now().toString(36)}-${Math.max(0, normalizeEquipmentPresets(state.equipmentPresets).length + 1)}`;
}

function presetAvailability(state, preset) {
  const currentUids = new Set(Object.keys(state.equipmentInventory || {}));
  const items = Object.values(preset.equipment || {}).filter((uid) => typeof uid === 'string');
  const available = items.filter((uid) => currentUids.has(uid)).length;
  return {
    equippedCount: items.length,
    availableCount: available,
    missingCount: Math.max(0, items.length - available),
  };
}

export function equipmentPresetRows(state) {
  const current = normalizeState(state);
  return normalizeEquipmentPresets(current.equipmentPresets).map((preset) => ({
    ...preset,
    ...presetAvailability(current, preset),
    active: preset.id === current.activePresetId,
  }));
}

export function saveEquipmentPresetAction(state, name = '') {
  const current = normalizeState(state);
  const equipment = cloneEquipmentUidMap(current.equipment);
  const equippedCount = Object.keys(equipment).length;
  if (!equippedCount) return addLog(current, '저장할 장착 장비가 없습니다.');
  const presetName = String(name || '').trim() || `프리셋 ${normalizeEquipmentPresets(current.equipmentPresets).length + 1}`;
  const preset = {
    id: makeEquipmentPresetId(current),
    name: presetName,
    equipment,
    createdAt: Date.now(),
  };
  const presets = [preset, ...normalizeEquipmentPresets(current.equipmentPresets)].slice(0, 12);
  return addLog({
    ...current,
    equipmentPresets: presets,
    activePresetId: preset.id,
    counters: bumpCounter(current.counters, 'PRESET', 1),
  }, `장비 프리셋 저장: ${preset.name} (${equippedCount}개 슬롯)`);
}

export function applyEquipmentPresetAction(state, presetId) {
  const current = normalizeState(state);
  const preset = normalizeEquipmentPresets(current.equipmentPresets).find((row) => row.id === presetId);
  if (!preset) return addLog(current, '장비 프리셋을 찾을 수 없습니다.');

  const usedUids = new Set();
  let missing = 0;
  let salvageQueue = current.salvageQueue || [];
  const equipment = {};

  Object.keys(SLOT_LABELS).forEach((slot) => {
    const uid = preset.equipment?.[slot];
    if (!uid) return;
    const savedEquip = current.equipmentInventory?.[uid];
    if (!savedEquip || savedEquip.slot !== slot) {
      missing += 1;
      return;
    }
    usedUids.add(uid);
    equipment[slot] = uid;
    salvageQueue = salvageQueue.filter((entry) => entry.uid !== uid);
  });

  Object.values(current.equipment || {}).forEach((uid) => {
    if (!uid || usedUids.has(uid)) return;
    const equip = current.equipmentInventory?.[uid];
    if (equip) salvageQueue = queueSalvage(salvageQueue, equip, '프리셋 교체 장비');
  });

  const equippedCount = Object.keys(equipment).length;
  return addLog({
    ...current,
    equipment,
    salvageQueue: salvageQueue.slice(0, MAX_SALVAGE_QUEUE),
    activePresetId: preset.id,
    counters: bumpCounter(current.counters, 'PRESET', 1),
  }, `장비 프리셋 적용: ${preset.name} (${equippedCount}개 장착${missing ? `, ${missing}개 누락` : ''})`);
}

export function deleteEquipmentPresetAction(state, presetId) {
  const current = normalizeState(state);
  const presets = normalizeEquipmentPresets(current.equipmentPresets);
  const target = presets.find((row) => row.id === presetId);
  if (!target) return addLog(current, '삭제할 장비 프리셋을 찾을 수 없습니다.');
  const nextPresets = presets.filter((row) => row.id !== presetId);
  return addLog({
    ...current,
    equipmentPresets: nextPresets,
    activePresetId: current.activePresetId === presetId ? '' : current.activePresetId,
  }, `장비 프리셋 삭제: ${target.name}`);
}

export function equipmentInventoryRows(state) {
  const current = normalizeState(state);
  const equippedSlotByUid = new Map(Object.entries(current.equipment || {})
    .filter(([, uid]) => Boolean(uid))
    .map(([slot, uid]) => [uid, slot]));
  const queuedByUid = new Map((current.salvageQueue || [])
    .filter((entry) => entry?.uid)
    .map((entry) => [entry.uid, entry]));
  return Object.values(current.equipmentInventory || {})
    .filter(Boolean)
    .map((equip) => {
      const equippedSlot = equippedSlotByUid.get(equip.uid) || '';
      const queued = queuedByUid.get(equip.uid);
      return {
        ...equip,
        score: equipmentScore(equip),
        equipped: Boolean(equippedSlot),
        equippedSlot,
        queued: Boolean(queued),
        queueReason: queued?.reason || '',
        protected: Boolean(equip.locked || equip.favorite || equippedSlot),
      };
    })
    .sort((a, b) => (
      Number(b.equipped) - Number(a.equipped)
      || Number(b.favorite) - Number(a.favorite)
      || Number(b.locked) - Number(a.locked)
      || Number(b.score) - Number(a.score)
      || Number(b.createdAt || 0) - Number(a.createdAt || 0)
    ));
}

export function equipmentInventorySummary(state) {
  const rows = equipmentInventoryRows(state);
  return {
    total: rows.length,
    equipped: rows.filter((row) => row.equipped).length,
    reserve: rows.filter((row) => !row.equipped).length,
    queued: rows.filter((row) => row.queued).length,
    locked: rows.filter((row) => row.locked).length,
    favorite: rows.filter((row) => row.favorite).length,
    protected: rows.filter((row) => row.protected).length,
  };
}

export function salvageRows(state) {
  const current = normalizeState(state);
  const candidateOnly = current.salvageSettings?.candidateOnly !== false;
  const equippedUids = new Set(Object.values(current.equipment || {}).filter(Boolean));
  const rows = current.salvageQueue.map((entry) => {
    const equip = current.equipmentInventory?.[entry.uid] || entry.equip || entry;
    const row = {
      ...entry,
      ...cloneEquipmentInstance(equip),
      reason: entry.reason,
      createdAt: entry.createdAt,
      score: equipmentScore(equip),
      equipped: equippedUids.has(entry.uid),
      locked: Boolean(equip?.locked),
      favorite: Boolean(equip?.favorite),
    };
    const value = salvageValue(row);
    return {
      ...row,
      highRisk: isHighRiskSalvageEntry(row),
      rewardText: `고철 ${value.scrap}${value.stone ? `, 강화석 ${value.stone}` : ''}${value.ticket ? `, 리롤권 ${value.ticket}` : ''}`,
    };
  });
  const targetUids = new Set(salvageTargetRows(rows, candidateOnly).map((entry) => entry.uid));
  return rows.map((entry) => ({ ...entry, executable: targetUids.has(entry.uid) }));
}

export function salvageSummary(state) {
  const current = normalizeState(state);
  const rows = salvageRows(current);
  const candidateOnly = current.salvageSettings?.candidateOnly !== false;
  const executableRows = rows.filter((entry) => entry.executable);
  const protectedRows = rows.filter((entry) => !entry.executable);
  const totals = salvageTotals(executableRows);
  const byRarity = rows.reduce((next, entry) => ({
    ...next,
    [entry.rarity]: Number(next[entry.rarity] || 0) + 1,
  }), {});
  const bySlot = rows.reduce((next, entry) => ({
    ...next,
    [entry.slot]: Number(next[entry.slot] || 0) + 1,
  }), {});
  const riskyRows = rows
    .filter((entry) => entry.highRisk)
    .sort((a, b) => Number(b.score || 0) - Number(a.score || 0));
  return {
    queued: executableRows.length,
    totalQueued: rows.length,
    executableCount: executableRows.length,
    protectedByCandidateOnly: protectedRows.length,
    protectedByLock: rows.filter((entry) => entry.locked).length,
    protectedByFavorite: rows.filter((entry) => entry.favorite).length,
    candidateOnly,
    protectedEquipped: getEquippedList(current).length,
    totals,
    totalRewardText: salvageRewardText(totals),
    highRiskCount: riskyRows.length,
    topRiskRows: riskyRows.slice(0, 3),
    byRarityText: Object.entries(byRarity).map(([rarity, count]) => `${rarity} ${count}`).join(' · ') || '없음',
    bySlotText: Object.entries(bySlot).map(([slot, count]) => `${slotLabel(slot)} ${count}`).join(' · ') || '없음',
  };
}

export function selectedSalvageSummary(state, selectedUids = []) {
  const current = normalizeState(state);
  const selectedUidSet = normalizeSelectedSalvageUids(selectedUids);
  const rows = salvageRows(current).filter((entry) => selectedUidSet.has(entry.uid));
  const executableRows = rows.filter((entry) => entry.executable);
  const protectedRows = rows.filter((entry) => !entry.executable);
  const totals = salvageTotals(executableRows);
  const riskyRows = rows
    .filter((entry) => entry.highRisk)
    .sort((a, b) => Number(b.score || 0) - Number(a.score || 0));
  return {
    selectedCount: rows.length,
    requestedCount: selectedUidSet.size,
    staleCount: Math.max(0, selectedUidSet.size - rows.length),
    executableCount: executableRows.length,
    protectedByCandidateOnly: protectedRows.length,
    candidateOnly: current.salvageSettings?.candidateOnly !== false,
    totals,
    totalRewardText: salvageRewardText(totals),
    highRiskCount: riskyRows.length,
    topRiskRows: riskyRows.slice(0, 3),
  };
}
