# PROJECT_CONTEXT: Last Warm Mile

> Read this first. It is the source of truth for **what** the system is. For **where development stands**, read
> [development/DEVELOPMENT_STATUS.md](development/DEVELOPMENT_STATUS.md); for **how to continue**, read
> [development/HANDOFF.md](development/HANDOFF.md); for **why** things are built this way, read [DECISIONS.md](DECISIONS.md).
> (These notes moved from the repository root into `docs/` in December 2026; code comments still cite them by file name.)

## 1. What it is

A platform that turns messy reports ("2 log station gate ke paas, kambal nahi hai") into a **ranked list of who needs
help first tonight**, then lets the nearest verified volunteer claim and deliver.

| Role | Auth | Does |
|---|---|---|
| Reporter | none | Submits a text or voice report and a location |
| Volunteer | Cognito (Phase 3) | Sees ranked requests, claims one, marks it delivered |
| Coordinator | Cognito group (Phase 3/5) | Sees map, volunteers and stock |

**Core MVP loop (top priority):** REPORT → EXTRACT → RANK → VOLUNTEER CLAIM → DELIVERED.
**Scope:** one city (**Varanasi**, D-025), one main need type (blankets), one working loop.

## 2. Architecture

```
 Reporter (text / voice)                 Volunteer / Coordinator
        |                                         |
        v                                         v
 +-------------------------------------------------------------+
 |  React + TypeScript (Vite) on AWS Amplify Hosting            |
 |  Leaflet + OpenStreetMap (Phase 5)                           |
 +------------------------------+------------------------------+
                                | HTTPS (JSON)
                    API Gateway **HTTP API** (payload v2)
                                |
   POST /reports   GET /requests   POST /requests/{id}/claim   POST /requests/{id}/deliver   ...
        |               |                    |                         |
     Lambda          Lambda               Lambda                    Lambda          (Node.js 22, arm64)
        |
        +--> extraction: Claude on Bedrock (if BEDROCK_MODEL_ID) → falls back to rule-based extractor
        +--> Open-Meteo: temperature at lat/lon (exists now)
        +--> Nominatim geocoding of place text when no coordinates (if CITY_VIEWBOX)
        +--> duplicate merge ≈150 m / 2 h (Phase 6)
        +--> DynamoDB
                  ^
   EventBridge (every 10 min) → Lambda re-rank + escalate → SNS (Phase 6)
   S3 voice notes → Transcribe hi-IN / en-IN (Phase 4, deleted after)
   Cognito user pool: volunteers + coordinators (Phase 3)
```

## 3. Technology stack

| Layer | Choice | Status |
|---|---|---|
| Frontend | React 19 + TypeScript + Vite 8 + react-router 7, plain CSS | ✅ in use |
| Hosting | AWS Amplify Hosting | ⏳ not deployed |
| API | API Gateway HTTP API (SAM `AWS::Serverless::HttpApi`) | ✅ defined in `infra/template.yaml`, not deployed |
| Compute | AWS Lambda, Node.js 22, arm64, bundled with esbuild | ✅ code + bundles |
| DB | DynamoDB on-demand, 4 tables | ✅ defined; tested against DynamoDB Local |
| Validation | zod 4 | ✅ |
| AI extraction | Claude in Amazon Bedrock (`bedrock-mantle`) via `@anthropic-ai/bedrock-sdk`, structured outputs | ✅ code + tests; enabled by `BEDROCK_MODEL_ID`; not live-verified (needs AWS) |
| Weather | Open-Meteo (free, no key) | ✅ code; live call not verifiable in dev sandbox |
| Geocoding | OSM Nominatim, bounded to the city viewbox | ✅ code + tests; enabled by `CITY_VIEWBOX`; not live-verified |
| Auth | Amazon Cognito | ⏳ Phase 3.2 (claim/deliver already read JWT claims; DEV identity locally) |
| Voice | S3 pre-signed upload + Amazon Transcribe | ⏳ Phase 4 |
| Maps | Leaflet + OpenStreetMap tiles | ⏳ Phase 5 |
| Jobs / alerts | EventBridge + SNS | ⏳ Phase 6 |
| IaC | AWS SAM (`infra/template.yaml`), validated with cfn-lint | ✅ |
| Tests | Vitest (backend + frontend), Playwright available for UI smoke | ✅ |

TypeScript 7 (native compiler) is installed. Keep `moduleResolution: "Bundler"`; avoid removed legacy options (`baseUrl`, `node10`).

## 4. Directory structure

```
last-warm-mile/
├── README.md
├── docs/                        # PROJECT_CONTEXT, DECISIONS, architecture, testing, demo; development/ = HANDOFF, TASKS, DEVELOPMENT_STATUS
├── package.json                 # npm workspaces: backend, frontend; root scripts (check/test/build)
├── backend/
│   ├── src/
│   │   ├── domain/              # PURE logic, no I/O
│   │   │   ├── types.ts         # AssistanceRequest, ExtractedReport, statuses, needs
│   │   │   ├── scoring.ts       # computeScore(): the explainable priority formula
│   │   │   ├── ruleExtractor.ts # Hinglish/English heuristic extractor (fallback for Bedrock)
│   │   │   ├── validation.ts    # zod schemas for API input
│   │   │   └── geo.ts           # haversine distance, coordinate coarsening
│   │   ├── repositories/        # storage port + adapters
│   │   │   ├── requestRepository.ts        # interface
│   │   │   ├── dynamoRequestRepository.ts  # REAL DynamoDB
│   │   │   ├── memoryRequestRepository.ts  # local dev/tests ONLY (refused inside Lambda)
│   │   │   ├── deliverRules.ts  # shared 404/403/409 decision for refused deliveries
│   │   │   └── volunteerRepository.ts # Volunteers table (Dynamo + memory adapters)
│   │   ├── services/
│   │   │   ├── requestService.ts # ingestReport(), rescore(), listRankedRequests()
│   │   │   ├── bedrockExtractor.ts # Claude on Bedrock structured extraction, rules fallback (never throws)
│   │   │   ├── geocoder.ts       # Nominatim, city-bounded, 1 req/s, cache (null on failure)
│   │   │   └── weather.ts        # Open-Meteo client (null on failure)
│   │   ├── handlers/            # one file = one Lambda (export `handler`, plus `make…Handler` for DI/tests)
│   │   │   ├── createReport.ts  # POST /reports
│   │   │   ├── listRequests.ts  # GET /requests
│   │   │   ├── claimRequest.ts  # POST /requests/{id}/claim
│   │   │   ├── deliverRequest.ts # POST /requests/{id}/deliver
│   │   │   ├── volunteers.ts    # GET/PUT /volunteers/me (own profile, verification status)
│   │   │   └── health.ts        # GET /health
│   │   ├── lib/
│   │   │   ├── http.ts          # json(), parseJsonBody(), HttpError, withErrors()
│   │   │   ├── auth.ts          # getCaller() from JWT claims (+ DEV-only x-dev-user), verified-volunteer rule
│   │   │   └── config.ts        # env → repository wiring
│   │   └── local/server.ts      # local HTTP server running the real handlers (API Gateway v2 events)
│   ├── scripts/
│   │   ├── build.mjs            # esbuild → backend/dist/<handler>/index.mjs
│   │   └── create-local-tables.ts # creates the 4 tables in DynamoDB Local (same schema as SAM)
│   └── tests/                   # vitest: scoring, extractor, handlers, dynamo integration (opt-in)
├── frontend/
│   ├── src/
│   │   ├── main.tsx, App.tsx, styles.css
│   │   ├── pages/               # HomePage, ReportPage, RequestsPage, MyClaimsPage, ProfilePage, AuthCallbackPage, CoordinatorPage (placeholder), NotFoundPage
│   │   ├── components/          # RequestCard, ScoreBreakdown, StatusMessage, AuthControls, DevIdentityPicker (dev builds only)
│   │   └── lib/                 # api.ts, types.ts (mirror of backend types), format.ts, useGeolocation.ts,
│   │                            # cognito.ts (auth code + PKCE), identity.tsx (Cognito session or DEV identity)
│   ├── vite.config.ts           # dev proxy /api → http://localhost:3001
│   └── .env.example
├── infra/
│   ├── template.yaml            # SAM: tables, HTTP API, Lambdas, least-privilege IAM
│   └── samconfig.toml           # stack last-warm-mile, region ap-south-1
├── scripts/e2e/claim-flow.cjs     # Playwright browser E2E of the claim loop
├── scripts/e2e/cognito-flow.cjs   # Playwright check of sign-in (PKCE) against faked Cognito endpoints
```

## 5. Data model (DynamoDB)

All tables are on-demand, SSE enabled, `DeletionPolicy: Retain`. CloudFormation generates the physical names (see stack outputs).

### Requests (`RequestsTable`): PK `id` (S)
GSI `status-created_at-index`: PK `status`, SK `created_at`, projection ALL.

| Attribute | Type | Notes |
|---|---|---|
| id | S | UUID |
| lat, lon | N | Exact location (only shown to authenticated callers) |
| location_source | S | `device` (GPS/entered) or `geocoded` (from place_text; less precise). Absent on pre-2.2 items |
| people | N | 1–50 |
| need | S | blanket, food, medicine, shelter, clothing, other |
| place_text | S/null | e.g. "station gate" |
| status | S | `OPEN` → `CLAIMED` → `DELIVERED` |
| reports_count | N | 1 + merged duplicates |
| score | N | Stored at write time; **recomputed at read time** |
| reason | S | e.g. "4°C now, 2 people, waiting 3 h" |
| score_breakdown | M | temp_weight, people_weight, wait_weight, confidence_bonus |
| temp_c | N/null | °C from Open-Meteo at report time |
| urgency_words | L | e.g. ["shivering","old"] (displayed, not scored) |
| source_texts | L | Raw report texts (hidden from anonymous callers) |
| extraction_method | S | `rules` or `bedrock` |
| is_simulated | BOOL | Demo data, labelled SIMULATED in the UI |
| created_at, updated_at | S | ISO-8601 UTC |
| claimed_by, claimed_at, delivered_at | S | Set by claim/deliver (Cognito `sub` of the volunteer) |
| delivery_note | S | Optional volunteer note at delivery (≤ 300) |

### Volunteers (`VolunteersTable`): PK `id` (Cognito `sub`)
id, name, verified (BOOL, copy of group membership at last save; authorization uses the JWT groups, D-026), active (BOOL), created_at, updated_at; last_location ({lat, lon, at}) later. Written by `PUT /volunteers/me`.

### Claims (`ClaimsTable`): PK `request_id`
request_id, volunteer_id, claimed_at, delivered_at, note. One claim per request (Phase 3).

### Usage (`UsageTable`): PK `pk`
Daily counters, e.g. `bedrock#2026-12-18` → `count`; TTL attribute `expires_at` (3 days). Not retained (D-032).

### Stock (`StockTable`): PK `collection_point`, SK `item`
collection_point, item (blanket/food/medicine/clothing), quantity, version, updated_at, updated_by. Optimistic locking on set, atomic non-negative adjust (D-038).

## 6. Priority score

```
score           = tempWeight + peopleWeight + waitWeight + confidenceBonus
tempWeight      = max(0, 10 - tempC) * 4          (0 if temperature unknown)
peopleWeight    = min(people, 6) * 3
waitWeight      = hoursWaiting * 5                 (hours since created_at, fractional)
confidenceBonus = 5 * (reports_count - 1)
```
Implemented in `backend/src/domain/scoring.ts`, rounded to 0.1. `GET /requests` recomputes scores at read time so the
waiting time is always current (see DECISIONS D-007). Frontend bands: ≥50 critical, ≥35 high, ≥20 medium, else low.

## 7. API endpoints

| Method | Path | Auth | Status | Description |
|---|---|---|---|---|
| GET | /health | none | ✅ | Liveness |
| POST | /reports | none | ✅ | Body `{text (5–1000 chars), lat?, lon? (both or neither), people?}`. Without coordinates the place is geocoded; if impossible → **422**. 201 `{request:{id, people, need, place_text, location_source, urgency_words, score, reason, score_breakdown, temp_c, extraction_method, status, created_at}}` |
| GET | /requests | none | ✅ | Public, always coarse. Query `status=OPEN\|CLAIMED\|DELIVERED (default OPEN)`, `mine=1` (claimed by caller; 401 if anonymous), `lat`+`lon` (for distance), `limit 1–200 (default 50)` → `{requests: RankedRequest[], generated_at}`. Anonymous: coords rounded to 2 dp (~1 km), `source_texts` empty. With JWT `sub`: exact (only reachable via `/volunteer/requests`). |
| GET | /volunteer/requests | JWT (authorizer) | ✅ | Same handler/query as `/requests`; exact coordinates + report text **only for the `volunteers`/`coordinators` groups**, otherwise approximate (D-029, D-031) |
| POST | /requests/{id}/claim | verified volunteer | ✅ | Transaction (D-027). 200 `{request}` · 401 · 403 not verified · 404 · 409 already claimed |
| POST | /requests/{id}/deliver | the claimer | ✅ | Body `{note?: ≤300}` optional. 200 `{request}` · 401 · 403 other volunteer · 404 · 409 not CLAIMED |
| GET | /volunteers/me | JWT (authorizer) | ✅ | `{sub, groups, verified, coordinator, profile \| null}` |
| PUT | /volunteers/me | JWT (authorizer) | ✅ | Body `{name (2–60), active? = true}` → same shape; own profile only |
| POST | /voice/upload | none (throttled) | ✅ P4 | Body `{type: audio/webm\|audio/ogg\|audio/mp4}` → `{id, url, fields}`: presigned S3 POST, 1 KB–1 MB, 2 min |
| POST | /voice/transcribe | none (throttled, daily cap) | ✅ P4 | `{id}` → 202; 429 when the daily limit is reached; 503 if voice not configured |
| GET | /voice/transcribe/{id} | none | ✅ P4 | `{status: IN_PROGRESS\|COMPLETED\|FAILED, text?}`; audio + job deleted when finished |
| GET | /stock | verified volunteer / coordinator | ✅ P5.3 | Stock by collection point |
| PUT | /stock | coordinator | ✅ P5.3 | Set a count (`expected_version`) |
| POST | /stock/adjust | verified (volunteers: take 1–50) | ✅ P5.3 | Atomic +/− |
| POST | /requests/{id}/release, /close | claimer or coordinator / coordinator | ✅ P5.1 | Release claim / close request |
| GET, POST | /coordinator/volunteers[/{sub}/verify\|unverify] | coordinator | ✅ P5.1 | In-app verification |

Errors: `{error: string, details?: string[]}` with 400 (validation), 404, 413, 422 (location could not be resolved), 500 (no internals leaked).

## 8. Environment variables

### Backend (Lambda / local server)
| Var | Required | Default | Purpose |
|---|---|---|---|
| REQUESTS_TABLE | in AWS | — | Requests table name (SAM sets it) |
| CLAIMS_TABLE | in AWS | — | Claims table name (SAM sets it); needed for claim/deliver |
| VOLUNTEERS_TABLE | in AWS | — | Volunteers table name (SAM sets it); `/volunteers/me` |
| LWM_DEV_AUTH | no | `true` in local server only | Enables the DEV `x-dev-user` header; ignored inside Lambda |
| STORAGE_MODE | no | `dynamodb` (Lambda); local server defaults to `memory` | `memory` is refused inside Lambda |
| DYNAMODB_ENDPOINT | no | — | DynamoDB Local URL; when set, dummy creds are used |
| LOCAL_DATA_FILE | no | `backend/.local-data/requests.json` | memory-mode persistence |
| PORT | no | 3001 | local server port |
| ALLOWED_ORIGIN | no | `*` | local server CORS |
| AWS_REGION | in AWS | set by Lambda | |
| BEDROCK_MODEL_ID | no | unset | e.g. `anthropic.claude-opus-5-5`. Unset → rules only |
| BEDROCK_REGION | no | `AWS_REGION` | Region for the bedrock-mantle endpoint |
| BEDROCK_TIMEOUT_MS | no | 8000 | Per-call timeout (1 retry) before rules fallback |
| BEDROCK_DAILY_LIMIT | no | 200 | Max Bedrock calls per UTC day; ≤ 0 = never (D-032) |
| USAGE_TABLE | in AWS when Bedrock is on | — | Daily counter table. Missing inside Lambda → Bedrock is never called |
| CITY_VIEWBOX | no | unset | `minLon,minLat,maxLon,maxLat`; enables geocoding (bounded). Varanasi (deployed value): `82.85,25.20,83.10,25.45` |
| CITY_NAME | no | unset | Appended to geocoding queries: `Varanasi` |
| GEOCODER_USER_AGENT | no | generic | Nominatim User-Agent; operators should add a contact |

### Frontend (Vite, build-time, **public**: never put secrets here)
| Var | Purpose |
|---|---|
| VITE_API_BASE_URL | API Gateway base URL (SAM output `ApiUrl`). Unset in dev → `/api` proxy |
| VITE_COGNITO_DOMAIN | SAM output `CognitoDomainUrl` (https only). Unset → no sign-in button (dev uses DEV picker) |
| VITE_COGNITO_CLIENT_ID | SAM output `UserPoolClientId` (public id, not a secret) |
| VITE_COGNITO_REDIRECT_URI / VITE_COGNITO_LOGOUT_URI | Optional; default `<origin>/auth/callback` and `<origin>/` |

### SAM parameters
`BedrockModelId` (empty = no Bedrock), `BedrockResourceArn` (default `*`; narrow to the model ARN), `CityName`, `CityViewbox`, `GeocoderUserAgent`, `CognitoDomainPrefix` (account id appended), `AuthCallbackUrls`, `AuthLogoutUrls` (extra URLs, comma-separated; default localhost:5173; the Amplify URL is always added), `BedrockDailyLimit` (200), `ReportsRateLimit` (1 req/s), `ReportsBurstLimit` (5), `LogRetentionDays` (30).

## 9. AWS resources

**Deployed 2026-12-19 by the owner** from `infra/template.yaml`: stack `last-warm-mile` in `ap-south-1` (Mumbai).
ApiUrl `https://is3qpiijr7.execute-api.ap-south-1.amazonaws.com`. **AppUrl `https://main.d8owy1s2yakvw.amplifyapp.com`.** The Cognito IDs are in the stack outputs (public values,
written to the owner's `frontend/.env.local`). The table below lists what the stack contains.

| Logical ID | Type | Deployed? |
|---|---|---|
| RequestsTable, VolunteersTable, ClaimsTable, StockTable (Retain), UsageTable (deleted with stack, TTL) | DynamoDB | no |
| 6 × `AWS::Logs::LogGroup` (30-day retention, deleted with stack) | CloudWatch Logs | no |
| HttpApi | API Gateway HTTP API | no |
| HealthFunction, CreateReportFunction, ListRequestsFunction, ClaimRequestFunction, DeliverRequestFunction, VolunteersFunction | Lambda | no |
| UserPool (Retain), UserPoolClient, UserPoolDomain, VolunteersGroup, CoordinatorsGroup; HttpApi authorizer `CognitoJwt` | Cognito | no |
| WebApp (`AWS::Amplify::App`, SPA rewrite) + WebAppBranch `main` (manual deploys) | Amplify Hosting | **yes**: https://main.d8owy1s2yakvw.amplifyapp.com |
| VoiceBucket (private, SSE-S3, TLS-only, 1-day lifecycle) + VoiceFunction (S3 voice/*, Transcribe, Usage counter) | S3, Lambda, Transcribe | no (D-043) |
| AlertTopic + ScheduledCheckFunction (EventBridge Scheduler, 10 min) | SNS, EventBridge | no (D-040) |

IAM: each function has only the actions it needs (`dynamodb:PutItem` on Requests + `UpdateItem` on Usage + `bedrock-mantle:CreateInference` when `BedrockModelId` is set; `dynamodb:Query` on the status GSI; claim: `UpdateItem`/`GetItem` on Requests + `PutItem` on Claims; deliver: `UpdateItem`/`GetItem` on Requests + `UpdateItem` on Claims; volunteers: `GetItem`/`PutItem` on Volunteers).

## 10. Safety and privacy rules (non-negotiable)

- No photos and no names of people sleeping outside; UI asks reporters not to include names.
- Exact locations and raw report text only for authenticated volunteers/coordinators.
- Voice files deleted right after transcription (Phase 4; also an S3 lifecycle rule as a safety net).
- All demo data has `is_simulated = true` and is labelled SIMULATED in the UI.
- No AWS credentials in frontend code; all AWS calls go through Lambda.
