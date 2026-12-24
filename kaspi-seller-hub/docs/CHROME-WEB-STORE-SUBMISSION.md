# Публикация в Chrome Web Store: что вставлять в форму

Тексты на английском готовы к вставке (форма CWS на английском). Всё взято из `legal/privacy.html` и релизного манифеста (`node tools/build-release.mjs` → `dist/kaspi-seller-hub/manifest.json`). Политика конфиденциальности: **https://saudapulse.kz/privacy**

Релизный манифест: permissions `tabs`, `storage`, `unlimitedStorage`, `notifications`, `alarms`; hosts `https://kaspi.kz/*`, `https://mc.shop.kaspi.kz/*`, `https://idmc.shop.kaspi.kz/*` (подстановочный `*.kaspi.kz` удалён). `activeTab` убран (в коде не используется); `scripting`, content scripts, localhost и `file:` релизная сборка вырезает.

## 1. Single purpose

```
SaudaPulse helps a Kaspi.kz seller manage their own store in one dashboard: view orders, returns, catalog, prices, stock, costs, chat messages and print waybills, across several stores. All features serve this single purpose.
```

## 2. Permission justifications

**tabs**
```
Used to find and focus the seller's already open Kaspi.kz Merchant Cabinet tabs, to open the extension's own dashboard/print pages in a tab, and to detect when a tab leaves kaspi.kz (tabs.onUpdated URL change) so we stop treating it as a store tab. We do not read tab content or browsing history of other sites.
```

**storage**
```
Stores settings, cached store data (orders, catalog) and the Kaspi API token (encrypted with AES-GCM, non-extractable key) locally in the browser.
```

**unlimitedStorage**
```
Cached order/catalog data and product photos for sellers with large catalogs can exceed the default 10 MB quota. All data stays on the user's device.
```

**notifications**
```
Shows desktop notifications about new orders and urgent events (opt-in settings).
```

**alarms**
```
Schedules periodic background sync of orders and reminders in the Manifest V3 service worker.
```

**Host permission `https://kaspi.kz/*`**
```
The extension calls the Kaspi Merchant API (https://kaspi.kz/shop/api/v2 and /shop/api/products) on behalf of the seller, using the seller's own API token, to read orders, catalog and update prices/stock, and opens the seller's cabinet pages (https://kaspi.kz/mc/). No other site is accessed.
```

**Host permission `https://mc.shop.kaspi.kz/*`**
```
The Kaspi Merchant Cabinet host. Needed to recognise the seller's open cabinet tab and to link to cabinet pages from the extension.
```

**Host permission `https://idmc.shop.kaspi.kz/*`**
```
The Kaspi Merchant Cabinet login (identity) host. Needed only to detect that the seller is on the login page, so the extension can show a "sign in to the cabinet" hint instead of failing silently.
```
Заметка: подстановочный `https://*.kaspi.kz/*` удалён из `host_permissions`, `content_scripts.matches`, `tabMatchPatterns`, CSP `connect-src` и запроса разрешений в дашборде; остались три точных хоста. Токен X-Auth-Token отправляется только на origin `https://kaspi.kz`. Картинки товаров: `img-src https://*.cdn-kaspi.kz` (только изображения, не host permission).

### Marketplace API connector (D-093, FND-140)
**Optional host permission `https://*/*` (requested at runtime, never granted at install)**
```
Lets the seller connect the API of ANY marketplace they sell on (Kaspi, Ozon, Wildberries, Amazon or another) in Settings. When the seller enters the platform's API address and token, Chrome shows its own permission prompt for that single origin; nothing is requested at install and no site is contacted before the seller confirms. The extension only sends GET requests with the seller's own token to that address to read order status, runs no remote code and copies no buyer personal data.
```
Заметка: в релизной сборке CSP `connect-src` теперь `'self' https: <supabase>` (раньше только Kaspi), иначе подключённая площадка блокировалась бы CSP. Токены не-Kaspi площадок хранятся отдельным зашифрованным ключом `ksh.marketTokens`. В анкете CWS «Website content / Authentication» остаются «Yes»; в `legal/privacy.html` нужно упомянуть, что по желанию продавца запросы уходят на API выбранной им площадки (шаг 2 в `16-publication-order.md`).

**externally_connectable (`https://saudapulse.kz/*`, `https://www.saudapulse.kz/*`)**
```
Lets only the SaudaPulse website send two messages to the extension: PING (returns the version) and OPEN_DASHBOARD (opens or focuses the user's own dashboard tab). No page data is read and nothing is transferred; any other origin or message type is rejected.
```


**Remote code: No.** Весь код в пакете, `script-src 'self'`, нет `eval`/`new Function` (CI это проверяет). Отметить «No, I am not using remote code».

## 3. Privacy practices (Data usage)

Правило: «collected» = передаётся с устройства на наш сервер (или через наш прокси). **Таблица исправлена 2026-11-30** по аудиту приватности (FND-050): прежняя версия отвечала «Нет» для Authentication и Website content, а это неточно. Ответы должны совпадать с таблицей данных на лендинге и с Центром доверия (`/trust/`); при расхождении правим документы, а не форму.

| Категория в форме | Отметить? | Почему |
|---|---|---|
| Personally identifiable information | **Да** | email (аккаунт, коды входа), телефон (если указан), имена участников команды |
| Health information | Нет | не собираем |
| Financial and payment information | **Да** | при включённой сводке Telegram на наш сервер и в Telegram уходят сумма выручки за день и число заказов; данные карт мы не получаем; приём платежей в этой версии выключен |
| Authentication information | **Да** | email-коды и сессия входа в аккаунт SaudaPulse. Токен Kaspi API расширение отправляет только на kaspi.kz; исключения: перенос на телефон идёт через наш проходной узел (relay), а файл/QR для упаковщика содержат ключ доступа к магазину |
| Personal communications | **Да** | тексты обращений в поддержку (по умолчанию к обращению прикладывается технический отчёт). Чат покупателей Kaspi остаётся в браузере |
| Location | Нет | геолокацию не используем; IP фиксируется только в журнале согласий |
| Web history | Нет | историю не читаем |
| User activity | **Да** | счётчики использования и ошибок с идентификатором аккаунта; в них может оказаться текст, который пользователь вводит в приложении |
| Website content | **Да** | при включённой автозагрузке прайс-листа на нашем сервере создаётся файл с названиями, брендами, ценами и остатками (доступен по секретной публичной ссылке без срока хранения; пользователь может удалить его в «Мои данные»). Заказы и данные покупателей остаются в браузере |

Пояснение к «Personally identifiable information»: email, телефон, имена участников команды. Используются для аккаунта; не продаются.

Три сертификации (поставить все три галочки):
- I do not sell or transfer user data to third parties, outside of the approved use cases (хостинг Supabase, Telegram по желанию пользователя, сервис отправки писем: это обработчики).
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

## 4. Instructions for reviewers (шаблон)

Демо-режим (`demo/` + `localhost`/`file:`) в релизную сборку **не входит**: его вырезает `build-release.mjs`. Ревьюер без кабинета Kaspi в расширении ничего не увидит, поэтому нужны видео и тестовые доступы.

```
SaudaPulse is a tool for Kaspi.kz sellers; most features need a Kaspi Merchant Cabinet account and API token, which reviewers normally do not have.

1. Video walkthrough of all features with a real (anonymised) store: <вставьте ссылку на видео>
2. Test account: <вставьте email тестового аккаунта SaudaPulse; вход по коду на email, поэтому приложите способ получить код, например общий ящик>. Test Kaspi store access: <вставьте, если есть тестовый кабинет Kaspi, иначе удалите строку>.
3. How to use: install, click the extension icon, open the dashboard, sign in with email (a one-time code is sent), connect a store (Kaspi API token) and press Refresh.
4. The extension reads data only from kaspi.kz and our backend (Supabase, EU). Privacy policy: https://saudapulse.kz/privacy
5. Support: Telegram @SaudaPulse
```

К заполнению владельцем: ссылка на видео (поле выше), тестовый аккаунт (создать заранее и держать подписку активной), способ получения кода входа для ревьюера.

## 5. Советы по карточке

- Не использовать логотип и товарный знак Kaspi в иконке, скриншотах и названии. Название «SaudaPulse», не «Kaspi …».
- В описании и на сайте: «Не аффилирован с Kaspi.kz и не одобрен им. Kaspi — товарный знак его владельца» (EN: «Not affiliated with, endorsed by or sponsored by Kaspi.kz. Kaspi is a trademark of its owner.»).
- Скриншоты 1280x800 на демо-данных, без реальных клиентов, телефонов и адресов.
- Описание: что делает, какие данные хранятся локально, что уходит на сервер (кратко, как в политике); ссылка на политику и контакты поддержки.
- Версия в `manifest.json` выше предыдущей; перед отправкой прогнать `node tools/build-release.mjs` и загружать `dist/kaspi-seller-hub-<версия>.zip`.

## 6. Тексты карточки (черновик для вставки; проверить перед отправкой)

**Название:** SaudaPulse

**Short description (EN, ≤132):** Free dashboard for Kaspi.kz sellers: orders, packing, waybills and profit from several stores in one window.

**Краткое описание (RU):** Бесплатный кабинет для продавцов Kaspi.kz: заказы, сборка, накладные и прибыль по нескольким магазинам в одном окне.

**Detailed description (EN):**
```
SaudaPulse is a free tool for sellers on Kaspi.kz. It puts the orders of several stores in one window and helps with daily work:
- orders, returns, cancellations and chat in one list;
- packing queue with a lock against double packing, batch printing of waybills, optional parcel photos stored on your computer only;
- sales analytics: revenue, average order, return rate, estimated profit and margin from the costs you enter, hourly sales heatmap, month-end forecast, payout calendar;
- quality-index monitor (an estimate: Kaspi does not publish its formula) and reminders about unanswered chats;
- price-list export and stock tracking.

Free: all released features are free. Optional voluntary support via Kaspi QR; it unlocks nothing.

Your data: orders, buyer data and costs are processed in your browser. The Kaspi API token is sent only to kaspi.kz; exceptions are moving a store to a phone (through our relay) and the packer file/QR, which contain store access. Our server stores your account, usage and error statistics, and, if you turn it on, the price-list file and the Telegram summary. You can export or delete your data in Settings. Full table: https://saudapulse.kz/trust/ and the privacy policy.

Independent service, not affiliated with, endorsed by or sponsored by Kaspi.kz. Kaspi is a trademark of its owner.
```

**Подробное описание (RU):** то же по смыслу; взять формулировки из таблицы данных на лендинге (`#privacy`) и из `/trust/`, не усиливать (никаких «данные никогда не покидают устройство»).

**Что владельцу сделать до отправки:** (1) создать тестовый аккаунт для ревьюера (вход по коду на email, нужен общий ящик) и записать видео работы на анонимизированном магазине; (2) снять скриншоты 1280x800 на демо-данных (демо-расширение собирается из `tests/e2e/mockapi.js`); (3) убедиться, что `https://saudapulse.kz/privacy` и `/trust/` опубликованы (политика всё ещё требует обновления юристом, FND-027/FND-050); (4) версия в `manifest.json` выше опубликованной (0.1.3 ещё не публиковалась); (5) загрузить `dist/kaspi-seller-hub-0.1.3.zip`.
