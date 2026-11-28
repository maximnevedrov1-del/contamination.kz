# Distinct egress endpoints

| # | method host path | n | first flow | first id | body keys (first sample) |
|---|---|---|---|---|---|
| 1 | POST accounts.google.com/ListAccounts | 2 | startup | R0001 | (non-JSON 1 B) |
| 2 | GET www.google.com/async/folae | 1 | startup | R0002 |  |
| 3 | POST update.googleapis.com/service/update2/json | 3 | startup | R0003 | request |
| 4 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/get_service_status | 2 | startup | R0006 |  |
| 5 | POST android.clients.google.com/checkin | 3 | 01 signin UI (captcha iframe, otp, verify) | R0008 | (non-JSON 85 B) |
| 6 | GET saudapulse.kz/captcha | 1 | 01 signin UI (captcha iframe, otp, verify) | R0009 |  |
| 7 | POST zraktrilvwrfpcbmkqwi.supabase.co/auth/v1/otp | 2 | 01 signin UI (captcha iframe, otp, verify) | R0010 | email,create_user,data |
| 8 | POST zraktrilvwrfpcbmkqwi.supabase.co/auth/v1/verify | 2 | 01 signin UI (captcha iframe, otp, verify) | R0011 | type,email,token |
| 9 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/accept_terms | 2 | 01 signin UI (captcha iframe, otp, verify) | R0012 |  |
| 10 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/get_license | 14 | 01 signin UI (captcha iframe, otp, verify) | R0013 | p_store_count,p_store_keys |
| 11 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/set_my_lang | 1 | 01 signin UI (captcha iframe, otp, verify) | R0014 | p_lang |
| 12 | PUT zraktrilvwrfpcbmkqwi.supabase.co/auth/v1/user | 1 | 01 signin UI (captcha iframe, otp, verify) | R0016 | data |
| 13 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/get_support_state | 3 | 01 signin UI (captcha iframe, otp, verify) | R0017 |  |
| 14 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/get_entitlements | 6 | 01 signin UI (captcha iframe, otp, verify) | R0018 |  |
| 15 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/my_referral | 2 | 01 signin UI (captcha iframe, otp, verify) | R0019 |  |
| 16 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/feedback_due | 1 | 01 signin UI (captcha iframe, otp, verify) | R0021 |  |
| 17 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/team_list | 2 | 02 connect store by API token (settings UI) | R0024 |  |
| 18 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/tg_status | 3 | 02 connect store by API token (settings UI) | R0025 |  |
| 19 | GET kaspi.kz/shop/api/v2/orders | 150 | 02 connect store by API token (settings UI) | R0026 |  |
| 20 | GET kaspi.kz/shop/api/v2/orders/Nzc3MDAwMTE1/entries | 1 | 02 connect store by API token (settings UI) | R0069 |  |
| 21 | GET kaspi.kz/shop/api/v2/orders/Nzc3MDAwMTEx/entries | 1 | 02 connect store by API token (settings UI) | R0070 |  |
| 22 | GET kaspi.kz/shop/api/v2/orders/Nzc3MDAwMTEy/entries | 1 | 02 connect store by API token (settings UI) | R0071 |  |
| 23 | GET kaspi.kz/shop/api/v2/orders/Nzc3MDAwMTEz/entries | 1 | 02 connect store by API token (settings UI) | R0072 |  |
| 24 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/track_funnel_event | 6 | 02 connect store by API token (settings UI) | R0073 | p_event |
| 25 | POST zraktrilvwrfpcbmkqwi.supabase.co/functions/v1/telegram-bot/alert | 13 | 02 connect store by API token (settings UI) | R0074 | code,shop,minutes,kind |
| 26 | GET kaspi.kz/shop/api/v2/orderentries/e-<n>/product | 3 | 02 connect store by API token (settings UI) | R0075 |  |
| 27 | GET kaspi.kz/shop/p/-<code>/ | 4 | 02 connect store by API token (settings UI) | R0077 |  |
| 28 | GET resources.cdn-kaspi.kz/img/m/p/canary/<n>.jpg | 9 | 04 open every dashboard section | R0096 |  |
| 29 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/my_tickets | 16 | 04 open every dashboard section | R0099 |  |
| 30 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/ensure_price_feed | 1 | 07 catalog product (supplier as brand/description) + feed settings + price-list upload | R0106 | p_shop_key |
| 31 | POST zraktrilvwrfpcbmkqwi.supabase.co/storage/v1/object/pricelists/<id>/shop-1vofm2v.xml | 4 | 07 catalog product (supplier as brand/description) + feed settings + price-list upload | R0107 | (non-JSON 608 B) |
| 32 | POST kaspi.kz/shop/api/products/import | 1 | 08 catalog publish with Kaspi card creation (Content API import) | R0109 | 0 |
| 33 | GET kaspi.kz/shop/api/products/classification/categories | 1 | 08 catalog publish with Kaspi card creation (Content API import) | R0110 |  |
| 34 | GET kaspi.kz/shop/api/products/classification/attributes | 1 | 08 catalog publish with Kaspi card creation (Content API import) | R0111 |  |
| 35 | GET kaspi.kz/shop/api/products/import | 1 | 08 catalog publish with Kaspi card creation (Content API import) | R0112 |  |
| 36 | GET kaspi.kz/shop/api/products/import/result | 1 | 08 catalog publish with Kaspi card creation (Content API import) | R0113 |  |
| 37 | POST kaspi.kz/shop/api/v2/orders | 4 | 10 accept order (error probe: Kaspi error body echoes buyer data) | R0117 | data |
| 38 | GET kaspi.kz/waybill/<n>.pdf | 3 | 11 accept + pack + waybill + print queue | R0125 |  |
| 39 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/track_ux_events | 4 | 11 accept + pack + waybill + print queue | R0147 | p_events |
| 40 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/health_report | 2 | 14 alarm ksh-health -> health_report + usage_report + digest_report + ticket poll | R0180 | p |
| 41 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/usage_report | 2 | 14 alarm ksh-health -> health_report + usage_report + digest_report + ticket poll | R0181 | p_steps,p_days,p_version |
| 42 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/digest_report | 4 | 14 alarm ksh-health -> health_report + usage_report + digest_report + ticket poll | R0182 | p_day,p_stats |
| 43 | GET kaspi.kz/mc/ | 1 | 12 Kaspi cabinet tab (content scripts) + chat read/send | R0185 |  |
| 44 | GET content-autofill.googleapis.com/v1/pages/<id> | 2 | 12 Kaspi cabinet tab (content scripts) + chat read/send | R0186 |  |
| 45 | GET kaspi.kz/mc/invoice/1 | 1 | 12 Kaspi cabinet tab (content scripts) + chat read/send | R0187 |  |
| 46 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/report_client_error | 1 | 15 client error report (licence check fails w/o cache) | R0215 | p_code,p_context,p_version |
| 47 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/ticket_create | 1 | 16 support ticket with diagnostics report + tickets + service status + feedback | R0218 | p_topic,p_message,p_report,p_version |
| 48 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/ticket_seen | 1 | 16 support ticket with diagnostics report + tickets + service status + feedback | R0220 | p_id |
| 49 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/ticket_close | 1 | 16 support ticket with diagnostics report + tickets + service status + feedback | R0221 | p_id |
| 50 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/feedback_submit | 1 | 16 support ticket with diagnostics report + tickets + service status + feedback | R0222 | p_kind,p_score,p_reason,p_comment,p_ticket |
| 51 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/team_invite | 1 | 17 team invite + list + staff code request | R0224 | p_email,p_name,p_shop_ids,p_can_accept |
| 52 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/team_set_enabled | 1 | 17 team invite + list + staff code request | R0225 | p_id,p_enabled |
| 53 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/team_remove | 1 | 17 team invite + list + staff code request | R0226 | p_id |
| 54 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/tg_link_create | 1 | 18 Telegram link/settings/unlink, ads, supporter, referral, plans, invoice | R0229 |  |
| 55 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/tg_settings | 1 | 18 Telegram link/settings/unlink, ads, supporter, referral, plans, invoice | R0230 | p_digest,p_alerts |
| 56 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/tg_unlink | 1 | 18 Telegram link/settings/unlink, ads, supporter, referral, plans, invoice | R0231 |  |
| 57 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/get_ads | 1 | 18 Telegram link/settings/unlink, ads, supporter, referral, plans, invoice | R0233 |  |
| 58 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/ad_track | 2 | 18 Telegram link/settings/unlink, ads, supporter, referral, plans, invoice | R0234 | p_campaign,p_event,p_view |
| 59 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/create_supporter_invoice | 1 | 18 Telegram link/settings/unlink, ads, supporter, referral, plans, invoice | R0238 | p_months,p_phone |
| 60 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/apply_referral_code | 1 | 18 Telegram link/settings/unlink, ads, supporter, referral, plans, invoice | R0241 | p_code |
| 61 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/upgrade_quote | 1 | 18 Telegram link/settings/unlink, ads, supporter, referral, plans, invoice | R0242 | p_stores |
| 62 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/start_trial_boost | 1 | 18 Telegram link/settings/unlink, ads, supporter, referral, plans, invoice | R0243 |  |
| 63 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/cancel_flow | 1 | 18 Telegram link/settings/unlink, ads, supporter, referral, plans, invoice | R0245 | p_reason,p_outcome,p_comment |
| 64 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/resume_subscription | 1 | 18 Telegram link/settings/unlink, ads, supporter, referral, plans, invoice | R0247 |  |
| 65 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/set_my_phone | 1 | 18 Telegram link/settings/unlink, ads, supporter, referral, plans, invoice | R0249 | p_phone |
| 66 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/create_invoice | 1 | 18 Telegram link/settings/unlink, ads, supporter, referral, plans, invoice | R0251 | p_stores,p_months,p_phone |
| 67 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/cancel_supporter | 1 | 18 Telegram link/settings/unlink, ads, supporter, referral, plans, invoice | R0259 |  |
| 68 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/resume_supporter | 1 | 18 Telegram link/settings/unlink, ads, supporter, referral, plans, invoice | R0270 |  |
| 69 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/cancel_my_invoice | 1 | 18 Telegram link/settings/unlink, ads, supporter, referral, plans, invoice | R0272 | p_id |
| 70 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/request_store_addon | 1 | 18 Telegram link/settings/unlink, ads, supporter, referral, plans, invoice | R0274 | p_total_stores |
| 71 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/team_update | 1 | 18 Telegram link/settings/unlink, ads, supporter, referral, plans, invoice | R0276 | p_id,p_name,p_shop_ids,p_can_accept |
| 72 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/team_join | 1 | 22b warehouse computer: owner PIN, staff verify (OTP) + team_join + team_check, packing log | R0305 | p_owner |
| 73 | POST zraktrilvwrfpcbmkqwi.supabase.co/rest/v1/rpc/team_check | 1 | 22b warehouse computer: owner PIN, staff verify (OTP) + team_join + team_check, packing log | R0306 | p_owner |
| 74 | POST zraktrilvwrfpcbmkqwi.supabase.co/auth/v1/logout | 1 | 23 clear cache (ui:clearCache) then sign out | R0320 |  |
