---
name: LifeOS
description: A weekly fat-loss forecast that reads like a bank balance. Light only, phone first.
colors:
  ground: "#f5f7f8"
  panel: "#ffffff"
  sunken: "#eaf0f3"
  line: "#e3e9ee"
  ink: "#0b1b2b"
  muted: "#5b6b7a"
  mint: "#36d6a0"
  mint-press: "#2bc08e"
  mint-soft: "#dcf7ec"
  mint-ink: "#0c7453"
  coral: "#ff7a59"
  coral-soft: "#fff0eb"
  coral-ink: "#b03c1d"
  danger: "#b42318"
  danger-soft: "#fdecea"
  ink-hover: "#1c2e40"
  on-ink-muted: "#a9b8c6"
typography:
  display:
    fontFamily: "Manrope, system-ui, sans-serif"
    fontSize: "clamp(3.5rem, 17vw, 4.5rem)"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "-0.04em"
    fontFeature: "tnum"
  display-unit:
    fontFamily: "Manrope, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 2rem
  headline:
    fontFamily: "Manrope, system-ui, sans-serif"
    fontSize: "1.625rem"
    fontWeight: 700
    lineHeight: 2rem
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Manrope, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 700
    lineHeight: 1.5rem
  body-strong:
    fontFamily: "Manrope, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 700
    lineHeight: 1.5rem
    fontFeature: "tnum"
  body:
    fontFamily: "Manrope, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.5rem
  label:
    fontFamily: "Manrope, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.25rem
  note:
    fontFamily: "Manrope, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.25rem
  caption:
    fontFamily: "Manrope, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1rem
rounded:
  md: "16px"
  panel: "24px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  page: "20px"
  section: "24px"
components:
  button-primary:
    backgroundColor: "{colors.mint}"
    textColor: "{colors.ink}"
    typography: "{typography.title}"
    rounded: "{rounded.full}"
    padding: "0 24px"
    height: "48px"
  button-primary-hover:
    backgroundColor: "{colors.mint-press}"
  button-secondary:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    typography: "{typography.title}"
    rounded: "{rounded.full}"
    padding: "0 24px"
    height: "48px"
  button-secondary-hover:
    backgroundColor: "{colors.sunken}"
  button-dark:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.panel}"
    typography: "{typography.title}"
    rounded: "{rounded.full}"
    padding: "0 24px"
    height: "48px"
  button-quiet:
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "0 16px"
    height: "44px"
  button-danger:
    textColor: "{colors.danger}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "0 16px"
    height: "44px"
  icon-button:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.full}"
    size: "44px"
  input:
    backgroundColor: "{colors.sunken}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "0 16px"
    height: "48px"
  input-focus:
    backgroundColor: "{colors.panel}"
  panel:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.panel}"
    padding: "20px"
  status-pill-on-track:
    backgroundColor: "{colors.mint-soft}"
    textColor: "{colors.mint-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "6px 16px 6px 12px"
    height: "36px"
  status-pill-behind:
    backgroundColor: "{colors.coral-soft}"
    textColor: "{colors.coral-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "6px 16px 6px 12px"
    height: "36px"
  day-cell-today:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.panel}"
    typography: "{typography.caption}"
    rounded: "{rounded.md}"
    height: "64px"
  entry-avatar:
    backgroundColor: "{colors.sunken}"
    textColor: "{colors.muted}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    size: "40px"
  tab-bar:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.muted}"
    typography: "{typography.caption}"
    height: "64px"
---

# Design System: LifeOS

## Overview

**Creative North Star: "The Balance Screen"**

LifeOS is read the way a banking app is read: open it, see one figure, know where you stand. Today is an account balance. A single oversized number says what the day still allows, the week sits under it as a status pill and a seven-day strip, and logged food and workouts read like transactions on a statement. Every other screen borrows that grammar: one title, one or two white panels on a cool grey ground, and figures set in tabular numerals so they line up like money.

The look is light only, made for daylight and a lit kitchen. It is calm and dense in the way a statement is dense: plenty of numbers, very little decoration. Colour carries meaning and almost nothing else. Mint marks the thing to do and the state that is fine; coral marks the state that is not, and only next to the word that says so. Ink navy does the structural work: text, focus rings, the outlined button, the current day. Depth comes from the grey ground showing between white panels, not from shadows or borders.

The direction deliberately refuses the calorie ring, macro bars and a stack of equal white cards. Inspired by modern banking apps without borrowing any one bank's branding, colours or typeface.

**Key Characteristics:**
- One oversized balance figure per screen, with "about" and the unit set small beside it.
- White panels with 24px corners on a cool grey ground; no panel borders, no panel shadows.
- Pill buttons and pill status chips; round initials beside list rows.
- Manrope only, weights 500 to 800, tabular figures everywhere.
- Mint for action and on track, coral for behind or over, both always paired with words.
- One stroke weight of line icon (2px), always decorative, always beside a label.

## Colors

A cool, nearly colourless ground and ink pair, with two signal colours used sparingly and never on their own.

### Primary
- **Signal Mint** (mint): the fill of the primary action (Add food, Save, Add workout inside its form) and the dot in an on-track week pill. Ink text sits on it at 9.4:1. Never used as text on white (1.9:1).
- **Pressed Mint** (mint-press): hover and press fill of the primary pill only.
- **Mint Wash** (mint-soft): background of the on-track status pill and of text selection.
- **Deep Mint** (mint-ink): text inside the mint wash, and short "saved" confirmations.

### Secondary
- **Warm Coral** (coral): the dot in a behind week pill. Never a fill for text, never alone.
- **Coral Wash** (coral-soft): background of the behind week pill.
- **Deep Coral** (coral-ink): text for behind, short and over, including the balance figure and its caption when today is over target.

### Neutral
- **Cool Paper** (ground): page background, the browser theme colour, and the gap that separates panels.
- **White Panel** (panel): every panel, the tab bar, and the secondary pill fill.
- **Well Grey** (sunken): resting input fill, initials avatars, the segmented control track, hover wash for quiet buttons.
- **Hairline** (line): dividers between list rows, the rule above the week summary, the tab bar top edge, chart rules. Non-text only.
- **Ink Navy** (ink): all primary text, focus outlines, the outlined pill's ring, the dark pill, the current day cell.
- **Slate** (muted): secondary text, field labels, units beside figures, placeholders, inactive tabs. 5.5:1 on white, 5.1:1 on ground, 4.8:1 on the input fill.
- **Error Red** (danger): field error text, the invalid input ring, the Delete button. Distinct from coral: coral describes the week, red describes a mistake.
- **Error Wash** (danger-soft): the fill of an invalid field, of inline alerts (sign-in refusals, the steep-goal warning) and the hover of Delete.
- **Ink Hover** (ink-hover): hover fill of the dark pill only.
- **Ink Caption** (on-ink-muted): small text on an Ink Navy surface, such as the day name in the current day cell.

### Named Rules

**The Mint Means Go Rule.** Mint appears only on the primary action, on on-track states, and on energy burnt, which the entries list shows as a credit, the way a statement shows money in. If a screen has two mint fills, one of them is wrong.

**The Coral Speaks Rule.** Coral appears only beside its word: behind, short, over. A coral dot or wash without that word in the same element is a defect.

**The Never Colour Alone Rule.** Every state that has a colour also has text that says the same thing. A reader in greyscale loses nothing.

**The 4.5 Floor Rule.** Every text and background pair is at least 4.5:1, including placeholders, which use Slate rather than a lighter grey. The weakest pair in the build is Slate on the input fill at 4.8:1.

## Typography

**Display Font:** Manrope (with system-ui, sans-serif)
**Body Font:** Manrope (with system-ui, sans-serif)

**Character:** One geometric grotesque at four weights (500, 600, 700, 800), loaded through next/font. The heavy end gives the balance figure its weight; the semibold middle keeps body text sturdy on a small screen in bright light. Tabular numerals are on for the whole body, so columns of energy and weight figures align.

### Hierarchy
- **Display** (800, clamp(3.5rem, 17vw, 4.5rem), line height 1, -0.04em): the balance figure on Today, once per screen. It enters with the settle animation when the figure changes.
- **Display unit** (600, 1.5rem): "about" and "kcal" beside the figure, in Slate (Deep Coral when over).
- **Headline** (700, 1.625rem / 2rem, -0.02em): screen titles (Today, Progress, Settings, the offline and error titles).
- **Title** (700, 1rem / 1.5rem): panel and fieldset headings, and pill button labels.
- **Body strong** (700, 0.9375rem / 1.5rem): entry names, row figures, Target deficit, Eaten and Burnt values, the week summary values.
- **Body** (600, 1rem): input text.
- **Label** (600, 0.875rem / 1.25rem): field labels in Slate, status pill text (700), the date under a title.
- **Note** (500, 0.875rem / 1.25rem): explanatory notes and empty states, in Slate.
- **Caption** (600, 0.75rem / 1rem): tab labels, day names in the week strip, the time under an entry.

### Named Rules

**The One Figure Rule.** One display-size figure per screen. Every other number is body strong at 0.9375rem; a second large number competes with the balance and loses the glance.

**The Small Unit Rule.** Units sit beside their figure, smaller and in Slate: "650 kcal" is a heavy 650 and a light kcal.

## Layout

Single column, phone first, designed at 390px wide. Signed-in screens sit in a centred column capped at 28rem (448px); sign-in caps at 24rem. Pages pad 20px on the sides and 20px at the top. Top-level blocks stack with 24px between them; items inside a block (balance and its pill, form fields, panel contents) stack at 16px or 20px. The two quick-action pills share a two-column grid with a 12px gap. The week strip is a seven-column grid with 4px gaps.

The tab bar is fixed to the bottom, respects the safe-area inset, and the content column reserves 6rem beneath it. Notes that belong to a panel sit just below it, pulled 8px closer and inset 4px, rather than inside another container. On a desktop browser the same column simply centres on the grey ground; there is no separate desktop layout.

Touch targets are at least 44px (icon buttons, quiet buttons, tabs at 64px) and pills are 48px tall.

## Elevation & Depth

Flat by default. Depth is tonal: white panels on a cool grey ground, and a well-grey fill for inputs that turns white on focus. Panels carry no shadow and no border. Inside a panel, structure comes from hairline dividers in Hairline grey.

### Shadow Vocabulary
- **Selected thumb** (`box-shadow: 0 1px 3px rgba(11,27,43,0.12)`): the selected option of the segmented control (kcal or kJ), lifting the white thumb off its grey track. The only shadow in the app's own vocabulary.

### Named Rules

**The No-Line Panel Rule.** A panel is defined by its white fill against the ground. No borders, no shadows, no outlines on panels.

## Shapes

Three radii and nothing in between. Panels use generous 24px corners. Inner containers (inputs, day cells, row hover washes, the inline edit panel, inline alerts) use 16px. Everything you tap that is not a field is a full pill or a circle: buttons, status pills, icon buttons, initials avatars, the segmented control. The active tab marker is a 24 by 3px bar rounded at the bottom.

Icons are drawn line icons on a 24px grid with a 2px round-capped stroke (the plus is heavier at 2.6px), coloured by `currentColor`, and always hidden from assistive technology because a visible label carries the meaning.

## Components

### Buttons
Rounded, confident, and thumb sized.
- **Shape:** full pill, 48px tall, 700 weight 1rem label, icon and label 8px apart.
- **Primary:** Signal Mint fill with Ink Navy text, 24px side padding (12px when two sit side by side so labels never wrap). Hover moves to Pressed Mint.
- **Secondary:** white fill with a 1.5px inset Ink Navy ring; hover fills Well Grey. Used for the second of a pair (Add workout).
- **Dark:** Ink Navy fill with white text; hover to a lighter navy. Used for single directive actions that are not the day's main action: Open Settings, Try again, Open Today, Carry into next week.
- **Quiet and Danger:** 44px, 0.875rem bold, no fill at rest; quiet hovers Well Grey, danger is Error Red text that hovers a pale red wash.
- **Press:** every pill scales to 0.98 on press over 150ms. Disabled drops to 55% opacity.

### Chips (status pill)
- **Style:** 36px pill, 0.875rem bold, an 8px dot before the text. On track: Mint Wash with Deep Mint text and a mint dot. Behind: Coral Wash with Deep Coral text and a coral dot.
- **State:** the words always state the position ("360 short this week"), followed by a Slate "· Day 1 of 7".

### Cards / Containers (panels)
- **Corner Style:** 24px.
- **Background:** White Panel on Cool Paper.
- **Shadow Strategy:** none (see Elevation & Depth).
- **Border:** none.
- **Internal Padding:** 16px for the week panel, 20px for forms and lists (lists use 16px top, 8px bottom so the last row's hit area reaches the edge), 24px for the profile gate.

### Inputs / Fields
- **Style:** 48px tall, 16px corners, Well Grey fill, no border, 16px side padding, 600 weight text. Labels sit above in Slate 0.875rem with a 6px gap. Number fields hide their spinners.
- **Focus:** fill turns white and a 1.5px Ink Navy ring appears. Elsewhere, keyboard focus is a 2px Ink Navy outline offset 2px.
- **Error:** 1.5px Error Red ring and an Error Red message below with role alert. The build currently also fills an invalid field with Coral Wash; that breaks The Coral Speaks Rule and is not part of the system.
- **Disclosure:** rarely needed fields fold under a quiet "Macros and day" summary with a chevron that rotates 90 degrees.

### Navigation
- **Tab bar:** fixed white bar with a Hairline top edge, two tabs (Today, Progress), 24px icon over a 0.75rem label, 64px tall. Inactive tabs are Slate 600; the current tab is Ink Navy 700 with a short 24 by 3px marker bar at its top edge.
- **Header:** screen title in Headline type with the date below; settings is a 44px white circle with the sliders icon.

### Balance (signature)
The hero of Today: "about" in Display unit, the figure in Display, the unit in Display unit, then "Deficit to go today" (or "Past today's deficit target" in Mint Ink) beneath, then Target deficit, Eaten and Burnt on one line in label and body strong; Burnt reads "1,310 kcal so far, and expecting 2,390 kcal for today", the figures in body strong and the words in label. The figure is today's share of the weekly deficit goal less the day's projected deficit (the whole day's baseline plus net exercise, less what is eaten), so a workout brings it down. When the figure changes it settles in: 520ms from 35% opacity, a 0.12em drop and a 2px blur, on the expo ease-out curve.

### Week strip
A panel holding "This week" and the target, seven 64px day cells (today is a solid Ink Navy cell with white text and a pale slate day name; days without a figure show a small Hairline dot), then a two-column summary (So far, To finish) under a hairline.

### Entry row
A full-width button 64px tall: a 40px round avatar (initial in Slate on Well Grey for food; a run icon for workouts), name in body strong over a caption time, and the figure right aligned with its unit small. Rows are separated by hairlines; hover washes the row in Cool Paper. Tapping opens an inline edit panel ringed in Hairline with Delete at its foot.

### Quick add (signature interaction)
Add food and Add workout open their form in place directly under the pills, inside a white panel, with the name field focused. The reveal animates grid rows over 420ms and opacity over 240ms on the expo ease-out curve; with reduced motion it opens instantly.

### Segmented control
A Well Grey pill track with 4px padding holding two options; the selected option is a white pill thumb with the selected-thumb shadow and Ink Navy text, unselected options are Slate.

## Do's and Don'ts

### Do:
- **Do** keep one display-size figure per screen and set every other figure in body strong at 0.9375rem.
- **Do** put mint only on the primary action and on on-track states, with Ink Navy text on the mint fill.
- **Do** pair every coral element with its word: behind, short or over.
- **Do** build every surface from white panels with 24px corners on the Cool Paper ground.
- **Do** keep every text pair at 4.5:1 or better and use Slate for placeholders.
- **Do** set units smaller and in Slate beside their figure, and keep tabular figures on.
- **Do** keep touch targets at 44px or more and pills at 48px.
- **Do** honour reduced motion: the settle animation and the in-place reveal both switch off.
- **Do** write copy in plain South African English (yoghurt, colour, "Burnt").

### Don't:
- **Don't** use a calorie ring, macro bars, or a stack of equal white cards.
- **Don't** add borders or shadows to panels.
- **Don't** signal on track, behind or over with colour alone.
- **Don't** use mint as text on white or as decoration; it fails contrast and dilutes the action.
- **Don't** use coral for errors or warnings; errors are Error Red with a message.
- **Don't** add a dark theme; the app is light only.
- **Don't** introduce a second typeface or weights outside 500 to 800.
- **Don't** use an em dash or an en dash anywhere, in copy or in documentation.
