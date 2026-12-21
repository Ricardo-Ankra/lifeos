import { describe, expect, it } from 'vitest';
import { loggedText, removedText } from './logged-text';

describe('logged text', () => {
  const entry = { id: 'e1', name: '2 egg, 50 g bread', kcal: 269 };

  it('says what was logged, in the owner unit', () => {
    expect(loggedText(entry, 'kcal')).toBe('Logged 269 kcal: 2 egg, 50 g bread.');
    expect(loggedText(entry, 'kj')).toBe('Logged 1,125 kJ: 2 egg, 50 g bread.');
    expect(loggedText({ id: 'e2', name: 'Overnight oats', kcal: 1138 }, 'kcal')).toBe('Logged 1,138 kcal: Overnight oats.');
  });

  it('says what was removed', () => {
    expect(removedText(entry)).toBe('Removed 2 egg, 50 g bread.');
  });
});
