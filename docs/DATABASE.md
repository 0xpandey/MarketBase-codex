# MarketPulse Database Design

## Task 11 implementation status: tasks, notifications, and privacy operations

The Tasks module owns `tasks`, append-only `taskhistories`, and durable `taskreminders`. Tasks store status, Low/Medium/High priority (default Medium), assignee/creator, optional Company/Lead/Campaign references, due/completion/cancellation timestamps, and revision. Reminder records have deterministic task/type/due-date uniqueness and scheduled/delivered/cancelled state. A transactional claim and notification write prevents duplicate reminders through retries and restarts. Notifications are recipient-scoped persistent records; Socket.IO does not replace storage.

The Activities module owns `visitorconsents`; the Privacy module owns minimal `deletionaudits`. Consent records contain hashed visitor/proof identifiers, timestamps, withdrawal state, and a 90-day TTL. Website engagement expires at 180 days. Enquiry payload ciphertext and PII-bearing note history are redacted after 365 days while non-PII business history remains; tracking associations may be removed independently on withdrawal. Deletion audit records contain only event type/counts/times and expire after the initial 365-day target. No CRM record cascade is performed. These collection indexes are declared in their Mongoose models and can be initialized with `npm run --workspace=@marketpulse/api db:indexes`.

Analytics use source collections and do not persist historical snapshots. Current-state counts and period timestamp counts are explicitly separated. Authorization is applied before repository aggregation and totals.

## Task 08 implementation status

Contacts and Leads P0 are implemented using the approved Task 08 defaults recorded in [ADR-008](adr/ADR-008-contacts-leads-task-08.md). Contacts persist required `name`, `email`, and `normalizedEmail`, optional `phone` and `title`, `companyId`, `revision`, archive state, and timestamps. Normalized-email indexes are non-unique. Contact lifecycle and transfer history is append-only. Transfers are rejected when any Lead references the Contact.

Leads persist `companyId`, `primaryContactId`, `assignedRepId`, required free-text `source` (maximum 100 characters), approved stage, optional estimated value and expected close date, duplicate review flag, revision, and timestamps. Lead stage and ownership history is append-only. New Leads inherit the Company's current representative; company reassignment leaves existing Lead ownership unchanged. The application does not create an additional sales pipeline or conversion workflow.

## Task 09 implementation status: Activities

The Activities module owns the `activities` and `activityhistories` collections. Manual activities store source, one Company, optional same-Company Contact/Lead, immutable responsible and creator user IDs, type, title/description, status, due/occurred/completed/cancelled timestamps and actors, and integer revision. `ActivityHistory` is append-only and records creation, field updates, completion, and cancellation. Task due date is required by Mongoose and the application. The module uses conditional revision updates and MongoDB transactions for each state write plus history append. Its repositories are not imported outside the module.

Activity list indexes support Company chronology, Contact/Lead timelines, and follow-up filters by Company/owner, status, and due date. Manual APIs filter to `source=Manual`; no delete endpoint or TTL index exists. Website event implementation and retention target are documented in the Task 10 status section below.

## Task 10 implementation status: website, enquiries, and campaigns

Task 10 implements website facts in `activities`, `demoEnquiries` plus append-only `demoEnquiryHistories`, and `campaigns`, `campaignAccounts`, `campaignHistories`, and `campaignAccountHistories`. Website events persist source/type/title, server-controlled UTC `occurredAt`, UUID event ID, hashed visitor/session identifiers, and optional reviewed Company/Contact associations. Raw visitor/session identifiers are never stored. Unique event ID and unique visitor/session/type indexes prevent retry and per-session signal duplication. The server derives the Repeat visit signal when a previously seen visitor arrives in a distinct session. Manual Activity contracts remain unchanged; their source and status fields are conditional on `source=Manual`.

Demo enquiry names, business email, company name, optional phone/message, and verification notes are AES-GCM encrypted with a purpose-derived key from the configured local MFA keyring. The collection stores an idempotency submission UUID, consented visitor/session hashes only, candidate reference IDs, reviewed associations, revision, and timestamps; no email/name plaintext or automatic CRM objects are stored. Append-only history records receipt and verified association without duplicating PII; encrypted PII fields are redacted by the approved retention process while non-PII history remains. Candidate IDs are review aids only. Indexes cover unique submission ID, Company chronology, visitor hash, and enquiry history. Retention targets and enforcement are specified above and in ADR-011. Production collection remains disabled unless explicitly enabled after environment safeguards are verified.

Campaign collections enforce unique `(campaignId, companyId)` membership, preserve removed accounts with `removedAt`, record member status independently, and retain append-only campaign/member histories. Campaign status and account writes use revision checks and transactions. Campaign criteria store the approved industry, location, minimum-intent classification, and company size fields. Campaign metrics remain undefined and are not persisted.

## 1. Status and conventions

This document combines approved design guidance with explicit implementation status. Contacts and Leads implementation is described in the Task 08 status section above; Companies status is described in the Task 07 note below. Other schema and index descriptions remain design guidance unless explicitly marked implemented.

**Task 07 implementation note (2026-12):** The Companies module owns `companies`, `companyOwnershipEvents`, and `companyLifecycleEvents`; see [API.md](API.md#companies-editing-assignment-and-ownership-history-task-07b1) for live request contracts and controlled history backfill. Company lifecycle actions and their immutable audit events commit in the same MongoDB transaction. The rest of this document remains design guidance unless explicitly marked implemented below.

To distinguish decisions from design proposals:

- **Approved** means explicitly required by the architecture.
- **Proposed** means a candidate MongoDB/Mongoose representation for implementation review; it is not an approved final schema.
- **OPEN** means the architecture leaves the decision unresolved and it must be settled before the affected behavior is implemented.

## 2. Database overview

The approved persistence technology is local MongoDB Community Edition, accessed from the JavaScript Modular Monolith through Mongoose. The system has one business, one workspace, and one database design; it is not a SaaS or multi-tenant model. Local-first execution does not require a paid database, cloud service, or external API.

MongoDB is suitable for this design because the approved application uses a single database and the data can be owned by explicit business modules while related records use references. This choice does not remove the need to validate cross-document business rules, design indexes, or define transaction boundaries.

**Transactions:** use MongoDB transactions where an approved workflow needs atomic changes across documents, including merge operations and coupled business/outbox writes. MongoDB multi-document transactions require a replica-set or sharded-cluster deployment; for the local environment, configure a replica set when those flows are exercised. The exact local setup procedure is not present in this repository. Do not replace required atomicity with best-effort writes when transaction support is unavailable.

**Time:** store canonical timestamps in UTC and convert to the employee's configured timezone for display. The source/location of the timezone preference remains OPEN. Use consistent creation/update timestamps; append-only records should not be rewritten merely to refresh a generic `updatedAt` value.

**Identifiers and references:** use MongoDB ObjectIds for internal identifiers and explicit external identifiers for integrations. Prefer references for relationships between primary records. MongoDB does not provide relational foreign-key enforcement; the owning module must validate referenced records and access before writes.

## 3. Primary collection inventory

The following nine collections are approved. Field names below are illustrative **proposals** unless specifically called out as an approved value or invariant. They are not final schemas.

### Task 07B1 implemented company persistence

The Company Mongoose model includes integer `revision` (default 1) for atomic optimistic concurrency. Update and assignment operations compare `expectedRevision` in the database write and increment revision in the same write. No standalone revision index is used because company updates identify documents by `_id` and revision is only a compare-and-swap condition.

The supporting `companyOwnershipEvents` collection is append/read only in the Companies repository. Its fields are `companyId`, nullable `previousRepId`, `newRepId`, `eventType` (`INITIAL_ASSIGNMENT` or `REASSIGNMENT`), optional-on-initial but required-on-reassignment `reason`, `performedById`, and immutable `createdAt`. Indexes enforce one initial assignment event per company and support stable chronological reads using `(companyId, createdAt, _id)`. Creation and reassignment pair company writes and history append in MongoDB transactions. The controlled backfill command is `npm run companies:ownership-backfill --workspace=@marketpulse/api`; see API documentation for dry-run/apply syntax.

Task 07-Final adds nullable `archivedAt` and `archivedById` fields to `companies`, indexed by `archivedAt`, and the append-only `companyLifecycleEvents` collection. Lifecycle event records contain immutable `companyId`, `eventType` (`ARCHIVED` or `REACTIVATED`), `performedById`, and `createdAt`, with a `(companyId, createdAt, _id)` history index. Archive/reactivation compare the expected company revision, update the company revision once, and append the corresponding event in one MongoDB transaction.

### 3.1 `users` — Identity and User Management

**Responsibility:** employee accounts, role, activation state, and identity information. **Approved:** Admin creates accounts; there is no public self-registration. The four roles are Admin, Sales Manager, Sales Representative, and Marketing Manager. Backend authorization is authoritative.

**Proposed fields:** `_id`; `email` and a normalized email key; `displayName`; `role`; account `status`; password `passwordHash`; MFA enrollment/protected secret material; invitation/activation timestamps; `createdAt`/`updatedAt`; and a version field for optimistic updates. A user's timezone preference may be stored here, but its location is OPEN. Never store a plaintext password, access token, or refresh token in this collection.

**Relationships and validation:** referenced by Companies as the assigned Sales Representative, Leads as assignee, Tasks as assignee, and Notifications as recipient. Validate role against the approved four values; only Admin may manage employee roles. Protect the last viable Admin from accidental deactivation. Email uniqueness/index policy and exact account lifecycle fields are OPEN.

**Lifecycle:** deactivation must prevent new authentication and revoke active sessions. Retention/deletion requirements for user records and related history are OPEN; do not hard-delete records that would orphan required history.

### 3.2 `companies` — Companies

**Responsibility:** company identity, profile, assigned representative, lifecycle, and company-level derived views.

**Approved values/rules:** status is Prospect, Customer, or Inactive; size is Small, Medium, or Large. Each company has one assigned Sales Representative. Company duplicate detection uses normalized website/domain first and normalized company name as fallback. Reassignment does not reassign existing leads and must record previous owner, new owner, actor, timestamp, and reason. Companies can be archived/reactivated; permanent deletion is prevented while dependencies exist.

**Proposed fields:** `_id`; `name`; `normalizedName`; `website`; `normalizedDomain`; `status`; `size`; `industry`; `location`; `assignedRepId`; archive metadata; timestamps; and an optimistic concurrency version. Industry/location shape, optionality, and exact normalization rules are OPEN. A derived intent score/classification may be projected here for reads, but its persistence and refresh strategy are OPEN; eligible Activities remain the underlying evidence.

**Relationships and validation:** the assigned user reference must resolve to a Sales Representative when assigning/reassigning. Whether an inactive employee may remain assigned is OPEN. Contacts and Leads refer to the company. CampaignAccounts records campaign membership. Duplicate detection should show candidates for human review and must not silently merge or overwrite.

**Lifecycle:** archive/reactivate is approved. Merge requires a preview, conflict resolution, transaction, audit, and history preservation (P1). Permanent deletion is blocked while dependencies exist.

### 3.3 `contacts` — Contacts

**Responsibility:** people associated with companies and their authorized business contact information.

**Approved rules:** a company has multiple contacts; duplicate detection uses normalized email; authorization is inherited from the contact's company. Moving a contact between companies requires authorization, consistency validation, and history recording with actor, timestamp, and reason. Contacts can be archived/reactivated. Manual merge is a P1 data operation with preview, conflict resolution, transaction, audit, and history preservation.

**Proposed fields:** `_id`; `companyId`; `name` or separate name components; `email`; `normalizedEmail`; phone/title fields if needed; archive metadata; timestamps; and a version field. Exact profile fields are OPEN.

**Relationships and validation:** `companyId` must resolve to an accessible company. Leads may reference a contact, including across multiple leads, but each lead's primary contact must belong to the same company as that lead. Email duplicate detection must precede creation/update; whether duplicate normalized emails are prohibited by a unique constraint is OPEN.

**Lifecycle:** archive/reactivate is approved. Retention/deletion duration is OPEN; preserve references and history during a merge.

### 3.4 `leads` — Leads

**Responsibility:** prospective sales opportunities, ownership, stage, and conversion/loss workflow.

**Approved values/rules:** stages are New, Contacted, Qualified, Proposal, Negotiation, Converted, and Lost. Every Lead has exactly one Company and exactly one primary Contact; the Contact must belong to the same Company. A Contact may be associated with multiple Leads. New Leads default to the Company's current Sales Representative. Company reassignment does not silently change existing Lead ownership. Duplicate Leads are flagged for human review and never automatically merged. Estimated value and expected close date are supported.

**Proposed fields:** `_id`; `companyId`; `primaryContactId`; `assignedRepId`; `stage`; estimated value in a precision-safe representation; `expectedCloseDate`; duplicate-review marker/reference; timestamps; and optimistic concurrency version. Currency and requiredness, duplicate-matching signals, detailed transition fields, and conversion side effects remain OPEN.

**Relationships and validation:** validate Company, Contact, and assignee references in the Leads module. On each create or reassignment, recheck that the primary Contact's `companyId` equals the Lead's `companyId`. Search for likely duplicates and flag them without automatic merge. Audit authorized assignment/stage changes.

**Lifecycle:** archive/deletion policy is not fully specified; preserve audit and conversion history. Do not infer hard-delete behavior.

### 3.5 `activities` — Activities and Visitor Tracking

**Responsibility:** one chronological record of website engagement and manually recorded sales activity.

**Approved values/rules:** every Activity has a source of `Website` or `Manual`. Only eligible Website activity types affect intent; Manual activities never do. Manual types are Call, Meeting, Email, Note, Task; statuses are Pending, Completed, Cancelled. Manual activities require exactly one Company, optional same-Company Contact/Lead, and one responsible active Sales Representative. Task is Pending with required due date; Call, Meeting, Email, and Note are logged Completed. Admin/Sales Manager have workspace access; Representatives see authorized record scope and mutate only their own activities; Marketing has no Manual activity access. Website tracking supports anonymous browser visitor IDs, session IDs, known visitors after enquiry, and eligible association of earlier anonymous events when browser identity matches. IP address alone must never associate identity. Duplicate event prevention is required.

**Task 09 implemented Manual fields:** `_id`; source; type; required `companyId`; optional `contactId` and `leadId`; immutable `responsibleUserId` and `createdById`; title and description; status; optional Task `dueAt`; `occurredAt`; completion/cancellation UTC timestamps and actor IDs; revision; and creation/update timestamps. Website fields and privacy rules are documented in the Task 10 implementation status below. Avoid collecting unnecessary personal data.

**Relationships and validation:** optional references must resolve and be accessible to the relevant workflow. Website visitor/session identity may be anonymous; do not infer a person from IP. Reject or ignore duplicate event identities before applying any score side effect. Ensure manual source cannot enter the intent scoring path.

**Lifecycle:** only Pending manual activities may be edited/completed/cancelled; Completed/Cancelled are terminal. Company/contact/lead associations and responsible owner are immutable. Append lifecycle audit events; never permanently delete through the API. Website and enquiry retention targets are recorded in ADR-010; no automated deletion is implemented.

### 3.6 `campaigns` — Campaigns

**Responsibility:** campaign definition, audience criteria, lifecycle, and manual attribution workflow.

**Approved values/rules:** lifecycle is Draft, Active, Completed. Marketing Manager targeting criteria include industry, location, minimum intent, and company size, followed by preview and manual company selection. Campaign membership does not silently disappear when company attributes or intent change; mismatches are flagged for Marketing Manager review. Reopening a completed campaign requires Admin authorization and a reason. Website campaign attribution is manual, never automatic. Detailed metric formulas remain OPEN.

**Proposed fields:** `_id`; name/description; lifecycle status; targeting criteria; creator reference; activation/completion metadata; reopen reason/history; timestamps; and concurrency version. Field shape and requiredness are OPEN.

**Relationships and validation:** many-to-many Company membership is represented by `campaignAccounts`, not an unbounded embedded copy of company data. Validate lifecycle transitions and authorization in Campaigns. Do not encode campaign metrics as authoritative facts without approved definitions.

**Lifecycle:** completion/reopening rules are approved; archival/deletion and retention details remain OPEN.

### 3.7 `campaignAccounts` — Campaign membership

**Responsibility:** one Company's membership and engagement state within one Campaign.

**Approved values/rules:** unique `(campaignId, companyId)` relationship. Each association has its own status: Not Started, Engaged, Responded, Converted, or Disqualified. Changes are backend validated and recorded. Removing a company from targeting preserves campaign history and analytics.

**Proposed fields:** `_id`; `campaignId`; `companyId`; membership status; selected/removed/review metadata; status history or audit reference; timestamps; and concurrency version. The exact history representation is OPEN.

**Relationships and validation:** both references must resolve. Enforce uniqueness with a compound unique MongoDB index and handle duplicate-key races in the application. Status transition rules belong to Campaigns, not the database alone.

**Lifecycle:** preserve membership/history needed for analytics when removed; physical deletion/retention policy is OPEN.

### 3.8 `tasks` — Tasks

**Responsibility:** assigned employee follow-up work and due-date completion.

**Approved values/rules:** statuses are To Do, In Progress, Completed, Cancelled. Overdue is derived from due date, not a separate status. P0 includes assignment, due dates, priority, completion. Admin manages all tasks; Sales Managers manage/assign team tasks; Sales Representatives manage personal tasks and cannot assign other employees; Marketing Managers manage personal tasks only. Referenced Company, Lead, or Campaign records must exist and be accessible; Company/Lead references must be consistent. P1 adds dependencies, recurrence, templates, comments, mentions, and attachments. Reminder scheduling is persistent: one reminder 24 hours before due date and one on first overdue; due-date change recalculates reminders; completion/cancellation cancels pending reminders; no repeated daily overdue notifications.

**Proposed fields:** `_id`; title/description; status; required priority value; `assigneeId`; `dueAt`; creator; optional typed business-record references; reminder scheduling state/reference; timestamps; and concurrency version. Priority levels/meaning, reference representation, and exact recurrence/collaboration schemas are OPEN. Attachment bytes are stored in secure local file storage, not assumed to be embedded in MongoDB.

**Relationships and validation:** validate assignee permission, status transitions, and each referenced record's existence and access. Ensure Company/Lead references are consistent according to the approved workflow. Dependency cycle prevention is required for P1 but its schema is OPEN.

**Lifecycle:** detailed task archival/deletion rules remain OPEN. Completion/cancellation must cancel scheduled reminders without erasing required task history.

### 3.9 `notifications` — Notifications

**Responsibility:** durable per-user notices and read/unread state; Socket.IO is a delivery channel, not the source of truth.

**Approved triggers:** new Lead assignment; new Task assignment; approaching Task deadline; first overdue; Lead reassignment; Company reassignment; Campaign enquiry; Lead conversion; and the task reminders described above. Notifications persist across logout, refresh, and reconnect.

**Proposed fields:** `_id`; `recipientUserId`; event/type; safe display payload; optional reference to the related record; read state and `readAt`; creation timestamp; and deduplication key where needed. Payload shape, retention, and whether notification preferences are stored here or elsewhere are OPEN.

**Relationships and validation:** recipient must be an authorized user. Socket rooms are authenticated and user-scoped. Never place credentials or unnecessary sensitive data in notification payloads. Clients deduplicate by notification identity.

**Lifecycle:** persistent while unread/read history is needed; exact retention and deletion policy are OPEN.

## 4. Supporting persistence (proposed inventory)

The architecture permits supporting collections but leaves the final inventory OPEN. These are proposed representations of approved capabilities, not automatic approval of every collection. Before implementation, decide whether each item is a separate collection, embedded record, or existing-module representation.

| Candidate collection | Why it may be needed | Status / decisions |
|---|---|---|
| `sessions` | Server-side sessions support multiple devices, session revocation, refresh rotation, and reuse detection. | Server-side revocable session records are approved; collection name/shape is proposed. Store refresh-token hashes or identifiers, never reusable plaintext tokens. TTL and expiry policy are OPEN. |
| `auditEvents` / `securityEvents` | Append-only company/lead/role/ownership changes, merge history, and security events. | Append-only important history/security events are approved; exact event inventory, collection split, access policy, and retention are OPEN. |
| `jobs` | Durable reminder, import/export, and integration work that survives process restarts; bounded retries and observable failures. | Persistent jobs are approved; schema/collection is proposed. Exact scheduling library/mechanism is not selected. |
| `outboxEvents` | Reliable publication of events tied to a business transaction and safe consumer retries. | Outbox or equivalent reliable event approach is approved; separate collection and delivery state shape are proposed. |
| `idempotencyRecords` (or event keys) | Prevent duplicate request/event side effects, including website activity scoring and webhook retries. | Idempotency/deduplication is approved; storage location/key scope and retention are OPEN. Could use unique keys on owning records instead of a standalone collection. |
| `integrationConfigs`, `webhookDeliveries`, external ID mappings | Optional API keys, subscriptions, delivery history, mapping, replay protection, and sync health. | Integration capabilities are approved when enabled; collection inventory and schemas are proposed. Credentials must be encrypted at rest and scoped. |
| `fileMetadata` | Associate secure local files with authorized records without storing file bytes in MongoDB. | File storage capability is approved; metadata collection/fields and retention are proposed/open. |
| Task collaboration records | Comments, mentions, dependencies, recurrence, and templates are P1; separate records may avoid unbounded task documents. | Capabilities are approved at P1; separate collection versus embedded design is OPEN. |
| AI observability/history | P1 AI request/response history, usage, latency, errors, prompts/evaluations. | AI runtime capabilities are approved as optional/P1; persistence inventory and sensitive-field policy are OPEN. |
| Import/export operation history | Required P1 centralized operation status, actor, time, and record outcome counts. | Capability approved; separate collection and exact row/error storage are proposed/open. |
| Intent score projection/history | Explainable score reads/recalculation may justify a derived projection or score history. | Score is derived from eligible activity and backend-authoritative; exact projection/history persistence is OPEN. Do not add a score-ledger collection without an approved design. |

No supporting collection receives an invented retention duration. In particular, do not configure MongoDB TTL indexes until the applicable retention and deletion policy is approved.

## 5. Relationships and data integrity

```mermaid
erDiagram
  USERS ||--o{ COMPANIES : assigned_rep
  COMPANIES ||--o{ CONTACTS : contains
  COMPANIES ||--o{ LEADS : owns
  CONTACTS ||--o{ LEADS : primary_or_linked_contact
  USERS ||--o{ LEADS : assigned_to
  CAMPAIGNS ||--o{ CAMPAIGN_ACCOUNTS : includes
  COMPANIES ||--o{ CAMPAIGN_ACCOUNTS : selected_for
  COMPANIES o|--o{ ACTIVITIES : referenced_by
  CONTACTS o|--o{ ACTIVITIES : referenced_by
  LEADS o|--o{ ACTIVITIES : referenced_by
  USERS ||--o{ TASKS : assigned_to
  USERS ||--o{ NOTIFICATIONS : receives
```

The diagram is conceptual. MongoDB references are identifiers, not foreign keys. Implement integrity in the owning module using validation and controlled persistence access:

- Load and authorize Company, Contact, User, Campaign, and referenced Task targets before writing; never trust a client-supplied ObjectId as proof of access.
- On Lead create/update, ensure the primary Contact belongs to the same Company. A Contact can be referenced by multiple Leads.
- On Company reassignment, record the ownership change; do not bulk-update existing Lead assignees. Default only newly created Leads to the Company's current representative.
- On Contact transfer, validate the new Company and record actor, time, and reason. Protect dependent Lead integrity; required handling when transfer conflicts with Leads is OPEN.
- Enforce unique CampaignAccounts membership with a compound unique index and handle duplicate-key races.
- Validate Activity `source`; only the approved website event types enter Buying Intent. Deduplicate before side effects.
- Validate Task assignee permission and that referenced records exist and are accessible; enforce approved company/lead consistency.
- Authorize Notification recipients and socket delivery independently of the stored reference.
- For multi-document invariants, define the module's transaction boundary. Transactions do not replace authorization or validation.

## 6. Proposed index design

These indexes are candidates for query/integrity review, not a statement that indexes exist. Confirm selectivity, optional-field semantics, expected query shapes, write overhead, and duplicate-data cleanup before deployment. Create indexes through reviewed migrations. Exact API pagination and query patterns remain OPEN.

| Collection | Proposed index | Supports / status |
|---|---|---|
| `users` | `{ normalizedEmail: 1 }` unique, partial for present normalized values | Login/account lookup and email uniqueness. Uniqueness is **OPEN**; confirm invitation behavior and legacy duplicates first. |
| `users` | `{ status: 1, role: 1 }` | Admin user management and role/status filtering; proposed. |
| `companies` | `{ normalizedDomain: 1 }` unique, partial for non-empty normalized domains | Domain-first duplicate detection. Unique enforcement is **proposed**, not an explicit approved uniqueness rule; validate shared domains, subsidiaries, and domain normalization before approval. |
| `companies` | `{ normalizedName: 1, status: 1 }` non-unique | Fallback name duplicate candidate search and company filtering; do not treat as a uniqueness constraint. |
| `companies` | `{ assignedRepId: 1, status: 1, updatedAt: -1 }` | Representative work queues and common status/time filters; proposed. |
| `companies` | `{ size: 1, industry: 1, location: 1 }` | Campaign criteria filtering. Compound order and location representation depend on actual queries; proposed. Do not add geospatial behavior without a requirement. |
| `contacts` | `{ companyId: 1, normalizedEmail: 1 }` non-unique initially | Company contact listing and normalized-email duplicate detection. Whether normalized email is globally unique or unique per company is **OPEN**; do not enforce either without approval. |
| `contacts` | `{ normalizedEmail: 1 }` non-unique | Cross-company duplicate candidate search; proposed if required by actual search behavior. |
| `leads` | `{ assignedRepId: 1, stage: 1, updatedAt: -1 }` | Representative pipeline and work queues; proposed. |
| `leads` | `{ companyId: 1, stage: 1 }` | Company lead list and stage filters; proposed. |
| `leads` | `{ primaryContactId: 1 }` | Contact-to-lead lookup and consistency checks; proposed. |
| `leads` | `{ companyId: 1, primaryContactId: 1, stage: 1 }` non-unique | Candidate duplicate review. Duplicate matching rules are OPEN; never make this unique or auto-merge. |
| `activities` | `{ companyId: 1, occurredAt: -1, _id: -1 }`, `{ contactId: 1, occurredAt: -1, _id: -1 }`, `{ leadId: 1, occurredAt: -1, _id: -1 }` | Implemented indexes for scoped timelines. |
| `activities` | `{ responsibleUserId: 1, status: 1, dueAt: 1 }`, `{ companyId: 1, status: 1, dueAt: 1 }`, `{ source: 1, status: 1, dueAt: 1 }` | Implemented indexes for upcoming/overdue queues. |
| `activities` | `{ visitorId: 1, sessionId: 1, occurredAt: -1 }` | Visitor/session activity lookup and distinct-session repeat scoring; proposed. |
| `activities` | `{ source: 1, eventId: 1 }` unique/partial, if event IDs are source-scoped | Website event deduplication. Exact key scope and uniqueness policy are **OPEN**; validate retries and any event forms without an ID. |
| `activityhistories` | `{ activityId: 1, createdAt: 1, _id: 1 }` | Implemented deterministic append-only Activity lifecycle history. |
| `campaignAccounts` | `{ campaignId: 1, companyId: 1 }` unique | Enforces approved one-association-per-campaign/company integrity. Required. |
| `campaignAccounts` | `{ campaignId: 1, status: 1 }` | Campaign member status reporting; proposed. |
| `tasks` | `{ assigneeId: 1, status: 1, dueAt: 1 }` | Assigned task lists and due/reminder processing; proposed. Overdue remains derived from due date. |
| `tasks` | `{ companyId: 1 }`, `{ leadId: 1 }`, `{ campaignId: 1 }` | Task lists by referenced record; proposed if references are represented as fields. |
| `notifications` | `{ recipientUserId: 1, readAt: 1, createdAt: -1 }` | Per-user unread/read feeds and chronological display; proposed. |
| `sessions` | `{ tokenHash: 1 }` unique or `{ sessionId: 1 }` unique | Refresh lookup/revocation. Use non-reusable token material (hash/identifier), not plaintext refresh tokens; exact design OPEN. |
| `sessions` | `{ userId: 1, revokedAt: 1 }` | Per-user device session management; proposed. Do not add TTL until expiry/retention policy is approved. |
| `jobs` | `{ status: 1, nextRunAt: 1 }` | Due job polling/claiming; proposed. Claim/lease strategy needs concurrency design. |
| `jobs` / `outboxEvents` | `{ idempotencyKey: 1 }` unique where key is mandatory | Duplicate job/event delivery prevention; key scope and storage choice OPEN. |
| `auditEvents` | `{ targetType: 1, targetId: 1, occurredAt: -1 }`; `{ actorId: 1, occurredAt: -1 }` | Audited record/actor history lookup; proposed. Append-only behavior is approved. |

Do not create every candidate index by default. Compound order must match measured filters/sorts; every index adds storage and write cost. TTL indexes perform deletion and are prohibited until a per-category retention duration and deletion policy are approved.

## 7. Validation and consistency

Use layered validation:

1. **Request boundary:** validate shape, type, allowed enum values, length/range, and caller-supplied identifiers before module invocation.
2. **Owning module/domain:** enforce business authorization and cross-document invariants, including record-level access and lead/contact/company consistency.
3. **Mongoose/database:** define required/type/enum validation and safe defaults for the selected schema; use unique indexes for approved uniqueness requirements. Database validators cannot replace module-level authorization or multi-document checks.

Specific rules:

- Normalize company domain/name and contact email consistently before duplicate lookup. Exact Unicode, case, URL, and internationalized-domain normalization is OPEN; preserve display values separately from normalized keys.
- Keep the approved Company status/size, Lead stage, Campaign lifecycle/membership status, Task status, and Activity source enums. Do not invent additional business states.
- References use ObjectIds, but each write must confirm existence, authorization, and cross-record compatibility. MongoDB does not cascade deletes or enforce foreign keys for these references.
- The CampaignAccounts pair is unique. A database unique index prevents races, while the Campaigns module returns a controlled duplicate response.
- Activity `source` separates website and manual. Website-only scoring must be enforced in backend logic, never trusted to a frontend-provided score.
- UTC timestamps are canonical. Reject or normalize incoming times at the application boundary. Use optimistic concurrency/version predicates for simultaneous edits where overwrite would lose user changes.
- Use a transaction when an operation's approved result requires multiple documents to change atomically, such as company/contact merges and a business write with its outbox record. Exact transaction boundaries for transfers, conversion, and other workflows must be reviewed and documented by the owning module.
- Idempotency must cover retries and duplicate deliveries before any non-idempotent side effect (score change, notification, integration delivery) occurs. The exact key scope and expiry/retention remain OPEN.

## 8. Buying Intent persistence

The authoritative inputs are eligible website Activities. Approved points are Homepage +5, Product page +10, Pricing page +20, Brochure download +15, Contact form +30, and Repeat visit +10. Score is capped at 100; Low is 0–39, Medium 40–69, High 70–100. Manual Activities never contribute, and repeat-visit points apply once per distinct visitor session. Do not add scoring signals or reinterpret these weights.

**Implemented:** the Activity facts are authoritative, intent scores are derived at read time, no client score is accepted, and unique event ID plus visitor/session/type indexes prevent duplicate event and per-session signal scoring. Repeat visit is server-derived from a visitor's prior distinct session. No separate score projection/history is persisted. Future score versioning remains OPEN.

## 9. Transactions and background processing

- Run MongoDB transactions on a replica set (or supported sharded deployment) for workflows requiring atomic multi-document changes. Local development must enable the needed replica-set capability; no Docker or cloud dependency is implied.
- Use optimistic concurrency for simultaneous updates and conditional updates/unique indexes for race-sensitive invariants.
- Persist durable background job state so reminders and other approved work survive process restarts. Claims/leases must prevent concurrent workers from executing the same job unsafely; exact claim schema is proposed and OPEN.
- Reminder state must support one 24-hour reminder and one first-overdue reminder, due-date recalculation, and cancellation on task completion/cancellation. Do not create repeated daily overdue jobs.
- Use bounded retries with observable terminal failures and safe redrive. A retried job/event must be idempotent.
- For reliable side effects, persist an outbox event atomically with the business change where possible; publish and mark delivery asynchronously. A separate `outboxEvents` collection is one proposal, not a new service or distributed architecture.
- Keep business decisions in modules; workers invoke module interfaces and do not update other modules' collections directly.

## 10. Security and data protection

- Apply role authorization and record-level checks before reading or mutating records. Search, aggregate/report queries, exports, jobs, socket delivery, and file metadata/download paths need the same protections as ordinary API reads.
- Store passwords only as bcrypt hashes. Session refresh credentials must be revocable and never persisted in reusable plaintext; exact token/session field design is OPEN.
- Encryption at rest for sensitive local MongoDB data and stored files is an approved requirement. The local implementation method remains an implementation decision; this document does not claim encryption is configured.
- Protect integration credentials and MFA material at rest. Restrict access to security/audit records and preserve append-only important history.
- Keep secrets, tokens, and unnecessary personal data out of logs, event payloads, and audit details. Use file metadata and generated local paths rather than accepting client filesystem paths.
- Retention durations must be decided separately for audit history, security events, website activities, notifications, background job history, AI request/response history, and integration/webhook delivery history. Until then, do not configure TTL deletion or claim records are safely disposable.
- Backups/restore strategy and operational procedures are not specified in the approved scope. Do not claim backup coverage or invent a retention period.

## 11. Decisions and implementation checklist

### Decisions already approved

- Local MongoDB Community Edition and Mongoose; local-first, one database/business/workspace, no multi-tenancy.
- Nine primary collections and their conceptual relationships described above.
- ObjectId references, UTC timestamp storage, module-owned persistence, versioned migrations, and selective archival/soft deletion where needed.
- Company status/size, duplicate detection order, archive/reactivate, dependency-aware deletion prevention, and P1 manual merge requirements.
- Contact duplicate detection, company-inherited authorization, transfer history requirements, and P1 manual merge requirements.
- Lead stages, one Company and one same-company primary Contact, multiple Leads per Contact, default new-lead ownership, human duplicate review, no automatic merge, estimated value, and expected close date.
- One Activities collection with `website`/`manual` source distinction, approved visitor identity constraints, duplicate event prevention, and fixed intent scoring rules.
- Campaign lifecycle/targeting, unique CampaignAccounts pair, independent membership status, backend validation/history, and manual attribution.
- Task statuses, P0 priority field, role permissions, record references/access checks, derived overdue state, and persistent reminder behavior.
- Persistent per-user Notifications, read/unread state, approved triggers, and authenticated Socket.IO delivery.
- Transactions where atomic operations require them, optimistic concurrency, idempotency, append-only audit/history, encryption at rest for sensitive local data, and persistent background jobs with bounded retries.

### Open decisions requiring resolution

- Final schema and field requiredness for every collection; final supporting collection inventory and ownership details.
- Whether/how user email, company domain, and contact normalized email have unique constraints; domain sharing and normalization edge cases.
- Exact company/contact field normalization, duplicate matching thresholds, and duplicate review UX/data representation.
- Contact transfer behavior when existing Leads would violate same-company constraints; exact merge conflict/lineage schema.
- Lead duplicate signals, currency/precision policy details, conversion fields/side effects, and archive/deletion policy.
- Future score versioning/history and deletion enforcement for the approved website/enquiry retention targets.
- Index field order, optional/partial semantics, query-driven indexes, full-text/search strategy, and pagination implementation/contract.
- Campaign metric formulas, schema for criteria/review/removal history, and detailed campaign retention/deletion behavior.
- Task priority levels, reference representation, collaboration/dependency/recurrence schemas, archival/deletion, and recurrence edge cases.
- Notification payload/preferences and retention; job lease/claim fields and job retention; outbox/idempotency storage and key-retention policies.
- Audit/security event inventory, access model, immutability enforcement, and category-specific retention durations.
- Session/token storage fields and expiry, AI/integration record schemas and retention, file metadata and retention, and backup/restore choices.
- Transaction boundaries for transfers, conversions, reminders, and other multi-document workflows; local replica-set setup procedure.

### Ordered implementation checklist

1. Resolve required open decisions that affect data integrity, privacy, uniqueness, or transactions. Record approvals without changing architecture silently.
2. Define module-owned collection schemas and reference contracts; distinguish required invariants from optional/proposed fields.
3. Define normalization functions and duplicate handling for domains, company names, contact emails, and website event identities.
4. Specify transaction-capable local MongoDB configuration and document which module operations require atomicity.
5. Add reviewed, versioned migrations for validators and approved indexes; first assess existing records for duplicates before unique-index creation.
6. Implement repository access only within owning modules; enforce role/record authorization and cross-document checks in application logic.
7. Implement idempotent activity scoring, campaign membership uniqueness, optimistic concurrency, and safe transaction handling.
8. Implement persistent job/reminder and outbox/idempotency mechanisms with bounded retries, restart recovery, and observable failure states.
9. Add tests for schema validation, indexes/races, references, authorization, transactions, concurrency, duplicate events, restart recovery, and archival/history behavior.
10. Approve category-specific retention and deletion controls before adding TTL indexes or cleanup jobs; verify documentation against actual schemas and migrations.
