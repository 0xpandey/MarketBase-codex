# MarketPulse REST API Design

## 1. Status and API overview

This document records the API contract and distinguishes implemented behavior from proposed or deferred behavior. Authentication, Companies, Contacts, Leads, Task 09 manual Activities, Task 10 website engagement/enquiries/campaigns, and Task 11 tasks, notifications, and role-authorized dashboards/reports are implemented in this checkout. Other designs below remain proposals unless marked as implemented.

The approved API boundary is a JavaScript Node.js/Express backend exposing a versioned REST API under `/api/v1`, documented with OpenAPI 3.0 / Swagger. The React/Vite client communicates with it using HTTP and Axios; authenticated realtime notification delivery uses Socket.IO as described in Section 10. The API runs inside the single-deployment Modular Monolith, not as a separate service per module.

## Task 10: website, demo enquiries, buying intent, campaigns, and marketing

Task 10 is implemented as recorded in [ADR-010](adr/ADR-010-task-10-marketing-intent-website.md). All routes use the existing `{ data, meta? }` or `{ error: { code, message } }` envelope. Public submission and tracking routes are rate-limited and never expose visitor IDs or enquiry PII in responses. A marketing-manager or Admin employee session is required for campaign/marketing views; Admin and Sales Manager review enquiries; Sales Representatives can list/read only enquiries already associated with Companies in their authorized scope.

### Public website events

`POST /api/v1/website/consent` grants or withdraws optional tracking consent using a hashed visitor identifier and random proof. `POST /api/v1/website/events` requires the proof and active server-side consent and accepts only Homepage, Product page, Pricing page, and Brochure download. Repeat visit is derived by the backend; Contact form is recorded only by the accepted enquiry flow. Client scores, company/contact IDs, and event types outside the allowlist are rejected. Event IDs and uniqueness constraints prevent repeated scoring. The public rate limit is applied per IP. A verified withdrawal removes associated Website events and tracking references from retained enquiries; intent is recalculated from remaining eligible facts. Website facts are removed after 180 days.

Only after a visitor opts in may the browser store random first-party identifiers and proof (visitor lifetime 90 days; new session after 30 minutes idle). Reject and accept are equally available. Withdrawal deletes these identifiers. No fingerprinting, IP identity, third-party tracker, or retroactive event is allowed. Production collection remains disabled unless the operator enables it after verifying safeguards in that environment.

### Demo enquiries

`POST /api/v1/demo-enquiries` accepts a strict body containing a UUID `submissionId`, `name`, `businessEmail`, `companyName`, optional `phone` and `message`, and optional-tracking consent. Consent true requires visitor/session UUIDs; consent false rejects their presence. The public limit is five requests per IP per hour. A new accepted request returns `202 { "data": { "accepted": true, "duplicate": false } }`; a retry with the same submission ID returns 200. The response contains no personal data. PII is encrypted before persistence using the configured local encryption keyring. Enquiries work without tracking consent.

`GET /api/v1/demo-enquiries?page=1&limit=20` lists requests for Admin and Sales Manager; a Sales Representative receives only records associated with an authorized Company. `GET /api/v1/demo-enquiries/{enquiryId}` applies the same access. Manager detail includes safe candidate Company/Contact summaries. Candidate matches are not proof. `POST /api/v1/demo-enquiries/{enquiryId}/association` is Admin/Sales Manager only and requires `expectedRevision`, an existing `companyId`, optional same-Company `contactId`, and a non-empty `verificationNote`. It associates eligible earlier anonymous website events in the same transaction and appends encrypted review history. It does not create a Lead, Company, Contact, or ownership assignment. After 365 days, enquiry payload and PII-bearing history are redacted while non-PII business audit fields remain. Withdrawal removes tracking associations without deleting the enquiry.

### Campaigns

Campaign routes are authenticated and Admin/Marketing Manager only; reopening is Admin-only with a reason. Supported methods are `GET/POST /api/v1/campaigns`, `GET/PATCH /api/v1/campaigns/{campaignId}`, `GET /api/v1/campaigns/{campaignId}/targets`, `POST /api/v1/campaigns/{campaignId}/members`, `PATCH/DELETE /api/v1/campaigns/{campaignId}/members/{companyId}`, and `POST /api/v1/campaigns/{campaignId}/activation`, `/completion`, and `/reopenings`. Criteria support industry, country/state/city, minimum buying-intent classification, and company size. Preview is read-only; target companies must be manually selected and currently match criteria. Member removal is reversible and retains history. Lifecycle is Draft → Active → Completed; only Admin can reopen Completed. Status and history writes use optimistic concurrency/transactions. Campaign metric formulas remain OPEN and are not produced by this API.

### Marketing overview

`GET /api/v1/marketing/overview?page=1&limit=20` is Admin/Marketing Manager only. Response is `{ "data": { "overview": { "engagement": { ... }, "intent": { ... }, "enquiries": { ... } } } }`. Engagement contains aggregate event counts, recent Website activity with safe associated Company/Contact names, and pagination. Intent lists authorized active Company profiles with score/classification/explainable signal evidence, or `known: false` for no signals. Manual activities and visitor/session identifiers are never returned. Enquiries are aggregate counts only. Website intent points/classifications follow the fixed table in Section 7.7; no campaign metrics or invented formulas are included.

## Task 11: tasks, notifications, dashboards, and reports

All endpoints below require an authenticated employee. Task list and notification list use bounded `page`/`limit` parameters, deterministic ordering, and authorization before totals. Admin sees organization records; Sales Managers see task workload assigned to active Sales Representatives; Representatives and Marketing Managers see their own Tasks. Task references are validated through their owning modules. Task priority is `Low`, `Medium`, or `High` (default `Medium`). Updates use `expectedRevision` and append TaskHistory.

- `GET /api/v1/tasks?page=1&limit=20&status=To%20Do&priority=Medium` lists scoped Tasks with filters.
- `POST /api/v1/tasks` creates a Task with title, due date, assignee, optional company/lead/campaign, and priority. Reps/Marketing Managers may assign only themselves; Sales Managers may assign active Sales Representatives; Admin may assign any active employee.
- `GET /api/v1/tasks/{taskId}` returns an authorized task and its history.
- `PATCH /api/v1/tasks/{taskId}` updates an active task with `expectedRevision`.
- `POST /api/v1/tasks/{taskId}/status`, `/completion`, and `/cancellation` perform revision-checked transitions.
- `GET /api/v1/notifications?page=1&limit=20` returns persistent notifications for the current recipient only; `POST /api/v1/notifications/{notificationId}/read` marks only that recipient's notification read.
- `GET /api/v1/dashboard?from={ISO-UTC}&to={ISO-UTC}` and `/api/v1/reports` return authorized dashboards/reports. Period ranges are capped at 366 days. Current-state totals and timestamp-based period activity are separate; the period does not reconstruct historical state. Marketing Managers receive no sales lead/contact/activity summaries.

Dashboard aggregates include authorized company/contact/lead counts, lead stage/source, workload, task status/priority/overdue counts, Buying Intent distribution, Website event period totals where permitted, campaign and non-removed membership counts by current status, and permitted enquiry counts. No revenue, conversion, attribution, or historical snapshot formulas are returned. Campaign membership counts are current-state values; event metrics are timestamp-based period activity. HTTP errors use the safe API error envelope.

Socket.IO authenticates an access token at connection time, restricts exact origins, and joins only the recipient's server-derived room. Notifications remain in MongoDB and clients reload them after reconnect; the socket carries a signal only. Connections are bounded by the access token lifetime and reconnect with a refreshed token.

## Companies: editing, assignment, and ownership history (Task 07B1)

These endpoints use the existing `{ data, meta? }` success envelope and `{ error: { code, message } }` error envelope. All company endpoints require an authenticated employee. Company response objects include `revision` for optimistic concurrency and omit normalized keys. Marketing Manager company reads remain safe profile projections; Marketing Managers cannot use mutation or ownership history endpoints.

### `PATCH /api/v1/companies/{companyId}`

Updates one or more company profile fields. `expectedRevision` is required and must be a positive JSON integer. At least one editable field is required. The body is strict; unknown and system-managed fields return `400 INVALID_REQUEST`.

Editable fields are `name`, `website`, `industry`, `location.country`, `location.state`, `location.city`, `size`, and `status`. Existing Task 07A enums and URL validation apply. Name changes use NFKC, trim, whitespace collapse, and lowercase duplicate normalization; website changes reuse the existing URL and IDN/DNS normalization.

Example request:

```json
{
  "expectedRevision": 3,
  "name": "North Star Jewellers",
  "website": "https://northstar.example",
  "location": { "country": "India", "state": "Gujarat", "city": "Surat" }
}
```

Success: `200 { "data": { "company": { "_id": "…", "name": "North Star Jewellers", "website": "https://northstar.example", "revision": 4 } } }` (the company object also contains its other profile fields and timestamps). Duplicate domain candidates take precedence over normalized-name candidates and return `409 DUPLICATE_COMPANY_CANDIDATES` with safely projected candidate profiles. The company being edited is excluded. Unrelated-only changes do not perform duplicate checks. Stale revisions return `409 VERSION_CONFLICT`; inaccessible records return safe `404 NOT_FOUND`.

### `PATCH /api/v1/companies/{companyId}/assignment`

Admin and Sales Manager only. Reassignment requires an active Sales Representative, a different owner, and a non-empty `reason` as required by the approved company workflow.

```json
{ "assignedRepId": "507f1f77bcf86cd799439011", "expectedRevision": 4, "reason": "Coverage realignment" }
```

Success: `200 { "data": { "company": { "_id": "…", "assignedRepId": "507f1f77bcf86cd799439011", "revision": 5 } } }`. Invalid/inactive/wrong-role or unchanged representatives return `400 INVALID_REQUEST`; stale revisions return `409 VERSION_CONFLICT`; inaccessible companies return `404 NOT_FOUND`. Company update and history append commit in one MongoDB transaction. Database exceptions use the centralized safe error response.

### `GET /api/v1/companies/{companyId}/ownership-history`

Returns chronologically ordered events with `_id` as a deterministic tie-breaker. Pagination follows the existing page convention (default page 1, limit 20; maximum limit 100):

```json
{
  "data": { "history": [{
    "previousRepresentative": null,
    "newRepresentative": { "id": "507f1f77bcf86cd799439011", "role": "Sales Representative" },
    "eventType": "INITIAL_ASSIGNMENT",
    "reason": null,
    "performedBy": { "id": "507f1f77bcf86cd799439012", "role": "Admin" },
    "createdAt": "2026-12-07T10:00:00.000Z"
  }] },
  "meta": { "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 } }
}
```

Only safe Identity projections (`id`, `role`) are returned. `reason` is `null` for initial assignment and records the required reason for reassignment. Admin and Sales Managers may read any company history; Sales Representatives may read full history only while currently assigned; Marketing Managers receive `403 FORBIDDEN`. An inaccessible company returns `404 NOT_FOUND` before the event repository is queried.

| Operation | Admin | Sales Manager | Sales Representative | Marketing Manager |
|---|---|---|---|---|
| Edit profile | All companies | All workspace companies | Assigned only | Denied |
| Reassign | All companies | All workspace companies | Denied | Denied |
| Read ownership history | All companies | All workspace companies | Currently assigned only | Denied |

#### Ownership history backfill

The backfill is controlled and never runs at application startup. Run it in apply mode before deploying the new mutation routes for legacy company records. From the repository root, first run `npm run companies:ownership-backfill --workspace=@marketpulse/api` for a dry run. Review `invalidReferences`; records with a missing creator/representative or a representative with the wrong role are reported and skipped. Apply valid entries with `npm run companies:ownership-backfill --workspace=@marketpulse/api -- --apply`. Optional batch sizing is supported, for example `-- --apply --batch-size=100`. A deterministic unique initial-event index makes reruns idempotent. The script initializes missing company `revision` values to 1 only in apply mode. It requires the configured MongoDB connection and creates no historical reassignment records.

The API is a transport boundary, not permission to bypass module ownership. Controllers handle HTTP concerns, validate request shape, establish the authorization context, call the owning module's application interface, and serialize results. Business rules and persistence access remain with the owning module. Cross-module behavior uses documented interfaces and events; controllers must not import arbitrary module repositories or Mongoose models.

## 2. Conventions (proposed)

All conventions in this section are candidates for approval during API contract definition. They are not existing implementation behavior.

### HTTP and resource conventions

- Use resource-oriented, plural, lowercase path segments (for example, `/companies`, `/leads`). Use nested paths only when the relationship is central to the operation.
- Use `GET` for reads; `POST` to create or initiate a non-idempotent operation; `PUT` for complete replacement where supported; `PATCH` for partial updates; and `DELETE` for a reversible removal/archive only when the resource's lifecycle contract permits it. Do not use `DELETE` to imply permanent deletion where history or dependencies must be preserved.
- Use JSON request and response bodies (`application/json`) for API resources. Document upload/download media types explicitly if/when file endpoints are designed. Reject unsupported request content types with `415 Unsupported Media Type` (proposed).
- Use `201 Created` for synchronous resource creation, `200 OK` for successful reads/updates with a body, `204 No Content` when a successful operation intentionally has no body, and `202 Accepted` for a durable asynchronous job request. Exact operation behavior remains endpoint-specific.
- Unknown routes return a safe JSON not-found error. Unsupported methods return a safe JSON `405 Method Not Allowed` and, where applicable, an `Allow` header. Exact error codes are OPEN.
- Use MongoDB ObjectIds serialized as strings in JSON for internal IDs. Do not expose database internals or rely on client-supplied identifiers as authorization.
- Represent timestamps as ISO 8601 UTC strings (for example, `2026-05-04T10:30:00.000Z`). Stored timestamps are UTC; employee timezone affects display, not API canonical time.
- Include `/api/v1` in all current API paths. A breaking contract change requires a versioning decision; compatibility and retirement policy are OPEN.

### Request validation and serialization

Validate path/query/body types, allowed values, lengths, and required fields before module execution; owning modules validate business invariants again. Ignore or reject unknown fields consistently once that policy is approved. Never mass-assign request objects directly into persistence models. Serialize only authorized, documented fields; omit secrets, password hashes, token values, MFA secrets, internal stack details, and fields the caller cannot access.

### Status code semantics

| Status | Proposed meaning |
|---|---|
| `400 Bad Request` | Malformed HTTP/JSON, invalid query/path syntax, or request that cannot be parsed. |
| `401 Unauthorized` | Missing, invalid, or expired authentication credentials; client may need to authenticate or refresh according to session policy. |
| `403 Forbidden` | Authenticated principal lacks permission for the operation. Do not disclose sensitive resource details. A concealed-resource `404` policy may be used only when explicitly standardized. |
| `404 Not Found` | Route/resource does not exist, or resource existence is intentionally concealed by an approved policy. |
| `409 Conflict` | Current state conflicts with the requested operation, including optimistic-concurrency conflict, duplicate membership, or invalid lifecycle transition. |
| `422 Unprocessable Content` | Parsed request is structurally valid but fails field or domain validation. Whether some validation failures use `400` instead is OPEN. |
| `429 Too Many Requests` | Rate limit exceeded; include `Retry-After` when available and safe. Thresholds are OPEN. |
| `500 Internal Server Error` | Unexpected server failure. Return a generic safe message and correlation ID; never return a stack trace or database detail. |
| `503 Service Unavailable` | Required local dependency or temporary subsystem is unavailable; disclose no secrets. Retry behavior depends on operation idempotency. |

### Consistent response envelopes (proposed)

Single resource:

```json
{
  "data": {
    "id": "<object-id>",
    "name": "Example record"
  }
}
```

Collection response before pagination shape is decided:

```json
{
  "data": [],
  "meta": {
    "requestId": "<correlation-id>"
  }
}
```

Paginated response (illustrative only; field names and cursor/offset choice are OPEN):

```json
{
  "data": [],
  "meta": {
    "page": "<proposed-pagination-metadata>",
    "requestId": "<correlation-id>"
  }
}
```

Error response:

```json
{
  "error": {
    "code": "<stable-machine-code>",
    "message": "A safe, user-facing explanation.",
    "requestId": "<correlation-id>",
    "details": []
  }
}
```

Validation `details` may identify field paths and safe messages, but must not echo secrets or sensitive submitted data. Exact envelope fields, code catalog, localization, and request ID header are OPEN.

## 3. Implemented Companies API (Task 07A)

These three routes are implemented under `/api/v1/companies`. They require `Authorization: Bearer <access-token>` and return JSON. Responses use `{ data: ... }`; errors use `{ error: { code, message } }`. Request IDs are also returned in `X-Request-Id`. Unknown fields are rejected.

### `POST /api/v1/companies`

Creates a company. Admin and Sales Manager must provide `assignedRepId`; Sales Representatives are assigned to themselves and may not supply it. The assigned user must be active and have role `Sales Representative`. Marketing Managers receive `403 FORBIDDEN`.

Request fields: `name` (required, 1–200 chars), `website` (optional, max 2048 chars), `industry` (optional, max 100), `location` (optional object with `country`, `state`, `city`, each max 100), `status` (`Prospect` | `Customer` | `Inactive`, default `Prospect`), `size` (`Small` | `Medium` | `Large`), and `assignedRepId` (ObjectId string when permitted). Client fields such as `_id`, `createdById`, timestamps, and normalized keys are rejected.

Success (`201`): `{ "data": { "company": { "_id": "<id>", "name": "Example Co", "website": "https://example.com", "status": "Prospect", "assignedRepId": "<id>", "createdById": "<id>", "createdAt": "<utc>", "updatedAt": "<utc>" } } }` (optional fields are omitted when absent). Duplicate candidates return `409` with code `DUPLICATE_COMPANY_CANDIDATES` and `{ data: { candidates: [...] } }`; candidates contain only `_id`, name, website, industry, location, and status. No company is created. Invalid fields or invalid/inactive assignment return `400 INVALID_REQUEST`.

### `GET /api/v1/companies`

Lists companies. Query parameters: `page` (default 1), `limit` (default 20, maximum 100), `search` (1–100 chars), `status`, `size`, `industry`, `country`, `assignedRepId`, `sortBy` (`name` | `createdAt` | `status` | `size` | `industry`, default `createdAt`), and `sortOrder` (`asc` | `desc`, default `desc`). Page is bounded to 1,000,000. Search uses a literal, escaped substring against normalized company name or normalized domain. Sorting adds `_id` in the same direction as a deterministic tie-breaker. Invalid values and unknown query fields return `400 INVALID_REQUEST`. `assignedRepId` filtering is available only to Admin and Sales Manager.

Success (`200`): `{ "data": { "companies": [...] }, "meta": { "pagination": { "page": 1, "limit": 20, "total": 0, "totalPages": 0 } } }`. Authorization scope is applied before listing and counting.

### `GET /api/v1/companies/{companyId}`

Reads one company by a 24-character ObjectId. Invalid IDs return `400 INVALID_REQUEST`; missing or out-of-scope records return the same safe `404 NOT_FOUND` response. A Marketing Manager receives company profile fields but no `assignedRepId` or `createdById`.

### Roles, normalization, and duplicate policy

| Role | List/read scope | Create | Assignment |
|---|---|---|---|
| Admin | All companies | Yes | Any active Sales Representative |
| Sales Manager | All sales companies | Yes | Any active Sales Representative |
| Sales Representative | Companies assigned to own user ID | Yes | Automatically self |
| Marketing Manager | Company profile fields | No | No ownership fields in response |

Names use Unicode NFKC, trim, collapse internal whitespace, and lowercase; punctuation is preserved. Website values accept HTTP/HTTPS URLs with or without a scheme, preserve a cleaned URL separately, and derive a lowercase IDN-to-ASCII domain key without a leading `www.` or trailing DNS dot. Domain matching takes precedence over exact normalized-name matching. Duplicate checks include all companies in the caller's authorized company scope (there is no archive field in this task); Sales Representatives are scoped to their own assigned records to avoid disclosing inaccessible company existence. Checks return safe candidates for human review and never merge or overwrite. The check is application-level and is not a database-enforced concurrency guarantee; there are no unique name/domain indexes.

Implemented Company operations are create, list, and detail only. Update, reassignment, archive/reactivation, deletion, merge, contacts, and all other Company workflows remain unimplemented.

## 4. Authentication and session lifecycle

Authentication is Admin-provisioned; public self-registration is not available. Passwords are stored only as bcrypt hashes. Access tokens are short-lived JWTs; refresh credentials rotate, are bound to revocable server-side sessions, and are protected against replay. Reuse detection revokes the affected token family/session and emits a security event. Multiple-device sessions are supported. Token lifetimes, inactivity rules, password reset expiry, and detailed payloads remain OPEN.

Separate access-token API authorization from refresh-session handling:

- Protected resource requests authenticate an access token and then perform role **and** record-level authorization. Token validity alone grants no record access.
- Refresh uses a session-bound rotating refresh credential. On success, invalidate/rotate the previous credential atomically enough to prevent concurrent reuse from creating multiple valid descendants; exact race behavior is OPEN.
- Logout revokes the current server-side session; account deactivation and security events may revoke sessions as required by the owning Identity module. A session management endpoint, if exposed, may affect only the authenticated user's own sessions unless the architecture explicitly authorizes an Admin operation.
- Admin MFA is mandatory; authenticator-app MFA for other employees is optional. Enrollment, challenge, recovery, and reset payloads need a reviewed contract. MFA recovery is auditable; exact procedure is OPEN.

### Cookie, CSRF, and cross-tab coordination

If refresh credentials are carried in cookies, they must be `HttpOnly`; cookie transport, `Secure`/`SameSite` values, path/domain, and access-token transport must be finalized in the API/security contract rather than guessed here. Cookie-authenticated state-changing requests require CSRF protection using the approved signed double-submit approach, with origin checks as applicable. Do not treat CORS as a substitute for CSRF protection.

The browser must detect Web Locks API support before automatic cross-tab refresh coordination. Web Locks API is REQUIRED for this behavior. If unsupported, fail safely and require a fresh authentication path; do not silently fall back to another coordination mechanism. BroadcastChannel may communicate non-sensitive coordination events only. Never broadcast access tokens, refresh tokens, CSRF secrets, or other credentials. Do not put credentials in URLs, logs, or API error bodies.

### Proposed authentication/session endpoint inventory

Paths and payload schemas are proposals; detailed contracts and exact MFA/reset flow remain OPEN.

| Method | Proposed path | Purpose | Access expectation | Priority / schema status |
|---|---|---|---|---|
| `POST` | `/api/v1/auth/login` | Authenticate an invited/active employee and establish session/token flow. | Public entry point with abuse protection; account role/record access does not bypass later authorization. | P0; payload OPEN |
| `POST` | `/api/v1/auth/refresh` | Rotate refresh credential and issue new short-lived access credential. | Valid session credential plus CSRF protection when cookie-based. | P0; cookie/token contract OPEN |
| `POST` | `/api/v1/auth/logout` | Revoke current session and clear applicable client credential. | Authenticated session; idempotent behavior recommended. | P0; response OPEN |
| `GET` | `/api/v1/auth/sessions` | List current employee's active sessions/devices. | Authenticated user; own sessions only. | P0; fields OPEN |
| `DELETE` | `/api/v1/auth/sessions/{sessionId}` | Revoke a selected session. | Authenticated owner; Admin exceptional access must not be inferred. | P0; path/payload OPEN |
| `POST` | `/api/v1/auth/password-reset-requests` | Start approved password-reset flow. | Public entry with abuse protection and non-enumerating response. | P0; exact flow OPEN |
| `POST` | `/api/v1/auth/password-resets` | Complete reset with single-use proof. | Valid reset proof; revocation policy applies. | P0; payload OPEN |
| `POST` / `DELETE` | `/api/v1/auth/mfa/...` | Enroll, verify, or remove MFA as allowed by reviewed policy. | Authenticated user with step-up proof; Admin MFA requirement cannot be bypassed. | P0; exact subpaths/payload OPEN |

## 4. Authorization model

Backend authorization is authoritative. Every operation requires both a role permission and a record-level access decision from the owning module. Hiding a button or route in React is usability only. Search, filters, aggregates, dashboard data, exports, asynchronous jobs, Socket.IO rooms, and files must apply equivalent boundaries. Denials must not leak inaccessible record contents. Background jobs use explicit constrained service identities, not an implicit Admin.

The following matrix summarizes only the architecture's stated scope. “Authorized scope” still requires per-record checks; blank/limited cells do not imply newly granted permissions. Endpoint-level policy details must be documented as part of implementation.

| Capability | Admin | Sales Manager | Sales Representative | Marketing Manager |
|---|---|---|---|---|
| Employee accounts and roles | Manage employees and roles | Cannot create employee accounts or change employee roles | No employee administration authority stated | No employee administration authority stated |
| Organization-wide records/analytics | Complete access | Sales operations and team/conversion monitoring within authorized scope | Assigned companies and authorized related records | Campaign analytics and relevant company/contact read access |
| Companies and ownership | Complete access | Assign/manage sales operations | Assigned companies | Select target companies; read relevant company information |
| Contacts | Complete access | Within sales operations/authorized scope | Authorized records through company access | Relevant company/contact read access |
| Leads | Complete access | Manage/assign sales leads and monitor conversion | Manage assigned leads | No sales lead management |
| Campaigns | Complete access | No campaign permission beyond explicit policy is inferred | No campaign permission beyond explicit policy is inferred | Manage campaigns/target audiences, select targets, monitor campaign analytics |
| Tasks | All tasks | Team tasks and assignment/reassignment | Personal tasks; cannot assign to other employees | Personal tasks only |
| Security/system/integrations | Administration | No administrative permission beyond explicit policy is inferred | No administrative permission beyond explicit policy is inferred | No administrative permission beyond explicit policy is inferred |

The Sales Manager may not reset employee credentials (architecture). The API must not invent additional capabilities from a broad role label. Detailed policy matrix is a required implementation artifact.

## 5. Standard request and response formats

The JSON envelopes and status meanings in Section 2 are proposed conventions. For any list endpoint, a successful empty result returns an empty `data` array, not an error. For an asynchronous operation, return a job/resource reference only after its persistence behavior is defined. Use `409` for a stale version/precondition or uniqueness race, but do not return internal key/index names.

For validation failures, distinguish parse/syntax failures (`400`) from semantically invalid fields (`422`) as proposed. Authentication failures use `401`; an authenticated caller who lacks permission receives a safe `403` or an explicitly standardized concealed-resource `404`. Do not include stack traces, database errors, internal paths, token values, secrets, or sensitive record details. Include a correlation ID in logs and safe error responses.

## 6. Pagination, filtering, sorting, and search

Search, filters, and pagination are required P0 capabilities, but pagination strategy and response shape are DEFERRED in the architecture. No proposal below resolves that decision.

| Approach | Advantages | Trade-offs / suitable use |
|---|---|---|
| Offset/page (`page`, `pageSize`) | Simple UI navigation and direct page jumps. | Large offsets can cost more; concurrent inserts/deletes can shift rows between pages. |
| Cursor/keyset | Stable continuation for chronologically ordered or large changing sets; avoids large skip offsets. | Requires a deterministic sort and opaque cursor; arbitrary page jumps are not natural. |

**Proposed common behavior:** validate page size and cap it with a limit chosen before implementation; use a deterministic tie-breaker (typically identifier) for stable ordering; whitelist sortable fields; reject unsupported filters/sorts with a safe validation error; trim/normalize search text according to approved normalization rules; and return empty results normally. Exact page-size maximum, field names, filter grammar, search ranking/suggestions, and stable snapshot semantics are OPEN. The chosen pagination method may differ by endpoint only if its contract is explicit and consistent for that resource.

Global search covers Companies, Contacts, Leads, Tasks, and Campaigns, with backend authorization applied to every result. P0 includes basic search and filters. Advanced search productivity (recent searches/records, keyboard shortcuts, Ctrl+K Command Palette) is P1. Employee search history is private and clearable; saved filters/views remain DEFERRED. Do not expose cross-role or inaccessible-record snippets through suggestions or counts.

## 7. P0 endpoint inventory (proposed)

All paths below are proposals. They define resource coverage, not approved final names or payloads. Request/response schemas are **OPEN** unless the row only references fixed values/invariants in the architecture. Use the table's module access expectations plus Section 4; do not infer permission from a method/path alone. The inventory intentionally excludes P1/P2 endpoints.

### 7.1 Authentication and session management

The proposed authentication/session endpoints and access expectations are listed in Section 3. They cover login, refresh rotation, logout/revocation, the employee's own sessions, password reset, and MFA flows. No public registration endpoint is defined.

### 7.2 User management

| Method | Proposed path | Purpose | Role/access expectation | Priority / schema status |
|---|---|---|---|---|
| `GET` | `/api/v1/users` | List employees for authorized administration/assignment workflows. | Admin organization-wide; others only if a specific workflow permits the minimum necessary directory view. | P0; filters/fields OPEN |
| `POST` | `/api/v1/users` | Admin-provision an employee account/invitation. | Admin only. Sales Manager cannot create accounts. | P0; invitation payload OPEN |
| `GET` | `/api/v1/users/{userId}` | Read permitted employee details. | Admin; other access only as needed for assignment and authorized by policy. | P0; serialized fields OPEN |
| `PATCH` | `/api/v1/users/{userId}` | Update permitted profile/role/status fields. | Admin role administration; self-service field scope OPEN. | P0; field-level policy OPEN |
| `POST` | `/api/v1/users/{userId}/deactivation` | Deactivate account and revoke sessions safely. | Admin; protect last viable Admin. | P0; payload OPEN |

### 7.3 Companies

| Method | Proposed path | Purpose | Role/access expectation | Priority / schema status |
|---|---|---|---|---|
| `GET` | `/api/v1/companies` | List/search/filter accessible companies. | Admin and Sales Manager all; Sales Representative assigned records; Marketing Manager profile fields without ownership metadata. | **Implemented (Task 07A)**; page pagination and query schema in Section 3 |
| `POST` | `/api/v1/companies` | Create company and return duplicate candidates for human review. | Admin, Sales Manager, Sales Representative; Marketing Manager denied. | **Implemented (Task 07A)**; fields, assignment rules, and conflict response in Section 3 |
| `GET` | `/api/v1/companies/{companyId}` | Read company profile under record scope. | Admin/Sales Manager all; Sales Representative assigned records; Marketing Manager profile projection. | **Implemented (Task 07A)** |
| `PATCH` | `/api/v1/companies/{companyId}` | Update permitted company fields with `expectedRevision`. | Admin/Sales Manager all workspace companies; Sales Representative assigned only; Marketing Manager denied. | **Implemented (Task 07B1)** |
| `PATCH` | `/api/v1/companies/{companyId}/assignment` | Reassign company and append ownership history in a transaction. | Admin/Sales Manager only; existing leads are not modified. | **Implemented (Task 07B1)** |
| `GET` | `/api/v1/companies/{companyId}/ownership-history` | Read immutable, paginated ownership history. | Admin/Sales Manager any workspace company; assigned Sales Representative; Marketing Manager denied. | **Implemented (Task 07B1)** |
| `GET` | `/api/v1/companies/{companyId}/lifecycle-history` | Read immutable archive/reactivation events. | Admin/Sales Manager any workspace company; assigned Sales Representative; Marketing Manager denied. | **Implemented (Task 07-Final)** |
| `GET` | `/api/v1/companies/sales-representatives` | List active representative IDs and emails for assignment controls. | Admin/Sales Manager only. | **Implemented (Task 07-Final)** |
| `POST` | `/api/v1/companies/{companyId}/archive` | Archive company and append lifecycle audit event atomically. | Admin/Sales Manager only. Requires `expectedRevision`. | **Implemented (Task 07-Final)** |
| `POST` | `/api/v1/companies/{companyId}/reactivation` | Reactivate company and append lifecycle audit event atomically. | Admin/Sales Manager only. Requires `expectedRevision`. | **Implemented (Task 07-Final)** |
| `GET` | `/api/v1/companies` (`archiveStatus`) | Filter active (default), archived, or all companies. | Same role/record scope as company list. Archived/all filters are manager-only. | **Implemented (Task 07-Final)** |

Company archive state is separate from the Prospect/Customer/Inactive business status. Archived records remain readable to roles with record access, but profile edits and reassignment are blocked until reactivation. There is no permanent-delete endpoint; dependencies are not currently implemented, and permanent deletion is outside this task.

Company merge is P1 and omitted from this P0 inventory.

### 7.4 Contacts

| Method | Proposed path | Purpose | Role/access expectation | Priority / schema status |
|---|---|---|---|---|
| `GET` | `/api/v1/companies/{companyId}/contacts` | List contacts inherited through authorized company scope. | Admin; authorized sales access; Marketing Manager read-only relevant contacts. | P0; pagination OPEN |
| `POST` | `/api/v1/companies/{companyId}/contacts` | Create contact and check normalized-email duplicates. | Authorized contact-management roles; exact create matrix OPEN. | P0; fields OPEN |
| `GET` | `/api/v1/contacts/{contactId}` | Read contact if its company is accessible. | Role plus parent-company access. | P0; projection OPEN |
| `PATCH` | `/api/v1/contacts/{contactId}` | Update allowed contact fields. | Role plus parent-company access. | P0; fields OPEN |
| `POST` | `/api/v1/contacts/{contactId}/transfers` | Move contact after authorization, consistency checks, and history recording. | Authorized role; exact policy and handling of existing Leads OPEN. | P0; payload OPEN |
| `POST` | `/api/v1/contacts/{contactId}/archive` | Archive contact while retaining dependencies/history. | Authorized contact-management roles; exact matrix OPEN. | P0; response OPEN |
| `POST` | `/api/v1/contacts/{contactId}/reactivation` | Reactivate archived contact. | Authorized contact-management roles; exact matrix OPEN. | P0; response OPEN |

Contact merge is P1 and omitted from this P0 inventory.

### 7.5 Leads

| Method | Proposed path | Purpose | Role/access expectation | Priority / schema status |
|---|---|---|---|---|
| `GET` | `/api/v1/leads` | List/search/filter accessible leads by stage, owner, or company. | Admin organization-wide; Sales Manager sales/team scope; Sales Representative assigned/authorized leads. Marketing Manager has no sales lead management. | P0; filters/pagination OPEN |
| `POST` | `/api/v1/leads` | Create lead, default owner from current company owner, validate primary-contact company, flag likely duplicates. | Admin/Sales Manager or authorized Sales Representative within scope; exact matrix OPEN. | P0; fields OPEN |
| `GET` | `/api/v1/leads/{leadId}` | Read accessible lead. | Role plus record access. | P0; fields OPEN |
| `PATCH` | `/api/v1/leads/{leadId}` | Update permitted lead fields with concurrency protection. | Role plus lead access; Sales Representatives limited to assigned leads. | P0; fields OPEN |
| `POST` | `/api/v1/leads/{leadId}/stage-transitions` | Request validated stage change and audit it. | Authorized sales roles; exact transition policy OPEN. | P0; allowed stages fixed, transition schema OPEN |
| `POST` | `/api/v1/leads/{leadId}/reassignments` | Explicitly reassign lead independently of Company ownership. | Authorized sales roles; exact matrix OPEN. | P0; payload/history requirements OPEN |

### 7.6 Activities and website tracking

Task 09 manual Activity operations remain implemented. Sources are `Manual` and `Website`; the endpoints below expose Manual activities only. Task 10 Website ingestion, reviewed association, restricted Marketing feed, and Buying Intent are documented in the Task 10 contract above and the routes below.

| Method | Path | Behavior |
|---|---|---|
| `GET` | `/api/v1/activities` | Search and paginate manual activities. Filters: `companyId`, `contactId`, `leadId`, `type` (`Call`, `Meeting`, `Email`, `Note`, `Task`), `status` (`Pending`, `Completed`, `Cancelled`), and `bucket` (`upcoming`, `overdue`, `completed`, `cancelled`). Search matches title/description. Sorts: `occurredAt`, `dueAt`, `createdAt`. Page defaults to 1, limit 20, maximum 100. |
| `POST` | `/api/v1/activities` | Create a manual activity with required `companyId`, `type`, and `title`; optional `contactId`, `leadId`, `description`, `dueAt`, `occurredAt`, and (Admin/Sales Manager only) `responsibleUserId`. Task requires `dueAt` and starts Pending. Call/Meeting/Email/Note are recorded Completed with current actor/time. Representative creators are assigned to themselves. Admin/Manager owner defaults to the Company's current Sales Representative if not supplied. |
| `GET` | `/api/v1/activities/{activityId}` | Read a manual activity and its append-only lifecycle history, subject to role and associated-record scope. Website records are not exposed through this manual API. |
| `PATCH` | `/api/v1/activities/{activityId}` | Update `title`, `description`, or Task `dueAt`; requires `expectedRevision`. Only Pending activities may be edited. |
| `POST` | `/api/v1/activities/{activityId}/completion` | Complete a Pending activity; requires `expectedRevision`. Stores completion time and actor and appends history. |
| `POST` | `/api/v1/activities/{activityId}/cancellation` | Cancel a Pending activity; requires `expectedRevision`. Stores cancellation time and actor and appends history. |
| `GET` | `/api/v1/companies/{companyId}/activities` | Paginated manual Company timeline. |
| `GET` | `/api/v1/contacts/{contactId}/activities` | Paginated manual Contact timeline. |
| `GET` | `/api/v1/leads/{leadId}/activities` | Paginated manual Lead timeline. |

Admin and Sales Manager have workspace-wide manual sales activity access. Sales Representatives see activities for currently authorized records and may mutate only their own activities. Marketing Managers have no Manual Activity access. Inaccessible records use safe `404 NOT_FOUND`; invalid requests return `400 INVALID_REQUEST`; stale revisions return `409 VERSION_CONFLICT`; attempts to mutate terminal activities return `409 INVALID_TRANSITION`. Activities require one Company and optional same-Company Contact/Lead; archived and inaccessible associations are rejected at create time. Ownership and associations cannot be edited. No permanent delete operation exists. Overdue means `status=Pending` and `dueAt` earlier than the current UTC time. Manual activities are never sent to Buying Intent.

### 7.7 Buying Intent

| Method | Proposed path | Purpose | Role/access expectation | Priority / schema status |
|---|---|---|---|---|
| `GET` | `/api/v1/companies/{companyId}/buying-intent` | Read backend-calculated score/classification and timestamped signal evidence. | Same authorization as company; no client-computed score accepted. | Implemented; derived from eligible Website Activity |
| `GET` | `/api/v1/analytics/buying-intent` | Proposed broader intent aggregation. | Role and record scope required. | Deferred; aggregation response OPEN |

The scoring points, cap, bands, session-repeat rule, and exclusion of manual activities are fixed in `ARCHITECTURE.md`. The Company endpoint derives results from eligible deduplicated Website Activity and returns contributing signal timestamps; unknown engagement is not Low intent.

### 7.8 Campaigns and CampaignAccounts

| Method | Proposed path | Purpose | Role/access expectation | Priority / schema status |
|---|---|---|---|---|
| `GET` | `/api/v1/campaigns?page=1&limit=20` | List campaigns. | Admin/Marketing Manager only. | Implemented |
| `POST` | `/api/v1/campaigns` | Create Draft campaign with targeting criteria. | Admin/Marketing Manager only. | Implemented; strict schema |
| `GET` | `/api/v1/campaigns/{campaignId}` | Read campaign, member states, history, and pagination. | Admin/Marketing Manager only. | Implemented |
| `PATCH` | `/api/v1/campaigns/{campaignId}` | Update Draft name, description, or targeting criteria with expected revision. | Admin/Marketing Manager only. | Implemented |
| `GET` | `/api/v1/campaigns/{campaignId}/targets` | Preview matches from industry, location, intent classification, and company size. | Admin/Marketing Manager only; Company access checked. | Implemented; read-only |
| `POST` | `/api/v1/campaigns/{campaignId}/members` | Manually select matching companies. | Admin/Marketing Manager only. | Implemented; unique membership |
| `PATCH` | `/api/v1/campaigns/{campaignId}/members/{companyId}` | Update a member's validated status with expected revision. | Admin/Marketing Manager only. | Implemented |
| `DELETE` | `/api/v1/campaigns/{campaignId}/members/{companyId}` | Soft-remove a member with expected revision; retain history. | Admin/Marketing Manager only. | Implemented |
| `POST` | `/api/v1/campaigns/{campaignId}/activation` | Activate a Draft campaign. | Admin/Marketing Manager only. | Implemented |
| `POST` | `/api/v1/campaigns/{campaignId}/completion` | Complete an Active campaign. | Admin/Marketing Manager only. | Implemented |
| `POST` | `/api/v1/campaigns/{campaignId}/reopenings` | Reopen a Completed campaign with recorded reason. | Admin only. | Implemented |

Automatic website campaign attribution is excluded. Campaign metric formulas remain OPEN; do not encode invented formulas in this API contract.

### 7.9 Tasks

| Method | Proposed path | Purpose | Role/access expectation | Priority / schema status |
|---|---|---|---|---|
| `GET` | `/api/v1/tasks` | List accessible tasks with status, due-date, and assignee filters. | Admin all; Sales Manager team scope; Sales Representative personal; Marketing Manager personal only. | P0; filters/pagination OPEN |
| `POST` | `/api/v1/tasks` | Create task with assignee, due date, priority, and optional accessible business references. | Admin; Sales Manager may assign team tasks; Sales Representative/Marketing Manager personal tasks only. | P0; field schema/priority levels OPEN |
| `GET` | `/api/v1/tasks/{taskId}` | Read accessible task. | Role plus task/assignee scope. | P0; response OPEN |
| `PATCH` | `/api/v1/tasks/{taskId}` | Update permitted fields, assignment/due date/status, and trigger reminder recalculation as needed. | Admin all; Sales Manager team tasks; Sales Representative personal tasks; Marketing Manager personal tasks. | P0; field policy OPEN |
| `POST` | `/api/v1/tasks/{taskId}/completion` | Complete task and cancel pending reminders. | Same task access rules. | P0; payload OPEN |
| `POST` | `/api/v1/tasks/{taskId}/cancellation` | Cancel task and cancel pending reminders. | Same task access rules. | P0; payload OPEN |

P1 dependency, recurrence, templates, comments, mentions, and attachment endpoints are intentionally not included.

### 7.10 Notifications

| Method | Proposed path | Purpose | Role/access expectation | Priority / schema status |
|---|---|---|---|---|
| `GET` | `/api/v1/notifications` | List current user's persistent notifications, optionally by read state. | Authenticated user only; recipient scoped. | P0; pagination/filters OPEN |
| `PATCH` | `/api/v1/notifications/{notificationId}` | Mark own notification read/unread. | Recipient only. | P0; payload OPEN |
| `POST` | `/api/v1/notifications/read-all` | Mark current user's notifications read. | Authenticated user; own records only. | P0; payload/response OPEN |

### 7.11 Dashboard and analytics

| Method | Proposed path | Purpose | Role/access expectation | Priority / schema status |
|---|---|---|---|---|
| `GET` | `/api/v1/dashboard` | Load role-specific dashboard data and authorized alerts. | Authenticated role; every record/aggregate scoped to that role. | P0; widgets/metrics schema OPEN |
| `GET` | `/api/v1/analytics/sales` | Core sales pipeline/conversion analytics. | Admin organization-wide; Sales Manager team/sales scope; Sales Representative authorized scope; Marketing access not assumed. | P0; metric formulas/response OPEN |
| `GET` | `/api/v1/analytics/marketing` | Core campaign performance/marketing analytics. | Admin; Marketing Manager authorized campaign/company scope. | P0; campaign metric definitions OPEN |
| `GET` | `/api/v1/analytics/buying-intent` | Intent overview; see Section 7.7. | Role-scoped; no inaccessible-record counts/snippets. | P0; metric schema OPEN |

Dashboard refresh behavior is initial load, 60-second polling, Socket.IO updates, manual refresh, last-updated/stale/error states, reduced/paused inactive-tab polling, and synchronization after reconnect. Dashboard date filters are Today, Last 7 days, Last 30 days, This month, Last month, This quarter, and custom range. Period comparisons and alert thresholds follow the architecture; no campaign metric formula or numeric threshold is invented here.

### 7.12 Global search

| Method | Proposed path | Purpose | Role/access expectation | Priority / schema status |
|---|---|---|---|---|
| `GET` | `/api/v1/search` | Search Companies, Contacts, Leads, Tasks, and Campaigns with authorized results only. | Authenticated user; same record-level boundaries as direct reads. | P0 basic search; query/filter schema OPEN |

Advanced search productivity such as saved filters/views, recent search history APIs, and Command Palette-specific behavior is P1 or deferred as described in the architecture. Do not expose unauthorized snippets, totals, or autocomplete suggestions.

## 8. Workflow and integrity requirements at the API boundary

## Task 08 implementation notes

The Contacts and Leads endpoints in Sections 7.4–7.5 are implemented with the Task 08 defaults in [ADR-008](adr/ADR-008-contacts-leads-task-08.md). Contact profile writes use expected revisions. Email duplicate lookup uses NFKC, trim, and lowercase and returns only candidates whose company is accessible to the caller; no email uniqueness constraint is imposed. Contact transfer requires Admin or Sales Manager, a reason, an accessible active destination company, and no Lead reference. Contact archive/reactivation preserve history.

Lead source is required free text up to 100 characters. New Lead owner comes from the current Company representative; company ownership reassignment does not update existing Leads. Duplicate company/contact pairs set `duplicateReview` for human follow-up; leads are never merged. Lead update does not change ownership; use the reassignment endpoint, which requires Admin or Sales Manager, an active Sales Representative, a reason, and appends ownership history. Any listed stage is permitted from a nonterminal stage; Converted and Lost are terminal. Every stage transition records a reason and history. `estimatedValue` is a non-negative JSON number; currency and precision conventions remain open.

## Task 09 Sales Pipeline implementation

`GET /api/v1/leads` supports an optional `assignedRepId` filter in addition to its existing `stage`, `companyId`, `search`, and pagination parameters. Admin and Sales Manager may apply this filter. A Sales Representative who supplies it is denied; their rows and totals remain scoped to their own assigned Leads. Marketing Managers cannot list Leads. The pipeline UI groups paginated Lead query results by the seven existing Lead stages and displays each authorized stage count; it does not persist a second stage value or create a Deal/Opportunity resource. It uses the existing Lead detail API and `POST /api/v1/leads/{leadId}/stage-transitions` with `expectedRevision` and a required reason. Existing terminal-stage restrictions and append-only Lead history apply.

The approved manual Activity contract is recorded in [ADR-009](adr/ADR-009-activities-task-09.md) and specified in Section 7.6. Task 10 Website behavior is documented above.

The controller validates transport shape; the owning module makes the business decision and accesses its own persistence. Cross-module references use module interfaces. The API must preserve these workflows:

| Workflow | Required behavior / owning boundary |
|---|---|
| Company create/update | Companies module normalizes website/domain then name fallback for duplicate candidates; surface matches for human review and avoid silent overwrite. |
| Company reassignment | Companies module records old/new owner, actor, timestamp, and reason. Do not change existing Lead assignments. New Leads default to current company owner. |
| Contact transfer | Contacts validates authorization and destination Company, records actor/time/reason, and coordinates with Leads to preserve primary-contact/company consistency. Conflict handling is OPEN. |
| Lead create/update | Leads validates Company, primary Contact same-company relationship, assignee, stage, and duplicate warning. Duplicate Leads are never auto-merged. |
| Website event ingestion | Activities validates `source=website`, visitor/session/event identity, and eligible type; idempotency must be applied before scoring or other side effects. IP alone cannot associate identity. |
| Intent scoring | Buying Intent backend logic is authoritative, applies only fixed eligible website signals, caps at 100, and awards repeat visit once per distinct visitor session. Never accept a client score. |
| Campaign targeting | Campaigns previews criteria matches, then records explicit manual member selection. Changing company attributes/intent flags a review; membership is not silently removed. |
| Campaign membership | Unique `(campaignId, companyId)`; handle duplicate-key races as a safe conflict. Membership status changes are validated and recorded. Removal retains history/analytics. |
| Campaign lifecycle | Draft → Active → Completed; reopening a completed campaign is Admin-only with reason. Attribution remains manual. |
| Task assignment/reminders | Tasks applies role and record access, validates referenced records, derives overdue from due date, and persists/removes scheduled reminders on due-date/status changes. |
| Notifications | Persist in MongoDB and scope list/read operations to recipient. Socket.IO delivery is authenticated, user-scoped, and recoverable from persistent records. |

Use a database transaction for multi-document operations that require atomicity (for example, merge/history and business change/outbox writes). Use idempotency/deduplication for retried requests/events and external side effects. Exact transaction boundaries, API idempotency-key contract, and conflict payloads remain OPEN. Return safe conflict/validation responses without exposing database internals.

## 9. API security requirements

These are approved design requirements or proposed implementation controls, not claims of implemented security:

- Authenticate protected REST and Socket.IO connections. Authorize each operation by role and record; re-check access in background jobs and exports.
- Validate and bound request bodies, parameters, upload type/size, and filter complexity. Sanitize/serialize output safely; do not render stored user input as trusted markup.
- Apply signed double-submit CSRF protection to cookie-authenticated state changes, plus restrictive CORS origin policy. Exact allowed origins and cookie attributes are OPEN; do not use wildcard credentialed CORS.
- Rate-limit login, refresh, password reset, anonymous tracking, and expensive search/report operations. Thresholds and policies are OPEN.
- Use secure headers and CSP. Do not put tokens in URLs or broadcast credentials between tabs. Never log passwords, access/refresh tokens, MFA secrets, API keys, or unnecessary personal data.
- Use safe, centralized errors and correlation IDs. Do not expose stack traces, database errors, filesystem paths, secrets, or inaccessible record details.
- Record security-sensitive and important business operations in append-only audit/history, with actor, timestamp, action, target, and safe outcome details.
- Restrict file upload/download to authorized records; use generated storage names and prevent path traversal. File size/type limits and supported formats are OPEN.
- Optional integration API keys are scoped and revocable. Verify inbound webhook signatures and replay protections; make outbound delivery idempotent and persist delivery history. Exact API-key and signature contracts are OPEN.
- Encryption at rest for sensitive local MongoDB data and stored files is required; implementation method is OPEN. TLS is required at network boundaries where deployed.

## 10. Realtime and background processing boundaries

REST is the normal request/response interface. Socket.IO is limited to authenticated, per-user low-latency notification delivery. MongoDB is the persistent source for notification state; reconnecting clients synchronize missed notices from REST/persistent records. A socket event is not proof that a notification was durably delivered or read.

Persistent jobs handle due reminders and other approved asynchronous work. Job records/claims must survive restarts, use bounded retries, expose terminal failures, and be safe to redrive. Reminder creation/recalculation/cancellation follows the Tasks module rules. Worker identity is constrained and it calls owning module interfaces rather than writing across module collections.

Use a local outbox/equivalent reliable event record when a state change must be coupled to later side effects. Store the business change and event atomically where possible, publish asynchronously, and make consumers idempotent. This is an internal Modular Monolith mechanism; it does not introduce brokers, microservices, or distributed transactions.

## 11. OpenAPI and Swagger standards

OpenAPI 3.0 / Swagger is approved for API contract documentation. The specification's location, hosting route, and generation/validation scripts do not exist in the inspected repository and remain undecided; do not invent a Swagger URL.

When implementation begins, document:

- `/api/v1` paths, operation IDs, summary, tags aligned to owning business modules, HTTP methods, status codes, and whether an operation is P0/P1/P2.
- Security schemes and refresh/CSRF behavior without embedding real credentials. Distinguish public tracking/login operations from protected employee operations.
- Reusable request/response schemas, pagination metadata, shared error definitions, enums, nullable/optional fields, UTC date formats, ObjectId string formats, and idempotency behavior.
- Path/query/header parameters, validation constraints, filtering/sorting semantics, rate-limit responses, upload media types/limits when approved, and role plus record access expectations.
- Examples with synthetic data only. Do not include secrets, personal information, or claims of runtime behavior not verified.

Keep OpenAPI synchronized with implementation in the same change/review. Use contract tests to verify representative success/error responses, authorization boundaries, and documented schemas. CI should validate the OpenAPI document and compare implementation responses against it; the exact tooling and release gate are OPEN. A documented endpoint is not evidence that it is implemented.

## 12. Approved API requirements and open decisions

### Approved API requirements

- Express/Node.js REST API under `/api/v1`, JavaScript throughout, inside one Modular Monolith.
- OpenAPI 3.0 / Swagger as the API documentation standard.
- Backend is authoritative for role plus record-level authorization; frontend route/control hiding is not a security boundary.
- Admin-provisioned users; no public self-registration; four approved roles and their stated access boundaries.
- JWT short-lived access tokens, rotating refresh tokens, reuse detection, revocable multi-device sessions, mandatory Admin MFA, optional employee authenticator MFA.
- Signed double-submit CSRF protection where cookie-authenticated state changes apply; Web Locks API required for automatic cross-tab refresh; unsupported Web Locks must fail safely; BroadcastChannel must never carry credentials.
- Centralized request validation/error handling, safe responses, rate limiting/security controls, idempotency for side effects, and OpenAPI contracts.
- Search, filtering, and pagination are P0; global search covers Companies, Contacts, Leads, Tasks, and Campaigns, with backend authorization applied to every result.
- Business workflows and access boundaries in Sections 4, 7, and 8; persistent MongoDB-backed notifications, Socket.IO per-user delivery, and restart-safe jobs.

### Open decisions

- Exact endpoint paths, methods where not specified by convention, request/response schemas, error codes/envelope fields, correlation header, and API compatibility/versioning policy.
- Pagination strategy/response shape; page-size limits; sort/filter/query syntax; search behavior and stable pagination semantics.
- Access-token and refresh-session lifetimes, concurrency behavior during rotation, session inactivity/expiry, password reset and MFA payloads/recovery, cookie transport and attributes.
- Rate-limit thresholds, CORS origins, request/body/upload limits, and endpoint-specific public tracking protections.
- Detailed role/record access policy for each operation, including company/contact mutations and visibility of campaigns to sales roles.
- Campaign metric API definitions/formulas, dashboard aggregate schema, attribution metrics, and alert threshold configuration.
- Exact file upload/download endpoints, limits, and formats; optional integration API/key and webhook signing contracts.
- Idempotency header/key scope, retention, conflict responses, transaction boundaries, and status behavior for async jobs.
- Swagger specification path, hosting, tooling, contract-test tooling, and CI gates.

## 13. Ordered API implementation checklist

1. Confirm the API endpoint role/record policy matrix against the approved role model; resolve security-critical OPEN decisions without broadening permissions.
2. Agree the response/error envelope, status mapping, correlation ID, UTC/ObjectId serialization, and `/api/v1` compatibility policy.
3. Select pagination, filter, sort, search, and idempotency conventions; document explicit decisions before publishing client contracts.
4. Define authentication/session/cookie/CSRF/Web Locks flows, MFA operations, failure handling, and rate-limit policies without inventing expiry values.
5. Define OpenAPI 3.0 reusable schemas and P0 endpoints grouped by owning module; mark proposed fields/paths as approved only after review.
6. Implement controllers as thin transport adapters; call module application interfaces and keep validation/domain rules/persistence ownership in their proper layers.
7. Implement backend role/record authorization, reference consistency, duplicate handling, transactions, idempotency, and audit behavior in owning modules.
8. Add safe centralized errors, output serialization, CORS/security headers, CSRF, rate limiting, and correlation logging with secret redaction.
9. Add authenticated Socket.IO and persistent job/outbox contracts without introducing a separate service architecture.
10. Add API contract/integration tests for documented status codes, schemas, role and record boundaries, concurrency, duplicate requests, and failure/retry behavior.
11. Validate OpenAPI and keep it synchronized in CI; publish implementation status only after verifying actual routes and tests.
