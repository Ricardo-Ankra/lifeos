import Link from 'next/link';
import type { GoalCardText } from './goal-text';
import { goalHref } from './nav-links';
import { noteText, panel, sectionTitle } from './ui';

/** The goal on Progress: how far along, when it will be reached, and what the InBody readings say. */
export function GoalCard({ text }: { text: GoalCardText }) {
  const { title, progress, from, to, headline, detail, body } = text;
  return (
    <section aria-labelledby="goal-title" className={`${panel} flex flex-col gap-3 px-5 pt-3 pb-5`}>
      <div className="flex items-center justify-between gap-3">
        <h2 id="goal-title" className={sectionTitle}>
          {title}
        </h2>
        <Link
          href={goalHref('progress')}
          aria-label="Change goal"
          className="-mr-3 inline-flex min-h-11 items-center rounded-full px-3 text-sm font-bold text-ink hover:bg-sunken"
        >
          Change
        </Link>
      </div>
      {progress !== null && (
        <div className="flex flex-col gap-1.5">
          <div
            role="progressbar"
            aria-label="Progress to your target weight"
            aria-valuenow={Math.round(progress * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuetext={headline}
            className="h-2 overflow-hidden rounded-full bg-sunken"
          >
            <div className="h-full rounded-full bg-mint" style={{ width: `${progress * 100}%` }} />
          </div>
          <div className="flex justify-between text-xs font-semibold text-muted">
            <span>{from}</span>
            <span>{to}</span>
          </div>
        </div>
      )}
      <div className="flex flex-col gap-1">
        <p className="text-xl leading-7 font-bold tracking-[-0.01em]">{headline}</p>
        <p className={`${noteText} text-balance`}>{detail}</p>
      </div>
      {body && <p className="text-sm leading-5 font-semibold text-balance">{body}</p>}
    </section>
  );
}
