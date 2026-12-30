import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { draftPage, dropDraft, keepDraft, readDraft } from './draft-store';
import { blankForm } from './form-state';

const blank = blankForm('2026-12-16');

beforeEach(() => {
  const held = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => held.set(key, value),
    removeItem: (key: string) => held.delete(key),
  });
});
afterEach(() => vi.unstubAllGlobals());

it('keeps one draft for each page, so typing on one never costs another', () => {
  const [today, plan] = [draftPage({ pastDay: null, planId: null }), draftPage({ pastDay: null, planId: 'p1' })];
  keepDraft(today, { id: 'a', form: { ...blank, distance: '5' } });
  keepDraft(plan, { id: 'b', form: { ...blank, distance: '8' } });
  expect(readDraft(today, blank)?.form.distance).toBe('5');
  dropDraft(today);
  expect(readDraft(today, blank)).toBeNull();
  expect(readDraft(plan, blank)?.id).toBe('b');
});

it("finds a plan's draft again after its day has gone by", () => {
  expect(draftPage({ pastDay: '2026-12-16', planId: 'p1' })).toBe(draftPage({ pastDay: null, planId: 'p1' }));
  expect(draftPage({ pastDay: '2026-12-16', planId: null })).not.toBe(draftPage({ pastDay: null, planId: null }));
});

it('opens a draft whose day was cleared on the day of the page', () => {
  keepDraft('x', { id: 'a', form: { ...blank, day: '', distance: '5' } });
  expect(readDraft('x', blank)?.form).toMatchObject({ day: '2026-12-16', distance: '5' });
});

it('gives nothing for a draft that cannot be read', () => {
  localStorage.setItem('lifeos-timed-draft:x', '{"id":');
  expect(readDraft('x', blank)).toBeNull();
  localStorage.setItem('lifeos-timed-draft:x', '{"id":"a","form":{}}');
  expect(readDraft('x', blank)).toBeNull();
});
