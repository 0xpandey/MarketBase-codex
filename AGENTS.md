# MarketPulse Agent Instructions

## Source of truth

- Read `ARCHITECTURE.md` before architecture-sensitive work. It is the approved technical source of truth; this file defines working rules.
- MarketPulse is a single-business, single-workspace Modular Monolith using JavaScript throughout and the approved MERN stack. It is local-first; AI and external integrations are optional.
- Preserve the four roles: Admin, Sales Manager, Sales Representative, and Marketing Manager. Backend authorization must enforce both role permissions and record-level access.
- Follow the P0/P1/P2 sequence in `ARCHITECTURE.md`. Do not begin P1 before P0 is complete.
- Do not change approved architecture or business decisions without explicit user approval. Record approved architecture changes through an ADR as described in `ARCHITECTURE.md`.
- Keep undecided items OPEN or DEFERRED. Do not infer schemas, API contracts, metric formulas, retention durations, or other decisions marked open.

## Before changing files

- Work only on the task the user requested. Inspect relevant files, repository structure, and existing dependencies before editing.
- Make the smallest change that completes the task. Avoid unrelated refactoring, cleanup, formatting, or documentation edits.
- Never silently change workflows, permissions, schemas, APIs, dependency boundaries, or architecture.
- Do not delete, overwrite, or revert user work without explicit permission. Do not create external accounts or perform external actions without authorization.
- Do not install dependencies or introduce libraries, infrastructure, or architectural patterns until existing project capabilities have been checked. Ask when a choice would change an approved decision or a genuine blocker requires a decision outside the approved architecture.

## Implementation rules

- Keep the Modular Monolith boundaries explicit: each business module owns its rules and persistence operations. Collaborate through documented interfaces and events; do not access another module's database models or repositories directly.
- Keep transport/controllers, application orchestration, domain rules, and persistence/provider adapters in their appropriate layers. Maintain inward dependency direction, a restricted shared kernel, and an acyclic module graph.
- Avoid duplicated business logic. Validate input at request boundaries and enforce business invariants in the owning module. Use consistent API responses, centralized error handling, and documented `/api/v1` contracts.
- Preserve database consistency, explicit transaction boundaries, optimistic concurrency, idempotency, and append-only audit/history requirements. Use UTC for stored timestamps and never silently drop history.
- Apply secure defaults. Never expose secrets, credentials, access/refresh tokens, or sensitive personal data in logs, responses, browser storage, or cross-tab messages. Follow the approved authentication, session, CSRF, Web Locks, encryption-at-rest, file-handling, and authorization requirements in `ARCHITECTURE.md`.
- Use readable JavaScript and meaningful names. Keep documentation synchronized with actual behavior; never present planned capabilities as implemented.

## Tests and verification

- Add or update focused tests for changed implementation behavior. Run relevant tests after implementation changes; do not run unrelated or destructive commands.
- For documentation-only work, perform consistency checks instead of irrelevant application tests.
- Report exact verification commands and actual results. Distinguish passed, failed, skipped, and not run. Never claim a feature works merely because code was written.
- Do not modify unrelated code to make a test pass. Report regressions, security concerns, and unresolved issues honestly.

## Task boundaries and reporting

- Do not begin implementation beyond the user's explicit request. Do not fabricate implementation status, test results, or successful outcomes.
- Report concisely in chat: completed work, exact files changed, architecture impact, verification performed, and remaining issues or blockers.
- Prioritize correctness, security, and working functionality over repeated analysis or cosmetic changes.

## Frontend UI/UX Standards

MarketPulse must provide a professional enterprise CRM experience.

Use publicly available product screenshots, documentation and product tours from the following platforms as UI/UX references:

- HubSpot (hubspot.com): CRM layout, company records, contacts and activity timelines.
- Salesforce (salesforce.com): enterprise record management, filters and related records.
- Pipedrive (pipedrive.com): sales pipelines, activities and follow-up workflows.
- Demandbase (demandbase.com): account intelligence, marketing campaigns, buying intent and analytics.

Study actual application interfaces rather than only marketing landing pages.

Combine relevant interaction patterns into an original, consistent MarketPulse design system.

Requirements:
- Reusable layouts and UI components.
- Consistent colors, typography, spacing and icons.
- Responsive, accessible interfaces.
- Professional tables, forms, filters and dashboards.
- Role-aware navigation and actions.
- Real backend integration.
- Loading, empty, error and success states.
- Avoid unnecessary animations, gradients and decorative elements.
- Do not copy proprietary source code, logos, branding or assets.
- Do not introduce unapproved features merely because a reference platform supports them.
- Do not introduce unnecessary dependencies.
- Backend authorization remains mandatory.
- Preserve the approved architecture and business requirements.

Perform UI reference research once, establish reusable design conventions and apply them across subsequent modules. Avoid repeating research unless necessary.