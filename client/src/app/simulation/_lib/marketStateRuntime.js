import { apiGet, getToken, updateStoredUser } from '../../../utils/api';
import { autoEquipBest, normalizeRuntimeSurvivor } from './simulationEngine';
import { getApiErrorMessage, loadMarketData, loadTradeData } from './simulationInitRuntime';
import { mergeServerCharacterIntoRuntimeSurvivor } from './runtimeParticipantRuntime';

export function applyUserEconomyProgressToState(patch = {}, actions = {}) {
  const {
    setCredits = () => {},
    setViewerLp = () => {},
    setViewerPerks = () => {},
    persistUser = true,
  } = actions;

  const hasCredits = Number.isFinite(Number(patch?.credits));
  const hasLp = Number.isFinite(Number(patch?.lp));
  const hasPerks = Array.isArray(patch?.perks);

  if (hasCredits) setCredits(Math.max(0, Number(patch.credits || 0)));
  if (hasLp) setViewerLp(Math.max(0, Number(patch.lp || 0)));
  if (hasPerks) setViewerPerks((patch.perks || []).map((x) => String(x || '')).filter(Boolean));

  if (persistUser) updateStoredUser((currentUser) => ({
    ...(currentUser || {}),
    ...(hasCredits ? { credits: Math.max(0, Number(patch.credits || 0)) } : {}),
    ...(hasLp ? { lp: Math.max(0, Number(patch.lp || 0)) } : {}),
    ...(hasPerks ? { perks: (patch.perks || []).map((x) => String(x || '')).filter(Boolean) } : {}),
  }));
}

export async function loadMarketIntoState(actions = {}) {
  const {
    setDroneOffers = () => {},
    setKiosks = () => {},
    setMarketMessage = () => {},
    setPublicItems = () => {},
    setPublicPerks = () => {},
  } = actions;

  try {
    setMarketMessage('');
    const result = await loadMarketData();
    if (actions.canApply && !actions.canApply()) return;
    if (!result.failedFields?.includes('publicItems')) setPublicItems(result.publicItems);
    if (!result.failedFields?.includes('kiosks')) setKiosks(result.kiosks);
    if (!result.failedFields?.includes('droneOffers')) setDroneOffers(result.droneOffers);
    if (!result.failedFields?.includes('publicPerks')) setPublicPerks(result.publicPerks);
    if (result.failedLabels.length) setMarketMessage(`${result.failedLabels.join(', ')} 로드 실패`);
  } catch (error) {
    setMarketMessage(getApiErrorMessage(error));
  }
}

export async function loadTradesIntoState(actions = {}) {
  const {
    setMarketMessage = () => {},
    setMyTradeOffers = () => {},
    setTradeOffers = () => {},
  } = actions;

  if (!getToken()) {
    setTradeOffers([]);
    setMyTradeOffers([]);
    setMarketMessage('로컬 게스트 모드에서는 사용자 거래를 사용하지 않습니다.');
    return { guestMode: true };
  }

  try {
    setMarketMessage('');
    const result = await loadTradeData();
    if (actions.canApply && !actions.canApply()) return;
    setTradeOffers(result.tradeOffers);
    setMyTradeOffers(result.myTradeOffers);
    if (result.failedLabels.length) setMarketMessage(`${result.failedLabels.join(', ')} 로드 실패`);
  } catch (error) {
    setMarketMessage(getApiErrorMessage(error));
  }
}

export function createMarketStateRuntime(context = {}) {
  const state = context.state || {};
  const actions = context.actions || {};

  const {
    itemMetaById,
    qtyMap,
  } = state;

  const {
    setCredits = () => {},
    setDroneOffers = () => {},
    setKiosks = () => {},
    setMarketMessage = () => {},
    setMarketTab = () => {},
    setMyTradeOffers = () => {},
    setPublicItems = () => {},
    setPublicPerks = () => {},
    setQtyMap = () => {},
    setShowAllMarketRows = () => {},
    setSurvivors = () => {},
    setTradeOffers = () => {},
    setViewerLp = () => {},
    setViewerPerks = () => {},
  } = actions;

  function selectMarketTab(nextTab) {
    setMarketTab(nextTab);
    setShowAllMarketRows(false);
  }

  function getQty(key, fallback = 1) {
    const v = Number(qtyMap?.[key]);
    if (!Number.isFinite(v) || v <= 0) return fallback;
    return Math.floor(v);
  }

  function setQty(key, v) {
    setQtyMap((prev) => ({ ...prev, [key]: v }));
  }

  function patchServerCharacterState(serverCharacter) {
    if (!serverCharacter?._id) return;
    setSurvivors((prev) => (Array.isArray(prev) ? prev : []).map((survivor) => (
      String(survivor?._id) === String(serverCharacter?._id)
        ? (() => {
          const merged = mergeServerCharacterIntoRuntimeSurvivor(survivor, serverCharacter);
          autoEquipBest(merged, itemMetaById);
          return normalizeRuntimeSurvivor(merged);
        })()
        : normalizeRuntimeSurvivor(survivor)
    )));
  }

  function applyUserEconomyProgress(patch = {}) {
    return applyUserEconomyProgressToState(patch, {
      setCredits,
      setViewerLp,
      setViewerPerks,
    });
  }

  async function syncMyState(canApply = actions.canApply) {
    if (canApply && !canApply()) return false;
    if (!getToken()) {
      setMarketMessage('로컬 게스트 모드는 서버 계정과 동기화하지 않습니다.');
      return false;
    }
    try {
      const [me, chars] = await Promise.all([
        apiGet('/user/me'),
        apiGet('/characters?view=simulation'),
      ]);
      if (canApply && !canApply()) return false;
      applyUserEconomyProgress({
        credits: me?.credits,
        lp: me?.lp,
        perks: Array.isArray(me?.perks) ? me.perks : undefined,
      });
      const list = Array.isArray(chars) ? chars : [];
      setSurvivors((prev) => (Array.isArray(prev) ? prev : []).map((survivor) => {
        const found = list.find((character) => String(character?._id) === String(survivor?._id));
        if (!found) return normalizeRuntimeSurvivor(survivor);
        const merged = mergeServerCharacterIntoRuntimeSurvivor(survivor, found);
        autoEquipBest(merged, itemMetaById);
        return normalizeRuntimeSurvivor(merged);
      }));
      return true;
    } catch (error) {
      console.error(error);
      return false;
    }
  }

  async function loadMarket(canApply = actions.canApply) {
    if (canApply && !canApply()) return false;
    return loadMarketIntoState({
      canApply,
      setDroneOffers,
      setKiosks,
      setMarketMessage,
      setPublicItems,
      setPublicPerks,
    });
  }

  async function loadTrades(canApply = actions.canApply) {
    if (canApply && !canApply()) return false;
    return loadTradesIntoState({
      canApply,
      setMarketMessage,
      setMyTradeOffers,
      setTradeOffers,
    });
  }

  return {
    applyUserEconomyProgress,
    getQty,
    loadMarket,
    loadTrades,
    patchServerCharacterState,
    selectMarketTab,
    setQty,
    syncMyState,
  };
}
