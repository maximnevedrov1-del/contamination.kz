/**
 * Advertising measurement in the browser (Stage 07). Pure logic, no DOM of its own: the banner hands in the element to watch.
 *
 * Definitions (docs/transformation/07-advertising-analytics.md):
 *  - impression  = the ad is rendered on screen while the tab is visible; once per campaign per page load;
 *  - viewable    = at least 50 % of the ad's area is visible for at least 1 CONTINUOUS second while the tab is visible
 *                  (any drop below 50 %, scrolling away, a hidden tab or removal of the element restarts the second);
 *                  once per campaign per page load, and only after that impression was sent;
 *  - click       = a click on the ad's link, once per campaign per page load, only after its impression.
 *
 * What leaves the page: { id, event, view } — the campaign id, the event kind and a random 128-bit token made for this campaign
 * in this page load. The token is not stored anywhere, not derived from the account, the store, the browser or the device, and a
 * reload makes a new one. Nothing else (no URL, referrer, store, order or product data) is ever attached.
 *
 * Everything here swallows its own errors: measurement must never affect the page.
 */
export const VIEWABLE_RATIO = 0.5;
export const VIEWABLE_MS = 1000;
const TOKEN_RE = /^[0-9a-f]{32}$/;

/** 32 lowercase hex chars from the platform's CSPRNG, or null when none exists (then nothing is measured). */
export function newViewId(cryptoObj = globalThis.crypto) {
  try {
    if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') return null;
    const b = cryptoObj.getRandomValues(new Uint8Array(16));
    return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  } catch { return null; }
}
export const isViewId = (v) => typeof v === 'string' && TOKEN_RE.test(v);

/**
 * "Visible enough for long enough": fires onViewable once when the ratio has stayed ≥ `ratio` with the tab visible for `ms` straight.
 * The clock is a plain timer that is cancelled whenever a condition breaks, so the second can never be assembled from pieces.
 */
export function createViewabilityMeter({ ratio = VIEWABLE_RATIO, ms = VIEWABLE_MS, onViewable = () => {}, timers = { setTimeout, clearTimeout } } = {}) {
  let r = 0, tab = true, armed = false, timer = null, fired = false;
  const stop = () => { if (timer != null) { timers.clearTimeout(timer); timer = null; } };
  const eval_ = () => {
    const ok = armed && tab && !fired && r >= ratio;
    if (!ok) return stop();
    if (timer == null) timer = timers.setTimeout(() => { timer = null; if (armed && tab && !fired && r >= ratio) { fired = true; try { onViewable(); } catch { /* ignore */ } } }, ms);
  };
  return {
    get fired() { return fired; },
    get running() { return timer != null; },
    /** the share of the ad's area that is inside the viewport, 0..1 */
    setRatio(v) { r = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0; eval_(); },
    setTabVisible(v) { tab = !!v; eval_(); },
    /** only an ad whose impression was accepted may become viewable */
    setArmed(v) { armed = !!v; eval_(); },
    /** a new element (re-render) starts from nothing: the second begins again */
    reset() { stop(); r = 0; eval_(); },
    destroy() { stop(); armed = false; },
  };
}

/** IntersectionObserver-backed visibility source; returns a disconnect function, or null when the browser cannot observe (then: no viewable). */
export function observeVisibility(el, cb, IO = globalThis.IntersectionObserver) {
  try {
    if (!el || typeof IO !== 'function') return null;
    const io = new IO((entries) => { const e = entries[entries.length - 1]; if (e) cb(e.isIntersecting ? e.intersectionRatio : 0); }, { threshold: [0, 0.25, 0.49, 0.5, 0.51, 0.75, 1] });
    io.observe(el);
    return () => { try { io.disconnect(); } catch { /* ignore */ } };
  } catch { return null; }
}

/**
 * @param {object} o
 * @param {(event:'impression'|'viewable'|'click', ad:{id:number}, view:string)=>void} o.emit   the only outlet
 * @param {()=>boolean} [o.tabVisible]   false while the tab is hidden, the slot is hidden or ads are switched off
 * @param {(el:Element, cb:(ratio:number)=>void)=>(()=>void)|null} [o.observe]
 */
export function createAdTracker({ emit, tabVisible = () => true, observe = observeVisibility, makeId = newViewId, timers } = {}) {
  const views = new Map();   // campaign id → { view, impression, viewable, click, meter }
  let current = null;        // { ad, el, stop }
  const send = (event, ad, v) => { try { emit(event, ad, v.view); } catch { /* analytics must never break the page */ } };

  function viewOf(ad) {
    let v = views.get(ad.id);
    if (!v) {
      const view = makeId();
      if (!isViewId(view)) return null;   // no CSPRNG → measure nothing rather than weakly
      v = { view, impression: false, viewable: false, click: false, meter: null };
      v.meter = createViewabilityMeter({ timers, onViewable: () => { if (!v.viewable && v.impression) { v.viewable = true; send('viewable', ad, v); } } });
      views.set(ad.id, v);
    }
    return v;
  }
  function detach() {
    if (!current) return;
    try { current.stop?.(); } catch { /* ignore */ }
    const v = views.get(current.ad.id);
    v?.meter.setRatio(0);
    current = null;
  }
  function maybeImpression(ad) {
    const v = viewOf(ad);
    if (!v || v.impression || !tabVisible()) return;
    v.impression = true;
    send('impression', ad, v);
    v.meter.setArmed(true);
  }
  return {
    /** The ad is now on screen in `el`. Call again when the element is rebuilt. */
    show(ad, el) {
      try {
        if (!ad || !Number.isSafeInteger(ad.id)) return;
        detach();
        const v = viewOf(ad);
        if (!v) return;
        current = { ad, el, stop: null };
        v.meter.reset();
        v.meter.setTabVisible(tabVisible());
        current.stop = el ? observe(el, (ratio) => v.meter.setRatio(ratio)) : null;
        maybeImpression(ad);
      } catch { /* ignore */ }
    },
    /** Nothing is on screen any more (hidden slot, empty list, supporter, packer mode). */
    hide() { try { detach(); } catch { /* ignore */ } },
    /** The tab became visible / hidden (or the slot did). A hidden tab pauses the second and delays the impression. */
    tab() {
      try {
        const vis = tabVisible();
        for (const v of views.values()) v.meter.setTabVisible(vis);
        if (vis && current) maybeImpression(current.ad);
      } catch { /* ignore */ }
    },
    /** A click on the ad's link. Only after its impression, once per campaign per page load. */
    click(ad) {
      try {
        const v = ad && views.get(ad.id);
        if (!v || !v.impression || v.click) return;
        v.click = true;
        send('click', ad, v);
      } catch { /* ignore */ }
    },
    destroy() { detach(); for (const v of views.values()) v.meter.destroy(); views.clear(); },
    /** for tests */
    state: (id) => { const v = views.get(id); return v && { impression: v.impression, viewable: v.viewable, click: v.click, view: v.view }; },
  };
}
