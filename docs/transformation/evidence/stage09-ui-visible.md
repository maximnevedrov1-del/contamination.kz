# Canaries visible in the dashboard DOM per page (data shown to the user on this device) and in local files

| page / local artefact | canaries present |
|---|---|
| account (logged out) | - |
| home | STORE_NAME |
| orders | ORDER_CODE, STORE_NAME |
| returns | STORE_NAME |
| refusals | ORDER_CODE, STORE_NAME |
| payments | STORE_NAME |
| analytics | PRODUCT_NAME, SKU, STORE_NAME |
| products | PRODUCT_NAME, SKU, STORE_NAME |
| catalog | STORE_NAME |
| chat | STORE_NAME |
| settings | STORE_NAME |
| account | STORE_NAME, OWNER_EMAIL |
| help | STORE_NAME |
| products (after cost) | PRODUCT_NAME, SKU, STORE_NAME |
| analytics (with costs) | PRODUCT_NAME, SKU, STORE_NAME |
| ui:diagnostics text (local, goes into ticket) | BUYER_NAME |
| ui:backupExport JSON (local file the user downloads) | BUYER_NAME, BUYER_PHONE, PRODUCT_NAME, SKU, ORDER_CODE, PRICE_987654, PRICE_456789, PURCHASE_COST_123456, SUPPLIER, STORE_NAME, REVENUE_SUM, CHAT_TEXT, CATEGORY_DESC, STORE_ID_FROM_TOKEN |
| ui:spbackupExport file (encrypted .spbackup) | - |
