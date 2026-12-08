# ADR-008: Contacts and Leads P0 implementation defaults

- **Status:** Accepted for Task 08 implementation
- **Date:** 2026-12-08

## Context

The architecture defines Contacts and Leads as P0 but leaves profile fields, source values, contact transfer handling, stage transition details, and exact authorization matrices open. Implementation requires concrete choices. The user approved the following defaults for Task 08.

## Decisions

- Contacts contain required name and email, with optional phone and title. Normalized email is a duplicate candidate key, not a unique constraint.
- Lead source is required trimmed free text bounded to 100 characters. The seven approved Lead stages remain unchanged. Any transition among them is allowed except leaving terminal Converted or Lost.
- A Contact transfer is rejected while any Lead references it.
- Admin and Sales Manager can manage all sales records. Sales Representatives can manage Contacts under assigned Companies and Leads assigned to them. Marketing Managers can read Contacts through accessible Companies and cannot manage or read Leads.
- Lead assignment changes are restricted to Admin and Sales Manager, require a reason, and append history. New Leads inherit the Company's current representative.

## Consequences

These defaults resolve only implementation details needed for the Contacts and Leads P0 slice. They do not introduce a sales pipeline, conversion workflow, merge behavior, or permanent deletion.
