---
name: MarketPulse CRM
description: A clear, compact workspace for sales and marketing operations.
colors:
  primary: '#225bc5'
  primary-deep: '#17479f'
  navy: '#10283c'
  navy-raised: '#19384f'
  navy-active: '#214865'
  text: '#10283c'
  muted: '#647587'
  text-secondary: '#485d70'
  page-bg: '#f2f5f8'
  surface: '#ffffff'
  surface-subtle: '#f6f8fa'
  line: '#dce4eb'
  focus: '#75a6ff'
  focus-soft: '#d7e6ff'
  selection: '#e7effb'
  selection-border: '#d6e2f4'
  success: '#236650'
  success-bg: '#e5f4ee'
  warning: '#77520f'
  warning-bg: '#fbf0d7'
typography:
  body:
    fontFamily: 'DM Sans, ui-sans-serif, system-ui, sans-serif'
    fontSize: '13px'
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: '0em'
  heading:
    fontFamily: 'Manrope, sans-serif'
    fontSize: '28px'
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: '-0.025em'
  page-compact:
    fontFamily: 'Manrope, sans-serif'
    fontSize: '24px'
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: '-0.025em'
  section:
    fontFamily: 'DM Sans, ui-sans-serif, system-ui, sans-serif'
    fontSize: '19px'
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: '-0.015em'
  activity-title:
    fontFamily: 'DM Sans, ui-sans-serif, system-ui, sans-serif'
    fontSize: '14px'
    fontWeight: 700
    lineHeight: 1.4
    letterSpacing: '0em'
  card-title:
    fontFamily: 'Manrope, sans-serif'
    fontSize: '26px'
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: '-0.025em'
  label:
    fontFamily: 'DM Sans, ui-sans-serif, system-ui, sans-serif'
    fontSize: '12px'
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: '0em'
  meta:
    fontFamily: 'DM Sans, ui-sans-serif, system-ui, sans-serif'
    fontSize: '11px'
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: '0em'
  micro:
    fontFamily: 'DM Sans, ui-sans-serif, system-ui, sans-serif'
    fontSize: '10px'
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: '0em'
rounded:
  chip: '5px'
  field: '6px'
  toolbar: '8px'
  button: '7px'
  panel: '9px'
spacing:
  xs: '4px'
  sm: '8px'
  md: '12px'
  lg: '16px'
  xl: '24px'
components:
  button-primary:
    backgroundColor: '{colors.primary}'
    textColor: '{colors.surface}'
    rounded: '{rounded.button}'
    padding: '0 14px'
    height: '42px'
  button-secondary:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.text-secondary}'
    rounded: '{rounded.button}'
    padding: '0 14px'
    height: '42px'
  input:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.text}'
    rounded: '{rounded.field}'
    padding: '9px 12px'
    height: '40px'
  card:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.text}'
    rounded: '{rounded.panel}'
    padding: '20px'
  navigation-item:
    backgroundColor: '{colors.surface-subtle}'
    textColor: '#485d70'
    rounded: '7px'
    padding: '0 12px'
    height: '44px'
  status-success:
    backgroundColor: '{colors.success-bg}'
    textColor: '{colors.success}'
    rounded: '{rounded.chip}'
    padding: '4px 9px'
---

## Overview

**Creative North Star: "Operational Clarity"**

MarketPulse is a workflow-first enterprise CRM. A cool canvas keeps dense records easy to scan; deep navy anchors navigation, and blue marks primary actions and selection. Familiar controls and visible state changes keep routine work moving.

**Key Characteristics:**

- Compact, readable company, contact, lead, employee, and activity records.
- Role-aware navigation, consistent forms, filters, and contextual actions.
- Flat, bordered surfaces with restrained status color.

**The Clarity Rule.** Put record names and next actions first; supporting metadata stays quieter and secondary.

## Colors

Primary blue is reserved for the main action, keyboard focus, links, and selected navigation. Deep navy provides structure and high-emphasis text. Cool gray-blue neutrals separate the page canvas, content surfaces, and borders. Green and amber identify success and pending or warning states; color always accompanies readable text.

**The Signal Rule.** Use accent color to communicate an action, selection, or state. Keep inactive controls and broad surfaces neutral.

## Typography

Use DM Sans for interface text and Manrope for page titles. Headings use a compact weight and modest tracking; labels stay readable at smaller sizes. Use tabular numerals for dates, counts, and values. Keep labels attached to fields and allow real content lengths in tables.

## Layout

On desktop, use a persistent 232px deep navy navigation rail, collapsing to 68px with accessible names retained. Group destinations under Workspace, Sales, and Administration, showing only authorized modules. Keep the workspace header stable while content scrolls. Use 24–32px desktop gutters and 12–16px on narrow screens. Keep page actions beside titles, filters beside their results, and tables in bordered horizontal scroll regions. The pipeline uses consistent stage widths and contains scrolling within the board.

At narrow widths, place labeled navigation on a horizontally scrollable row beneath the brand. Stack filters and forms; let tables and the pipeline scroll in their own regions. Keep controls tappable and prevent document-level horizontal overflow.

**The Record-First Rule.** Keep a filter, its result count, its pagination, and the records it affects visually together.

## Elevation & Depth

**The Flat-By-Default Rule.** Use surface contrast and a complete border to distinguish panels. Reserve elevation for moments that need it; tables, filters, and pipeline columns remain flat.

## Shapes

Use subtly rounded controls and panels. Fields have the tightest corners; buttons and navigation use a modest radius; panels are slightly more open. Status chips remain compact and readable, rather than becoming large decorative pills. Use full borders instead of one-sided accent bars.

## Components

### Buttons

- **Shape:** compact corners (7px).
- **Primary:** solid blue with white text and a clear action label.
- **Secondary:** white surface, complete cool border, and dark blue-gray text.
- **Hover / Focus:** darken the primary action on hover; preserve a distinct visible keyboard focus outline.
- **Disabled:** visibly muted and non-interactive.

### Chips

- **Style:** compact tinted surface with dark, readable text and no decorative shadow.
- **State:** use consistent success and pending/warning colors; include the state label.

### Cards / Containers

- **Corner Style:** softly rounded (9px).
- **Background:** white against the cool page canvas.
- **Shadow Strategy:** flat at rest; a complete border carries separation.
- **Internal Padding:** compact to moderate, with more space around section headings than between data rows.

### Inputs / Fields

- **Style:** white fill, complete cool border, and compact corners (6px); every field has a visible label.
- **Focus:** blue border and a visible external focus outline.
- **Error / Disabled:** pair the state color with explanatory copy and preserve readable contrast.

### Navigation

- **Style:** persistent deep navy rail with 18–20px outlined icons, 14px desktop labels, and 40–44px rows. Expanded desktop width is 220–240px; collapsed width is 60–72px.
- **Groups:** Workspace, Sales, and Administration; show only role-authorized destinations.
- **Active:** lighter navy-blue surface, clear border, bright icon, and white label.
- **Mobile:** horizontally scrollable, single-line labeled navigation beneath the brand.
- **Access:** use native buttons, visible focus, and an accessible current-page state.

### Pipeline

- Keep stage headers and counts aligned; contain board scrolling inside the pipeline.
- Keep cards compact and actionable, with stage changes in an accessible control.
- Preserve existing role permissions for lead creation and stage changes.

### Tables

- Keep headers subdued, rows compact, and column labels clear; show useful record fields instead of internal object data.
- Use a quiet row hover and a horizontally scrollable wrapper for narrow screens.
- Keep values and actions aligned consistently between record types.

### Empty States

- State what is empty and offer a next step, such as changing a filter or adding a record.
- Use a small outlined document mark; keep the message within the result region.

## Do's and Don'ts

### Do:

- **Do** use blue for primary actions and current selection, with navy for structure.
- **Do** keep field labels, table headers, status labels, and empty-state guidance consistent across modules.
- **Do** keep mobile navigation labels visible and allow dense records to scroll without shrinking their text.
- **Do** use focus-visible outlines and reduced-motion support for all interactive screens.

### Don't:

- **Don't** add a new accent color for decoration or rely on color alone to communicate status.
- **Don't** hide navigation names on narrow screens or make controls icon-only without an accessible name.
- **Don't** use nested panels, ornamental metric cards, or shadows as a substitute for record hierarchy.
- **Don't** create empty states that only say that there is no data; explain what the user can do next.
