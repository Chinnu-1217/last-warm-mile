# Last Warm Mile

**Anyone in Varanasi can report a winter relief need without an account. Verified volunteers see a ranked, explainable queue, claim a request and confirm delivery.**

<!-- OWNER: before submitting, add the verified YouTube demo link here, and link the live app only if it runs this version. -->

![The volunteer queue: ranked requests on the left, the Varanasi map on the right, with the priority breakdown open on the top card. Local development build, simulated data.](docs/images/volunteer-queue.png)

<sub>Local development build with clearly labelled SIMULATED requests. Base-map tiles were not loaded in the capture environment.</sub>

## One report, one response

A passerby types or says *“Assi Ghat par do logon ko kambal chahiye.”* (two people at Assi Ghat need blankets). The app turns it into a structured request: **blankets, 2 people, near Assi Ghat**, with tonight’s temperature and an explained priority. If someone already reported the same need at the same spot within two hours, the new report **merges** into that request, which raises its priority. An exact repeat is recognised and not counted twice.

Volunteers see why each request ranks where it does:

```
priority = max(0, 10 − °C) × 4  +  min(people, 6) × 3  +  hours waiting × 5  +  5 × extra independent reports
```

A verified volunteer claims a request. If two volunteers tap at the same moment, a DynamoDB conditional write lets exactly one win, and the other is told straight away. The volunteer records the supplies they collect from a collection point, then confirms delivery. Coordinators see what is stuck, verify new volunteers, release stalled claims and keep stock counts honest.

| Report (phone, no sign-in) | Coordinator dashboard |
|---|---|
| ![Report form on a phone: “What did you see?”, a Hinglish report typed in, a voice button and location choices.](docs/images/report-phone.png) | ![Coordinator dashboard: needs-attention box, open, claimed and needs-attention counts, and the Varanasi map.](docs/images/coordinator.png) |

## What is in the app

- **Anonymous reporting** in Hindi, English or Hinglish. You can type, or speak for up to 60 seconds (Amazon Transcribe). The audio is deleted after transcription and you edit the text before sending. A location is optional: use your current location, drop a pin on the map, or just name the place.
- **Explainable ranking.** Every card shows the server’s reason (for example *“7°C now, 8 people, waiting 2.8 h”*). A “Why this priority?” panel shows the per-factor breakdown and says whether rules or Amazon Bedrock read the report.
- **The Varanasi pilot.** The queue starts on Varanasi. “Within 5 km” and “Within 10 km” turn on once you share a location inside the city. If you open the app from elsewhere, you still see the Varanasi queue, and the map never zooms out to include your location.
- **One list, one map.** Cards and markers come from the same filtered list. The map refits only when the set of requests changes, never on the minute-by-minute refresh. On phones it’s a List / Map toggle.
- **Privacy by role.** The public and unverified accounts see roughly 1 km areas and no report text. Exact locations and directions are shown only to verified volunteers and coordinators.
- **Coordinator tools.** A needs-attention box (critical and unclaimed for 30+ minutes, or claimed for 2+ hours), counts from the loaded lists, a review list for reports outside the pilot area, release and close (with a reason), volunteer verification, and collection-point stock with conflict-safe edits.
- **Alerts.** Every 10 minutes a scheduled check emails coordinators through SNS, once per request.

## Architecture

![System design: React on Amplify, Cognito, API Gateway, Lambda, DynamoDB, S3 and Transcribe for voice, EventBridge Scheduler with SNS for alerts](docs/architecture.png)

React and Vite on AWS Amplify call an API Gateway HTTP API backed by AWS Lambda (TypeScript). DynamoDB stores requests, claims, volunteers and stock. Cognito hosted sign-in (PKCE) and its `volunteers` and `coordinators` groups control who can claim and who sees exact locations. Voice uses presigned uploads to a private S3 bucket and Amazon Transcribe. EventBridge Scheduler, Lambda and SNS send the alerts. Infrastructure is defined in AWS SAM ([infra/template.yaml](infra/template.yaml)).

The detailed data flow, reliability choices and configuration limits are in [docs/architecture.md](docs/architecture.md).

## Run it locally

You need Node 20 or later and npm. Run these from the repository root:

```bash
npm ci
npm run dev:api     # terminal 1: local API on http://localhost:3001 (in-memory store)
npm run dev:web     # terminal 2: open http://localhost:5173
```

Local development has no Cognito. A **DEV** picker in the header switches between simulated users: two verified volunteers, one unverified user and one coordinator. It exists only in development builds, and only the local API accepts it. The local API has no place-name geocoder, so drop a pin (or use “Enter coordinates manually”) when you report.

To fill the local store with 40 clearly labelled SIMULATED Varanasi reports, run this from `backend/`:

```bash
STORAGE_MODE=memory npx tsx scripts/seed-demo.ts
```

Then restart `npm run dev:api`. `--remove` deletes only the simulated requests.

## Checks

```bash
npm run check       # typecheck, unit tests and production build for backend and frontend
```

The browser flows in [scripts/e2e/](scripts/e2e) cover claims and the 409 conflict, coordinator tools, stock conflicts, voice, and Cognito PKCE. Each one lists its prerequisites at the top of the file. What was run for this version, and what wasn't, is recorded in [docs/TESTING.md](docs/TESTING.md).

## Status and limitations

- The development notes record Phases 1–3 as deployed to AWS (ap-south-1). Later phases and this interface redesign deploy with the next `bash scripts/deploy.sh`. Owner: confirm the live state before linking it.
- Amazon Bedrock extraction is implemented, but it is blocked by an account restriction on the current AWS account. Live reports therefore use the rule-based parser, and the app labels them that way.
- The Varanasi filter runs in the browser, on the up-to-50 ranked requests the API returns. The server does not enforce the pilot boundary.
- Demo data is simulated and labelled **SIMULATED** everywhere it appears. It demonstrates the workflow and does not measure real-world impact.

## Documentation

| Document | What it covers |
|---|---|
| [docs/architecture.md](docs/architecture.md) | Data flow, reliability and privacy choices, configuration |
| [docs/DEMO.md](docs/DEMO.md) | A walkthrough under 3 minutes |
| [docs/TESTING.md](docs/TESTING.md) | Checks run for this version, with skipped items and why |
| [docs/PROJECT_CONTEXT.md](docs/PROJECT_CONTEXT.md) | Data model, API routes, environment variables, AWS resources |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Architecture decision log |
| [docs/TEAM_ACCESS.md](docs/TEAM_ACCESS.md) | Verifying volunteers, coordinator access, adding developers |
| [docs/PRE_DEPLOY_AUDIT.md](docs/PRE_DEPLOY_AUDIT.md) | Security and cost review before the first deploy |
| [docs/development/](docs/development) | Historical engineering notes: handoff, task list, status log |

**Deploy and operate (owner only, needs AWS credentials):** `bash scripts/deploy.sh` builds, tests, deploys and smoke-tests. `bash scripts/subscribe-alerts.sh <email>` sets up alert email. `bash scripts/seed-demo.sh [--remove]` adds or removes simulated data in the deployed tables. See [docs/TEAM_ACCESS.md](docs/TEAM_ACCESS.md).

## Safety

No photos or names of people sleeping outside. Exact locations are only for verified volunteers and coordinators. Voice recordings go to a private bucket and are deleted right after transcription.

## Team and credits

<!-- OWNER: add team members, their roles and contributions, and the AI tools you used and what each did. -->

Built for AWS WinterHack 2026.

- Illustration *Warmth at the Varanasi Ghats*: AI-generated for this project (owner to confirm the tool and the attribution wording).
- Fonts: [DM Sans](frontend/public/assets/dm-sans-LICENSE.txt) and [Fraunces](frontend/public/assets/fraunces-LICENSE.txt), SIL Open Font License 1.1.
- Icons adapted from [Lucide](https://lucide.dev) (ISC License, [notice](frontend/src/components/icons-LICENSE.txt)).
- Maps: [Leaflet](https://leafletjs.com) and [React Leaflet](https://react-leaflet.js.org). Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors. Temperature from [Open-Meteo](https://open-meteo.com). Geocoding by [Nominatim](https://nominatim.org).
