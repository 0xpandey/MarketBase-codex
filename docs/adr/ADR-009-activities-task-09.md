# ADR-009: Manual Activities and Follow-ups (Task 09)

- **Status:** Accepted by product owner and implemented
- **Date:** 2026-12-09

## Context

The approved architecture required one Activities collection, activity timelines, manual recording, and follow-ups, while leaving manual activity types, statuses, associations, lifecycle, and activity visibility open. The product owner explicitly approved the decisions below for Task 09. Website ingestion and Website-specific association/Marketing access remain deferred to Task 10.

## Decisions

- One Activities collection represents both `Manual` and `Website` sources. Manual types are Call, Meeting, Email, Note, and Task. Statuses are Pending, Completed, and Cancelled.
- A Manual Activity has one required Company and optional Contact and Lead references. Every reference must belong to that Company. New activities are rejected when any associated record is archived or inaccessible.
- Each Manual Activity has one responsible active Sales Representative. Representatives create activities assigned to themselves. Admin and Sales Manager may choose an active Sales Representative; if omitted, the Company representative is used. Activity ownership is immutable after creation.
- Admin and Sales Manager have workspace-wide manual sales activity access. A Sales Representative reads activities attached to currently authorized Companies/Contacts/Leads and may mutate only activities they are responsible for within that scope. Marketing Managers have no manual sales Activity access.
- Calls, Meetings, Emails, and Notes are created as completed historical records. Tasks are created Pending and require a due date. Only Pending Manual activities may be edited, completed, or cancelled. Completed and Cancelled are terminal. Overdue is derived from Pending status and due date.
- Every write compares and increments an integer revision. Creation and lifecycle edits append immutable Activity history in the same MongoDB transaction. Completion/cancellation stores UTC time and actor. Permanent deletion is not exposed, and history is preserved.
- Manual APIs never create or mutate Website Activities. Website ingestion, Website-specific associations, and Marketing access to Website Activities are Task 10 scope.

## Consequences

The Activities module owns its Activity and ActivityHistory persistence and validation. It validates associations through Companies, Contacts, and Leads public interfaces. API readers apply role and record-level scope before list/count/detail responses. Activity retention duration remains OPEN; no TTL deletion is introduced.
