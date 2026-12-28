'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { logSuggestionAction, suggestAction, suggestAiAction, undoSuggestionAction } from '@/app/(app)/today/suggest-actions';
import type { Day } from '@/domain/dates';
import type { EnergyUnit } from '@/domain/energy';
import type { InsteadChoice, SuggestionCard, SuggestAim } from '@/server/suggest';
import { attempt, TRY_AGAIN } from './attempt';
import type { LoggedEntry } from './entry-state';
import { LoggedNote } from './logged-note';
import { aimText, insteadLabel, insteadNote, noFitNotes, totalsText } from './suggest-text';
import { errorText, noteText, primaryButton, secondaryButton } from './ui';
import { useOnline } from './use-online';

const ON_TOP = 'On top of what’s planned';
const NEEDS_CONNECTION = 'Suggestions need a connection.';

type Shown =
  | { status: 'ok'; aim: SuggestAim; cards: SuggestionCard[] }
  | { status: 'no-room'; aim: SuggestAim }
  | { status: 'incomplete' };

type Done = { entry: LoggedEntry; replaced: string | null; choice: InsteadChoice | null };

/** Suggests meals from saved food for what is left today, and logs one, with an Undo. */
export function SuggestPanel({
  choices,
  defaultInstead,
  unit,
  room,
  today,
  aimKey,
}: {
  choices: InsteadChoice[];
  defaultInstead: string | null;
  unit: EnergyUnit;
  room: string | null;
  today: Day;
  /** Changes whenever what is left to eat today changes, so shown suggestions are not stale. */
  aimKey: string;
}) {
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const [insteadOf, setInsteadOf] = useState<string | null>(defaultInstead);
  const [shown, setShown] = useState<Shown | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [aiAsked, setAiAsked] = useState(false);
  const [pending, start] = useTransition();
  const [logging, startLog] = useTransition();
  const [asking, startAsk] = useTransition();
  const seen = useRef(aimKey);

  // A log anywhere on the page changes what is left, so the cards no longer fit. A note stays.
  useEffect(() => {
    if (seen.current === aimKey) return;
    seen.current = aimKey;
    setShown(null);
    setAiAsked(false);
    setOpen(false);
  }, [aimKey]);

  const run = (choice: string | null) => {
    setInsteadOf(choice);
    setError(null);
    setAiAsked(false);
    setOpen(true);
    start(async () => {
      const result = await attempt<Shown | { error: string }>(() => suggestAction(choice), { error: TRY_AGAIN });
      if ('error' in result) {
        setError(result.error);
        setShown(null);
        return;
      }
      setShown(result);
    });
  };

  // What the cards were made for. Logging and asking again use this, so they match the cards on screen.
  const shownInstead = shown && shown.status !== 'incomplete' ? (shown.aim.instead?.planItemId ?? null) : null;

  const askAi = () => {
    setError(null);
    startAsk(async () => {
      const result = await attempt<Shown | { error: string }>(() => suggestAiAction(shownInstead), { error: TRY_AGAIN });
      if ('error' in result) {
        setError(result.error);
        return;
      }
      if (result.status !== 'ok') {
        setShown(result);
        return;
      }
      setAiAsked(true);
      setShown((now) => ({
        status: 'ok',
        aim: result.aim,
        cards: [...(now?.status === 'ok' ? now.cards.filter((c) => !c.ai) : []), ...result.cards],
      }));
    });
  };

  const log = (card: SuggestionCard) => {
    setError(null);
    startLog(async () => {
      const result = await attempt(() => logSuggestionAction({ pick: card.pick, insteadOf: shownInstead }), { error: TRY_AGAIN });
      if ('error' in result) {
        setError(result.error);
        return;
      }
      const choice = result.replaced ? (choices.find((c) => c.planItemId === result.replaced) ?? null) : null;
      setDone({ entry: result.entry, replaced: result.replaced, choice });
      setShown(null);
      setOpen(false);
    });
  };

  const busy = pending || logging || asking;

  return (
    <div className="flex flex-col gap-3">
      {done && (
        <LoggedNote
          key={done.entry.id}
          entry={done.entry}
          room={room}
          unit={unit}
          defaultDay={today}
          undo={() => undoSuggestionAction({ logId: done.entry.id, replaced: done.replaced })}
          extra={done.choice ? insteadNote(done.choice) : null}
        />
      )}
      {!open && (
        <button
          type="button"
          onClick={() => run(defaultInstead)}
          disabled={!online || busy}
          className={`${secondaryButton} min-h-11 self-start`}
        >
          Suggest a meal
        </button>
      )}
      {!online && <p className={noteText}>{NEEDS_CONNECTION}</p>}
      {open && (
        <div className="flex flex-col gap-3" aria-busy={pending}>
          {choices.length > 0 && (
            <fieldset className="flex flex-col gap-1">
              <legend className="pb-1 text-sm font-semibold text-muted">Suggest for</legend>
              {[...choices.map((c) => ({ id: c.planItemId as string | null, label: insteadLabel(c) })), { id: null, label: ON_TOP }].map(
                (o) => (
                  <label key={o.id ?? 'top'} className="flex min-h-11 items-center gap-3 text-[0.9375rem] font-semibold">
                    <input
                      type="radio"
                      name="suggest-for"
                      checked={insteadOf === o.id}
                      disabled={!online || busy}
                      onChange={() => run(o.id)}
                      className="size-5 accent-ink"
                    />
                    {o.label}
                  </label>
                ),
              )}
            </fieldset>
          )}
          {shown?.status === 'ok' || shown?.status === 'no-room' ? (
            <p className="text-[0.9375rem] font-bold">{aimText(shown.aim.aim, unit)}</p>
          ) : null}
          {shown?.status === 'no-room' && <p className={noteText}>No room left today</p>}
          {shown?.status === 'incomplete' && <p className={noteText}>Finish your profile in Settings to get suggestions.</p>}
          {shown?.status === 'ok' &&
            noFitNotes(shown.cards, aiAsked).map((note) => (
              <p key={note} className={noteText}>
                {note}
              </p>
            ))}
          {shown?.status === 'ok' && shown.cards.length > 0 && (
            <ul className="flex flex-col gap-2">
              {shown.cards.map((card) => (
                <li key={card.key} className="flex flex-col gap-1 rounded-2xl bg-sunken px-4 py-3">
                  {card.ai && <p className="text-xs font-bold uppercase tracking-wide text-muted">AI idea</p>}
                  <p className="text-[0.9375rem] font-bold">{card.title}</p>
                  {card.lines.length > 0 && (
                    <ul className="text-sm font-medium text-muted">
                      {card.lines.map((l) => (
                        <li key={l}>{l}</li>
                      ))}
                    </ul>
                  )}
                  <p className="text-sm font-semibold">{totalsText(card.total, unit)}</p>
                  {card.estimateNote && <p className={noteText}>{card.estimateNote}</p>}
                  <button
                    type="button"
                    onClick={() => log(card)}
                    disabled={!online || busy}
                    className={`${primaryButton} min-h-11 self-start`}
                  >
                    Log this
                  </button>
                </li>
              ))}
            </ul>
          )}
          {shown?.status === 'ok' && (
            <button type="button" onClick={askAi} disabled={!online || busy} className={`${secondaryButton} min-h-11 self-start`}>
              Ask AI for something else
            </button>
          )}
          {asking && <p className={noteText}>Asking the AI…</p>}
          {pending && shown === null && !error && <p className={noteText}>Finding meals…</p>}
          {error && (
            <p role="alert" className={errorText}>
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
