/**
 * SaudaPulse — voluntary support (Stage 08): the permanent button (lower left), the support dialog, and the occasional, polite
 * reminder. Rules and persistence live in shared/support.js; this file is the DOM and the clock.
 *
 *  - Everything is optional and gates nothing; a failure anywhere here ends in "no button action / no prompt", never in a broken page.
 *  - The dialog shows the merchant QR on a desktop and a direct link on a phone/tablet, only when the server says payments are enabled.
 *  - It NEVER shows "paid" on its own: a contribution appears only after the server reports one it verified (get_support_state).
 *  - Text is plain and calm: no countdowns, no urgency, no guilt, no pre-ticked recurring payment; "close" and "remind me later"
 *    are as prominent as "how to support".
 */
import { h } from '../shared/utils.js';
import { createSupportStore, evaluatePrompt, normalizeSupport, noteFirstSeen, noteVerifiedContribution, recordShown, dismiss, remindLater, setOptOut, emptyState } from '../shared/support.js';

export const CHECK_MS = 15000;          // how often the conditions are re-evaluated
export const REFRESH_MS = 10 * 60000;   // how often the server state is re-read
const QR_SRC = '../icons/support-kaspi-qr.png';

/**
 * @param {object} o
 * @param {(type:string, payload?:object)=>Promise<any>} o.send
 * @param {(key:string, vars?:object)=>string} o.t
 * @param {()=>string} o.getRoute            current dashboard route
 * @param {()=>boolean} o.isBusy             a critical workflow / dialog / typing / sync is in progress
 * @param {()=>boolean} [o.enabled]          false in packer / locked-warehouse mode
 * @param {()=>number} [o.now]
 * @param {()=>boolean} [o.isMobile]
 * @param {object} [o.store]                 persistence (tests)
 * @param {(ms:number)=>string} [o.formatDate]
 */
export function mountDonate({ send, t, getRoute, isBusy, enabled = () => true, now = () => Date.now(), isMobile, store, formatDate, checkMs = CHECK_MS }) {
  const area = store || createSupportStore();
  const mobile = isMobile || (() => (typeof matchMedia === 'function' ? matchMedia('(max-width: 760px), (pointer: coarse)').matches : false));
  const fmt = formatDate || ((ms) => new Date(ms).toLocaleDateString());
  const btn = document.getElementById('supportBtn');
  let cfg = { enabled: false, payUrl: null, merchant: '', lastContributionAt: 0, userId: null, loginAt: null, adFree: false };
  let supEnt = null;            // ui:supporterGet entitlements (the Stage 04 answer)
  let state = emptyState();
  let loadedAt = 0;
  let loading = null;
  let dlg = null;
  let prompt = null;            // the reminder card, when shown
  let dlgFromPrompt = false;
  let timer = null;

  const adFree = () => cfg.adFree === true || supEnt?.adFree === true || supEnt?.showAds === false;
  const user = () => cfg.userId;

  async function persist(fn) { if (!user()) return state; state = await area.update(user(), fn); return state; }

  /** Server state + this account's preferences. Never rejects. */
  function load(force = false) {
    if (loading) return force ? loading.then(() => load(true)) : loading;
    loading = (async () => {
      try {
        const [c, e] = await Promise.all([
          send('ui:supportGet', force ? { force: true } : {}).catch(() => null),
          send('ui:supporterGet', {}).catch(() => null),
        ]);
        const prevUser = cfg.userId;
        if (c && c.ok !== false) cfg = { ...cfg, ...c, enabled: c.enabled === true && !!c.payUrl };
        else cfg = { ...cfg, enabled: false };
        if (!c?.userId) cfg = { ...cfg, userId: null, loginAt: null, enabled: false, payUrl: null };   // signed out: no link, no prompt
        if (prevUser !== cfg.userId) { state = emptyState(); removePrompt(); }   // another account: nothing carries over
        supEnt = e && e.ok ? e.entitlements : supEnt;
        loadedAt = now();
        if (user()) {
          state = await area.update(user(), (s) => noteVerifiedContribution(noteFirstSeen(s, now()), cfg.lastContributionAt, now()));
        }
      } catch { /* support must never break the page */ }
    })().finally(() => { loading = null; });
    return loading;
  }

  /* ---------- the dialog ---------- */
  function closeDialog() {
    if (dlg?.open) dlg.close();
  }
  function renderDialog() {
    const desktop = !mobile();
    const verifiedAt = cfg.lastContributionAt;
    const body = [
      h('h2', { class: 'dialog__title', id: 'donateTitle' }, t('donate.title')),
      h('p', { class: 'dialog__text' }, t('donate.why1')),
      h('p', { class: 'dialog__text', style: { marginTop: '8px' } }, t('donate.why2')),
    ];
    if (cfg.enabled && cfg.payUrl) {
      body.push(h('div', { class: 'donate__pay', dataset: { donate: desktop ? 'qr' : 'link' } },
        h('h3', { class: 'donate__sub' }, t('donate.scanTitle')),
        desktop
          ? h('div', { class: 'donate__qrbox' },
              h('img', { class: 'donate__qr', src: QR_SRC, alt: t('donate.qrAlt'), width: 220, height: 220 }),
              h('p', { class: 'muted donate__note' }, t('donate.scanNote')))
          : h('div', null,
              h('a', { class: 'btn btn--primary donate__link', href: cfg.payUrl, target: '_blank', rel: 'noopener noreferrer', referrerpolicy: 'no-referrer' }, t('donate.openKaspi')),
              h('p', { class: 'muted donate__note' }, t('donate.mobileNote'))),
        cfg.merchant ? h('p', { class: 'muted donate__note' }, t('donate.merchant', { name: cfg.merchant })) : null,
        h('p', { class: 'muted donate__note' }, t('donate.amountNote')),
        h('p', { class: 'muted donate__note' }, t('donate.verifyNote'))));
    } else {
      body.push(h('p', { class: 'muted', dataset: { donate: 'unavailable' }, style: { marginTop: '12px' } }, t('donate.unavailable')));
    }
    if (verifiedAt) body.push(h('p', { class: 'donate__thanks', role: 'status', dataset: { donate: 'verified' } }, t('donate.verified', { date: fmt(verifiedAt) })));
    const box = h('input', { type: 'checkbox', id: 'donateOptOut', checked: state.optOut, disabled: !user(), dataset: { donate: 'optout' } });
    box.addEventListener('change', () => { void persist((s) => setOptOut(s, box.checked)); if (box.checked) removePrompt(); });
    body.push(h('div', { class: 'donate__opt' },
      h('label', { for: 'donateOptOut' }, box, ' ', t('donate.optOut')),
      h('p', { class: 'muted donate__note' }, t('donate.optOutHint'))));
    body.push(h('div', { class: 'dialog__actions' }, h('button', { type: 'button', class: 'btn', autofocus: true, dataset: { donate: 'close' }, onclick: closeDialog }, t('donate.close'))));
    return h('form', { method: 'dialog' }, ...body);
  }
  function openDialog(fromPrompt = false) {
    try {
      if (!dlg) {
        dlg = h('dialog', { id: 'donateDialog', class: 'dialog dialog--donate', 'aria-labelledby': 'donateTitle' });
        document.body.append(dlg);
        dlg.addEventListener('close', () => {
          // closing a dialog that an automatic reminder opened counts as dismissing that reminder
          if (dlgFromPrompt) { dlgFromPrompt = false; void persist((s) => dismiss(s, now())); }
        });
      }
      dlgFromPrompt = fromPrompt;
      dlg.replaceChildren(renderDialog());
      if (!dlg.open) dlg.showModal();
      void load(true).then(() => { if (dlg.open) dlg.replaceChildren(renderDialog()); });   // the owner's kill switch is honoured when the dialog opens   // fresh state while it is open
    } catch { /* ignore */ }
  }

  /* ---------- the reminder card (never modal, never blocks anything) ---------- */
  function removePrompt() { prompt?.remove(); prompt = null; }
  function showPrompt() {
    removePrompt();
    prompt = h('aside', { class: 'donate-prompt', role: 'region', 'aria-label': t('donate.promptRegion'), dataset: { donate: 'prompt' } },
      h('p', { class: 'donate-prompt__title' }, t('donate.promptTitle')),
      h('p', { class: 'donate-prompt__body' }, t('donate.promptBody')),
      h('div', { class: 'donate-prompt__actions' },
        h('button', { type: 'button', class: 'btn btn--sm', dataset: { donate: 'prompt-open' }, onclick: () => { removePrompt(); openDialog(true); } }, t('donate.promptOpen')),
        h('button', { type: 'button', class: 'btn btn--sm', dataset: { donate: 'prompt-later' }, onclick: () => { removePrompt(); void persist((s) => remindLater(s, now())); } }, t('donate.promptLater')),
        h('button', { type: 'button', class: 'btn btn--sm', dataset: { donate: 'prompt-close' }, onclick: () => { removePrompt(); void persist((s) => dismiss(s, now())); } }, t('donate.promptClose'))),
      h('button', { type: 'button', class: 'donate-prompt__never', dataset: { donate: 'prompt-never' }, onclick: () => { removePrompt(); void persist((s) => setOptOut(s, true)); } }, t('donate.promptNever')));
    document.body.append(prompt);
  }

  /* ---------- the clock ---------- */
  /** @returns {Promise<{show:boolean, reason:string}>} */
  let checking = null;
  function check() { if (checking) return checking; checking = checkOnce().finally(() => { checking = null; }); return checking; }
  async function checkOnce() {
    try {
      if (!enabled()) { removePrompt(); return { show: false, reason: 'disabled' }; }
      if (prompt) {
        // a reminder that is up leaves quietly (no suppression) when the user goes elsewhere or something critical starts
        if (getRoute() !== 'home' || isBusy()) removePrompt();
        return { show: false, reason: 'already-shown' };
      }
      if (!loadedAt || now() - loadedAt > REFRESH_MS) await load();
      if (!user()) return { show: false, reason: 'signed-out' };
      const r = evaluatePrompt({ now: now(), state, support: cfg, adFree: adFree(), route: getRoute(), loginAt: cfg.loginAt, busy: isBusy() || !!dlg?.open, hidden: document.hidden });
      if (!r.show) return r;
      await persist((s) => recordShown(s, now()));   // counted before it is drawn: a crash can never cause a second showing
      if (getRoute() === 'home' && !isBusy()) showPrompt();
      return r;
    } catch { return { show: false, reason: 'error' }; }
  }

  btn?.addEventListener('click', () => openDialog(false));
  const start = () => {
    clearInterval(timer);
    timer = setInterval(() => { void check(); }, checkMs);
    void load().then(() => check());
  };
  addEventListener('hashchange', () => { if (prompt && getRoute() !== 'home') removePrompt(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void check(); });

  return {
    start,
    check,
    /** After sign-in/out or a plan change: read everything again, now. */
    refresh: () => load(true).then(() => check()),
    /** Re-render in the new language. */
    rerender: () => { if (dlg?.open) dlg.replaceChildren(renderDialog()); if (prompt) showPrompt(); },
    open: () => openDialog(false),
    get state() { return state; },
    get config() { return cfg; },
  };
}
