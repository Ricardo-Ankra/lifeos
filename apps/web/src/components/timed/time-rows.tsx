import Link from 'next/link';
import type { Day } from '@/domain/dates';
import { bestDayText } from '@/domain/strength-text';
import { eventName, type BestRow } from '@/domain/timed';
import { paceText, timeText } from '@/domain/timed-text';
import { ChevronIcon } from '../icons';

/** Best times, each opening the page of its event. */
export function TimeRows({ rows, today, label }: { rows: BestRow[]; today: Day; label: string }) {
  return (
    <ul aria-label={label}>
      {rows.map(({ key, event, label: over, best }) => {
        const isRun = event === 'run';
        const note = isRun ? paceText(best.metres!, best.seconds) : over;
        return (
          <li key={key} className="border-t border-line first:border-t-0">
            <Link
              href={`/progress/times/${event}`}
              className="-mx-2 flex min-h-16 w-[calc(100%+1rem)] items-center gap-3 rounded-2xl px-2 py-2 hover:bg-ground"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-[0.9375rem] leading-5 font-bold">{isRun ? over : eventName(event)}</span>
                <span className="block text-xs font-semibold text-muted">
                  {note} · {bestDayText(best.day, today)}
                </span>
              </span>
              <span className="shrink-0 text-[0.9375rem] font-bold">{timeText(best.seconds)}</span>
              <ChevronIcon size={16} className="shrink-0 text-muted" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
