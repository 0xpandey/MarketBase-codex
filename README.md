# MarketPulse

**An AI-powered B2B Sales & Marketing Intelligence Platform for a jewellery ERP business.**

MarketPulse is an independently designed educational engineering project for a jewellery ERP vendor selling to manufacturers, wholesalers, and retailers. It brings sales and marketing workflows into one employee workspace so teams can organize prospective companies, understand engagement, prioritize follow-up, and coordinate campaigns.

> **Project status:** The repository contains a React/Vite employee app, an Express API, and a separate ERP website. Task 11 adds Tasks, persistent reminders/notifications, role-authorized dashboards and reports, and application-level production operations. Run the verification commands below before treating this snapshot as verified. Public event/enquiry collection is disabled in production by default and requires an explicit operator setting after safeguards are verified.

MarketPulse is inspired by account-based marketing (ABM) and go-to-market (GTM) concepts. It is not a Demandbase clone or commercial replacement.

## The problem it addresses

Sales and marketing teams often track prospective companies, contacts, website engagement, follow-up, and campaign activity in separate places. That makes it harder to tell which companies are showing interest, who owns the next action, and whether campaign engagement is resulting in sales conversations.

MarketPulse is designed to connect those signals: website events contribute to a transparent buying-intent score; teams can review company and contact context, manage leads through a sales pipeline, coordinate follow-up tasks, and relate campaign engagement to enquiries and leads. Role-specific dashboards are intended to help sales and marketing staff focus on the information relevant to their work. Optional AI assistance may summarize or analyze authorized CRM information, but core CRM workflows must work without AI or external integrations.

## Architecture roadmap

The broader architecture roadmap includes the following capabilities; implementation status varies by milestone:

- Company and contact records, assignment, duplicate review, archival, and history.
- Lead ownership and pipeline stages with company/contact consistency rules.
- Anonymous and known website visitor activity, with duplicate event prevention.
- Backend-calculated buying intent from eligible website activities.
- Campaign targeting, manual company selection, engagement tracking, and manual attribution.
- Basic task assignment, due dates, priorities, and completion; persistent notifications and realtime delivery.
- Role-specific sales and marketing dashboards, analytics, search, filters, and pagination.
- Optional local AI assistance and optional ERP/webhook integrations.

## Buying Intent Engine

The approved scoring model turns selected website activity into an explainable engagement signal. It is a deterministic scoring rule, not an AI prediction model. The backend is authoritative, the score is capped at 100, and repeat-visit points apply once per distinct visitor session. Manual sales activities do not increase buying intent.

| Eligible website activity | Points |
|---|---:|
| Homepage visit | +5 |
| Product page visit | +10 |
| Pricing page visit | +20 |
| Brochure download | +15 |
| Contact form submission | +30 |
| Repeat visit | +10 |

| Classification | Score |
|---|---:|
| Low | 0–39 |
| Medium | 40–69 |
| High | 70–100 |

## User roles

The workspace is designed for four employee roles:

- **Admin:** employee and role administration, organization-wide access, and system/security administration.
- **Sales Manager:** sales operations, assignment, team oversight, and team tasks.
- **Sales Representative:** assigned companies and leads, activity recording, and personal follow-up.
- **Marketing Manager:** campaigns, target audiences, campaign analytics, and relevant company/contact information.

These are high-level responsibilities. Backend authorization must enforce both role permissions and record-level access. See the [authorization model](ARCHITECTURE.md#9-roles-and-authorization-model) for detailed rules.

## Architecture overview

MarketPulse is designed as a **single-business, single-workspace Modular Monolith**. Business capabilities have explicit ownership and communicate through documented interfaces and events. This keeps rules and data access organized while retaining one application and avoiding the operational overhead of microservices. It does not provide SaaS or multi-tenant behavior.

```mermaid
flowchart LR
  Browser[Employee browser]
  Web[React + Vite client]
  API[Express REST API<br/>/api/v1]
  Modules[Business modules]
  DB[(Local MongoDB Community)]
  Jobs[Persistent background jobs]
  Realtime[Socket.IO]
  AI[Optional local Ollama]
  Browser --> Web --> API --> Modules
  Modules --> DB
  Modules --> Jobs
  Modules --> Realtime --> Browser
  Modules -. optional .-> AI
```

The approved stack is JavaScript throughout:

| Layer | Technology |
|---|---|
| Frontend | React, Vite, Tailwind CSS, React Router, Axios, TanStack Query |
| Backend | Node.js, Express.js, REST API under `/api/v1` |
| Data | MongoDB Community Edition, Mongoose |
| Authentication | JWT access/refresh tokens, bcrypt |
| Realtime | Socket.IO |
| API documentation | OpenAPI 3.0 / Swagger |
| Testing tools | Vitest, Supertest, React Testing Library, Playwright |
| Optional AI | Local Ollama behind a provider-independent gateway |

These are approved architecture choices; the current checkout implements a subset. No paid provider, cloud platform, Docker, or external API is required for local development.

## Data model overview

The nine approved primary collections are **Users, Companies, Contacts, Leads, Activities, Campaigns, CampaignAccounts, Tasks, and Notifications**. Supporting collections may be added as detailed in the architecture; their final inventory and schemas remain open.

Approved relationships include:

- A company has multiple contacts and leads and one assigned Sales Representative.
- Every lead belongs to one company and has one primary contact; that contact must belong to the same company. A contact may be associated with multiple leads.
- Campaigns and companies are many-to-many through CampaignAccounts, with one campaign/company association and independent engagement status per campaign.
- Activities may reference a company, contact, and/or lead. Website and manual activity share the Activities collection; only eligible website activity contributes to intent.
- Tasks may reference business records; notifications belong to their recipient user.

The diagram is conceptual and shows only approved relationships; it is not a final schema.

```mermaid
erDiagram
  USERS ||--o{ COMPANIES : assigned_rep
  COMPANIES ||--o{ CONTACTS : contains
  COMPANIES ||--o{ LEADS : owns
  CONTACTS ||--o{ LEADS : linked_to
  CAMPAIGNS ||--o{ CAMPAIGN_ACCOUNTS : selects
  COMPANIES ||--o{ CAMPAIGN_ACCOUNTS : targeted_by
```

## Security and engineering practices

The approved design requires backend authorization on every relevant path, including APIs, jobs, exports, sockets, and file access. Other requirements include short-lived access tokens, rotating refresh tokens with reuse detection, revocable sessions, mandatory Admin MFA, optional employee authenticator-app MFA, CSRF protections, secure headers and CSP, rate limiting, validation, encryption at rest for sensitive local database and file data, and append-only audit/history records. Web Locks API is required for automatic cross-tab refresh coordination; credentials must never be broadcast between tabs.

The Modular Monolith uses module-owned persistence, explicit transaction boundaries, optimistic concurrency, idempotent event handling, centralized API error handling, and automated architecture boundary checks. Accessibility targets WCAG 2.1 AA. See [ARCHITECTURE.md](ARCHITECTURE.md) for the complete design and deferred decisions.

## Prerequisites

The local-first target uses Node.js 22 or later and MongoDB Community Edition. Package manifests define the workspace scripts and dependencies. The API reads its configuration from the repository-root `.env` file; configure the approved MFA encryption keyring before starting the API.

## Local setup and running

Install the workspace dependencies with `npm install`, start MongoDB, configure the required API encryption keyring in `.env`, then run `npm run dev` from the repository root. The workspace starts the API, employee CRM, and independent ERP demo site. The demo website uses `http://127.0.0.1:5000/api/v1` by default and runs at `http://127.0.0.1:5174`.

## Testing and verification

Focused API and client tests use Vitest and Supertest/Testing Library. Run `npm test`, `npm run lint`, `npm run format:check`, `npm run architecture:check`, and `npm run build` from the repository root. Report actual command results; a test or build command blocked by the host is not a pass.

## Current status and roadmap

| Status | Scope |
|---|---|
| Documented | Product boundaries, approved architecture, module responsibilities, workflows, and deferred decisions in `ARCHITECTURE.md`; working rules in `AGENTS.md`. |
| Implemented in this checkout | Tasks with assignment, priority and durable reminder records; persistent task notifications and scoped Socket.IO; role-authorized dashboards/reports; consent withdrawal and retention processing; application-level production configuration and operations guide. Verification is reported per run; this row does not claim an actual deployment. |
| P0 — core release | Authentication and four-role authorization; CRM, website tracking and intent, lead and campaign workflows; Tasks and notifications; role-specific dashboards and core analytics; search, filters, pagination; local-first security, testing, documentation, and demo. P0 must be complete before P1 begins. |
| P1 — advanced capabilities | Advanced task features, imports/exports and data operations, dashboard customization, advanced integrations, AI capabilities, advanced reporting, and productivity features. |
| P2 — future considerations | Cloud deployment/infrastructure, possible future SaaS conversion, external paid AI providers, email/calendar, and additional integrations. |

Campaign formulas remain limited to current campaign/member status counts; revenue, conversion, attribution, and snapshots are not implemented. Website activity (180 days), demo enquiry (365 days), visitor identity (90 days), and initial non-PII deletion-audit (365 days) retention targets are documented in ADR-011. Application-level production configuration is documented in [Operations](docs/OPERATIONS.md); deployment and infrastructure verification remain out of scope.

## Documentation

- [Architecture](ARCHITECTURE.md) — approved architecture, workflows, security requirements, priorities, and open decisions.
- [Agent instructions](AGENTS.md) — repository working and verification rules.
- [Operations](docs/OPERATIONS.md) — production configuration, startup, indexes, health, retention, and basic backup/restore.

## Future considerations

The architecture leaves room to evaluate additional integrations, external paid AI providers, production infrastructure, and possible SaaS conversion in separately approved phases. These are not current capabilities or commitments. The current target remains one local-first business workspace and one Modular Monolith.

## Educational project disclaimer

MarketPulse is an educational engineering project and an independent design inspired by ABM/GTM concepts. It is not affiliated with, endorsed by, or a replacement for Demandbase. The local application is not approved for production deployment.
