# MarketPulse

**An AI-powered B2B Sales & Marketing Intelligence Platform for a jewellery ERP business.**

MarketPulse is an independently designed educational engineering project for a jewellery ERP vendor selling to manufacturers, wholesalers, and retailers. It brings sales and marketing workflows into one employee workspace so teams can organize prospective companies, understand engagement, prioritize follow-up, and coordinate campaigns.

> **Project status:** Architecture and project guidance are documented. The inspected repository does not yet contain application code or runnable setup/test scripts. The capabilities described below are planned, not implemented or verified.

MarketPulse is inspired by account-based marketing (ABM) and go-to-market (GTM) concepts. It is not a Demandbase clone or commercial replacement.

## The problem it addresses

Sales and marketing teams often track prospective companies, contacts, website engagement, follow-up, and campaign activity in separate places. That makes it harder to tell which companies are showing interest, who owns the next action, and whether campaign engagement is resulting in sales conversations.

MarketPulse is designed to connect those signals: website events contribute to a transparent buying-intent score; teams can review company and contact context, manage leads through a sales pipeline, coordinate follow-up tasks, and relate campaign engagement to enquiries and leads. Role-specific dashboards are intended to help sales and marketing staff focus on the information relevant to their work. Optional AI assistance may summarize or analyze authorized CRM information, but core CRM workflows must work without AI or external integrations.

## Planned capabilities

The following are architectural goals, not claims about the current checkout:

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

These are approved architecture choices; their implementation is not present in the inspected repository. No paid provider, cloud platform, Docker, or external API is required by the architecture.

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

The approved local-first target uses Node.js and MongoDB Community Edition. Exact supported versions are not yet specified. Because this checkout has no package manifests or application code, no prerequisites have been validated against a runnable implementation.

## Local setup and running

**Setup is not currently available from this repository.** No `package.json`, application source, database initialization/seed script, or setup instructions were found. Therefore, there are no verified installation, database startup, or application run commands to provide. Environment variable names, ports, and credentials are also undocumented; no `.env.example` was found. Do not infer these values.

When implementation files and scripts are added, this section should document only the commands and configuration verified from those files.

## Testing and verification

Vitest, Supertest, React Testing Library, and Playwright are the approved testing tools. The current repository contains no package scripts, application code, or test files, so no project test command is available and no application tests have been run. This README does not claim that tests pass.

## Current status and roadmap

| Status | Scope |
|---|---|
| Documented | Product boundaries, approved architecture, module responsibilities, workflows, and deferred decisions in `ARCHITECTURE.md`; working rules in `AGENTS.md`. |
| Implemented and verified | No application capabilities were found in the inspected checkout. |
| P0 — core release | Authentication and four-role authorization; company/contact, website tracking and intent, lead and core campaign workflows; basic tasks and persistent notifications; role-specific dashboards and core analytics; search, filters, pagination; local-first security, testing, documentation, and demo. P0 must be complete before P1 begins. |
| P1 — advanced capabilities | Advanced task features, imports/exports and data operations, dashboard customization, advanced integrations, AI capabilities, advanced reporting, and productivity features. |
| P2 — future considerations | Production infrastructure, possible future SaaS conversion, external paid AI providers, email/calendar, and additional integrations. |

Campaign metric formulas, pagination strategy, retention durations, detailed API contracts, and other decisions remain OPEN or DEFERRED in the architecture. P2 does not mean these capabilities currently exist or that production deployment is approved.

## Documentation

- [Architecture](ARCHITECTURE.md) — approved architecture, workflows, security requirements, priorities, and open decisions.
- [Agent instructions](AGENTS.md) — repository working and verification rules.

## Future considerations

The architecture leaves room to evaluate additional integrations, external paid AI providers, production infrastructure, and possible SaaS conversion in separately approved phases. These are not current capabilities or commitments. The current target remains one local-first business workspace and one Modular Monolith.

## Educational project disclaimer

MarketPulse is an educational engineering project and an independent design inspired by ABM/GTM concepts. It is not affiliated with, endorsed by, or a replacement for Demandbase. This repository does not currently provide a runnable application or production-ready service.
