import { addDays, formatLogDay, formatShortWeekday, type Day } from '@/domain/dates';

export type DayArrow = { day: Day; text: string; label: string };

/** Where a day opens: today has the plain address, so it stays the one saved for offline use. */
export const dayHref = (day: Day, today: Day) => (day === today ? '/today' : `/today?day=${day}`);

const longWeekday = (day: Day) => formatLogDay(day).split(' ')[0];

/** The arrows around a day: the day before always, the day after unless this is today. */
export function dayArrows(day: Day, today: Day): { back: DayArrow; forward: DayArrow | null } {
  const before = addDays(day, -1);
  const back = { day: before, text: formatShortWeekday(before), label: `Previous day, ${longWeekday(before)}` };
  if (day === today) return { back, forward: null };
  const after = addDays(day, 1);
  const forward =
    after === today
      ? { day: after, text: 'Today', label: 'Next day, today' }
      : { day: after, text: formatShortWeekday(after), label: `Next day, ${longWeekday(after)}` };
  return { back, forward };
}
