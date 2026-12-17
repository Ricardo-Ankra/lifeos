# LifeOS: log food from a photo

Date: 2026-12-17
Status: draft for the owner's approval.

## Why

The owner wants logging to be faster, and wants a way to log food that is hard to describe in words. Typing "2 egg, 50 g bread" works for simple meals, but a mixed dish or a packaged product takes longer to describe than to photograph. The model is apps like cal.ai: take a photo and the app works out the calories.

## What the owner asked for

- One way into this from Add food: a photo of either a **meal** or a **nutrition label**. Either way it ends in a food log entry.
- A **meal photo** gives the foods in it, a gram amount for each, and the calories and macros.
- A **label photo** gives the product's figures. Most label foods are eaten as a set serving, so the label screen leads with **1 serving**, and always lets the owner **type grams** instead.

## Goals

- Photo to logged entry in about three taps for a plain meal: Snap, Log it, done.
- Label figures read exactly as printed, so a label entry is not an estimate.
- Nothing logged without the owner seeing what will be logged and being able to change it.

## Non-goals

- No barcode scanning or product database lookup. The label photo is the source.
- The photo is not kept. It is sent to the AI once and dropped (see Privacy).
- No offline photo logging. It needs the AI.
- No change to how typed food, saved meals or the forecast work.

## Anti-goals (this fails even if it works)

- A meal guess logged without the owner seeing the amounts. Photo portions can easily be 20 to 30% out, so guesses must show as guesses and be easy to change.
- A label entry whose energy is wrong by a factor of about 4.2 because kJ was read as kcal. SA labels lead with kJ.
- More AI calls per log than typing uses. The free Gateway tier has a per-minute limit (see the memory note on the rate limit).

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **Chosen by the owner** | **A. One AI call reads the photo directly** and returns either food lines (meal) or label figures (label). Meal lines then go through the existing USDA lookup. | Most new code (a new prompt, a label screen), but the AI sees the photo itself. A meal costs 2 AI calls, the same as typing; a label costs 1. |
| | B. One AI call describes the photo as a sentence, then the typed-food flow takes over. | Quicker to build, but a meal costs 3 AI calls and detail (how big the portion looked) is lost in the sentence. Labels still need their own path. |
| | (Dropped) Read labels on the phone with in-browser text recognition. | Poor on shiny, curved packets, and a large download for the app. |

## How it works

### The flow

In the Add food sheet, under "Work it out", a second button: **Snap a photo**. It opens the phone's own picker, which offers the camera or the gallery (`<input type="file" accept="image/*">`, no `capture` attribute, so the gallery stays available).

The "What did you eat?" box doubles as an optional note. Whatever is typed there when the photo is picked goes to the AI with it ("chicken curry, about half a plate", "I ate half"). Picking a photo starts the work at once, with no second tap. The placeholder or a short line under the button says the box can add detail to a photo. (Claude's call, for speed: the note is typed first, not after.)

```
 What did you eat?
 [ 2 egg, 50 g bread           ]
 [        Work it out          ]
 [      Snap a photo           ]
  Typed words go with the photo.
```

The AI decides whether the photo is a meal, a label, or neither:

- **Meal**: the screen is the same line list "Type what you ate" shows now, with guessed amounts marked as guessed, the per-line fixes (grams, match, label values, remove), the nutrition summary, and Change / Log it.
- **Label**: the label screen (below).
- **Neither**: the message "Couldn't see any food or a label in that photo. Try again closer, or type what you ate." The note text stays in the box.

### The label screen

```
 Futurelife Smart Food             label
 per 100 g  389 kcal  P 15  C 63  F 7
 [ Change figures ]

 Servings  [ 1   ]   1 serving = 50 g
 or grams  [     ]
 = 195 kcal  P 8  C 32  F 4
 [ Change ]              [ Log it ]
```

- **Name**: brand and product as the AI read them, editable.
- **Figures per 100 g**: shown in the owner's energy unit. "Change figures" opens the same fields as the existing Label values form (energy, protein, carbs, fat per 100 g), filled with what was read, so a misread can be corrected before logging.
- **Amount**: a Servings field, default 1, when a serving size was read. Typing grams overrides servings. With no serving size read, only the grams field shows. (Claude's call: a servings number rather than a single "1 serving" button, so two biscuits or half a bar works too.)
- Drinks: labels give per 100 ml. The app treats 1 ml as 1 g, as it does elsewhere. (Builder to confirm this matches how typed drinks are handled.)

On **Log it**, the server:

1. Saves the product as one of the owner's foods: `source: 'label'`, `kind: 'packaged'`, `state: 'na'`, using the same name rules as the existing label fix. If a food of that name already exists and is not a USDA food, it takes the new label values. If it is a USDA food, the label food is saved as "<name> (pack)" so the USDA food stays intact.
   `applyLabel` needs a line target, which a label photo does not have, so this is a small new function in `ingredients.ts` built on `upsertNamed` and `checkLabel`, following the same name rules. (Claude's call.)
2. Logs one entry for the amount eaten, not marked as an estimate.

Saving the product means typing "Futurelife 50 g" later uses the label figures with no photo, because the typed flow already matches saved foods by name. Nothing is saved if the owner leaves the label screen without logging.

### The AI call

A new method on `MealAi`, alongside `parse` and `resolve`:

```ts
readPhoto(photo: { bytes: Uint8Array; mediaType: 'image/jpeg' | 'image/png' | 'image/webp' },
          note: string | null, saved: SavedRef[]): Promise<PhotoReading>

type PhotoReading =
  | { kind: 'meal'; lines: ParsedLine[] }
  | { kind: 'label'; label: LabelReading }
  | { kind: 'none' };

type LabelReading = {
  name: string;
  energy: { value: number; unit: 'kj' | 'kcal' };   // as printed
  proteinG: number; carbsG: number; fatG: number;
  basis: 'per100g' | 'perServing';                  // which column was read
  servingG: number | null;                           // serving size, if printed
};
```

- One `generateText` call with the image as a message part and the note as text, using structured output.
- Meal lines come back in the same `ParsedLine` shape the eaten-food prompt uses: name, state, grams (never null, `amountGuessed: true` unless the note gives an amount), kind, an `estimate` per 100 g, `savedId`, `search`. The meal prompt reuses the eaten-food rules (realistic adult portions, split a dish into its parts only when the parts are visible, include cooking oil and sauces), plus: judge portions against the plate, cutlery and hands in the photo, and follow the note where it says something the photo cannot show.
- Label rules: read the per 100 g column when there is one, otherwise the per serving column with `basis: 'perServing'`. Read energy with its printed unit. When both kJ and kcal are printed, prefer kJ. The server converts to kcal and, for `perServing`, scales to per 100 g using `servingG`. A per-serving reading with no serving size cannot be used, so the server treats it as a reading the owner must complete: the label screen opens with the figures blank and the Change figures fields open.
- Label figures go through the existing `checkLabel` limits. Figures that fail (for example kcal far from 4P + 4C + 9F) open Change figures with a note to check them, rather than failing the whole photo.
- Model: a new constant `PHOTO_AI_MODEL`, set to `google/gemini-2.5-flash-lite` like the meal AI, so the photo call alone can move to `google/gemini-2.5-flash` if portion guesses are poor. Timeout 30 s, since images take longer than text. `maxRetries: 0`, so a rate-limit refusal shows at once instead of hanging.
- **Meal path after the AI**: the parse step of `workOut` is split out so its second half (match saved foods, USDA search, the `resolve` call, create ingredients) can take `ParsedLine[]` from either the text parse or the photo. Typed food behaves exactly as before.
- **Logging a meal photo** reuses `logTyped`. The entry name is the note when one was typed, otherwise the line names joined ("Fried egg, toast, butter"), cut to 200 characters. Food log source stays `'text'`, so no migration is needed. (Claude's call; a separate `'photo'` source would need a migration and nothing reads the source yet.)

### Getting the photo to the server

- The phone shrinks the photo before sending it: longest side 1280 px, JPEG at quality 0.8, drawn through a canvas. That turns a 3 to 12 MB photo into roughly 150 to 400 KB, under the 1 MB server action limit, and drops the location and other EXIF data on the way. It also fixes rotation, since `createImageBitmap` honours the EXIF orientation by default in current browsers.
- iPhones hand the browser a JPEG when the input accepts `image/*`. A photo the browser cannot decode (some HEIC files on Android) shows "Couldn't open that photo. Try taking it again from the camera."
- A server action takes the shrunk photo (`FormData` with a `Blob`, or base64; builder's choice) plus the note. The server refuses anything over 1.5 MB or not JPEG, PNG or WebP, before any AI call. `next.config.ts` sets `experimental.serverActions.bodySizeLimit` to `'2mb'`, so the 1.5 MB check is the one that applies and the owner sees a clear message rather than a framework error. (Claude's call.)
- Offline, the Snap a photo button is disabled with "Needs a connection", using the existing `useOnline` hook.

### Privacy

- The photo is never stored: not in Postgres, not in Blob storage, not in logs. It lives in the request and the one AI call.
- Error logging records the error message only, as `meal-ai.ts` already does, never the image bytes.
- The image goes to Google through the Vercel AI Gateway, as typed food text already does.

### Errors

| What happens | What the owner sees |
|---|---|
| AI down, timed out or rate limited | "Couldn't work that out right now. Try again in a moment." The note stays. |
| AI sees neither food nor a label | "Couldn't see any food or a label in that photo. Try again closer, or type what you ate." |
| Photo too large or wrong type after shrinking | "Couldn't use that photo. Try taking it again from the camera." |
| USDA down | Meal lines fall back to the AI's own estimates, as typed food does now. |
| Label figures fail the checks | Label screen opens with Change figures open and "Check these figures against the label." |

### Testing

- The fake AI (`LIFEOS_FAKE_AI=1`, used in dev and e2e) gets a deterministic `readPhoto`. It cannot see the image, so it keys off the note: a note containing "label" returns a fixed label reading (kJ, per 100 g, with a serving size); "nothing" returns `none`; anything else returns fixed meal lines (or the note parsed like typed text, if that is simpler). Builder's choice of the exact rule.
- Unit tests: the photo prompt's schema mapping to `PhotoReading`; kJ to kcal and per-serving to per 100 g; the label save rules (new name, existing non-USDA name, existing USDA name gives "(pack)"); size and type checks in the action; the `workOut` split leaves typed food unchanged (existing tests keep passing).
- E2e: upload a small fixture JPEG with `setInputFiles` for a meal (log it, see the entry on Today) and for a label (change servings to 2, log it, see the entry and its kcal).
- Manual on the owner's phone: one real meal, one real label, one blurry photo.

## Left to the builder

- Exact file layout, component split, and whether the label screen is its own component.
- `FormData` Blob versus base64 for the upload.
- The exact wording of the meal and label prompts within the rules above, checked against a handful of real photos on the live Gateway (paced about 25 s apart for the rate limit).
- The fake AI's keying rule.
