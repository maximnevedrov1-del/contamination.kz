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

const isLocal = (u) => u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');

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
  if (base.protocol !== 'https:' && !isLocal(base)) bad('https');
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
    dateFormat: ['iso', 'ms', 'unix'].includes(c.dateFormat) ? c.dateFormat : 'iso',
    pageParam: s(c.pageParam),
    pageSizeParam: s(c.pageSizeParam),
    firstPage: Number(c.firstPage) === 1 ? 1 : 0,
    pageSize,
    fields,
    statusMap,
    orderUrl: s(c.orderUrl), // optional link template with {id}
  };
}

const fmtDate = (ms, f) => (f === 'ms' ? String(ms) : f === 'unix' ? String(Math.floor(ms / 1000)) : new Date(ms).toISOString());

/**
 * @param {object} rawCfg descriptor (validated here)
 * @param {{ fetchImpl?: typeof fetch, timeoutMs?: number, readOnly?: boolean }} [env]
 */
export function createRestProvider(rawCfg, { fetchImpl, timeoutMs = 30000 } = {}) {
  const cfg = normalizeConfig(rawCfg);
  const origin = new URL(cfg.baseUrl).origin;

  async function request(token, path, params = {}) {
    const url = new URL(cfg.baseUrl + path);
    if (url.origin !== origin) throw new MarketError('badUrl');
    for (const [k, v] of Object.entries(params)) if (k) url.searchParams.set(k, String(v));
    let res;
    try {
      res = await (fetchImpl || fetch)(url.href, {
        method: 'GET', // read-only
        headers: { [cfg.authHeader]: cfg.authPrefix + token, Accept: 'application/json' },
        credentials: 'omit',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw new MarketError(e?.name === 'TimeoutError' ? 'apiTimeout' : 'apiNetwork', 0, e?.message);
    }
    if (res.status === 401 || res.status === 403) throw new MarketError('apiUnauthorized', res.status);
    if (res.status === 429) throw new MarketError('apiRateLimit', 429);
    if (!res.ok) throw new MarketError('apiHttp', res.status); // body not kept: may hold buyer data
    try {
      return await res.json();
    } catch {
      throw new MarketError('apiFormat', res.status);
    }
  }

  const rows = (body) => {
    const list = pick(body, cfg.listPath);
    if (!Array.isArray(list)) throw new MarketError('apiFormat');
    return list;
  };

  const window = (days) => {
    const to = Date.now();
    return { [cfg.fromParam]: fmtDate(to - days * DAY, cfg.dateFormat), [cfg.toParam]: fmtDate(to, cfg.dateFormat) };
  };

  return {
    config: cfg,
    async verifyToken(token) {
      rows(await request(token, cfg.verifyPath, { ...window(1), [cfg.pageSizeParam]: 1, [cfg.pageParam]: cfg.firstPage }));
      return true;
    },
    async listOrders(token, days) {
      const all = [];
      for (let page = 0; page < 50; page++) {
        const part = rows(await request(token, cfg.ordersPath, { ...window(days), [cfg.pageSizeParam]: cfg.pageSize, [cfg.pageParam]: cfg.firstPage + page }));
        all.push(...part);
        if (!cfg.pageParam || part.length < cfg.pageSize) break;
      }
      return all;
    },
    toOrderItem(o) {
      const f = cfg.fields;
      const rawStatus = String(pick(o, f.status) ?? '');
      const status = cfg.statusMap[rawStatus] || 'unknown';
      const id = String(pick(o, f.id));
      const d = pick(o, f.date);
      const t = typeof d === 'number' ? (d < 1e12 ? d * 1000 : d) : Date.parse(d);
      const amount = Number(pick(o, f.amount));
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
        api: { id, code: id, marketplace: 'custom' }, // no entriesUrl: contents are not fetched
      };
    },
    /** Order contents are not part of the generic connector. */
    async getEntries() {
      return [];
    },
  };
}
