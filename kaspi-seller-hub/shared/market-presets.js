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

// ---- OAuth platforms: the seller pastes client id + client secret + REFRESH token (an app registered with the platform); access tokens are fetched and renewed here.
// Written from the platforms' public documentation / search snippets, NOT exercised with real accounts (FND-141).
PRESETS.mercadolibre = {
  label: 'Mercado Libre',
  oauth: true,
  needs: [{ key: 'sellerId', placeholder: '{sellerId}', kind: 'id' }],
  config: {
    name: 'Mercado Libre',
    baseUrl: 'https://api.mercadolibre.com',
    authHeader: 'Authorization',
    authPrefix: 'Bearer ',
    oauth: { tokenUrl: 'https://api.mercadolibre.com/oauth/token', authStyle: 'body', format: 'form' },
    ordersPath: '/orders/search',
    listPath: 'results',
    fromParam: 'order.date_created.from',
    toParam: 'order.date_created.to',
    pageMode: 'offset',
    pageParam: 'offset',
    pageSizeParam: 'limit',
    pageSize: 50,
    staticParams: { seller: '{sellerId}', sort: 'date_desc' },
    fields: { id: 'id', date: 'date_created', status: 'status', amount: 'total_amount', city: '' },
    statusMap: { confirmed: 'new', payment_required: 'new', payment_in_process: 'new', partially_paid: 'new', paid: 'accepted', cancelled: 'cancelled', invalid: 'cancelled' },
    itemsPath: 'order_items',
    itemFields: { sku: 'item.seller_sku', name: 'item.title', quantity: 'quantity', price: 'unit_price' },
  },
};
PRESETS.ebay = {
  label: 'eBay',
  oauth: true,
  needs: [],
  config: {
    name: 'eBay',
    baseUrl: 'https://api.ebay.com',
    authHeader: 'Authorization',
    authPrefix: 'Bearer ',
    oauth: { tokenUrl: 'https://api.ebay.com/identity/v1/oauth2/token', authStyle: 'basic', format: 'form', scope: 'https://api.ebay.com/oauth/api_scope/sell.fulfillment.readonly' },
    ordersPath: '/sell/fulfillment/v1/order',
    listPath: 'orders',
    pageMode: 'offset',
    pageParam: 'offset',
    pageSizeParam: 'limit',
    pageSize: 100,
    staticParams: { filter: 'creationdate:[{from}..{to}]' },
    fields: { id: 'orderId', date: 'creationDate', status: 'orderFulfillmentStatus', amount: 'pricingSummary.total.value', city: 'fulfillmentStartInstructions.0.shippingStep.shipTo.contactAddress.city' },
    statusMap: { NOT_STARTED: 'new', IN_PROGRESS: 'accepted', FULFILLED: 'delivered' },
    itemsPath: 'lineItems',
    itemFields: { sku: 'sku', name: 'title', quantity: 'quantity', price: 'lineItemCost.value' },
  },
};
PRESETS.allegro = {
  label: 'Allegro',
  oauth: true,
  needs: [],
  config: {
    name: 'Allegro',
    baseUrl: 'https://api.allegro.pl',
    authHeader: 'Authorization',
    authPrefix: 'Bearer ',
    oauth: { tokenUrl: 'https://allegro.pl/auth/oauth/token', authStyle: 'basic', format: 'form' },
    extraHeaders: { Accept: 'application/vnd.allegro.public.v1+json' },
    ordersPath: '/order/checkout-forms',
    listPath: 'checkoutForms',
    fromParam: 'updatedAt.gte',
    pageMode: 'offset',
    pageParam: 'offset',
    pageSizeParam: 'limit',
    pageSize: 100,
    fields: { id: 'id', date: 'updatedAt', status: 'status', amount: 'summary.totalToPay.amount', city: 'delivery.address.city' },
    statusMap: { BOUGHT: 'new', FILLED_IN: 'new', READY_FOR_PROCESSING: 'accepted', CANCELLED: 'cancelled' },
    itemsPath: 'lineItems',
    itemFields: { sku: 'offer.id', name: 'offer.name', quantity: 'quantity', price: 'price.amount' },
  },
};
PRESETS.amazon = {
  label: 'Amazon (SP-API)',
  oauth: true,
  needs: [
    { key: 'region', placeholder: '{region}', kind: 'region' },
    { key: 'marketplaceIds', placeholder: '{marketplaceIds}', kind: 'ids' },
  ],
  config: {
    name: 'Amazon',
    baseUrl: 'https://sellingpartnerapi-{region}.amazon.com',
    authHeader: 'x-amz-access-token',
    authPrefix: '',
    oauth: { tokenUrl: 'https://api.amazon.com/auth/o2/token', authStyle: 'body', format: 'form' },
    ordersPath: '/orders/v0/orders',
    listPath: 'payload.Orders',
    fromParam: 'CreatedAfter',
    pageMode: 'token',
    tokenPath: 'payload.NextToken',
    tokenOnly: true,
    pageParam: 'NextToken',
    pageSizeParam: 'MaxResultsPerPage',
    pageSize: 100,
    staticParams: { MarketplaceIds: '{marketplaceIds}' },
    fields: { id: 'AmazonOrderId', date: 'PurchaseDate', status: 'OrderStatus', amount: 'OrderTotal.Amount', city: 'ShippingAddress.City' },
    statusMap: { Pending: 'new', PendingAvailability: 'new', Unshipped: 'accepted', PartiallyShipped: 'packed', Shipped: 'delivering', Canceled: 'cancelled', Unfulfillable: 'cancelled' },
    entriesPath: '/orders/v0/orders/{id}/orderItems', // order lines: one GET per order
    itemsPath: 'payload.OrderItems',
    itemFields: { sku: 'SellerSKU', name: 'Title', quantity: 'QuantityOrdered', price: '', total: 'ItemPrice.Amount' },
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
  if (kind === 'region') return ['na', 'eu', 'fe'].includes(v.toLowerCase()) ? v.toLowerCase() : '';
  if (kind === 'ids') return v.toUpperCase().replace(/[^A-Z0-9,]/g, '');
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
