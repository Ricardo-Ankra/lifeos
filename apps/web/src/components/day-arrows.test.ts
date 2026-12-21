import { describe, expect, it } from 'vitest';
import { dayArrows } from './day-arrows';

describe('dayArrows', () => {
  it('names only the day before on today', () => {
    expect(dayArrows('2026-12-18', '2026-12-18')).toEqual({
      back: { day: '2026-12-17', text: 'Thu', label: 'Previous day, Thursday' },
      forward: null,
    });
  });

  it('says Today for the forward arrow from yesterday', () => {
    expect(dayArrows('2026-12-17', '2026-12-18').forward).toEqual({
      day: '2026-12-18',
      text: 'Today',
      label: 'Next day, today',
    });
  });

  it('names both neighbours on an earlier day', () => {
    expect(dayArrows('2026-12-16', '2026-12-18')).toEqual({
      back: { day: '2026-12-15', text: 'Tue', label: 'Previous day, Tuesday' },
      forward: { day: '2026-12-17', text: 'Thu', label: 'Next day, Thursday' },
    });
  });

  it('crosses a month boundary', () => {
    expect(dayArrows('2026-12-01', '2026-12-18')).toEqual({
      back: { day: '2026-11-30', text: 'Mon', label: 'Previous day, Monday' },
      forward: { day: '2026-12-02', text: 'Wed', label: 'Next day, Wednesday' },
    });
  });
});
