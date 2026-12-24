// Telegram Mini App buttons of the seller bot (MINIAPP_URL). Run: node tests/unit/bot-miniapp.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { handle, buttons, miniAppUrl, format } from '../../billing/supabase/functions/telegram-bot/bot.js';

const base = { SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'svc', BOT_KEY: 'bot-key-0123456789', BOT_TOKEN: 't', TELEGRAM_API: 'https://tg.test', WEBHOOK_SECRET: 'secret-secret-0123' };
const APP = 'https://saudapulse.kz/app/';

function fakeDb(linked = { 9: 'ru' }) {
  const db = { sent: [], calls: [] };
  const ok = (v) => new Response(JSON.stringify(v), { status: 200 });
  db.f = async (url, opts) => {
    const b = opts?.body ? JSON.parse(opts.body) : {};
    const rpc = url.includes('/rpc/') ? url.split('/rpc/')[1] : null;
    if (rpc === 'bot_langs') return ok({ users: {}, chats: Object.fromEntries((b.p_chat_ids || []).filter((c) => linked[c]).map((c) => [String(c), linked[c]])) });
    if (rpc === 'bot_faq') return ok({ items: [], support_url: null });
    if (rpc) return ok(null);
    db.calls.push(url.split('/').pop());
    db.sent.push(b);
    return ok({ ok: true });
  };
  db.say = async (env, text, chat = 9) => {
    const req = new Request('https://x.test/telegram-bot/webhook', { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': env.WEBHOOK_SECRET }, body: JSON.stringify({ message: { chat: { id: chat, type: 'private' }, from: { id: chat }, text } }) });
    assert.equal((await handle(req, env, db.f)).status, 200);
    return db.sent.at(-1);
  };
  return db;
}
const kbButtons = (m) => (m?.reply_markup?.keyboard || []).flat();

test('miniAppUrl accepts only a plain https address', () => {
  assert.equal(miniAppUrl({ MINIAPP_URL: APP }), APP);
  for (const bad of ['', undefined, 'http://saudapulse.kz/app/', 'javascript:alert(1)', 'https://user:pw@saudapulse.kz/app/', 'not a url']) assert.equal(miniAppUrl({ MINIAPP_URL: bad }), '', String(bad));
});

test('without MINIAPP_URL nothing changes: link button, no app button, /app is a normal message', async () => {
  assert.deepEqual(buttons({ app_url: 'https://saudapulse.kz' }, 'orders', 'ru').inline_keyboard[0][0], { text: '📦 Посмотреть заказы', url: 'https://saudapulse.kz/open#orders' });
  const db = fakeDb();
  const m = await db.say(base, 'Меню');
  assert.ok(!kbButtons(m).some((b) => b.web_app), 'no web_app button');
  const a = await db.say(base, '/app');
  assert.ok(!JSON.stringify(a).includes('web_app'));
});

test('with MINIAPP_URL: orders button and the menu open the Mini App; /app sends the button', async () => {
  const env = { ...base, MINIAPP_URL: APP };
  assert.deepEqual(buttons({ app_url: 'https://saudapulse.kz', support_url: 'https://wa.me/1' }, 'orders', 'kk', APP).inline_keyboard[0], [{ text: '📦 Тапсырыстарды көру', web_app: { url: APP } }, { text: '💬 Қолдау', url: 'https://wa.me/1' }]);
  const db = fakeDb();
  const menu = await db.say(env, 'Меню');
  assert.deepEqual(kbButtons(menu)[0], { text: '📱 Открыть приложение', web_app: { url: APP } });
  assert.ok(kbButtons(menu).slice(1).every((b) => typeof b.text === 'string' && !b.web_app), 'topic buttons stay plain text');
  const app = await db.say(env, '/app');
  assert.deepEqual(app.reply_markup.inline_keyboard[0][0], { text: '📱 Открыть приложение', web_app: { url: APP } });
});

test('a chat that is not linked gets no Mini App button', async () => {
  const env = { ...base, MINIAPP_URL: APP };
  const db = fakeDb({});
  assert.ok(!kbButtons(await db.say(env, 'Меню')).some((b) => b.web_app));
  assert.ok(!JSON.stringify(await db.say(env, '/app')).includes('web_app'));
});

test('/setup: owner key required; sets the menu button to the Mini App, or resets it', async () => {
  const call = async (env, key) => { const db = fakeDb(); const r = await handle(new Request('https://x.test/telegram-bot/setup', { method: 'POST', headers: key ? { 'x-bot-key': key } : {} }), env, db.f); return { r, db }; };
  assert.equal((await call({ ...base, MINIAPP_URL: APP }, null)).r.status, 401);
  assert.equal((await call({ ...base, MINIAPP_URL: APP }, 'wrong-key-0123456789')).r.status, 401);
  const on = await call({ ...base, MINIAPP_URL: APP }, base.BOT_KEY);
  assert.deepEqual(await on.r.json(), { ok: true, miniapp: true });
  assert.deepEqual(on.db.calls, ['setChatMenuButton']);
  assert.deepEqual(on.db.sent[0], { menu_button: { type: 'web_app', text: 'SaudaPulse', web_app: { url: APP } } });
  const off = await call(base, base.BOT_KEY);
  assert.deepEqual(off.db.sent[0], { menu_button: { type: 'default' } });
  assert.equal(format({ kind: 'care', data: {} }, 'ru').length > 0, true);
});
