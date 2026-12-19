/**
 * End-to-end test of the core MVP loop in a real browser (Playwright, Chromium):
 *   anonymous report → two volunteers see it → A claims (200) → B blocked (409) → A marks delivered.
 *
 * Prerequisites (see HANDOFF.md "Commands"):
 *   1. DynamoDB Local on :8000 + `DYNAMODB_ENDPOINT=http://localhost:8000 npx tsx backend/scripts/create-local-tables.ts`
 *      (or skip DynamoDB and use the default in-memory local API)
 *   2. API:  STORAGE_MODE=dynamodb REQUESTS_TABLE=lwm-requests CLAIMS_TABLE=lwm-claims \
 *            DYNAMODB_ENDPOINT=http://localhost:8000 npx tsx backend/src/local/server.ts
 *   3. Web:  npm run dev:web     (dev build: the DEV identity picker / x-dev-user header is available)
 *   4. Run:  node scripts/e2e/claim-flow.cjs      (BASE_URL defaults to http://localhost:5173)
 * Start from an empty store: the test expects the open list to be empty at the end.
 */
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:5173';
// Tests never load real OSM tiles (tile policy; also offline in CI): serve a blank 1x1 PNG.
const BLANK_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

(async () => {
  const b = await chromium.launch();
  const errors = [];
  const mk = async (sub) => {
    const ctx = await b.newContext({ viewport: { width: 1000, height: 1100 } });
    await ctx.addInitScript((s) => { if (s) localStorage.setItem('lwm-dev-identity', s); }, sub);
    await ctx.route('https://tile.openstreetmap.org/**', (r) => r.fulfill({ contentType: 'image/png', body: BLANK_PNG }));
    const p = await ctx.newPage();
    p.on('console', (m) => m.type() === 'error' && !m.text().includes('409') && errors.push(m.text()));
    return p;
  };
  // 1. Reporter (anonymous) submits with manual Varanasi coordinates
  const rep = await mk(null);
  await rep.goto(BASE + '/report');
  await rep.click('text=teen bachche Dashashwamedh ghat ke paas, bahut thand hai');
  await rep.click('text=Enter coordinates manually');
  await rep.waitForSelector('.leaflet-container');
  await rep.click('.leaflet-container', { position: { x: 200, y: 140 } });
  const picked = await rep.inputValue('[aria-label=Latitude]');
  if (!/^\d+\.\d+$/.test(picked)) throw new Error('pin picker did not fill latitude: ' + picked);
  console.log('1a pin picker filled', picked, await rep.inputValue('[aria-label=Longitude]'));
  await rep.fill('[aria-label=Latitude]', '25.3065');
  await rep.fill('[aria-label=Longitude]', '83.0104');
  await rep.click('button[type=submit]');
  await rep.waitForSelector('text=The report has been received');
  console.log('1 report submitted');
  // 2. Both volunteers load the ranked list
  const asha = await mk('vol-asha'); const ravi = await mk('vol-ravi');
  await asha.goto(BASE + '/requests'); await ravi.goto(BASE + '/requests');
  await asha.waitForSelector('text=Claim this request'); await ravi.waitForSelector('text=Claim this request');
  await asha.waitForSelector('.leaflet-container path.leaflet-interactive');
  console.log('2a map shows', await asha.locator('.leaflet-container path.leaflet-interactive').count(), 'request marker(s)');
  console.log('2 both see Claim; Asha sees exact link:', await asha.isVisible('text=Open exact location in map'));
  // 3. Asha claims, Ravi tries the same (stale page)
  await asha.click('text=Claim this request');
  await asha.waitForSelector('.ok-box');
  console.log('3 Asha:', (await asha.textContent('.ok-box')).trim());
  await ravi.click('text=Claim this request');
  await ravi.waitForSelector('.error-box');
  console.log('4 Ravi:', (await ravi.textContent('.error-box')).trim());
  await ravi.screenshot({ path: 'e2e-ravi-blocked.png', fullPage: true });
  // 4. Asha delivers
  await asha.click('text=Go to My claims');
  await asha.waitForSelector('text=Mark delivered');
  await asha.screenshot({ path: 'e2e-asha-myclaims.png', fullPage: true });
  await asha.fill('[aria-label="Optional delivery note"]', '3 kambal diye');
  await asha.click('text=Mark delivered');
  await asha.waitForSelector('text=Delivered (1)');
  console.log('5 Asha history:', (await asha.textContent('.history')).trim());
  await asha.screenshot({ path: 'e2e-asha-delivered.png', fullPage: true });
  // 5. Ravi cannot see it in his claims; open list is empty
  await ravi.goto(BASE + '/my-claims'); await ravi.waitForSelector('text=Nothing claimed right now');
  await ravi.goto(BASE + '/requests'); await ravi.waitForSelector('text=No open requests');
  console.log('6 Ravi: no claims, open list empty');
  console.log('console errors:', errors);
  await b.close();
})().catch((e) => { console.error('E2E FAILED', e); process.exit(1); });
