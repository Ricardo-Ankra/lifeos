'use client';

import { formatLongDay, formatShortWeekday, type Day } from '@/domain/dates';
import { errorText } from '../ui';
import { useOnline } from '../use-online';

const OFFLINE_NOTE = "You're offline. This needs a connection.";

/** Shown once at the top of a screen whose buttons need a connection. `text` is for a panel where some do not. */
export function OfflineNote({ text = OFFLINE_NOTE }: { text?: string }) {
  const online = useOnline();
  if (online) return null;
  return (
    <p role="status" className="rounded-2xl bg-coral-soft px-4 py-3 text-sm font-semibold text-coral-ink">
      {text}
    </p>
  );
}

/** Marks a change made offline that is queued until the connection returns. */
export function WaitingToSync() {
  return (
    <span role="status" className="rounded-full bg-sunken px-2 py-0.5 text-xs font-bold whitespace-nowrap text-muted">
      waiting to sync
    </span>
  );
}

/** A field's refusal, under the field. */
export function FieldError({ message }: { message: string | undefined }) {
  if (!message) return null;
  return (
    <span role="alert" className={errorText}>
      {message}
    </span>
  );
}

/** A checkbox drawn as a chip: the box covers the chip, so a tap anywhere on it ticks it. */
export function Chip({
  name,
  value,
  defaultChecked,
  label,
  children,
  wide = false,
}: {
  name: string;
  value: string;
  defaultChecked: boolean;
  label?: string;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <label
      className={`relative flex min-h-11 items-center justify-center rounded-2xl text-sm font-bold text-ink ring-[1.5px] ring-line ring-inset transition-colors has-checked:bg-ink has-checked:text-white has-checked:ring-ink ${
        wide ? 'px-4' : 'flex-col px-1 py-1.5 leading-4'
      }`}
    >
      <input
        type="checkbox"
        name={name}
        value={value}
        defaultChecked={defaultChecked}
        aria-label={label}
        className="absolute inset-0 cursor-pointer appearance-none rounded-2xl outline-offset-2 focus-visible:outline-2 focus-visible:outline-ink"
      />
      {children}
    </label>
  );
}

/** The week's days as chips named `days`, so one thing can be planned on several. */
export function DayChips({ days, ticked, error }: { days: Day[]; ticked: (day: Day) => boolean; error?: string }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="pb-1.5 text-sm font-semibold text-muted">Days</legend>
      <div className="grid grid-cols-4 gap-2">
        {days.map((day) => (
          <Chip key={day} name="days" value={day} defaultChecked={ticked(day)} label={formatLongDay(day)}>
            <span aria-hidden="true" className="text-xs">
              {formatShortWeekday(day)}
            </span>
            <span aria-hidden="true">{Number(day.slice(8))}</span>
          </Chip>
        ))}
      </div>
      <FieldError message={error} />
    </fieldset>
  );
}
