# HANDOFF: continue Last Warm Mile from here

> **New Claude account: read this whole file, then `PROJECT_CONTEXT.md`, `DECISIONS.md`, `TASKS.md`.**
> Then **verify the code matches this file** (step 0 below) before changing anything. If the source code disagrees
> with this document, the code wins: update the docs first, then continue.

_Last updated: 2026-12-18 · Last completed: Phase 2.2 (Nominatim geocoding)_

## Project objective
Turn unstructured Hindi, English or Hinglish reports about people out in the cold into **ranked, explainable assistance
requests** that verified volunteers claim and deliver. Core loop: **REPORT → EXTRACT → RANK → CLAIM → DELIVERED**.
Stack: React + TS on Amplify; API Gateway HTTP API + Lambda (Node 22, TS); DynamoDB; Bedrock; Transcribe; Cognito;
S3; SNS; EventBridge; Leaflet/OSM; Nominatim; Open-Meteo.

## Current implementation status
| Module | Status |
|---|---|
| Docs / handoff system | ✅ |
| Domain: scoring, rule extractor, validation, geo | ✅ tested |
| DynamoDB repository (Requests) | ✅ tested on DynamoDB Local |
| `POST /reports`, `GET /requests`, `GET /health` | ✅ tested |
| Local API server | ✅ |
| SAM template (tables, API, 3 Lambdas, IAM) | ✅ cfn-lint clean, **not deployed** |
| Frontend: Home, Report, Volunteer list, Coordinator placeholder | ✅ |
| Bedrock extraction (Claude on bedrock-mantle, rules fallback) | ✅ tested with fake client + bundle smoke test; **not live-verified** |
| Nominatim geocoding (optional lat/lon, 422) | ✅ tested; **not live-verified**; off until a city is configured |
| Claim / deliver (conditional writes) | ❌ **next** |
| Cognito auth | ❌ |
| Voice (S3 + Transcribe) | ❌ |
| Map, coordinator dashboard, stock | ❌ |
| Duplicates, EventBridge, SNS | ❌ |
| Sample data, E2E tests, deployment, demo | ❌ |

## Repository
**https://github.com/Chinnu-1217/last-warm-mile** (PUBLIC). Default branch `main`; commit and push directly to `main` (no PRs) unless the owner says otherwise.
Because the repo is public: never commit `.env` files, AWS account IDs/keys, or real report data.

## Step 0: verify state (do this first, every handoff)
```bash
git clone https://github.com/Chinnu-1217/last-warm-mile && cd last-warm-mile
git log --oneline | head -5          # last commit should mention the phase in "Last completed task"
npm install
npm run check                        # expect: backend 52 passed | 2 skipped, frontend 3 passed, builds OK
ls backend/src/handlers backend/src/services   # handlers: createReport health listRequests; services: bedrockExtractor geocoder requestService weather
grep -n "\[~\]\|\[!\]" TASKS.md      # anything in progress or blocked?
```
If a file listed below is missing, or `npm run check` fails, fix that **before** starting new work, and record it in
DEVELOPMENT_STATUS.md.

## Files created in Phase 1 (all new)
Phase 2.2 added: `backend/src/services/geocoder.ts`, `backend/tests/geocoder.test.ts`; modified domain/types + validation, requestService (resolveLocation, UnresolvableLocationError), createReport handler (422), SAM city params, frontend ReportPage/RequestCard/types/api.
Phase 2.1 added: `backend/src/services/bedrockExtractor.ts`, `backend/tests/bedrockExtractor.test.ts`; modified `backend/src/handlers/createReport.ts`, `backend/scripts/build.mjs` (bundle all deps), `infra/template.yaml` (Bedrock params/IAM), docs.

```
package.json, package-lock.json, .gitignore, README.md
PROJECT_CONTEXT.md, DEVELOPMENT_STATUS.md, HANDOFF.md, DECISIONS.md, TASKS.md
backend/package.json, backend/tsconfig.json
backend/src/domain/{types,scoring,ruleExtractor,validation,geo}.ts
backend/src/repositories/{requestRepository,dynamoRequestRepository,memoryRequestRepository}.ts
backend/src/services/{requestService,weather}.ts
backend/src/handlers/{createReport,listRequests,health}.ts
backend/src/lib/{http,config}.ts
backend/src/local/server.ts
backend/scripts/{build.mjs,create-local-tables.ts}
backend/tests/{scoring,ruleExtractor,handlers,dynamo.integration}.test.ts
frontend/{package.json,tsconfig.json,vite.config.ts,index.html,.env.example,public/favicon.svg}
frontend/src/{main.tsx,App.tsx,styles.css}
frontend/src/pages/{HomePage,ReportPage,RequestsPage,CoordinatorPage,NotFoundPage}.tsx
frontend/src/components/{RequestCard,ScoreBreakdown,StatusMessage}.tsx
frontend/src/lib/{api,types,format,useGeolocation}.ts, frontend/src/lib/format.test.ts
infra/template.yaml, infra/samconfig.toml
```
Directory tree with explanations: `PROJECT_CONTEXT.md` §4.

## Commands
```bash
npm install                          # root; installs both workspaces
npm run dev:api                      # local API on :3001 (in-memory store persisted to backend/.local-data/)
# with Varanasi geocoding locally (calls nominatim.openstreetmap.org):
# CITY_NAME=Varanasi CITY_VIEWBOX=82.85,25.20,83.10,25.45 npm run dev:api
npm run dev:web                      # Vite on :5173, proxies /api → :3001
npm run check                        # typecheck + all tests + builds (run before every commit)
npm test --workspace backend
npm run build --workspace backend    # Lambda bundles → backend/dist/<fn>/index.mjs (needed before sam deploy)
```
### DynamoDB Local (optional, for testing the real DynamoDB code)
```bash
# Download once (needs Java 17+): https://s3.us-west-2.amazonaws.com/dynamodb-local/dynamodb_local_latest.tar.gz
java -Djava.library.path=./DynamoDBLocal_lib -jar DynamoDBLocal.jar -inMemory -port 8000
cd backend
DYNAMODB_ENDPOINT=http://localhost:8000 npx vitest run              # runs the 2 integration tests too
DYNAMODB_ENDPOINT=http://localhost:8000 npx tsx scripts/create-local-tables.ts
STORAGE_MODE=dynamodb REQUESTS_TABLE=lwm-requests DYNAMODB_ENDPOINT=http://localhost:8000 npx tsx src/local/server.ts
```

## Dependencies installed
- backend: `@aws-sdk/client-dynamodb`, `@aws-sdk/lib-dynamodb`, `zod` (v4), `@anthropic-ai/sdk`, `@anthropic-ai/bedrock-sdk`; dev: `typescript` (v7), `tsx`, `vitest` (v5), `esbuild`, `@types/aws-lambda`, `@types/node`
- frontend: `react`/`react-dom` (v19), `react-router-dom` (v7); dev: `vite` (v8), `@vitejs/plugin-react`, `typescript`, `vitest`, `@types/react*`
- Do **not** add a UI kit, state library or ORM (DECISIONS D-014).

## Environment configuration required
- Local dev: nothing. Defaults work.
- AWS deploy: AWS account, credentials (`aws configure` or SSO), AWS CLI + SAM CLI, region `ap-south-1`.
- Frontend prod: `VITE_API_BASE_URL` = SAM output `ApiUrl` (set in Amplify console env vars).
- Full variable list: `PROJECT_CONTEXT.md` §8.

## AWS resources already created
**None.** Nothing has been deployed. Do not assume any AWS resource exists; check with the user.

### Deploy (only with the user's go-ahead: it creates billable resources, though all are pay-per-use and cost ≈ $0 at demo scale)
```bash
npm run build --workspace backend
cd infra && sam deploy --guided   # samconfig.toml sets BedrockModelId=anthropic.claude-opus-5-5 (D-022), CityName/CityViewbox=Varanasi (D-025)
# Add AllowedOrigin=https://<amplify-domain> once the frontend is on Amplify. BedrockModelId='' disables Bedrock.
# Enable Claude Opus 5.5 model access in the Bedrock console (ap-south-1) first.
```

## Known errors / unresolved issues
- Not live-verified (no AWS / blocked hosts in the dev sandbox): Bedrock extraction, Nominatim, Open-Meteo. All failure paths are tested and degrade gracefully.
- Service city is Varanasi (D-025); geocoding is on in deployed config. The viewbox is approximate, so check it on a map.
- `BedrockResourceArn` defaults to `*` (only `bedrock-mantle:CreateInference`). Narrow it once the model ARN is confirmed.
- Rule extractor edge case: English "do" + people noun → 2 (Bedrock path avoids it).
- Old local/dev items have no `location_source` (frontend treats it as optional).

## Last completed task
Phase 2.2: Nominatim geocoding (`services/geocoder.ts`), optional coordinates with 422 fallback, `location_source`, SAM city parameters, UI updates. All checks green; UI 422 flow verified in Playwright.

## ▶ The exact next task
**Phase 3.1: claim and deliver with DynamoDB conditional writes (core MVP loop).** Build the backend first with a pluggable identity, then add Cognito in 3.2.
1. `backend/src/lib/auth.ts`: `getCaller(event) → { sub, groups: string[] } | null` from `event.requestContext.authorizer.jwt.claims` (`sub`, `cognito:groups`). Local server: accept header `x-dev-user: <sub>[,group]` **only when `STORAGE_MODE=memory`** (never in Lambda), clearly labelled DEV ONLY.
2. Extend `RequestRepository` with:
   - `claim(id, volunteerId, at)`: Dynamo `TransactWriteItems`: (a) Update Requests `SET #s = :claimed, claimed_by = :v, claimed_at = :at, updated_at = :at` with `ConditionExpression: #s = :open`; (b) Put Claims `{request_id, volunteer_id, claimed_at}` with `attribute_not_exists(request_id)`. A `TransactionCanceledException` with `ConditionalCheckFailed` → domain `ConflictError`.
   - `deliver(id, volunteerId, at, note?)`: Update Requests `SET #s = :delivered, delivered_at` with condition `#s = :claimed AND claimed_by = :v`; Update Claims `delivered_at`, `note` (transaction).
   - Memory adapter: same semantics (synchronous check-and-set).
   - Add `CLAIMS_TABLE` env + SAM env var; IAM: `dynamodb:UpdateItem` on Requests, `dynamodb:PutItem`/`UpdateItem` on Claims (TransactWriteItems needs the per-item actions).
3. Handlers: `POST /requests/{id}/claim` (409 if already claimed, 404 if missing, 401 if no caller), `POST /requests/{id}/deliver` body `{note?: string ≤ 300}` (403 if not the claimer, 409 if not CLAIMED). `GET /requests?status=CLAIMED&mine=1` for "my claims". Add routes to `local/server.ts` (path params) and SAM.
4. Volunteers must be `verified` to claim. Until Cognito/registration exists (3.2), treat callers in group `volunteers` as verified; document it.
5. Tests: unit (memory) + **DynamoDB Local concurrency test**: 10 parallel claims on one request → exactly 1 success, 9 × 409.
6. Frontend: enable the Claim button when "signed in" (temporary dev identity picker in local mode only), "My claims" list, Delivered button with an optional note.
7. Update docs; commit + push to `main`.

Then Phase 3.2: Cognito user pool + HTTP API JWT authorizer + frontend sign-in, replacing the dev identity.

## Rules for avoiding duplicate implementation
- **Search before creating:** `grep -rn "<thing>" backend/src frontend/src`. Extend existing modules instead of adding parallel ones.
- Scoring lives ONLY in `backend/src/domain/scoring.ts`. Extraction entry point is the `Extractor` type. HTTP helpers ONLY in `lib/http.ts`.
- New Lambda = new file in `backend/src/handlers/` exporting `handler` and a `make…Handler(getDeps)` factory, plus a route in `local/server.ts` and a function + least-privilege policy in `infra/template.yaml` (the build script picks up handler files automatically).
- New table access = a repository interface + Dynamo adapter + memory adapter, tested on DynamoDB Local.
- Frontend API calls only through `frontend/src/lib/api.ts`; response types in `frontend/src/lib/types.ts`.
- Tick items in TASKS.md as you go (`[~]` when starting, `[x]` when done and tested).
- At the end of every phase, update DEVELOPMENT_STATUS.md + this file, run `npm run check`, and commit.
