'use client';

import { useRouter } from 'next/navigation';
import { useState, useSyncExternalStore } from 'react';
import { formatLongDay, type Day } from '@/domain/dates';
import type { Division, TimedKind } from '@/domain/timed';
import { GymHeader } from '../gym/gym-header';
import { pagePad, quietButton } from '../ui';
import { dropDraft, keepDraft, readDraft } from './draft-store';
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

function Editor({ today, pastDay, kind, plan, last, division }: Props) {
  const router = useRouter();
  const page = [pastDay ?? '', plan?.id ?? ''].join('|');
  const fresh = (): TimedForm => ({
    ...blankForm(pastDay ?? today),
    kind,
    name: plan?.name ?? '',
    division: division ?? '',
    rows: kind === 'hyrox' ? addRow([], last) : [],
  });
  const [start] = useState(() => readDraft(page, fresh()));
  const [carriedOn, setCarriedOn] = useState(start !== null);
  const [{ id, form }, setDraft] = useState(() => start ?? { id: crypto.randomUUID(), form: fresh() });

  return (
    <>
      {carriedOn && (
        <div className="flex items-center justify-between gap-2">
          <p role="status" className="text-sm font-semibold text-muted">
            Carried on from what you typed for {formatLongDay(form.day)}.
          </p>
          <button
            type="button"
            className={`${quietButton} shrink-0`}
            onClick={() => {
              dropDraft();
              setCarriedOn(false);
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
          setDraft({ id, form: changed });
          keepDraft({ id, page, form: changed });
        }}
        today={today}
        last={last}
        plannedId={plan?.id}
        onSaved={(saved) => {
          dropDraft();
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

