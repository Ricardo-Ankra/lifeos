# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

One owner, on their own phone, with LifeOS installed to the home screen as a PWA. They are working towards a weekly fat-loss target (default 1 kg a week) and cook for a household. Other household members are "eaters" with a portion size, not users; only the owner signs in and only the owner's portion is logged.

The owner opens LifeOS at three moments, all confirmed:

- **Quick daily check:** where the week stands, ahead or behind, and what today needs.
- **Logging food:** right after eating; confirming a planned meal or typing an off-plan one.
- **Weekly planning:** planning the week's meals, then building and pricing the shopping list. They plan once and shop once.

## Product Purpose

Tie together what the owner eats, what it costs at the shops they use, how much they train, and whether the week is on track for the fat-loss target. Success: building a meal takes about a minute, the week's shopping list builds itself with current prices, and at any point in the week the app says plainly "you are X kcal ahead or behind, and here is what the rest of the week needs to look like".

## Positioning

A personal fat-loss companion built around one week: a forecast that says mid-week whether the target is still reachable and exactly how much to correct, joined to a meal plan whose ingredients are priced at the owner's own shops (Checkers and Woolworths). Generic trackers log the past; LifeOS forecasts the week and never asks for an unsafe correction.

## Operating Context

- Phone first, one-handed. Also usable on a laptop.
- Week runs Monday to Sunday in Africa/Johannesburg time. Entries between 00:00 and 04:00 count to the previous day. Meal slots: breakfast 09:00, lunch 14:00, dinner 20:00, snacks at day end. Planned meals count as eaten unless skipped.
- Exercise arrives from Strava (later plan), with manual entry as a fallback.
- Prices refresh once a day from Checkers and Woolworths and always show when they were last checked (later plan).
- Sign-in is Google only, limited to the owner's address.

## Capabilities and Constraints

- Built now (plan 1 and 1b): Google sign-in, profile and goal (Settings), weigh-ins, manual food and workout entries, the Today screen with the weekly forecast, the Progress screen with past weeks and weigh-in trend, an offline page, home-screen install. Gym sessions, logged set by set and with or without a connection, and strength bests on Progress.
- Planned (plans 2 to 6): meal builder with AI ingredient parsing, week planner, shopping list priced at both shops, cheat-meal helper for restaurants, Strava sync. Then planning workouts with consistency, then runs and Hyrox.
- Forecast maths: Mifflin-St Jeor BMR at sedentary level plus logged exercise; 7,700 kcal per kg; pace, gap and per-day need for the rest of the week; a safety floor of max(BMR, 1,500 kcal men or 1,200 kcal women, owner floor). A shortfall that cannot be closed safely rolls into next week once.
- Locale: South African English, rand (R), metric units. Energy shown in kcal by default with a kJ setting (SA labels use kJ).
- Strava data never goes into any AI prompt (Strava API terms).
- Running cost near zero: Vercel and Neon free tiers, AI usage of a few rand a month.
- Stack: Next.js 16 App Router, React 19, Tailwind 4, TypeScript, Better Auth, Drizzle with Postgres.

## Brand Commitments

- Name: LifeOS. No logo or mark exists beyond the generated app icons in `public/icons/`.
- Voice: plain, direct South African English. No em dashes or en dashes in any copy.
- Visual reference named by the owner (2026-12-14): a modern, sleek look in the spirit of Wise's banking app. Inspired by, not copied: no Wise branding, logo, name, colours used as identity, or proprietary font.

## Evidence on Hand

- Real screens in code: `src/app/(app)/today`, `src/app/(app)/progress`, `src/app/(app)/settings`, `src/app/sign-in`, `src/app/offline`; shared parts in `src/components/`.
- No testimonials, users beyond the owner, press or marketing material exist. Do not invent any.

## Product Principles

1. **The week is the unit.** Every screen answers "where does this week land?" before anything else.
2. **Honest numbers.** Estimates are labelled as estimates with their source; prices carry their date; nothing is shown as more exact than it is.
3. **Never unsafe.** The app never tells the owner to eat below the safety floor; when the gap cannot close safely, it says so and spreads the rest.
4. **Faster than the old way.** A planned meal is one tap; an off-plan entry is one line of text.
5. **One glance, one thumb.** The daily check must work in a few seconds, one-handed.

## Accessibility & Inclusion

No special conditions reported by the owner (normal indoor phone use). Standard practice still applies: readable contrast, touch targets sized for a thumb, and on-track or behind never signalled by colour alone.
