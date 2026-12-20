# System Architecture

[← Back to README](README.md) · [Engineering Decisions](docs/DECISIONS.md) · [Testing](TESTING.md) · [Technical Reference](docs/PROJECT_CONTEXT.md)

Last Warm Mile is a serverless winter relief coordination platform built on AWS. Its architecture supports anonymous reporting, multilingual voice input, urgency-based prioritisation, volunteer coordination and inventory management.

The system separates public reporting from authenticated volunteer operations and coordinator administration.

## Contents

- [Architecture overview](#1-architecture-overview)
- [Request lifecycle](#2-request-lifecycle)
- [Backend design](#3-backend-design)
- [Data model](#4-data-model)
- [Concurrency and consistency](#5-concurrency-and-consistency)
- [Prioritisation and duplicate detection](#6-prioritisation-and-duplicate-detection)
- [Authentication and authorisation](#7-authentication-and-authorisation)
- [Voice reporting](#8-voice-reporting)
- [Geographic filtering](#9-geographic-filtering)
- [Core API endpoints](#10-core-api-endpoints)
- [Reliability and fallback behaviour](#11-reliability-and-fallback-behaviour)
- [Deployment](#12-deployment)

---

## 1. Architecture overview

![Last Warm Mile AWS System Architecture](docs/diagrams/system-design.png)

The application consists of four primary layers.

| Layer | Technologies | Responsibility |
|---|---|---|
| Presentation | React, TypeScript, Vite, AWS Amplify | Role-specific interfaces and interactive maps |
| API and authentication | Amazon API Gateway, Amazon Cognito | Request routing, authentication and access control |
| Application | AWS Lambda, TypeScript | Report processing, prioritisation and operational workflows |
| Data | Amazon DynamoDB, Amazon S3 | Persistent application data and temporary voice recordings |

Infrastructure is defined using AWS Serverless Application Model (SAM).

### Design principles

- **Accessibility** — Citizens can report a need without creating an account.
- **Consistency** — Conditional writes and transactions protect shared resources.
- **Transparency** — Volunteers can inspect the factors behind request prioritisation.
- **Privacy** — Sensitive information is restricted according to user permissions.
- **Resilience** — Core reporting remains available when optional integrations are unavailable.
- **Maintainability** — Business logic is separated from HTTP handling and database access.

[View infrastructure template →](infra/template.yaml)

---

## 2. Request lifecycle

Each assistance request follows a defined lifecycle, from initial reporting to delivery or administrative closure.

![Request lifecycle and state transitions](docs/diagrams/request-lifecycle.png)

| State | Description |
|---|---|
| `OPEN` | Available for verified volunteers to claim |
| `CLAIMED` | Assigned to a single volunteer |
| `DELIVERED` | Assistance has been delivered and confirmed |
| `CLOSED` | Administratively closed by a coordinator |

State transitions are validated by the backend. Conditional database operations protect against conflicting updates.

### Report processing

When a citizen submits a report, the backend performs the following operations.

1. **Validate** the submitted text and optional coordinates.
2. **Extract** the type of assistance, number of people and location description.
3. **Resolve** the location using supplied coordinates or landmark geocoding.
4. **Identify** existing matching requests.
5. **Retrieve** weather information when available.
6. **Calculate** the urgency score.
7. **Persist** the new request or update the matching request.

The API distinguishes between three report outcomes.

| Outcome | Behaviour |
|---|---|
| `new` | Create a new assistance request |
| `merged` | Merge an additional matching report into an existing request |
| `repeat` | Recognise an exact repeat without increasing its priority |

### Example

A citizen submits the following report.

> “Assi Ghat par do logon ko kambal chahiye.”

The application converts the report into structured information.

| Attribute | Extracted information |
|---|---|
| Requirement | Blanket |
| Number of people | 2 |
| Location | Assi Ghat, Varanasi |
| Initial status | OPEN |

The request is then ranked alongside other open requests and made available to verified volunteers.

[View request processing implementation →](backend/src/services/requestService.ts)

---

## 3. Backend design

The backend uses TypeScript with separate responsibilities for HTTP handling, application services, business logic and data access.

![Backend architecture and separation of responsibilities](docs/diagrams/backend-layers.png)

### Code organisation

| Directory | Responsibility |
|---|---|
| [handlers](backend/src/handlers/) | HTTP request handling and responses |
| [services](backend/src/services/) | Application workflows and external integrations |
| [domain](backend/src/domain/) | Scoring, validation, extraction and domain rules |
| [repositories](backend/src/repositories/) | Database access and conditional operations |
| [lib](backend/src/lib/) | Authentication, configuration and shared HTTP utilities |
| [local](backend/src/local/) | Local development server |

### Repository abstraction

Application services depend on repository interfaces for data access.

Two storage implementations support different environments.

| Environment | Storage implementation |
|---|---|
| Local development and testing | In-memory repository |
| AWS deployment | DynamoDB repository |

This separation allows business rules to be tested independently of AWS infrastructure and keeps database-specific operations outside the domain logic.

### Representative request flow

| Step | Component | Operation |
|---|---|---|
| 1 | API Gateway | Receive and route the HTTP request |
| 2 | Lambda handler | Validate input and determine caller permissions |
| 3 | Application service | Coordinate the requested operation |
| 4 | Domain logic | Apply business rules |
| 5 | Repository | Read or update persistent data |
| 6 | Lambda handler | Return the HTTP response |

### Extending the backend

These conventions keep a single implementation of each concern.

- Scoring lives only in [`backend/src/domain/scoring.ts`](backend/src/domain/scoring.ts), and HTTP helpers only in [`backend/src/lib/http.ts`](backend/src/lib/http.ts).
- A new Lambda is a file in `backend/src/handlers/` that exports `handler` and a `make…Handler` factory for tests. It also needs a route in [`backend/src/local/server.ts`](backend/src/local/server.ts) and a function with a least-privilege policy in [`infra/template.yaml`](infra/template.yaml). The build script picks up handler files automatically.
- New table access means a repository interface plus DynamoDB and in-memory adapters, tested against DynamoDB Local.
- The frontend calls the API only through [`frontend/src/lib/api.ts`](frontend/src/lib/api.ts). Response types in `frontend/src/lib/types.ts` mirror the backend types by hand and must be kept in sync.

---

## 4. Data model

Amazon DynamoDB stores operational data across tables with distinct responsibilities.

![DynamoDB tables, primary keys and logical relationships](docs/diagrams/data-model.png)

### Table responsibilities

| Table | Primary key | Purpose |
|---|---|---|
| Requests | `id` | Assistance requirements, locations, priorities and request status |
| Claims | `request_id` | Volunteer assignments and delivery information |
| Volunteers | `id` | Volunteer profiles and associated metadata |
| Stock | `collection_point`, `item` | Inventory quantities and version information |
| Usage | `pk` | Usage tracking for services with configured daily limits |

### Logical relationships

- A volunteer can be associated with multiple claims.
- A request can have at most one active claim.
- Each claim references a request and a volunteer.
- Each inventory record represents an item at a specific collection point.

These relationships are maintained through application logic and DynamoDB operations.

### Query patterns

The requests table uses a secondary index on request status and creation time.

| Access pattern | Strategy |
|---|---|
| Find open requests | Query by status and calculate current priority |
| Find claimed requests | Query by status and filter by volunteer identity |
| Retrieve delivery history | Retrieve delivered requests associated with the volunteer |
| Claim a request | Transactional conditional update |
| Update inventory | Conditional version-based write |

Open requests are rescored when retrieved so that waiting time remains current without continuously rewriting database records.

[Request repository](backend/src/repositories/dynamoRequestRepository.ts) · [Stock repository](backend/src/repositories/stockRepository.ts) · [Domain types](backend/src/domain/types.ts)

---

## 5. Concurrency and consistency

### Preventing duplicate claims

Multiple volunteers may attempt to accept the same request simultaneously.

The backend uses a DynamoDB transaction containing two operations.

1. Update the request only if its current status is `OPEN`.
2. Create a claim only if a claim record does not already exist for that request.

Both operations must succeed for the transaction to complete.

![Concurrent request claiming using DynamoDB transactions](docs/diagrams/claim-conflict.png)

The diagram illustrates the expected transaction behaviour when two volunteers attempt to claim the same request.

| Volunteer | Result |
|---|---|
| Volunteer A | Successfully claims the request |
| Volunteer B | Receives an HTTP 409 conflict response |

**Consistency guarantee:** A request can have at most one active claim.

Delivery confirmation also checks that the acting volunteer owns the current claim.

### Inventory consistency

Inventory updates use optimistic concurrency control.

When a coordinator modifies an inventory record, the backend checks whether its version matches the expected version. If another update has already taken place, the stale write is rejected.

For example, two coordinators may initially read an inventory count of 10 blankets at version 4.

| Operation | Result |
|---|---|
| Coordinator A reads version 4 | 10 blankets |
| Coordinator B reads version 4 | 10 blankets |
| Coordinator A saves 8 blankets | Update succeeds, version becomes 5 |
| Coordinator B attempts to save using version 4 | Update rejected |

This prevents an older inventory count from silently overwriting a newer update.

Supply deductions also check that sufficient stock exists before reducing the available quantity.

### Consistency mechanisms

| Operation | Mechanism |
|---|---|
| Claim request | DynamoDB transaction |
| Confirm delivery | Ownership and status conditions |
| Release request | Conditional state transition |
| Merge reports | Conditional update with retry |
| Edit inventory | Optimistic version checking |
| Collect supplies | Atomic quantity update with availability check |

[Claim implementation](backend/src/repositories/dynamoRequestRepository.ts) · [Inventory implementation](backend/src/repositories/stockRepository.ts)

---

## 6. Prioritisation and duplicate detection

### Priority calculation

Each open request receives a deterministic urgency score calculated from four factors.

```text
Cold     = max(0, 10 - temperature) × 4
People   = min(number_of_people, 6) × 3
Waiting  = hours_waiting × 5
Reports  = additional_matching_reports × 5

Priority = Cold + People + Waiting + Reports
```

| Factor | Purpose |
|---|---|
| Temperature | Increase priority during colder conditions |
| Group size | Account for the number of people requiring assistance |
| Waiting time | Increase the priority of unattended requests over time |
| Additional reports | Account for repeated matching observations |

The backend returns the individual score components alongside the total score and a human-readable explanation.

### Example calculation

Consider a request involving four people at 6°C, waiting for three hours, with two additional matching reports.

| Component | Calculation | Score |
|---|---|---:|
| Cold exposure | (10 − 6) × 4 | 16 |
| Group size | 4 × 3 | 12 |
| Waiting time | 3 × 5 | 15 |
| Additional reports | 2 × 5 | 10 |
| **Total** | | **53** |

Requests are ordered by descending priority. Earlier creation time breaks ties.

If temperature information is unavailable, the temperature component contributes zero and the remaining factors continue to determine the ranking.

The scoring weights are initial pilot heuristics that can be refined through field feedback.

[View scoring implementation →](backend/src/domain/scoring.ts)

### Duplicate detection

The backend searches for an existing open request satisfying the following conditions.

| Condition | Requirement |
|---|---|
| Assistance type | Same requirement |
| Geographic distance | Within 150 metres |
| Time window | Within two hours |
| Request status | `OPEN` |

The nearest matching request is selected for merging. Exact repeats do not increase the report count.

Conditional updates and retries protect against conflicting changes during the merge process.

[View duplicate detection implementation →](backend/src/services/requestService.ts)

---

## 7. Authentication and authorisation

Amazon Cognito manages user authentication through hosted sign-in with PKCE.

API Gateway validates JWTs on protected routes. Backend handlers enforce permissions associated with Cognito group membership.

### Role-based access

| Capability | Citizen | Unverified user | Verified volunteer | Coordinator |
|---|:---:|:---:|:---:|:---:|
| Submit reports | ✓ | ✓ | ✓ | ✓ |
| Access exact locations | — | — | ✓ | ✓ |
| Claim requests | — | — | ✓ | ✓ |
| Confirm own delivery | — | — | ✓ | ✓ |
| Verify volunteers | — | — | — | ✓ |
| Manage inventory counts | — | — | — | ✓ |
| Release stalled assignments | — | — | — | ✓ |

### Location privacy

The API provides different levels of location precision according to the caller's permissions.

- Public responses contain approximate coordinates and exclude raw report text.
- Verified volunteers and coordinators can access exact locations through authorised requests.
- Administrative actions require coordinator permissions.
- Development identities are restricted to the local development environment.

### Volunteer verification

A registered volunteer initially receives limited access. A coordinator verifies the volunteer before granting access to sensitive operational information.

Authorisation is derived from Cognito group membership, with enforcement performed by the backend.

[View authentication implementation →](backend/src/lib/auth.ts)

---

## 8. Voice reporting

Voice input allows citizens to describe a requirement without typing.

![Voice reporting pipeline using Amazon S3 and Amazon Transcribe](docs/diagrams/voice-flow.png)

### Processing workflow

1. The browser requests temporary upload authorisation.
2. The backend generates a presigned S3 upload.
3. The browser uploads the recording directly to a private S3 bucket.
4. Lambda initiates an Amazon Transcribe job.
5. The application checks the transcription status.
6. The completed transcript is returned to the citizen.
7. The citizen reviews and corrects the text before submitting the report.

### Audio handling

| Property | Implementation |
|---|---|
| Supported languages | Hindi and English |
| Maximum recording duration | 60 seconds |
| Storage | Private Amazon S3 bucket |
| Upload authorisation | Presigned POST |
| Transcription | Amazon Transcribe |
| Cleanup | Application-level deletion with a one-day S3 lifecycle policy |

Text reporting remains available independently of voice transcription.

[View voice processing implementation →](backend/src/services/voice.ts)

---

## 9. Geographic filtering

The application currently focuses on Varanasi.

The frontend defines a pilot area using the following geographic boundaries.

| Boundary | Coordinate |
|---|---:|
| North | 25.45 |
| South | 25.20 |
| East | 83.10 |
| West | 82.85 |

These coordinates define the operational pilot area rather than an official municipal boundary.

### Volunteer discovery

The volunteer interface supports three geographic views.

| Filter | Behaviour |
|---|---|
| Varanasi | Display requests within the pilot area |
| Within 5 km | Display nearby requests relative to the volunteer |
| Within 10 km | Display requests within a wider local radius |

Distance filters become available when the volunteer shares a location inside the pilot area.

### Map synchronisation

The map and request list use the same filtered dataset.

- Selecting a geographic filter updates both views.
- Map bounds adjust when the visible request set changes.
- Routine refreshes preserve the volunteer's map navigation.
- Volunteers outside Varanasi can still view the city-wide queue.

The current pilot applies geographic filtering in the browser after retrieving up to 50 ranked requests per list. Server-side geographic queries are a future extension for larger deployments.

[View geographic filtering implementation →](frontend/src/lib/serviceArea.ts)

---

## 10. Core API endpoints

The application exposes HTTP endpoints through Amazon API Gateway, with Lambda functions handling business operations.

### Reporting and discovery

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/health` | Service health |
| `POST` | `/reports` | Submit an assistance request |
| `GET` | `/requests` | Retrieve public requests |
| `GET` | `/volunteer/requests` | Retrieve authenticated requests |

### Request management

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/requests/{id}/claim` | Claim a request |
| `POST` | `/requests/{id}/deliver` | Confirm delivery |
| `POST` | `/requests/{id}/release` | Release a claim |
| `POST` | `/requests/{id}/close` | Administratively close a request |

### Volunteer management

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/volunteers/me` | Retrieve volunteer profile |
| `PUT` | `/volunteers/me` | Update volunteer profile |
| `GET` | `/coordinator/volunteers` | Retrieve volunteers |
| `POST` | `/coordinator/volunteers/{sub}/verify` | Verify a volunteer |
| `POST` | `/coordinator/volunteers/{sub}/unverify` | Revoke verification |

### Inventory management

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/stock` | Retrieve inventory |
| `PUT` | `/stock` | Update inventory |
| `POST` | `/stock/adjust` | Adjust stock quantity |

### Voice processing

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/voice/upload` | Generate audio upload authorisation |
| `POST` | `/voice/transcribe` | Start transcription |
| `GET` | `/voice/transcribe/{id}` | Retrieve transcription status |

[View API handlers →](backend/src/handlers/)

---

## 11. Reliability and fallback behaviour

The application handles unavailable integrations through independent fallback paths.

| Scenario | Behaviour |
|---|---|
| Amazon Bedrock unavailable | Use rule-based report extraction |
| Weather service unavailable | Calculate priority using remaining factors |
| Landmark cannot be resolved | Request a map pin or manual coordinates |
| Voice transcription unavailable | Continue through text reporting |
| Request already claimed | Return HTTP 409 Conflict |
| Stale inventory update | Reject the update and retrieve current values |
| Email notifications unavailable | Display operational warnings on the coordinator dashboard |

### Operational monitoring

The coordinator dashboard identifies requests requiring intervention.

| Condition | Action |
|---|---|
| Critical request unclaimed for 30 minutes | Highlight for coordinator attention |
| Request claimed for two hours without delivery | Flag for follow-up |
| Insufficient inventory | Display estimated supply shortage |

The repository includes scheduled monitoring through EventBridge Scheduler and Amazon SNS.

The current deployment uses dashboard-based monitoring. Automated email notifications and Amazon Bedrock extraction are inactive.

### Cost controls

The architecture includes controls intended to manage usage of external and managed services.

- API throttling for public report submission.
- Daily usage limits for transcription and optional model inference.
- Temporary storage lifecycle policies.
- On-demand DynamoDB capacity.
- Serverless execution through AWS Lambda.

---

## 12. Deployment

The backend infrastructure is deployed in the AWS Mumbai region (`ap-south-1`).

| Component | Deployment |
|---|---|
| Frontend | AWS Amplify Hosting |
| Backend | AWS Lambda |
| API | Amazon API Gateway |
| Database | Amazon DynamoDB |
| Authentication | Amazon Cognito |
| Temporary audio | Amazon S3 |
| Speech processing | Amazon Transcribe |
| Infrastructure definition | AWS SAM |

The SAM template defines backend resources, permissions, API routes and service configuration.

### Infrastructure as code

Infrastructure configuration is maintained alongside the application source code to support repeatable deployments and version-controlled infrastructure changes.

| Resource | Purpose |
|---|---|
| [SAM template](infra/template.yaml) | AWS resources, permissions and service configuration |
| [Deployment script](scripts/deploy.sh) | Build, validation and deployment workflow |
| [Infrastructure directory](infra/) | Deployment configuration |
| [Testing documentation](TESTING.md) | Validation results and environment coverage |

### Security and operational considerations

Controls in place, from the [pre-deployment audit](docs/PRE_DEPLOY_AUDIT.md) and later reviews:

- Each Lambda function has only the actions it needs, on its own tables and resources. The only DynamoDB scan is the stock function's, on the Stock table. The only DynamoDB delete is the release function's, which removes the claim record from the Claims table.
- The local development identity header is ignored inside Lambda.
- Logs record error kinds and HTTP statuses, not report text or locations.
- API throttling is 20 requests per second (burst 50) on all routes, and 1 per second (burst 5) on the public `POST /reports` route.
- CORS allows the Amplify origin and `http://localhost:5173`. Amplify serves HSTS, `nosniff`, `X-Frame-Options: DENY` and a strict referrer policy.
- The Cognito user pool and the four data tables are retained if the stack is deleted, and the user pool has deletion protection on.

Open items:

- No Content-Security-Policy header yet (follow-up noted in `infra/template.yaml` and [D-042](docs/DECISIONS.md)).
- `BedrockResourceArn` defaults to `*`. It grants only `bedrock-mantle:CreateInference`, and only while a Bedrock model is configured.
- The committed configuration sets no contact address in `GeocoderUserAgent`, which the Nominatim usage policy asks for.
- DynamoDB point-in-time recovery is off.
- Cognito's built-in email sender allows about 50 emails per day. Switch to Amazon SES before a large volunteer drive.
- If Bedrock extraction is enabled in `ap-south-1`, only the Global endpoint is offered, so report text may be processed outside India.

Known limitations:

- The rule-based extractor is heuristic. For example, English "do" directly before a people noun is read as Hindi "two".
- Urgency words are displayed but not scored.
- A newly verified volunteer must sign out and in again, because group membership is read from the token.
- The Varanasi viewbox is an approximate rectangle.

---

## Related documentation

- [Project overview](README.md)
- [Engineering decisions](docs/DECISIONS.md)
- [Testing and validation](TESTING.md)
- [Technical reference](docs/PROJECT_CONTEXT.md)
- [Pre-deployment audit](docs/PRE_DEPLOY_AUDIT.md)
- [Demo walkthrough](docs/DEMO.md)
- [Access management](docs/TEAM_ACCESS.md)
