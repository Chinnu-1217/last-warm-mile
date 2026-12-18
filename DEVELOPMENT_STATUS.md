# DEVELOPMENT_STATUS

_Last updated: 2026-12-18 · Phase 1 complete_

## Current phase
**Phase 1 (Foundation): COMPLETE.** Next: **Phase 2 (Backend and AI)**.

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
Nothing. Phase 1 closed cleanly.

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
- **Real:** scoring, rule extraction, validation, DynamoDB adapter, Open-Meteo client code, Lambda handlers, SAM template.
- **Local-only:** `MemoryRequestRepository` (refused inside Lambda) and `backend/src/local/server.ts`.
- **Not yet verified live:** Open-Meteo (the dev sandbox blocks the host, so temperature shows "unknown" locally and the code path for failures is exercised); nothing deployed to AWS.
- **Not implemented yet:** Bedrock, Nominatim, Cognito, claim/deliver, voice, maps, duplicates, EventBridge, SNS.

## Known bugs / limitations
1. Rule extractor is heuristic: English "do" (Hindi "two") right before a people noun counts as 2 ("what do people need" → 2). Bedrock will supersede it.
2. Lat/lon are required on `POST /reports` until Nominatim geocoding lands (Phase 2).
3. Claim button is visible but disabled (Phase 3).
4. `urgency_words` are displayed but not scored (by design: the spec formula has no urgency term).
5. Frontend `lib/types.ts` duplicates backend response types by hand: keep in sync.

## Last successful test results (2026-12-18)
```
npm run check            (root: typecheck + tests + build)
  backend   Tests 28 passed | 2 skipped (30)   # integration tests skip without DYNAMODB_ENDPOINT
  frontend  Tests 3 passed (3)
  build     Built 3 Lambda bundles: createReport, health, listRequests; vite build OK
DYNAMODB_ENDPOINT=http://localhost:8000 npx vitest run   (backend, DynamoDB Local running)
  Tests 30 passed (30)
cfn-lint infra/template.yaml   → no findings
Manual smoke: curl /health, POST /reports (valid + invalid), GET /requests → all as expected
Playwright: /requests desktop + mobile, /report submit flow → OK, 0 console errors
```

## Exact next steps
1. (User) Configure AWS credentials; decide whether to deploy Phase 1 now (`HANDOFF.md` §Deploy).
2. Implement `backend/src/services/bedrockExtractor.ts` (see `HANDOFF.md` §Next task), wire it into `createReport` with fallback to rules.
3. Implement Nominatim geocoding and make lat/lon optional.
