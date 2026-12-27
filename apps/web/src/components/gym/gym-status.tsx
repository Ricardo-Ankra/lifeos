'use client';

import type { ReactNode } from 'react';
import { formatLongDay, logDayFor } from '@/domain/dates';
import { DEFAULT_SESSION_NAME } from '@/domain/gym-book';
import { darkButton, errorText, panel, secondaryPair } from '../ui';
import type { Draft } from './draft';
import { GymLink } from './gym-link';
import { useGym } from './gym-sync';
import { useClock, useMinutesSince } from './use-clock';

const nameText = 'text-[0.9375rem] leading-5 font-bold [overflow-wrap:anywhere]';

function Row({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <li className="flex min-h-16 items-center gap-3 border-t border-line py-2 first:border-t-0">
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </li>
  );
}

function InProgress({ draft }: { draft: Draft }) {
  const minutes = useMinutesSince(draft.startedAt);
  const today = useClock(() => logDayFor(new Date()));
  const about = [
    today !== null && draft.day !== today && `For ${formatLongDay(draft.day)}`,
    draft.live && minutes !== null && `${minutes} min`,
  ].filter(Boolean);
  const name = draft.name.trim() || DEFAULT_SESSION_NAME;
  return (
    <Row
      action={
        <GymLink label={`Continue ${name}`} className={`${darkButton} shrink-0`}>
          Continue
        </GymLink>
      }
    >
      <p className={`${nameText} line-clamp-2`}>{name}</p>
      <p className="text-xs leading-4 font-semibold text-muted">{about.join(' · ')}</p>
    </Row>
  );
}

/**
 * The gym sessions that are only on this phone: the one in progress, then the finished ones the
 * server does not have yet. The server cannot draw it, so it comes in once the page is running.
 */
export function GymStatus() {
  const { state } = useGym();
  if (state === null || (state.draft === null && state.waiting.length === 0)) return null;
  return (
    <section aria-label="Gym sessions" className={`${panel} px-5 py-1`}>
      <ul>
        {state.draft && <InProgress draft={state.draft} />}
        {state.waiting.map(({ session: { id, name }, refused }) =>
          refused === null ? (
            <Row key={id}>
              <p className={nameText}>
                {name} <span className="font-semibold text-muted">· Waiting to send</span>
              </p>
            </Row>
          ) : (
            <Row
              key={id}
              action={
                <GymLink fix={id} label={`Fix ${name}`} className={`${secondaryPair} min-w-16 shrink-0`}>
                  Fix
                </GymLink>
              }
            >
              <p className={nameText}>{name}</p>
              <p role="alert" className={errorText}>
                {refused}
              </p>
            </Row>
          ),
        )}
      </ul>
    </section>
  );
}
