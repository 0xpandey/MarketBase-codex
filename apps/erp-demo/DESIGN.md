---
name: Jewellery ERP Public Website
description: Editorial product discovery and demo requests for jewellery retailers.
colors:
  ink: '#14232d'
  ink-soft: '#20333e'
  gold: '#a98b51'
  gold-light: '#c4ad7d'
  ivory: '#f4f1e9'
  paper: '#fbfaf6'
  line: '#d9d4c9'
  muted: '#596168'
  error-surface: '#f8e9e5'
  error-ink: '#702d21'
typography:
  headline:
    fontFamily: 'serif'
    fontSize: 'clamp(43px, 5vw, 66px)'
    fontWeight: 400
    lineHeight: 1.1
  body:
    fontFamily: 'Arial, sans-serif'
    fontSize: '15px'
    fontWeight: 400
    lineHeight: 1.75
  label:
    fontFamily: 'Arial, sans-serif'
    fontSize: '10px'
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: '0.17em'
rounded:
  circle: '50%'
spacing:
  header-height: '88px'
  button-height: '48px'
  field-height: '46px'
components:
  button-primary:
    backgroundColor: '{colors.ink}'
    textColor: '#ffffff'
    padding: '0 21px'
    height: '48px'
  button-gold:
    backgroundColor: '{colors.gold}'
    textColor: '#13232b'
    padding: '0 21px'
    height: '48px'
  field:
    backgroundColor: '#ffffff'
    textColor: '{colors.ink}'
    rounded: '0px'
    padding: '11px 12px'
    height: '46px'
---

# Design System: Jewellery ERP Public Website

## Overview

**Creative North Star: “The Atelier Ledger”**

The public site pairs the precision of a jeweller’s workbench with the clarity of a business ledger. Warm paper surfaces and deep ink carry the enterprise product story; restrained gold marks craft details and meaningful actions. Editorial serif headlines meet direct sans-serif interface copy.

The implemented hero artwork is a CSS geometric jewellery study, not product photography. The site should balance jewellery craft with software credibility and remain a product provider presentation rather than a retail storefront.

**Key Characteristics:**

- Editorial hierarchy on an architectural grid.
- Warm, low-gloss surfaces and precise dividers.
- Gold used as a measured accent.

## Colors

The palette is a warm ivory and ink foundation with muted brushed-gold accents and clear functional feedback colors.

### Primary

- **Deep Ink**: Structure, navigation, prominent headings, and dark closing section.
- **Brushed Gold**: Primary demo action, small indices, rules, and restrained emphasis.

### Secondary

- **Soft Ink**: Dark surface variation and supporting structure.
- **Pale Gold**: Fine decorative strokes and lighter gold emphasis on ink.

### Neutral

- **Warm Ivory**: Main page background.
- **Paper**: Form and feature content surfaces.
- **Divider**: Borders and editorial separators.
- **Muted Text**: Supporting copy and captions.
- **Error Surface / Error Ink**: Form errors with explicit text and border treatment.

**The Gold Restraint Rule.** Keep gold to actions and small craft cues; use ink and warm neutrals for the page structure.

## Typography

**Display Font:** Current build uses the browser serif fallback; approved display face remains to be resolved.
**Body Font:** Arial, sans-serif
**Label/Mono Font:** Arial, sans-serif

**Character:** The serif heading treatment gives large headlines an editorial role; Arial keeps navigation, forms, and product explanations direct and familiar.

### Hierarchy

- **Display** (400, responsive 52–86px, 1.04): Hero headline; the current fallback needs a deliberate display face.
- **Headline** (400, responsive 43–66px, 1.1): Section headings.
- **Title** (500, 20px, 1.2): Capability row titles.
- **Body** (400, 14–15px, 1.75): Product explanations and form confirmation; keep copy in short readable measures.
- **Label** (700, 10px, 0.17em, uppercase): Section overlines and form context labels.

## Layout

Use broad editorial two-column sections with generous whitespace, crisp horizontal rules, and content constrained by responsive side padding. The hero and feature sections collapse to one column at 640px; the header navigation is hidden at that breakpoint while the demo action remains visible. Capability rows and the demo form also tighten for narrow screens. Follow the implemented 900px and 640px breakpoints.

## Elevation & Depth

Depth is mostly tonal: paper against ivory, ink panels against light surfaces, and thin dividers. Shadows are limited to the CSS artwork and the fixed consent panel; do not use broad card shadows as a default.

## Shapes

Most controls and content containers use square corners and fine borders. The circular wordmark mark and success mark are exceptions. Geometric artwork may use rings and diamond forms as craft references.

## Components

### Buttons

- **Shape:** Square-cornered, compact, clear action labels.
- **Primary:** Deep ink with white text; minimum 48px tall and horizontal padding.
- **Gold action:** Brushed gold with dark text; use for the form submission and key conversion action.
- **Hover / Focus:** Subtle color shift; all interactive elements have a visible 3px gold focus outline with offset.
- **Secondary:** Transparent with a fine border on dark surfaces, used for the equal-weight consent rejection choice.

### Cards / Containers

- **Corner Style:** Square.
- **Background:** Paper surfaces with a fine warm divider border.
- **Shadow Strategy:** Flat at rest; tonal contrast establishes hierarchy.
- **Internal Padding:** Generous on desktop, reduced on narrow screens.

### Inputs / Fields

- **Style:** White fill, fine neutral border, square corners, readable labels above.
- **Focus:** Visible gold outline with offset.
- **Error:** Pale warm red surface, dark red text, and border; expose through an alert role.

### Navigation

- **Style:** Compact sans-serif links across an ivory header, with persistent ink demo action. At narrow widths, retain the action and hide the link row.

## Do's and Don'ts

### Do:

- **Do** use ink, ivory, paper, and dividers to establish the content hierarchy.
- **Do** reserve gold for actions and small craft references.
- **Do** keep form labels, focus states, and errors legible and explicit.

### Don't:

- **Don't** present the geometric CSS artwork as a real jewellery photograph or an ERP screenshot.
- **Don't** use gold as a dominant page fill or add decorative gradients.
- **Don't** turn the product website into a jewellery shopping storefront.
