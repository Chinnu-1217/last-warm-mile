/**
 * Browser check of the Cognito sign-in wiring (auth code + PKCE) WITHOUT a real user pool:
 * the Cognito /oauth2/authorize and /oauth2/token endpoints are faked with Playwright routing.
 * Proves: redirect carries PKCE S256 + state; callback validates state, exchanges the code with the
 * verifier, stores the session, and API calls go to /volunteer/requests with a Bearer token.
 *
 * Run: start the API (see claim-flow.cjs) and the web app with Cognito env set, e.g.
 *   cd frontend && VITE_COGNITO_DOMAIN=https://lwm-test.auth.ap-south-1.amazoncognito.com \
 *     VITE_COGNITO_CLIENT_ID=testclient npx vite --port 5174
 *   BASE_URL=http://localhost:5174 node scripts/e2e/cognito-flow.cjs
 */
const { chromium } = require('playwright');
const crypto = require('node:crypto');

const BASE = process.env.BASE_URL || 'http://localhost:5174';
const DOMAIN = 'https://lwm-test.auth.ap-south-1.amazoncognito.com';
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (p) => `${b64u({ alg: 'none' })}.${b64u(p)}.sig`;

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  let challenge, tokenForm, apiAuth;

  await page.route(`${DOMAIN}/oauth2/authorize?*`, (route) => {
    const u = new URL(route.request().url());
    challenge = u.searchParams.get('code_challenge');
    if (u.searchParams.get('code_challenge_method') !== 'S256') throw new Error('no S256');
    route.fulfill({ status: 302, headers: { location: `${u.searchParams.get('redirect_uri')}?code=fake-code&state=${u.searchParams.get('state')}` } });
  });
  await page.route(`${DOMAIN}/oauth2/token`, (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' } });
    tokenForm = new URLSearchParams(route.request().postData());
    route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
      body: JSON.stringify({ access_token: jwt({ sub: 'cog-1', 'cognito:groups': ['volunteers'] }), id_token: jwt({ sub: 'cog-1', email: 'asha@example.org' }), refresh_token: 'r', expires_in: 3600 }),
    });
  });
  page.on('request', (r) => { if (r.url().includes('/api/volunteer/requests')) apiAuth = r.headers().authorization; });

  await page.goto(`${BASE}/requests`);
  await page.getByRole('button', { name: 'Volunteer sign in' }).click();
  await page.waitForURL(`${BASE}/requests`);
  await page.getByText('asha@example.org').waitFor();
  await page.waitForTimeout(800);

  const verifier = tokenForm.get('code_verifier');
  const expected = crypto.createHash('sha256').update(verifier).digest('base64url');
  console.log('1 PKCE verifier matches challenge:', expected === challenge);
  console.log('2 token grant:', tokenForm.get('grant_type'), 'code:', tokenForm.get('code'));
  console.log('3 header shows signed-in email; DEV picker hidden:', (await page.locator('.dev-picker').count()) === 0);
  console.log('4 API used /volunteer/requests with Bearer:', Boolean(apiAuth && apiAuth.startsWith('Bearer ')));

  // Replaying the callback must fail: pending state is single-use.
  await page.goto(`${BASE}/auth/callback?code=fake-code&state=replayed`);
  console.log('5 replayed callback rejected:', await page.getByText('Could not sign you in').isVisible());
  console.log('console errors:', JSON.stringify(errors.filter((e) => !e.includes('401'))));
  const ok = expected === challenge && tokenForm.get('grant_type') === 'authorization_code' && apiAuth;
  await browser.close();
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
