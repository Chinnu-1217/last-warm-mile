# Last Warm Mile

Turns messy reports such as *"2 log station gate ke paas, kambal nahi hai"* into a **ranked, explainable list of who
needs help first tonight**, so the nearest verified volunteer can claim and deliver.

> **Status:** Phases 1–3 of 7 are complete in code: report → extraction (Claude on Bedrock, rules fallback) → explainable
> ranking → claim → delivered, with Cognito sign-in. Works end to end locally; **nothing is deployed to AWS yet**.
> See [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md).

## Quick start
```bash
npm install
npm run dev:api     # terminal 1: local API on http://localhost:3001
npm run dev:web     # terminal 2: open http://localhost:5173
npm run check       # typecheck + tests + build
```

Local dev has no Cognito: a **DEV** picker in the header simulates volunteers (dev builds only; the local API is the
only thing that accepts it). For the full claim loop on real DynamoDB, see HANDOFF.md → Commands.

## Team access
**Live app: https://main.d8owy1s2yakvw.amplifyapp.com** (after `bash scripts/deploy.sh`, the printed **AppUrl**). Teammates need no AWS
account to use it. How to verify them, give coordinators limited console access, or add developers:
[docs/TEAM_ACCESS.md](docs/TEAM_ACCESS.md).

## Volunteers and verification
1. A volunteer clicks **Volunteer sign in**, creates an account on the Cognito sign-in page (email verified by
   Cognito) and sets a display name on **Profile**. They can browse requests but cannot claim yet.
2. A coordinator verifies them: AWS console → Cognito → user pool `last-warm-mile` → Users → the user → **Add user to
   group** → `volunteers` (coordinators go in `coordinators`). In-app verification is planned for the coordinator dashboard.
3. The volunteer signs out and in again; they can now claim and see exact locations.

## How ranking works
```
score = max(0, 10 - tempC) * 4  +  min(people, 6) * 3  +  hoursWaiting * 5  +  5 * extraReports
```
Every card shows the reason, for example *"4°C now, 2 people, waiting 3 h"*, and a per-factor breakdown bar.

## Architecture
React (Amplify) → API Gateway HTTP API → Lambda (TypeScript) → DynamoDB, with Bedrock, Transcribe, Cognito, S3,
EventBridge and SNS added in later phases. Full diagram and data model: [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md).

## Project docs
| File | Purpose |
|---|---|
| [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) | Architecture, schema, API, env vars, AWS resources |
| [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md) | What works, test results, known bugs |
| [HANDOFF.md](HANDOFF.md) | How to continue development (new contributor or new AI session) |
| [DECISIONS.md](DECISIONS.md) | Why things are built this way |
| [TASKS.md](TASKS.md) | Checklist by phase |

## Safety
No photos or names of people sleeping outside. Exact locations are only for logged-in volunteers. Voice files are
deleted after transcription. Demo data is labelled SIMULATED.
