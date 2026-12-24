/**
 * MASTER SWITCH — all payments are OFF (owner decision, 2026-11-30, launch day).
 *
 * With `PAYMENTS_ENABLED = false` the extension never creates, shows or confirms a payment: no plan invoice, no add-on invoice,
 * no supporter subscription invoice, no renewal/resume, no «pay» button, no pending-invoice QR. The server switches
 * (`payments_enabled`, `admin_set_supporter_payments`) stay off too; this flag makes the client refuse even if a server flips.
 *
 * NOT affected (and intentionally visible): the voluntary-support dialog «Поддержать проект» with the owner's Kaspi QR. It is a gift:
 * it unlocks nothing, charges nothing, and is never shown as «paid» unless the server verified a contribution (shared/support.js).
 *
 * Pure module: no imports, no DOM, no chrome.*. Used by background/billing.js (the single RPC choke point) and the dashboard.
 */
export const PAYMENTS_ENABLED = false;

/** Server functions that create or change a payment obligation. Blocked in the client while payments are off. */
export const PAYMENT_RPCS = Object.freeze([
  'create_invoice', 'request_store_addon', 'create_supporter_invoice', 'ensure_renewal_invoice',
  'resume_subscription', 'resume_supporter', 'cancel_my_invoice',
]);

export const isPaymentRpc = (fn) => PAYMENT_RPCS.includes(String(fn));
export const paymentsBlocked = (fn, enabled = PAYMENTS_ENABLED) => !enabled && isPaymentRpc(fn);
