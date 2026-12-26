import { createMarketActionRuntime } from './marketActionRuntime';
import { useState } from 'react';
import { captureAuthSession, isCurrentAuthSession } from '../../../utils/api';

export function useSimulationMarketActions({
  actions = {},
  state = {},
} = {}) {
  const [owner] = useState(captureAuthSession);
  const getMarketActions = () => createMarketActionRuntime({ state, actions, canApply: () => isCurrentAuthSession(owner) });

  return {
    acceptTradeOffer: (offerId) => getMarketActions().acceptTradeOffer(offerId),
    cancelTradeOffer: (offerId) => getMarketActions().cancelTradeOffer(offerId),
    createTradeOffer: () => getMarketActions().createTradeOffer(),
    devGrantItemToSelected: () => getMarketActions().devGrantItemToSelected(),
    doCraft: (itemId) => getMarketActions().doCraft(itemId),
    doDroneBuy: (offerId) => getMarketActions().doDroneBuy(offerId),
    doKioskTransaction: (kioskId, catalogIndex) => (
      getMarketActions().doKioskTransaction(kioskId, catalogIndex)
    ),
    doPerkPurchase: (code) => getMarketActions().doPerkPurchase(code),
  };
}
