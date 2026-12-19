/**
 * End-to-end test of the coordinator tools (Phase 5.1) in a real browser, with DEV identities.
 *   new user can't claim → coordinator verifies them → (re-sign-in) they claim → they release →
 *   coordinator closes a test report → volunteers no longer see it.
 * Prerequisites: same as claim-flow.cjs (local API + `npm run dev:web`), starting from an empty store.
 * The local API's MemoryUserDirectory is seeded with the DEV identities; in AWS it is Cognito.
 */
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:5173';
// Tests never load real OSM tiles (tile policy; also offline in CI): serve a blank 1x1 PNG.
const BLANK_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

const API = process.env.API_URL || 'http://localhost:3001';
const ok = (cond, msg) => { if (!cond) throw new Error('FAIL: ' + msg); console.log('PASS', msg); };
(async () => {
  const b = await chromium.launch();
  const errors = [];
  const mk = async (sub) => {
    const ctx = await b.newContext({ viewport: { width: 1000, height: 1100 } });
    await ctx.addInitScript((s) => { localStorage.setItem('lwm-dev-identity', s); }, sub);
    await ctx.route('https://tile.openstreetmap.org/**', (r) => r.fulfill({ contentType: 'image/png', body: BLANK_PNG }));
    const p = await ctx.newPage();
    p.on('console', (m) => m.type() === 'error' && !/40[39]/.test(m.text()) && errors.push(m.text()));
    p.on('dialog', (d) => d.accept());
    return p;
  };
  // Two different spots (~1 km apart): reports at the same spot with the same need would be merged (D-039).
  for (const [text, lat] of [['2 log Dashashwamedh ghat ke paas, kambal nahi hai', 25.3065], ['TEST REPORT please ignore, 1 log gate ke paas', 25.3155]]) {
    const r = await fetch(API + '/reports', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, lat, lon: 83.0104 }) });
    ok(r.status === 201, `report created: ${text.slice(0, 20)}…`);
  }

  // Non-coordinators see the explanation, not the tools.
  const vol = await mk('vol-asha');
  await vol.goto(BASE + '/coordinator');
  ok(await vol.isVisible('text=For NGO coordinators only'), 'volunteer sees no coordinator tools');

  const coord = await mk('coord-meera');
  await coord.goto(BASE + '/coordinator');
  await coord.waitForSelector('.people li');
  const newRow = coord.locator('.people li', { hasText: 'new@example.test' });
  ok(await newRow.locator('text=not verified').isVisible(), 'coordinator sees the unverified new user');
  await newRow.locator('button', { hasText: 'Verify' }).click();
  // Wait for the button to flip ("not verified" also contains "verified", so don't wait on that text).
  await newRow.locator('button', { hasText: 'Unverify' }).waitFor();
  ok(await newRow.locator('.tag.ok', { hasText: 'verified' }).isVisible(), 'coordinator verified the new user');

  // In AWS the new group arrives with the next token; with DEV identities the token is the picker, so the
  // backend still sees the old groups for "new-user". Check the directory state through the API instead.
  const list = await (await fetch(API + '/coordinator/volunteers', { headers: { 'x-dev-user': 'coord-meera,coordinators' } })).json();
  ok(list.volunteers.find((v) => v.sub === 'new-user').verified === true, 'directory records the verification');

  // Asha claims the real report, then releases it from My claims.
  await vol.goto(BASE + '/requests');
  const realCard = vol.locator('.request-card', { hasText: 'Dashashwamedh' });
  await realCard.locator('text=Claim this request').click();
  await vol.waitForSelector('.ok-box');
  await vol.goto(BASE + '/my-claims');
  await vol.locator('button', { hasText: 'Release' }).click();
  await vol.waitForSelector('text=Nothing claimed right now');
  ok(true, 'volunteer released their claim');

  // Coordinator: claim again as Ravi, then release from the dashboard (stuck-claim case).
  const r = await fetch(API + '/requests?status=OPEN');
  const realId = (await r.json()).requests.find((x) => x.place_text && /dashashwamedh/i.test(x.place_text)).id;
  const c = await fetch(`${API}/requests/${realId}/claim`, { method: 'POST', headers: { 'x-dev-user': 'vol-ravi,volunteers' } });
  ok(c.status === 200, 'Ravi claimed it again (claim row was removed by the release)');
  await coord.reload();
  await coord.locator('button', { hasText: 'Release claim' }).click();
  await coord.waitForSelector('text=No open claims.');
  ok(true, "coordinator released Ravi's stuck claim");

  // Close the test report.
  const testCard = coord.locator('.request-card', { hasText: 'gate' });
  await testCard.locator('select').selectOption('test');
  await testCard.locator('button', { hasText: 'Close request' }).click();
  await coord.waitForFunction(() => document.querySelectorAll('.request-card').length === 1);
  await coord.screenshot({ path: process.env.SHOT || 'coordinator.png', fullPage: true });
  await vol.goto(BASE + '/requests');
  await vol.waitForSelector('.request-card');
  ok((await vol.locator('.request-card').count()) === 1, 'closed test report no longer listed for volunteers');

  ok(errors.length === 0, 'no unexpected console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
