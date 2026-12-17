---
version: 1
slug: "src-app-app-today-page-tsx"
primary_target: "src/app/(app)/today/page.tsx"
related_targets: ["src/app/(app)/progress/page.tsx","src/app/(app)/settings/page.tsx","src/app/sign-in/page.tsx","src/app/offline/page.tsx"]
---

## Scope

Every signed-in screen of the LifeOS PWA (Today, Progress, Settings), plus sign-in, offline, the error screen and the bottom tabs. Mode: Operate. Phone first (390 wide), still sound on a desktop browser.

Audience and job: the owner, on their phone, several times a day. Quick daily check (where does the week land, what is left today), logging food in seconds, and weekly planning on Progress. Constraints: keep every form name, field label and the Target deficit, Eaten and Burnt labels that the e2e suite and screen readers rely on. Light theme only: used in daylight and in a lit kitchen, like a banking app.

Memorable moment: one huge "about 450 kcal" with "Deficit to go today" under it, and Add food opening in place right beneath it.

Unresolved: none.

## Direction contract

THESIS: Today is an account balance. One oversized figure says what the day still allows, the week sits under it as a status pill and a seven-day strip, and entries read like transactions. It refuses the calorie ring, macro bars and a stack of equal white cards.

OWN-WORLD: cool grey ground #F5F7F8, white panels with 24px corners and no borders, deep navy ink #0B1B2B, slate #5B6B7A for secondary text, signal mint #36D6A0 only on primary actions and on-track states, warm coral #FF7A59 only for behind or over (always with the word). Manrope throughout, tabular figures, semibold to extrabold. Pill buttons and pill status chips, round 36px initials beside list rows.

STORY: the owner sees in one glance whether today and the week are on track, taps Add food, logs, and sees the balance move.

FIRST VIEWPORT: header with "Today", the date and a round settings button. Below it the hero figure at about 15vw (64 to 72px), "about" and the unit small beside it, "Deficit to go today" under it, then Target deficit, Eaten and Burnt ("so far, and expecting … for today") on one line. A week status pill, then two equal pills: Add food (mint, primary) and Add workout (outlined). The week panel with seven day columns follows, then today's entries. Tabs are fixed at the bottom.

FORM: banking balance screen, position 1 of 7 on my list, seed:b2a5b47dff6e31b1. Signature interaction: Add food and Add workout expand their form in place under the pills, with the name field focused.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
