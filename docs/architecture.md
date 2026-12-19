# Architecture

![Last Warm Mile system design](architecture.png)

The overview above is drawn from [architecture.dot](architecture.dot). To edit it, change the DOT source and render it again from the `docs/` folder:

```bash
dot -Tpng -Gdpi=150 architecture.dot -o architecture.png
```

Integration paths depend on configuration. Bedrock extraction, place-name geocoding, voice transcription and alert emails each have their own settings, and the app keeps working without them. The details are in [Limits and configuration](#limits-and-configuration).

## Detailed flow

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

## Request lifecycle

1. **Report.** `POST /reports` accepts text (5 to 1,000 characters) and optional coordinates. Without coordinates, the server looks up the named place inside the configured city viewbox. If it can't find the place, it answers 422 and the app keeps the typed text so the reporter can drop a pin.
2. **Extract.** A rule-based Hindi, English and Hinglish parser finds the need, the number of people, the place and any urgent words. When Amazon Bedrock is enabled and within its daily cap, Claude does the extraction instead, and the rules are the fallback. Every request records which method was used, and the app shows it.
3. **Merge.** A report at the same spot with the same need within 2 hours becomes another independent report on the existing request. An exact repeat of the same report is not counted twice. The API tells the reporter which of the three outcomes happened (`new`, `merged` or `repeat`).
4. **Rank.** The score is computed when the list is read, so waiting time is always current:
   `max(0, 10 − °C) × 4 + min(people, 6) × 3 + hours waiting × 5 + 5 × extra reports`.
   Each request carries its per-factor breakdown and a plain-language reason, and the UI shows both.
5. **Claim, deliver or release.** Claims use a DynamoDB conditional write, so if two volunteers tap at the same moment, exactly one wins and the other gets HTTP 409. Delivery and release are conditional on the current claim.
6. **Oversee.** Every 10 minutes a scheduled check flags critical requests unclaimed for 30+ minutes and claims older than 2 hours. It sends SNS email once per request. The coordinator dashboard shows the same flags, using the same thresholds.

## Reliability and privacy choices

- **Conditional writes and transactions everywhere state changes.** Claims, releases, deliveries, merges, stock edits (optimistic `expected_version`) and alert deduplication all use them. So no request has two owners, stock can't be oversold, and no alert is sent twice.
- **Location precision depends on who is asking.** The public `GET /requests` rounds coordinates to about 1 km and omits report text. Exact locations are returned only to members of the Cognito `volunteers` and `coordinators` groups, through the JWT-authorized route. The map draws approximate locations as shaded areas, never as pins.
- **Verification sits on the server.** Group membership comes from the Cognito token. The frontend only chooses which controls to show.
- **Voice audio is short-lived.** It is uploaded with a presigned POST to a private bucket and deleted as soon as transcription ends, with a 1-day lifecycle as a backstop. The reporter checks the text before sending.
- **Cost guards.** POST /reports is limited to 1 request per second. Bedrock and Transcribe calls have daily caps, after which the app falls back to rules or typing.

## The Varanasi pilot in the frontend

`frontend/src/lib/serviceArea.ts` defines the pilot rectangle used by the UI: west 82.85, south 25.20, east 83.10, north 25.45, the same values as `CityViewbox` in `infra/samconfig.toml`. It is a rectangle for the pilot, not a legal municipal boundary.

- The volunteer queue filters the list it receives, in the server's ranking order, into the Varanasi requests. Requests outside the pilot, and approximate points too close to its edge to tell, go to a separate review list for coordinators.
- "Within 5 km" and "Within 10 km" are offered only when the volunteer has shared a location inside the pilot and the distances in the list were computed from that location. A device location elsewhere, for example a judge in another city, never pulls the map away from Varanasi.
- Cards and map markers always come from the same filtered array. The map refits only when the set of requests changes, so the minute-by-minute ranking refresh doesn't reset a map the volunteer has panned.
- The report form blocks submission when an explicitly chosen point is outside the pilot, and offers "Choose on map" or "Clear location". It never moves a pin by itself.

This filtering is a UI choice. The server does not restrict reports or lists to the pilot area. The API returns up to 50 requests per list (ranked, then cut), so the queue reports counts "from the loaded requests" rather than city totals.

## Limits and configuration

| Integration | Needs | Without it |
|---|---|---|
| Amazon Bedrock extraction | Model access on the AWS account + `BEDROCK_MODEL_ID` | Rule-based parser (labelled in the app) |
| Place-name geocoding (Nominatim) | `CITY_VIEWBOX`, `GEOCODER_USER_AGENT` | 422 "Could not find this place"; the reporter drops a pin |
| Temperature (Open-Meteo) | Outbound internet from Lambda | Temperature shown as unavailable; it contributes 0 to the score |
| Voice (S3 + Transcribe) | Deployed voice bucket and route | The "Speak instead" button fails gracefully; typing works |
| Alert emails (SNS) | A confirmed email subscription | Dashboard flags still work |
| Cognito sign-in | `VITE_COGNITO_DOMAIN`, `VITE_COGNITO_CLIENT_ID` | Local development uses the DEV identity picker (dev builds only) |

The full data model, API table and environment variables are in [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md). Decisions and their reasons are in [DECISIONS.md](DECISIONS.md).
