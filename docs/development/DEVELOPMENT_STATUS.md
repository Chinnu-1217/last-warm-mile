# DEVELOPMENT_STATUS

> **Historical engineering notes.** Kept as written during development (including the notes for AI coding sessions).
> Phase status and next steps below may be out of date: the current overview is the [README](../../README.md) and the
> test record is [docs/TESTING.md](../TESTING.md). Files named here without a folder now live in `docs/` or `docs/development/`.

_Last updated: 2026-12-19 · deployed · Phase 5.1 (coordinator tools) complete in code, not yet redeployed_

## Current phase
**Phases 1–3: COMPLETE (code).** The MVP loop REPORT → EXTRACT → RANK → CLAIM → DELIVERED works end to end locally, and real Cognito sign-in + API Gateway JWT authorization are defined (not yet deployed). Next: **first deploy (needs the owner's go-ahead) and live verification**, then Phase 4/5.

## Completed
- Monorepo (npm workspaces) on GitHub: https://github.com/Chinnu-1217/last-warm-mile (`main`).
- Backend domain: types, explainable scoring, Hinglish/English rule extractor, zod validation, geo helpers.
- Storage: `RequestRepository` interface, **real DynamoDB adapter** (verified on DynamoDB Local), in-memory adapter for local dev.
- Services: `ingestReport`, `rescore`, `listRankedRequests`; Open-Meteo weather client.
- Lambda handlers: `POST /reports`, `GET /requests`, `GET /health`; esbuild bundling to `backend/dist/`.
- Local API server (`npm run dev:api`) running the real handlers with API Gateway v2-shaped events.
- SAM template (`infra/template.yaml`): 4 tables, HTTP API, 3 functions, least-privilege IAM; passes `cfn-lint`.
- Frontend: Home, Report (text + device or manual location, example chips, extraction result), Volunteer ranked list (score breakdown bar, reason, tags, distance, auto-refresh), Coordinator placeholder, 404. Loading and error states throughout.

## In progress
Nothing is half-finished. **All 7 phases are complete in code**; 4–7 need `bash scripts/deploy.sh` to go live. Open items: Bedrock access (AWS Support case), live check of voice (S3 + Transcribe) and Cognito claim flow, CSP header (D-042).

### Fix (2026-12-19): POST /reports → 500 after the Phase 6 redeploy
- Cause: duplicate merging (D-039) made CreateReportFunction `Query` the status index and `UpdateItem` Requests, but its IAM still allowed only `PutItem` → AccessDenied → generic 500 on every report. Not caught because DynamoDB Local and the memory adapters ignore IAM.
- Fix: added both actions in `infra/template.yaml`; new `backend/tests/iam.test.ts` checks each function's policy against the calls its code makes (fails on the old template).

### Phase 4 (done 2026-12-19)
- `services/voice.ts` (AwsVoiceService), `handlers/voice.ts`, `domain/devanagari.ts`, SAM `VoiceBucket` + policy + `VoiceFunction` + `TranscribeDailyLimit` (D-043); `VoiceRecorder` on the Report page.
- Fixed during testing: the recorder's cancel flag wasn't reset after a StrictMode remount, so recordings were dropped in dev.
- Fixed a flaky wait in coordinator-flow.cjs ("not verified" contains "verified").

### Phase 7 (done 2026-12-19)
- 7.1 simulated demo data (D-041), 7.2 review fixes (D-042), 7.3 README diagram + `docs/DEMO.md`. Tests: backend 120/120 with DynamoDB Local; seed + guarded remove verified in memory and DynamoDB Local.

### Phase 6 (done 2026-12-19)
- 6.1 duplicate merge at ingest (D-039): `findDuplicate`, `normalizeReportText`, `repo.merge` (conditional on `updated_at`), outcomes `new`/`merged`/`repeat`; Report page explains a merge.
- 6.2/6.3 `domain/alerts.ts`, `services/alerts.ts`, `handlers/scheduledCheck.ts`, `repo.markAlerted/clearAlerted`; SAM `AlertTopic`, `ScheduledCheckFunction` (ScheduleV2 rate 10 min), output `AlertTopicArn`; `scripts/subscribe-alerts.sh`; dashboard "Needs attention" (D-040).
- Tests: `duplicates.test.ts` (6), `alerts.test.ts` (7), frontend `needsAttention`, DynamoDB Local merge + markAlerted; the real handler run locally (alerted once, quiet on the second run).

### Phase 5.3 (done 2026-12-19)
- `stockRepository.ts` (Dynamo + memory), `stock` Lambda (`GET/PUT /stock`, `POST /stock/adjust`), D-038; `StockPanel` (coordinator + volunteer modes).
- Tests: `tests/stock.test.ts` (4), 2 DynamoDB Local tests (incl. 20-way concurrent take), `scripts/e2e/stock-flow.cjs` 9/9 PASS; smoke checks 401 on `/stock` routes.

### Phase 5.2 (done 2026-12-19)
- `frontend/src/components/map/` (`RequestMap`, `PinPicker`, `mapConfig`), D-037. Map above the Volunteer list and on the Coordinator dashboard; pin picker in the Report page's manual-location mode.
- E2E: claim-flow checks the pin picker fills lat/lon and the map draws the request; both E2E scripts stub OSM tiles.

### Phase 5.1 (done 2026-12-19)
- Status `CLOSED` + repository `release()` / `close()` (DynamoDB transaction / conditional update + memory), D-036.
- `manageRequest` Lambda: `POST /requests/{id}/release` (claimer or coordinator), `POST /requests/{id}/close` (coordinators, reason enum).
- `coordinatorVolunteers` Lambda + `UserDirectory` (Cognito impl, memory impl seeded with DEV identities): list accounts, verify/unverify (D-035).
- Frontend: real Coordinator dashboard (volunteers with Verify/Unverify; claimed requests with Release; open requests with Close + reason), Release button on My claims, DEV identity "Meera (coordinator)".
- Tests: `backend/tests/coordinator.test.ts` (10), 2 new DynamoDB Local tests, `scripts/e2e/coordinator-flow.cjs`; live smoke checks the 4 new routes return 401 without a token.

### Phase 3.2 (done)
- SAM: Cognito user pool (email sign-in, self sign-up, Retain), public PKCE app client, managed-login domain, groups `volunteers`/`coordinators`; HTTP API `CognitoJwt` authorizer on claim, deliver, `/volunteers/me`, and the new `GET /volunteer/requests` (exact locations, D-029). `VolunteersFunction` with GetItem/PutItem on Volunteers only.
- Backend: `GET/PUT /volunteers/me` (own profile only, id = JWT `sub`), `VolunteerRepository` (Dynamo + memory).
- Frontend: `lib/cognito.ts` (auth code + PKCE, no library, D-030), `/auth/callback`, Profile page, header sign-in/out, Bearer token on API calls, signed-in lists use `/volunteer/requests`. DEV picker only in dev builds.

### Phase 3.1 (done)
- Claim and deliver are DynamoDB transactions with conditions (D-027); errors map to 401/403/404/409.
- Verified volunteer = Cognito group `volunteers`/`coordinators` (D-026). Until Cognito exists, the DEV identity header works only on the local server (D-028); deployed endpoints return 401.
- UI: Claim button with clear "someone else claimed it" message, My claims page with exact-location map link, Mark delivered with note, delivered history.

### Phase 2.2 (done)
- `backend/src/services/geocoder.ts`: Nominatim search bounded to `CITY_VIEWBOX`, city-qualified query, identifying User-Agent, serialised ≤1 req/s, caches hits and "not found" (not transient failures), null on failure.
- `POST /reports` accepts no coordinates (both-or-neither validation); geocodes the extracted place; **422** if impossible; stores `location_source`.
- UI: location optional, explains the fallback, shows the 422 nicely and keeps the text; request cards tag geocoded locations.

### Phase 2.1 (done)
- `backend/src/services/bedrockExtractor.ts`: Claude in Amazon Bedrock through `@anthropic-ai/bedrock-sdk` (`AnthropicBedrockMantle`), `messages.parse` + `zodOutputFormat` structured output, effort `low`, report wrapped in `<report>` tags, output clamped, never throws (falls back to rules on error, refusal, max_tokens or invalid output, and logs the reason).
- Enabled only when `BEDROCK_MODEL_ID` is set (SAM parameter `BedrockModelId`); IAM `bedrock-mantle:CreateInference` is added only then.
- Lambda bundles now include all dependencies (D-018).

## Pending (next phases)
See `TASKS.md`. Highest priority: Bedrock extraction + Nominatim (Phase 2), then the Cognito + claim/deliver workflow (Phase 3).

## Working features (verified)
| Feature | How verified |
|---|---|
| Typed report → extraction → score → stored | Handler tests + curl against local server + Playwright UI submit |
| Ranked list with read-time rescoring | Handler test (3 h wait reorders requests) + UI screenshot |
| Input validation (400 + field details) | Handler tests + curl |
| 500 without leaking internals | Handler test |
| Privacy: anonymous callers get ~1 km coordinates, no report text | Handler test |
| DynamoDB put (conditional), get, GSI query | Integration tests on DynamoDB Local |
| Claim race: exactly 1 of 10 concurrent claims wins | DynamoDB Local integration test |
| Deliver only by claimer, only once | Unit + DynamoDB Local tests |
| Full loop in browser (2 volunteers, 409 shown, delivered) | `scripts/e2e/claim-flow.cjs` on DynamoDB Local |
| Responsive UI | Playwright desktop 1100 px + iPhone 13 screenshots; no console errors |

## Simulated vs real
- **Real but not live-verified:** Bedrock extractor (needs an AWS account with model access), Nominatim geocoder (host blocked in sandbox; off until a city is configured).
- **Real:** scoring, rule extraction, validation, DynamoDB adapter, Open-Meteo client code, Lambda handlers, SAM template.
- **Local-only:** `MemoryRequestRepository` (refused inside Lambda) and `backend/src/local/server.ts`.
- **Not yet verified live:** Open-Meteo (the dev sandbox blocks the host, so temperature shows "unknown" locally and the code path for failures is exercised); nothing deployed to AWS.
- **Real but not live-verified:** Cognito sign-in (verified in the browser against faked Cognito endpoints; the real user pool exists only after deploy).
- **Not implemented yet:** voice, maps, coordinator dashboard, duplicates, EventBridge, SNS.

## Known bugs / limitations
1. Rule extractor is heuristic: English "do" (Hindi "two") right before a people noun counts as 2 ("what do people need" → 2). Bedrock will supersede it.
2. Geocoding needs `CITY_VIEWBOX` (set for Varanasi in the deploy config; unset in plain local dev, so local reports without coordinates get 422).
3. A newly verified volunteer must sign out and in again (groups are read from the token). A claim can't be released yet (Phase 5).
4. `urgency_words` are displayed but not scored (by design: the spec formula has no urgency term).
5. Frontend `lib/types.ts` duplicates backend response types by hand: keep in sync.

## First deploy (2026-12-19, by the owner)
Stack `last-warm-mile` in ap-south-1. API: `https://is3qpiijr7.execute-api.ap-south-1.amazonaws.com`.
`smoke-live.mjs --write`: **13/15 PASS** (health; public list coarse; `/volunteer/requests`, `/volunteers/me`, claim and deliver → 401 without token, with a forged token and with the DEV header; invalid report → 400; report with coordinates → 201; **Open-Meteo live: temp_c=20**; score + reason).
- FAIL `extraction_method=rules`: AWS returns "Error 400 Operation not allowed" for Anthropic models on this account (also in the console workbench; not the Free plan; root user). Owner is opening an AWS Support case. The rules fallback works as designed.
- FAIL geocoding (422): the rule extractor found no place in "… station ke bahar …" (missing postposition). Fixed (more Hindi postpositions + tests) and redeployed.
- **Redeploy + smoke (2026-12-19 07:41 UTC): 14/15 PASS.** Nominatim live-verified (report without coordinates → `place=varanasi junction station`, `location_source=geocoded`). Only Bedrock remains (AWS account restriction).
- **Web app hosted (2026-12-19 08:04 UTC):** https://main.d8owy1s2yakvw.amplifyapp.com (Amplify, D-034). Smoke with `--app`: all PASS, including app loads (200), `/auth/callback` SPA rewrite (200), CORS allows the app origin and refuses others.
- Live-verified so far: Amplify hosting, API Gateway + JWT authorizer (401 paths), CORS, Lambda, DynamoDB, Open-Meteo, Nominatim. Not yet: real Cognito sign-in + claim, Bedrock.

## Pre-deploy audit (2026-12-18)
Full report and owner checklist: `docs/PRE_DEPLOY_AUDIT.md`. Fixed: unverified users could see exact locations (D-031);
uncapped Bedrock spend on the public report route → daily cap, fails closed (D-032); log retention, Cognito hardening,
deploy-script stack guard (D-033). Audit test run: `npm run check` backend 71 passed | 8 skipped, frontend 14 passed;
DynamoDB Local 79/79; cfn-lint clean; local SAM transform OK (38 resources); claim-flow + cognito-flow E2E PASS.

## Last successful test results (2026-12-19, Phase 4)
```
npm run check: backend 121 passed | 15 skipped; frontend 16 passed; 11 Lambda bundles; vite build OK
DYNAMODB_ENDPOINT=http://localhost:8000 npx vitest run → 136/136
cfn-lint clean; local SAM transform → 72 resources, cfn-lint clean
Browser E2E: claim-flow, coordinator-flow (×3), stock-flow, voice-flow (fake mic; S3/Transcribe stubbed) → all PASS, 0 console errors
Not verified live: real S3 upload + Transcribe (needs the deployed stack)
```
## Phase 6 test results (2026-12-19)
```
npm run check: backend 104 passed | 14 skipped; frontend 15 passed; 10 Lambda bundles; vite build OK
DYNAMODB_ENDPOINT=http://localhost:8000 npx vitest run → 118/118
cfn-lint clean; local SAM transform → 63 resources, cfn-lint clean
Browser E2E: claim-flow, coordinator-flow (test report moved 1 km so it isn't merged), stock-flow → all PASS, 0 console errors
```
## Phase 5 test results (2026-12-19)
```
npm run check: backend 91 passed | 12 skipped; frontend 14 passed; 9 Lambda bundles; vite build OK   (after 5.3)
DYNAMODB_ENDPOINT=http://localhost:8000 npx vitest run → 103/103 (release/close transactions, stock locking + 20-way take race)
cfn-lint infra/template.yaml → clean; local SAM transform → 57 resources, cfn-lint clean
Browser E2E stock-flow.cjs → 9/9 PASS, 0 console errors
Browser E2E coordinator-flow.cjs → 10/10 PASS (verify, volunteer release, re-claim, coordinator release, close test report), 0 console errors
Browser E2E claim-flow.cjs → PASS incl. pin picker + map marker (5.2), 0 console errors
```
## Earlier test results (2026-12-18, Phase 3.2)
```
npm run check            (root: typecheck + tests + build)
  backend   Tests 69 passed | 5 skipped (74)   # integration tests skip without DYNAMODB_ENDPOINT
  frontend  Tests 14 passed (14)               # incl. cognito.test.ts (RFC 7636 PKCE vector, state, token exchange, refresh)
  build     6 Lambda bundles: claimRequest, createReport, deliverRequest, health, listRequests, volunteers; vite build OK
DYNAMODB_ENDPOINT=http://localhost:8000 npx vitest run tests/dynamo.integration.test.ts → 5 passed (incl. 10-way claim race → 1 winner)
Local API on DynamoDB Local: PUT/GET /volunteers/me → 200 (profile stored), anonymous → 401, short name → 400
Browser E2E (scripts/e2e/claim-flow.cjs, DynamoDB Local): report → Asha claims → Ravi 409 → delivered with note → PASS, 0 console errors
Browser E2E (scripts/e2e/cognito-flow.cjs, faked Cognito endpoints): PKCE verifier matches S256 challenge, code exchanged,
  email shown, DEV picker hidden, API calls /volunteer/requests with Bearer, replayed callback rejected → PASS, 0 console errors
cfn-lint infra/template.yaml   → no findings
--- earlier (Phase 3.1 and before) ---
Bundled createReport with BEDROCK_MODEL_ID set (dummy creds): Bedrock 401 → logged no_access → rules fallback → 201
Playwright: report without location (no city configured) → 422 message shown, text kept
Manual smoke: curl /health, POST /reports (valid + invalid), GET /requests → all as expected
Playwright: /requests desktop + mobile, /report submit flow → OK, 0 console errors
```

## Exact next steps
0. (Owner) Redeploy for Phases 4–7, try one voice report on a phone, then `bash scripts/subscribe-alerts.sh <email>` and confirm the email: `git pull` then `bash scripts/deploy.sh`. Then Coordinator tab → close the 4 TEST reports.
1. (User) Configure AWS credentials; enable Claude Opus 5.5 model access in Bedrock (ap-south-1); approve the first `sam deploy`.
2. First deploy + live verification (HANDOFF.md "The exact next task").
3. Then Phase 5 (map, coordinator dashboard incl. in-app volunteer verification and claim release) or Phase 4 (voice); owner chooses.
