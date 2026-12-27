export type Day = string;

const TIME_ZONE = 'Africa/Johannesburg';
const DAY_MS = 86_400_000;
const LOG_DAY_START_MINUTES = 4 * 60;

const formatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

function localParts(instant: Date) {
  const out: Record<string, number> = {};
  for (const p of formatter.formatToParts(instant)) {
    if (p.type !== 'literal') out[p.type] = Number(p.value);
  }
  return { year: out.year, month: out.month, day: out.day, hour: out.hour, minute: out.minute, second: out.second };
}

function pad(n: number, width = 2): string {
  return String(n).padStart(width, '0');
}

function toUtcMs(day: Day): number {
  const [y, m, d] = day.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function fromUtcMs(ms: number): Day {
  const dt = new Date(ms);
  return `${pad(dt.getUTCFullYear(), 4)}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export function localDay(instant: Date): Day {
  const p = localParts(instant);
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}`;
}

export function localMinutes(instant: Date): number {
  const p = localParts(instant);
  return p.hour * 60 + p.minute;
}

export function logDayFor(instant: Date): Day {
  const day = localDay(instant);
  return localMinutes(instant) < LOG_DAY_START_MINUTES ? addDays(day, -1) : day;
}

export function addDays(day: Day, n: number): Day {
  return fromUtcMs(toUtcMs(day) + n * DAY_MS);
}

export function weekStartOf(day: Day): Day {
  const dow = new Date(toUtcMs(day)).getUTCDay(); // 0 = Sunday
  return addDays(day, -((dow + 6) % 7));
}

export function weekDays(weekStart: Day): Day[] {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
}

export function elapsedFraction(now: Date, day: Day): number {
  const p = localParts(now);
  const localNowMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const fraction = (localNowMs - toUtcMs(day)) / DAY_MS;
  return Math.min(1, Math.max(0, fraction));
}

export function ageOn(birthDate: Day, day: Day): number {
  const [by, bm, bd] = birthDate.split('-').map(Number);
  const [y, m, d] = day.split('-').map(Number);
  let age = y - by;
  if (m < bm || (m === bm && d < bd)) age -= 1;
  return age;
}

/** True when the log day at `now` differs from the one a page was rendered for. */
export function logDayHasChanged(renderedDay: Day, now: Date): boolean {
  return logDayFor(now) !== renderedDay;
}

const dayNameFormatter = new Intl.DateTimeFormat('en-ZA', {
  weekday: 'long',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

/** "Sunday 13 Dec" for a 'YYYY-MM-DD' day. */
export function formatLogDay(day: Day): string {
  const parts = Object.fromEntries(
    dayNameFormatter.formatToParts(new Date(toUtcMs(day))).map((p) => [p.type, p.value]),
  );
  return `${parts.weekday} ${parts.day} ${parts.month}`;
}

const dayMonthFormatter = new Intl.DateTimeFormat('en-ZA', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const longDayFormatter = new Intl.DateTimeFormat('en-ZA', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});
const shortWeekdayFormatter = new Intl.DateTimeFormat('en-ZA', { weekday: 'short', timeZone: 'UTC' });

/** Named parts of a day; the day number without the leading zero en-ZA sometimes adds. */
function partsOf(formatter: Intl.DateTimeFormat, day: Day): Record<string, string> {
  const parts = Object.fromEntries(formatter.formatToParts(new Date(toUtcMs(day))).map((p) => [p.type, p.value]));
  return { ...parts, day: String(Number(parts.day)) };
}

/** "16 Dec". */
export function formatShortDay(day: Day): string {
  const p = partsOf(dayMonthFormatter, day);
  return `${p.day} ${p.month}`;
}

/** "14 to 20 Dec", or "28 Dec to 3 Jan" when the week spans two months. */
export function formatWeekRange(weekStart: Day): string {
  const first = partsOf(dayMonthFormatter, weekStart);
  const last = partsOf(dayMonthFormatter, addDays(weekStart, 6));
  const head = first.month === last.month ? first.day : `${first.day} ${first.month}`;
  return `${head} to ${last.day} ${last.month}`;
}

/** "Tuesday 15 December". */
export function formatLongDay(day: Day): string {
  const p = partsOf(longDayFormatter, day);
  return `${p.weekday} ${p.day} ${p.month}`;
}

/** "Tue". */
export function formatShortWeekday(day: Day): string {
  return shortWeekdayFormatter.format(new Date(toUtcMs(day))).replace('.', '');
}

/** "21 Feb 2027", for days that may be a year away. */
export function formatDate(day: Day): string {
  return `${formatShortDay(day)} ${day.slice(0, 4)}`;
}

/** Whole days from one day to another; negative when `to` is earlier. */
export function daysBetween(from: Day, to: Day): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / DAY_MS);
}
