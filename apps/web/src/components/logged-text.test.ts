import { describe, expect, it } from 'vitest';
import { loggedText, removedText } from './logged-text';

describe('logged text', () => {
  const entry = { id: 'e1', day: '2026-12-21', name: '2 egg, 50 g bread', kcal: 269 };

  it('says what was logged, in the owner unit', () => {
    expect(loggedText(entry, 'kcal', '2026-12-21')).toBe('Logged 269 kcal: 2 egg, 50 g bread.');
    expect(loggedText(entry, 'kj', '2026-12-21')).toBe('Logged 1,125 kJ: 2 egg, 50 g bread.');
    expect(loggedText({ id: 'e2', day: '2026-12-21', name: 'Overnight oats', kcal: 1138 }, 'kcal', '2026-12-21')).toBe('Logged 1,138 kcal: Overnight oats.');
  });

  it('names the day when the log landed on another day', () => {
    const other = { id: 'e3', day: '2026-12-20', name: 'Toast', kcal: 300 };
    expect(loggedText(other, 'kcal', '2026-12-21')).toBe('Logged 300 kcal on Sun 20 Dec: Toast.');
    expect(loggedText(other, 'kj', '2026-12-21')).toBe('Logged 1,255 kJ on Sun 20 Dec: Toast.');
  });

  it('says what was removed', () => {
    expect(removedText(entry)).toBe('Removed 2 egg, 50 g bread.');
  });
});
