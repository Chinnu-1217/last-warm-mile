# Testing record

This page records which checks were run for the interface redesign on branch `ui/varanasi-pilot` (based on `934e0d3`), and which were not. **A skipped check is not a pass.**

Environment: Linux container, Node 22.23, npm 10.9, Chromium through Playwright 1.63 (headless). Every run used the local API with an in-memory store in a fresh, empty folder per test. No AWS credentials were used and no live services were called. Map tiles were stubbed: the test scripts serve a blank image, and the sandbox blocks `tile.openstreetmap.org` anyway.

## Automated checks

| Check | Command | Before the redesign | After |
|---|---|---|---|
| Typecheck, unit tests, build (both workspaces) | `npm run check` | Pass. Backend 128 passed, 15 skipped (DynamoDB Local integration tests, opt-in). Frontend 16 passed | Pass. Backend 129 passed, 15 skipped (latest run, 2026-12-20). Frontend 27 passed |
| Service-area helper | `frontend/src/lib/serviceArea.test.ts` | n/a (new) | 10 tests pass: inclusive edges, points just outside each edge, swapped lat/lon, NaN and Infinity, remote origin ignored, server order preserved, zero and null distances, approximate points near the edge sent to review, stale-selection clearing |
| Claim race | `node scripts/e2e/claim-flow.cjs` | Pass | Pass. Anonymous report with a map pin; two verified volunteers; one claim succeeds and the other gets 409 (“Another volunteer just claimed this request…”); delivery with a note shows up in history; the open list is empty afterwards |
| Coordinator tools | `node scripts/e2e/coordinator-flow.cjs` | Pass | Pass. A volunteer is blocked from the dashboard; verify; volunteer claims and releases; coordinator releases a stuck claim; close with a reason; volunteers no longer see the closed request |
| Stock conflicts | `node scripts/e2e/stock-flow.cjs` | Pass | Pass. A stale coordinator save is refused and reloads; a volunteer pickup is recorded once; taking more than is left is refused; anonymous `GET /stock` returns 401 |
| Voice | `node scripts/e2e/voice-flow.cjs` | Pass | Pass. Chromium’s fake microphone records; S3 upload and Transcribe are **mocked in the browser**; the Devanagari transcript lands in the text box; the real local API extracts it |
| Cognito PKCE | `node scripts/e2e/cognito-flow.cjs` (Vite with test Cognito env) | Pass | Pass. PKCE S256 verifier matches; code grant; signed-in email shown; DEV picker hidden; Bearer token on `/volunteer/requests`; replayed callback rejected. Console shows only blocked tile requests |

`claim-flow` makes the two claim attempts one after the other: the second volunteer's page still shows the request, the first claim succeeds, and the second gets 409. Truly simultaneous claiming against the live DynamoDB tables has not been independently verified. The earlier DynamoDB Local race test is listed under “Earlier recorded results”.

No e2e script or selector was changed. The redesign keeps every label and class the scripts depend on (see “Selector compatibility” below).

## Extra browser checks for the redesign

These were run with a throwaway Playwright script against 40 locally seeded SIMULATED reports. The script is not committed. All 19 assertions passed on two consecutive runs.

- **Phone (390 px).** The queue starts on the list with the map hidden. “Show on map” switches to the map tab, and the map has a real size (no zero-width Leaflet). Selection is kept when switching back. The open mobile menu sits above the map.
- **Inside Varanasi.** “Within 5 km” and “Within 10 km” stay disabled until a location is shared. With a location at Godowlia, 5 km showed 28 of 30, every card within 5 km, and the map showed the same 28 requests plus the volunteer’s position.
- **Remote viewer (Delhi).** The radius filters stay disabled and a notice explains why. The map stays at city zoom (tile zoom 12). The out-of-area record is not in the Varanasi list. No distances are shown.
- **Report.** A pin outside Varanasi shows “This pilot covers Varanasi. Choose where you saw the person.” and disables submit. “Clear location” re-enables it. A text-only report with an unknown place gets 422, and the typed text is kept. Submitting with a Varanasi pin shows the receipt. “Report another” clears the text and the location.
- **Reduced motion.** The home page renders at 768 px with `prefers-reduced-motion: reduce`.
- **Profile menu (Cognito build).** It opens at 1440 px and 390 px. Escape closes it and returns focus to the trigger.
- **No console errors**, apart from the expected 4xx responses (422 and 409) that the scripts trigger on purpose.

A Leaflet “`_leaflet_pos`” error found during these checks was fixed. It happened when a programmatic zoom was still animating as the map unmounted. Programmatic map moves are now instant, and user zoom still animates.

## Screens reviewed by screenshot

Home at 1440, 768, 390 and 360 px. Report at 390 and 1440 px. The queue at 1440, 768 and 390 px, for a verified and an unverified user. My claims and the coordinator dashboard at 1440 and 390 px. Not found at 390 px. The Cognito gate and the profile menu. No horizontal overflow was detected at any of these widths.

## Not run, and why

| Check | Why not |
|---|---|
| Any live AWS check (`scripts/smoke-live.mjs`, deployed Cognito, real S3 and Transcribe, SNS email, Bedrock) | Out of scope: no credentials, and no live calls or deployment were allowed |
| DynamoDB Local integration tests and `claim-flow` on DynamoDB | DynamoDB Local isn't installed here. The in-memory store was used |
| Real map tiles, offline-tile behaviour | `tile.openstreetmap.org` is blocked in the test environment |
| Place-name geocoding (Nominatim) | Not configured in the local API, and the host isn't reachable |
| Real microphone and real devices (iOS Safari, Android Chrome) | Headless Chromium only |
| Screen reader pass (NVDA, VoiceOver) | No screen reader available. Keyboard and focus were checked only for the menus and disclosures above |
| 1440 px Firefox and Safari | Only Chromium is installed |

## Live deployment checks

The table above covers the redesign test run, which made no live calls. Results for the deployed stack (`last-warm-mile`, `ap-south-1`) were recorded separately.

Recorded by the project owner with `scripts/smoke-live.mjs` on 2026-12-19:

| Run | Result |
|---|---|
| First deploy, `--write` | 13 of 15 checks passed. Passed: health; coarse public list; 401 on every authorized route without a token, with a forged token and with the DEV header; invalid report rejected with 400; report with coordinates stored with 201; live Open-Meteo temperature; score and reason. Failed: Bedrock extraction (the account returns “Operation not allowed” for Anthropic models, so the rule-based parser was used) and geocoding of one sample report (the parser found no place, which was then fixed) |
| Redeploy, `--write` | 14 of 15 passed. Nominatim was verified live (a report without coordinates resolved to `varanasi junction station`, `location_source=geocoded`). Only Bedrock still failed |
| Web app, `--app` | All checks passed: the app loads (200), the `/auth/callback` SPA rewrite works (200), and CORS allows the app origin and refuses others |

Confirmed by the team on the deployed application:

- Hindi and English voice transcription works.
- Extraction uses the rule-based parser; Amazon Bedrock is unavailable on the account.
- Coordinator dashboard warnings are available. Automated email alerts are inactive.

Live smoke runs with `--write` add clearly labelled TEST reports. Close them from the Coordinator dashboard with the reason “Test report”.

## Earlier recorded results

These come from the development notes for 2026-12-18 and 2026-12-19, before the redesign:

- **DynamoDB Local:** 136 of 136 backend tests passed, including the opt-in integration tests (Phase 4, 2026-12-19). In those tests, 10 concurrent claims on one request produced exactly 1 winner and 9 conflicts. A 20-way concurrent stock pickup never took stock below zero, and 10 concurrent Bedrock budget calls with a limit of 3 allowed exactly 3.
- **Infrastructure:** `cfn-lint infra/template.yaml` reported no findings. The local SAM transform produced 72 resources.
- **Browser flows on DynamoDB Local:** `claim-flow` passed (report, claim, second volunteer gets 409, delivered with a note).

## Running the checks locally

Run these from the repository root unless noted otherwise.

```bash
npm ci
npm run check
```

**Local API with Varanasi geocoding** (calls `nominatim.openstreetmap.org`):

```bash
CITY_NAME=Varanasi CITY_VIEWBOX=82.85,25.20,83.10,25.45 npm run dev:api
```

### Run DynamoDB Local

These are the opt-in integration tests, which are skipped without `DYNAMODB_ENDPOINT`. You need Java 17+ and DynamoDB Local (https://s3.us-west-2.amazonaws.com/dynamodb-local/dynamodb_local_latest.tar.gz). Start it from its folder:

```bash
java -Djava.library.path=./DynamoDBLocal_lib -jar DynamoDBLocal.jar -inMemory -port 8000
```

Then, from `backend/`:

```bash
DYNAMODB_ENDPOINT=http://localhost:8000 npx vitest run
DYNAMODB_ENDPOINT=http://localhost:8000 npx tsx scripts/create-local-tables.ts
STORAGE_MODE=dynamodb REQUESTS_TABLE=lwm-requests CLAIMS_TABLE=lwm-claims DYNAMODB_ENDPOINT=http://localhost:8000 npx tsx src/local/server.ts
```

### Browser flows

With the local API and `npm run dev:web` running, run each flow from the repository root, for example `node scripts/e2e/claim-flow.cjs`. Each script lists its prerequisites at the top. `claim-flow`, `coordinator-flow` and `stock-flow` expect an empty store.

The Cognito flow needs a second Vite instance with test Cognito settings. Vite allows one dev server per project, so stop `npm run dev:web` first, or pass `--bypass-lock`:

```bash
cd frontend && VITE_COGNITO_DOMAIN=https://lwm-test.auth.ap-south-1.amazoncognito.com VITE_COGNITO_CLIENT_ID=testclient npx vite --port 5174
```

```bash
BASE_URL=http://localhost:5174 node scripts/e2e/cognito-flow.cjs
```

## Selector compatibility

The e2e scripts rely on these texts and selectors, and the redesign keeps them: “Enter coordinates manually”, the three example report chips, “Speak instead” and “Stop”, “The report has been received” and `.facts`, “Claim this request”, `.ok-box` and `.error-box` (claim results), “Go to My claims”, “Mark delivered”, “Release”, “Delivered (1)”, “Nothing claimed right now”, “No open requests”, “Volunteer sign in” (a single button on `/requests` for signed-out visitors in a Cognito build), `.request-card`, `.people li`, `.tag.ok`, “not verified”, “Verify” and “Unverify”, “Release claim”, “No open claims.”, `.stock`, `.stock tr`, `.stock strong`, `.stock-add button`, “Pick up supplies” (now inside the “Collect supplies” panel’s description), and the stock input labels.

Two kit suggestions were adapted to keep the tests valid without editing `scripts/`:

- The report examples stay visible as compact chips instead of going behind “See examples”, because `claim-flow` clicks one.
- The sign-in button in the header is hidden on `/requests` for signed-out visitors, so the page’s own “Volunteer sign in” is the only button with that name there.
