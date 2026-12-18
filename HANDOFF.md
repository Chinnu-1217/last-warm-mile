# HANDOFF: continue Last Warm Mile from here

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
| Cognito auth (real sign-in) | ❌ **next** (DEV identity stands in locally) |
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
- **No real sign-in yet.** Deployed claim/deliver return 401 (fail closed) until Cognito + the JWT authorizer are added (Phase 3.2). Locally, dev builds use the DEV identity picker.
- Not live-verified (no AWS / blocked hosts in the dev sandbox): Bedrock extraction, Nominatim, Open-Meteo. Failure paths are tested.
- Varanasi viewbox is approximate (D-025). Check it on a map.
- `BedrockResourceArn` defaults to `*` (only `bedrock-mantle:CreateInference`).
- A claim can't be released yet (CLAIMED → OPEN); a coordinator tool is needed (Phase 3.2/5).
- Claimed/delivered cards show the score stored at report time (not rescored); intentional.

## Last completed task
Phase 3.1: claim/deliver with DynamoDB conditional transactions, auth helper with DEV identity, My claims UI, SAM functions. All checks green; 10-way race on DynamoDB Local → 1 winner; browser E2E of report → claim → blocked second claim → delivered passes.

## ▶ The exact next task
**Phase 3.2: Amazon Cognito sign-in (replaces the DEV identity in deployed builds).**
1. SAM: `AWS::Cognito::UserPool` (email sign-in, self sign-up allowed, email verification, strong password policy, `DeletionPolicy: Retain`), `UserPoolClient` (no secret, SPA, auth code + PKCE, callback/logout URLs from parameters incl. `http://localhost:5173`), `UserPoolDomain` (managed login), `UserPoolGroup` × 2 (`volunteers`, `coordinators`).
2. HTTP API: add `Auth.Authorizers.CognitoJwt` (issuer `https://cognito-idp.${AWS::Region}.amazonaws.com/${UserPool}`, audience = client id) and set it on the claim and deliver routes. GET /requests stays public, but if an `Authorization` header is present, verify it in the Lambda (or add a second authorized route such as `GET /volunteer/requests`): decide and log in DECISIONS. **Never trust unverified JWTs.**
3. Frontend: decide between Cognito managed login (redirect + PKCE, minimal code) and `amazon-cognito-identity-js` (in-app forms); log the decision. Store tokens in memory or sessionStorage, send `Authorization: Bearer <id or access token>`, refresh on expiry, sign-out. Keep `DevIdentityPicker` for `import.meta.env.DEV` only.
4. `POST /volunteers` (authenticated): create/update own profile in the Volunteers table (`id = sub`, name, active). Coordinators verify via the Cognito console for now (add to the `volunteers` group), documented in README.
5. Outputs: `UserPoolId`, `UserPoolClientId`, `CognitoDomain` → frontend env `VITE_COGNITO_*`.
6. Tests: auth parsing, `/volunteers` handler, cfn-lint; re-run `scripts/e2e/claim-flow.cjs`.
7. Update docs; commit + push to `main`.

Then Phase 4 (voice) or Phase 5 (map + coordinator); the owner chooses. The brief's priority suggests deploying and demoing the MVP loop first.

## Rules for avoiding duplicate implementation
- **Search before creating:** `grep -rn "<thing>" backend/src frontend/src`. Extend existing modules instead of adding parallel ones.
- Scoring lives ONLY in `backend/src/domain/scoring.ts`. Extraction entry point is the `Extractor` type. HTTP helpers ONLY in `lib/http.ts`.
- New Lambda = new file in `backend/src/handlers/` exporting `handler` and a `make…Handler(getDeps)` factory, plus a route in `local/server.ts` and a function + least-privilege policy in `infra/template.yaml` (the build script picks up handler files automatically).
- New table access = a repository interface + Dynamo adapter + memory adapter, tested on DynamoDB Local.
- Frontend API calls only through `frontend/src/lib/api.ts`; response types in `frontend/src/lib/types.ts`.
- Tick items in TASKS.md as you go (`[~]` when starting, `[x]` when done and tested).
- At the end of every phase, update DEVELOPMENT_STATUS.md + this file, run `npm run check`, and commit.
