# TASKS: project checklist

> **Historical engineering notes.** Kept as written during development (including the notes for AI coding sessions).
> Phase status and next steps below may be out of date: the current overview is the [README](../../README.md) and the
> test record is [docs/TESTING.md](../TESTING.md). Files named here without a folder now live in `docs/` or `docs/development/`.

Legend: `[ ]` Not started · `[~]` In progress · `[x]` Completed · `[!]` Blocked

MVP priority: **REPORT → EXTRACT → RANK → CLAIM → DELIVERED**. When short on time, cut voice first, then stock, then
EventBridge re-ranking.

## Phase 0: Project setup and handoff system
- [x] Inspect repository (empty at start)
- [x] Create PROJECT_CONTEXT.md, DEVELOPMENT_STATUS.md, HANDOFF.md, DECISIONS.md, TASKS.md
- [x] npm workspaces monorepo (backend, frontend), git init
- [x] README.md
- [x] Pushed to GitHub: https://github.com/Chinnu-1217/last-warm-mile (public, default branch `main`)

## Phase 1: Foundation ✅
- [x] React + TypeScript (Vite) project
- [x] Folder structure (domain / repositories / services / handlers / lib)
- [x] Frontend routing: /, /report, /requests, /coordinator, 404
- [x] Responsive UI (desktop + mobile verified with Playwright screenshots)
- [x] AWS SAM template: 4 DynamoDB tables, HTTP API, Lambdas, least-privilege IAM (cfn-lint clean)
- [x] DynamoDB Local script creating the same tables (`backend/scripts/create-local-tables.ts`)
- [x] Typed report submission: `POST /reports` + Report page
- [x] Rule-based Hinglish/English extraction (people, need, place, urgency words)
- [x] Open-Meteo temperature lookup with graceful failure
- [x] Explainable priority scoring + breakdown UI
- [x] Ranked request listing: `GET /requests` (read-time rescoring, distance, privacy coarsening) + Volunteer page
- [x] Local dev server running the real Lambda handlers
- [x] Tests: 28 unit/handler tests + 2 DynamoDB Local integration tests (backend), 3 frontend

## Phase 2: Backend and AI
- [ ] **Deploy the Phase 1 stack to AWS** (`sam deploy --guided`). Needs user AWS credentials; ask before deploying
- [x] Bedrock extractor (`backend/src/services/bedrockExtractor.ts`): Anthropic SDK `AnthropicBedrockMantle` + structured outputs (zod), effort `low`, rules fallback on any error/refusal (unit-tested; bundled Lambda smoke-tested)
- [x] SAM: `BedrockModelId` / `BedrockResourceArn` parameters, `bedrock-mantle:CreateInference` only when a model is set, CreateReport timeout 15 s
- [x] Model chosen by owner: Claude Opus 5.5 (`anthropic.claude-opus-5-5`), set in `infra/samconfig.toml`
- [ ] **(User)** Enable Claude Opus 5.5 model access in the Bedrock console (ap-south-1) and approve the first deploy
- [ ] Narrow `BedrockResourceArn` from `*` to the model ARN once confirmed in the console / IAM docs
- [ ] Live-verify extraction quality on ~20 Hinglish samples once deployed
- [x] Nominatim geocoding of `place_text` when no coordinates are given (`services/geocoder.ts`: city viewbox, bounded, User-Agent, ≤1 req/s queue, cache of definitive answers only)
- [x] lat/lon optional (both-or-neither); 422 when no location can be resolved; `location_source` stored; UI handles it
- [x] Service city chosen: Varanasi (`CityName`/`CityViewbox` in `infra/samconfig.toml`, D-025)
- [ ] Check the Varanasi viewbox on a map after deploy; widen if outer areas are needed
- [ ] Live-verify Nominatim from AWS (blocked in dev sandbox)
- [ ] Reporter extraction correction (edit people/need before confirming): moved to Phase 4 with transcript editing
- [ ] Budget alert documented for Bedrock

## Phase 3: Volunteer workflow
### 3.1 Claim / deliver ✅
- [x] `lib/auth.ts`: caller from JWT claims (`sub`, `cognito:groups`); DEV-only `x-dev-user` header (local server only, refused in Lambda)
- [x] `POST /requests/{id}/claim`: TransactWrite (Requests `status = OPEN` condition + Claims `attribute_not_exists`); 401/403/404/409
- [x] `POST /requests/{id}/deliver`: only the claimer (`status = CLAIMED AND claimed_by = :me`), optional note ≤ 300; 401/403/404/409
- [x] `GET /requests?status=CLAIMED|DELIVERED&mine=1`
- [x] Concurrency test on DynamoDB Local: 10 parallel claims → exactly 1 wins, 9 × ConflictError
- [x] Frontend: Claim button, 409 message, My claims page (exact map link, Mark delivered + note, delivered history), DEV identity picker (dev builds only)
- [x] SAM: ClaimRequestFunction, DeliverRequestFunction, CLAIMS_TABLE, least-privilege IAM
- [x] Browser E2E on DynamoDB Local: `scripts/e2e/claim-flow.cjs`
### 3.2 Real sign-in ✅ (code complete; not deployed)
- [x] SAM: Cognito UserPool (email sign-in, self sign-up, email verification, Retain), public app client (code + PKCE, no secret), managed-login domain, groups `volunteers` + `coordinators`
- [x] HTTP API JWT authorizer `CognitoJwt` on claim, deliver, `GET/PUT /volunteers/me`, and a new authenticated route `GET /volunteer/requests` (exact locations); `GET /requests` stays public + coarse (D-029)
- [x] Frontend sign-in: managed login, auth code + PKCE, no library (D-030); `/auth/callback`; tokens in sessionStorage; refresh-token renewal; sign-out via `/logout`; DEV picker only in dev builds and hidden when a Cognito session exists
- [x] `GET/PUT /volunteers/me`: own profile (Volunteers table: name, active) + verification status; Profile page ("waiting for a coordinator")
- [x] Coordinator verification documented (Cognito console → add user to group `volunteers`) in README
- [x] Tests: cognito.test.ts (RFC 7636 PKCE vector, state check, token exchange, refresh), volunteers.test.ts, cfn-lint; browser E2E `scripts/e2e/cognito-flow.cjs` (faked Cognito endpoints) + `claim-flow.cjs`
- [ ] Live-verify sign-in against a deployed user pool (needs deploy)
- [ ] Release a claim (CLAIMED → OPEN) by the claimer or a coordinator (moved to Phase 5 coordinator tools)
- [ ] Coordinator UI to verify volunteers in-app (Phase 5; needs `cognito-idp:AdminAddUserToGroup` on a coordinator-only Lambda)

## Phase 4: Voice reports
- [x] S3 `VoiceBucket` (private, SSE-S3, TLS-only policy, BucketOwnerEnforced, 1-day lifecycle), CORS for POST from the app (2026-12-19, D-043)
- [x] `POST /voice/upload` → presigned **POST** (S3 enforces 1 KB–1 MB and content type; 2 min); webm/ogg/mp4
- [x] `POST /voice/transcribe` (daily cap `TranscribeDailyLimit`, default 50) → Transcribe with IdentifyLanguage hi-IN/en-IN; `GET /voice/transcribe/{id}` polled every 2 s
- [x] Editable transcript in the Report text box before submit; Devanagari → Hinglish keyword mapping so the rule extractor understands Hindi transcripts
- [x] Audio deleted right after transcription (and on start failure); Transcribe job + stored transcript deleted too
- [x] Tests: `voice.test.ts` (8), `devanagari.test.ts` (9), `lib/audio.test.ts`, `scripts/e2e/voice-flow.cjs` (fake microphone; S3/Transcribe stubbed) 6/6 PASS
- [ ] (Owner) after redeploy: try one real voice report on a phone (live S3 + Transcribe not yet verified)

## Phase 5: Maps and coordinator dashboard
- [x] 5.1 Coordinator tools (2026-12-19): in-app verify/unverify (Cognito `volunteers` group, D-035); release a claim (claimer or coordinator); close OPEN requests with a reason (new status `CLOSED`, D-036); "Release" on My claims; dashboard lists claimed + open requests
- [x] 5.2 Leaflet + OSM tiles (2026-12-19, D-037): colour-coded markers on Volunteer + Coordinator pages (exact dots for verified volunteers, ~700 m shaded areas for the public); tap-to-pin picker on the Report page; Leaflet lazy-loaded
- [x] 5.3 Stock (2026-12-19, D-038): `GET /stock` (verified volunteers + coordinators), `PUT /stock` (coordinators, optimistic `version`), `POST /stock/adjust` (atomic, never below 0; volunteers may only take 1–50); dashboard panel with low-stock flag + "blankets needed vs in stock"; "Pick up supplies" on My claims

## Phase 6: Advanced
- [x] 6.1 Duplicate merge (2026-12-19, D-039): same need, ≤ 150 m, last report ≤ 2 h ago → reports_count+1, people = max, texts appended (≤ 10), urgency words merged; conditional update on `updated_at` with 3 retries; identical text = `repeat` (not counted); reporter sees "added to an existing report"
- [x] 6.2 EventBridge Scheduler (rate 10 min) → `scheduledCheck` Lambda: rescores OPEN requests, escalates critical (score ≥ 50) unclaimed ≥ 30 min, flags claims ≥ 2 h without delivery; each alerted once via conditional write; failed send undoes the marks (D-040)
- [x] 6.3 SNS topic `AlertTopic` + `scripts/subscribe-alerts.sh` (no email in the repo); one summary email per run without coordinates/report text; dashboard "Needs attention" box with the same thresholds
- [ ] (Owner) after redeploy: `bash scripts/subscribe-alerts.sh <coordinator email>` and click the confirmation link

## Phase 7: Testing and deployment
- [x] 7.1 Demo data (2026-12-19, D-041): `backend/scripts/seed-demo.ts` (40 simulated Varanasi reports through the real ingest path → 35 requests, 5 merged; 3 delivered + 2 claimed by simulated volunteers) and `scripts/seed-demo.sh` for the live stack (typed confirmation); `--remove` deletes only `is_simulated` rows (conditional delete)
- [x] End-to-end workflow tests (Playwright): `scripts/e2e/` claim-flow, cognito-flow, coordinator-flow, stock-flow
- [x] 7.2 API validation / error handling review (2026-12-19, D-042): schemas, size limits, error mapping and escaping OK; fixed: scheduled-check retries (Scheduler 185 → 0, Lambda async 2 → 0); added browser security headers on Amplify (+ smoke check). Follow-up: Content-Security-Policy
- [x] Amplify Hosting deploy (SPA rewrite rule) — done in the deploy phase (D-034)
- [x] 7.3 README architecture diagram (Mermaid) + `docs/DEMO.md` (2:45 script, setup, fallbacks)

## Pre-deploy audit ✅ (2026-12-18, `docs/PRE_DEPLOY_AUDIT.md`)
- [x] Fixed: unverified signed-in users got exact locations (D-031)
- [x] Fixed: uncapped Bedrock cost on public POST /reports: daily cap + throttle + max_tokens 1024 (D-032)
- [x] Log retention, Cognito Lite + deletion protection, deploy-script stack guard (D-033)
- [x] All local tests incl. DynamoDB Local, both browser E2E, local SAM transform

## Deploy (owner approved 2026-12-18)
- [x] `scripts/deploy.sh` (identity check + confirm, check, sam deploy, outputs → frontend/.env.local, smoke test)
- [x] `scripts/smoke-live.mjs` (health, coarse public list, 401 on authorized routes / forged token / DEV header; `--write`: Bedrock, Open-Meteo, Nominatim)
- [x] First deploy by the owner (2026-12-19): stack `last-warm-mile`, ap-south-1, API `https://is3qpiijr7.execute-api.ap-south-1.amazonaws.com`
- [x] Live smoke 13/15 PASS (health, coarse public list, 401 on all authorized routes/forged token/DEV header, validation, report stored, Open-Meteo live)
- [!] Bedrock: owner's account gets "Error 400 Operation not allowed" for Anthropic models even in the console workbench → AWS Support case (account-level restriction); app falls back to rules
- [x] Geocode smoke failure: rule extractor missed "ke bahar" etc. → more Hindi postpositions added (redeploy needed)
- [x] Redeploy + smoke (2026-12-19): **14/15 PASS**, Nominatim live-verified (`place=varanasi junction station`)
- [ ] Test sign-up → add to `volunteers` group → claim with a real Cognito user
- [ ] Remove the 4 "TEST REPORT, please ignore" requests: after the 5.1 redeploy, Coordinator tab → Close request → "Test report"
- [x] Record outputs + smoke results in PROJECT_CONTEXT §9 / DEVELOPMENT_STATUS
- [x] Amplify hosting in the SAM stack + `scripts/deploy-frontend.sh` (manual zip deploy, no GitHub link); Cognito URLs + CORS wired automatically (D-034)
- [x] Redeployed 2026-12-19: web app live at https://main.d8owy1s2yakvw.amplifyapp.com; smoke with `--app` all PASS (app loads, SPA rewrite, CORS allows only the app origin)
- [ ] Teammates sign up; owner adds them to `volunteers`/`coordinators` (docs/TEAM_ACCESS.md)
- [ ] Add a contact to `GeocoderUserAgent` (currently `LastWarmMile/1.0`; Nominatim policy asks for one)
