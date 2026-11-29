# Репетиция обновления БД на ветке Supabase — 2026-11-29

Ветка: `rehearsal-035-041`, project ref `bylkjnvhumbulusxsnvl` (пустая, реальных данных нет). Боевой проект `zraktrilvwrfpcbmkqwi` использовался только для чтения метаданных (список функций и таблиц; строки данных не читались). Инструмент: Supabase MCP (`apply_migration`, `execute_sql`, `list_migrations`, `get_advisors`). Версия кода: HEAD `87f19da` (файлы `kaspi-seller-hub/billing/supabase/*.sql`). Ветка работает на PostgreSQL 17.12; локальные тесты (T-071) шли на 16.15; версия боевой БД: not recorded. Ключи и секреты в отчёт не включены.

Тест: `T-075` в `TEST-REGISTRY.md`. Находка: `FND-136`.

## 1. Что было применено и в каком порядке

Исходное состояние ветки: история 001–018, 024 + 019–023, 025–029, 035–041 (без ошибок). Не хватало 030–033.

| # | Миграция (имя в истории ветки) | Результат |
|---|---|---|
| 1 | `030_audit_fixes` | OK. Комментарии вырезаны, SQL тот же |
| 2 | `031_phone_verified` | OK |
| 3 | `032_support_bot` (47 КБ, 21 строка FAQ) | OK (без комментариев ~44 КБ) |
| 4 | `033_bot_faq_chat_arg` | OK |
| 5 | `035_free_access_rerun` | OK (патчи `get_license`, `bot_jobs`, `enqueue_retention_nudges` через `pg_get_functiondef` сработали ровно один раз) |
| 6 | `036_supporter_rerun` | Первая попытка: `Bad Gateway`, «исход неизвестен». Проверка `list_migrations` показала, что записи нет: транзакция не применилась. Повтор того же SQL — OK |
| 7 | `grants` (grants.sql последним) | OK, без ошибок |

Ошибок SQL: 0. Единственный сбой — транзиентный 502 шлюза MCP (после него несколько секунд не отвечали и `execute_sql`/`list_migrations`). Вопросов подтверждения («server asked the user a question») не было ни разу. Миграции 037–041 не перезапускались: ни одна из них не переопределяет и не патчит `payment_received`, `get_license`, `create_invoice`, `cancel_flow`, `ops_digest`, `bot_jobs` (проверено поиском по файлам), регрессий проверка не показала.

Порядок 035/036 → 030–033 → повтор 035/036 нужен только на ветке (там 030–033 отсутствовали). На боевой базе 030–033 уже есть, поэтому порядок прогона там просто 035…041.

## 2. Проверки на ветке

| Проверка | Результат |
|---|---|
| Все сигнатуры функций, названные в `grants.sql` (127, включая `custom_access_token_hook`), через `to_regprocedure` | 127 из 127 существуют, пропущенных нет |
| Таблиц в `public` | 43 (прод до 035–041: 31; разница +12 = `ad_campaigns, ad_config, ad_event_seen, ad_rate, ad_reach, ad_stats, referral_attempts, referral_devices, referral_events, support_config, support_contributions, supporter_config`) |
| Функций в `public` | 180 (прод: 129). В проде нет на ветке только `apply_referral_code(text)`: заменена версией `(text,text)` из 040. Остальные 51 функция новые (реклама, поддержка, supporter, самообслуживание, реферальные) |
| RLS на всех таблицах `public` | да, таблиц без RLS нет |
| `SECURITY DEFINER` без `search_path` | 0 |
| anon может выполнять | ровно `get_service_status`, `health` |
| Табличные права клиентов | только `SELECT` на `accounts` + колонки `invoices`, `referral_events` |
| `payment_*`, `ops_digest`, `purge_expired`, `bot_*` недоступны клиентам | 0 нарушений |
| Функции 041 (`export_my_data`, `delete_my_account`, `delete_my_price_feeds`, `can_delete_feed`) только для authenticated | 4 из 4 |
| Политика удаления прайс-листа использует `can_delete_feed` | да |
| Публичный бакет только `pricelists` | да |
| Патчи: `bot_jobs` содержит `free_access_off`; `ensure_renewal_invoice` и `get_license` исключают `supporter`; `get_license` содержит `free_access` и `phone_verified`; `create_invoice` (M-2, `kind <> 'supporter'`); `cancel_flow` (60 дней); `payment_received` (путь с подтверждённым телефоном) | все присутствуют |

Это логика `tests/sql/grants_check.sql` (10 проверок) выполнена через `execute_sql`: все PASS (проверка `anon`/колонок/ролей идентична файлу; запрос составлен вручную, не запуском файла).

## 3. Советники безопасности (get_advisors, security)

- `rls_enabled_no_policy` — INFO, 39 таблиц: RLS включена, политик нет (сознательно: доступ только через функции SECURITY DEFINER; клиентские права отозваны).
- `anon_security_definer_function_executable` — WARN, 1: `get_service_status()` (задумано).
- `authenticated_security_definer_function_executable` — WARN, 103: клиентские RPC из `grants.sql` (задумано; внутри `is_admin()`/`auth.uid()`).
- Других находок, ERROR-уровня и «mutable search_path», нет.

## 4. Отличия от ожиданий

1. Функций 180, а не «129 + новые»: `apply_referral_code(text)` ушла (заменена перегрузкой из 040). На проде 040 должна сделать то же; сверить после прогона.
2. Расхождение истории миграций (FND-136) подтверждено: ветка из истории прода неполна, поэтому нужны ручные 019–029 и повторы 035/036.
3. Транзиентный 502 при применении 036 (см. §1). Для боевого прогона: после любой неоднозначной ошибки сначала `list_migrations`, потом повтор (миграции идемпотентны и в транзакции).
4. Ветка на PG17, тесты на PG16, прод: not recorded. Сверить версию перед прогоном.
5. Данных на ветке нет, поэтому поведение на реальных строках (например, `payment_events`, `invoices`, `price_feeds` в 041, ограничения `not valid`) не проверено.

## 5. Демо (расширение на репетиционной ветке)

Вход расширения: e-mail + одноразовый код (`/auth/v1/otp`, `/auth/v1/verify`), капча Turnstile. Письма на ветке не получить, поэтому в демо-копии (только в scratchpad, не в git) сделано:

- `supabaseUrl`/anon-ключ ветки в `shared/billing-config.js`; `licenseKeys: []` (у ветки свой ключ подписи; извне ветка из песочницы недоступна, JWKS получить не удалось), капча выключена;
- для e-mail `demo@saudapulse.test` код = тестовый пароль, запрос идёт на `/auth/v1/token?grant_type=password` (патч `background/billing.js`; для остальных e-mail поведение прежнее).

На ветке: пользователь `demo@saudapulse.test` (создан через схему `auth` с bcrypt-паролем, подтверждён, добавлен в `admins`), `ad_config.ads_enabled = true`, одна внутренняя текстовая кампания (id 1, статус `active`; хост `saudapulse.kz` из белого списка внутренних хостов, картинок нет). Проверено в БД под этим пользователем: `get_ads()` возвращает 1 объявление, `get_license` показывает `free_access = true`, `store_limit = 50`.

Не проверено: сам вход в Chrome и запрос к `/auth/v1/token` (из песочницы нет сети до ветки: прокси даёт 403). Проверена только логика патча (тест с подменой `fetch`) и целостность файлов манифеста. Если вход не пройдёт, первая гипотеза: на ветке выключен провайдер e-mail/пароль или у пользователя не те служебные поля в `auth.users`.

Архив: `/tmp/claude-0/-home-user-contamination-kz/2a8d4e10-41e9-587d-9148-761d10d4299b/scratchpad/saudapulse-branch-demo.zip` (внутри `README-RU.txt`). В git не добавлялся.

## 6. Чек-лист боевого прогона (по порядку)

1. Окно работ, уведомить владельца; режим «только чтение» для админки на время прогона.
2. Резервная копия боевой БД (Supabase: Database → Backups, Point-in-time или `pg_dump`); записать время копии. Без подтверждённой копии не продолжать.
3. Сверить версию Postgres боевой БД; `list_migrations` на проде и сравнить со списком репозитория (FND-136): убедиться, что 030–033 уже есть и объекты 019–029 на месте.
4. Выключить автоплатежи (`supporter_config.payments_enabled` по умолчанию `false`) и убедиться, что платёжный вебхук/бот не вызывает `payment_received` в момент миграций.
5. Применить по очереди, после каждой проверять результат и `list_migrations`: `035_free_access`, `036_supporter`, `037_advertising`, `038_ad_analytics` (может запросить подтверждение из-за `drop function ad_record`: подтверждает владелец), `039_voluntary_support`, `040_referral_attribution`, `041_self_service_data`.
6. Применить `grants.sql` последним.
7. Пост-проверки (как в §2): `to_regprocedure` по списку `grants.sql`; таблиц 43, функций 180; RLS везде; `grants_check.sql` логика; `get_advisors` (ожидание: как §3); `get_license`/`get_entitlements` для тестового аккаунта; `get_ads()` пуст при `ads_enabled = false`.
8. Деплой расширения/сайта только после зелёных пост-проверок (деплой не входит в этот чек-лист и не выполняется автоматически).
9. Откат: схема не откатывается автоматически (DDL + патчи через `pg_get_functiondef`). Откат = восстановление из резервной копии п.2 (потеря данных после копии) либо точечно: старые версии функций из репозитория (`git show <commit>:…/0NN_*.sql`), `drop table` новых таблиц 037–041 (пока пусты), вернуть `apply_referral_code(text)` из 019. Решение об откате принимает владелец.
10. Записать результат в `TEST-REGISTRY.md` и закрыть `FND-136`.

## 7. Go / No-go

**GO с условиями** для боевого прогона 035…041 + grants.sql: все 8 шагов репетиции прошли без SQL-ошибок, объекты и привилегии совпали с ожиданиями, советники без неожиданных находок. Условия: резервная копия (п.2), сверка истории и версии Postgres (п.3), подтверждение `drop function ad_record` владельцем (п.5). Не закрыто: поведение на реальных данных и вход в демо-расширение (см. §4, §5).
