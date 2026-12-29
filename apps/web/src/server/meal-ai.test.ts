import { APICallError } from 'ai';
import { describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
import {
  EATEN_SYSTEM_PROMPT,
  MEAL_AI_MODEL,
  MealAiUnavailableError,
  isAiBusy,
  PARSE_SYSTEM_PROMPT,
  PHOTO_AI_MODEL,
  PHOTO_SYSTEM_PROMPT,
  PHOTO_TIMEOUT_MS,
  RESOLVE_SYSTEM_PROMPT,
  SUGGEST_SYSTEM_PROMPT,
  createGatewayMealAi,
  parsePrompt,
  photoNotePrompt,
  suggestPrompt,
  type SavedRef,
} from './meal-ai';
import { createFakeMealAi } from './meal-ai-fake';

function modelReturning(json: unknown, seen?: { prompt?: unknown }) {
  return new MockLanguageModelV4({
    doGenerate: async (options) => {
      if (seen) seen.prompt = options.prompt;
      return {
        content: [{ type: 'text', text: JSON.stringify(json) }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: {
          inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 20, text: 20, reasoning: undefined },
        },
        warnings: [],
      };
    },
  });
}

const saved: SavedRef[] = [{ id: 'abc', name: 'Basmati rice', state: 'raw' }];

describe('gateway meal AI', () => {
  it('uses the documented default model id', () => {
    expect(MEAL_AI_MODEL).toBe('google/gemini-2.5-flash-lite');
  });

  it("gateway parse returns the model's lines", async () => {
    const line = {
      text: '1 cup basmati rice',
      name: 'basmati rice',
      state: 'raw',
      quantity: 1,
      unit: 'cup',
      grams: 185,
      amountGuessed: false,
      estimate: { kcal: 360, proteinG: 7, carbsG: 80, fatG: 0.7, fibreG: null },
      kind: 'generic',
      savedId: 'abc',
      search: 'rice, basmati, raw',
    };
    const seen: { prompt?: unknown } = {};
    const ai = createGatewayMealAi({ model: modelReturning({ lines: [line] }, seen) });
    const result = await ai.parse('1 cup basmati rice', saved);
    expect(result).toEqual([line]);
    const sent = JSON.stringify(seen.prompt);
    expect(sent).toContain('Basmati rice');
    expect(sent).toContain('abc');
    expect(parsePrompt('x', saved)).toContain('Basmati rice');
  });

  it('only food that was eaten gets its missing amounts guessed', async () => {
    const seen: { prompt?: unknown } = {};
    const ai = createGatewayMealAi({ model: modelReturning({ lines: [] }, seen) });
    await ai.parse('coffee with milk', [], 'eaten');
    expect(JSON.stringify(seen.prompt)).toContain(JSON.stringify(EATEN_SYSTEM_PROMPT).slice(1, -1));
    await ai.parse('coffee with milk', []);
    expect(JSON.stringify(seen.prompt)).toContain(JSON.stringify(PARSE_SYSTEM_PROMPT).slice(1, -1));
  });

  it('gateway errors become MealAiUnavailableError and keep the cause', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const original = new Error('network down');
    const model = new MockLanguageModelV4({
      doGenerate: async () => {
        throw original;
      },
    });
    const ai = createGatewayMealAi({ model });
    const parseErr = await ai.parse('rice', []).catch((e: unknown) => e);
    expect(parseErr).toBeInstanceOf(MealAiUnavailableError);
    expect((parseErr as Error).cause).toBe(original);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(String(spy.mock.calls[0][0])).toContain('parse');
    expect(String(spy.mock.calls[0][0])).not.toContain('rice');

    const item = { key: 0, name: 'rice', state: 'raw' as const, kind: 'generic' as const, candidates: [] };
    const resolveErr = await ai.resolve([item]).catch((e: unknown) => e);
    expect(resolveErr).toBeInstanceOf(MealAiUnavailableError);
    expect((resolveErr as Error).cause).toBe(original);
    expect(String(spy.mock.calls[1][0])).toContain('resolve');
    spy.mockRestore();
  });

  it('a failed call logs no owner text', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const model = new MockLanguageModelV4({
      doGenerate: async () => {
        throw new Error('2 eggs and toast');
      },
    });
    await createGatewayMealAi({ model })
      .parse('2 eggs and toast', [])
      .catch(() => undefined);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(String(spy.mock.calls[0][0])).not.toContain('2 eggs');
    expect(String(spy.mock.calls[0][0])).toBe('meal AI parse failed: Error');
    spy.mockRestore();
  });

  it('resolve with no items returns nothing without calling the model', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: async () => {
        throw new Error('should not be called');
      },
    });
    expect(await createGatewayMealAi({ model }).resolve([])).toEqual([]);
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it('a reply that does not match the schema becomes MealAiUnavailableError', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const ai = createGatewayMealAi({ model: modelReturning({ nope: true }) });
    await expect(ai.parse('rice', [])).rejects.toBeInstanceOf(MealAiUnavailableError);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('gateway resolve returns resolutions', async () => {
    const resolutions = [
      { key: 0, fdcId: 123, estimate: null },
      { key: 1, fdcId: null, estimate: { kcal: 250, proteinG: 5, carbsG: 40, fatG: 8, fibreG: 4 } },
    ];
    const ai = createGatewayMealAi({ model: modelReturning({ resolutions }) });
    const result = await ai.resolve([
      { key: 0, name: 'rice', state: 'raw', kind: 'generic', candidates: [{ fdcId: 123, description: 'Rice' }] },
      { key: 1, name: 'teriyaki sauce', state: 'na', kind: 'packaged', candidates: [] },
    ]);
    expect(result).toEqual(resolutions);
  });

  it('items with no candidates are asked for estimates only, with no place for an id', async () => {
    const estimate = { kcal: 370, proteinG: 14, carbsG: 60, fatG: 7, fibreG: 10 };
    const model = modelReturning({ resolutions: [{ key: 0, estimate }] });
    const item = { key: 0, name: 'rolled oats', state: 'raw' as const, kind: 'generic' as const, candidates: [] };
    expect(await createGatewayMealAi({ model }).resolve([item])).toEqual([{ key: 0, fdcId: null, estimate }]);
    expect(JSON.stringify(model.doGenerateCalls[0].responseFormat)).not.toContain('fdcId');
  });

  it('one item without an estimate does not lose the others', async () => {
    const estimate = { kcal: 370, proteinG: 14, carbsG: 60, fatG: 7, fibreG: 10 };
    const resolutions = [{ key: 0, estimate }, { key: 1, estimate: null }];
    const items = ['oats', 'asdf'].map((name, key) => ({ key, name, state: 'na' as const, kind: 'generic' as const, candidates: [] }));
    expect(await createGatewayMealAi({ model: modelReturning({ resolutions }) }).resolve(items)).toEqual(
      resolutions.map((r) => ({ ...r, fdcId: null })),
    );
  });

  it('an estimate or a label without a fibre field has fibre not known, though the field is asked for', async () => {
    const figures = { kcal: 130, proteinG: 3, carbsG: 28, fatG: 0.3 };
    const line = {
      text: 'rice', name: 'rice', state: 'cooked', quantity: null, unit: null, grams: 100,
      amountGuessed: false, estimate: figures, kind: 'generic', savedId: null, search: null,
    };
    const model = modelReturning({ lines: [line] });
    const [parsed] = await createGatewayMealAi({ model }).parse('rice', []);
    expect(parsed.estimate).toEqual({ ...figures, fibreG: null });
    expect(JSON.stringify(model.doGenerateCalls[0].responseFormat)).toContain('"required":["kcal","proteinG","carbsG","fatG","fibreG"]');
    expect(JSON.stringify(model.doGenerateCalls[0].responseFormat)).toContain('"amountGuessed","estimate","kind"');

    const label = {
      name: 'Muesli', energy: { value: 1630, unit: 'kj' }, proteinG: 10, carbsG: 60, fatG: 8,
      basis: 'per100g', servingG: 45, servingName: null,
    };
    const photo = { bytes: new Uint8Array([1, 2, 3]), mediaType: 'image/jpeg' as const };
    const reading = await createGatewayMealAi({ model: modelReturning({ kind: 'label', lines: [], label }) }).readPhoto(photo, null, []);
    expect(reading).toMatchObject({ kind: 'label', label: { name: 'Muesli', fibreG: null } });
  });
});

describe('gateway readPhoto', () => {
  const photo = { bytes: new Uint8Array([1, 2, 3]), mediaType: 'image/jpeg' as const };
  const label = {
    name: 'Muesli',
    energy: { value: 1630, unit: 'kj' },
    proteinG: 10,
    carbsG: 60,
    fatG: 8,
    fibreG: null,
    basis: 'per100g',
    servingG: 45,
    servingName: '2 biscuits',
  };

  it('uses its own photo model id', () => {
    expect(PHOTO_AI_MODEL).toBe('google/gemini-2.5-flash-lite');
  });

  it('readPhoto sends the image and note, and maps a meal answer', async () => {
    const seen: { prompt?: unknown } = {};
    const line = {
      text: 'rice',
      name: 'basmati rice',
      state: 'cooked',
      quantity: null,
      unit: null,
      grams: 150,
      amountGuessed: true,
      estimate: { kcal: 130, proteinG: 3, carbsG: 28, fatG: 0.3, fibreG: null },
      kind: 'generic',
      savedId: 'abc',
      search: 'rice, basmati, cooked',
    };
    const ai = createGatewayMealAi({ model: modelReturning({ kind: 'meal', lines: [line], label: null }, seen) });
    const result = await ai.readPhoto(photo, 'half a plate', saved);
    expect(result).toEqual({ kind: 'meal', lines: [line] });
    const sent = JSON.stringify(seen.prompt);
    expect(sent).toContain('image/jpeg');
    expect(sent).toContain('half a plate');
    expect(sent).toContain('Basmati rice');
  });

  it('readPhoto maps a label answer', async () => {
    const ai = createGatewayMealAi({ model: modelReturning({ kind: 'label', lines: [], label }) });
    expect(await ai.readPhoto(photo, null, [])).toEqual({ kind: 'label', label });
  });

  it('readPhoto maps a none answer', async () => {
    const ai = createGatewayMealAi({ model: modelReturning({ kind: 'none', lines: [], label: null }) });
    expect(await ai.readPhoto(photo, null, [])).toEqual({ kind: 'none' });
  });

  it('readPhoto treats a label answer with no label as none', async () => {
    const ai = createGatewayMealAi({ model: modelReturning({ kind: 'label', lines: [], label: null }) });
    expect(await ai.readPhoto(photo, null, [])).toEqual({ kind: 'none' });
  });

  it('readPhoto throws MealAiUnavailableError when the model fails', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const original = new Error('network down');
    const model = new MockLanguageModelV4({
      doGenerate: async () => {
        throw original;
      },
    });
    const err = await createGatewayMealAi({ model })
      .readPhoto(photo, 'secret note', [])
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MealAiUnavailableError);
    expect((err as Error).cause).toBe(original);
    expect(String(spy.mock.calls[0][0])).toContain('readPhoto');
    expect(String(spy.mock.calls[0][0])).not.toContain('secret note');
    spy.mockRestore();
  });

  it('the photo prompt treats served food as cooked and drops the as-bought rule', () => {
    expect(PHOTO_SYSTEM_PROMPT).not.toContain('as bought');
    expect(PHOTO_SYSTEM_PROMPT).toMatch(/served/);
    expect(PHOTO_SYSTEM_PROMPT).toMatch(/cooked/);
    expect(EATEN_SYSTEM_PROMPT).toContain('as bought');
    expect(PARSE_SYSTEM_PROMPT).toContain('as bought');
  });

  it('readPhoto makes one attempt only, even for a retryable error', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const model = new MockLanguageModelV4({
      doGenerate: async () => {
        // A plain Error is never retried, so only an APICallError marked retryable
        // shows whether maxRetries is really 0.
        throw new APICallError({
          message: 'Service unavailable',
          url: 'https://ai-gateway.vercel.sh',
          requestBodyValues: {},
          statusCode: 503,
          isRetryable: true,
        });
      },
    });
    await createGatewayMealAi({ model }).readPhoto(photo, null, []).catch(() => {});
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(PHOTO_TIMEOUT_MS).toBe(30_000);
    spy.mockRestore();
  });

  it('the photo prompt says to prefer kJ and the per 100 g column', () => {
    expect(PHOTO_SYSTEM_PROMPT).toMatch(/kJ/);
    expect(PHOTO_SYSTEM_PROMPT).toMatch(/per 100 g/);
  });
});

describe('fake readPhoto', () => {
  const photo = { bytes: new Uint8Array([1]), mediaType: 'image/png' as const };
  const label = {
    name: 'Test muesli',
    energy: { value: 1630, unit: 'kj' as const },
    proteinG: 10,
    carbsG: 60,
    fatG: 8,
    fibreG: null,
    basis: 'per100g' as const,
    servingG: 45,
    servingName: '1 bowl',
  };

  it('a note with "label" gives a per 100 g label', async () => {
    expect(await createFakeMealAi().readPhoto(photo, 'The Label', [])).toEqual({ kind: 'label', label });
  });

  it('a note with "per serving" gives a per serving label, even with "label" in it', async () => {
    expect(await createFakeMealAi().readPhoto(photo, 'label, per serving', [])).toEqual({
      kind: 'label',
      label: { ...label, basis: 'perServing', servingG: null, servingName: null },
    });
  });

  it('purpose label gives the test label with a null note, and none for "nothing"', async () => {
    expect(await createFakeMealAi().readPhoto(photo, null, [], 'label')).toEqual({ kind: 'label', label });
    expect(await createFakeMealAi().readPhoto(photo, 'nothing here', [], 'label')).toEqual({ kind: 'none' });
  });

  it('purpose label with "label, per serving" gives the per serving label', async () => {
    expect(await createFakeMealAi().readPhoto(photo, 'label, per serving', [], 'label')).toEqual({
      kind: 'label',
      label: { ...label, basis: 'perServing', servingG: null, servingName: null },
    });
  });

  it('a note with "nothing" gives none', async () => {
    expect(await createFakeMealAi().readPhoto(photo, 'nothing here', [])).toEqual({ kind: 'none' });
  });

  it('any other note is parsed as what was eaten', async () => {
    const result = await createFakeMealAi().readPhoto(photo, '200 g chicken breast', []);
    expect(result.kind).toBe('meal');
    if (result.kind === 'meal') expect(result.lines.map((l) => l.grams)).toEqual([200]);
  });

  it('an empty or missing note gives the default two lines', async () => {
    for (const note of [null, '', '   ']) {
      const result = await createFakeMealAi().readPhoto(photo, note, []);
      expect(result.kind).toBe('meal');
      if (result.kind === 'meal') {
        expect(result.lines.map((l) => [l.name, l.grams])).toEqual([
          ['egg', 100],
          ['bread', 50],
        ]);
      }
    }
  });
});

describe('fake meal AI', () => {
  it('fake parse reads grams, counts and missing amounts', async () => {
    const lines = await createFakeMealAi().parse('200 g chicken breast, 2 egg, salt', []);
    expect(lines.map((l) => l.grams)).toEqual([200, 100, null]);
    expect(lines.map((l) => l.name)).toEqual(['chicken breast', 'egg', 'salt']);
    expect(lines[0].text).toBe('200 g chicken breast');
  });

  it('fake parse guesses a missing amount only for food that was eaten', async () => {
    const lines = await createFakeMealAi().parse('2 egg, bread', [], 'eaten');
    expect(lines.map((l) => [l.grams, l.amountGuessed])).toEqual([
      [100, false],
      [100, true],
    ]);
  });

  it('fake parse splits on newlines and reads ml', async () => {
    const lines = await createFakeMealAi().parse('250 ml milk\n1.5 cooked rice', []);
    expect(lines.map((l) => l.grams)).toEqual([250, 75]);
    expect(lines[1].state).toBe('cooked');
  });

  it('fake parse marks sauce as packaged and matches a saved ref', async () => {
    const refs: SavedRef[] = [
      { id: 'r1', name: 'Chicken Breast', state: 'cooked' },
      { id: 'r2', name: 'Chicken Breast', state: 'raw' },
    ];
    const lines = await createFakeMealAi().parse('100 g chicken breast, 20 g soy sauce', refs);
    expect(lines[0].savedId).toBe('r2');
    expect(lines[0].kind).toBe('generic');
    expect(lines[1].kind).toBe('packaged');
    expect(lines[1].savedId).toBeNull();
    expect(lines[1].search).toBe('soy sauce');
  });

  it('fake resolve picks the first candidate or estimates', async () => {
    const out = await createFakeMealAi().resolve([
      { key: 0, name: 'a', state: 'raw', kind: 'generic', candidates: [{ fdcId: 7, description: 'A' }] },
      { key: 1, name: 'b', state: 'raw', kind: 'generic', candidates: [] },
    ]);
    expect(out).toEqual([
      { key: 0, fdcId: 7, estimate: null },
      { key: 1, fdcId: null, estimate: { kcal: 250, proteinG: 5, carbsG: 40, fatG: 8, fibreG: 4 } },
    ]);
  });
});

describe('serving prompts', () => {
  it('the saved list carries each serving', () => {
    const prompt = parsePrompt('2 weet-bix', [
      { id: 'a', name: 'Weet-Bix', state: 'na', servingG: 45, servingName: '2 biscuits' },
      { id: 'b', name: 'Jungle Oats', state: 'na', servingG: 40, servingName: null },
      { id: 'c', name: 'Rice', state: 'cooked' },
    ]);
    expect(prompt).toContain('- id a: Weet-Bix (na), serving 45 g (2 biscuits)');
    expect(prompt).toContain('- id b: Jungle Oats (na), serving 40 g');
    expect(prompt).toContain('- id c: Rice (cooked)\n');
  });

  it('the typed, recipe and photo prompts all carry the serving arithmetic', () => {
    for (const p of [EATEN_SYSTEM_PROMPT, PARSE_SYSTEM_PROMPT, PHOTO_SYSTEM_PROMPT]) {
      expect(p).toContain('one biscuit is 22.5 g');
      expect(p).toContain('Two servings of a 45 g serving is 90 g');
      expect(p).toContain('An amount written in grams always wins');
    }
  });

  it('only the typed prompt says to use one serving when no amount is written', () => {
    expect(EATEN_SYSTEM_PROMPT).toContain('use one serving, and set "amountGuessed" to true');
    expect(PHOTO_SYSTEM_PROMPT).not.toContain('use one serving');
    expect(PHOTO_SYSTEM_PROMPT).not.toContain('When no amount is written for a saved ingredient');
    expect(PARSE_SYSTEM_PROMPT).not.toContain('use one serving');
    expect(PARSE_SYSTEM_PROMPT).not.toContain('When no amount is written for a saved ingredient');
  });

  it('the photo prompt counts visible pieces against the serving', () => {
    expect(PHOTO_SYSTEM_PROMPT).toContain(
      'Count visible pieces or servings of a saved food against its serving; otherwise judge the portion from the photo.',
    );
    expect(EATEN_SYSTEM_PROMPT).not.toContain('Count visible pieces');
    expect(PARSE_SYSTEM_PROMPT).not.toContain('Count visible pieces');
  });

  it('the recipe prompt keeps amountGuessed false and does not contradict itself', () => {
    expect(PARSE_SYSTEM_PROMPT).toContain('"amountGuessed" is always false');
    expect(PARSE_SYSTEM_PROMPT).not.toContain('set "amountGuessed" to true');
  });

  it('a label scan tells the AI it is a label scan', () => {
    expect(photoNotePrompt(null, [], 'label')).toMatch(/scanning a nutrition label/);
    expect(photoNotePrompt(null, [], 'log')).not.toMatch(/scanning a nutrition label/);
  });

  it('the photo prompt asks for a servingName', () => {
    expect(PHOTO_SYSTEM_PROMPT).toContain('"servingName"');
  });

  it('tells every reader what has no fibre, and never to guess a label', () => {
    for (const prompt of [PARSE_SYSTEM_PROMPT, EATEN_SYSTEM_PROMPT, PHOTO_SYSTEM_PROMPT, SUGGEST_SYSTEM_PROMPT, RESOLVE_SYSTEM_PROMPT]) {
      expect(prompt).toContain('It is 0 for plain meat, fish, eggs, plain dairy, oils and sugar.');
    }
    expect(PHOTO_SYSTEM_PROMPT).toContain('Never estimate the fibre on a label.');
  });
});

describe('isAiBusy', () => {
  const apiError = (statusCode: number) =>
    new APICallError({ message: 'x', url: 'https://ai-gateway.vercel.sh', requestBodyValues: {}, statusCode });

  it('is true for a 429 cause, direct or nested, and false otherwise', () => {
    expect(isAiBusy(new MealAiUnavailableError(undefined, { cause: apiError(429) }))).toBe(true);
    const nested = new Error('retries failed', { cause: apiError(429) });
    expect(isAiBusy(new MealAiUnavailableError(undefined, { cause: nested }))).toBe(true);
    expect(isAiBusy(new MealAiUnavailableError(undefined, { cause: apiError(503) }))).toBe(false);
    expect(isAiBusy(new MealAiUnavailableError())).toBe(false);
    expect(isAiBusy(apiError(429))).toBe(false);
    expect(isAiBusy(null)).toBe(false);
  });
});

describe('gateway suggest', () => {
  const line = (name: string, grams: number) => ({
    text: `${grams} g ${name}`,
    name,
    state: 'cooked',
    quantity: grams,
    unit: 'g',
    grams,
    amountGuessed: false,
    estimate: { kcal: 150, proteinG: 20, carbsG: 10, fatG: 3, fibreG: null },
    kind: 'generic',
    savedId: null,
    search: name,
  });
  const aim = { kcalCeiling: 400, proteinG: 30, fatG: 10, carbsG: 20 };

  it('puts the owner’s figures and saved foods in the prompt', () => {
    const prompt = suggestPrompt(aim, saved);
    expect(prompt).toContain('400 kcal');
    expect(prompt).toContain('30 g protein');
    expect(prompt).toContain('10 g fat');
    expect(prompt).toContain('20 g carbs');
    expect(prompt).toContain('Basmati rice');
  });

  it('returns the ideas the model gives', async () => {
    const seen: { prompt?: unknown } = {};
    const ideas = [
      { name: 'Chicken and rice', lines: [line('chicken breast', 150), line('basmati rice', 100)] },
      { name: 'Eggs on toast', lines: [line('egg', 100)] },
    ];
    const ai = createGatewayMealAi({ model: modelReturning({ ideas }, seen) });
    expect(await ai.suggest(aim, saved)).toEqual(ideas);
    expect(JSON.stringify(seen.prompt)).toContain('400 kcal');
  });

  it('a malformed answer is unavailable', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const ai = createGatewayMealAi({ model: modelReturning({ ideas: 'nope' }) });
    await expect(ai.suggest(aim, saved)).rejects.toBeInstanceOf(MealAiUnavailableError);
    expect(String(spy.mock.calls[0][0])).toContain('suggest');
    spy.mockRestore();
  });

  it('more than three ideas is unavailable', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const idea = { name: 'A', lines: [line('egg', 100)] };
    const ai = createGatewayMealAi({ model: modelReturning({ ideas: [idea, idea, idea, idea] }) });
    await expect(ai.suggest(aim, saved)).rejects.toBeInstanceOf(MealAiUnavailableError);
    spy.mockRestore();
  });
});

describe('fake suggest', () => {
  it('gives two fixed ideas whose lines carry figures', async () => {
    const ideas = await createFakeMealAi().suggest({ kcalCeiling: 400, proteinG: 30, fatG: 10, carbsG: 20 }, []);
    expect(ideas.map((i) => i.name)).toEqual(['Chicken and rice', 'Eggs on toast']);
    expect(ideas[0].lines.map((l) => [l.name, l.grams])).toEqual([['chicken breast', 150], ['basmati rice', 150]]);
    expect(ideas.flatMap((i) => i.lines).every((l) => l.estimate)).toBe(true);
  });
});
