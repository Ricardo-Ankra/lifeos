import { describe, expect, it } from 'vitest';
import { formatEnergy } from '@/domain/energy';
import { aimText, insteadLabel, insteadNote, noFitNotes, totalsText } from './suggest-text';

describe('suggest text', () => {
  const aim = { kcalCeiling: 400, proteinG: 30, fatG: 10, carbsG: 20 };

  it('says what is left to aim for', () => {
    expect(aimText(aim, 'kcal')).toBe('For 400 kcal · 30 g protein · 10 g fat · 20 g carbs left');
    expect(aimText(aim, 'kj').startsWith(`For ${formatEnergy(400, 'kj')}`)).toBe(true);
  });

  it('shows a macro already over as 0 g', () => {
    expect(aimText({ ...aim, fatG: -4.2 }, 'kcal')).toContain('0 g fat');
  });

  it('says what a suggestion adds up to', () => {
    expect(totalsText({ kcal: 385.4, proteinG: 31.2, fatG: 12.6, carbsG: 36, fibreG: 0, fibreUnknownKcal: 0 }, 'kcal')).toBe(
      '385 kcal · P 31 g · F 13 g · C 36 g',
    );
  });

  it('names the planned meal a suggestion stands in for', () => {
    const dinner = { planItemId: 'p1', slot: 'dinner' as const, name: 'Beef stir-fry', nutrition: { kcal: 500, proteinG: 30, fatG: 15, carbsG: 40, fibreG: 0, fibreUnknownKcal: 0 } };
    expect(insteadLabel(dinner)).toBe('Instead of your dinner: Beef stir-fry');
    expect(insteadNote(dinner)).toBe('Instead of your dinner.');
  });

  it('reads the same for every planned meal', () => {
    const dinner = { planItemId: 'p1', slot: 'dinner' as const, name: 'Beef stir-fry', nutrition: { kcal: 500, proteinG: 30, fatG: 15, carbsG: 40, fibreG: 0, fibreUnknownKcal: 0 } };
    for (const slot of ['breakfast', 'lunch', 'dinner', 'snack'] as const) {
      expect(insteadLabel({ ...dinner, slot, name: 'Oats' })).toBe(`Instead of your ${slot}: Oats`);
      expect(insteadNote({ ...dinner, slot })).toBe(`Instead of your ${slot}.`);
    }
  });

  it('says whose answer is empty when a source gave no cards', () => {
    const saved = { ai: false };
    const ai = { ai: true };
    expect(noFitNotes([], false)).toEqual(['None of your saved food fits what’s left.']);
    expect(noFitNotes([], true)).toEqual(['None of your saved food fits what’s left.', 'The AI had no ideas that fit. Try again later.']);
    expect(noFitNotes([saved], true)).toEqual(['The AI had no ideas that fit. Try again later.']);
    expect(noFitNotes([saved], false)).toEqual([]);
    expect(noFitNotes([ai], true)).toEqual(['None of your saved food fits what’s left.']);
  });
});
