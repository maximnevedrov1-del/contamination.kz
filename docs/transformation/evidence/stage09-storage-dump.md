# Local storage dump

## Dump A: end of use, signed in

chrome.storage.local keys: 34; chrome.storage.session keys: 7; localStorage keys (extension origin): 0
IndexedDB databases (extension origin): [{"name":"ksh-secrets","version":1}]
Cache Storage: []
IDB ksh-secrets/keys/apiTokens: {"type":"[object CryptoKey]","extractable":false,"algorithm":"AES-GCM"}

### chrome.storage.local (plaintext JSON scan)

| key | size (chars) | canaries present |
|---|---|---|
| ksh.ads | 80 | - |
| ksh.apiTokens | 101 | STORE_ID_FROM_TOKEN |
| ksh.catalog | 488 | PRODUCT_NAME, SKU, PRICE_987654, PURCHASE_COST_123456, SUPPLIER, CATEGORY_DESC, STORE_ID_FROM_TOKEN |
| ksh.chat | 493 | BUYER_NAME, BUYER_PHONE, CHAT_TEXT |
| ksh.contentCache | 261 | - |
| ksh.costs | 45 | SKU, PURCHASE_COST_123456 |
| ksh.dataVersion | 1 | - |
| ksh.entitlements | 87 | - |
| ksh.errorLog | 314 | BUYER_NAME |
| ksh.feeds | 375 | STORE_NAME, STORE_ID_FROM_TOKEN |
| ksh.funnelSent | 76 | - |
| ksh.imports | 239 | SKU, STORE_ID_FROM_TOKEN |
| ksh.inv.api-b5c0f76781866516::777000111 | 429 | ORDER_CODE, STORE_ID_FROM_TOKEN |
| ksh.inv.api-b5c0f76781866516::777000112 | 429 | ORDER_CODE, STORE_ID_FROM_TOKEN |
| ksh.invIndex | 249 | ORDER_CODE, STORE_ID_FROM_TOKEN |
| ksh.langSynced | 14 | - |
| ksh.lastSync | 13 | - |
| ksh.lastUser | 11 | - |
| ksh.license | 484 | OWNER_EMAIL |
| ksh.loginAt | 13 | - |
| ksh.onboarding | 23 | - |
| ksh.photoFinder | 217 | SKU |
| ksh.photos | 298 | SKU |
| ksh.session | 242 | OWNER_EMAIL |
| ksh.settings | 941 | STORE_NAME, TOKEN_SHA256, STORE_ID_FROM_TOKEN |
| ksh.snap.1001 | 9885 | BUYER_NAME, BUYER_PHONE, PRODUCT_NAME, SKU, STORE_NAME, CHAT_TEXT |
| ksh.snap.api-b5c0f76781866516 | 4866 | PRODUCT_NAME, SKU, ORDER_CODE, PRICE_987654, PRICE_456789, STORE_NAME, REVENUE_SUM, STORE_ID_FROM_TOKEN |
| ksh.snapIndex | 31 | STORE_ID_FROM_TOKEN |
| ksh.staffRoster | 475 | STAFF_NAME_EMAIL |
| ksh.support | 136 | - |
| ksh.supportCfg | 71 | - |
| ksh.tg | 76 | - |
| ksh.tickets | 168 | TICKET_TEXT |
| ksh.usage | 136 | - |

### chrome.storage.session

| key | size | canaries |
|---|---|---|
| ksh.deadlineNotified | 659 | ORDER_CODE, STORE_ID_FROM_TOKEN |
| ksh.feedbackDue | 31 | - |
| ksh.health | 48 | - |
| ksh.ownerUnlocked | 23 | - |
| ksh.printQueue | 57 | ORDER_CODE, STORE_ID_FROM_TOKEN |
| ksh.registry | 2 | - |
| ksh.serviceStatus | 44 | - |

### localStorage

(empty)

### Kaspi API token at rest

`ksh.apiTokens` = {"api-b5c0f76781866516":"enc1:4eYvNSX_E9DGSMb4:FqnayhT2mnCahmxGi8BzfhHhZNPZElITCwZDkGZkpUVxjvWSjnGe"}

- plaintext KASPI_TOKEN canary anywhere in chrome.storage.local: no; in chrome.storage.session: no
- value format enc1:<iv>:<ciphertext> (AES-GCM; key = non-extractable CryptoKey in IndexedDB ksh-secrets): yes
- last 4 chars in plaintext (settings store.api.last4): yes
- SHA-256 token hash stored in plaintext (store.api.tokenHash): yes
- Supabase session tokens (ksh.session) in plaintext: PRESENT: ["access_token","email","expires_at","refresh_token","user_id"]
- ksh.snapshots (order/customer cache) present: ksh.snap.1001, ksh.snap.api-b5c0f76781866516, ksh.snapIndex

## Dump B: after clear cache + sign out

chrome.storage.local keys: 23; chrome.storage.session keys: 7; localStorage keys (extension origin): 0
IndexedDB databases (extension origin): [{"name":"ksh-secrets","version":1}]
Cache Storage: []
IDB ksh-secrets/keys/apiTokens: {"type":"[object CryptoKey]","extractable":false,"algorithm":"AES-GCM"}

### chrome.storage.local (plaintext JSON scan)

| key | size (chars) | canaries present |
|---|---|---|
| ksh.apiTokens | 101 | STORE_ID_FROM_TOKEN |
| ksh.catalog | 488 | PRODUCT_NAME, SKU, PRICE_987654, PURCHASE_COST_123456, SUPPLIER, CATEGORY_DESC, STORE_ID_FROM_TOKEN |
| ksh.contentCache | 261 | - |
| ksh.costs | 45 | SKU, PURCHASE_COST_123456 |
| ksh.dataVersion | 1 | - |
| ksh.errorLog | 314 | BUYER_NAME |
| ksh.feeds | 375 | STORE_NAME, STORE_ID_FROM_TOKEN |
| ksh.funnelSent | 76 | - |
| ksh.imports | 239 | SKU, STORE_ID_FROM_TOKEN |
| ksh.inv.api-b5c0f76781866516::777000111 | 429 | ORDER_CODE, STORE_ID_FROM_TOKEN |
| ksh.inv.api-b5c0f76781866516::777000112 | 429 | ORDER_CODE, STORE_ID_FROM_TOKEN |
| ksh.invIndex | 249 | ORDER_CODE, STORE_ID_FROM_TOKEN |
| ksh.langSynced | 14 | - |
| ksh.lastUser | 11 | - |
| ksh.onboarding | 23 | - |
| ksh.photoFinder | 217 | SKU |
| ksh.photos | 298 | SKU |
| ksh.settings | 941 | STORE_NAME, TOKEN_SHA256, STORE_ID_FROM_TOKEN |
| ksh.staffRoster | 475 | STAFF_NAME_EMAIL |
| ksh.support | 136 | - |
| ksh.tg | 76 | - |
| ksh.tickets | 168 | TICKET_TEXT |
| ksh.usage | 136 | - |

### chrome.storage.session

| key | size | canaries |
|---|---|---|
| ksh.deadlineNotified | 659 | ORDER_CODE, STORE_ID_FROM_TOKEN |
| ksh.feedbackDue | 31 | - |
| ksh.health | 48 | - |
| ksh.ownerUnlocked | 23 | - |
| ksh.printQueue | 57 | ORDER_CODE, STORE_ID_FROM_TOKEN |
| ksh.registry | 2 | - |
| ksh.serviceStatus | 44 | - |

### localStorage

(empty)

### Kaspi API token at rest

`ksh.apiTokens` = {"api-b5c0f76781866516":"enc1:4eYvNSX_E9DGSMb4:FqnayhT2mnCahmxGi8BzfhHhZNPZElITCwZDkGZkpUVxjvWSjnGe"}

- plaintext KASPI_TOKEN canary anywhere in chrome.storage.local: no; in chrome.storage.session: no
- value format enc1:<iv>:<ciphertext> (AES-GCM; key = non-extractable CryptoKey in IndexedDB ksh-secrets): yes
- last 4 chars in plaintext (settings store.api.last4): yes
- SHA-256 token hash stored in plaintext (store.api.tokenHash): yes
- Supabase session tokens (ksh.session) in plaintext: absent
- ksh.snapshots (order/customer cache) present: no

