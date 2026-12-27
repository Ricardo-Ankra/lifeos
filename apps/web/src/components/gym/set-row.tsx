import { useId, useState, type ReactNode } from 'react';
import { NEW_BEST_NAMES } from '@/domain/strength-text';
import type { BestKind, ExerciseKind } from '@/domain/strength';
import { CheckIcon, TrashIcon } from '../icons';
import { errorText, tightInput } from '../ui';
import { readSet, type DraftSet } from './draft';

const unitText = 'text-sm font-semibold text-muted';

/** One set: its figures, and a tick that records it. While its exercise is being changed, a bin in the tick's place. */
export function SetRow({
  exercise,
  kind,
  number,
  set,
  mark,
  removing,
  tickKey,
  binKey,
  onType,
  onTick,
  onRemove,
  children,
}: {
  exercise: string;
  kind: ExerciseKind;
  number: number;
  set: DraftSet;
  mark: BestKind | null;
  removing: boolean;
  /** Names the tick and the bin for `data-focus`. */
  tickKey: string;
  binKey: string;
  onType: (field: 'weight' | 'reps', text: string) => void;
  onTick: () => void;
  onRemove: () => void;
  /** Shown under the row, such as the question before it goes. */
  children?: ReactNode;
}) {
  const errorId = useId();
  const [refused, setRefused] = useState(false);
  const [typing, setTyping] = useState(false);
  const label = `${exercise} set ${number}`;
  const ticked = set.doneAt !== null;
  const read = readSet(kind, set);
  // An unticked set may be half typed, so it is only in the wrong once a tick was refused.
  const errors = 'errors' in read && (ticked || refused) ? read.errors : {};
  // While a figure is being typed over, the red ring is enough: a message would move the rows below.
  const messages = typing ? [] : [errors.weight, errors.reps].filter((message) => message !== undefined);

  const field = (name: 'weight' | 'reps', text: string, inputMode: 'decimal' | 'numeric') => (
    <input
      type="text"
      inputMode={inputMode}
      autoComplete="off"
      enterKeyHint="done"
      aria-label={`${label} ${text}`}
      aria-invalid={errors[name] ? true : undefined}
      aria-describedby={messages.length > 0 ? errorId : undefined}
      value={set[name]}
      onChange={(e) => {
        setRefused(false);
        onType(name, e.target.value);
      }}
      onFocus={(e) => {
        setTyping(true);
        // Typing then replaces the figure copied from last time.
        e.currentTarget.select();
      }}
      onBlur={() => setTyping(false)}
      className={tightInput}
    />
  );

  return (
    <li>
      <div className="flex items-center gap-2">
        <span aria-hidden="true" className="w-5 shrink-0 text-sm font-bold text-muted">
          {number}
        </span>
        <div className="flex min-w-0 flex-1 items-center gap-1">
          {kind === 'bodyweight' && (
            <span aria-hidden="true" className={unitText}>
              +
            </span>
          )}
          {field('weight', kind === 'bodyweight' ? 'added weight (kg)' : 'weight (kg)', 'decimal')}
          <span aria-hidden="true" className={unitText}>
            kg
          </span>
        </div>
        <div className="flex w-24 shrink-0 items-center gap-1">
          {field('reps', 'reps', 'numeric')}
          <span aria-hidden="true" className={unitText}>
            reps
          </span>
        </div>
        {removing ? (
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove ${label}`}
            data-focus={binKey}
            className="grid size-12 shrink-0 place-items-center rounded-full text-danger hover:bg-danger-soft"
          >
            <TrashIcon size={20} />
          </button>
        ) : (
          <label className="relative grid size-12 shrink-0 place-items-center rounded-full text-muted ring-[1.5px] ring-muted ring-inset transition-colors has-checked:bg-ink has-checked:text-white has-checked:ring-ink">
            <input
              type="checkbox"
              checked={ticked}
              aria-label={`${label} done`}
              data-focus={tickKey}
              onChange={() => {
                if (!ticked && 'errors' in read) setRefused(true);
                else onTick();
              }}
              className="absolute inset-0 cursor-pointer appearance-none rounded-full outline-offset-2 focus-visible:outline-2 focus-visible:outline-ink"
            />
            <CheckIcon size={22} />
          </label>
        )}
      </div>
      {/* Always there, so a screen reader announces what lands in it. */}
      <div id={errorId} aria-live="polite" className="pl-7">
        {messages.map((message) => (
          <p key={message} className={`${errorText} pt-1`}>
            {message}
          </p>
        ))}
        {mark && <p className="pt-1 text-sm font-bold text-mint-ink">New best: {NEW_BEST_NAMES[mark]}</p>}
      </div>
      {children}
    </li>
  );
}
