# Profile directory grep

A = copy of the profile taken while signed in (152 files); B = profile after clear cache + sign-out + browser closed (269 files). Searched as UTF-8 and UTF-16LE. LevelDB .ldb tables may be Snappy-compressed (absence there is weaker evidence); positive controls: STORE_NAME / SKU are plaintext in chrome.storage and are found in the LevelDB write-ahead .log.

| probe | A: files containing it | B: files containing it |
|---|---|---|
| KASPI_TOKEN (`CANARY-KASPI-TOKEN-0001`) | not found | not found |
| TOKEN_SHA256 (`b5c0f767818665167c0e083efe0fdf786a73`) | Default/Local Extension Settings/abobdpcniejiccadlefaamkdfjgboedb/000003.log [utf8] | Default/Local Extension Settings/abobdpcniejiccadlefaamkdfjgboedb/000003.log [utf8] |
| STORE_NAME (`CANARY-STORE`) | Default/History [utf8]<br>Default/History-journal [utf8]<br>Default/Local Extension Settings/abobdpcniejiccadlefaamkdfjgboedb/000003.log [utf8]<br>Default/Sessions/Session_13440355894044893 [utf16le]<br>Default/Sessions/Tabs_13440355972163401 [utf16le] | Default/History [utf8]<br>Default/Local Extension Settings/abobdpcniejiccadlefaamkdfjgboedb/000003.log [utf8]<br>Default/Sessions/Session_13440355894044893 [utf16le]<br>Default/Sessions/Tabs_13440355972163401 [utf16le] |
| BUYER_NAME_prefix (`CANARY-BUYER-`) | Default/Local Extension Settings/abobdpcniejiccadlefaamkdfjgboedb/000003.log [utf8] | Default/Local Extension Settings/abobdpcniejiccadlefaamkdfjgboedb/000003.log [utf8] |
| BUYER_NAME_cyr (`ИВАНОВ`) | Default/Local Extension Settings/abobdpcniejiccadlefaamkdfjgboedb/000003.log [utf8] | Default/Local Extension Settings/abobdpcniejiccadlefaamkdfjgboedb/000003.log [utf8] |
| PRODUCT_NAME (`CANARY-PRODUCT-`) | Default/Local Extension Settings/abobdpcniejiccadlefaamkdfjgboedb/000003.log [utf8] | Default/Local Extension Settings/abobdpcniejiccadlefaamkdfjgboedb/000003.log [utf8] |
| SKU (`CANARY-SKU-`) | Default/Local Extension Settings/abobdpcniejiccadlefaamkdfjgboedb/000003.log [utf8] | Default/Local Extension Settings/abobdpcniejiccadlefaamkdfjgboedb/000003.log [utf8] |
| SUPPLIER (`CANARY-SUPPLIER`) | Default/Local Extension Settings/abobdpcniejiccadlefaamkdfjgboedb/000003.log [utf8] | Default/Local Extension Settings/abobdpcniejiccadlefaamkdfjgboedb/000003.log [utf8] |
| PURCHASE_COST_in_costs (`"CANARY-SKU-1":123456`) | Default/Local Extension Settings/abobdpcniejiccadlefaamkdfjgboedb/000003.log [utf8] | Default/Local Extension Settings/abobdpcniejiccadlefaamkdfjgboedb/000003.log [utf8] |
| BUYER_PHONE (`7010009911`) | not found | not found |
| BUYER_ADDRESS (`CANARY-ADDR`) | not found | not found |
| BACKUP_PASSPHRASE (`CANARY-PASSPHRASE-XYZ`) | not found | not found |
| TICKET_TEXT (`CANARY-TICKET-TEXT`) | Default/Local Extension Settings/abobdpcniejiccadlefaamkdfjgboedb/000003.log [utf8] | Default/Local Extension Settings/abobdpcniejiccadlefaamkdfjgboedb/000003.log [utf8] |
| OWNER_EMAIL (`owner-canary@example.test`) | Default/Local Extension Settings/abobdpcniejiccadlefaamkdfjgboedb/000003.log [utf8]<br>Default/Sessions/Session_13440355894044893 [utf16le] | Default/Local Extension Settings/abobdpcniejiccadlefaamkdfjgboedb/000003.log [utf8]<br>Default/Sessions/Session_13440355894044893 [utf16le] |
| SUPABASE_SESSION_JWT_header (`eyJhbGciOiJub25lIn0`) | Default/Local Extension Settings/abobdpcniejiccadlefaamkdfjgboedb/000003.log [utf8] | Default/Local Extension Settings/abobdpcniejiccadlefaamkdfjgboedb/000003.log [utf8] |
