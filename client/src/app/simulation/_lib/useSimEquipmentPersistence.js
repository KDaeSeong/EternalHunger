import { useRef, useState } from 'react';
import { apiPost, captureAuthSession, getToken, getUser, isCurrentAuthSession } from '../../../utils/api';
import {
  getSimEquipExternalId,
  isSimGeneratedEquipment,
} from './inventoryRules';

export function useSimEquipmentPersistence({ replayMode = false } = {}) {
  const savedIdsRef = useRef(new Set());
  const [owner] = useState(captureAuthSession);
  const busyRef = useRef(false);

  return async function persistSimEquipmentsFromChars(chars, reason = 'phase') {
    if (replayMode) return;
    if (busyRef.current) return;
    if (!getToken() || !isCurrentAuthSession(owner)) return;

    try {
      const arr = Array.isArray(chars) ? chars : [];
      const picked = [];
      const seen = new Set();

      for (const c of arr) {
        const inv = Array.isArray(c?.inventory) ? c.inventory : [];
        for (const it of inv) {
          if (!isSimGeneratedEquipment(it)) continue;
          const extId = getSimEquipExternalId(it);
          if (!extId) continue;
          if (savedIdsRef.current.has(extId)) continue;
          if (seen.has(extId)) continue;
          seen.add(extId);
          picked.push(it);
        }
      }

      if (!picked.length) return;

      busyRef.current = true;
      const res = await apiPost('/items/ingest-sim-equipments', {
        expectedUserId: getUser()?.id || getUser()?._id,
        items: picked,
        reason,
      }).catch(() => null);

      if (isCurrentAuthSession(owner) && res && (res.message === 'ok' || Number(res.savedCount || 0) > 0)) {
        for (const it of picked) {
          const extId = getSimEquipExternalId(it);
          if (extId) savedIdsRef.current.add(extId);
        }
      }
    } finally {
      busyRef.current = false;
    }
  };
}
