# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Sales and marketing employees at a jewellery ERP vendor serving jewellery manufacturers, wholesalers, and retailers. Admins and Sales Managers oversee workspace sales activity; Sales Representatives manage assigned prospect records and follow-up; Marketing Managers coordinate campaigns and use relevant company and contact context.

## Product Purpose

MarketPulse brings prospect company and contact context, website engagement, the sales pipeline, campaign engagement, and follow-up into one employee workspace. It helps teams understand which prospects show interest, who owns the next action, and whether engagement is turning into sales conversations.

## Positioning

MarketPulse is an independent, ABM/GTM-inspired workspace for a jewellery ERP vendor. It connects website events to a transparent buying-intent score and relates prospect context and campaign engagement to sales follow-up. It is not a Demandbase clone or commercial replacement. Core CRM workflows must remain usable without optional AI or external integrations.

## Operating Context

The product is a single-business, single-workspace CRM. Employees use role-aware access to work with companies, contacts, leads, campaigns, and activities. Sales Representatives work within authorized record scope; sales leadership has broader sales oversight; Marketing Managers focus on campaign work and relevant company/contact information.

## Capabilities and Constraints

- The web client is a React application built with Vite. The repository implements company and contact records, a sales pipeline, and manual sales activities.
- Activity records support Call, Meeting, Email, Note, and Task types with Pending, Completed, and Cancelled statuses. Activities require a company and may also reference a contact and lead from that same company. Website activity ingestion and Marketing access to website activities are deferred to a later task.
- Website engagement is intended to contribute to a deterministic, explainable buying-intent score; manual sales activities do not increase that score.
- The approved workspace has four roles: Admin, Sales Manager, Sales Representative, and Marketing Manager. Backend authorization must enforce role permissions and record-level access.
- The approved architecture is a JavaScript Modular Monolith using a local-first MERN stack. AI and external integrations are optional. The workspace is not a SaaS or multi-tenant product.
- Accessibility target: WCAG 2.1 AA.

## Evidence on Hand

Product and architecture requirements are documented in the repository README and `ARCHITECTURE.md`; the current application and tests provide evidence for implemented workflows. No approved customer testimonials, case studies, or market benchmarks were identified in the inspected product documentation. Do not invent them.

## Product Principles

- Keep prospect context and the next sales action connected.
- Make engagement signals explainable and distinguish website activity from manual sales activity.
- Enforce role and record access in the backend.
- Keep core CRM workflows independent of optional AI and external services.
