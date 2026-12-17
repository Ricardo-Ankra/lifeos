# Photo Logging Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Log food from one photo, of either a meal (foods with guessed grams, through the existing typed-food list) or a nutrition label (exact figures, a servings or grams amount, saved as one of the owner's foods).

**Architecture:** A new `readPhoto` method on `MealAi` makes one structured-output call with the image. Meal lines are handed to the second half of `workOut`, split out as `workOutLines`, so they get the same saved-food match, USDA search and `resolve` call as typed text. Label readings are converted to per 100 g kcal on the server. They're saved and logged by a new `logLabel`. On the phone, the photo is shrunk through a canvas before upload and never stored.

**Tech Stack:** Next.js 16.5 server actions, React 19, ai 7.1.5 (`generateText` + `Output.object`, `MockLanguageModelV4` in tests), zod 4, Drizzle on Postgres (PGlite in tests), Vitest (node environment), Playwright with `LIFEOS_FAKE_AI=1`.

**Spec:** `docs/superpowers/specs/2026-12-17-lifeos-photo-logging-design.md`

## Global Constraints

- All app paths below are under `apps/web/`. Run commands from `apps/web`.
- Copy rules: no em dashes or en dashes in any user-facing text; South African spelling.
- No migration. Photo entries use food log source `'text'`.
- The photo is never stored or logged: not in Postgres, Blob, or `console.*`. Errors log through `describeError` / `logUnexpected` only.
- `PHOTO_AI_MODEL = 'google/gemini-2.5-flash-lite'`, separate from `MEAL_AI_MODEL`. Photo call: timeout 30 000 ms, `maxRetries: 0`.
- Upload limits checked on the server before any AI call: at most 1.5 MB (`1_572_864` bytes), type `image/jpeg`, `image/png` or `image/webp`. Note at most 2 000 characters.
- Client shrink: longest side 1280 px, `image/jpeg`, quality 0.8.
- Exact user-facing messages (verbatim from the spec):
  - AI down: "Couldn't work that out right now. Try again in a moment."
  - Neither food nor label: "Couldn't see any food or a label in that photo. Try again closer, or type what you ate."
  - Bad upload: "Couldn't use that photo. Try taking it again from the camera."
  - Undecodable photo on the phone: "Couldn't open that photo. Try taking it again from the camera."
  - Offline: "Needs a connection"
  - Label figures fail checks: "Check these figures against the label."
- Grams for a logged amount: above 0, up to 5 000. Servings: 0.1 to 20.
- 1 ml is treated as 1 g (labels per 100 ml use the same per 100 g figures). The app has no ml handling elsewhere, so this matches typed drinks.

## Review Focus

1. **A label that prints kJ only (the SA norm).** The kcal shown and logged must be kJ / 4.184, never the kJ number. Pinned in Task 2 (`labelPer100g` tests) and Task 6 (e2e expects 351 kcal from a 1630 kJ label).
2. **A label read from the per-serving column with no serving size.** There's nothing to scale from, so the label screen must open with blank figures and Change figures open, not crash or log zero. Pinned in Task 2 and Task 6.
3. **Photo picked, then Change, then the same photo picked again.** The file input keeps its value, so `onChange` doesn't fire a second time. The input must be reset after each pick. Pinned in Task 5 (e2e picks twice).
4. **A meal photo where the AI returns zero lines, or `kind: 'meal'` with all lines unusable.** This must show the "Couldn't see any food" message, not an empty list. Pinned in Task 2.
5. **Uploading while offline, or a phone that can't decode HEIC.** The button is disabled offline. A decode failure shows the "Couldn't open that photo" message and keeps the note. Offline is pinned in Task 5. The decode path is pinned in Task 4 by unit-testing that `shrinkPhoto` turns a decode failure into `PhotoShrinkError`.

Spec deviation, recorded: the spec's example of a failing label check ("kcal far from 4P + 4C + 9F") doesn't exist in the code. The plan uses the existing `checkLabel` / `per100gProblem` limits only.

---

### Task 1: `readPhoto` on the meal AI (gateway and fake)

**Files:**
- Modify: `src/server/meal-ai.ts`
- Modify: `src/server/meal-ai-fake.ts`
- Test: `src/server/meal-ai.test.ts`

**Interfaces:**
- Produces (in `meal-ai.ts`):
  ```ts
  export const PHOTO_AI_MODEL = 'google/gemini-2.5-flash-lite';
  export type PhotoMediaType = 'image/jpeg' | 'image/png' | 'image/webp';
  export type Photo = { bytes: Uint8Array; mediaType: PhotoMediaType };
  export type LabelReading = {
    name: string;
    energy: { value: number; unit: 'kj' | 'kcal' };
    proteinG: number; carbsG: number; fatG: number;
    basis: 'per100g' | 'perServing';
    servingG: number | null;
  };
  export type PhotoReading =
    | { kind: 'meal'; lines: ParsedLine[] }
    | { kind: 'label'; label: LabelReading }
    | { kind: 'none' };
  export const PHOTO_SYSTEM_PROMPT: string;
  // MealAi gains:
  readPhoto(photo: Photo, note: string | null, saved: SavedRef[]): Promise<PhotoReading>;
  ```
- Fake (`createFakeMealAi().readPhoto`): ignores the bytes and keys off `note`:
  - contains "label" (case-insensitive) → `{ kind: 'label', label: { name: 'Test muesli', energy: { value: 1630, unit: 'kj' }, proteinG: 10, carbsG: 60, fatG: 8, basis: 'per100g', servingG: 45 } }`
  - contains "per serving" → the same label with `basis: 'perServing', servingG: null`
  - contains "nothing" → `{ kind: 'none' }`
  - any other non-empty note → `{ kind: 'meal', lines: await this.parse(note, saved, 'eaten') }`
  - empty or null → `{ kind: 'meal', lines: await parse('2 egg, 50 g bread', saved, 'eaten') }`

  Check "per serving" before "label", since a note can contain both.

- [ ] **Step 1: Write the failing tests** in `meal-ai.test.ts`, reusing `modelReturning`:

  ```ts
  it('uses its own photo model id', () => {
    expect(PHOTO_AI_MODEL).toBe('google/gemini-2.5-flash-lite');
  });

  it('readPhoto sends the image and note, and maps a meal answer', async () => {
    const seen: { prompt?: unknown } = {};
    const line = { /* same shape as the parse test's line, amountGuessed: true */ };
    const ai = createGatewayMealAi({ model: modelReturning({ kind: 'meal', lines: [line], label: null }, seen) });
    const result = await ai.readPhoto({ bytes: new Uint8Array([1, 2, 3]), mediaType: 'image/jpeg' }, 'half a plate', saved);
    expect(result).toEqual({ kind: 'meal', lines: [line] });
    const sent = JSON.stringify(seen.prompt);
    expect(sent).toContain('image/jpeg');
    expect(sent).toContain('half a plate');
    expect(sent).toContain('Basmati rice');
  });

  it('readPhoto maps a label answer', async () => {
    const label = { name: 'Muesli', energy: { value: 1630, unit: 'kj' }, proteinG: 10, carbsG: 60, fatG: 8, basis: 'per100g', servingG: 45 };
    const ai = createGatewayMealAi({ model: modelReturning({ kind: 'label', lines: [], label }) });
    expect(await ai.readPhoto(photo, null, [])).toEqual({ kind: 'label', label });
  });

  it('readPhoto treats a label answer with no label as none', async () => {
    const ai = createGatewayMealAi({ model: modelReturning({ kind: 'label', lines: [], label: null }) });
    expect(await ai.readPhoto(photo, null, [])).toEqual({ kind: 'none' });
  });

  it('readPhoto throws MealAiUnavailableError when the model fails', async () => {
    // model whose doGenerate throws → rejects with MealAiUnavailableError
  });

  it('the photo prompt says to prefer kJ and the per 100 g column', () => {
    expect(PHOTO_SYSTEM_PROMPT).toMatch(/kJ/);
    expect(PHOTO_SYSTEM_PROMPT).toMatch(/per 100 g/);
  });

  describe('fake readPhoto', () => { /* one test per keying rule above; the default
     returns two lines named egg and bread with grams 100 and 50 */ });
  ```

- [ ] **Step 2: Run to verify failure**

  Run: `pnpm vitest run src/server/meal-ai.test.ts`
  Expected: FAIL, because `PHOTO_AI_MODEL` and `readPhoto` don't exist.

- [ ] **Step 3: Implement**
  - Use a flat output schema, not a union (Gemini structured output handles unions poorly): `{ kind: z.enum(['meal','label','none']), lines: z.array(<the existing parse line object>), label: <label object>.nullable() }`. Map it to `PhotoReading`. `kind: 'label'` with a null `label` becomes `{ kind: 'none' }`.
  - Call `generateText` with `system: PHOTO_SYSTEM_PROMPT`, `maxRetries: 0`, `abortSignal: AbortSignal.timeout(30_000)`, and `messages: [{ role: 'user', content: [{ type: 'image', image: photo.bytes, mediaType: photo.mediaType }, { type: 'text', text: <saved list + note> }] }]`. Build the text part from the existing saved-list formatting in `parsePrompt`, with `Note from the eater:\n<note or (none)>` in place of the ingredient list.
  - `PHOTO_SYSTEM_PROMPT` is built from: a first line saying it reads a photo of either a meal or a nutrition label; the `EATEN_SYSTEM_PROMPT` rules (move them into a shared `EATEN_RULES` array so both prompts use them); plus these rules, written as plain sentences:
    - judge portions against the plate, cutlery and hands in the photo;
    - split a dish into parts only when the parts are visible;
    - include visible oil and sauce;
    - follow the note where it says something the photo can't show;
    - set `kind` to `label` for a nutrition information table, reading the name from the packet;
    - read the per 100 g column when there is one, otherwise per serving with basis `perServing`;
    - give energy with its printed unit, preferring kJ when both are printed;
    - `servingG` is the printed serving size in g or ml, or null;
    - `kind` is `none` when neither food nor a label is visible.
  - The fake follows the keying rules in Interfaces.

- [ ] **Step 4: Run to verify pass**

  Run: `pnpm vitest run src/server/meal-ai.test.ts`
  Expected: PASS. Every existing test in the file still passes.

- [ ] **Step 5: Commit**

  ```bash
  git add src/server/meal-ai.ts src/server/meal-ai-fake.ts src/server/meal-ai.test.ts
  git commit -m "feat(photo): read a meal or label photo with the meal AI"
  ```

---

### Task 2: Work a photo out on the server

**Files:**
- Modify: `src/server/work-out.ts` (split out `workOutLines`)
- Create: `src/server/photo.ts`
- Test: `src/server/photo.test.ts`
- Test: `src/server/work-out.test.ts` (must still pass unchanged)

**Interfaces:**
- Consumes: `Photo`, `PhotoReading`, `LabelReading`, `MealAi.readPhoto` (Task 1).
- Produces:
  ```ts
  // work-out.ts
  export async function workOutLines(db: Db, userId: string, parsed: ParsedLine[], services: MealServices,
                                     refIds: Set<string>, kept?: Kept): Promise<WorkedLine[]>;
  // workOut keeps its signature: validates text, lists refs, parses, then calls workOutLines.
  // The empty and over-40 checks stay in workOut with their current messages.
  // One behaviour change in pass 1: when findByName(name, line.state) finds nothing and line.state
  // is not 'na', try findByName(name, 'na') before savedMatch. Label foods are saved as 'na', and the
  // AI often calls a typed packaged food 'raw'; without this, "50 g Futurelife" misses the label food.

  // photo.ts
  export const MAX_PHOTO_BYTES = 1_572_864;
  export const MAX_NOTE = 2000;
  export type LabelDraft = { name: string; per100g: Per100g | null; servingG: number | null; needsCheck: boolean };
  export type PhotoResult = { kind: 'meal'; lines: WorkedLine[] } | { kind: 'label'; label: LabelDraft };
  export class NothingInPhotoError extends Error {}
  export function labelPer100g(r: LabelReading): { per100g: Per100g | null; needsCheck: boolean };
  export async function workOutPhoto(db: Db, userId: string, photo: Photo, note: string,
                                     services: MealServices): Promise<PhotoResult>;
  ```
  `workOutPhoto` throws `ValidationError({ photo: 'Couldn\'t use that photo. Try taking it again from the camera.' })` for size or type, `ValidationError({ text: 'Keep the note to 2,000 characters.' })` for a long note, and `NothingInPhotoError` for `kind: 'none'`, zero meal lines, or more than 40 meal lines. It passes `MealAiUnavailableError` through.

- [ ] **Step 1: Write the failing tests** in `photo.test.ts` (PGlite via `setup()`, `afterEach(closeTestDbs)`):

  ```ts
  describe('labelPer100g', () => {
    it('converts kJ per 100 g to kcal', () => {
      const r = labelPer100g({ name: 'x', energy: { value: 1630, unit: 'kj' }, proteinG: 10, carbsG: 60, fatG: 8, basis: 'per100g', servingG: 45 });
      expect(r.per100g?.kcal).toBeCloseTo(389.58, 1);
      expect(r.per100g).toMatchObject({ proteinG: 10, carbsG: 60, fatG: 8 });
      expect(r.needsCheck).toBe(false);
    });
    it('scales a per-serving reading to per 100 g', () => {
      const r = labelPer100g({ name: 'x', energy: { value: 200, unit: 'kcal' }, proteinG: 5, carbsG: 30, fatG: 4, basis: 'perServing', servingG: 50 });
      expect(r.per100g).toEqual({ kcal: 400, proteinG: 10, carbsG: 60, fatG: 8 });
    });
    it('a per-serving reading with no serving size has no figures and needs a check', () => {
      expect(labelPer100g({ ...perServing, servingG: null })).toEqual({ per100g: null, needsCheck: true });
    });
    it('figures that fail per100gProblem are kept but flagged', () => {
      const r = labelPer100g({ ...per100, proteinG: 70, carbsG: 60 }); // macros total > 102
      expect(r.needsCheck).toBe(true);
      expect(r.per100g).not.toBeNull();
    });
  });

  describe('workOutPhoto', () => {
    const jpeg: Photo = { bytes: new Uint8Array(1000), mediaType: 'image/jpeg' };
    it('works a meal photo out into lines with ingredients', async () => {
      const result = await workOutPhoto(db, userId, jpeg, '', fakeServices);
      expect(result.kind).toBe('meal');
      // two lines (egg, bread), both with an ingredient, amountGuessed false (fake parse gave amounts)
    });
    it('returns a label draft without saving anything', async () => {
      const result = await workOutPhoto(db, userId, jpeg, 'label', fakeServices);
      expect(result).toMatchObject({ kind: 'label', label: { name: 'Test muesli', servingG: 45, needsCheck: false } });
      expect(await db.select().from(ingredient)).toHaveLength(0);
    });
    it('throws NothingInPhotoError for none and for a meal with no lines', ...);
    it('refuses a photo over 1.5 MB or of another type before calling the AI', async () => {
      // readPhoto stub that throws if called; bytes length MAX_PHOTO_BYTES + 1; mediaType 'image/gif'
      // → ValidationError with fields.photo === "Couldn't use that photo. Try taking it again from the camera."
    });
    it('refuses a note over 2,000 characters', ...);
  });
  ```

  And in `work-out.test.ts`, add:

  ```ts
  it('a typed raw line finds a saved food of the same name with no raw or cooked form', async () => {
    const saved = await createIngredient(db, userId, { name: 'Test muesli', state: 'na', kind: 'packaged', per100g, source: 'label' });
    const lines = await workOut(db, userId, 'x', stubAi([line({ name: 'Test muesli', state: 'raw', grams: 50 })]), undefined, 'eaten');
    expect(lines[0].ingredient?.id).toBe(saved.id);
  });
  ```

- [ ] **Step 2: Run to verify failure**

  Run: `pnpm vitest run src/server/photo.test.ts`
  Expected: FAIL, because `./photo` doesn't exist.

- [ ] **Step 3: Implement `workOutLines` and `photo.ts`.** `workOutLines` is the body of `workOut` from `const keptEntries = ...` to the end. `workOutPhoto` gets `refs` from `listSavedRefs`, calls `services.ai.readPhoto(photo, note.trim() || null, refs)`, and for a meal calls `workOutLines(db, userId, lines, services, new Set(refs.map((r) => r.id)))`. For a label it trims the name to 200 characters, falling back to "Packaged food" when blank.

- [ ] **Step 4: Run to verify pass**

  Run: `pnpm vitest run src/server/photo.test.ts src/server/work-out.test.ts`
  Expected: PASS, with work-out tests unchanged.

- [ ] **Step 5: Commit**

  ```bash
  git add src/server/work-out.ts src/server/work-out.test.ts src/server/photo.ts src/server/photo.test.ts
  git commit -m "feat(photo): work a meal or label photo out on the server"
  ```

---

### Task 3: Save a label food and log it, plus the server actions

**Files:**
- Modify: `src/server/ingredients.ts`
- Modify: `src/server/food-log.ts`
- Modify: `src/app/(app)/today/actions.ts`
- Modify: `next.config.ts`
- Test: `src/server/ingredients.test.ts`, `src/server/food-log.test.ts`, `src/app/(app)/today/actions.test.ts`

**Interfaces:**
- Consumes: `workOutPhoto`, `PhotoResult`, `NothingInPhotoError`, `MAX_PHOTO_BYTES` (Task 2); existing `checkLabel`, `upsertNamed`, `findByName`, `LabelInput`.
- Produces:
  ```ts
  // ingredients.ts
  export async function saveLabelFood(db: Db, userId: string, name: string, input: LabelInput): Promise<string>;
  // food-log.ts
  export async function logLabel(db: Db, userId: string,
    input: { name: string; label: LabelInput; grams: number; day?: Day }, now: Date): Promise<{ id: string; day: Day }>;
  // today/actions.ts
  export type PhotoActionResult = PhotoResult | { error: string };
  export async function workOutPhotoAction(form: FormData): Promise<PhotoActionResult>; // fields: photo (Blob), note (string)
  export async function logLabelAction(input: { name: string; label: LabelInput; grams: number }): Promise<EntryState>;
  ```
- `saveLabelFood` rules: name trimmed, 1 to 200 characters, else `ValidationError({ name: 'Enter a name.' })`. Figures go through `checkLabel`. With state `'na'`: if `findByName(name, 'na')` is a USDA food, save as `` `${name} (pack)` ``; otherwise call `upsertNamed(name, 'na')` with source `'label'`, kind `'packaged'`, `usdaFdcId: null`.
- `logLabel`: grams above 0 and up to 5 000, else `ValidationError({ grams: 'Enter an amount above 0, up to 5,000 g.' })`. Day rules as `resolveDay`. Refuse with `TOO_BIG_TYPED_MESSAGE` when `tooBigToEdit`. Inserts `source: 'text'`, name `` `${name}, ${Math.round(grams)} g` `` cut to 200 characters, `isEstimate: false`, `sourceNote: null`, `enteredUnit: 'kcal'`, `enteredValue: oneDecimal(kcal)`.
- `workOutPhotoAction` maps errors to messages: `MealAiUnavailableError` → AI down message; `NothingInPhotoError` → nothing-seen message; `ValidationError` → its first field message; anything else → `logUnexpected('Working out a photo', err)` plus the AI down message. A missing or non-Blob `photo` gets the bad-upload message. It reads `photo.type` as the media type and `new Uint8Array(await photo.arrayBuffer())` as the bytes.
- `logLabelAction` follows `logTypedAction`'s pattern: `ValidationError` → its fields; other errors → `logUnexpected('Logging a label', err)` plus `{ form: TRY_AGAIN }`; success → `revalidateScreens()` and `saved: 1`.
- `next.config.ts`: `experimental: { serverActions: { bodySizeLimit: '2mb' } }`. Confirm the key against the `NextConfig` type, since `tsc` rejects a wrong one.

- [ ] **Step 1: Write the failing tests**
  - `ingredients.test.ts`: `saveLabelFood` creates a `label`/`packaged`/`na` row. A second call with the same name updates that row (same id, new kcal). With a USDA row `('oil', 'na')` present, saving "oil" creates "oil (pack)" and leaves the USDA row's figures unchanged. A blank name throws `ValidationError` with `fields.name`.
  - `food-log.test.ts`: `logLabel` with 1630 kJ, P10 C60 F8, and 90 g logs kcal ≈ 350.6, protein 9, `isEstimate` false, and name "Test muesli, 90 g". 0 g and 5001 g throw with `fields.grams`.
  - `actions.test.ts` (extend the existing mocks with `workOutPhoto` and `logLabel`):
    - `workOutPhotoAction` with no photo returns `{ error: "Couldn't use that photo. Try taking it again from the camera." }`.
    - `NothingInPhotoError` returns the nothing-seen message.
    - `MealAiUnavailableError` returns "Couldn't work that out right now. Try again in a moment."
    - An unexpected DB error with the note "secret curry" logs no owner text.
    - `logLabelAction` on an unexpected error returns the try-again form error and logs no owner text.

- [ ] **Step 2: Run to verify failure**

  Run: `pnpm vitest run src/server/ingredients.test.ts src/server/food-log.test.ts "src/app/(app)/today/actions.test.ts"`
  Expected: FAIL, because the new functions are missing.

- [ ] **Step 3: Implement** the functions and the config change as specified in Interfaces.

- [ ] **Step 4: Run to verify pass**

  Run: `pnpm vitest run && pnpm tsc --noEmit`
  Expected: all unit tests PASS, and no type errors.

- [ ] **Step 5: Commit**

  ```bash
  git add src/server/ingredients.ts src/server/food-log.ts "src/app/(app)/today/actions.ts" next.config.ts src/server/*.test.ts "src/app/(app)/today/actions.test.ts"
  git commit -m "feat(photo): save and log label foods, and the photo actions"
  ```

---

### Task 4: Shrink the photo on the phone

**Files:**
- Create: `src/components/photo-shrink.ts`
- Test: `src/components/photo-shrink.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export const PHOTO_MAX_SIDE = 1280;
  export const PHOTO_QUALITY = 0.8;
  export class PhotoShrinkError extends Error {}
  export function fitWithin(width: number, height: number, max: number): { width: number; height: number };
  export async function shrinkPhoto(file: Blob, deps?: { decode?: (b: Blob) => Promise<ImageBitmap>;
    encode?: (bitmap: ImageBitmap, size: { width: number; height: number }) => Promise<Blob> }): Promise<Blob>;
  ```
  The default `decode` is `createImageBitmap(file)`, which honours EXIF orientation by default. The default `encode` draws onto an `OffscreenCanvas` when available, otherwise a `<canvas>`, and calls `convertToBlob` / `toBlob` with `image/jpeg` at `PHOTO_QUALITY`. Any decode or encode failure becomes `PhotoShrinkError`.

- [ ] **Step 1: Write the failing tests**

  ```ts
  it('keeps the aspect ratio with the longest side at 1280', () => {
    expect(fitWithin(4032, 3024, 1280)).toEqual({ width: 1280, height: 960 });
    expect(fitWithin(3024, 4032, 1280)).toEqual({ width: 960, height: 1280 });
  });
  it('never enlarges a small photo', () => {
    expect(fitWithin(800, 600, 1280)).toEqual({ width: 800, height: 600 });
  });
  it('turns a decode failure into PhotoShrinkError', async () => {
    await expect(shrinkPhoto(new Blob(['x']), { decode: async () => { throw new Error('heic'); } }))
      .rejects.toBeInstanceOf(PhotoShrinkError);
  });
  it('encodes at the fitted size', async () => { /* stub decode returns { width: 4032, height: 3024, close() {} };
     stub encode records size → { width: 1280, height: 960 } */ });
  ```

- [ ] **Step 2: Run to verify failure**

  Run: `pnpm vitest run src/components/photo-shrink.test.ts`
  Expected: FAIL, because the module is missing.

- [ ] **Step 3: Implement** as in Interfaces. `fitWithin` rounds to whole pixels.

- [ ] **Step 4: Run to verify pass**

  Run: `pnpm vitest run src/components/photo-shrink.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**

  ```bash
  git add src/components/photo-shrink.ts src/components/photo-shrink.test.ts
  git commit -m "feat(photo): shrink photos on the phone before upload"
  ```

---

### Task 5: Snap a photo, meal path

**Files:**
- Modify: `src/components/typed-food.tsx`
- Create: `src/components/photo-text.ts`
- Test: `src/components/photo-text.test.ts`
- Test: `e2e/photo.spec.ts`

**Interfaces:**
- Consumes: `workOutPhotoAction`, `PhotoActionResult` (Task 3); `shrinkPhoto`, `PhotoShrinkError` (Task 4); `useOnline`.
- Produces:
  ```ts
  // photo-text.ts
  export function photoEntryName(note: string, lineNames: string[]): string; // note trimmed if non-empty, else names joined with ", "; cut to 200
  ```
  `TypedFood` keeps its props. Task 6 adds the label branch, so leave a `label` state slot: `const [label, setLabel] = useState<LabelDraft | null>(null)`.

UI as in the spec sketch: under "Work it out", a `secondaryButton` full-width **Snap a photo** that clicks a hidden `<input type="file" accept="image/*" aria-label="Photo of your food">`. Under the button, a `noteText` line: "Typed words go with the photo." On change: take `files[0]`, reset `input.value = ''` straight away, `shrinkPhoto`, build `FormData` (`photo`, `note` = the text box), call the action inside `start`. While pending, the button reads "Reading the photo". A meal result goes to `setLines(result.lines.map(toTyped))`. An error goes to `setTextError`. `PhotoShrinkError` gives the "Couldn't open that photo" message. Offline: the button is disabled, with "Needs a connection" in place of the hint line. When logging lines that came from a photo, `logTypedAction`'s `text` is `photoEntryName(text, lines.map(labelOf))`. Track `fromPhoto` in state so typed logging keeps sending the raw text.

- [ ] **Step 1: Write the failing tests**
  - `photo-text.test.ts`: `photoEntryName('  curry ', ['rice'])` is `'curry'`. `photoEntryName('', ['egg', 'bread'])` is `'egg, bread'`. A 300-character result is cut to 200.
  - `e2e/photo.spec.ts` (copy the `setProfile` and sheet-opening helpers from `today.spec.ts`). Make the fixture with `const jpeg = await page.screenshot({ type: 'jpeg', quality: 50, clip: { x: 0, y: 0, width: 200, height: 150 } })` and upload it with `setInputFiles({ name: 'plate.jpg', mimeType: 'image/jpeg', buffer: jpeg })`.
    - `logs a meal from a photo`: with an empty note, pick the photo. The Ingredients list has 2 items, Nutrition contains "269 kcal". Log it. Eaten is "269 kcal", and the entry "egg, bread" is visible. Delete it.
    - `a photo with nothing in it says so and keeps the note`: type "nothing", pick the photo. The alert has "Couldn't see any food or a label in that photo." and the box still holds "nothing".
    - `the same photo can be picked twice`: pick, see the list, tap Change, pick the same buffer again, and the list shows again.
    - `snap a photo is disabled offline`: `context.setOffline(true)`. The button is disabled and "Needs a connection" is visible.

- [ ] **Step 2: Run to verify failure**

  Run: `pnpm vitest run src/components/photo-text.test.ts && pnpm e2e e2e/photo.spec.ts`
  Expected: FAIL, with no module and no "Snap a photo" button.

- [ ] **Step 3: Implement** `photo-text.ts` and the `TypedFood` changes as described.

- [ ] **Step 4: Run to verify pass**

  Run: `pnpm vitest run && pnpm e2e e2e/photo.spec.ts e2e/today.spec.ts`
  Expected: PASS, with typed-food e2e unchanged.

- [ ] **Step 5: Commit**

  ```bash
  git add src/components/typed-food.tsx src/components/photo-text.ts src/components/photo-text.test.ts e2e/photo.spec.ts
  git commit -m "feat(photo): snap a meal photo from Add food"
  ```

---

### Task 6: The label screen

**Files:**
- Create: `src/components/label-food.tsx`
- Modify: `src/components/typed-food.tsx` (render `LabelFood` when `label` is set)
- Modify: `src/components/meals/line-list.tsx` only if the label fields need extracting for reuse (see below)
- Test: `e2e/photo.spec.ts`

**Interfaces:**
- Consumes: `LabelDraft` (Task 2), `logLabelAction` (Task 3), `labelStart(p, unit)` from `meals/line-list`, `forGrams`, `formatEnergy`.
- Produces:
  ```tsx
  export function LabelFood(props: { draft: LabelDraft; unit: EnergyUnit; onDone: () => void; onChange: () => void }): JSX.Element;
  ```

The layout follows the spec sketch, as a `section` with `aria-label="Label"`:
- A Name field holding the draft name.
- A per 100 g line: energy in the owner's unit, then P, C and F, with a "label" badge.
- A **Change figures** `MoreDetail`, holding energy, protein, carbs and fat per 100 g fields filled from `labelStart(draft.per100g, unit)`. It's open when `draft.per100g` is null or `draft.needsCheck`, and then shows "Check these figures against the label." When `LineFixPanel`'s label fields can be extracted into a shared component without changing its behaviour, reuse them; otherwise write the four fields here with the same labels and limits.
- **Servings** (`type="number"`, `inputMode="decimal"`, step 0.1, default "1"), with "1 serving = {servingG} g" beside it. It's shown only when `servingG` is set.
- **or grams**, which overrides servings when filled.
- A live total line computed from the current figures and the amount.
- **Change** calls `onChange`, back to the empty form with the note kept. **Log it** calls `logLabelAction({ name, label: { value, unit, proteinG, carbsG, fatG }, grams })` with grams = the grams field, or servings × servingG. It's disabled until both the figures and the amount are valid. Server field errors show under their fields. Success calls `onDone`, which clears the text and the state.

- [ ] **Step 1: Write the failing e2e tests** in `e2e/photo.spec.ts`:
  - `logs a label at two servings`: type "label" and pick the photo. The Label section shows "Test muesli" and "1 serving = 45 g". Set Servings to 2, and the total shows "351 kcal". Log it. Eaten is "351 kcal", the entry "Test muesli, 90 g" is visible, and it has no "estimate" badge.
  - `grams override servings`: type "label", pick, fill "or grams" with 30, and the total shows "117 kcal".
  - `a per-serving label with no serving size asks for the figures`: type "per serving label", pick. "Check these figures against the label." is visible, the energy field is empty, and Log it is disabled.
  - `a logged label food is reused when typed`: after logging the label, type "50 g Test muesli" (the fake parser wants the amount first) and Work it out. The line's source badge reads "label".

- [ ] **Step 2: Run to verify failure**

  Run: `pnpm e2e e2e/photo.spec.ts`
  Expected: the new tests FAIL, because there's no Label section.

- [ ] **Step 3: Implement** `LabelFood` and wire it into `TypedFood`'s photo result (`result.kind === 'label'` → `setLabel(result.label)`).

- [ ] **Step 4: Run to verify pass**

  Run: `pnpm vitest run && pnpm e2e && pnpm lint && pnpm tsc --noEmit`
  Expected: all PASS.

- [ ] **Step 5: Commit**

  ```bash
  git add src/components/label-food.tsx src/components/typed-food.tsx src/components/meals/line-list.tsx e2e/photo.spec.ts
  git commit -m "feat(photo): label screen with servings or grams"
  ```

---

### Task 7: Live check of the prompt (owner present)

No code, unless the prompt needs tuning.

- [ ] **Step 1:** With the real Gateway key in `apps/web/.env.local`, run `pnpm dev` and use the Snap a photo button on three real photos the owner supplies: a plain meal, a mixed dish with a note, and an SA label that prints kJ. Wait about 25 s between attempts, for the free tier's per-minute limit.
- [ ] **Step 2:** Check that the label kcal matches the packet (kJ / 4.184) and that the meal grams are within a believable range. If either is off, adjust the wording of `PHOTO_SYSTEM_PROMPT` only, re-run Task 1's tests, and commit with `fix(photo): tune the photo prompt`.
- [ ] **Step 3:** If meal portions stay poor after tuning, report that to the owner. Switching `PHOTO_AI_MODEL` to `google/gemini-2.5-flash` is their decision.
