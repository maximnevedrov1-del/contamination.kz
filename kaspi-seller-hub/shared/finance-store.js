/**
 * The seller's own financial inputs that the marketplace does not provide (Stage 10): advertising and other expenses, an optional
 * tax rate, and the time zone for "which day is this order". Stored ONLY in this browser (chrome.storage.local, key ksh.finance);
 * never sent anywhere. Reads never throw; whatever is read back is validated and repaired.
 */
import { DEFAULT_TZ, isDayKey, toMinor, toBp } from './finance.js';

export const FINANCE_KEY = 'ksh.finance';
export const MAX_EXPENSES = 5000;
export const emptyFinance = () => ({ expenses: [], taxPct: null, tz: DEFAULT_TZ });

const okTz = (tz) => { try { new Intl.DateTimeFormat('en-CA', { timeZone: tz }); return true; } catch { return false; } };
const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>]/g, ' ').trim().slice(0, max) : '');

/** One expense row, or null when it is not a valid, non-negative amount on a real day. */
export function sanitizeExpense(e) {
  if (!e || typeof e !== 'object') return null;
  const amount = toMinor(e.amount);
  if (amount == null || amount < 0 || amount > 1e13 || !isDayKey(e.date)) return null;
  const id = text(String(e.id ?? ''), 40);
  return { id: id || `x${Math.random().toString(36).slice(2, 10)}`, date: e.date, kind: e.kind === 'ads' ? 'ads' : 'other', amount: amount / 100, shopId: text(String(e.shopId ?? ''), 80) || null, note: text(e.note, 60) };
}

/** Repairs anything read from storage. Duplicate ids keep the first row. */
export function sanitizeFinance(raw) {
  const out = emptyFinance();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const seen = new Set();
  for (const e of Array.isArray(raw.expenses) ? raw.expenses.slice(0, MAX_EXPENSES) : []) {
    const x = sanitizeExpense(e);
    if (x && !seen.has(x.id)) { seen.add(x.id); out.expenses.push(x); }
  }
  const bp = toBp(raw.taxPct);
  out.taxPct = bp != null ? bp / 100 : null;
  out.tz = typeof raw.tz === 'string' && okTz(raw.tz) ? raw.tz : DEFAULT_TZ;
  return out;
}

export async function getFinance(area = globalThis.chrome?.storage?.local) {
  try { return sanitizeFinance((await area.get(FINANCE_KEY))?.[FINANCE_KEY]); } catch { return emptyFinance(); }
}
export async function saveFinance(value, area = globalThis.chrome?.storage?.local) {
  const clean = sanitizeFinance(value);
  try { await area.set({ [FINANCE_KEY]: clean }); } catch { /* storage unavailable: the screen keeps the in-memory copy */ }
  return clean;
}
