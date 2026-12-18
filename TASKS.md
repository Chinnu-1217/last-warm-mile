# TASKS: project checklist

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
- [ ] Cognito user pool + app client (SAM), groups `volunteers`, `coordinators`
- [ ] HTTP API JWT authorizer on protected routes
- [ ] Frontend auth (hosted UI or `amazon-cognito-identity-js`; decide and log in DECISIONS)
- [ ] `POST /volunteers` register profile; `verified=false` until a coordinator verifies
- [ ] `POST /requests/{id}/claim`: TransactWrite: Requests update `ConditionExpression status = OPEN` + Claims put `attribute_not_exists(request_id)`; 409 on conflict; must be verified
- [ ] `POST /requests/{id}/deliver`: only the claimer; condition `status = CLAIMED AND claimed_by = :me`; optional note
- [ ] Volunteer "My claims" view; enable Claim button in RequestCard
- [ ] Concurrent claim test (DynamoDB Local, `Promise.all` of 10 claims → exactly 1 succeeds)

## Phase 4: Voice reports
- [ ] S3 bucket (private, SSE, 1-day lifecycle expiry as safety net), CORS for PUT
- [ ] `POST /uploads/voice` → pre-signed PUT URL (content-type + size limit)
- [ ] Transcribe job (hi-IN / en-IN; identify-language if available), poll or EventBridge on completion
- [ ] Editable transcript in UI before submit
- [ ] Delete audio object after transcription

## Phase 5: Maps and coordinator dashboard
- [ ] Leaflet + OSM tiles; pin picker on Report page
- [ ] Colour-coded request markers (bands from `frontend/src/lib/format.ts`)
- [ ] Coordinator dashboard: requests by status, volunteers, verify volunteer
- [ ] Stock management (`GET/PUT /stock`)

## Phase 6: Advanced
- [ ] Duplicate detection: OPEN request within ~150 m and 2 h → merge (reports_count+1, append source_text), conditional update
- [ ] EventBridge (rate 10 min) → re-rank + escalate long-waiting critical requests
- [ ] SNS / in-app notifications

## Phase 7: Testing and deployment
- [ ] 40 simulated sample reports (`is_simulated=true`) seed script
- [ ] End-to-end workflow tests (Playwright)
- [ ] API validation / error handling review
- [ ] Amplify Hosting deploy (SPA rewrite rule `/<*>` → `/index.html`)
- [ ] README architecture diagram + demo script (< 3 min)
