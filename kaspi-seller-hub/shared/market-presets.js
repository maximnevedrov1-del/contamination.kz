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

PRESETS.shopify = {
  label: 'Shopify',
  needs: [{ key: 'shop', placeholder: '{shop}', kind: 'shop' }],
  config: {
    name: 'Shopify',
    baseUrl: 'https://{shop}.myshopify.com',
    authHeader: 'X-Shopify-Access-Token',
    authPrefix: '',
    ordersPath: '/admin/api/2026-10/orders.json',
    listPath: 'orders',
    fromParam: 'created_at_min',
    pageSizeParam: 'limit',
    pageMode: 'link', // cursor pages by the Link response header
    pageSize: 250,
    // only what the app uses: no customer e-mail/phone/name is requested
    staticParams: { status: 'any', fields: 'id,name,created_at,cancelled_at,financial_status,total_price,shipping_address,line_items' },
    fields: { id: 'id', date: 'created_at', status: 'financial_status', amount: 'total_price', city: 'shipping_address.city' },
    statusMap: { pending: 'new', authorized: 'new', partially_paid: 'accepted', paid: 'accepted', partially_refunded: 'delivered', refunded: 'returned', voided: 'cancelled' },
    itemsPath: 'line_items',
    itemFields: { sku: 'sku', name: 'title', quantity: 'quantity', price: 'price' },
  },
};
PRESETS.woocommerce = {
  label: 'WooCommerce',
  needs: [{ key: 'site', placeholder: '{site}', kind: 'site' }],
  tokenHint: 'consumer_key:consumer_secret', // pasted as the token; sent as HTTP Basic over https
  config: {
    name: 'WooCommerce',
    baseUrl: '{site}',
    authHeader: 'Authorization',
    authPrefix: 'Basic ',
    authEncoding: 'base64',
    ordersPath: '/wp-json/wc/v3/orders',
    listPath: '',
    fromParam: 'after',
    toParam: 'before',
    pageParam: 'page',
    pageSizeParam: 'per_page',
    firstPage: 1,
    pageSize: 100,
    dateAssumeUtc: true,
    staticParams: { _fields: 'id,date_created_gmt,status,total,shipping,line_items' },
    fields: { id: 'id', date: 'date_created_gmt', status: 'status', amount: 'total', city: 'shipping.city' },
    statusMap: { pending: 'new', 'on-hold': 'new', processing: 'accepted', completed: 'delivered', cancelled: 'cancelled', refunded: 'returned', failed: 'cancelled' },
    itemsPath: 'line_items',
    itemFields: { sku: 'sku', name: 'name', quantity: 'quantity', price: 'price' },
  },
};
PRESETS.yandexmarket = {
  label: 'Yandex Market',
  needs: [{ key: 'campaignId', placeholder: '{campaignId}', kind: 'id' }],
  config: {
    name: 'Yandex Market',
    baseUrl: 'https://api.partner.market.yandex.ru',
    authHeader: 'Api-Key',
    authPrefix: '',
    method: 'POST',
    ordersPath: '/v2/campaigns/{campaignId}/stats/orders',
    listPath: 'result.orders',
    bodyTemplate: { dateFrom: '{from}', dateTo: '{to}' },
    dateFormat: 'date',
    pageMode: 'token',
    tokenPath: 'result.paging.nextPageToken',
    pageParam: 'page_token',
    pageSizeParam: 'limit',
    pageSize: 200,
    fields: { id: 'id', date: 'creationDate', status: 'status', amount: '', city: 'deliveryRegion.name' },
    statusMap: {
      UNPAID: 'new', RESERVED: 'new', PENDING: 'new', PROCESSING: 'accepted', DELIVERY: 'delivering', PICKUP: 'delivering', DELIVERED: 'delivered', PARTIALLY_DELIVERED: 'delivered',
      PARTIALLY_RETURNED: 'delivered', RETURNED: 'returned', CANCELLED_BEFORE_PROCESSING: 'cancelled', CANCELLED_IN_PROCESSING: 'cancelled', CANCELLED_IN_DELIVERY: 'cancelled', LOST: 'cancelled',
    },
    itemsPath: 'items',
    itemFields: { sku: 'shopSku', name: 'offerName', quantity: 'count', price: 'prices.0.costPerItem' },
  },
};

/** Normalise what the seller typed for a placeholder: shop → 'name', site → 'https://host', id → digits. */
function cleanNeed(kind, raw) {
  const v = String(raw || '').trim();
  if (kind === 'shop') return v.replace(/^https?:\/\//i, '').replace(/\.myshopify\.com.*$/i, '').replace(/[^A-Za-z0-9-]/g, '');
  if (kind === 'site') {
    try {
      const u = new URL(/^https?:\/\//i.test(v) ? v : 'https://' + v);
      return u.protocol === 'https:' ? u.origin : '';
    } catch {
      return '';
    }
  }
  if (kind === 'id') return v.replace(/[^0-9]/g, '');
  return v;
}

/** Descriptor of a preset + the seller's extra values ({clientId: '…'}) → config for createRestProvider. */
export function presetConfig(id, extra = {}) {
  const p = PRESETS[id];
  if (!p) return null;
  const extraHeaders = {};
  let json = JSON.stringify(p.config);
  for (const n of p.needs) {
    if (n.header) {
      if (extra[n.key]) extraHeaders[n.header] = String(extra[n.key]).trim();
    } else if (n.placeholder) json = json.split(n.placeholder).join(cleanNeed(n.kind, extra[n.key]).replace(/["\\]/g, ''));
  }
  return { ...JSON.parse(json), extraHeaders };
}
