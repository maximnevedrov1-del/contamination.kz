/**
 * SaudaPulse — generic REST marketplace connector.
 *
 * Any trading platform with a token-authenticated JSON orders API can be connected by a
 * declarative descriptor (no code): base URL, auth header, orders path, date/paging params,
 * and a dotted-path field map. Kaspi keeps its own client (background/kaspi-api.js); this
 * module is the provider for every other platform and has the same shape as `K` that
 * shared/api-sync.js expects: { verifyToken, listOrders, toOrderItem, getEntries }.
 *
 * Read-only by design: no accept/assemble/cancel for custom platforms.
 * The token is sent only to the descriptor's own origin, never anywhere else.
 * Pure module (no chrome.*), so it runs in the worker, the phone app and Node tests.
 */
const DAY = 86400000;

/** Normalized order statuses shared with the rest of the app. */
export const STATUSES = ['new', 'accepted', 'packed', 'delivering', 'delivered', 'cancelled', 'returned', 'unknown'];

export class MarketError extends Error {
  constructor(code, status = 0, detail = '') {
    super(code);
    this.code = code;
    this.status = status;
    this.detail = detail;
  }
}

/** Read a value by dotted path ('data.orders', 'attributes.total'); '' = the value itself. */
export function pick(obj, path) {
  if (!path) return obj;
  return String(path)
    .split('.')
    .reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

/**
 * Validate and normalize a descriptor. Throws MarketError('marketConfig', 0, reason).
 * @returns {object} clean config (only known keys, trimmed)
 */
export function normalizeConfig(c = {}) {
  const bad = (why) => {
    throw new MarketError('marketConfig', 0, why);
  };
  const s = (v, d = '') => (v == null ? d : String(v).trim());
  let base;
  try {
    base = new URL(s(c.baseUrl));
  } catch {
    bad('baseUrl');
  }
  if (base.protocol !== 'https:') bad('https'); // https only (the release guard also forbids local test addresses in shipped code)
  if (base.username || base.password) bad('baseUrl');
  const name = s(c.name);
  if (!name) bad('name');
  const authHeader = s(c.authHeader, 'Authorization');
  if (!/^[A-Za-z0-9-]{1,60}$/.test(authHeader)) bad('authHeader');
  const ordersPath = s(c.ordersPath);
  if (!ordersPath.startsWith('/')) bad('ordersPath');
  const fields = { id: 'id', date: 'created_at', status: 'status', amount: 'total', city: '', ...(c.fields || {}) };
  for (const k of Object.keys(fields)) fields[k] = s(fields[k]);
  if (!fields.id) bad('fields.id');
  const statusMap = {};
  for (const [raw, norm] of Object.entries(c.statusMap || {})) {
    if (!STATUSES.includes(norm)) bad('statusMap');
    statusMap[String(raw)] = norm;
  }
  const pageSize = Math.min(Math.max(Number(c.pageSize) || 100, 1), 500);
  // order lines (products): inside the order JSON (`itemsPath`) or one GET per order (`entriesPath` with {id}; `itemsPath` then points into that response)
  const method = String(c.method || 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET'; // POST = a READ query with a JSON filter body (some platforms list orders that way)
  const bodyTemplate = c.bodyTemplate && typeof c.bodyTemplate === 'object' ? JSON.parse(JSON.stringify(c.bodyTemplate)) : null;
  if (method === 'POST' && !bodyTemplate) bad('bodyTemplate');
  const extraHeaders = {};
  for (const [k, v] of Object.entries(c.extraHeaders || {})) {
    if (!/^[A-Za-z0-9-]{1,60}$/.test(k) || /^(host|content-length|cookie|origin|referer)$/i.test(k)) bad('extraHeaders');
    extraHeaders[k] = String(v).slice(0, 200);
  }
  let oauth = null; // OAuth2 refresh_token grant: the seller pastes client id/secret + refresh token; access tokens are fetched here (any origin: the token server)
  if (c.oauth) {
    let tu;
    try {
      tu = new URL(s(c.oauth.tokenUrl));
    } catch {
      bad('oauth.tokenUrl');
    }
    if (tu.protocol !== 'https:' || tu.username || tu.password) bad('oauth.tokenUrl');
    oauth = {
      tokenUrl: tu.origin + tu.pathname,
      authStyle: c.oauth.authStyle === 'basic' ? 'basic' : 'body', // basic: client id/secret as HTTP Basic · body: in the form
      format: c.oauth.format === 'json' ? 'json' : 'form',
      scope: s(c.oauth.scope),
    };
  }
  const staticParams = {};
  for (const [k, v] of Object.entries(c.staticParams || {})) if (/^[A-Za-z0-9_.\[\]-]{1,60}$/.test(k)) staticParams[k] = String(v).slice(0, 100);
  const entriesPath = s(c.entriesPath);
  if (entriesPath && (!entriesPath.startsWith('/') || !entriesPath.includes('{id}'))) bad('entriesPath');
  const itemFields = { sku: 'sku', name: 'name', quantity: 'quantity', price: 'price', total: '', category: '', ...(c.itemFields || {}) };
  for (const k of Object.keys(itemFields)) itemFields[k] = s(itemFields[k]);
  return {
    name: name.slice(0, 40),
    baseUrl: base.origin + base.pathname.replace(/\/+$/, ''),
    authHeader,
    authPrefix: c.authPrefix == null ? 'Bearer ' : String(c.authPrefix),
    ordersPath,
    verifyPath: s(c.verifyPath) || ordersPath,
    listPath: s(c.listPath), // dotted path to the array in the response ('' = response is the array)
    fromParam: s(c.fromParam), // query params for the date window ('' = not sent)
    toParam: s(c.toParam),
    dateFormat: ['iso', 'ms', 'unix', 'date'].includes(c.dateFormat) ? c.dateFormat : 'iso',
    pageParam: s(c.pageParam),
    pageSizeParam: s(c.pageSizeParam),
    firstPage: Number(c.firstPage) === 1 ? 1 : 0,
    pageSize,
    fields,
    statusMap,
    orderUrl: s(c.orderUrl), // optional link template with {id}
    method,
    bodyTemplate,
    extraHeaders,
    pageMode: ['offset', 'link', 'token'].includes(c.pageMode) ? c.pageMode : 'page', // offset: page param = page × size · link: follow the response header Link rel="next" · token: the next-page token is read from `tokenPath` and sent in the page param
    tokenPath: s(c.tokenPath),
    tokenOnly: c.tokenOnly === true, // next page: send only the token (platforms that reject other params with it)
    oauth,
    dateAssumeUtc: c.dateAssumeUtc === true, // the platform sends times without a zone and they are UTC
    staticParams, // constant query parameters (e.g. status=any)
    authEncoding: c.authEncoding === 'base64' ? 'base64' : '', // base64: the token the seller pastes ("key:secret") is sent base64-encoded (HTTP Basic)
    itemsPath: s(c.itemsPath), // '.' = the order row itself is one line
    entriesPath,
    itemFields,
  };
}

/** OAuth credentials the seller pastes → the one string kept (encrypted) as the store's token. */
export function bundleToken({ clientId = '', clientSecret = '', refreshToken = '' }) {
  return JSON.stringify({ c: String(clientId).trim(), s: String(clientSecret).trim(), r: String(refreshToken).trim() });
}
/** Last 4 characters shown in the UI for a stored token (the refresh token of an OAuth bundle). */
export function tokenLabel(token) {
  try {
    const b = JSON.parse(token);
    if (b && typeof b === 'object' && 'r' in b) return String(b.r).slice(-4);
  } catch {
    /* plain token */
  }
  return String(token).slice(-4);
}

const fmtDate = (ms, f) => (f === 'ms' ? String(ms) : f === 'unix' ? String(Math.floor(ms / 1000)) : f === 'date' ? new Date(ms).toISOString().slice(0, 10) : new Date(ms).toISOString());
const b64 = (txt) => btoa(String.fromCharCode(...new TextEncoder().encode(txt)));

/**
 * @param {object} rawCfg descriptor (validated here)
 * @param {{ fetchImpl?: typeof fetch, timeoutMs?: number, readOnly?: boolean }} [env]
 */
export function createRestProvider(rawCfg, { fetchImpl, timeoutMs = 30000, onToken } = {}) {
  const cfg = normalizeConfig(rawCfg);
  const origin = new URL(cfg.baseUrl).origin;

  // ---- OAuth: the stored token is a bundle {c,s,r,a?,e?}; the access token (a) is refreshed when missing/expired and the new bundle is handed to `onToken` to be saved
  let live = null;
  let refreshing = null;
  async function accessToken(token) {
    if (!cfg.oauth) return token;
    let b = live;
    if (!b) {
      try {
        b = JSON.parse(token);
      } catch {
        b = null;
      }
      if (!b || typeof b !== 'object' || !b.r) throw new MarketError('oauthBundle');
    }
    if (b.a && b.e > Date.now() + 60000) return b.a;
    refreshing ??= (async () => {
      const f = { grant_type: 'refresh_token', refresh_token: b.r };
      if (cfg.oauth.scope) f.scope = cfg.oauth.scope;
      const headers = { Accept: 'application/json' };
      if (cfg.oauth.authStyle === 'basic') headers.Authorization = 'Basic ' + b64(`${b.c}:${b.s}`);
      else {
        if (b.c) f.client_id = b.c;
        if (b.s) f.client_secret = b.s;
      }
      let res;
      try {
        res = await (fetchImpl || fetch)(cfg.oauth.tokenUrl, {
          method: 'POST',
          headers: { ...headers, 'Content-Type': cfg.oauth.format === 'json' ? 'application/json' : 'application/x-www-form-urlencoded' },
          body: cfg.oauth.format === 'json' ? JSON.stringify(f) : new URLSearchParams(f).toString(),
          credentials: 'omit',
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (e) {
        throw new MarketError(e?.name === 'TimeoutError' ? 'apiTimeout' : 'apiNetwork', 0, e?.message);
      }
      if (res.status === 400 || res.status === 401 || res.status === 403) throw new MarketError('apiUnauthorized', res.status); // the refresh token or client credentials are wrong or revoked
      if (!res.ok) throw new MarketError('apiHttp', res.status);
      let j;
      try {
        j = await res.json();
      } catch {
        throw new MarketError('apiFormat', res.status);
      }
      if (!j?.access_token) throw new MarketError('apiFormat', res.status);
      const nb = { c: b.c, s: b.s, r: j.refresh_token || b.r, a: String(j.access_token), e: Date.now() + Math.max(60, Number(j.expires_in) || 3600) * 1000 };
      live = nb;
      try {
        await onToken?.(JSON.stringify(nb)); // rotating refresh tokens must be saved before they are lost
      } catch {
        /* the next sync refreshes again */
      }
      return nb;
    })().finally(() => (refreshing = null));
    return (await refreshing).a;
  }

  /** `body` (a JSON object) is sent only by the order/verify queries of platforms that list orders by POST; every other request is a plain GET. */
  async function request(token, path, params = {}, body = null, meta = null) {
    const url = new URL(path.startsWith('https://') ? path : cfg.baseUrl + path);
    if (url.origin !== origin) throw new MarketError('badUrl');
    for (const [k, v] of Object.entries(params)) if (k) url.searchParams.set(k, String(v));
    let res;
    try {
      res = await (fetchImpl || fetch)(url.href, {
        method: body ? 'POST' : 'GET', // read queries only: no write endpoint is ever called
        headers: { Accept: 'application/json', ...cfg.extraHeaders, [cfg.authHeader]: cfg.authPrefix + (cfg.authEncoding === 'base64' ? b64(token) : token), ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
        credentials: 'omit',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw new MarketError(e?.name === 'TimeoutError' ? 'apiTimeout' : 'apiNetwork', 0, e?.message);
    }
    if (res.status === 401 || res.status === 403) throw new MarketError('apiUnauthorized', res.status);
    if (res.status === 429) throw new MarketError('apiRateLimit', 429);
    if (!res.ok) throw new MarketError('apiHttp', res.status); // body not kept: may hold buyer data
    if (meta) meta.link = res.headers?.get?.('link') || '';
    try {
      return await res.json();
    } catch {
      throw new MarketError('apiFormat', res.status);
    }
  }
  const nextLink = (header) => {
    const m = String(header || '').split(',').map((x) => x.match(/<([^>]+)>\s*;\s*rel="?next"?/i)).find(Boolean);
    return m ? m[1] : '';
  };

  const rows = (body) => {
    const list = pick(body, cfg.listPath);
    if (!Array.isArray(list)) throw new MarketError('apiFormat');
    return list;
  };

  /** Order lines → the shape every consumer expects ({sku,name,quantity,price,total,category}); nothing else of the line is kept. */
  const lines = (list) => {
    if (!Array.isArray(list)) return [];
    const f = cfg.itemFields;
    const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
    return list.slice(0, 200).map((e) => {
      const quantity = num(pick(e, f.quantity)) ?? 1;
      const price = num(pick(e, f.price));
      const explicit = f.total ? num(pick(e, f.total)) : null;
      const total = explicit ?? (price != null ? Math.round(price * quantity * 100) / 100 : null);
      const sku = pick(e, f.sku);
      const name = pick(e, f.name);
      return {
        name: typeof name === 'string' ? name.slice(0, 200) : '',
        sku: sku == null ? '' : String(sku).slice(0, 80),
        quantity,
        price,
        total,
        category: f.category && typeof pick(e, f.category) === 'string' ? pick(e, f.category).slice(0, 80) : '',
      };
    });
  };

  const window = (days) => {
    const to = Date.now();
    return { from: fmtDate(to - days * DAY, cfg.dateFormat), to: fmtDate(to, cfg.dateFormat) };
  };
  /** Query parameters and (POST) JSON body of one page. `next` = the page token of the previous response (pageMode 'token'). */
  const query = (days, page, size, next = '') => {
    const w = window(days);
    const pageValue = cfg.pageMode === 'offset' ? page * size : cfg.firstPage + page;
    const common = { [cfg.pageSizeParam]: size };
    for (const [k, v] of Object.entries(cfg.staticParams)) common[k] = v.split('{from}').join(w.from).split('{to}').join(w.to);
    if (cfg.pageMode === 'token') {
      if (next) {
        if (cfg.tokenOnly && cfg.method !== 'POST') return { params: { [cfg.pageParam]: next }, body: null };
        common[cfg.pageParam] = next;
      }
    } else if (cfg.pageMode !== 'link' && cfg.method !== 'POST') common[cfg.pageParam] = pageValue;
    if (cfg.method === 'POST') {
      const fill = (v) => {
        if (typeof v === 'string') {
          const m = { '{from}': w.from, '{to}': w.to, '{page}': pageValue, '{offset}': page * size, '{size}': size };
          return v in m ? m[v] : v.replace(/\{(from|to)\}/g, (_, k) => w[k]);
        }
        if (Array.isArray(v)) return v.map(fill);
        if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)]));
        return v;
      };
      return { params: common, body: fill(cfg.bodyTemplate) };
    }
    return { params: { ...common, [cfg.fromParam]: w.from, [cfg.toParam]: w.to }, body: null };
  };

  return {
    config: cfg,
    async verifyToken(token) {
      const q = query(1, 0, 1);
      rows(await request(await accessToken(token), cfg.verifyPath, q.params, q.body));
      return true;
    },
    async listOrders(token0, days) {
      const token = await accessToken(token0);
      const all = [];
      let link = '';
      let next = '';
      for (let page = 0; page < 50; page++) {
        const meta = {};
        let body;
        if (cfg.pageMode === 'link' && page > 0) body = await request(token, link, {}, null, meta); // the Link URL already carries the cursor and the filters
        else {
          const q = query(days, page, cfg.pageSize, next);
          body = await request(token, cfg.ordersPath, q.params, q.body, meta);
        }
        const part = rows(body);
        all.push(...part);
        if (cfg.pageMode === 'link') {
          link = nextLink(meta.link);
          if (!link) break;
        } else if (cfg.pageMode === 'token') {
          next = String(pick(body, cfg.tokenPath) ?? '');
          if (!next) break;
        } else if ((!cfg.pageParam && cfg.method !== 'POST') || part.length < cfg.pageSize) break;
      }
      return all;
    },
    toOrderItem(o) {
      const f = cfg.fields;
      const rawStatus = String(pick(o, f.status) ?? '');
      const status = cfg.statusMap[rawStatus] || 'unknown';
      const id = String(pick(o, f.id));
      const d = pick(o, f.date);
      const t = typeof d === 'number' ? (d < 1e12 ? d * 1000 : d) : Date.parse(cfg.dateAssumeUtc && typeof d === 'string' && /T[\d:.]+$/.test(d) ? d + 'Z' : d);
      const embedded = cfg.itemsPath && !cfg.entriesPath ? lines(cfg.itemsPath === '.' ? [o] : pick(o, cfg.itemsPath)) : null;
      let amount = f.amount ? Number(pick(o, f.amount)) : NaN;
      if (!Number.isFinite(amount) && embedded?.length && embedded.every((e) => e.total != null)) amount = Math.round(embedded.reduce((a, e) => a + e.total, 0) * 100) / 100; // no order total: sum of the lines
      const city = f.city ? pick(o, f.city) : undefined;
      return {
        id,
        kind: status === 'returned' ? 'return' : status === 'cancelled' ? 'refusal' : 'order',
        date: Number.isFinite(t) ? new Date(t).toISOString() : null,
        status,
        statusRaw: rawStatus,
        amount: Number.isFinite(amount) ? amount : null,
        city: typeof city === 'string' ? city : undefined, // town only; buyer name/phone/address never copied
        paymentStatus: 'unknown',
        paymentRaw: '',
        url: cfg.orderUrl ? cfg.orderUrl.replace('{id}', encodeURIComponent(id)) : undefined,
        ...(embedded && embedded.length ? { entries: embedded } : {}),
        api: { id, code: id, marketplace: 'custom', ...(cfg.entriesPath ? { entriesUrl: cfg.entriesPath.replace('{id}', encodeURIComponent(id)) } : {}) },
      };
    },
    /** Order lines of one order (only when the descriptor has `entriesPath`); same origin, GET, same token. */
    async getEntries(token, order) {
      const link = order?.relationships?.entries?.links?.related;
      if (!link || !cfg.entriesPath) return [];
      const body = await request(await accessToken(token), String(link));
      return lines(pick(body, cfg.itemsPath));
    },
  };
}

/**
 * Self-check of what a platform returned (normalized items): so a seller without any tooling sees at once when a mapping is wrong.
 * Only counts and the raw status words — no buyer data.
 * @returns {{orders:number, unknown:string[], noDate:number, noAmount:number, noLines:number}}
 */
export function diagnoseItems(items = []) {
  const unknown = new Set();
  let noDate = 0;
  let noAmount = 0;
  let noLines = 0;
  for (const i of items) {
    if (i.status === 'unknown' && i.statusRaw) unknown.add(String(i.statusRaw).slice(0, 40));
    if (!i.date) noDate++;
    if (i.amount == null) noAmount++;
    if (i.kind !== 'refusal' && !(Array.isArray(i.entries) && i.entries.length) && !i.api?.entriesUrl) noLines++;
  }
  return { orders: items.length, unknown: [...unknown].slice(0, 8), noDate, noAmount, noLines };
}
