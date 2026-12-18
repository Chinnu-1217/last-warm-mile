# DEVELOPMENT_STATUS

_Last updated: 2026-12-18 · Phase 3.1 complete_

## Current phase
**Phases 1–2: COMPLETE. Phase 3.1 (claim/deliver): COMPLETE.** The MVP loop REPORT → EXTRACT → RANK → CLAIM → DELIVERED works end to end locally. Next: **Phase 3.2 Cognito sign-in**.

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
Nothing is half-finished.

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
- **Not implemented yet:** Cognito, claim/deliver, voice, maps, duplicates, EventBridge, SNS.

## Known bugs / limitations
1. Rule extractor is heuristic: English "do" (Hindi "two") right before a people noun counts as 2 ("what do people need" → 2). Bedrock will supersede it.
2. Geocoding needs `CITY_VIEWBOX` (set for Varanasi in the deploy config; unset in plain local dev, so local reports without coordinates get 422).
3. No real sign-in yet (Phase 3.2); deployed claim/deliver return 401 until then.
4. `urgency_words` are displayed but not scored (by design: the spec formula has no urgency term).
5. Frontend `lib/types.ts` duplicates backend response types by hand: keep in sync.

## Last successful test results (2026-12-18)
```
npm run check            (root: typecheck + tests + build)
  backend   Tests 65 passed | 5 skipped (70)   # integration tests skip without DYNAMODB_ENDPOINT
  frontend  Tests 3 passed (3)
  build     Built 5 Lambda bundles: claimRequest, createReport, deliverRequest, health, listRequests; vite build OK
DYNAMODB_ENDPOINT=http://localhost:8000 npx vitest run   (backend, DynamoDB Local running)
  Tests 70 passed (70)   # incl. 10-way concurrent claim → 1 winner
Browser E2E (scripts/e2e/claim-flow.cjs, DynamoDB Local): report → Asha claims 200 → Ravi 409 shown → delivered with note → PASS, 0 console errors
cfn-lint infra/template.yaml   → no findings
Bundled createReport with BEDROCK_MODEL_ID set (dummy creds): Bedrock 401 → logged no_access → rules fallback → 201
Playwright: report without location (no city configured) → 422 message shown, text kept
Manual smoke: curl /health, POST /reports (valid + invalid), GET /requests → all as expected
Playwright: /requests desktop + mobile, /report submit flow → OK, 0 console errors
```

## Exact next steps
1. (User) Configure AWS credentials; enable Claude Opus 5.5 model access in Bedrock (ap-south-1); approve the first `sam deploy`.
2. Phase 3.2: Cognito sign-in + JWT authorizer (HANDOFF.md "The exact next task").
3. Then deploy + demo the MVP loop; then Phase 4 (voice) / Phase 5 (map, coordinator).
