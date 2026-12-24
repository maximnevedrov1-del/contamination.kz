/**
 * Ready descriptors for popular platforms (shared/rest-market.js). The seller only picks the platform and pastes the token
 * (+ the extra id some platforms need). Read-only: orders (and their lines) are read, nothing is ever written.
 *
 * UNVERIFIED against the live platforms (written from their public API documentation, not exercised with a real account):
 * the seller can edit every field after choosing a preset by switching to "Other marketplace". Not possible with a plain token
 * header: platforms that need request signing (e.g. Amazon SP-API: AWS SigV4 + LWA).
 */
export const PRESETS = {
  ozon: {
    label: 'Ozon',
    needs: [{ key: 'clientId', header: 'Client-Id' }],
    config: {
      name: 'Ozon',
      baseUrl: 'https://api-seller.ozon.ru',
      authHeader: 'Api-Key',
      authPrefix: '',
      method: 'POST',
      ordersPath: '/v3/posting/fbs/list',
      listPath: 'result.postings',
      bodyTemplate: { dir: 'ASC', filter: { since: '{from}', to: '{to}' }, limit: '{size}', offset: '{offset}', with: { financial_data: false } },
      pageMode: 'offset',
      pageSize: 100,
      fields: { id: 'posting_number', date: 'in_process_at', status: 'status', amount: '', city: 'analytics_data.city' },
      statusMap: {
        awaiting_registration: 'new', acceptance_in_progress: 'new', awaiting_approve: 'new', awaiting_packaging: 'accepted',
        awaiting_deliver: 'packed', arbitration: 'delivering', client_arbitration: 'delivering', delivering: 'delivering', driver_pickup: 'delivering',
        delivered: 'delivered', cancelled: 'cancelled', not_accepted: 'cancelled',
      },
      itemsPath: 'products',
      itemFields: { sku: 'offer_id', name: 'name', quantity: 'quantity', price: 'price' },
    },
  },
  wildberries: {
    label: 'Wildberries',
    needs: [],
    config: {
      name: 'Wildberries',
      baseUrl: 'https://statistics-api.wildberries.ru',
      authHeader: 'Authorization',
      authPrefix: '',
      ordersPath: '/api/v1/supplier/orders',
      listPath: '',
      fromParam: 'dateFrom',
      fields: { id: 'srid', date: 'date', status: 'isCancel', amount: 'priceWithDisc', city: 'regionName' },
      statusMap: { false: 'new', true: 'cancelled' },
      itemsPath: '.', // one row = one item
      itemFields: { sku: 'supplierArticle', name: 'subject', quantity: '', price: 'priceWithDisc' },
    },
  },
};

/** Descriptor of a preset + the seller's extra values ({clientId: '…'}) → config for createRestProvider. */
export function presetConfig(id, extra = {}) {
  const p = PRESETS[id];
  if (!p) return null;
  const extraHeaders = {};
  for (const n of p.needs) if (extra[n.key]) extraHeaders[n.header] = String(extra[n.key]).trim();
  return { ...p.config, extraHeaders };
}
