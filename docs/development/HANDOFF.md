# HANDOFF: continue Last Warm Mile from here

> **Historical engineering notes.** Kept as written during development (including the notes for AI coding sessions).
> Phase status and next steps below may be out of date: the current overview is the [README](../../README.md) and the
> test record is [docs/TESTING.md](../TESTING.md). Files named here without a folder now live in `docs/` or `docs/development/`.

> **New Claude account: read this whole file, then `PROJECT_CONTEXT.md`, `DECISIONS.md`, `TASKS.md`.**
> Then **verify the code matches this file** (step 0 below) before changing anything. If the source code disagrees
> with this document, the code wins: update the docs first, then continue.

_Last updated: 2026-12-18 · Last completed: Phase 3.1 (claim / deliver)_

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
| Claim / deliver (conditional transactions), My claims UI | ✅ tested incl. 10-way race on DynamoDB Local + browser E2E |
| Cognito sign-in (managed login + PKCE), JWT authorizer, `/volunteers/me`, Profile page | ✅ tested (browser flow vs faked Cognito); **not deployed** |
| First AWS deploy + live verification | ❌ **next** (needs owner's go-ahead) |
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
npm run check                        # expect: backend 65 passed | 5 skipped, frontend 3 passed, builds OK (5 Lambda bundles)
ls backend/src/handlers backend/src/services   # handlers: claimRequest createReport deliverRequest health listRequests; services: bedrockExtractor geocoder requestService weather
grep -n "\[~\]\|\[!\]" TASKS.md      # anything in progress or blocked?
```
If a file listed below is missing, or `npm run check` fails, fix that **before** starting new work, and record it in
DEVELOPMENT_STATUS.md.

## Files created in Phase 1 (all new)
Phase 3.1 added: `backend/src/{domain/errors.ts,lib/auth.ts,repositories/deliverRules.ts,handlers/claimRequest.ts,handlers/deliverRequest.ts}`, `backend/tests/claims.test.ts`, `frontend/src/{lib/identity.tsx,components/DevIdentityPicker.tsx,pages/MyClaimsPage.tsx}`, `scripts/e2e/claim-flow.cjs`; modified repositories (claim/deliver), requestService, listRequests (`mine`), http.ts (error mapping, pathId), local server (path params, dev auth), SAM, frontend api/types/RequestCard/RequestsPage/App/main/styles.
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
DYNAMODB_ENDPOINT=http://localhost:8000 npx vitest run              # runs the 5 integration tests too (incl. 10-way claim race)
DYNAMODB_ENDPOINT=http://localhost:8000 npx tsx scripts/create-local-tables.ts
STORAGE_MODE=dynamodb REQUESTS_TABLE=lwm-requests CLAIMS_TABLE=lwm-claims DYNAMODB_ENDPOINT=http://localhost:8000 npx tsx src/local/server.ts
# then, with `npm run dev:web` running:  node ../scripts/e2e/claim-flow.cjs   (browser E2E of the claim loop)
# Sign-in wiring (fakes Cognito endpoints; second Vite instance needs --bypass-lock):
#   cd frontend && VITE_COGNITO_DOMAIN=https://lwm-test.auth.ap-south-1.amazoncognito.com VITE_COGNITO_CLIENT_ID=testclient \
#     npx vite --port 5174 --bypass-lock
#   BASE_URL=http://localhost:5174 node scripts/e2e/cognito-flow.cjs
```

## Dependencies installed
- backend: `@aws-sdk/client-dynamodb`, `@aws-sdk/lib-dynamodb`, `zod` (v4), `@anthropic-ai/sdk`, `@anthropic-ai/bedrock-sdk`; dev: `typescript` (v7), `tsx`, `vitest` (v5), `esbuild`, `@types/aws-lambda`, `@types/node`
- frontend: `react`/`react-dom` (v19), `react-router-dom` (v7); dev: `vite` (v8), `@vitejs/plugin-react`, `typescript`, `vitest`, `@types/react*`
- Do **not** add a UI kit, state library or ORM (DECISIONS D-014).

## Environment configuration required
- Local dev: nothing. Defaults work.
- AWS deploy: AWS account, credentials (`aws configure` or SSO), AWS CLI + SAM CLI, region `ap-south-1`.
- Frontend prod (Amplify console env vars): `VITE_API_BASE_URL` = `ApiUrl`, `VITE_COGNITO_DOMAIN` = `CognitoDomainUrl`, `VITE_COGNITO_CLIENT_ID` = `UserPoolClientId` (SAM outputs). Amplify needs an SPA rewrite: source `</^[^.]+$|\.(?!(css|gif|ico|jpg|js|png|txt|svg|woff|woff2|ttf|map|json|webp)$)([^.]+$)/>` → `/index.html` (200), so `/auth/callback` loads the app.
- Full variable list: `PROJECT_CONTEXT.md` §8.

## AWS resources already created
**None.** Nothing has been deployed. Do not assume any AWS resource exists; check with the user.

### Deploy (only with the user's go-ahead: it creates billable resources, though all are pay-per-use and cost ≈ $0 at demo scale)
**Owner approved the first deploy on 2026-12-18.** It must run with the owner's own AWS credentials (never the cloud
dev container's environment): `bash scripts/deploy.sh` shows the account, asks to confirm, runs `npm run check`,
`sam deploy` (change set confirmation), writes `frontend/.env.local` (public values) and runs `scripts/smoke-live.mjs`.
Then `node scripts/smoke-live.mjs <ApiUrl> --write` verifies Bedrock, Open-Meteo and Nominatim live (adds 2 TEST reports).
Manual equivalent:
```bash
npm run build --workspace backend
cd infra && sam deploy --guided   # samconfig.toml sets BedrockModelId=anthropic.claude-opus-5-5 (D-022), CityName/CityViewbox=Varanasi (D-025)
# deploy.sh also builds + publishes the frontend to Amplify (scripts/deploy-frontend.sh) and prints AppUrl.
# The Amplify URL is wired into Cognito callback/logout URLs and CORS automatically (D-034). BedrockModelId='' disables Bedrock.
# Enable Claude Opus 5.5 model access in the Bedrock console (ap-south-1) first.
```

## Known errors / unresolved issues
- Cognito sign-in not live-verified (no deploy yet). Local dev without `VITE_COGNITO_*` uses the DEV identity picker.
- Volunteer verification is done in the Cognito console (add to group `volunteers`); the user must then sign out/in.
- Not live-verified (no AWS / blocked hosts in the dev sandbox): Bedrock extraction, Nominatim, Open-Meteo. Failure paths are tested.
- Varanasi viewbox is approximate (D-025). Check it on a map.
- `BedrockResourceArn` defaults to `*` (only `bedrock-mantle:CreateInference`).
- A claim can't be released yet (CLAIMED → OPEN); a coordinator tool is needed (Phase 5).
- Claimed/delivered cards show the score stored at report time (not rescored); intentional.

## Last completed task
**Phase 5.1 coordinator tools (2026-12-19)**: in-app volunteer verification (D-035), release/close with status `CLOSED` (D-036), dashboard UI, tests + E2E. **Phase 5.2 map (D-037)** and **5.3 stock (D-038)** done too: Phase 5 is complete in code, not yet redeployed. **Phase 6 (2026-12-19)** done too: duplicate merge (D-039), 10-minute scheduled check + SNS alerts + dashboard "Needs attention" (D-040). Not yet redeployed. **Phase 4 voice (2026-12-19, D-043)** done after Phase 7: all phases are complete in code. **Phase 7 (2026-12-19)** done: demo seed (D-041), review fixes (D-042), README diagram, `docs/DEMO.md`. **Next:** owner redeploys, `bash scripts/subscribe-alerts.sh <email>`, rehearses docs/DEMO.md; then live-verify voice (one real recording: transcript appears, S3 bucket is empty afterwards, the Transcribe console shows no job). Remaining work: Bedrock access (AWS Support), CSP header, more Devanagari words if real transcripts miss them (`domain/devanagari.ts`).

Earlier: Phase 3.2: Cognito user pool/app client/domain/groups + `CognitoJwt` authorizer in SAM; `GET /volunteer/requests` (authorized, exact) vs public `GET /requests` (coarse) (D-029); `GET/PUT /volunteers/me`; frontend managed-login + PKCE sign-in without a library (D-030), Profile page. All checks green; both browser E2E scripts pass.

## Live status (2026-12-19)
Deployed by the owner: stack `last-warm-mile` (ap-south-1), API `https://is3qpiijr7.execute-api.ap-south-1.amazonaws.com`. Live smoke **14/15** after redeploy (Nominatim and Open-Meteo live-verified). Bedrock is blocked at the AWS account level ("Operation not allowed"); a Support case is pending, and nothing needs redeploying when it's lifted. **Web app live: https://main.d8owy1s2yakvw.amplifyapp.com** (Amplify, D-034; all smoke checks pass). Team guide: `docs/TEAM_ACCESS.md`. Then: sign-up → `volunteers` group → claim test; remove the 4 TEST reports.

## ▶ The exact next task (original deploy plan; steps 1–2 done)
**First deploy and live verification of the MVP loop. Ask the owner before running `sam deploy`** (creates billable, pay-per-use resources).
The pre-deploy audit is done: the owner must work through the checklist at the end of `docs/PRE_DEPLOY_AUDIT.md` first.
1. Owner prerequisites: AWS credentials for ap-south-1; Claude Opus 5.5 model access enabled in Bedrock; Budgets alert; data-location decision; Nominatim contact in `GeocoderUserAgent`.
2. `npm run build --workspace backend && cd infra && sam deploy --guided` (see Deploy above). Record the outputs in PROJECT_CONTEXT §9.
3. Live checks: `GET /health`; `POST /reports` with a Hinglish Varanasi report → `extraction_method: bedrock`, `temp_c` not null, geocoding without coordinates works; check the viewbox on a map.
4. Create two test users via the managed login page; add one to `volunteers` in the Cognito console; verify: unverified → claim 403, verified → claim 200, second volunteer → 409, `GET /requests` coarse vs `/volunteer/requests` exact, no token → 401 on authorized routes.
5. Frontend on Amplify (connect the GitHub repo, app root `frontend`, env vars + SPA rewrite from "Environment configuration"); redeploy SAM with `AllowedOrigin` and Amplify callback/logout URLs.
6. Update docs with live results (mark Bedrock/Nominatim/Open-Meteo/Cognito as live-verified); commit + push.

If the owner doesn't want to deploy yet: start **Phase 5** (Leaflet map on Report/Volunteer pages, coordinator dashboard with claim release and in-app volunteer verification). The brief's priority suggests deploying and demoing the MVP loop first.

## Rules for avoiding duplicate implementation
- **Search before creating:** `grep -rn "<thing>" backend/src frontend/src`. Extend existing modules instead of adding parallel ones.
- Scoring lives ONLY in `backend/src/domain/scoring.ts`. Extraction entry point is the `Extractor` type. HTTP helpers ONLY in `lib/http.ts`.
- New Lambda = new file in `backend/src/handlers/` exporting `handler` and a `make…Handler(getDeps)` factory, plus a route in `local/server.ts` and a function + least-privilege policy in `infra/template.yaml` (the build script picks up handler files automatically).
- New table access = a repository interface + Dynamo adapter + memory adapter, tested on DynamoDB Local.
- Frontend API calls only through `frontend/src/lib/api.ts`; response types in `frontend/src/lib/types.ts`.
- Tick items in TASKS.md as you go (`[~]` when starting, `[x]` when done and tested).
- At the end of every phase, update DEVELOPMENT_STATUS.md + this file, run `npm run check`, and commit.
