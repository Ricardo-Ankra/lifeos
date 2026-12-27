import { formatShortDay, formatShortWeekday } from '@/domain/dates';
import type { SessionRecord } from '@/domain/gym-book';
import { ChevronIcon } from '../icons';
import { noteText, panel, primaryButton, secondaryButton } from '../ui';

function detail({ day, exercises }: SessionRecord): string {
  const count = `${exercises.length} ${exercises.length === 1 ? 'exercise' : 'exercises'}`;
  return `${formatShortWeekday(day)} ${formatShortDay(day)} · ${count}`;
}

/** Past sessions to copy, one row a name, or an empty one. */
export function StartList({
  sessions,
  onStart,
}: {
  sessions: SessionRecord[];
  onStart: (copy: SessionRecord | null) => void;
}) {
  return (
    <>
      <section aria-label="Past sessions" className={`${panel} px-5 py-2`}>
        {sessions.length === 0 ? (
          <p className={`${noteText} py-3`}>Once you have finished a session, you can start the next one from it here.</p>
        ) : (
          <ul>
            {sessions.map((session) => (
              <li key={session.id} className="border-t border-line first:border-t-0">
                <button
                  type="button"
                  onClick={() => onStart(session)}
                  className="-mx-2 flex min-h-16 w-[calc(100%+1rem)] items-center gap-3 rounded-2xl px-2 py-2 text-left transition-colors hover:bg-ground"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-[0.9375rem] leading-5 font-bold [overflow-wrap:anywhere]">{session.name}</span>
                    <span className="block text-xs leading-4 font-semibold text-muted">{detail(session)}</span>
                  </span>
                  <ChevronIcon size={20} className="shrink-0 text-muted" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <button
        type="button"
        onClick={() => onStart(null)}
        className={`${sessions.length === 0 ? primaryButton : secondaryButton} w-full`}
      >
        Start empty
      </button>
    </>
  );
}
