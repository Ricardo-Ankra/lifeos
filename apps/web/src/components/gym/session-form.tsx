'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { DEFAULT_SESSION_NAME, type FinishedSession } from '@/domain/gym-book';
import { setsText } from '@/domain/strength-text';
import type { BestKind } from '@/domain/strength';
import { CloseIcon, PlusIcon } from '../icons';
import { scrollBehavior } from '../scroll-behavior';
import {
  dangerButton,
  errorText,
  input,
  noteText,
  panel,
  primaryButton,
  quietButton,
  secondaryButton,
  sectionTitle,
} from '../ui';
import {
  draftMarks,
  draftStatus,
  heldIn,
  MAX_EXERCISES,
  MAX_SETS,
  toFinished,
  type Draft,
  type DraftAction,
  type DraftExercise,
} from './draft';
import { ExercisePicker, KIND_HINTS } from './exercise-picker';
import { FinishPanel, typedFrom, type FinishFigures } from './finish-panel';
import { SetRow } from './set-row';
import { useClock } from './use-clock';

/** Asks once more, in place, before something is thrown away. */
function Confirm({ text, yes, onYes, onNo }: { text: string; yes: string; onYes: () => void; onNo: () => void }) {
  return (
    <div role="group" aria-label={text} className="flex flex-col gap-1 rounded-2xl bg-danger-soft p-3">
      <p className="text-sm leading-5 font-semibold [overflow-wrap:anywhere]">{text}</p>
      <div className="flex flex-wrap gap-1">
        <button type="button" onClick={onYes} className={dangerButton}>
          {yes}
        </button>
        <button type="button" autoFocus onClick={onNo} className={quietButton}>
          Keep it
        </button>
      </div>
    </div>
  );
}

const tickedSets = (count: number) => `${count} ticked ${count === 1 ? 'set' : 'sets'}`;

/** The minutes since the session began, worked out from its start, so a locked phone does not hold it back. */
function SessionClock({ startedAt }: { startedAt: string }) {
  const minutes = useClock(() => Math.max(0, Math.floor((Date.now() - Date.parse(startedAt)) / 60_000)));
  return minutes === null ? null : (
    <span role="timer" className="text-[0.9375rem] font-bold">
      {minutes} min
    </span>
  );
}

function ExercisePanel({
  entry,
  position,
  count,
  marks,
  last,
  onChange,
  focusNext,
}: {
  entry: DraftExercise;
  position: number;
  count: number;
  marks: (BestKind | null)[];
  /** The line under the name: last time's sets, or how to enter the weight. */
  last: string | null;
  onChange: (action: DraftAction) => void;
  /** Moves the focus to the element with this `data-focus` once the change shows. */
  focusNext: (key: string) => void;
}) {
  const { exercise, sets } = entry;
  const { id, name, kind } = exercise;
  const titleId = useId();
  const [changing, setChanging] = useState(false);
  // What is about to go, once confirmed: the exercise, or the set at an index.
  const [asking, setAsking] = useState<'exercise' | number | null>(null);
  // Part of each row's key. The rows close up after a removal, and what one showed is not the next one's.
  const [removals, setRemovals] = useState(0);
  const ticked = sets.filter((set) => set.doneAt).length;

  /** Puts the ticks back, so the next tap where one was does not meet a bin. */
  const doneChanging = () => {
    setChanging(false);
    setAsking(null);
  };
  const remove = () => {
    focusNext('add-exercise');
    onChange({ type: 'removeExercise', exercise: position });
  };
  const removeSet = (set: number) => {
    doneChanging();
    setRemovals(removals + 1);
    focusNext(`title ${id}`);
    onChange({ type: 'removeSet', exercise: position, set });
  };
  const move = (by: -1 | 1) => {
    doneChanging();
    focusNext(`title ${id}`);
    onChange({ type: 'move', exercise: position, by });
  };
  const keep = (key: string) => {
    focusNext(key);
    setAsking(null);
  };

  return (
    <section aria-labelledby={titleId} className={`${panel} flex scroll-my-4 flex-col gap-3 p-4`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 pt-2.5">
          <h2 id={titleId} tabIndex={-1} data-focus={`title ${id}`} className={`${sectionTitle} outline-none [overflow-wrap:anywhere]`}>
            {name}
          </h2>
          {last !== null && <p className={noteText}>{last}</p>}
        </div>
        <button
          type="button"
          aria-label={`More for ${name}`}
          aria-expanded={changing}
          onClick={() => {
            setChanging(!changing);
            setAsking(null);
          }}
          className="-mr-1 grid size-11 shrink-0 place-items-center rounded-full text-lg font-bold text-ink hover:bg-sunken"
        >
          {changing ? <CloseIcon size={20} /> : <span aria-hidden="true">⋯</span>}
        </button>
      </div>

      {changing && asking !== 'exercise' && (
        <div className="-mx-2 flex flex-wrap items-center">
          {position > 0 && (
            <button type="button" aria-label={`Move ${name} up`} onClick={() => move(-1)} className={quietButton}>
              Move up
            </button>
          )}
          {position < count - 1 && (
            <button type="button" aria-label={`Move ${name} down`} onClick={() => move(1)} className={quietButton}>
              Move down
            </button>
          )}
          <button
            type="button"
            aria-label={`Remove ${name}`}
            data-focus={`remove ${id}`}
            onClick={() => (ticked > 0 ? setAsking('exercise') : remove())}
            className={dangerButton}
          >
            Remove
          </button>
        </div>
      )}
      {asking === 'exercise' && (
        <Confirm
          text={`Remove ${name} and its ${tickedSets(ticked)}?`}
          yes="Remove exercise"
          onYes={remove}
          onNo={() => keep(`remove ${id}`)}
        />
      )}

      {sets.length > 0 && (
        <ul className="flex flex-col gap-2">
          {sets.map((set, i) => (
            <SetRow
              key={`${removals} ${i}`}
              exercise={name}
              kind={kind}
              number={i + 1}
              set={set}
              mark={marks[i]}
              removing={changing}
              tickKey={`tick ${id} ${i}`}
              binKey={`bin ${id} ${i}`}
              onType={(field, text) => onChange({ type: 'type', exercise: position, set: i, field, text })}
              onTick={() => onChange({ type: 'tick', exercise: position, set: i, at: new Date().toISOString() })}
              onRemove={() => (set.doneAt ? setAsking(i) : removeSet(i))}
            >
              {asking === i && (
                <div className="pt-2">
                  <Confirm
                    text={`Remove set ${i + 1}? It is ticked.`}
                    yes="Remove set"
                    onYes={() => removeSet(i)}
                    onNo={() => keep(`bin ${id} ${i}`)}
                  />
                </div>
              )}
            </SetRow>
          ))}
        </ul>
      )}
      {sets.length < MAX_SETS ? (
        <button
          type="button"
          aria-label={`Add set to ${name}`}
          onClick={() => {
            doneChanging();
            focusNext(`tick ${id} ${sets.length}`);
            onChange({ type: 'addSet', exercise: position });
          }}
          className={`${quietButton} -ml-2 self-start`}
        >
          <PlusIcon size={16} />
          Add set
        </button>
      ) : (
        <p className={noteText}>An exercise takes up to {MAX_SETS} sets.</p>
      )}
    </section>
  );
}

/**
 * A session's name, exercises and sets, down to Finish. It holds nothing of the session itself:
 * every change goes out through `onChange` and comes back in `draft`. `edit` is for a session
 * already finished, without the clock, last time's sets or the new bests.
 */
export function SessionForm({
  draft,
  onChange,
  mode,
  figures,
  onFinish,
  onDiscard,
}: {
  draft: Draft;
  onChange: (action: DraftAction) => void;
  mode: 'live' | 'edit';
  /** What a session being edited was finished with. */
  figures?: FinishFigures;
  onFinish: (session: FinishedSession) => void;
  onDiscard?: () => void;
}) {
  const nameId = useId();
  const root = useRef<HTMLDivElement>(null);
  // A new object for each request, so asking for the same place twice works.
  const [wanted, setWanted] = useState<{ key: string } | null>(null);
  const [picking, setPicking] = useState(false);
  const [finishing, setFinishing] = useState(false);
  // Kept here, so what was typed outlasts the panel when it closes for the list of exercises.
  const [typed, setTyped] = useState(() => typedFrom(figures));
  const [discarding, setDiscarding] = useState(false);

  const live = mode === 'live';
  const running = live && draft.live;
  const status = draftStatus(draft);
  const marks = live ? draftMarks(draft) : [];
  let blocked: string | null = null;
  if (status.invalid > 0) blocked = 'Fix the figures marked in red first.';
  else if (status.ticked === 0) blocked = 'Tick a set to finish.';

  // Asked for in the same tap as the change that shows the element, so by the effect it is there.
  const focusNext = (key: string) => setWanted({ key });
  useEffect(() => {
    if (wanted === null) return;
    const { key } = wanted;
    const target = [...(root.current?.querySelectorAll<HTMLElement>('[data-focus]') ?? [])].find(
      (element) => element.dataset.focus === key,
    );
    target?.focus({ preventScroll: true });
    // A heading brings its whole panel into view, a button only its row.
    const box = target?.tagName === 'H2' ? target.closest('section') : (target?.closest('li') ?? target);
    // The list of exercises is taller than the screen, so its top is what has to show.
    box?.scrollIntoView({ block: key === 'picker' ? 'start' : 'nearest', behavior: scrollBehavior() });
  }, [wanted]);

  const lastLine = ({ exercise }: DraftExercise): string | null => {
    if (!live) return null;
    const last = heldIn(draft.book, exercise)?.last;
    return last ? `last: ${setsText(exercise.kind, last.sets)}` : KIND_HINTS[exercise.kind];
  };

  return (
    <div ref={root} className="flex flex-col gap-4">
      <div className={`${panel} flex flex-col gap-1.5 p-4`}>
        <div className="flex items-baseline justify-between gap-3">
          <label htmlFor={nameId} className="text-sm font-semibold text-muted">
            Session name
          </label>
          {running && <SessionClock startedAt={draft.startedAt} />}
        </div>
        <input
          id={nameId}
          type="text"
          autoComplete="off"
          enterKeyHint="done"
          maxLength={200}
          placeholder={DEFAULT_SESSION_NAME}
          value={draft.name}
          onChange={(e) => onChange({ type: 'rename', name: e.target.value })}
          className={input}
        />
      </div>

      {draft.exercises.map((entry, i) => (
        <ExercisePanel
          key={entry.exercise.id}
          entry={entry}
          position={i}
          count={draft.exercises.length}
          marks={marks[i] ?? []}
          last={lastLine(entry)}
          onChange={onChange}
          focusNext={focusNext}
        />
      ))}

      {picking ? (
        <ExercisePicker
          book={draft.book}
          taken={draft.exercises.map(({ exercise }) => exercise)}
          onPick={(exercise) => {
            focusNext(`title ${exercise.id}`);
            setPicking(false);
            onChange({ type: 'addExercise', exercise });
          }}
          onClose={() => {
            focusNext('add-exercise');
            setPicking(false);
          }}
        />
      ) : draft.exercises.length < MAX_EXERCISES ? (
        <button
          type="button"
          data-focus="add-exercise"
          onClick={() => {
            focusNext('picker');
            setPicking(true);
          }}
          className={`${secondaryButton} w-full`}
        >
          <PlusIcon size={18} />
          Add exercise
        </button>
      ) : (
        <p className={noteText}>A session takes up to {MAX_EXERCISES} exercises.</p>
      )}

      {(!live || (finishing && !picking)) && (
        <FinishPanel
          minutes={running ? status.minutes : null}
          typed={typed}
          onType={(change) => setTyped((before) => ({ ...before, ...change }))}
          unticked={status.unticked}
          blocked={blocked}
          submitLabel={live ? 'Save session' : 'Save'}
          onSave={(finish) => onFinish(toFinished(draft, finish))}
          onClose={
            live
              ? () => {
                  focusNext('finish-button');
                  setFinishing(false);
                }
              : undefined
          }
        />
      )}
      {live && !finishing && !picking && (
        <div className="flex flex-col gap-2">
          {blocked && (
            <p id={`${nameId}-blocked`} className={`${status.invalid > 0 ? errorText : noteText} text-center`}>
              {blocked}
            </p>
          )}
          <button
            type="button"
            data-focus="finish-button"
            disabled={blocked !== null}
            aria-describedby={blocked ? `${nameId}-blocked` : undefined}
            onClick={() => {
              focusNext('finish');
              setFinishing(true);
            }}
            className={`${primaryButton} w-full`}
          >
            Finish
          </button>
        </div>
      )}

      {onDiscard && !picking && discarding && (
        <Confirm
          text={
            status.ticked > 0 ? `Discard this session and its ${tickedSets(status.ticked)}?` : 'Discard this session?'
          }
          yes="Discard session"
          onYes={onDiscard}
          onNo={() => {
            focusNext('discard');
            setDiscarding(false);
          }}
        />
      )}
      {onDiscard && !picking && !discarding && (
        <button
          type="button"
          data-focus="discard"
          onClick={() => setDiscarding(true)}
          className={`${dangerButton} self-center`}
        >
          Discard
        </button>
      )}
    </div>
  );
}
