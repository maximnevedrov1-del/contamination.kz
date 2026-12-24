# SaudaPulse — API площадок мира: что проверено и что можно подключить (2026-12-24)

Задача владельца: «найди информацию и не только для Ozon и Wildberries, но и для других мировых маркетплейсов — чтобы программой пользовался весь мир».
Метод: веб-поиск + чтение официальной документации через `curl` (прокси сессии; встроенный WebFetch сеть не использует). Хосты документации добавлены владельцем в сеть сессии (update_environment, подтверждено владельцем). Аккаунты площадок не использовались: **ничего не проверено на реальных данных** (FND-141).

## Что подтверждено официальной документацией
| Площадка | Подтверждено (источник) | Чего не хватало коннектору → сделано (D-096) |
|---|---|---|
| **Shopify** (Admin REST) | Заголовок `X-Shopify-Access-Token`; путь `/admin/api/{версия}/orders.json` (в примерах 2026-10); `status=any`, `created_at_min/max` (ISO 8601), `limit` ≤ 250 (по умолчанию 50), `fields=`; поля `financial_status`, `cancelled_at`, `total_price`, `line_items[].sku/title/quantity/price`, `shipping_address.city`. **REST помечен legacy с 1.10.2024** (новые публичные приложения — только GraphQL; собственные/старые приложения REST продолжают) — https://shopify.dev/docs/api/admin-rest/latest/resources/order | курсорная пагинация по заголовку `Link` (фильтры только в первом запросе — по сообщениям сообщества) → `pageMode: link`; постоянные параметры → `staticParams`; адрес магазина вводит продавец |
| **Yandex Market** | `POST https://api.partner.market.yandex.ru/v2/campaigns/{campaignId}/stats/orders`; заголовок `Api-Key` (или OAuth); тело `dateFrom/dateTo` (`YYYY-MM-DD`), `statuses`; query `limit` ≤ 200 и `page_token`; ответ `result.orders[]` (`id`, `creationDate`, `status`, `deliveryRegion.name`, `items[]`: `shopSku`, `offerName`, `count`, `prices[].costPerItem`), `result.paging.nextPageToken`; список статусов; лимит 10 000 запросов/час; данные с задержкой до 40 мин — https://yandex.com/dev/market/partner-api/doc/en/reference/orders-stats/getOrdersStats | токен-пагинация `pageMode: token`, дата `YYYY-MM-DD`, `campaignId` в пути |
| **Trendyol** | `GET https://apigw.trendyol.com/integration/order/sellers/{sellerId}/orders`; HTTP Basic; `startDate/endDate` int64 (мс), `page/size`; ответ `content[]`: `orderNumber`, `grossAmount`, `orderDate` (мс), `lines[]` (`merchantSku`, `sku`, `productName`, `quantity`), `shipmentAddress` — https://developers.trendyol.com/v3.0/reference/getshipmentpackages | **не добавлен:** по сообщениям поиска обязателен свой `User-Agent`, а браузер запрещает расширению его менять — нужна проверка на живом аккаунте |
| **Mercado Libre** | `GET https://api.mercadolibre.com/orders/search?seller=ID&order.date_created.from=…`; `Authorization: Bearer`; ответ `results[]`, `paging{total,offset,limit}`; фильтры по статусу и датам — https://developers.mercadolibre.com.ar/en_us/manage-sales | **не добавлен:** токен OAuth короткоживущий (срок на странице не найден), нужен механизм обновления токена (refresh) — следующая функция коннектора |

## Не удалось прочитать (антибот/доступ) — только по веб-поиску, не проверено
- **Wildberries** (dev.wildberries.ru отвечает 498 на автоматические запросы): из поиска — `GET /api/v1/supplier/orders`, `dateFrom`, `flag`, лимит 1 запрос/мин, хранение 90 дней, заказ определяется по `srid`; поле `isCancel` в найденных источниках не описано.
- **Ozon** (docs.ozon.ru не открылся): `POST /v3/posting/fbs/list`; сообщается, что у части методов `offset` отключается в пользу `last_id` — для этого метода **не подтверждено**.
- **eBay** (403), **Amazon SP-API** (хост документации не разрешён прокси), **Walmart, Etsy, Allegro** — не читались. По общеизвестному: у eBay, Mercado Libre, Allegro, Etsy, Walmart, Amazon токены OAuth с коротким сроком → нужен refresh.

## Что добавлено в продукт (D-096)
Пресеты **Shopify**, **WooCommerce**, **Yandex Market** к уже имеющимся Ozon и Wildberries; режимы пагинации `link` и `token`; постоянные параметры запроса; HTTP Basic из «ключ:секрет»; время без зоны как UTC. WooCommerce (`/wp-json/wc/v3/orders`, Basic с consumer key/secret, `after/before/per_page/page`) написан по общеизвестной документации — **страница не читалась**.
Приватность: у Shopify и WooCommerce запрашиваются только нужные поля (`fields`/`_fields`), без e-mail и телефона покупателя; из адреса берётся только город.

## Добавлено позже (D-097)
Обновление OAuth-токенов (refresh_token) и пресеты Mercado Libre, eBay, Allegro, Amazon SP-API — по документации из поиска и общеизвестным данным, страницы eBay/Amazon не читались. Etsy (суммы как целое + divisor) и Walmart (client credentials, свои заголовки) не добавлены.

## Следующие шаги (не сделаны)
1. Etsy, Walmart; проверка OAuth-пресетов на реальных приложениях.
2. Проверка пресетов на реальных токенах только на чтение (FND-141): Shopify, WooCommerce, Yandex Market, Ozon, Wildberries.
3. Платформы с подписью запросов (Shopee, Lazada, Coupang, Rakuten) — отдельная работа.
4. Для «всего мира»: ярлыки валют и налогов в финансах, перевод Trust-страниц (FND-139).
