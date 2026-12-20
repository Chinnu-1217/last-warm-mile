# Technical reference: Last Warm Mile

Detailed reference for the stored data, API contracts, configuration and AWS resources. For the system design, see [ARCHITECTURE.md](../ARCHITECTURE.md). For the reasons behind choices, see [DECISIONS.md](DECISIONS.md). Section numbers are kept because source-code comments cite them (for example “§8”).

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
| status | S | `OPEN` → `CLAIMED` → `DELIVERED`, or `CLOSED` by a coordinator |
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

## 7. API endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | /health | none | Liveness |
| POST | /reports | none | Body `{text (5–1000 chars), lat?, lon? (both or neither), people?}`. Without coordinates the place is geocoded; if impossible → **422**. 201 `{request:{id, people, need, place_text, location_source, urgency_words, score, reason, score_breakdown, temp_c, extraction_method, status, created_at}}` |
| GET | /requests | none | ✅ | Public, always coarse. Query `status=OPEN\|CLAIMED\|DELIVERED (default OPEN)`, `mine=1` (claimed by caller; 401 if anonymous), `lat`+`lon` (for distance), `limit 1–200 (default 50)` → `{requests: RankedRequest[], generated_at}`. Anonymous: coords rounded to 2 dp (~1 km), `source_texts` empty. With JWT `sub`: exact (only reachable via `/volunteer/requests`). |
| GET | /volunteer/requests | JWT (authorizer) | Same handler/query as `/requests`; exact coordinates + report text **only for the `volunteers`/`coordinators` groups**, otherwise approximate (D-029, D-031) |
| POST | /requests/{id}/claim | verified volunteer | Transaction (D-027). 200 `{request}` · 401 · 403 not verified · 404 · 409 already claimed |
| POST | /requests/{id}/deliver | the claimer | Body `{note?: ≤300}` optional. 200 `{request}` · 401 · 403 other volunteer · 404 · 409 not CLAIMED |
| GET | /volunteers/me | JWT (authorizer) | ✅ | `{sub, groups, verified, coordinator, profile \| null}` |
| PUT | /volunteers/me | JWT (authorizer) | Body `{name (2–60), active? = true}` → same shape; own profile only |
| POST | /voice/upload | none (throttled) | ✅ P4 | Body `{type: audio/webm\|audio/ogg\|audio/mp4}` → `{id, url, fields}`: presigned S3 POST, 1 KB–1 MB, 2 min |
| POST | /voice/transcribe | none (throttled, daily cap) | `{id}` → 202; 429 when the daily limit is reached; 503 if voice not configured |
| GET | /voice/transcribe/{id} | none | ✅ P4 | `{status: IN_PROGRESS\|COMPLETED\|FAILED, text?}`; audio + job deleted when finished |
| GET | /stock | verified volunteer / coordinator | Stock by collection point |
| PUT | /stock | coordinator | Set a count (`expected_version`) |
| POST | /stock/adjust | verified (volunteers: take 1–50) | Atomic +/− |
| POST | /requests/{id}/release, /close | claimer or coordinator / coordinator | Release claim / close request |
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

Stack `last-warm-mile` in `ap-south-1` (Mumbai), defined in `infra/template.yaml`. API: `https://is3qpiijr7.execute-api.ap-south-1.amazonaws.com`. App: `https://main.d8owy1s2yakvw.amplifyapp.com`. The Cognito identifiers are stack outputs. They are public values, written to `frontend/.env.local` by `scripts/deploy-frontend.sh`.

| Logical ID | Type |
|---|---|
| RequestsTable, VolunteersTable, ClaimsTable, StockTable (Retain); UsageTable (TTL, deleted with the stack) | DynamoDB |
| One `AWS::Logs::LogGroup` per function (30-day retention, deleted with the stack) | CloudWatch Logs |
| HttpApi with the `CognitoJwt` authorizer | API Gateway HTTP API |
| Health, CreateReport, ListRequests, ClaimRequest, DeliverRequest, Volunteers, ManageRequest, CoordinatorVolunteers, Stock, Voice, ScheduledCheck functions | Lambda (Node.js 22, arm64) |
| UserPool (Retain, deletion protection), UserPoolClient, UserPoolDomain, VolunteersGroup, CoordinatorsGroup | Cognito |
| WebApp (`AWS::Amplify::App`, SPA rewrite, security headers) + WebAppBranch `main` (manual zip deploys) | Amplify Hosting |
| VoiceBucket (private, SSE-S3, TLS-only, 1-day lifecycle) | S3, used with Amazon Transcribe |
| AlertTopic + EventBridge Scheduler rule (every 10 minutes) for ScheduledCheck | SNS, EventBridge. Email alerts are inactive in the current deployment |

IAM: each function gets only the actions it needs. For example, ListRequests has `dynamodb:Query` on the status index only. ClaimRequest has `UpdateItem`/`GetItem` on Requests and `PutItem` on Claims. CreateReport has `bedrock-mantle:CreateInference` only when `BedrockModelId` is set. `infra/template.yaml` holds the full policy for every function, and `backend/tests/iam.test.ts` checks each policy against the calls its code makes.

## 10. Safety and privacy rules (non-negotiable)

- No photos and no names of people sleeping outside; UI asks reporters not to include names.
- Exact locations and raw report text only for authenticated volunteers/coordinators.
- Voice files deleted right after transcription (Phase 4; also an S3 lifecycle rule as a safety net).
- All demo data has `is_simulated = true` and is labelled SIMULATED in the UI.
- No AWS credentials in frontend code; all AWS calls go through Lambda.
