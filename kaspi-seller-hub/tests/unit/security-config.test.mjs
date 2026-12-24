// Task 14 static guards for repository configuration that must not regress:
//   FND-054 backup artifact has no `auth` schema, FND-004 externally_connectable has no wildcard,
//   FND-003 SQL runner applies grants.sql, FND-056 M1 Telegram opt-in, FND-052 staff-file warning.
//   node tests/unit/security-config.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const KH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => fs.readFileSync(path.join(KH, p), 'utf8');
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok', name); };

t('FND-054: backup workflow dumps only `public` and never the auth schema or auth tables', () => {
  const y = read('../.github/workflows/seller-hub-db-backup.yml');
  const code = y.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n');
  assert.match(code, /--schema=public/);
  assert.doesNotMatch(code, /--schema=auth|--schema=["']?auth|-n\s+auth|--table=auth/);
  // the only auth.* access is the narrow column list (no password hashes, tokens, sessions)
  const auth = code.match(/from auth\.[a-z_]+/g) || [];
  assert.deepEqual(auth, ['from auth.users']);
  assert.match(code, /select id, email, phone, created_at from auth\.users/);
  assert.doesNotMatch(code, /encrypted_password|refresh_token|auth\.sessions|auth\.refresh_tokens|auth\.identities/);
  assert.match(code, /retention-days: 14/);
  assert.match(code, /gpg .*--symmetric/);
});

t('FND-004: externally_connectable lists exact origins, no wildcard subdomain; the worker agrees', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.deepEqual(m.externally_connectable.matches, ['https://saudapulse.kz/*', 'https://www.saudapulse.kz/*']);
  const sw = read('background/service-worker.js');
  assert.doesNotMatch(sw, /endsWith\('\.saudapulse\.kz'\)/);
  assert.match(sw, /hostname === 'www\.saudapulse\.kz'/);
});

t('FND-003: run.sh applies grants.sql after the migrations and runs grants_check.sql; 041 is loaded', () => {
  const r = read('tests/sql/run.sh');
  assert.match(r, /041_self_service_data\.sql/);
  assert.match(r, /billing\/supabase\/grants\.sql/);
  assert.match(r, /grants_check\.sql/);
  assert.ok(fs.existsSync(path.join(KH, 'tests/sql/grants_check.sql')));
  const ci = read('../.github/workflows/kaspi-seller-hub.yml');
  assert.match(ci, /tests\/sql\/run\.sh/);
});

t('FND-056 M1: Telegram digest/alerts are opt-in in the extension and in the database defaults', () => {
  const g = read('background/growth.js');
  assert.match(g, /tg\.digest !== true/);
  assert.match(g, /tg\.alerts !== true/);
  assert.doesNotMatch(g, /tg\.(digest|alerts) === false/);
  assert.match(read('dashboard/growth-view.js'), /checked: tg\[key\] === true/);
  const sql = read('billing/supabase/041_self_service_data.sql');
  assert.match(sql, /alter column digest set default false/);
  assert.match(sql, /alter column alerts set default false/);
});

t('FND-052: issuing a staff file asks for confirmation naming the token; RU and KZ texts exist', () => {
  assert.match(read('dashboard/phone-transfer.js'), /scope === 'staff' && !confirm\(t\('phone\.staffWarn'\)\)/);
  for (const l of ['ru', 'kk']) {
    const j = JSON.parse(read(`locales/${l}.json`));
    assert.ok(j.phone.staffWarn.length > 100);
    assert.ok(/токен/i.test(j.phone.staffWarn));
  }
});

t('FND-055/053: self-service RPCs exist in 041 and in grants.sql (authenticated only)', () => {
  const sql = read('billing/supabase/041_self_service_data.sql');
  for (const f of ['export_my_data', 'delete_my_account', 'delete_my_price_feeds', 'can_delete_feed']) {
    assert.match(sql, new RegExp(`function public\\.${f}\\(`));
    assert.match(read('billing/supabase/grants.sql'), new RegExp(`public\\.${f}\\(`));
  }
  assert.match(sql, /revoke execute on function [^;]* from public, anon;/);
});

console.log(`\n${n} checks passed`);
