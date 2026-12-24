// Packing-photo store on the REAL IndexedDB of Chromium (node has none). Serves shared/ over http://localhost.
//   node tests/e2e/packing-photos-idb.js     (needs the pre-installed Playwright Chromium)
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.join(__dirname, '../../shared');
let fails = 0; const check = (n, ok, i = '') => { if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', n, ok ? '' : i); };
(async () => {
  const reqs = [];
  const srv = http.createServer((q, r) => {
    reqs.push(q.url);
    if (q.url === '/') { r.setHeader('content-type', 'text/html'); return r.end('<!doctype html><title>t</title>'); }
    const f = path.join(ROOT, path.basename(q.url));
    if (fs.existsSync(f)) { r.setHeader('content-type', 'text/javascript'); return r.end(fs.readFileSync(f)); }
    r.statusCode = 404; r.end();
  }).listen(0);
  const port = srv.address().port;
  const b = await chromium.launch(); const p = await b.newPage();
  const external = []; p.on('request', (r) => { if (!r.url().startsWith(`http://localhost:${port}`) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) external.push(r.url()); });
  await p.goto(`http://localhost:${port}/`);
  const out = await p.evaluate(async (base) => {
    const { createPhotoStore, createIdbPhotoBackend, DB_NAME } = await import(`${base}/packing-photos.js`);
    const st = createPhotoStore(createIdbPhotoBackend());
    const png = new Blob([new Uint8Array(2000)], { type: 'image/jpeg' });
    const put = await st.put({ shopId: 'S1', orderId: '100', blob: png, by: 'Аян' });
    const back = await st.get('S1', '100');
    const reopened = await createPhotoStore(createIdbPhotoBackend()).has('S1', '100'); // new connection = persisted
    const big = await st.put({ shopId: 'S1', orderId: '101', blob: new Blob([new Uint8Array(500 * 1024)], { type: 'image/jpeg' }) });
    await st.delete('S1', '100');
    const dbs = (await indexedDB.databases()).map((d) => d.name);
    return { put, bytes: back.bytes, mime: back.mime, isBlob: back.blob instanceof Blob, reopened, big, gone: !(await st.has('S1', '100')), dbs, DB_NAME };
  }, `http://localhost:${port}`);
  check('put + get returns Blob with size/mime', out.put.ok && out.bytes === 2000 && out.mime === 'image/jpeg' && out.isBlob, JSON.stringify(out));
  check('persisted across a new connection', out.reopened);
  check('oversize photo refused', out.big.error === 'photoTooBig');
  check('delete works', out.gone);
  check('separate database saudapulse-packing', out.dbs.includes('saudapulse-packing'), out.dbs.join());
  check('no external requests (Local-First)', external.length === 0, external.join());
  await b.close(); srv.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED'); process.exit(fails ? 1 : 0);
})();
