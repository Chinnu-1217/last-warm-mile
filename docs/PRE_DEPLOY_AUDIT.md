# Pre-deployment audit: Last Warm Mile (stack `last-warm-mile`, ap-south-1)

_Date: 2026-12-18 · Scope: everything in `main` up to this audit · Nothing was deployed and no AWS credentials were used._

> **Status:** this is the audit recorded before the first deployment, kept as written. Features added afterwards (voice,
> stock, coordinator tools, alerts) are not covered by its tables, and its references to the development task list now
> point to [TESTING.md](../TESTING.md) and [ARCHITECTURE.md](../ARCHITECTURE.md). The open items from the owner checklist
> and later reviews are listed in [ARCHITECTURE.md → Security and operational considerations](../ARCHITECTURE.md#security-and-operational-considerations).

How it was checked: code review; `cfn-lint`; the SAM template expanded locally with AWS's own translator
(`aws-sam-translator` 1.118.0, with no credentials and no AWS calls) to see the exact CloudFormation resources, routes,
authorizers and IAM; all unit, integration and browser tests; Claude-in-Bedrock docs (platform.claude.com). The AWS
docs site was not reachable from the dev sandbox, so AWS-side details marked **(verify)** come from the Claude docs only.

## Result
**Ready to deploy after the owner checklist at the bottom.** The audit found one privacy bug and one serious cost
risk (an uncapped public route to Bedrock), plus several hardening gaps. All are fixed and tested (see "Fixed during
this audit").

## 1. SAM template and deployment script
| Check | Result |
|---|---|
| `cfn-lint` | ✅ no findings |
| SAM transform (local) | ✅ 38 resources: 6 Lambda, 6 IAM roles, 8 Lambda permissions, 6 log groups, 5 DynamoDB tables (incl. the usage counter), Cognito pool + client + domain + 2 groups, 1 HTTP API + stage |
| Code packaging | ✅ `sam deploy --template-file template.yaml` uploads `backend/dist/<fn>` bundles (built and tested by `npm run check` in the script). Stale `infra/.aws-sam` is removed first so an old `sam build` output can't be deployed by mistake |
| Runtime | Node.js 22 on arm64 (Graviton, cheaper) |
| Script safety | Shows the AWS account and asks to confirm; **refuses to update an existing stack named `last-warm-mile` unless you type `update last-warm-mile`**; `confirm_changeset = true` shows every change before it runs; backs up an existing `frontend/.env.local` |
| Capabilities | `CAPABILITY_IAM` only (no named IAM resources) |

## 2. IAM and security configuration
| Function | Permissions (besides `AWSLambdaBasicExecutionRole` for logs) |
|---|---|
| Health | none |
| CreateReport | `dynamodb:PutItem` on Requests; `dynamodb:UpdateItem` on Usage (daily counter); `bedrock-mantle:CreateInference` only when `BedrockModelId` is set (resource `*`, narrow later) |
| ListRequests | `dynamodb:Query` on the `status-created_at-index` GSI only |
| ClaimRequest | `UpdateItem`, `GetItem` on Requests; `PutItem` on Claims |
| DeliverRequest | `UpdateItem`, `GetItem` on Requests; `UpdateItem` on Claims |
| Volunteers | `GetItem`, `PutItem` on Volunteers |

- No function can scan, delete or read other tables. No `*` actions. No secrets in the template, code or frontend; the Cognito client ID and domain are public identifiers.
- The DEV identity header is ignored inside Lambda (`AWS_LAMBDA_FUNCTION_NAME` check), isn't in the CORS allowed headers, and is checked by `scripts/smoke-live.mjs`.
- Logs hold no report text or locations: only error kinds and HTTP statuses (reviewed every `console.*` call).
- Throttling: 20 req/s (burst 50) on all routes; the public `POST /reports` route is capped at 1 req/s (burst 5) (`ReportsRateLimit`, `ReportsBurstLimit`).
- **Bedrock cost cap:** at most `BedrockDailyLimit` (default **200**) model calls per UTC day, counted atomically in DynamoDB. Past the cap, or if the counter can't be reached, reports use the rule extractor (fails closed on cost).
- CORS: `AllowedOrigin` defaults to `*` until the Amplify URL exists. That's acceptable for a Bearer-token API (no cookies). Set it to the Amplify domain on the second deploy.

## 3. DynamoDB tables and conditional writes
| Write | Condition | Tested |
|---|---|---|
| Create request | `attribute_not_exists(id)` | ✅ |
| Claim (transaction) | Requests: `attribute_exists(id) AND status = OPEN`; Claims: `attribute_not_exists(request_id)` | ✅ 10 concurrent claims on DynamoDB Local → exactly 1 wins |
| Deliver (transaction) | Requests: `status = CLAIMED AND claimed_by = caller`; Claims: `volunteer_id = caller` | ✅ |
| Volunteer profile | Unconditional put on the caller's own key (`id` = JWT `sub`) | ✅ (a user can only write their own row) |
| Bedrock daily counter | `ADD count 1` if `attribute_not_exists(count) OR count < limit`; limit ≤ 0 never allows a call | ✅ 10 concurrent calls with limit 3 → exactly 3 allowed; resets each UTC day |

All tables use on-demand billing and encryption at rest. The four data tables keep `DeletionPolicy`/`UpdateReplacePolicy: Retain`; the Usage table holds only daily counters that expire through TTL, so it is deleted with the stack. Point-in-time
recovery is **off** (small extra cost); see the checklist.

## 4. API Gateway authentication and Cognito
Routes in the generated OpenAPI body:

| Route | Auth |
|---|---|
| `GET /health`, `POST /reports`, `GET /requests` | public (`/requests` always returns approximate locations, no report text) |
| `GET /volunteer/requests`, `GET/PUT /volunteers/me`, `POST /requests/{id}/claim`, `POST /requests/{id}/deliver` | `CognitoJwt` authorizer: issuer = this user pool, audience = this app client |

- API Gateway checks the signature, expiry, issuer and audience/`client_id` before Lambda runs. Claim and deliver also need the `volunteers`/`coordinators` group, checked in Lambda.
- **Fixed privacy bug:** a self-registered but *unverified* user could get exact locations and report text from `/volunteer/requests`. Exact data now needs the `volunteers` or `coordinators` group. Covered by a unit test and checked on the local API.
- The app client is public (no secret), uses authorization code + PKCE only, and has token revocation on. Access/ID tokens last 60 min, refresh tokens 30 days. Users can't discover which emails are registered (`PreventUserExistenceErrors`).
- User pool: email sign-in, self sign-up, email verification, 10-character passwords, **Lite tier** (no per-user charge at this scale), **deletion protection on**.
- Cognito's built-in email sender is limited to about **50 emails/day** (sign-up codes, password resets). Enough for a pilot; switch to Amazon SES before a large volunteer drive.

## 5. Bedrock: Claude Opus 5.5 in ap-south-1
- Model ID `anthropic.claude-opus-5-5` is listed for Claude in Amazon Bedrock (endpoint `bedrock-mantle.{region}.api.aws`), which is what the code uses.
- **Confirmed by the owner in the Bedrock console (ap-south-1, 2026-12-19):** model ID `anthropic.claude-opus-5-5`; inference routing *In-Region* and *Geo* unavailable, only **Global**; price **$4.00 / 1M input tokens, $20.00 / 1M output tokens** (cache read $0.20, cache write $5.00). The model access page is retired: models switch on at first use, and Anthropic may ask for a use case form. An admin (with AWS Marketplace permissions) must invoke the model once, for example in the console workbench/playground, to enable it account-wide; the Lambda role can't do this first activation.
- **ap-south-1 (Mumbai) offers only the *Global* endpoint type for this model.** Requests are routed across AWS regions, so **report text may be processed outside India**. No regional (in-country) endpoint is listed for Mumbai. The owner should accept this; the alternative is `BedrockModelId=''` (rule-based extraction only, no data leaves the stack).
- Access: Bedrock sets access criteria per model, and Opus 5.5 is *not* in the "open" list. **Check and enable access in the Bedrock console (ap-south-1) before deploying (verify).**
- IAM: `bedrock-mantle:CreateInference` (matches the template). The model ARN format isn't documented on the page read, so the resource stays `*` (only inference).
- Default quota is 2M input tokens per minute, far above our needs.
- Not available on this endpoint: server-side refusal fallback. The code already falls back to the rule extractor on any error, refusal, timeout or cut-off reply.
- If access is missing or denied, reports still work (rules fallback) and CloudWatch logs `no_access`. `smoke-live.mjs --write` reports which extractor ran.

## 6. S3 and automatic voice-file deletion
**Not applicable to this deploy.** Voice upload (S3 + Transcribe) is Phase 4 and isn't in the template. No S3 bucket of ours is created and no audio is stored anywhere. The only S3 bucket involved is the one SAM manages for deployment packages (stack `aws-sam-cli-managed-default`, created once per account and region). It holds only Lambda code zips (no user data). When Phase 4 lands, the template must add a private, encrypted bucket with blocked public access, a 1-day lifecycle expiry as a safety net, and a delete right after transcription. That's already in TASKS.md.

## 7. Expected costs and what remains after stack deletion
Approximate, ap-south-1, pilot scale (≤ 1,000 reports/month, ≤ 50 volunteers). **Verify in the AWS Pricing Calculator.**

| Service | Expected | Notes |
|---|---|---|
| Lambda | ~$0 | Always-free tier: 1M requests + 400k GB-s/month |
| API Gateway HTTP API | ~$0 | About $1 per million requests |
| DynamoDB on-demand | ~$0 | Cents per million requests; 25 GB storage free |
| Cognito (Lite) | ~$0 | Free tier covers 10,000 monthly active users |
| CloudWatch Logs | ~$0 | 30-day retention; tiny volume |
| SAM deployment bucket | < $0.01 | A few MB of zips |
| **Bedrock Opus 5.5** | **≈ $0.005–0.015 per report → ≈ $5–15 per 1,000 reports** | ~900 input + ~100–500 output tokens per report at $4/$20 per M tokens (Bedrock global price confirmed in the console 2026-12-19) |

**Worst case (abuse):** `POST /reports` is public. Without a cap, 1 req/s of fake reports would cost about **$36/hour** in Bedrock calls. The **daily cap bounds this**: with the default 200 calls/day and `max_tokens` 1024 (≤ ~$0.024 per call), Bedrock spend can't exceed about **$5/day (about $150/month)**, typically $1–3/day if the cap is hit. Further abuse only produces rule-extracted reports: Lambda + DynamoDB cost at 1 req/s is under $0.10/day. Bad reports still pollute the list; a coordinator cleanup tool is Phase 5. Set an **AWS Budgets alert** anyway (checklist). You can lower `BedrockDailyLimit` or turn Bedrock off (`BedrockModelId=''`) with a redeploy at any time.

**Left behind after `sam delete` / stack deletion (by design, so data isn't lost):**
- DynamoDB tables: Requests, Volunteers, Claims, Stock (storage costs only, ≈ $0 at this size)
- Cognito user pool `last-warm-mile` (deletion protection ON: turn it off in the console to delete it)
- SAM deployment bucket stack `aws-sam-cli-managed-default` (may be shared with other SAM projects in the account; delete only if nothing else uses it)

Deleted with the stack: Lambdas, IAM roles, the HTTP API, the Cognito app client, domain and groups, the log groups, and the Usage counter table.
A later redeploy creates *new* tables and a *new* user pool. It does not reattach the retained ones automatically.

## 8. Could existing AWS resources be overwritten?
| Thing | Risk | Protection |
|---|---|---|
| Stack named `last-warm-mile` | An existing stack with this name would be **updated** | Script detects it and needs `update last-warm-mile` typed; change set shown before anything happens |
| Table, function, role and API names | None | All CloudFormation-generated, so they can't collide |
| User pool name `last-warm-mile` | None | Names aren't unique keys; a new pool is created alongside any existing one |
| Cognito domain `last-warm-mile-<account-id>` | Can't overwrite | If taken, the deploy fails and rolls back; pass a different `CognitoDomainPrefix` |
| Group names `volunteers`/`coordinators` | None | Scoped to the new pool |
| Log groups `/aws/lambda/<generated function name>` | None | Unique, generated names |
| SAM deployment bucket | None | Shared bucket, but objects are content-hashed and new |
| Local `frontend/.env.local` | Overwritten | Backed up to `.env.local.bak.<timestamp>` first |
| Cognito user pool replacement on a later update | Users would be lost | Retain + deletion protection, and a domain-name clash makes CloudFormation roll back instead of replacing |

## Fixed during this audit
1. **Privacy:** exact locations and report text only for verified volunteers/coordinators (`listRequests.ts` + test).
2. **Cost guard:** daily Bedrock call cap (`BedrockDailyLimit`, default 200, atomic DynamoDB counter, fails closed: `services/bedrockBudget.ts`). Testing it found and fixed a bug where a limit of 0 still allowed one call per day. Also `POST /reports` throttled to 1 req/s (burst 5), and Bedrock `max_tokens` lowered from 4096 to 1024.
3. **Logs:** explicit log groups with 30-day retention, deleted with the stack (before, they never expired and were left behind).
4. **Cognito:** `UserPoolTier: LITE` set explicitly; `DeletionProtection: ACTIVE`.
5. **Deploy script:** existing-stack guard, explicit `--template-file`, removal of stale `.aws-sam`, `.env.local` backup.

## Tests run (all local, 2026-12-18)
```
npm run check                      backend 71 passed | 8 skipped (DynamoDB Local only) · frontend 14 passed · 6 bundles · vite build OK
backend vitest + DynamoDB Local    79 passed (79), incl. 10-way concurrent claim → 1 winner; 10 concurrent budget calls with limit 3 → 3 allowed
cfn-lint infra/template.yaml       no findings
SAM transform (local, no creds)    OK: 8 routes (5 behind CognitoJwt), POST /reports route throttle, 6 log groups, IAM as listed
scripts/e2e/claim-flow.cjs         PASS (report → claim → second volunteer 409 → delivered), 0 console errors
scripts/e2e/cognito-flow.cjs       PASS (PKCE S256, code exchange, Bearer on /volunteer/requests, replay rejected)
Local API privacy check            unverified user → approximate + no text; verified → exact + text
Bundled createReport, Lambda-like  without USAGE_TABLE → rules, no Bedrock call; BedrockDailyLimit=0 → rules, no Bedrock call
  env, DynamoDB Local, dummy creds
```
Not testable without AWS: the real Cognito pool and authorizer, Bedrock, Nominatim and Open-Meteo from Lambda.
`scripts/smoke-live.mjs` checks these right after deploy.

## Owner checklist before `bash scripts/deploy.sh`
1. Install **Node 22+, AWS CLI v2, AWS SAM CLI** on your computer; clone or pull `main`.
2. Sign in with **your own** AWS account (`aws configure` or `aws sso login`). Use an admin or deploy user, not the root account. Confirm with `aws sts get-caller-identity`.
3. **Bedrock:** in the console (**ap-south-1**), go to Model catalog → **Claude Opus 5.5** → **Open in workbench**, and send one prompt while signed in as an admin. This first use switches the model on account-wide; complete the Anthropic use case form if it appears. (The old "Model access" page is retired.)
4. **Decide on data location:** accept that Bedrock's Global endpoint may process report text outside India. Otherwise set `BedrockModelId=` (empty) in `infra/samconfig.toml` to use rules only.
5. **Create an AWS Budgets alert** (for example $10/month, email to you) before deploying. Optionally add a second alert on the Bedrock service.
6. **Nominatim policy:** set `GeocoderUserAgent` in `infra/samconfig.toml` to something like `LastWarmMile/1.0 (contact: <your email>)`. Nominatim asks for a real contact, and a generic agent may be blocked.
7. Check that **no existing stack** is named `last-warm-mile` in ap-south-1. The script also checks this. If one exists and isn't this project, change `stack_name` in `infra/samconfig.toml`.
8. Optional: enable DynamoDB **point-in-time recovery** after deploy for Requests/Volunteers/Claims (small cost) if this will hold real data.
9. Optional: choose the Bedrock daily cap (`BedrockDailyLimit`, default 200 ≈ ≤ $5/day) and add it to `parameter_overrides` in `infra/samconfig.toml` if you want a different value.
10. Run `bash scripts/deploy.sh`, **read the change set** (expect 38 resources, all "Add"), then confirm.
11. Afterwards: run `node scripts/smoke-live.mjs <ApiUrl> --write`, create a test account on the sign-in page, add it to the `volunteers` group in the Cognito console, and send the output back here so the docs can record live results.
