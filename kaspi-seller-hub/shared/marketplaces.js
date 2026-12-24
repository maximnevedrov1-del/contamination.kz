/**
 * SaudaPulse — marketplace provider registry (the only seam between the sync and a platform).
 * A provider has the shape shared/api-sync.js expects: { listOrders, toOrderItem, getEntries }.
 * Kaspi = the built-in client K (background/kaspi-api.js); any other platform = a REST provider
 * built from the descriptor saved on the store (store.api.market).
 */
import { createRestProvider } from './rest-market.js';

export function providerFor(K, store, isCustom) {
  if (!isCustom && store?.api?.marketplace !== 'custom') return K;
  return createRestProvider(store.api.market);
}
