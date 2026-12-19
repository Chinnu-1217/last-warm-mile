#!/usr/bin/env node
/**
 * Live checks against a deployed API. No AWS credentials needed: it calls the public HTTP API only.
 *   node scripts/smoke-live.mjs <ApiUrl>            read-only checks
 *   node scripts/smoke-live.mjs <ApiUrl> --write    also POSTs two TEST reports (they appear in the live list!)
 *   ... --app <AppUrl>                              also checks the hosted web app + CORS for its origin
 * Exit code 1 if any check fails. Prints what each check proved.
 */
const [, , rawUrl, ...flags] = process.argv;
if (!rawUrl || !/^(https:\/\/|http:\/\/localhost)/.test(rawUrl)) {
  console.error('Usage: node scripts/smoke-live.mjs https://<api-id>.execute-api.ap-south-1.amazonaws.com [--write]');
  process.exit(2);
}
const API = rawUrl.replace(/\/$/, '');
const WRITE = flags.includes('--write');
const appIdx = flags.indexOf('--app');
const APP = appIdx >= 0 ? flags[appIdx + 1]?.replace(/\/$/, '') : undefined;
let failed = 0;

async function call(method, path, body, headers = {}) {
  const res = await fetch(API + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json, headers: res.headers };
}
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed++;
}

const health = await call('GET', '/health');
check('GET /health → 200', health.status === 200, JSON.stringify(health.json));

const list = await call('GET', '/requests');
check('GET /requests (public) → 200', list.status === 200, `${list.json.requests?.length ?? '?'} open requests`);
const twoDp = (v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
const coarse = (list.json.requests ?? []).every((r) => twoDp(r.lat) && twoDp(r.lon) && (r.source_texts ?? []).length === 0);
check('public list is coarse (2 dp, no report text)', coarse);

for (const [m, p] of [['GET', '/volunteer/requests'], ['GET', '/volunteers/me'], ['POST', '/requests/x/claim'], ['POST', '/requests/x/deliver'], ['POST', '/requests/x/release'], ['POST', '/requests/x/close'], ['GET', '/coordinator/volunteers'], ['POST', '/coordinator/volunteers/x/verify'], ['GET', '/stock'], ['POST', '/stock/adjust']]) {
  const r = await call(m, p);
  check(`${m} ${p} without token → 401 (JWT authorizer)`, r.status === 401, `got ${r.status}`);
}
const forged = await call('GET', '/volunteer/requests', undefined, { authorization: 'Bearer eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0.' });
check('forged/unsigned token → 401', forged.status === 401, `got ${forged.status}`);
const dev = await call('POST', '/requests/x/claim', undefined, { 'x-dev-user': 'vol-asha,volunteers' });
check('DEV identity header ignored in AWS → 401', dev.status === 401, `got ${dev.status}`);

if (APP) {
  const home = await fetch(APP).catch((e) => ({ status: 0, text: async () => String(e) }));
  const html = await home.text();
  check('web app loads', home.status === 200 && html.includes('id="root"'), `${APP} → ${home.status}`);
  const h = (k) => home.headers?.get?.(k) ?? '';
  check('security headers (nosniff, frame DENY, HSTS)', h('x-content-type-options') === 'nosniff' && h('x-frame-options') === 'DENY' && h('strict-transport-security').includes('max-age'),
    `nosniff=${h('x-content-type-options')} frame=${h('x-frame-options')} hsts=${h('strict-transport-security')}`);
  const deep = await fetch(`${APP}/auth/callback`).catch(() => ({ status: 0, text: async () => '' }));
  check('SPA rewrite: /auth/callback serves the app', deep.status === 200 && (await deep.text()).includes('id="root"'), `got ${deep.status}`);
  const pre = await fetch(`${API}/requests/x/claim`, { method: 'OPTIONS', headers: { origin: APP, 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization,content-type' } });
  const allow = pre.headers.get('access-control-allow-origin');
  check('CORS allows the web app origin', allow === APP, `allow-origin=${allow}`);
  const evil = await fetch(`${API}/requests`, { method: 'OPTIONS', headers: { origin: 'https://evil.example', 'access-control-request-method': 'GET' } });
  const evilAllow = evil.headers.get('access-control-allow-origin');
  check('CORS refuses other origins', evilAllow !== 'https://evil.example' && evilAllow !== '*', `allow-origin=${evilAllow}`);
}

const bad = await call('POST', '/reports', { text: 'x' });
check('POST /reports invalid → 400', bad.status === 400);
const voiceBad = await call('POST', '/voice/upload', { type: 'video/mp4' });
check('POST /voice/upload unsupported type → 400 (voice route deployed, no cost)', voiceBad.status === 400, `got ${voiceBad.status}`);

if (WRITE) {
  const r1 = await call('POST', '/reports', { text: 'TEST REPORT, please ignore: 2 log Dashashwamedh Ghat ke paas, kambal nahi hai', lat: 25.3069, lon: 83.0104 });
  const q = r1.json.request ?? {};
  check('POST /reports with coords → 201', r1.status === 201, `id ${q.id}`);
  check('extraction used Bedrock (Claude Opus 5.5)', q.extraction_method === 'bedrock', `extraction_method=${q.extraction_method} (rules = Bedrock unavailable: check model access + CloudWatch logs)`);
  check('Open-Meteo temperature fetched', typeof q.temp_c === 'number', `temp_c=${q.temp_c}`);
  check('score + reason present', typeof q.score === 'number' && !!q.reason, q.reason);
  const r2 = await call('POST', '/reports', { text: 'TEST REPORT, please ignore: 3 log Varanasi Junction station ke bahar, thand bahut hai' });
  const g = r2.json.request ?? {};
  check('POST /reports without coords → geocoded (Nominatim)', r2.status === 201 && g.location_source === 'geocoded', r2.status === 201 ? `place=${g.place_text}` : `got ${r2.status} ${r2.json.error ?? ''}`);
} else {
  console.log('SKIP  write checks (pass --write to submit 2 TEST reports and verify Bedrock, Open-Meteo, Nominatim live)');
}

console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
