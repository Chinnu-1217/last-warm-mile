# Last Warm Mile

Turns messy reports such as *"2 log station gate ke paas, kambal nahi hai"* into a **ranked, explainable list of who
needs help first tonight**, so the nearest verified volunteer can claim and deliver.

> **Status:** Phase 1 of 7 is complete. The typed report → extraction → explainable ranking flow works locally.
> Nothing is deployed to AWS yet. See [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md).

## Quick start
```bash
npm install
npm run dev:api     # terminal 1: local API on http://localhost:3001
npm run dev:web     # terminal 2: open http://localhost:5173
npm run check       # typecheck + tests + build
```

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
