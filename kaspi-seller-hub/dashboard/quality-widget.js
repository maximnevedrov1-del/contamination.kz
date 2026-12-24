/**
 * SaudaPulse — Quality Index status strip (Quality Index Monitor + Chat Response Guard).
 * Reads one local snapshot from the worker (`ui:quality`, computed from cached orders and the chat list: no Kaspi request)
 * and re-reads when the worker says something changed. Text goes through text nodes; no chat text is ever shown or fetched.
 * Hidden when there is no enabled store. Any failure leaves the strip hidden.
 */
import { h, clear } from '../shared/utils.js';

const pct = (r) => (r == null ? '–' : `${Math.round(r * 1000) / 10}%`);

export function renderQuality(root, data, t) {
  clear(root);
  const stores = data?.quality?.stores || [];
  if (!data?.quality || !stores.length) { root.hidden = true; return; }
  root.hidden = false;
  const worst = [data.quality.total.worst, ...(data.chat?.length ? [data.chat.some((c) => c.level === 'overdue') ? 'breach' : 'warn'] : [])].sort((a, b) => ['breach', 'warn', 'ok', 'nodata', 'info'].indexOf(a) - ['breach', 'warn', 'ok', 'nodata', 'info'].indexOf(b))[0];
  root.dataset.level = worst;
  const metric = (m, q) => h('span', { class: 'qi__metric', dataset: { level: q.level, metric: m } },
    h('b', null, t(`quality.metric.${m}`)), ' ',
    q.level === 'nodata' ? t('quality.noData', { n: data.limits.minSample }) : [pct(q.rate), q.limit != null ? ` · ${t('quality.limit', { limit: q.limit * 100 })}` : ` · ${t('quality.info')}`, q.level === 'warn' ? ` · ${t('quality.left', { left: q.headroom })}` : '']);
  const row = (name, q) => h('div', { class: 'qi__row', dataset: { level: q.worst } }, h('span', { class: 'qi__name' }, name), ' ', metric('delay', q.delay), ' ', metric('returns', q.returns), ' ', metric('cancel', q.cancel));
  clear(root).append(
    h('div', { class: 'qi__head' }, h('b', null, t('quality.title')), ' ', h('span', { class: 'qi__chats', dataset: { level: data.chat?.length ? 'warn' : 'ok' } },
      data.chat?.length ? `${t('quality.chats', { limit: data.limits.chatMaxMin })}: ${data.chat.length}` : t('quality.chatsOk'))),
    row(stores.length > 1 ? t('quality.total') : stores[0].name, data.quality.total),
    ...(stores.length > 1 ? stores.map((s) => row(s.name, s)) : []),
    ...(data.chat || []).slice(0, 5).map((c) => h('div', { class: 'qi__chat', dataset: { level: c.level } }, t('quality.chatRow', { store: c.store, minutes: c.minutes }))),
    h('div', { class: 'qi__hint muted' }, t('quality.hint')),
  );
}

export function mountQualityWidget({ root, send, t, enabled = () => true }) {
  let busy = false;
  const refresh = async () => {
    if (!root || !enabled() || busy) return;
    busy = true;
    try {
      const r = await send('ui:quality');
      if (r?.ok) renderQuality(root, r, t); else root.hidden = true;
    } catch { root.hidden = true; } finally { busy = false; }
  };
  const onMsg = (msg) => { if (msg?.type === 'bg:qualityUpdated' || msg?.type === 'bg:stateChanged' || msg?.type === 'bg:chatUpdated') refresh(); };
  return { start() { refresh(); globalThis.chrome?.runtime?.onMessage?.addListener(onMsg); }, refresh };
}
