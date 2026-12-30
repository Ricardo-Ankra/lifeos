'use client';

import { useRouter } from 'next/navigation';
import { useState, useSyncExternalStore } from 'react';
import { formatLongDay, type Day } from '@/domain/dates';
import type { Division, TimedKind } from '@/domain/timed';
import { GymHeader } from '../gym/gym-header';
import { useToday } from '../gym/use-clock';
import { pagePad, quietButton } from '../ui';
import { draftPage, dropDraft, keepDraft, readDraft } from './draft-store';
import { addRow, blankForm, type LastStations, type TimedForm } from './form-state';
import { TimedFormPanel } from './timed-form';

type Props = {
  today: Day;
  /** A day gone by that the page was opened for. */
  pastDay: Day | null;
  kind: TimedKind;
  plan: { id: string; name: string } | null;
  last: LastStations;
  division: Division | null;
};

const nothing = () => () => {};

function Editor({ today: drawnOn, pastDay, kind, plan, last, division }: Props) {
  const router = useRouter();
  // The page may have been left open since yesterday.
  const today = useToday(drawnOn);
  const page = draftPage({ pastDay, planId: plan?.id ?? null });
  const fresh = (): TimedForm => ({
    ...blankForm(pastDay ?? today),
    kind,
    name: plan?.name ?? '',
    division: division ?? '',
    rows: kind === 'hyrox' ? addRow([], last) : [],
  });
  const [start] = useState(() => readDraft(page, fresh()));
  const [carriedOn, setCarriedOn] = useState(start !== null);
  const [{ id, form: held }, setDraft] = useState(() => start ?? { id: crypto.randomUUID(), form: fresh() });
  const [touched, setTouched] = useState(start !== null);
  // Until something is typed, a form for today stays on today.
  const form = touched || pastDay ? held : { ...held, day: today };

  return (
    <>
      {carriedOn && start && (
        <div className="flex items-center justify-between gap-2">
          <p role="status" className="text-sm font-semibold text-muted">
            Carried on from what you typed for {formatLongDay(start.form.day)}.
          </p>
          <button
            type="button"
            className={`${quietButton} shrink-0`}
            onClick={() => {
              dropDraft(page);
              setCarriedOn(false);
              setTouched(false);
              setDraft({ id: crypto.randomUUID(), form: fresh() });
            }}
          >
            Clear it
          </button>
        </div>
      )}
      <TimedFormPanel
        key={id}
        id={id}
        form={form}
        onChange={(changed) => {
          setTouched(true);
          setDraft({ id, form: changed });
          keepDraft(page, { id, form: changed });
        }}
        today={today}
        last={last}
        plannedId={plan?.id}
        onSaved={(saved) => {
          dropDraft(page);
          router.replace(`/timed/${saved}`);
        }}
      />
    </>
  );
}

export function NewTimed(props: Props) {
  // The draft is on the phone, so the form is drawn there and not by the server.
  const onPhone = useSyncExternalStore(nothing, () => true, () => false);
  return (
    <main className={`flex flex-1 flex-col gap-5 ${pagePad} pb-8`}>
      <GymHeader title="Log a run or Hyrox" backTo={props.pastDay ?? undefined} />
      {onPhone && <Editor {...props} />}
    </main>
  );
}

