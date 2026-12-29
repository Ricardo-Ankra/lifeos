import Link from 'next/link';
import { Fragment } from 'react';
import { formatLongDay } from '@/domain/dates';
import type { EnergyUnit } from '@/domain/energy';
import type { WeekForecast } from '@/domain/forecast';
import {
  forecastStripLines,
  plannedLine,
  projectedLine,
  type DayNote,
  STRIP_GAP,
  weekDayCells,
  weekStatus,
} from './forecast-strip-lines';
import { noteText, panel, sectionTitle } from './ui';

export {
  carryOffer,
  dayFlagNotes,
  dayHeadline,
  deficitAmount,
  pastDayHeadline,
  pastDayNote,
  pastDayTarget,
  pastWeekText,
  forecastStripLines,
  plannedDayText,
  plannedLine,
  projectedLine,
  ratingHelp,
  weekDayCells,
  weekStatus,
  type DayHeadline,
  type StripLine,
} from './forecast-strip-lines';

export type { DayNote };

/** One note under the strip; a note with somewhere to go is a link, with a tap target of at least 44 px. */
export function DayNoteLine({ note }: { note: DayNote }) {
  if (!note.href) return <p className={noteText}>{note.text}</p>;
  return (
    <p className={noteText}>
      <Link href={note.href} className="-my-3 inline-block min-h-11 py-3 underline underline-offset-4 hover:text-ink">
        {note.text}
      </Link>
    </p>
  );
}

/** How far off pace the week is, as a pill. Behind is coral and says "behind"; never colour alone. */
export function WeekPill({ forecast, unit, todayIndex }: { forecast: WeekForecast; unit: EnergyUnit; todayIndex: number }) {
  const status = weekStatus(forecast, unit, todayIndex);
  const behind = status.tone === 'behind';
  return (
    <p
      className={`inline-flex min-h-9 items-center gap-2 self-start rounded-full py-1.5 pr-4 pl-3 text-sm font-bold ${
        behind ? 'bg-coral-soft text-coral-ink' : 'bg-mint-soft text-mint-ink'
      }`}
    >
      <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${behind ? 'bg-coral' : 'bg-mint'}`} />
      <span>
        {status.text}
        <span className="font-semibold text-muted"> · {status.day}</span>
      </span>
    </p>
  );
}

/** Where a day of the strip opens on Today, or null for a day still to come. */
export function todayHref(day: string, status: 'past' | 'today' | 'future'): string | null {
  if (status === 'future') return null;
  return status === 'today' ? '/today' : `/today?day=${day}`;
}

/**
 * The week as a panel: target, a cell per day, how far it has come, what finishing takes
 * and where the plan lands it. `title` names a week other than this one. Days gone and today
 * open on Today, where their entries can be changed; `selectedDay` is the one shown there.
 */
export function ForecastStrip({
  forecast,
  unit,
  todayIndex,
  showStatus = false,
  title = 'This week',
  selectedDay,
  withPlanned,
}: {
  forecast: WeekForecast;
  unit: EnergyUnit;
  todayIndex: number;
  showStatus?: boolean;
  title?: string;
  selectedDay?: string;
  /** The forecast with the week's planned workouts done; only the Week tab has one. */
  withPlanned?: WeekForecast | null;
}) {
  const [target, ...lines] = forecastStripLines(forecast, unit, todayIndex);
  const [targetText] = target.text.split(STRIP_GAP);
  const projected = projectedLine(forecast, unit);
  if (projected) lines.push(projected);
  const planned = withPlanned ? plannedLine(forecast, withPlanned, unit) : null;
  if (planned) lines.push(planned);
  const cells = weekDayCells(forecast, unit);

  return (
    <section aria-label="Week forecast" className={`${panel} flex flex-col gap-4 p-4`}>
      <div className="flex items-baseline justify-between gap-3 px-1">
        <h2 className={sectionTitle}>{title}</h2>
        <p className="text-sm font-semibold text-muted">{targetText}</p>
      </div>

      {showStatus && <WeekPill forecast={forecast} unit={unit} todayIndex={todayIndex} />}

      <ol aria-label="Day by day" className="grid grid-cols-7 gap-1">
        {cells.map((cell) => {
          const marked = selectedDay === undefined ? cell.status === 'today' : cell.day === selectedDay;
          const href = todayHref(cell.day, cell.status);
          const body = (
            <>
              <span className={`text-xs font-semibold ${marked ? 'text-on-ink-muted' : 'text-muted'}`}>{cell.name}</span>
              {cell.value ? (
                // Coral never stands alone: the sign and the label say it too. The lighter coral keeps contrast on the dark marked cell.
                <span
                  className={`text-xs font-bold tracking-[-0.03em] ${cell.warn ? (marked ? 'text-coral' : 'text-coral-ink') : ''}`}
                >
                  {cell.value}
                </span>
              ) : (
                <span aria-hidden="true" className="my-1.5 size-1.5 rounded-full bg-line" />
              )}
            </>
          );
          const shape = `flex h-16 flex-col items-center justify-center gap-1 rounded-2xl ${
            marked ? 'bg-ink text-white' : 'text-ink'
          }`;
          return (
            <li key={cell.day} aria-current={cell.status === 'today' ? 'date' : undefined}>
              {href ? (
                <Link
                  href={href}
                  prefetch={false}
                  aria-label={`${formatLongDay(cell.day)}, ${cell.label}`}
                  className={`${shape} ${marked ? '' : 'hover:bg-sunken'}`}
                >
                  {body}
                </Link>
              ) : (
                <div className={shape}>{body}</div>
              )}
            </li>
          );
        })}
      </ol>

      <dl className="grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-3 border-t border-line px-1 pt-4 text-[0.9375rem] leading-6">
        {lines.map(({ label, text }) => {
          // Each line's lead is bold; what follows the gap is muted, on the same line for So far.
          const [lead, ...rest] = text.split(STRIP_GAP);
          const inline = label === 'So far';
          return (
            <Fragment key={label}>
              <dt className="font-semibold text-muted">{label}</dt>
              <dd className="font-bold">
                {lead}
                {rest.length > 0 && inline && <span className="font-semibold text-muted"> {rest.join(' ')}</span>}
                {rest.length > 0 && !inline && (
                  <span className="block text-sm font-semibold text-muted">{rest.join(' ')}</span>
                )}
              </dd>
            </Fragment>
          );
        })}
      </dl>
    </section>
  );
}
