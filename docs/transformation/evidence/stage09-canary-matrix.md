# Canary matrix (rows = canary type, columns = destination group)

Generated 2026-11-28T16:13:23.416Z by tests/audit/egress-audit.js. 319 requests (0 CORS preflights) to 9 distinct hosts. no (N) = not found among N requests of that group. FOUND = canary (raw / URL-encoded / JSON \u-escaped / base64) present in URL, headers or body of the listed request ids (see requests.jsonl).

| canary | kaspi.kz /mc/ (cabinet page load by the browser tab) | kaspi.kz /shop/api/products (Content API) | kaspi.kz /shop/api/v2 (Shop API) | kaspi.kz /shop/p/<code> (public product page) | kaspi.kz /waybill (PDF) | resources.cdn-kaspi.kz | saudapulse.kz | supabase.co /auth/v1 | supabase.co /functions (telegram-bot) | supabase.co /rest/v1/rpc | supabase.co /storage (price-list upload) | chromium-internal (browser itself, not the extension) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| BUYER_NAME (CANARY-BUYER-ИВАНОВ / CANARY-BUYER-ПЕТРОВ) | no (2) | no (5) | no (161) | no (4) | no (3) | no (9) | no (1) | no (6) | no (13) | **FOUND** body: R0218 | no (4) | no (11) |
| BUYER_PHONE (7010009911 / 7010009922) | no (2) | no (5) | no (161) | no (4) | no (3) | no (9) | no (1) | no (6) | no (13) | no (100) | no (4) | no (11) |
| BUYER_ADDRESS (CANARY-ADDR улица / CANARY-ADDR) | no (2) | no (5) | no (161) | no (4) | no (3) | no (9) | no (1) | no (6) | no (13) | no (100) | no (4) | no (11) |
| PRODUCT_NAME (CANARY-PRODUCT-) | no (2) | **FOUND** body: R0109 | no (161) | no (4) | no (3) | no (9) | no (1) | no (6) | no (13) | no (100) | **FOUND** body: R0107,R0108,R0114,R0302 | no (11) |
| SKU (CANARY-SKU- / CANARYSKU) | no (2) | **FOUND** body: R0109 | no (161) | no (4) | no (3) | no (9) | no (1) | no (6) | no (13) | no (100) | **FOUND** body: R0107,R0108,R0114,R0302 | no (11) |
| ORDER_CODE (777000111 / 777000112) | no (2) | no (5) | **FOUND** url+body: R0116,R0117,R0118,R0119,R0120,R0121,… (12) | no (4) | **FOUND** url: R0125,R0130,R0146 | no (9) | no (1) | no (6) | **FOUND** body: R0074,R0076,R0078,R0144 | **FOUND** body: R0182,R0183,R0212,R0213 | no (4) | no (11) |
| PRICE_987654 (987654) | no (2) | no (5) | no (161) | no (4) | no (3) | no (9) | no (1) | no (6) | no (13) | no (100) | **FOUND** body: R0107,R0108,R0114,R0302 | no (11) |
| PRICE_456789 (456789) | no (2) | no (5) | no (161) | no (4) | no (3) | no (9) | no (1) | no (6) | no (13) | no (100) | no (4) | no (11) |
| PURCHASE_COST_123456 (123456) | no (2) | **FOUND** body: R0109 | no (161) | no (4) | no (3) | no (9) | no (1) | no (6) | no (13) | no (100) | no (4) | no (11) |
| SUPPLIER (CANARY-SUPPLIER) | no (2) | **FOUND** body: R0109 | no (161) | no (4) | no (3) | no (9) | no (1) | no (6) | no (13) | no (100) | **FOUND** body: R0107,R0108,R0114,R0302 | no (11) |
| STORE_NAME (CANARY-STORE) | no (2) | no (5) | no (161) | no (4) | no (3) | no (9) | no (1) | no (6) | **FOUND** body: R0074,R0076,R0078,R0144,R0201,R0202,… (13) | **FOUND** body: R0182,R0183,R0212,R0213 | **FOUND** body: R0107,R0108,R0114,R0302 | no (11) |
| KASPI_TOKEN (CANARY-KASPI-TOKEN-0001) | no (2) | **FOUND** headers: R0109,R0110,R0111,R0112,R0113 | **FOUND** headers: R0026,R0027,R0028,R0029,R0030,R0031,… (161) | no (4) | **FOUND** headers: R0125,R0130,R0146 | no (9) | no (1) | no (6) | no (13) | no (100) | no (4) | no (11) |
| STAFF_NAME_EMAIL (CANARY-STAFF / canary-packer@example.test) | no (2) | no (5) | no (161) | no (4) | no (3) | no (9) | no (1) | **FOUND** body: R0227,R0304 | no (13) | **FOUND** body: R0224,R0276 | no (4) | no (11) |
| OWNER_EMAIL (owner-canary@example.test) | no (2) | no (5) | no (161) | no (4) | no (3) | no (9) | no (1) | **FOUND** body: R0010,R0011 | no (13) | no (100) | no (4) | no (11) |
| OWNER_PHONE (+7 777 000 5555 / 77770005555) | no (2) | no (5) | no (161) | no (4) | no (3) | no (9) | no (1) | no (6) | no (13) | **FOUND** body: R0238,R0249,R0251 | no (4) | no (11) |
| REVENUE_SUM (1444443 / 1098876) | no (2) | no (5) | no (161) | no (4) | no (3) | no (9) | no (1) | no (6) | no (13) | **FOUND** body: R0183 | no (4) | no (11) |
| TICKET_TEXT (CANARY-TICKET-TEXT) | no (2) | no (5) | no (161) | no (4) | no (3) | no (9) | no (1) | no (6) | no (13) | **FOUND** body: R0218 | no (4) | no (11) |
| CHAT_TEXT (CANARY-CHAT-MESSAGE / CANARY-CHAT-PREVIEW) | no (2) | no (5) | no (161) | no (4) | no (3) | no (9) | no (1) | no (6) | no (13) | no (100) | no (4) | no (11) |
| BACKUP_PASSPHRASE (CANARY-PASSPHRASE-XYZ) | no (2) | no (5) | no (161) | no (4) | no (3) | no (9) | no (1) | no (6) | no (13) | no (100) | no (4) | no (11) |
| FEEDBACK_TEXT (CANARY-FEEDBACK) | no (2) | no (5) | no (161) | no (4) | no (3) | no (9) | no (1) | no (6) | no (13) | **FOUND** body: R0222,R0245 | no (4) | no (11) |
| CATEGORY_DESC (CANARY-DESCRIPTION) | no (2) | **FOUND** body: R0109 | no (161) | no (4) | no (3) | no (9) | no (1) | no (6) | no (13) | no (100) | no (4) | no (11) |
| TOKEN_SHA256 (b5c0f767818665167c0e083efe0fdf786a7341f4bcca7282eccaa1c84a1850b5) | no (2) | no (5) | no (161) | no (4) | no (3) | no (9) | no (1) | no (6) | no (13) | no (100) | no (4) | no (11) |
| STORE_KEY_HASH (ac9b43138c8914af56315f7db249bcaf6c4f1011909bef87479eae1df0db592a) | no (2) | no (5) | no (161) | no (4) | no (3) | no (9) | no (1) | no (6) | no (13) | **FOUND** body: R0214,R0216,R0244,R0246,R0248 | no (4) | no (11) |
| STORE_ID_FROM_TOKEN (api-b5c0f76781866516) | no (2) | no (5) | no (161) | no (4) | no (3) | no (9) | no (1) | no (6) | no (13) | **FOUND** body: R0224,R0276 | no (4) | no (11) |

## Per-endpoint detail (endpoint x canaries found; requests=count; preflights excluded)

| endpoint | requests | canaries found (ids) |
|---|---|---|
| POST accounts.google.com/ListAccounts | 2 | - |
| GET www.google.com/async/folae | 1 | - |
| POST update.googleapis.com/service/update2/json | 3 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/get_service_status | 2 | - |
| POST android.clients.google.com/checkin | 3 | - |
| GET saudapulse.kz/captcha | 1 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/auth/v1/otp | 2 | OWNER_EMAIL [R0010]; STAFF_NAME_EMAIL [R0227] |
| POST zraktrilvwrfpcbmkqwi.supabase.co/auth/v1/verify | 2 | OWNER_EMAIL [R0011]; STAFF_NAME_EMAIL [R0304] |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/accept_terms | 2 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/get_license | 14 | STORE_KEY_HASH [R0214,R0216,R0244,…] |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/set_my_lang | 1 | - |
| PUT zraktrilvwrfpcbmkqwi.supabase.co/auth/v1/user | 1 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/get_support_state | 3 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/get_entitlements | 6 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/my_referral | 2 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/feedback_due | 1 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/team_list | 2 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/tg_status | 3 | - |
| GET kaspi.kz/shop/api/v2/orders | 150 | KASPI_TOKEN [R0026,R0027,R0028,…]; ORDER_CODE [R0116,R0118,R0120,…] |
| GET kaspi.kz/shop/api/v2/orders/Nzc3MDAwMTE1/entries | 1 | KASPI_TOKEN [R0069] |
| GET kaspi.kz/shop/api/v2/orders/Nzc3MDAwMTEx/entries | 1 | KASPI_TOKEN [R0070] |
| GET kaspi.kz/shop/api/v2/orders/Nzc3MDAwMTEy/entries | 1 | KASPI_TOKEN [R0071] |
| GET kaspi.kz/shop/api/v2/orders/Nzc3MDAwMTEz/entries | 1 | KASPI_TOKEN [R0072] |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/track_funnel_event | 6 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/functions/v1/telegram-bot/alert | 13 | ORDER_CODE [R0074,R0076,R0078,…]; STORE_NAME [R0074,R0076,R0078,…] |
| GET kaspi.kz/shop/api/v2/orderentries/e-<n>/product | 3 | KASPI_TOKEN [R0075,R0091,R0093] |
| GET kaspi.kz/shop/p/-<code>/ | 4 | - |
| GET resources.cdn-kaspi.kz/img/m/p/canary/<n>.jpg | 9 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/my_tickets | 16 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/ensure_price_feed | 1 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/storage/v1/object/pricelists/<id>/shop-1vofm2v.xml | 4 | PRODUCT_NAME [R0107,R0108,R0114,…]; SKU [R0107,R0108,R0114,…]; PRICE_987654 [R0107,R0108,R0114,…]; SUPPLIER [R0107,R0108,R0114,…]; STORE_NAME [R0107,R0108,R0114,…] |
| POST kaspi.kz/shop/api/products/import | 1 | PRODUCT_NAME [R0109]; SKU [R0109]; PURCHASE_COST_123456 [R0109]; SUPPLIER [R0109]; KASPI_TOKEN [R0109]; CATEGORY_DESC [R0109] |
| GET kaspi.kz/shop/api/products/classification/categories | 1 | KASPI_TOKEN [R0110] |
| GET kaspi.kz/shop/api/products/classification/attributes | 1 | KASPI_TOKEN [R0111] |
| GET kaspi.kz/shop/api/products/import | 1 | KASPI_TOKEN [R0112] |
| GET kaspi.kz/shop/api/products/import/result | 1 | KASPI_TOKEN [R0113] |
| POST kaspi.kz/shop/api/v2/orders | 4 | ORDER_CODE [R0117,R0119]; KASPI_TOKEN [R0117,R0119,R0122,…] |
| GET kaspi.kz/waybill/<n>.pdf | 3 | ORDER_CODE [R0125,R0130,R0146]; KASPI_TOKEN [R0125,R0130,R0146] |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/track_ux_events | 4 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/health_report | 2 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/usage_report | 2 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/digest_report | 4 | ORDER_CODE [R0182,R0183,R0212,…]; STORE_NAME [R0182,R0183,R0212,…]; REVENUE_SUM [R0183] |
| GET kaspi.kz/mc/ | 1 | - |
| GET content-autofill.googleapis.com/v1/pages/<id> | 2 | - |
| GET kaspi.kz/mc/invoice/1 | 1 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/report_client_error | 1 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/ticket_create | 1 | BUYER_NAME [R0218]; TICKET_TEXT [R0218] |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/ticket_seen | 1 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/ticket_close | 1 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/feedback_submit | 1 | FEEDBACK_TEXT [R0222] |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/team_invite | 1 | STAFF_NAME_EMAIL [R0224]; STORE_ID_FROM_TOKEN [R0224] |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/team_set_enabled | 1 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/team_remove | 1 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/tg_link_create | 1 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/tg_settings | 1 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/tg_unlink | 1 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/get_ads | 1 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/ad_track | 2 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/create_supporter_invoice | 1 | OWNER_PHONE [R0238] |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/apply_referral_code | 1 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/upgrade_quote | 1 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/start_trial_boost | 1 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/cancel_flow | 1 | FEEDBACK_TEXT [R0245] |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/resume_subscription | 1 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/set_my_phone | 1 | OWNER_PHONE [R0249] |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/create_invoice | 1 | OWNER_PHONE [R0251] |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/cancel_supporter | 1 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/resume_supporter | 1 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/cancel_my_invoice | 1 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/request_store_addon | 1 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/team_update | 1 | STAFF_NAME_EMAIL [R0276]; STORE_ID_FROM_TOKEN [R0276] |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/team_join | 1 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/team_check | 1 | - |
| POST zraktrilvwrfpcbmkqwi.supabase.co/auth/v1/logout | 1 | - |

## Server-bound telemetry bodies (verbatim, for reading what the aggregates contain)

### digest_report (4 requests)

- R0182 [14 alarm ksh-health -> health_report + usage_report + digest_report + ticket poll] `{"p_day":"2026-11-27","p_stats":{"orders":1,"sum":345678,"shipped":1,"at_risk":[{"code":"777000111","shop":"CANARY-STORE","minutes":39},{"code":"777000112","shop":"CANARY-STORE","minutes":39},{"code":"777000115","shop":"CANARY-STORE","minutes":109}],"shops":["CANARY-STORE"]}}`
- R0183 [14 alarm ksh-health -> health_report + usage_report + digest_report + ticket poll] `{"p_day":"2026-11-28","p_stats":{"orders":3,"sum":1555665,"shipped":0,"at_risk":[{"code":"777000111","shop":"CANARY-STORE","minutes":39},{"code":"777000112","shop":"CANARY-STORE","minutes":39},{"code":"777000115","shop":"CANARY-STORE","minutes":109}],"shops":["CANARY-STORE"]}}`
- R0212 [14b second health/digest alarm after cabinet data exists] `{"p_day":"2026-11-27","p_stats":{"orders":3,"sum":469896,"shipped":1,"at_risk":[{"code":"500629","shop":"CANARY-STORE-CABINET","minutes":-24298},{"code":"500592","shop":"CANARY-STORE-CABINET","minutes":-22918},{"code":"500481","shop":"CANARY-STORE-CABINET","minutes":-18778},{"code":"500333","shop":"CANARY-STORE-CABINET","minutes":-13258},{"code":"500296","shop":"CANARY-STORE-CABINET","minutes":-11338},{"code":"500185","shop":"CANARY-STORE-CABINET","minutes":-7198},{"code":"500037","shop":"CANARY-STORE-CABINET","minutes":-1678},{"code":"500777","shop":"CANARY-STORE-CABINET","minutes":-1558},{"code":"500000","shop":"CANARY-STORE-CABINET","minutes":-298},{"code":"777000111","shop":"CANARY-STORE","minutes":39},{"code":"777000112","shop":"CANARY-STORE","minutes":39},{"code":"777000115","shop":"CANARY-STORE","minutes":109}],"shops":["CANARY-STORE-CABINET","CANARY-STORE"]}}`
- R0213 [14b second health/digest alarm after cabinet data exists] `{"p_day":"2026-11-28","p_stats":{"orders":5,"sum":1664045,"shipped":1,"at_risk":[{"code":"500629","shop":"CANARY-STORE-CABINET","minutes":-24298},{"code":"500592","shop":"CANARY-STORE-CABINET","minutes":-22918},{"code":"500481","shop":"CANARY-STORE-CABINET","minutes":-18778},{"code":"500333","shop":"CANARY-STORE-CABINET","minutes":-13258},{"code":"500296","shop":"CANARY-STORE-CABINET","minutes":-11338},{"code":"500185","shop":"CANARY-STORE-CABINET","minutes":-7198},{"code":"500037","shop":"CANARY-STORE-CABINET","minutes":-1678},{"code":"500777","shop":"CANARY-STORE-CABINET","minutes":-1558},{"code":"500000","shop":"CANARY-STORE-CABINET","minutes":-298},{"code":"777000111","shop":"CANARY-STORE","minutes":39},{"code":"777000112","shop":"CANARY-STORE","minutes":39},{"code":"777000115","shop":"CANARY-STORE","minutes":109}],"shops":["CANARY-STORE-CABINET","CANARY-STORE"]}}`

### health_report (2 requests)

- R0180 [14 alarm ksh-health -> health_report + usage_report + digest_report + ticket poll] `{"p":[{"market":"kaspi","ok":107,"fail":1,"kinds":{"other":1}}]}`
- R0210 [14b second health/digest alarm after cabinet data exists] `{"p":[{"market":"kaspi","ok":12,"fail":0,"kinds":{"other":0}}]}`

### usage_report (2 requests)

- R0181 [14 alarm ksh-health -> health_report + usage_report + digest_report + ticket poll] `{"p_steps":{"store":true,"orders":true,"print":true,"costs":true,"backup":false},"p_days":[{"day":"2026-11-28","actions":{"accept":2,"connect":1,"cost":3,"export":1,"pack":1,"pickList":1,"print":2,"publish":1,"sync":4},"sections":{"account":2,"analytics":3,"catalog":1,"chat":1,"help":14,"home":1,"orders":2,"payments":3,"products":3,"refusals":1,"returns":1,"settings":3}}],"p_version":"0.1.3"}`
- R0211 [14b second health/digest alarm after cabinet data exists] `{"p_steps":{"store":true,"orders":true,"print":true,"costs":true,"backup":false},"p_days":[{"day":"2026-11-28","actions":{"sync":1},"sections":{}}],"p_version":"0.1.3"}`

### report_client_error (1 requests)

- R0215 [15 client error report (licence check fails w/o cache)] `{"p_code":"license_billingHttp","p_context":"getLicense","p_version":"0.1.3"}`

### track_ux_events (4 requests)

- R0147 [11 accept + pack + waybill + print queue] `{"p_events":[{"t":"screen_view","k":"account","s":"account","n":2},{"t":"screen_view","k":"settings","s":"settings","n":2},{"t":"screen_view","k":"home","s":"home","n":1},{"t":"screen_view","k":"orders","s":"orders","n":1},{"t":"screen_view","k":"returns","s":"returns","n":1},{"t":"screen_view","k":"refusals","s":"refusals","n":1},{"t":"screen_view","k":"payments","s":"payments","n":2},{"t":"screen_view","k":"analytics","s":"analytics","n":2},{"t":"screen_view","k":"products","s":"products","n":2},{"t":"screen_view","k":"catalog","s":"catalog","n":1},{"t":"screen_view","k":"chat","s":"chat","n":1},{"t":"screen_view","k":"help","s":"help","n":1}]}`
- R0169 [13 UX telemetry (click + hide-page flush) and funnel events] `{"p_events":[{"t":"screen_view","k":"orders","s":"orders","n":1},{"t":"action_click","k":"sync_now","s":"home","n":2}]}`
- R0175 [13 UX telemetry (click + hide-page flush) and funnel events] `{"p_events":[{"t":"screen_view","k":"help","s":"help","n":5},{"t":"action_click","k":"nav_home","s":"help","n":1},{"t":"action_click","k":"nav_orders","s":"help","n":1},{"t":"action_click","k":"nav_returns","s":"help","n":1},{"t":"action_click","k":"nav_refusals","s":"help","n":1},{"t":"action_click","k":"nav_chat","s":"help","n":1},{"t":"action_click","k":"nav_payments","s":"help","n":1},{"t":"action_click","k":"nav_analytics","s":"help","n":1},{"t":"action_click","k":"nav_catalog","s":"help","n":1},{"t":"action_click","k":"nav_products","s":"help","n":1},{"t":"action_click","k":"nav_settings","s":"help","n":1},{"t":"action_click","k":"nav_account","s":"help","n":1},{"t":"action_click","k":"nav_help","s":"help","n":1},{"t":"action_click","k":"btn_connect_store","s":"help","n":1},{"t":"action_click","k":"btn_support","s":"help","n":1},{"t":"action_click","k":"btn_guide","s":"help","n":1}`
- R0319 [23 clear cache (ui:clearCache) then sign out] `{"p_events":[{"t":"screen_view","k":"home","s":"home","n":1}]}`

### track_funnel_event (6 requests)

- R0073 [02 connect store by API token (settings UI)] `{"p_event":"first_sync_done"}`
- R0176 [13 UX telemetry (click + hide-page flush) and funnel events] `{"p_event":"onboarding_completed"}`
- R0177 [13 UX telemetry (click + hide-page flush) and funnel events] `{"p_event":"trial_expired_view"}`
- R0178 [13 UX telemetry (click + hide-page flush) and funnel events] `{"p_event":"invoice_created"}`

### get_license (14 requests)

- R0013 [01 signin UI (captcha iframe, otp, verify)] `{"p_store_count":null,"p_store_keys":null}`
- R0015 [01 signin UI (captcha iframe, otp, verify)] `{"p_store_count":0,"p_store_keys":null}`
- R0022 [01b ensure signed in (fallback to messages)] `{"p_store_count":0,"p_store_keys":null}`
- R0023 [01b ensure signed in (fallback to messages)] `{"p_store_count":0,"p_store_keys":null}`

### ticket_create (1 requests)

- R0218 [16 support ticket with diagnostics report + tickets + service status + feedback] `{"p_topic":"other","p_message":"CANARY-TICKET-TEXT please help","p_report":"SaudaPulse — отчёт для поддержки\nВерсия: 0.1.3 (данные v1)\nБраузер: Chrome/153.0.0.0 · Linux\nМагазинов: 2, по токену API: 1\nПодписка: trial, 14 дн.\nСоздан: 2026-11-28 21:12\n\nПоследние ошибки (2):\n2026-11-28 21:12 page:dashboard: CANARY-BUYER-ИВАНОВ page error\n2026-11-28 21:12 page:dashboard ×7: Transition was skipped. New ViewTransition started","p_version":"0.1.3"}`

### team_invite (1 requests)

- R0224 [17 team invite + list + staff code request] `{"p_email":"canary-packer@example.test","p_name":"CANARY-STAFF","p_shop_ids":["api-b5c0f76781866516"],"p_can_accept":true}`

### telegram-bot/alert (13 requests)

- R0074 `{"code":"777000111","shop":"CANARY-STORE","minutes":20,"kind":"deadline"}`
- R0076 `{"code":"777000112","shop":"CANARY-STORE","minutes":40,"kind":"deadline"}`
- R0078 `{"code":"777000115","shop":"CANARY-STORE","minutes":110,"kind":"deadline"}`
