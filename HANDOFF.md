# HANDOFF: continue Last Warm Mile from here

> **New Claude account: read this whole file, then `PROJECT_CONTEXT.md`, `DECISIONS.md`, `TASKS.md`.**
> Then **verify the code matches this file** (step 0 below) before changing anything. If the source code disagrees
> with this document, the code wins: update the docs first, then continue.

_Last updated: 2026-12-18 · Last completed: Phase 1 (Foundation)_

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
| Bedrock extraction | ❌ next |
| Nominatim geocoding | ❌ |
| Cognito, claim, deliver | ❌ |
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
npm run check                        # expect: backend 28 passed | 2 skipped, frontend 3 passed, builds OK
ls backend/src/handlers              # createReport.ts health.ts listRequests.ts (+ whatever later phases added)
grep -n "\[~\]\|\[!\]" TASKS.md      # anything in progress or blocked?
```
If a file listed below is missing, or `npm run check` fails, fix that **before** starting new work, and record it in
DEVELOPMENT_STATUS.md.

## Files created in Phase 1 (all new)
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
- backend: `@aws-sdk/client-dynamodb`, `@aws-sdk/lib-dynamodb`, `zod` (v4); dev: `typescript` (v7), `tsx`, `vitest` (v5), `esbuild`, `@types/aws-lambda`, `@types/node`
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
cd infra && sam deploy --guided --parameter-overrides AllowedOrigin=https://<amplify-domain>
```

## Known errors / unresolved issues
- Open-Meteo could not be reached from the original dev sandbox (network policy), so the live call is unverified; failure path is tested.
- Rule extractor edge case: English "do" + people noun → 2.
- POST /reports requires lat/lon until geocoding exists.
- See DEVELOPMENT_STATUS.md "Known bugs".

## Last completed task
Phase 1, all items: foundation, typed report → ranked list, SAM template, docs. All checks green (see DEVELOPMENT_STATUS.md).

## ▶ The exact next task
**Phase 2.1: Bedrock structured extraction with validated JSON and rule fallback.**
1. `npm i -w backend @aws-sdk/client-bedrock-runtime`.
2. Create `backend/src/services/bedrockExtractor.ts`:
   - `createBedrockExtractor({ client, modelId, timeoutMs })` returns `Extractor` (type in `services/requestService.ts`).
   - Use the **Converse API** (`ConverseCommand`), temperature 0, a system prompt that requires ONLY JSON
     `{ "place_text": string|null, "people": int 1-50, "need": one of NEED_TYPES, "urgency_words": string[] }`,
     with Hinglish few-shot examples (e.g. "2 log station gate ke paas, kambal nahi hai").
   - Parse the first `{…}` block, validate with a zod schema, clamp people, lower-case need.
   - On ANY error (access denied, throttling, timeout, invalid JSON, zod failure) → log a warning and `return extractWithRules(text)`.
     The result must set `method: 'bedrock'` only when the LLM output validated.
3. In `handlers/createReport.ts`, use the Bedrock extractor when `BEDROCK_MODEL_ID` env is set, otherwise rules.
4. SAM: add `BEDROCK_MODEL_ID` parameter + env var, and IAM `bedrock:InvokeModel` on **that model's ARN only**
   (and the inference-profile ARN if a cross-region profile ID is used).
5. Tests: `backend/tests/bedrockExtractor.test.ts` with a fake client (`{ send: async () => ({ output: { message: { content: [{ text }] } } }) }`)
   covering valid JSON, JSON wrapped in prose, invalid need, missing fields, thrown error → rules fallback.
6. Ask the user which Bedrock model is enabled in their account (a small, cheap model is enough) and to confirm the exact model ID in the Bedrock console. Do not guess IDs.
7. Update docs (TASKS, DEVELOPMENT_STATUS, HANDOFF, PROJECT_CONTEXT §3/§8, DECISIONS if needed) and commit.

Then Phase 2.2: Nominatim geocoding (`services/geocoder.ts`: city-bounded `viewbox`, custom `User-Agent` without personal data, 1 req/s, timeout, null on failure), making lat/lon optional.

## Rules for avoiding duplicate implementation
- **Search before creating:** `grep -rn "<thing>" backend/src frontend/src`. Extend existing modules instead of adding parallel ones.
- Scoring lives ONLY in `backend/src/domain/scoring.ts`. Extraction entry point is the `Extractor` type. HTTP helpers ONLY in `lib/http.ts`.
- New Lambda = new file in `backend/src/handlers/` exporting `handler` and a `make…Handler(getDeps)` factory, plus a route in `local/server.ts` and a function + least-privilege policy in `infra/template.yaml` (the build script picks up handler files automatically).
- New table access = a repository interface + Dynamo adapter + memory adapter, tested on DynamoDB Local.
- Frontend API calls only through `frontend/src/lib/api.ts`; response types in `frontend/src/lib/types.ts`.
- Tick items in TASKS.md as you go (`[~]` when starting, `[x]` when done and tested).
- At the end of every phase, update DEVELOPMENT_STATUS.md + this file, run `npm run check`, and commit.
