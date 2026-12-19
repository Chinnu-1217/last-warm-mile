/**
 * Browser test of voice reports (Phase 4) with Chromium's fake microphone: record → presigned upload →
 * transcribe → poll → the Devanagari transcript lands in the text box → submit → the REAL local API extracts it.
 * S3 and Transcribe are stubbed in the browser (they need the deployed stack; live check: docs/DEMO.md), so this
 * proves the frontend flow, the upload form (fields + file), and Devanagari extraction end to end.
 * Prerequisites: as claim-flow.cjs (local API + `npm run dev:web`).
 */
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:5173';
const BLANK_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const ID = '3f1c2a4e-1b2c-4d5e-8f90-1234567890ab';
const ok = (cond, msg) => { if (!cond) throw new Error('FAIL: ' + msg); console.log('PASS', msg); };
(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const ctx = await b.newContext({ viewport: { width: 900, height: 1000 }, permissions: ['microphone'] });
  await ctx.route('https://tile.openstreetmap.org/**', (r) => r.fulfill({ contentType: 'image/png', body: BLANK_PNG }));
  const seen = { uploadType: null, s3Body: 0, s3HasPolicy: false, polls: 0, started: false };
  await ctx.route('**/voice/upload', async (r) => {
    seen.uploadType = JSON.parse(r.request().postData()).type;
    await r.fulfill({ json: { id: ID, url: 'https://lwm-voice.s3.fake/', fields: { key: `voice/${ID}.webm`, 'Content-Type': seen.uploadType, Policy: 'cG9saWN5' }, max_bytes: 1000000, expires_in: 120 } });
  });
  await ctx.route('https://lwm-voice.s3.fake/**', async (r) => {
    const body = r.request().postDataBuffer() || Buffer.alloc(0);
    seen.s3Body = body.length;
    seen.s3HasPolicy = body.includes('name="Policy"') && body.includes('name="file"');
    await r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
  });
  await ctx.route('**/voice/transcribe', async (r) => { seen.started = true; await r.fulfill({ status: 202, json: { id: ID, status: 'IN_PROGRESS' } }); });
  await ctx.route(`**/voice/transcribe/${ID}`, async (r) => {
    seen.polls++;
    await r.fulfill({ json: seen.polls < 2 ? { id: ID, status: 'IN_PROGRESS' } : { id: ID, status: 'COMPLETED', text: 'दो लोग स्टेशन के पास हैं, कंबल नहीं है', language: 'hi-IN' } });
  });
  const p = await ctx.newPage();
  const errors = [];
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await p.goto(BASE + '/report');
  await p.click('text=Speak instead');
  await p.waitForSelector('text=Stop');
  await p.waitForTimeout(2500);
  await p.click('text=Stop');
  await p.waitForFunction(() => document.querySelector('#report-text').value.length > 0, null, { timeout: 20000 });
  ok(seen.uploadType === 'audio/webm', 'browser recorded webm/opus and asked for an upload ticket');
  ok(seen.s3Body > 1000 && seen.s3HasPolicy, `audio posted to S3 with the presigned fields (${seen.s3Body} bytes)`);
  ok(seen.started && seen.polls >= 2, 'transcription started and polled until COMPLETED');
  const text = await p.inputValue('#report-text');
  ok(text === 'दो लोग स्टेशन के पास हैं, कंबल नहीं है', 'transcript placed in the text box for correction');

  await p.click('text=Enter coordinates manually');
  await p.fill('[aria-label=Latitude]', '25.3245');
  await p.fill('[aria-label=Longitude]', '82.9870');
  await p.click('button[type=submit]');
  await p.waitForSelector('text=The report has been received');
  const facts = (await p.textContent('.facts')).replace(/\s+/g, ' ');
  ok(/Need\s*Blanket/.test(facts) && /People\s*2/.test(facts) && /Place\s*station/.test(facts), `real API extracted the Hindi report: ${facts.slice(0, 80)}…`);
  ok(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
