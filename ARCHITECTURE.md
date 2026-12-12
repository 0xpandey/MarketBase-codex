# MarketPulse Architecture

## 1. Document purpose and status

This document defines the approved target architecture for MarketPulse and records decisions needed to guide implementation. It is a design specification, not evidence that any capability has been implemented. The repository inspected for this document contains no application source or existing architecture document; implementation structure and current runtime behavior therefore remain unverified.

**Status:** Approved architecture baseline, with explicitly deferred details in Sections 23–24. Changes to approved decisions require an architecture decision record (ADR) and review before implementation.

## 2. Product overview

MarketPulse is an AI-powered B2B Sales & Marketing Intelligence Platform for one jewellery ERP vendor selling to jewellery manufacturers, wholesalers, and retailers. It brings together company and contact records, lead and opportunity workflows, website engagement, buying intent, campaigns, tasks, and reporting in one employee workspace. It is inspired by Demandbase ABM/GTM concepts; it is not a commercial Demandbase replacement.

The product is a single-business, single-workspace application. AI and external integrations can add assistance, but core CRM and sales workflows must remain usable without either.

## 3. Product boundaries and non-goals

### In scope

- Four employee roles: Admin, Sales Manager, Sales Representative, Marketing Manager.
- Company, contact, lead, activity, intent, campaign, task, notification, and analytics workflows.
- Local-first operation with MongoDB Community Edition.
- Optional local Ollama AI runtime and optional external integrations.
- A single deployable Modular Monolith with internal module boundaries.

### Excluded or deferred

- No current SaaS offering, multi-tenancy, or multiple workspaces.
- No public self-registration; Admin provisions employee accounts.
- No mandatory paid database, cloud hosting, or external API.
- No microservices, mandatory Docker, Redis, Elasticsearch, MongoDB Atlas, or paid AI provider.
- Application-level production configuration and operational readiness are included by ADR-011. Actual cloud deployment, paid infrastructure, Kubernetes, high availability, automated disaster recovery infrastructure, and deployment rollback remain outside the approved delivery scope.
- External paid AI providers, email/calendar, and additional integrations are P2 considerations.

These boundaries may be revisited only through the decision process in Section 21; future SaaS readiness does not authorize implementing tenancy now.

## 4. Technology stack

| Area | Approved technology |
|---|---|
| Web client | React, Vite, JavaScript, Tailwind CSS, React Router, Axios, TanStack Query |
| Server | Node.js, Express.js, JavaScript, REST APIs |
| Persistence | Local MongoDB Community Edition, Mongoose |
| Authentication | JWT access/refresh tokens, bcrypt password hashing |
| Realtime | Socket.IO |
| API contract | OpenAPI 3.0 / Swagger |
| Testing | Vitest, Supertest, React Testing Library, Playwright |
| Optional AI | Ollama initially; provider-independent gateway |

JavaScript is used throughout. TypeScript is not part of the approved stack. The exact supported runtime versions and package versions are implementation-time decisions and must be recorded in configuration and release documentation.

## 5. Architecture principles

1. **Explicit business modules:** organize code by business capability rather than technical layer alone.
2. **Ownership:** each module owns its rules and data-access operations.
3. **Controlled collaboration:** modules communicate through documented application interfaces and domain events.
4. **No arbitrary cross-module database access:** consumers request data or behavior through the owning module's interface; read models are explicit and governed.
5. **Dependency direction:** transport and presentation layers depend inward on application/domain capabilities; domain rules do not depend on HTTP, UI, or infrastructure details.
6. **No cycles:** module dependency graph is acyclic and automatically checked.
7. **Restricted shared kernel:** only stable primitives and cross-cutting contracts belong in shared code; business rules remain with their owners.
8. **Explicit transaction boundaries:** use MongoDB transactions for atomic multi-document operations where deployment topology supports them; unsupported topology requirements are an environment prerequisite, not a reason to silently weaken consistency.
9. **Test modules independently:** module rules and interfaces have focused tests, with integration tests for cross-module behavior.
10. **Enforce boundaries:** lint/static architecture checks and code review prevent unauthorized imports and persistence access.
11. **Document modules:** each module states ownership, public interfaces, events, dependencies, and invariants.
12. **Prepare for possible extraction:** stable interfaces and event contracts make later extraction assessable, without introducing distributed-system infrastructure now.

## 6. System context and high-level architecture

The employee browser uses the React client to call the Express REST API. The independent public product website may submit eligible first-party engagement events only after explicit opt-in and public demo enquiries with or without tracking consent. The server authenticates employee requests and authorizes every protected operation, delegates to business modules, persists through module-owned Mongoose repositories, and publishes durable events for asynchronous work. Socket.IO delivers authorized user notifications. Optional local AI and external ERP/webhook endpoints are adapters at the system boundary.

```mermaid
flowchart LR
  Employee[Employee browser]
  Visitor[Website visitor browser]
  Client[React + Vite client]
  API[Express REST API /api/v1]
  Modules[Modular Monolith business modules]
  Mongo[(Local MongoDB Community)]
  Jobs[Persistent job worker]
  Socket[Socket.IO gateway]
  Ollama[Optional local Ollama]
  ERP[Optional ERP / external systems]

  Employee --> Client --> API --> Modules
  Visitor --> API
  Modules --> Mongo
  Modules --> Jobs
  Jobs --> Mongo
  Modules --> Socket --> Employee
  Modules -. optional AI .-> Ollama
  ERP <--> API
```

There is one application deployment boundary, even if the HTTP process and worker are started as separate processes from the same codebase. Process topology is an operational choice; it does not create service ownership boundaries.

## 7. Modular monolith design

The application is deployed as one product with one authoritative database. Modules have private domain logic and persistence adapters, and expose application-level commands/queries and event contracts. HTTP controllers translate transport requests into module calls; they do not contain business rules or reach into repositories. A module may maintain a deliberately defined projection for a use case, but must not treat another module's collection as its own source of truth.

Cross-module synchronous calls are appropriate when the caller needs an immediate decision or result. Domain events are appropriate for side effects and eventually consistent work. Events are versioned, carry stable identifiers, and are persisted with the originating state change through an outbox or equivalent reliable publication mechanism. Event consumers are idempotent. Avoid synchronous call chains that obscure transaction ownership.

## 8. Module responsibilities and dependencies

| Module | Owns | Typical collaboration (not direct collection access) |
|---|---|---|
| Identity and User Management | Employee lifecycle, roles, credentials, sessions, invitation/activation | Authorization context for all modules; emits account/session security events |
| Companies | Company profile, assigned representative, company lifecycle and search | Contacts, leads, campaigns, analytics request company views through interfaces |
| Contacts | Contact profile and company membership | Validates company membership through Companies; lead creation validates same-company invariant |
| Leads | Lead lifecycle, stage, ownership, primary contact, conversion | Uses Companies/Contacts interfaces; emits lead-stage and conversion events |
| Activities and Visitor Tracking | Website and manual activity records, visitor/session/event identity | Requests company/contact/lead association; sends eligible website activity facts to Buying Intent |
| Buying Intent | Approved scoring, normalized score, classification, score history | Consumes eligible activity facts; publishes score-change events |
| Campaigns | Campaign definition, audience criteria/selection, CampaignAccounts workflow and attribution | Reads permitted company/contact views; associates enquiries with leads through Leads interface |
| Tasks | Assignment, status, recurrence, dependencies, templates, comments, mentions, attachments metadata | References records by typed identity; requests notifications and secure file storage |
| Notifications | Persistent notifications, per-user delivery state and preferences | Consumes business/reminder events; delivers via Socket.IO gateway |
| Analytics and Reporting | Authorized aggregates and metric projections | Queries module interfaces/projections; metric definitions remain open where specified |
| Imports and Exports | Import/export jobs, mapping, validation reports and generated artifacts | Uses owning module commands; does not bypass validation or ownership |
| Integrations and Webhooks | API keys, subscriptions, endpoint configuration, delivery history, external ID/field mappings | Calls module interfaces and consumes published events |
| AI Runtime | Provider registry/adapters, routing, prompts, evaluations, usage and request history | Receives minimized authorized context; proposes actions for human approval |
| Audit and Security Events | Append-only security and important business history records | Receives events from identity and business modules; access is tightly restricted |
| Background Jobs | Durable scheduling, execution state, retries, deduplication and failure handling | Invokes module interfaces; does not own business decisions |
| File Storage | Secure local file operations and file metadata/lifecycle | Tasks and other modules request scoped upload/download; authorization remains with caller/owner |

### Dependency direction

```mermaid
flowchart TD
  HTTP[HTTP / Socket.IO adapters] --> App[Module application interfaces]
  App --> Domain[Module domain rules]
  App --> Ports[Module-owned persistence and provider ports]
  MongoAdapter[Mongoose adapters] --> Ports
  JobAdapter[Job and event adapters] --> App
  Shared[Restricted shared kernel: IDs, clock, result/error contracts] -. used by .-> App
  Companies[Companies] -. interface .-> Contacts[Contacts]
  Companies -. interface .-> Leads[Leads]
  Contacts -. interface .-> Leads
  Activities[Activities] -. eligible event .-> Intent[Buying Intent]
  Campaigns -. lead association interface .-> Leads
  Modules[Business modules] -. events .-> Notifications[Notifications]
  Modules -. events .-> Audit[Audit and Security Events]
```

The arrows between named modules represent explicit contracts, not permission to import their repositories or models. The exact allowed dependency matrix is maintained with module documentation and enforced in CI. No circular dependency is allowed.

## 9. Roles and authorization model

Authorization requires both a role permission check and a record-level access check. The backend is authoritative. UI route guards improve usability but are not a security boundary. Every API operation, background job, export, socket subscription, and file access must apply the same authorization policy appropriate to its principal.

| Role | Authorized scope |
|---|---|
| Admin | Complete access; employee and role administration; organization-wide records and analytics; system, security, and integration administration |
| Sales Manager | Sales operations; company/lead assignment; representative and conversion monitoring; team task management. Cannot create employee accounts, change employee roles, or reset employee credentials. |
| Sales Representative | Assigned companies and authorized related records; assigned leads; activity recording; personal follow-up tasks |
| Marketing Manager | Campaigns and target audiences; target company selection; campaign analytics; relevant company/contact read access; no sales lead management |

Record rules include: each company has one assigned Sales Representative; reassigning a company does not automatically reassign existing leads; new leads inherit the company's current representative by default; contacts inherit access from their company. Explicit lead reassignment is a separate authorized operation. Denials must not leak inaccessible record details. Background jobs execute with an explicit service identity and constrained permissions, not an implicit Admin user.

## 10. Core business workflows

### 10.1 Company and contact management

Company status is Prospect, Customer, or Inactive; size is Small, Medium, or Large. Company duplicate detection checks normalized website/domain first, then normalized company name as fallback. Contacts are duplicate checked by normalized email. Matches are surfaced for user review rather than silently overwriting records.

Authorized users create or update a company through Companies, which validates and records ownership and lifecycle changes. Each company has one assigned Sales Representative. Reassignment records previous owner, new owner, actor, timestamp, and reason; it changes company ownership only, and existing leads keep their assignments. New leads inherit the company's current owner by default. Contacts inherit access from their company. Moving a contact between companies requires authorization, relationship consistency validation, and history recording with actor, timestamp, and reason.

Company and contact records can be archived and reactivated. Permanent deletion is prevented while dependencies exist. Manual company/contact merge is an advanced P1 data operation requiring a preview, explicit conflict resolution, a transaction, audit, and preservation of history and references. Search applies authorization before returning results. Search, filters, and pagination are core P0 capabilities; pagination strategy remains deferred. Important changes produce audit history.

### 10.2 Activities and website tracking

One Activities collection stores Website events and Manual sales activities. Sources are `Manual` and `Website`; only eligible Website events affect buying intent, and Manual activities never contribute. Task 10 implements explicit opt-in, first-party browser identifiers with a 90-day visitor lifetime and a 30-minute inactivity session, duplicate prevention, server-derived repeat-visit signals, and a public event endpoint. Accept and reject are equally available; withdrawal removes stored identifiers. No fingerprinting, IP identity, third-party tracking, or retroactive tracking is permitted. Demo requests remain functional without consent. Contact-form intent is recorded only after an enquiry is accepted and tracking consent is present. Website activities target 180-day retention; automated deletion is not implemented, so production collection remains blocked pending privacy and deletion controls. A later manager-reviewed association can link eligible anonymous events after verification; candidate matches alone are not proof and never create or merge CRM records.

Manual activity types are Call, Meeting, Email, Note, and Task. Statuses are Pending, Completed, and Cancelled. A Manual activity belongs to one Company and may reference one Contact and one Lead; every reference must belong to the same Company. Manual activities require one responsible active Sales Representative. Admin and Sales Manager have workspace-wide sales activity access. A Sales Representative may read activities within currently authorized record scope and may mutate only their own activities within that scope; new activities by a representative are self-assigned. Marketing Managers have no Manual sales activity access. Calls, Meetings, Emails, and Notes may be logged as completed historical activities. Tasks start Pending and require a due date. Only Pending Manual activities may be edited, completed, or cancelled; Completed and Cancelled are terminal. Completion/cancellation stores UTC time and actor, and lifecycle changes append immutable history. Overdue is derived from Pending status and due date. Revision-based optimistic concurrency is required. Ownership cannot be changed silently; permanent deletion is not allowed. New activities are rejected for archived or inaccessible associated records, while existing history is preserved. Website events are visible only through the restricted Marketing feed; visitor/session identifiers are not returned there.

### 10.3 Buying intent engine

The backend is authoritative. The scoring table is exactly:

| Eligible website activity | Points |
|---|---:|
| Homepage | +5 |
| Product page | +10 |
| Pricing page | +20 |
| Brochure download | +15 |
| Contact form | +30 |
| Repeat visit | +10 |

Repeat-visit points apply once per distinct visitor session, not once per page refresh. Manual activities do not contribute. The normalized score is capped at 100. Classification is Low for 0–39, Medium for 40–69, and High for 70–100. The authoritative activity facts and scoring version must make recalculation explainable; exact score-history representation is an implementation detail. Duplicate event handling must prevent repeat scoring.

### 10.4 Leads

Lead stages are New, Contacted, Qualified, Proposal, Negotiation, Converted, and Lost. A lead supports an estimated value and an expected close date. Every lead belongs to exactly one company and has exactly one primary contact; a contact may be linked to multiple leads, but the primary contact must belong to the lead's company. Lead creation validates these invariants and defaults the assignee from the company's current representative. Duplicate leads are flagged for human review and are never automatically merged. Assignment and stage transitions are authorized and auditable. Conversion and loss outcomes must be explicit; detailed conversion side effects and required fields remain OPEN until specified.

### 10.5 Campaigns

The lifecycle is Draft → Active → Completed. A Marketing Manager defines targeting criteria (industry, location, minimum intent, and company size), previews matching companies, then manually selects target companies before activation. Membership does not disappear automatically when attributes or intent change. A company that stops matching is flagged for review; the Marketing Manager decides whether to retain or remove it. Removal preserves campaign history and analytics. CampaignAccounts is a unique campaignId + companyId association; each company has independent engagement status per campaign: Not Started, Engaged, Responded, Converted, or Disqualified. Status changes are backend validated and recorded. Only Admin may reopen a completed campaign, with a recorded reason. Attribution is manual; automatic website campaign attribution is excluded. Campaign metric formulas remain OPEN.

### 10.6 Tasks and notifications

Task status is To Do, In Progress, Completed, or Cancelled; overdue is derived from due date and is not a separate status. P0 covers basic task creation, assignment, due dates, priority, and completion. ADR-011 sets Task priority to Low, Medium, or High, with Medium as the default; priority is an ordered label and does not imply an SLA or automatic escalation. Admin can manage all tasks. Sales Managers can manage team tasks and assign/reassign them. Sales Representatives manage personal tasks but cannot assign tasks to other employees. Marketing Managers manage personal tasks only. Referenced company, lead, or campaign records must exist and be accessible; company/lead references must be consistent. P1 adds dependencies (with cycle prevention), daily/weekly/monthly recurrence, templates, comments, mentions, and attachments. Files use secure local storage with scoped authorization. Notifications are persistent. The backend schedules one reminder 24 hours before due time and one when a task first becomes overdue; changing due date recalculates reminders, and completing or cancelling a task cancels pending reminders. No repeated daily overdue reminders. Scheduling must survive restarts. Exact archival/deletion policy and recurrence edge cases are deferred.

### 10.7 Demo enquiries and public product website

The public React/Vite website serves jewellery retailers and store owners first, with manufacturers and wholesalers secondary. It presents only approved capabilities: inventory and stock management, sales and billing, product catalogues, customer management, and business reporting. Multi-store capability may be claimed only after it is verified in a product demonstration. Do not invent screens, pricing, testimonials, customer statistics, outcomes, or response times. The primary call to action is “Request a Demo”; the secondary action is “Explore Features.”

The public enquiry accepts name, business email, company name, optional phone, and optional message. It uses strict validation, a rate limit, idempotent submission ID, encrypted payload storage, and append-only review/association history. Successful acceptance is not a CRM Lead: it creates no Company, Contact, Lead, owner assignment, appointment, or promised response deadline. Admin and Sales Manager may review and associate after verification; Representatives may read only an associated enquiry within authorized Company scope; Marketing Managers receive aggregate enquiry counts only. Enquiry retention target is 365 days; automated deletion is not implemented and production collection is blocked pending privacy/deletion controls.

### 10.8 Imports and exports (P1)

Advanced data operations are P1. Company/contact CSV imports support column mapping, validation, duplicate detection, preview before confirmation, partial success, per-row error reports for skipped invalid rows, retry, and idempotency. Existing records are never silently overwritten. Exports cover Companies, Contacts, Leads, and Campaign reports in applicable PDF, CSV, and Excel formats, and enforce record-level authorization. CSV output is protected against formula injection. Large operations run as background jobs. Central import/export history records actor, time, status, successful, skipped, and failed records. Admin can view organization-wide operations; other roles see only their authorized operations.

## 11. Data architecture and relationships

MongoDB uses ObjectIds and reference-first relationships. Collections are owned by modules; each collection has an explicit owner and access path. The nine primary collections are Users, Companies, Contacts, Leads, Activities, Campaigns, CampaignAccounts, Tasks, and Notifications. Supporting collections may include sessions, audit/security history, jobs/outbox, integrations, webhook deliveries, import/export history, file metadata, task collaboration, and AI observability; the final inventory is OPEN.

```mermaid
erDiagram
  USERS ||--o{ COMPANIES : assigned_rep
  COMPANIES ||--o{ CONTACTS : contains
  COMPANIES ||--o{ LEADS : owns
  CONTACTS ||--o{ LEADS : linked_to
  USERS ||--o{ LEADS : assigned_to
  COMPANIES ||--o{ CAMPAIGN_ACCOUNTS : targeted_by
  CAMPAIGNS ||--o{ CAMPAIGN_ACCOUNTS : selects
  COMPANIES ||--o{ ACTIVITIES : contextualizes
  CONTACTS o|--o{ ACTIVITIES : contextualizes
  LEADS o|--o{ ACTIVITIES : contextualizes
  USERS ||--o{ ACTIVITIES : responsible_for
  USERS ||--o{ TASKS : assigned_to
  USERS ||--o{ NOTIFICATIONS : receives
```

The diagram shows conceptual references only; optional relationships are marked where known. Detailed fields, indexes, cardinalities beyond the approved rules, and validation schemas are not specified here.

### Data standards

- Use MongoDB ObjectIds for internal entity identifiers and explicit external IDs for integrations.
- Store canonical timestamps in UTC; display in the employee's configured timezone. The timezone preference location is OPEN.
- Validate at transport boundaries and again at domain/persistence boundaries for invariants; database constraints/indexes reinforce critical uniqueness and idempotency.
- Apply selective archival and soft deletion where history or references require it; do not use soft deletion as a substitute for a retention policy.
- Treat audit and important history records as append-only and restrict mutation/deletion.
- Record ownership, company changes, merges, and other important history with actor, timestamp, and reason where specified by the workflow.
- Calculate derived values from authoritative facts where practical; label and rebuild projections safely.
- Use versioned, reproducible migrations for persisted data changes; MongoDB migrations are explicit and reviewed.
- Provide reproducible isolated demo data without mixing it into real user data.
- Represent money with precision-safe integer minor units or decimal representation; exact currency and field policies are OPEN.
- Use optimistic concurrency protection (version/conditional update) for simultaneous edits. Use MongoDB transactions for operations that require atomic multi-document state changes, with deployment topology documented as a prerequisite.
- Pagination uses bounded page-number `page`/`limit` parameters, deterministic sorting, and authorization before totals as approved in ADR-011.

## 12. API architecture

The REST API is versioned under `/api/v1`. Controllers authenticate, validate, authorize, invoke module interfaces, and map results to transport responses. OpenAPI 3.0 is the contract source for documented endpoints. Global search spans Companies, Contacts, Leads, Tasks, and Campaigns; backend authorization is applied to every result. Advanced filters are supported per business area. Search is debounced and may provide useful suggestions. Basic search/filter and pagination are P0; advanced search productivity (recent searches/records, keyboard navigation, shortcuts, and Ctrl+K Command Palette) is P1. Employee search history is private and can be cleared. Saved filters/views remain DEFERRED. Detailed API contracts, error codes, pagination shape, and compatibility policy remain OPEN.

Responses use a consistent envelope: successful calls return the requested data and applicable metadata; errors return a stable machine-readable code, safe message, and correlation identifier. Exact envelope fields are to be settled with the API contract. Validation errors identify fields without exposing secrets or internal stack traces. Central middleware handles errors and request correlation.

Security controls include authentication, role plus record authorization, input validation, bounded request sizes, rate limits on sensitive endpoints, secure headers, origin/CSRF protections appropriate to token transport, and audit of sensitive administrative operations. Mutating operations that may be retried or cause external side effects use idempotency keys or durable deduplication. Caching is selective, authorization-aware, and limited to data whose freshness rules are explicit. No shared cache service is required.

## 13. Frontend architecture

The React client is feature-based: feature areas align with business capabilities, while shared application shell, design system, and low-level utilities remain separate. The shell hosts navigation and role-aware route presentation. Route protection is centralized for navigation and usability; backend authorization remains decisive.

TanStack Query owns server-state fetching, cache invalidation, and mutation lifecycle. Ephemeral presentation state (open panels, drafts, local filters) stays in component or dedicated UI state and is not duplicated as a second server cache. Axios centralizes API configuration, correlation headers, and token refresh behavior. Reusable forms and data tables provide consistent validation, loading, empty, error, and permission states.

Tailwind design tokens and reusable components define visual consistency. Error boundaries isolate render failures. Realtime updates reconcile or invalidate relevant query data rather than creating a competing source of truth. Dashboards initially load data from the backend, poll every 60 seconds, accept Socket.IO updates, and offer manual refresh. Show last-updated time plus stale-data and error states; pause or reduce polling for inactive tabs and reconnect/synchronize after recovery. MongoDB-backed server data is the source of truth. Supported date filters are Today, Last 7 days, Last 30 days, This month, Last month, This quarter, and a custom range. Where meaningful, dashboards compare the current period with the previous period and show absolute change, percentage change, and trend direction; unavailable baselines must not be fabricated. Revenue and pipeline metrics must remain clearly distinguished. P0 includes role-specific dashboards, core sales/marketing analytics, buying intent overview, and campaign performance/core metrics. Dashboard alerts cover high-intent companies, leads stuck in a stage, overdue tasks, campaign engagement below a configured threshold, and sales pipeline below a configured target. Alerts are role-aware, persistent, deduplicated while unresolved, and configurable where supported; numerical thresholds are not prescribed here. P1 includes widget rearrangement, show/hide, personalized layouts, and advanced reporting customization. Performance uses route-level code splitting and measured query sizes; bounded page/limit pagination is approved in ADR-011. Component and interaction behavior is covered by React Testing Library and browser workflows by Playwright. Frontend security includes output escaping, safe URL handling, no secret storage in browser bundles, and careful rendering of user-provided content.

## 14. Authentication and security

Passwords are hashed with bcrypt; plaintext passwords are never stored or logged. Admin creates employee accounts through invitation/activation flows; public self-registration is unavailable. Admin MFA is mandatory. Employee authenticator-app MFA is optional. Password reset uses short-lived, single-use proof and invalidates affected sessions according to the finalized policy.

Access tokens are short-lived. Refresh tokens rotate, are tied to revocable server-side session records, and are protected against replay. Refresh-token reuse detection revokes the affected token family/session and emits a security event. Multiple-device sessions are supported. In browser tabs, Web Locks API is REQUIRED for automatic refresh coordination. Detect support before attempting automatic refresh; if unavailable, fail safely and require a fresh authentication path rather than silently using another coordination mechanism. BroadcastChannel may send non-sensitive coordination notices only; never broadcast access tokens, refresh tokens, or credentials. Session expiry and inactivity policy, access-token lifetime, refresh-token lifetime, and password reset expiry are OPEN decisions. Account deactivation must prevent new authentication and revoke active sessions; safeguards must prevent accidental lockout of the last viable Admin.

Login abuse protection includes throttling and security-event recording. MFA recovery is controlled and auditable; exact recovery process is OPEN. Use TLS at network boundaries where deployed, secure headers, a restrictive Content Security Policy, input/output validation, CSRF protections matched to cookie/token transport, and least-privilege secrets handling. Encryption at rest is REQUIRED for sensitive data, including local MongoDB data and stored files; the implementation method is an implementation decision. Do not log credentials, tokens, or unnecessary personal data. Define privacy notices, consent, access, retention, and deletion behavior before collecting production visitor data. Audit sensitive access and changes with actor, time, operation, target, and outcome, while avoiding secrets in audit payloads. File uploads require type/size limits, generated storage names, path traversal defense, authorization checks, and safe download headers.

## 15. Background processing and events

Persistent jobs cover reminders, event delivery, imports/exports, integration synchronization, and other work that must survive restarts. The job subsystem stores durable state in MongoDB or an approved local persistence mechanism; Redis is not required. Jobs have stable IDs/deduplication keys, bounded retries with backoff, execution limits, observable terminal failure, and safe replay/redrive controls. Business modules retain ownership of the operation; the job runner only schedules and invokes module interfaces.

For state changes that must publish events reliably, write the business change and outbox record atomically where possible, then publish asynchronously and mark delivery. Consumers record idempotency/deduplication state before applying side effects. Event contracts are versioned. Retries are bounded; poison events move to an inspectable failed state and require controlled replay. Cross-module operations explicitly state whether they are one local transaction or a sequence of idempotent steps; there is no implicit distributed transaction.

## 16. Real-time notifications

Approved triggers are: new lead assigned → assigned Sales Representative; new task assigned → assigned employee; task approaching deadline → assigned employee; task first overdue → assigned employee; lead reassigned → new representative; company reassigned → new representative; campaign enquiry recorded → campaign creator/relevant Marketing Manager; lead converted → active Sales Managers authorized to access the Lead (ADR-011). A notification is stored in MongoDB with read/unread state and survives logout, refresh, and reconnection. Socket.IO carries low-latency delivery signals to an authenticated user's connection. Every socket handshake and subscription is authenticated, and rooms are scoped to the user identity with server-side authorization. Reconnects retrieve missed notifications from persistent storage. Delivery is best-effort and duplicate tolerant; clients deduplicate by notification identity. Socket disconnects do not prevent reminder creation or notification persistence. Task reminders follow Section 10.6: one 24 hours before due date and one on first overdue, no repeated daily notices; due-date changes recalculate reminders, and completion/cancellation cancels pending reminders.

## 17. AI runtime architecture

AI is optional and never a prerequisite for core CRM workflows. An AI gateway exposes provider-independent tasks and policy checks. Provider adapters isolate Ollama initially and allow later providers without coupling modules to vendor APIs. A central model registry records available models and capabilities; intelligent routing and fallback are policy-driven and observable. External paid providers are P2.

P1 AI capabilities are: Company Intelligence Brief, Lead Insights, Campaign Performance Insights, natural-language CRM queries, AI-assisted report generation, AI lead prioritization, AI email/message drafting, AI meeting summaries, AI data-quality assistance, conversational AI assistant, and a feedback/evaluation framework. The runtime supports bounded timeouts/retries, provider failure isolation and fallback, model registry and intelligent routing, prompt management/versioning, evaluation and benchmarking, token/latency/cost/error observability, request/response history with privacy controls, usage limits, and an administration surface for configuration and health. Local Ollama is the initial provider; its availability is optional. Minimize and authorize context before sending it to any provider. AI outputs are suggestions; any consequential CRM mutation requires human approval and then passes through the same module authorization and validation as a manual action. Provider outage or malformed output cannot block core workflows.

## 18. Integration architecture

Integrations are optional adapters. The design supports an ERP integration API, scoped API keys, inbound and outbound webhooks, event subscriptions, signature verification, replay protection, delivery history, external ID mapping, field mapping, conflict policies, integration permissions, health visibility, bounded retries, and testing/simulation facilities. Integration credentials and other secret material must be encrypted at rest, shown only when created, and protected through scoped permissions, input validation, rate limiting, and audit logging.

Inbound payloads are validated and translated into owning-module commands. Outbound deliveries use durable event/outbox processing and idempotency. Synchronization conflict policy (source-of-truth by field, last-write behavior, manual resolution) must be explicitly configured before enabling a data flow; no universal policy is assumed. Webhook signatures cover canonical request bytes and timestamp/nonce inputs as defined by the eventual contract. Integration-specific API contracts and signing details are OPEN. No external integration is required for local core use.

## 19. Infrastructure and configuration

The supported baseline is local development with Node.js application processes and local MongoDB Community Edition. Configuration is environment-driven and validated at startup; secrets are not committed to source control. Development, test, and demo configurations are isolated. Local demo seeding is reproducible and resettable without destructive effects on non-demo data.

Local development, environment configuration, CI pipeline, CD pipeline, reverse proxy and TLS, database migration strategy, application versioning, environment health monitoring, centralized configuration and secrets, and performance/load testing are approved architecture capabilities. CI runs quality gates and architecture boundary checks. CD approval does not authorize production deployment. Application-level production configuration and operational readiness are included under ADR-011: secure environment validation, HTTPS/reverse-proxy and secure-cookie/origin requirements, production database configuration, production startup/build guidance, health checks, operational logging, retention scheduling, database index initialization, and basic backup/restoration procedures. This does not authorize or claim an actual cloud deployment. Paid infrastructure, Kubernetes, high availability, automated disaster recovery infrastructure, and deployment rollback remain excluded. Docker remains explicitly excluded. A health endpoint distinguishes liveness from dependency readiness without leaking infrastructure secrets. Do not infer that operational capabilities are implemented.

## 20. Testing and quality strategy

Testing follows module ownership and risk:

- **Unit/module tests:** business rules, authorization policies, validation, intent scoring, transition rules, and idempotency.
- **API and contract tests:** Supertest against REST routes and OpenAPI compatibility; verify role and record-level access.
- **Persistence/integration tests:** MongoDB indexes, references, transaction behavior, migration correctness, and database integrity.
- **Frontend tests:** Vitest and React Testing Library for components, forms, route behavior, and interaction states.
- **End-to-end:** Playwright for core employee workflows, authentication, campaign/lead flow, task reminders, and responsive behavior.
- **Cross-browser/responsive:** supported browser matrix is OPEN; verify agreed breakpoints and keyboard/touch interaction.
- **Accessibility:** WCAG 2.1 AA is the approved target, verified through automated checks and manual keyboard and screen-reader-oriented review.
- **Visual regression:** controlled snapshots for stable critical flows; baseline ownership and update policy are defined in CI guidance.
- **Concurrency and failure/recovery:** simultaneous edits, duplicate events, retry exhaustion, process restart during scheduled jobs, provider outage, and partial integration failure.
- **Security and data integrity:** authorization matrix, session revocation, upload/download access, audit immutability, and import validation.

Set measurable coverage targets before implementation release gates are finalized; targets are OPEN and must not be invented here. Test data is isolated and deterministic, including reproducible demo fixtures. Release quality gates, manual QA sign-off, and bug tracking workflow are required process capabilities; exact thresholds/tools are OPEN. Accessibility automation and manual evaluation target WCAG 2.1 AA. The architecture defines these requirements but does not claim tests exist or have run.

## 21. Documentation and governance

This document is the architecture baseline. Each module must document its ownership, invariants, public interfaces, emitted/consumed events, persistence, authorization considerations, and tests. OpenAPI documents transport contracts. Data migrations and event contracts are versioned. Important design changes record context, options, consequences, and status in an ADR before implementation. Automated architecture checks enforce allowed imports and prevent cycles. The decision register below distinguishes approved choices, deferrals, exclusions, and future considerations.

## 22. P0/P1/P2 delivery scope

| Priority | Scope |
|---|---|
| P0 | Authentication and four-role authorization; company/contact management; website tracking and buying intent; lead management; core campaigns and manual attribution; basic tasks (assignment, due dates, completion); persistent notifications and Socket.IO; role-specific dashboards, core sales/marketing analytics, intent overview, campaign performance/core metrics; required search, filters, and pagination; local-first execution, security, testing, core documentation, and demo. P0 must be complete before P1 begins. |
| P1 | Task dependencies, recurrence, templates, comments, mentions, attachments; CSV imports/exports, bulk operations, advanced data management and merge workflows; dashboard widget/layout customization and productivity features; advanced integrations/webhooks; advanced AI runtime and capabilities; custom reports, historical trends, forecasting, advanced reporting; advanced search, Command Palette, and private recent-search/record productivity features. |
| P2 | Production infrastructure; future SaaS conversion; external paid AI providers; email/calendar and additional integrations. |

Priority does not override explicit exclusions or open decisions. Campaign metric formulas remain OPEN even though core campaign performance and metrics are P0. Saved filters/views remain DEFERRED. P2 production infrastructure and future SaaS conversion are future considerations, not current architecture commitments. CI/CD capability does not authorize production deployment.

## 23. Architecture decision register

### Approved decisions

| ID | Decision |
|---|---|
| A-01 | One business and one workspace; no current multi-tenancy or public self-registration. |
| A-02 | Single-deployment Modular Monolith with explicit modules and enforced acyclic dependencies. |
| A-03 | MERN stack, JavaScript throughout, local MongoDB Community Edition. |
| A-04 | Backend authorization is authoritative and combines role permissions with record access. |
| A-05 | Nine primary collections and the relationships/invariants in Section 11. |
| A-06 | One Activities collection; only eligible website events affect the fixed intent scoring rules. |
| A-07 | Campaign/company many-to-many via CampaignAccounts; attribution is manual. |
| A-08 | Persistent, restart-safe jobs and notifications; user-scoped Socket.IO delivery. |
| A-09 | AI optional, provider-independent, initially local Ollama; human approval for actions. |
| A-10 | Transactions for atomic operations, optimistic concurrency for simultaneous changes, and reliable idempotent event handling. |
| A-11 | WCAG 2.1 AA; encryption at rest for sensitive local database and file data; Web Locks API required for automatic cross-tab refresh coordination. |
| A-12 | P0/P1/P2 scope is defined in Section 22; approved P0 is completed before P1 begins. |
| A-13 | Dashboards use initial load, 60-second polling, Socket.IO, manual refresh, freshness/error states, inactive-tab polling reduction, and reconnect synchronization. |
| A-14 | Campaign targeting, manual membership review, unique CampaignAccounts membership, task permissions, and notification triggers follow Sections 10 and 16. |
| A-15 | P1 import/export operations require preview, validation, idempotency, authorization, formula-injection protection, and operation history. |
| A-16 | P0 tasks include priority; dashboard date filters, period comparisons, and role-aware persistent alerts follow Sections 10 and 13. |
| A-17 | Integration credentials are encrypted at rest and protected by scoped permissions, validation, rate limiting, and audit logging. |
| A-18 | Manual Activity contract, record associations, role visibility, lifecycle, immutable history, and revision conflicts follow Section 10.2 and ADR-009. |
| A-19 | Task 10 consent, website engagement, buying-intent attribution, demo enquiries, review-only associations, basic campaigns, marketing views, and public-site constraints follow Sections 10.2–10.5 and ADR-010. |
| A-20 | Task 11 P0 completion, dashboard/report authorization and metric labels, page/limit pagination, consent withdrawal, website/enquiry retention deletion behavior, and application-level production readiness follow ADR-011. |
| A-21 | P0 Task priority values and default are Low, Medium, High; default Medium, with no implied SLA or escalation behavior (ADR-011). |

### Deferred decisions

| ID | Deferred item |
|---|---|
| D-01 | Pagination implementation strategy and response shape. |
| D-02 | Advanced campaign metric definitions and completion rules. Task 11's limited current membership-status counts are defined in ADR-011; no rate, attribution, conversion, revenue, or historical snapshot is approved. |
| D-03 | Retention/deletion rules for security events, notifications, background job history, AI request/response history, and integration/webhook delivery history remain OPEN. Website activity (180 days), enquiries (365 days), visitor identifiers (90 days), and the initial 365-day non-PII deletion audit target follow ADR-010 and ADR-011. |
| D-04 | Detailed task archival/deletion and recurrence edge-case rules. |
| D-05 | Final expanded collection inventory and detailed schemas/indexes. |
| D-06 | Detailed API contracts, error envelope fields, and compatibility policy. |
| D-07 | Supported runtime/dependency versions, browser matrix, and coverage thresholds. Accessibility conformance target is WCAG 2.1 AA (approved). |
| D-08 | Token/session expiry, inactivity, password reset, and MFA recovery policies. |
| D-09 | Campaign metric formulas, lead conversion side effects, monetary currency/representation policy. |
| D-10 | ERP/webhook signing specifics, external synchronization conflict policy, and field mapping governance. |
| D-11 | Task archival/deletion and recurrence edge-case rules remain OPEN. Priority values are resolved in ADR-011. |

### Explicit exclusions

- Current microservices, multi-tenancy/SaaS, public self-registration.
- Mandatory Docker, Redis, Elasticsearch, Atlas, cloud hosting, paid database, or paid AI provider.
- Automatic website campaign attribution.
- IP-only visitor identity association.
- Actual cloud deployment, paid infrastructure, Kubernetes, high availability, automated disaster recovery infrastructure, and deployment rollback in this scope. Application-level operational readiness follows ADR-011.

### Future considerations

- Reassess deployment topology, operational requirements, and SaaS tenancy only under a separately approved scope.
- External paid AI providers, email/calendar, and additional integrations are P2.
- Module extraction may be evaluated if measured scale or organizational ownership requires it; no extraction is presumed.

## 24. Open questions and deferred decisions

The following must be answered through implementation planning or ADRs without silently changing the approved baseline:

1. Which pagination response metadata and compatibility guarantees should be standardized beyond the approved bounded page/limit strategy?
2. Which campaign metrics beyond current non-removed membership counts by approved status, denominators, attribution windows, and completion conditions are authoritative?
3. What retention durations apply separately to security events, notifications, background job history, AI request/response history, and integration/webhook delivery history? Website activity, demo enquiry, visitor identifier, and initial deletion audit targets are recorded in ADR-011.
4. How are tasks archived/deleted, and how do recurrence schedules behave across timezone changes, month boundaries, and missed runs?
5. Which supporting collections are needed beyond the nine primary collections, and what exact schemas/indexes enforce invariants?
6. What are the detailed API contracts, response/error fields, idempotency rules, and compatibility guarantees?
7. What runtime/browser support matrix, coverage thresholds, and release gates will be adopted? Accessibility target is approved as WCAG 2.1 AA.
8. What are the session, inactivity, password reset, and MFA recovery policies?
9. What lead conversion effects and currency/precision conventions are required?
10. What exact ERP/webhook signature, field mapping, and conflict resolution rules apply per integration?

## 25. Architecture acceptance criteria

The architecture is acceptable when implementation can demonstrate all of the following:

- One local-first application and workspace using the approved JavaScript MERN stack, with AI and integrations optional.
- Module ownership, interfaces, dependency direction, and automated acyclic boundary enforcement are documented and followed.
- The nine primary collections and approved entity invariants are represented without undocumented cross-module persistence access.
- Leads support estimated value and expected close date; activities explicitly distinguish website and manual sources; P0 tasks include priority.
- Role permissions and record-level access are enforced on every backend path; UI protections are treated only as usability controls.
- Company/contact, lead, campaign, tracking, intent, task, notification, and reporting workflows follow Section 10 and do not contradict open decisions.
- Intent scoring matches the exact points, cap, thresholds, session-repeat rule, and exclusion of manual activities.
- Durable jobs/events are deduplicated, bounded in retries, restart-safe, observable, and safe to replay.
- Authentication supports Admin-managed accounts, mandatory Admin MFA, optional employee authenticator MFA, token rotation/reuse detection, sessions, and revocation.
- API contracts are versioned under `/api/v1`; validation, error handling, security, and OpenAPI documentation are centralized.
- Tests cover module rules, contracts, database integrity, authorization, concurrency, failures/recovery, responsive/accessibility behavior, and end-to-end workflows with agreed measurable quality gates.
- Accessibility targets WCAG 2.1 AA; sensitive local database and stored-file data are encrypted at rest; automatic cross-tab refresh coordination uses Web Locks API with safe failure when unsupported.
- Dashboard date filters, period comparisons, and role-aware persistent alerts follow the approved behavior; integration credentials are encrypted and protected by scoped permissions, validation, rate limiting, and audit logging.
- Deferred decisions remain explicitly recorded until approved, and no application behavior is represented as implemented solely by this document.
