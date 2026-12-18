# DEVELOPMENT_STATUS

_Last updated: 2026-12-18 · Phase 2.1 complete_

## Current phase
**Phase 1 (Foundation): COMPLETE. Phase 2 (Backend and AI): in progress**: 2.1 Bedrock extraction done; next 2.2 Nominatim geocoding.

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
Phase 2. 2.1 is done (Bedrock extractor). Nothing is half-finished.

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
| Responsive UI | Playwright desktop 1100 px + iPhone 13 screenshots; no console errors |

## Simulated vs real
- **Real but not live-verified:** Bedrock extractor (needs an AWS account with model access).
- **Real:** scoring, rule extraction, validation, DynamoDB adapter, Open-Meteo client code, Lambda handlers, SAM template.
- **Local-only:** `MemoryRequestRepository` (refused inside Lambda) and `backend/src/local/server.ts`.
- **Not yet verified live:** Open-Meteo (the dev sandbox blocks the host, so temperature shows "unknown" locally and the code path for failures is exercised); nothing deployed to AWS.
- **Not implemented yet:** Nominatim, Cognito, claim/deliver, voice, maps, duplicates, EventBridge, SNS.

## Known bugs / limitations
1. Rule extractor is heuristic: English "do" (Hindi "two") right before a people noun counts as 2 ("what do people need" → 2). Bedrock will supersede it.
2. Lat/lon are required on `POST /reports` until Nominatim geocoding lands (Phase 2).
3. Claim button is visible but disabled (Phase 3).
4. `urgency_words` are displayed but not scored (by design: the spec formula has no urgency term).
5. Frontend `lib/types.ts` duplicates backend response types by hand: keep in sync.

## Last successful test results (2026-12-18)
```
npm run check            (root: typecheck + tests + build)
  backend   Tests 39 passed | 2 skipped (41)   # integration tests skip without DYNAMODB_ENDPOINT
  frontend  Tests 3 passed (3)
  build     Built 3 Lambda bundles: createReport, health, listRequests; vite build OK
DYNAMODB_ENDPOINT=http://localhost:8000 npx vitest run   (backend, DynamoDB Local running)
  Tests 30 passed (30)
cfn-lint infra/template.yaml   → no findings
Bundled createReport with BEDROCK_MODEL_ID set (dummy creds): Bedrock 401 → logged no_access → rules fallback → 201
Manual smoke: curl /health, POST /reports (valid + invalid), GET /requests → all as expected
Playwright: /requests desktop + mobile, /report submit flow → OK, 0 console errors
```

## Exact next steps
1. (User) Configure AWS credentials, enable Claude Opus 5.5 model access in the Bedrock console (ap-south-1) (model chosen: D-022), and approve the first `sam deploy` (HANDOFF.md §Deploy).
2. Phase 2.2: Nominatim geocoding + optional lat/lon (HANDOFF.md "The exact next task").
3. Phase 3: Cognito + claim/deliver with conditional writes (core MVP loop).
