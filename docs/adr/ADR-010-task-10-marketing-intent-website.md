# ADR-010: Website Engagement, Marketing, Buying Intent, and ERP Demo (Task 10)

- **Status:** Accepted by product owner for implementation
- **Date:** 2026-12-09

## Context

Task 10 connects an independent jewellery ERP demonstration website to the existing MarketPulse CRM. The approved architecture already fixes eligible website activity types and intent points, the Campaign lifecycle and manual targeting rules, and the role model. It leaves privacy behavior, demo enquiry handling, and Website Activity access details open. Website events and enquiries are untrusted public input and must not create or assign CRM records automatically.

## Decisions

- Implement Marketing engagement, Buying Intent, and the approved P0 Campaigns functions: targeting preview, explicit company selection, membership status, campaign lifecycle, and history. Campaign performance metric formulas, automatic attribution, delivery automation, and external marketing integrations remain out of scope.
- Accept only Homepage, Product page, Pricing page, Brochure download, Contact form, and Repeat visit engagement signals at their already approved weights. Product interactions map to Product page. Repeat Visit is awarded server-side once per distinct visitor session. Contact Form is recorded only after the enquiry is accepted and applicable tracking consent is present. Events use strict validation, bounded payloads, server timestamps, deduplication, and public rate limits. Clients never provide score, CRM association, ownership, or permission data.
- Use first-party cryptographically random visitor/session identifiers. Optional engagement tracking requires explicit opt-in; Accept and Reject have equal prominence, consent can be withdrawn, and no optional events are collected before consent or retroactively. Visitor IDs last 90 days; sessions expire after 30 minutes of inactivity. No fingerprinting, IP-based identity, or third-party tracking. The site and enquiry form continue to work when tracking is rejected.
- Associate events with existing CRM records only after an unambiguous, sufficiently verified match. Self-reported enquiry identity and normalized matches alone are unverified. Keep anonymous events anonymous when identity is unknown; retain ambiguous candidates for authorized employee review. Do not merge or create Companies, Contacts, or Leads automatically.
- Accept demo enquiries containing only name, business email, company name, optional phone, and optional message. Validate, rate limit, deduplicate, and show a privacy notice. Admin and Sales Manager can review enquiries and use existing CRM workflows to create/associate records. Representatives see enquiries only when explicitly associated with records they may access. Marketing Managers see approved marketing-relevant fields only. No automatic Lead creation or ownership assignment.
- Marketing Managers may read approved Website Activities, Buying Intent, and safe Company/Contact projections within authorized scope. They cannot read Manual Activities, restricted sales notes, ownership history, internal security data, or unnecessary visitor personal information. Backend authorization is authoritative.
- Derive scores from eligible, deduplicated Website Activities using the fixed approved scoring rules, cap, and classifications. Repeat Visit contributes once per distinct eligible repeat session. Manual Activities never score. Do not add decay, time windows, extra weights, or a separate score ledger. Explain scores with actual signals and timestamps; unknown engagement is distinct from confirmed Low intent. Deduplication and concurrency must prevent score inflation.
- Adopt retention targets of 180 days for Website engagement and 365 days for demo enquiries. This milestone introduces no TTL index, automatic deletion, or cleanup job. Retention enforcement, deletion procedures, consent withdrawal handling, and applicable privacy requirements must be resolved before production collection. These targets are not scoring windows. The implementation is for local development and controlled demonstration.
- Build the public ERP demo website with a visual identity separate from the internal CRM. Do not present unsupported product claims, testimonials, certifications, statistics, or service promises.

## Consequences

Website ingestion and enquiry handling remain separate from employee authentication. The Activities module owns Website Activity persistence and intent calculations; Campaigns owns campaign and membership persistence; enquiry review owns enquiry data; modules collaborate through public application interfaces. Public input is rate-limited and strictly validated. Existing manual activity semantics, CRM ownership, lead lifecycle, and authorization remain unchanged. Production data collection is prohibited until the listed privacy and retention controls are in place.

