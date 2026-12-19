/**
 * End-to-end test of the stock panel (Phase 5.3) in a real browser with DEV identities.
 *   coordinator adds a collection point → two coordinator tabs edit the same count (second save is refused and
 *   reloads) → volunteer records taking blankets on My claims → coordinator sees the new count and the
 *   "needed vs in stock" summary. Prerequisites: as claim-flow.cjs (local API + `npm run dev:web`), empty store.
 */
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:5173';
const API = process.env.API_URL || 'http://localhost:3001';
const BLANK_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const ok = (cond, msg) => { if (!cond) throw new Error('FAIL: ' + msg); console.log('PASS', msg); };
(async () => {
  const b = await chromium.launch();
  const errors = [];
  const mk = async (sub) => {
    const ctx = await b.newContext({ viewport: { width: 1000, height: 1300 } });
    await ctx.route('https://tile.openstreetmap.org/**', (r) => r.fulfill({ contentType: 'image/png', body: BLANK_PNG }));
    await ctx.addInitScript((s) => localStorage.setItem('lwm-dev-identity', s), sub);
    const p = await ctx.newPage();
    p.on('console', (m) => m.type() === 'error' && !/40[39]/.test(m.text()) && errors.push(m.text()));
    return p;
  };
  const r = await fetch(API + '/reports', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: '30 log Dashashwamedh ghat ke paas, kambal nahi hai', lat: 25.3065, lon: 83.0104 }) });
  ok(r.status === 201, 'blanket request created');

  const c1 = await mk('coord-meera');
  await c1.goto(BASE + '/coordinator');
  await c1.waitForSelector('.stock');
  await c1.fill('[aria-label="Collection point"]', 'Assi Ghat NGO office');
  await c1.fill('[aria-label=Quantity]', '20');
  await c1.click('.stock-add button');
  const qty1 = c1.locator('[aria-label="Blankets at Assi Ghat NGO office"]');
  await qty1.waitFor();
  ok((await qty1.inputValue()) === '20', 'coordinator added 20 blankets');
  ok(/need about 30 blankets; 20 in stock/.test(await c1.textContent('.stock')), 'summary flags need (30) above stock (20)');

  // Second tab loaded the same version; first tab saves, then the second tab's save must be refused.
  const c2 = await mk('coord-meera');
  await c2.goto(BASE + '/coordinator');
  const qty2 = c2.locator('[aria-label="Blankets at Assi Ghat NGO office"]');
  await qty2.waitFor();
  await qty1.fill('25');
  await c1.locator('.stock tr', { hasText: 'Blankets' }).locator('button', { hasText: 'Save' }).click();
  await c1.waitForFunction(() => document.querySelector('.stock tr button')?.hasAttribute('disabled'));
  await qty2.fill('99');
  await c2.locator('.stock tr', { hasText: 'Blankets' }).locator('button', { hasText: 'Save' }).click();
  await c2.waitForSelector('text=changed by someone else');
  await c2.waitForFunction(() => document.querySelector('[aria-label="Blankets at Assi Ghat NGO office"]').value === '25');
  ok(true, 'stale save refused (409) and the second tab reloaded the real count (25)');

  const vol = await mk('vol-asha');
  await vol.goto(BASE + '/my-claims');
  await vol.waitForSelector('text=Pick up supplies');
  await vol.fill('[aria-label="How many Blankets you took from Assi Ghat NGO office"]', '3');
  await vol.click('text=I took these');
  await vol.waitForFunction(() => [...document.querySelectorAll('.stock strong')].some((e) => e.textContent === '22'));
  ok(true, 'volunteer recorded taking 3 → 22 left');
  await vol.fill('[aria-label="How many Blankets you took from Assi Ghat NGO office"]', '30');
  await vol.click('text=I took these');
  await vol.waitForSelector('text=Only 22 blanket left');
  ok(true, 'taking more than is left is refused (409), stock unchanged');
  await c1.reload();
  await qty1.waitFor();
  ok((await qty1.inputValue()) === '22', 'coordinator sees 22');
  await c1.locator('.stock').screenshot({ path: process.env.SHOT || 'stock.png' });

  const anon = await fetch(API + '/stock');
  ok(anon.status === 401, 'anonymous GET /stock → 401');
  ok(errors.length === 0, 'no unexpected console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
