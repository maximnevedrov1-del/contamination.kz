pdf-lib 1.17.1 (MIT, https://github.com/Hopding/pdf-lib), dist/pdf-lib.min.js from the npm tarball pdf-lib@1.17.1.
sha256 0f9a5cad07941f0826586c94e089d89b918c46e5c17cf2d5a3c6f666e3bc694f
Used only by the public PDF merger (site-tools/core/pdf-merge.js, injected as global PDFLib).
tools/check-tools-isolation.mjs pins this hash and scans the file for network/storage/eval APIs on every build.

qrcode.module.js — qrcode-generator 1.4.4 (MIT, Kazuhiko Arase, https://github.com/kazuhikoarase/qrcode-generator), identical to vendor/qrcode/qrcode.mjs used by the extension (ES module; named .js so every static host serves it as JavaScript).
sha256 621274cde94b14a3b1c69465c78149a02739061786dd99e1b078b8f11cf36e29 — VENDOR_MODULES in tools/check-tools-isolation.mjs pins it and scans it like our own code (no network/storage/eval; only the SVG XML-namespace identifier string is exempt).
Used only by the public QR generator (site-tools/core/trade-qr.js). Licence: LICENSE-qrcode.md.
