# Last Warm Mile

### No one should be left in the cold.

A serverless winter relief coordination platform that connects citizens, verified volunteers and coordinators to help essential supplies reach people who need them most.

**AWS Winter Hacks 2026 · Varanasi, India**

[Live Application](https://main.d8owy1s2yakvw.amplifyapp.com/) · [Report a Need](https://main.d8owy1s2yakvw.amplifyapp.com/report) · [Architecture](docs/architecture.md) · [Engineering Decisions](docs/DECISIONS.md) · [Testing](docs/TESTING.md)

---

## The problem

On a cold winter night, someone notices three people sleeping outside without blankets. They want to help, but who should they contact? How do volunteers know which request is most urgent? How does anyone know whether help actually arrived?

When relief efforts depend on scattered messages and informal coordination, requests can be overlooked, supplies can be distributed inefficiently and multiple volunteers can respond to the same need.

Last Warm Mile brings reporting, prioritisation, volunteer coordination and delivery confirmation into a single platform.

We chose **Varanasi** as our pilot city to focus on a community we are familiar with and design around its local landmarks and relief needs.

## How it works

```mermaid
flowchart LR
    A["Report a need"] --> B["Assess urgency"]
    B --> C["Claim request"]
    C --> D["Collect supplies"]
    D --> E["Confirm delivery"]

    style A fill:#fff3e6,stroke:#c84b12,color:#71310f
    style B fill:#fff3e6,stroke:#c84b12,color:#71310f
    style C fill:#e5f3ed,stroke:#17634f,color:#123c35
    style D fill:#e5f3ed,stroke:#17634f,color:#123c35
    style E fill:#123c35,stroke:#123c35,color:#ffffff
```

> *“Assi Ghat par do logon ko kambal chahiye.”*
>
> Two people at Assi Ghat need blankets.

A passerby submits this report without creating an account. The system extracts the requirement, identifies the location, considers local weather conditions and calculates an urgency score.

A verified volunteer discovers the request, claims it, collects supplies and confirms delivery. Coordinators oversee the process and intervene when requests remain unattended.

## Product overview

![Volunteer dashboard showing ranked requests, location filters and the Varanasi map](docs/images/volunteer-queue.png)

*Volunteer dashboard with simulated requests. Map tiles were unavailable in this local capture.*

| Citizen reporting | Coordinator dashboard |
|---|---|
| ![Citizen reporting interface](docs/images/report-phone.png) | ![Coordinator dashboard](docs/images/coordinator.png) |

### For citizens

- Report a need without registration.
- Type in Hindi, English or Hinglish.
- Record a voice report in Hindi or English using Amazon Transcribe.
- Review and correct the transcript before submitting.
- Share a location, select a map pin or describe a nearby landmark.

### For volunteers

- Discover requests through an interactive map and ranked list.
- Filter requests across Varanasi or within 5 km and 10 km.
- Understand the factors behind each priority score.
- Claim requests, access directions and record supply collection.
- Confirm deliveries or release assignments when unable to complete them.

### For coordinators

- Verify volunteers and manage access.
- Identify urgent requests that remain unclaimed.
- Monitor delayed deliveries and release stalled assignments.
- Review duplicate, invalid and out-of-area reports.
- Manage collection points and identify inventory shortages.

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

Volunteers can expand **Why this priority?** to inspect the calculation for each request.

The scoring weights are initial pilot heuristics and can be refined through feedback from relief organisations.

[View scoring implementation](backend/src/domain/scoring.ts)

### 2. Duplicate report detection

Multiple people may report the same group requiring assistance.

The system checks for an existing open request with the same type of need within **150 metres** and a **two-hour window**.

Matching reports are merged into the existing request. Exact repeats are recognised without increasing the priority again.

[View request processing implementation](backend/src/services/requestService.ts)

### 3. Concurrency-safe request claiming

Two volunteers may attempt to claim the same request at nearly the same time.

The backend uses a DynamoDB transaction with conditional writes to ensure that a request has only one active owner.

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

[View DynamoDB implementation](backend/src/repositories/dynamoRequestRepository.ts)

### 4. Inventory consistency

Coordinators manage supplies across collection points. The platform compares available stock with estimated demand and highlights shortages.

Conditional updates prevent a coordinator from accidentally overwriting a newer inventory count.

[View inventory implementation](backend/src/repositories/stockRepository.ts)

### 5. Operational monitoring

The coordinator dashboard identifies requests that require intervention.

- Critical requests remaining unclaimed for 30 minutes or more.
- Claimed requests remaining incomplete for two hours or more.
- Supply shortages across collection points.

Coordinators can investigate these cases and release stalled claims so that another volunteer can respond.

---

## System architecture

Last Warm Mile uses a serverless AWS architecture with a React frontend, TypeScript backend and infrastructure defined through AWS SAM.

```mermaid
flowchart TB

    subgraph USERS["Users"]
        direction LR
        Citizen["Citizen"]
        Volunteer["Volunteer"]
        Coordinator["Coordinator"]
    end

    subgraph WEB["Application and authentication"]
        App["React + Vite<br/>AWS Amplify Hosting"]
        Auth["Amazon Cognito<br/>Authentication and user groups"]
    end

    subgraph API["Backend services"]
        Gateway["Amazon API Gateway<br/>HTTP API"]
        Lambda["AWS Lambda<br/>TypeScript business logic"]
    end

    subgraph DATA["Storage"]
        DB[("Amazon DynamoDB<br/>Requests, claims, volunteers and stock")]
        S3[("Amazon S3<br/>Private voice recordings")]
    end

    subgraph SERVICES["Processing and external services"]
        Speech["Amazon Transcribe<br/>Speech to text"]
        Weather["Open-Meteo<br/>Local temperature"]
        Geo["Nominatim<br/>Landmark geocoding"]
    end

    Citizen --> App
    Volunteer --> App
    Coordinator --> App

    App -->|Sign in| Auth
    Auth -->|Identity tokens| App

    App -->|HTTP requests| Gateway
    Gateway -->|Invoke| Lambda

    Lambda <-->|Read and write| DB
    App -->|Presigned upload| S3
    Lambda -->|Start transcription| Speech
    Speech -->|Read audio| S3
    Lambda --> Weather
    Lambda --> Geo

    classDef users fill:#f5f5f5,stroke:#687078,color:#222222
    classDef frontend fill:#e5f3ed,stroke:#17634f,color:#123c35
    classDef backend fill:#fff0db,stroke:#c66c16,color:#743d0b
    classDef storage fill:#e5efff,stroke:#3267b0,color:#173e78
    classDef service fill:#f1e9ff,stroke:#8053b8,color:#41246c

    class Citizen,Volunteer,Coordinator users
    class App,Auth frontend
    class Gateway,Lambda backend
    class DB,S3 storage
    class Speech,Weather,Geo service
```

### AWS services

| Service | Responsibility |
|---|---|
| AWS Amplify | Frontend hosting and deployment |
| Amazon API Gateway | HTTP API routing and request handling |
| AWS Lambda | Report processing, prioritisation and business logic |
| Amazon DynamoDB | Persistent storage and transactional request claiming |
| Amazon Cognito | Authentication and role-based access |
| Amazon S3 | Private temporary voice recording storage |
| Amazon Transcribe | Hindi and English speech transcription |
| AWS SAM | Infrastructure as code and deployment |

The repository also includes optional integrations for Amazon Bedrock extraction and scheduled notifications through EventBridge Scheduler and Amazon SNS. These integrations are inactive in the current deployment.

[Detailed architecture](docs/architecture.md) · [AWS SAM template](infra/template.yaml) · [Design decisions](docs/DECISIONS.md)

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
- Voice recordings are stored privately and deleted after transcription.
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

The recorded local validation results include:

| Check | Result |
|---|---|
| Backend unit tests | 128 passed |
| Frontend unit tests | 27 passed |
| Type checking | Passed |
| Production build | Passed |
| Volunteer claim conflict handling | Passed locally |
| DynamoDB Local integration tests | 15 skipped |

Browser tests cover reporting, request claiming, delivery confirmation, coordinator workflows, inventory conflicts and authentication flows.

The local claim test verifies that a second volunteer receives an HTTP 409 response after another volunteer has claimed the request. Concurrent claiming against live DynamoDB remains unverified.

[Testing report](docs/TESTING.md) · [Browser test scripts](scripts/e2e)

---

## Current deployment and limitations

The application is deployed on AWS and currently focuses on the Varanasi pilot.

- **Report extraction** — The deployed application uses rule-based extraction. Amazon Bedrock integration is implemented but unavailable on the current AWS account.
- **Voice reporting** — Hindi and English transcription is operational through Amazon Transcribe.
- **Coordinator notifications** — Dashboard warnings are available. Automated email notifications are currently inactive.
- **Geographic coverage** — The Varanasi boundary is applied in the frontend to the ranked requests returned by the API, currently limited to 50 per list.
- **Demonstration data** — Simulated requests demonstrate application behaviour and do not represent measured real-world impact.

## Documentation

| Document | Description |
|---|---|
| [System architecture](docs/architecture.md) | Architecture, data flow and service interactions |
| [Engineering decisions](docs/DECISIONS.md) | Design choices and technical trade-offs |
| [Testing](docs/TESTING.md) | Validation results and testing limitations |
| [Demo walkthrough](docs/DEMO.md) | End-to-end application demonstration |
| [Project reference](docs/PROJECT_CONTEXT.md) | API routes, data models and configuration |
| [Access management](docs/TEAM_ACCESS.md) | Volunteer verification and coordinator access |

---

## Team

Built for **AWS Winter Hacks 2026** by students from the Indian Institute of Technology (BHU), Varanasi.

| Member | Area of responsibility |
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
