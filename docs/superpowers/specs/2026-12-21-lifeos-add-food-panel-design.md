# LifeOS Add food panel: design

Third item from the 2026-12-18 UX audit. The owner asked me to pick ("Just pick", 2026-12-21), so every choice below is my call; the owner sees it before anything merges.

## Intent

Logging food is the thing the owner does most. Walked through at 360 px, the Add food panel:

- opens with the text box at the bottom edge of the screen and "Work it out" hidden behind the tab bar;
- stacks four ways in, about two screens tall: type and work it out, snap a photo, the whole saved-meal form, and "Enter kcal yourself";
- says "Typed words go with the photo", which nobody can decode;
- cuts the saved-meal choice off ("Overnight oats · 569 kcal per p");
- labels the manual form's button "Add food", the same as the button that opens the panel;
- gives no sign that a log worked: the form empties, "Eaten" is off the top of the screen and the entry lands far below.

The aim: open, type or snap, log, and see that it worked, without scrolling.

## Goals

1. The panel fits about one screen when it opens, with the box and its two main buttons in view.
2. Every successful log from the panel says what was logged, how much, and what is left to eat, right where the owner tapped, with an Undo.
3. Every label says what it does.

## Non-goals

- No change to how food is worked out, matched or counted.
- No change to Add workout or Eating out (the workout panel can copy the confirmation later if it proves useful).
- No new routes. My foods stays reachable through typing, as now (typed lines already match saved foods first).

## Anti-goals

- A confirmation that hides the next log: the panel stays open and ready for another item.
- A toast that vanishes before it is read: the note stays until the next log, Undo, or closing the panel.
- Removing a way in. All four stay; two fold away.

## Approaches

| Approach | Trade-off | Verdict |
|---|---|---|
| Lead with typing and photo; fold saved meals and manual kcal behind disclosures; a logged note with Undo at the top of the panel | Saved meals cost one extra tap | Chosen |
| Four tabs across the top of the panel (Type, Photo, Meal, kcal) | Short panel, but tabs hide the fastest path behind a choice and crowd 360 px | Ruled out |
| Close the panel after logging and show the note on the page | Confirms clearly, but adding a second item means reopening the panel | Ruled out |

## Decisions (my calls)

### 1. Layout, top to bottom

1. "What did you eat?" box, as now (placeholder "2 egg, 50 g bread").
2. One row of two buttons: "Work it out" (primary) and a camera button reading "Photo", accessible name "Snap a photo". While a photo is read it reads "Reading". The button wording "Working it out" stays for the text path.
3. A note under the row, only when it has something to say:
   - offline: "Photos need a connection."
   - online with text in the box: "A photo now uses these words as a hint."
   - online with an empty box: no note.
4. A disclosure "Log a saved meal", closed by default, holding the existing saved-meal form. With no saved meals it holds the current "You have no saved meals yet." and "Build a meal".
5. The disclosure "Enter kcal yourself", as now. Its button becomes "Log food".

The saved-meal options read "Overnight oats (569 kcal)", the energy per portion in the owner's unit.

### 2. Keeping it in view

- On opening, the panel scrolls so its top sits just below the top of the screen. The box and the button row are then above the phone keyboard.
- After "Work it out" or a photo comes back, the panel scrolls so "Log it" is in view above the tab bar.

### 3. The logged note

- After any successful log from the panel (typed, photo meal, photo label, saved meal, manual kcal), a note appears at the top of the panel, under its heading, with `role="status"`:
  - first line: "Logged <energy>: <name>." For example "Logged 269 kcal: 2 egg, 50 g bread." The name and energy are the saved entry's, in the owner's unit (the energy first, because typed names contain commas).
  - second line, on today only: the room line Today already shows, for example "1,400 kcal left to eat and stay on target", fresh after the save.
  - an "Undo" button.
- Undo deletes that one entry, and the note becomes "Removed <name>." with no button.
- The note clears on the next log, on Undo's follow-up, or when the panel closes.
- A log that fails keeps today's error messages and shows no note.

## Left to the builder

- The camera icon's drawing, in the 24 px stroke style.
- How the logged entry's id, name and kcal travel from the server actions to the panel (the four server functions already return the new entry's id).
- Exact scroll offsets, as long as the stated parts are fully visible at 360 x 780 with the tab bar.
