import Link from 'next/link';
import type { EnergyUnit } from '@/domain/energy';
import type { WeekForecast } from '@/domain/forecast';
import {
  forecastStripLines,
  projectedLine,
  type DayNote,
  signedDeficit,
  STRIP_GAP,
  weekDayCells,
  weekStatus,
} from './forecast-strip-lines';
import { noteText, panel, sectionTitle } from './ui';

export {
  carryOffer,
  dayFlagNotes,
  pastWeekText,
  remainingParts,
  remainingText,
  forecastStripLines,
  projectedLine,
  weekStatus,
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

/**
 * The week as a panel: target, a cell per day, how far it has come, what finishing takes
 * and where the plan lands it. `title` names a week other than this one.
 */
export function ForecastStrip({
  forecast,
  unit,
  todayIndex,
  showStatus = false,
  title = 'This week',
}: {
  forecast: WeekForecast;
  unit: EnergyUnit;
  todayIndex: number;
  showStatus?: boolean;
  title?: string;
}) {
  const lines = forecastStripLines(forecast, unit, todayIndex);
  const last = lines[2];
  const projected = projectedLine(forecast, unit);
  const [lead, ...rest] = last.text.split(STRIP_GAP);
  const cells = weekDayCells(forecast, unit);
  const unitName = unit === 'kj' ? 'kJ' : 'kcal';

  return (
    <section aria-label="Week forecast" className={`${panel} flex flex-col gap-4 p-4`}>
      <div className="flex items-baseline justify-between gap-3 px-1">
        <h2 className={sectionTitle}>{title}</h2>
        <p className="text-sm font-semibold text-muted">
          target {signedDeficit(forecast.targetDeficit, unit)} {unitName}
        </p>
      </div>

      {showStatus && <WeekPill forecast={forecast} unit={unit} todayIndex={todayIndex} />}

      <ol aria-label="Day by day" className="grid grid-cols-7 gap-1">
        {cells.map((cell) => (
          <li
            key={cell.day}
            aria-current={cell.status === 'today' ? 'date' : undefined}
            className={`flex h-16 flex-col items-center justify-center gap-1 rounded-2xl ${
              cell.status === 'today' ? 'bg-ink text-white' : 'text-ink'
            }`}
          >
            <span className={`text-xs font-semibold ${cell.status === 'today' ? 'text-on-ink-muted' : 'text-muted'}`}>
              {cell.name}
            </span>
            {cell.value ? (
              <span className="text-xs font-bold tracking-[-0.03em]">{cell.value}</span>
            ) : (
              <span aria-hidden="true" className="my-1.5 size-1.5 rounded-full bg-line" />
            )}
          </li>
        ))}
      </ol>

      <dl className="grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-3 border-t border-line px-1 pt-4 text-[0.9375rem] leading-6">
        <dt className="font-semibold text-muted">So far</dt>
        <dd className="font-bold">
          {signedDeficit(forecast.soFar, unit)}
          <span className="font-semibold text-muted"> (pace {signedDeficit(forecast.pace, unit)})</span>
        </dd>
        <dt className="font-semibold text-muted">{last.label}</dt>
        <dd className="font-bold">
          {lead}
          {rest.length > 0 && <span className="block text-sm font-semibold text-muted">{rest.join(' ')}</span>}
        </dd>
        {projected && (
          <>
            <dt className="font-semibold text-muted">{projected.label}</dt>
            <dd className="font-bold">{projected.text}</dd>
          </>
        )}
      </dl>
    </section>
  );
}
