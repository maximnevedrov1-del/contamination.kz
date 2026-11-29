# Independent decode of the generated symbols with zxing-cpp (a decoder we did not write).
#   node stage22-decode-render.mjs  (renders 246 symbols to /tmp/claude-0/dec/*.png)  →  python3 stage22-decode-check.py
import json, zxingcpp
from collections import Counter
from PIL import Image
m = json.load(open('/tmp/claude-0/dec/manifest.json'))
tot = ok = 0; bad = []
for b in m:
    got = Counter((r.format.name, r.text) for r in zxingcpp.read_barcodes(Image.open(b['file']).convert('RGB')))
    exp = Counter((('QRCode' if e['kind'].startswith('QR') else e['kind']), e['text']) for e in b['expected'])
    for k, v in exp.items():
        tot += v; ok += min(v, got.get(k, 0))
        if got.get(k, 0) < v: bad.append((b['file'], k))
print('symbols', tot, 'decoded exactly', ok, 'missing', len(bad)); print(bad[:10])
