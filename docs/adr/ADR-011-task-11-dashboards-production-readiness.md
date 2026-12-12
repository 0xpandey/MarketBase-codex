# ADR-011: Task 11 dashboards, reporting, retention, and production readiness

- **Status:** Accepted by product owner for implementation
- **Date:** 2026-12-09

## Context

Task 11 completes remaining P0 functionality and establishes application-level production readiness. The architecture previously left campaign formulas, website/enquiry deletion behavior, and production operations open or excluded. The product owner approved the following decisions and a narrow production-readiness scope revision.

## Decisions

### P0 completion and authorization

- Complete the dedicated Tasks module, required task priority and assignment behavior, persistent notifications, restart-safe reminders, authenticated/recipient-scoped Socket.IO delivery, role-specific dashboards, core analytics, Buying Intent and Campaign overview, and required search/filter/pagination behavior.
- Tasks remain owned by the Tasks module. Manual Activities remain immutable historical sales interactions and their existing follow-up activity type is not a substitute for Task records.
- Dashboard and reporting authorization is applied before queries, aggregation, counts, pagination totals, and response projection. Marketing Managers receive no unauthorized sales information, including aggregates.
- Persistent notification records are authoritative; realtime delivery is an authenticated delivery signal only. Reminder creation is idempotent across retry, restart, and concurrent workers.
- On a successful Lead transition to `Converted`, persist one idempotent notification per active Sales Manager authorized to access that Lead, in the same transaction as the Lead transition and history entry. Emit realtime delivery only after commit. No employee reporting hierarchy is implied.
- Task priority is required and uses `Low`, `Medium`, and `High`, defaulting to `Medium`. Priority is an ordered label for filtering/sorting; it does not imply an SLA or automatic escalation.

### Metrics and pagination

- Lead stage/source, buying-intent classification, and task/activity status are current-state counts.
- Date-range metrics count records by their authoritative timestamps and are labeled as period activity, not historical snapshots. Current-state metrics are labeled separately.
- Campaign overview shows current non-removed CampaignAccount membership counts grouped by the approved membership status. No conversion rates, revenue, attribution formulas, or historical snapshots are introduced.
- Use page-number pagination with `page` and bounded `limit`, authorization before counts, and deterministic sorting. Exports remain P1.

### Consent, retention, and deletion

- Record tracking consent against the hashed visitor identifier. An unauthenticated withdrawal/deletion request must prove control of that visitor identity; possession of a public identifier alone is insufficient without a separate secure proof.
- Withdrawal removes the visitor's associated Website engagement and tracking associations from retained enquiries, blocks further tracking under the withdrawn consent, and requires fresh consent to resume. Event ingestion and withdrawal are coordinated transactionally.
- Website engagement retention is 180 days; demo enquiry retention is 365 days. Retention removes expired Website facts, recalculates Buying Intent from the remaining eligible facts, removes expired enquiry payloads and PII-bearing history, and preserves minimal non-PII deletion audit records for an initial 365 days.
- Deletion does not cascade to Companies, Contacts, Leads, or Manual Activities. Logs and deletion audit records must not contain deleted personal information. Retention and withdrawal processing is idempotent and restart-safe. These rules do not alter necessary business/security audit integrity.

### Production readiness scope

- Revise the earlier production deployment exclusion narrowly to include application-level secure production configuration and operational readiness: HTTPS/reverse-proxy requirements, secure cookies and origins, production database requirements, startup/build and configuration validation, health checks and operational logging, retention scheduling, database index initialization, and basic database backup/restoration procedures.
- Production website engagement and enquiry collection remains disabled until privacy, retention, deletion, and security controls are implemented and verified.
- Actual cloud deployment, paid infrastructure, Kubernetes, high availability, automated disaster recovery infrastructure, and unapproved external services remain out of scope. Production configuration readiness is not deployment verification.

## Consequences

- Task 11 supersedes the prior application-level production-readiness exclusion only to the extent listed above; other architecture boundaries remain unchanged.
- Existing retention targets now have approved enforcement semantics. Deleting eligible Website facts can lower a current Buying Intent score; score evidence is recalculated from the surviving facts.
- The priority scale is resolved; no priority-specific due-date or escalation behavior is introduced.
- Production collection is not enabled merely by adding configuration; verification gates remain mandatory.

## Final closure amendment (2026-12-09)

- Lead conversion notifications use the recipient and transaction rule above. This resolves the earlier singular “assigned Sales Manager” wording according to the existing Lead authorization policy, without introducing a reporting hierarchy.
- The proposed optional campaign association on public demo enquiries is not implemented by this amendment. Approved Architecture Sections 10.5 and 23 and ADR-010 explicitly exclude automatic website campaign attribution. Associating a public enquiry with a campaign, including from explicit client context, conflicts with that approved exclusion. This item requires an architecture decision before implementation. Until then, no campaign association is inferred and no campaign-enquiry notification is emitted.
