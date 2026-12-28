'use client';

import Link from 'next/link';
import { useId, useState, useTransition } from 'react';
import { answerCheckIn } from '@/app/(app)/goal/check-in-actions';
import { attempt, TRY_AGAIN } from './attempt';
import type { CheckInText } from './check-in-text';
import { goalHref } from './nav-links';
import { errorText, noteText, panel, primaryPair, secondaryPair, sectionTitle } from './ui';
import { useOnline } from './use-online';

type Answer = 'accept' | 'leave';

const DONE: Record<Answer, string> = {
  accept: 'Saved. Your goal is up to date.',
  leave: 'Left as it is. The next suggestion can come in 14 days.',
};

/**
 * The one suggestion the scale and the log give, to accept or leave. It stays on the page with
 * nothing to show, so its message outlives the suggestion it is about.
 */
export function CheckInCard({ shown, on }: { shown: { text: CheckInText; key: string } | null; on: 'progress' | 'goal' }) {
  const id = useId();
  const online = useOnline();
  const [done, setDone] = useState<Answer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, start] = useTransition();

  const send = (key: string, answer: Answer) => {
    setDone(null);
    setError(null);
    start(async () => {
      const result = await attempt(() => answerCheckIn({ key, answer }), { error: TRY_AGAIN });
      if ('error' in result) setError(result.error);
      else setDone(answer);
    });
  };

  const action = shown?.text.action ?? 'none';
  const disabled = saving || !online;
  return (
    <>
      {shown && (
        <section aria-labelledby={id} className={`${panel} flex flex-col gap-4 p-5`}>
          <div className="flex flex-col gap-1">
            <h2 id={id} className={sectionTitle}>
              {shown.text.title}
            </h2>
            <p className={noteText}>{shown.text.text}</p>
          </div>
          {action !== 'none' && (
            <div className="flex gap-3">
              {action === 'accept' && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => send(shown.key, 'accept')}
                  className={`${primaryPair} flex-auto`}
                >
                  Accept
                </button>
              )}
              {action === 'goal' && on === 'progress' && (
                <Link href={goalHref('progress')} className={`${primaryPair} flex-auto`}>
                  Set a new goal
                </Link>
              )}
              <button
                type="button"
                disabled={disabled}
                onClick={() => send(shown.key, 'leave')}
                className={`${secondaryPair} flex-auto`}
              >
                Leave it
              </button>
            </div>
          )}
          {action !== 'none' && !online && <p className={noteText}>Answering needs a connection.</p>}
        </section>
      )}
      {error && (
        <p role="alert" className={`${errorText} px-1`}>
          {error}
        </p>
      )}
      {/* Always here, so a screen reader hears the message arrive. Empty, it takes no room. */}
      <p role="status" className="px-1 text-sm font-semibold text-mint-ink empty:absolute">
        {done && DONE[done]}
      </p>
    </>
  );
}
