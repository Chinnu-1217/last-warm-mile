# Last Warm Mile

Turns messy reports such as *"2 log station gate ke paas, kambal nahi hai"* into a **ranked, explainable list of who
needs help first tonight**, so the nearest verified volunteer can claim and deliver.

> **Status:** All 7 phases are complete in code; Phases 1–3 are **live on AWS (ap-south-1)** and 4–7 go live with
> the next `bash scripts/deploy.sh`. Covered: report → extraction → explainable
> ranking → claim → delivered, Cognito sign-in, coordinator dashboard (verification, release/close, maps, stock),
> duplicate merging, 10-minute alerts, and voice reports (Hindi/English via Amazon Transcribe). Claude extraction on Bedrock is coded but
> blocked by an AWS account restriction, so live reports use the rule-based parser (labelled in the app).
> Details: [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md). Demo walkthrough: [docs/DEMO.md](docs/DEMO.md).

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
2. A coordinator verifies them in the app: **Coordinator** tab → **Volunteers** → **Verify**. (The first coordinator is
   added once in the AWS console: Cognito → user pool `last-warm-mile` → Users → **Add user to group** → `coordinators`.)
3. The volunteer signs out and in again (or waits up to about an hour); they can now claim and see exact locations.

## How ranking works
```
score = max(0, 10 - tempC) * 4  +  min(people, 6) * 3  +  hoursWaiting * 5  +  5 * extraReports
```
Every card shows the reason, for example *"4°C now, 2 people, waiting 3 h"*, and a per-factor breakdown bar.

## Architecture
```mermaid
flowchart LR
  subgraph Browser
    R[Reporter<br/>no login]
    V[Volunteer / Coordinator<br/>Cognito sign-in, PKCE]
  end
  R & V --> WEB[Amplify Hosting<br/>React SPA, Leaflet + OSM tiles]
  V -. managed login .-> COG[Cognito user pool<br/>groups: volunteers, coordinators]
  WEB --> API[API Gateway HTTP API<br/>JWT authorizer, 1 req/s on POST /reports]
  API --> L1[createReport λ]
  API --> L2[list / claim / deliver /<br/>release / close λ]
  API --> L3[volunteers, coordinator, stock λ]
  WEB -. presigned POST .-> S3[(S3 voice bucket<br/>private, 1-day lifecycle)]
  API --> L5[voice λ<br/>daily cap] --> TR[Amazon Transcribe<br/>hi-IN / en-IN]
  L5 --> S3
  L1 --> BR[Bedrock Claude<br/>daily cap → rules fallback]
  L1 --> OM[Open-Meteo<br/>temperature]
  L1 --> NO[Nominatim<br/>city-bounded geocoding]
  L1 & L2 & L3 --> DB[(DynamoDB<br/>Requests, Claims, Volunteers,<br/>Stock, Usage)]
  L3 --> COG
  SCH[EventBridge Scheduler<br/>every 10 min] --> L4[scheduledCheck λ]
  L4 --> DB
  L4 --> SNS[SNS topic] --> MAIL[Coordinator email]
```
- **Ranking is computed at read time**, so waiting time is always current. Claims, releases, deliveries, merges,
  stock changes and alerts use **DynamoDB conditional writes or transactions**, so two people can never win the
  same request, oversell stock or send an alert twice.
- **Privacy:** the public list shows ~1 km areas and no report text; exact locations only for the `volunteers` /
  `coordinators` groups. Alert emails contain no coordinates or report text.
- Data model, API table and env vars: [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md). Why: [DECISIONS.md](DECISIONS.md).

## Deploy and operate (owner)
```bash
bash scripts/deploy.sh                          # build, test, sam deploy, upload the web app, live smoke test
bash scripts/subscribe-alerts.sh you@example.org # coordinator alert emails (confirm the AWS email)
bash scripts/seed-demo.sh                       # 40 SIMULATED demo reports;  --remove deletes them again
```

## Project docs
| File | Purpose |
|---|---|
| [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) | Architecture, schema, API, env vars, AWS resources |
| [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md) | What works, test results, known bugs |
| [HANDOFF.md](HANDOFF.md) | How to continue development (new contributor or new AI session) |
| [DECISIONS.md](DECISIONS.md) | Why things are built this way |
| [TASKS.md](TASKS.md) | Checklist by phase |

## Safety
No photos or names of people sleeping outside. Exact locations are only for verified volunteers and coordinators.
Demo data is labelled SIMULATED and removable in one command. Voice recordings go to a private bucket and are
deleted right after transcription (with a 1-day lifecycle as a backstop); reporters check the text before sending.
