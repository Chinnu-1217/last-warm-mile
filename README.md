# Last Warm Mile

### No one should be left in the cold.

A serverless winter relief coordination platform connecting citizens, verified volunteers and coordinators to help essential supplies reach people who need them most.

**AWS Winter Hacks 2026 · Varanasi, India**

[Live Application](https://main.d8owy1s2yakvw.amplifyapp.com/) · [Report a Need](https://main.d8owy1s2yakvw.amplifyapp.com/report) · [Architecture](ARCHITECTURE.md) · [Engineering Decisions](docs/DECISIONS.md) · [Testing](TESTING.md)

[![Last Warm Mile](docs/images/home.webp)](https://main.d8owy1s2yakvw.amplifyapp.com/)

## The problem

On a cold winter night, someone notices three people sleeping outside without blankets. They want to help, but who should they contact? How do volunteers know which request is most urgent? How does anyone know whether help actually arrived?

When relief efforts depend on scattered messages and informal coordination, requests can be overlooked, supplies can be distributed inefficiently and multiple volunteers can respond to the same need.

Last Warm Mile brings reporting, prioritisation, volunteer coordination and delivery confirmation into a single platform.

We chose **Varanasi** as our pilot city to focus on a community we are familiar with and design around its local landmarks and winter relief needs.

## How it works

> *“Assi Ghat par do logon ko kambal chahiye.”*
>
> Two people at Assi Ghat need blankets.

A passerby submits this report without creating an account. The system extracts the requirement, identifies the location, considers local weather conditions and calculates an urgency score.

A verified volunteer discovers the request, claims it, collects supplies and confirms delivery. Coordinators oversee the process and intervene when requests remain unattended.

```mermaid
flowchart LR
    A["Report"] --> B["Prioritise"]
    B --> C["Claim"]
    C --> D["Collect"]
    D --> E["Deliver"]

    style A fill:#fff3e6,stroke:#c84b12,color:#71310f
    style B fill:#fff3e6,stroke:#c84b12,color:#71310f
    style C fill:#e5f3ed,stroke:#17634f,color:#123c35
    style D fill:#e5f3ed,stroke:#17634f,color:#123c35
    style E fill:#123c35,stroke:#123c35,color:#ffffff
```

## Product overview

| Report a need | Find nearby requests | Understand priority |
|:---:|:---:|:---:|
| ![Citizen reporting](docs/images/report.webp) | ![Volunteer requests](docs/images/queue.webp) | ![Priority breakdown](docs/images/priority.webp) |

### Citizens

- Report a need without creating an account.
- Type in Hindi, English or Hinglish.
- Record a voice report in Hindi or English using Amazon Transcribe.
- Review and correct the transcription before submitting.
- Share a location, select a map pin or describe a nearby landmark.

### Volunteers

- Discover requests through an interactive map and ranked list.
- Filter requests across Varanasi or within 5 km and 10 km.
- Understand the factors behind each priority score.
- Claim requests, access directions and collect supplies.
- Confirm deliveries or release assignments when unable to complete them.

<details>
<summary><strong>View volunteer delivery workflow</strong></summary>

<br>

![Volunteer claims and delivery management](docs/images/claim.webp)

</details>

### Coordinators

- Verify volunteers and manage access.
- Identify urgent requests that remain unclaimed.
- Monitor delayed deliveries and release stalled assignments.
- Review duplicate, invalid and out-of-area reports.
- Manage collection points and identify inventory shortages.

<details>
<summary><strong>View coordinator dashboard and inventory management</strong></summary>

<br>

![Coordinator dashboard](docs/images/coordinator.webp)

![Inventory management](docs/images/inventory.webp)

</details>

---

## Engineering highlights

### 1. Explainable urgency prioritisation

When volunteers and supplies are limited, deciding which request needs attention first becomes essential.

Each open request receives a transparent priority score based on four factors.

| Factor | Scoring rule |
|---|---|
| Temperature | 4 points per degree below 10°C |
| Group size | 3 points per person, capped at 6 people |
| Waiting time | 5 points per hour |
| Additional matching reports | 5 points per additional report |

```text
Priority = Cold exposure + Group size + Waiting time + Additional reports
```

For example, a request involving four people at 6°C, waiting for three hours, with two additional matching reports receives the following score.

| Cold exposure | Group size | Waiting time | Additional reports | Total |
|:---:|:---:|:---:|:---:|:---:|
| 16 | 12 | 15 | 10 | **53** |

Volunteers can expand **Why this priority?** to inspect the calculation behind each request.

The scoring weights are initial pilot heuristics designed to make prioritisation transparent and understandable.

[View scoring implementation →](backend/src/domain/scoring.ts)

### 2. Duplicate report detection

Multiple people may report the same group requiring assistance.

The system checks for an existing open request with the same type of need within **150 metres** and a **two-hour window**.

Matching reports are merged into the existing request. Exact repeats are recognised without increasing the priority again.

[View request processing implementation →](backend/src/services/requestService.ts)

### 3. Concurrency-safe request claiming

Two volunteers may attempt to claim the same request at nearly the same time.

The backend uses DynamoDB transactions and conditional writes to ensure that a request has only one active owner.

```mermaid
sequenceDiagram
    participant A as Volunteer A
    participant B as Volunteer B
    participant API as Lambda API
    participant DB as DynamoDB

    A->>API: Claim request
    B->>API: Claim same request
    API->>DB: Transaction with OPEN condition
    DB-->>API: Transaction succeeds
    API-->>A: 200 Request claimed
    API->>DB: Transaction with OPEN condition
    DB-->>API: Condition fails
    API-->>B: 409 Already claimed
```

The successful volunteer receives ownership. The other receives a conflict response and can select another request.

[View DynamoDB implementation →](backend/src/repositories/dynamoRequestRepository.ts)

### 4. Inventory consistency

Coordinators manage supplies across collection points. The platform compares available stock with estimated demand and highlights shortages.

Conditional updates prevent a coordinator from accidentally overwriting a newer inventory count.

[View inventory implementation →](backend/src/repositories/stockRepository.ts)

### 5. Operational monitoring

The coordinator dashboard identifies requests that require intervention.

- Critical requests remaining unclaimed for 30 minutes or more.
- Claimed requests remaining incomplete for two hours or more.
- Supply shortages across collection points.

Coordinators can investigate these cases and release stalled claims so another volunteer can respond.

---

## System architecture

Last Warm Mile uses a serverless AWS architecture with a React frontend, TypeScript backend and infrastructure defined through AWS SAM.

![Last Warm Mile AWS System Architecture](docs/diagrams/system-design.png)

### AWS services

| Service | Responsibility |
|---|---|
| AWS Amplify | Frontend hosting and deployment |
| Amazon API Gateway | HTTP API routing and request authorisation |
| AWS Lambda | Report processing, prioritisation and business logic |
| Amazon DynamoDB | Persistent storage and transactional request claiming |
| Amazon Cognito | Authentication and role-based access |
| Amazon S3 | Private temporary voice recording storage |
| Amazon Transcribe | Hindi and English speech transcription |
| AWS SAM | Infrastructure as code and deployment |

### Voice reporting pipeline

The browser uploads a voice recording to a private S3 bucket using a presigned upload. Lambda initiates an Amazon Transcribe job, and the resulting transcript is returned to the reporter for review.

Temporary audio is removed after processing, with a storage lifecycle policy providing additional cleanup.

[Detailed architecture](ARCHITECTURE.md) · [AWS SAM template](infra/template.yaml) · [Engineering decisions](docs/DECISIONS.md)

---

## Technology stack

| Layer | Technologies |
|---|---|
| Frontend | React, TypeScript, Vite |
| Backend | Node.js, TypeScript, AWS Lambda |
| Database | Amazon DynamoDB |
| Authentication | Amazon Cognito |
| Maps | Leaflet, React Leaflet, OpenStreetMap |
| Weather and geocoding | Open-Meteo, Nominatim |
| Voice processing | Amazon S3, Amazon Transcribe |
| Infrastructure | AWS SAM, AWS Amplify |
| Testing | Unit tests, Playwright browser tests |

## Privacy and access control

The platform handles information about people in vulnerable situations. Access to sensitive information is restricted by role.

- Citizens can submit reports without creating accounts.
- Reporters are instructed to avoid personal names and photographs.
- Exact locations and directions are restricted to verified volunteers and coordinators.
- Unverified users receive approximate location information.
- Voice recordings are stored privately and removed after processing.
- Coordinators control volunteer verification.

---

## Getting started

### Prerequisites

- Node.js 20 or later
- npm

### Installation

```bash
git clone https://github.com/Chinnu-1217/last-warm-mile.git
cd last-warm-mile
npm ci
```

### Start the backend

```bash
npm run dev:api
```

The local API runs at `http://localhost:3001`.

### Start the frontend

Open a second terminal in the repository root.

```bash
npm run dev:web
```

Open [http://localhost:5173](http://localhost:5173).

### Local development

The local environment uses an in-memory data store and simulated identities. The development role selector allows switching between volunteers, an unverified user and a coordinator.

Use a map pin or manual coordinates when submitting local reports because landmark geocoding is unavailable in the local API.

## Testing

Run type checks, unit tests and production builds for both workspaces.

```bash
npm run check
```

The recorded local validation results include **155 passing unit tests** across the frontend and backend.

| Check | Result |
|---|---|
| Backend unit tests | 128 passed |
| Frontend unit tests | 27 passed |
| Type checking | Passed |
| Production build | Passed |
| Volunteer claim conflict handling | Passed locally |

The local browser test verifies that a second volunteer receives an HTTP 409 response after another volunteer has claimed the request using the in-memory API.

The detailed testing report documents the test environment, integration coverage and remaining verification work.

[Testing report](TESTING.md) · [Browser test scripts](scripts/e2e)

---

## Pilot scope

Last Warm Mile is deployed on AWS with Varanasi as its initial service area.

The current deployment supports multilingual reporting, voice transcription, rule-based information extraction, explainable prioritisation, volunteer coordination and inventory management.

The Varanasi filter operates in the browser on up to 50 ranked results per list. The repository also contains optional integrations for Amazon Bedrock extraction and automated email notifications, which are inactive in the current deployment.

Simulated demonstration requests illustrate the application workflow and do not represent measured real-world impact.

## Future improvements

- Server-side geographic filtering and multi-city support.
- Expansion of regional language support.
- Integration with local NGOs and relief organisations.
- Calibration of priority weights using field feedback.
- Automated coordinator notifications.

## Documentation

| Document | Description |
|---|---|
| [System architecture](ARCHITECTURE.md) | Architecture, data flow and service interactions |
| [Engineering decisions](docs/DECISIONS.md) | Design choices and technical trade-offs |
| [Testing](TESTING.md) | Validation results and testing coverage |
| [Demo walkthrough](docs/DEMO.md) | End-to-end application demonstration |
| [Technical reference](docs/PROJECT_CONTEXT.md) | Data model attributes, API contracts, environment variables and AWS resources |
| [Pre-deployment audit](docs/PRE_DEPLOY_AUDIT.md) | Security, IAM and cost review recorded before the first deployment |
| [Access management](docs/TEAM_ACCESS.md) | Volunteer verification and coordinator access |

---

## Team

**AWS Winter Hacks 2026**

| Team member | Area of responsibility |
|---|---|
| [Sindhol Hemachandra](https://github.com/SHC31) | System architecture, backend engineering and request lifecycle |
| [Sujay Sodum](https://github.com/sujaysodum-ctrl) | Frontend development, user experience and interactive maps |
| [Sai Vivek Vemulapally](https://github.com/Chinnu-1217) | AWS infrastructure, authentication and cloud deployment |
| [Tanish Chowdary Battina](https://github.com/TanishB09) | Prioritisation, duplicate detection and reliability testing |

## Acknowledgements

### AI-assisted development

Claude was used extensively for code generation, implementation, refactoring and development automation. ChatGPT assisted with product design, architectural discussions, interface design and documentation.

### Open-source resources

- [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors for map data.
- [Leaflet](https://leafletjs.com/) and [React Leaflet](https://react-leaflet.js.org/) for interactive maps.
- [Open-Meteo](https://open-meteo.com/) for weather data.
- [Nominatim](https://nominatim.org/) for geocoding.
- [Lucide](https://lucide.dev/) for icons, distributed under the ISC License.
- [DM Sans](frontend/public/assets/dm-sans-LICENSE.txt) and [Fraunces](frontend/public/assets/fraunces-LICENSE.txt) under the SIL Open Font License.
- The *Warmth at the Varanasi Ghats* illustration was AI-generated for this project.

---

<p align="center">
  <strong>Last Warm Mile</strong><br/>
  Helping communities coordinate winter relief, one request at a time.
</p>
