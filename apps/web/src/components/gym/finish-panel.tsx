import { useId, useState } from 'react';
import { formatLongDay, type Day } from '@/domain/dates';
import { formatEnergy } from '@/domain/energy';
import { typedNumber } from '@/domain/typed-number';
import { CloseIcon } from '../icons';
import { errorText, fieldLabel, input, noteText, panel, primaryButton, sectionTitle } from '../ui';

export type FinishFigures = { minutes: number; hard: boolean; kcal?: number };
export type SubmitButton = { label: string; disabled: boolean };

/** What the panel holds, as typed. Minutes are null until typed, so they follow the ticks. */
export type FinishTyped = { minutes: string | null; kcal: string; hard: boolean };

const MAX_MINUTES = 1440;
const MAX_KCAL = 5000;

// The server's own rules and words, so a session that waits for a connection is not refused later.
function minutesError(minutes: number): string | null {
  if (!(minutes >= 1 && minutes <= MAX_MINUTES)) return 'Duration must be from 1 to 1,440 minutes.';
  return Number.isInteger(minutes) ? null : 'Duration must be a whole number of minutes.';
}

const asText = (figure: number | undefined) => (figure === undefined || Number.isNaN(figure) ? '' : String(figure));

export const typedFrom = (figures?: FinishFigures): FinishTyped => ({
  minutes: figures ? asText(figures.minutes) : null,
  kcal: asText(figures?.kcal),
  hard: figures?.hard ?? false,
});

/** The last questions about a session: how long, how hard, and what it burnt. The answers are kept by the form around it. */
export function FinishPanel({
  minutes,
  typed,
  onType,
  otherDay,
  unticked,
  blocked,
  estimate,
  submit,
  onSave,
  onClose,
}: {
  /** The time worked out from the ticks. Null when there is none to go by, so it has to be typed. */
  minutes: number | null;
  typed: FinishTyped;
  onType: (change: Partial<FinishTyped>) => void;
  /** The day the session will be saved on, when that is not today. */
  otherDay: Day | null;
  unticked: number;
  /** Why the session cannot be saved yet. */
  blocked: string | null;
  /** The burn a blank field stands for now, when it was estimated. */
  estimate?: number;
  submit: SubmitButton;
  onSave: (figures: FinishFigures) => void;
  onClose?: () => void;
}) {
  const id = useId();
  const [refused, setRefused] = useState(false);

  const { kcal, hard } = typed;
  const minutesText = typed.minutes ?? asText(minutes ?? undefined);
  const burn = kcal.trim() === '' ? undefined : typedNumber(kcal);
  const errors = {
    minutes: minutesError(typedNumber(minutesText)),
    kcal: burn === undefined || (burn >= 0 && burn <= MAX_KCAL) ? null : 'Calories burned must be from 0 to 5,000 kcal.',
  };

  const save = () => {
    if (errors.minutes || errors.kcal) setRefused(true);
    else onSave({ minutes: typedNumber(minutesText), hard, ...(burn === undefined ? {} : { kcal: burn }) });
  };

  const field = (
    name: 'minutes' | 'kcal',
    label: string,
    inputMode: 'numeric' | 'decimal',
    value: string,
    onText: (text: string) => void,
  ) => {
    const error = refused ? errors[name] : null;
    return (
      <label className={fieldLabel}>
        {label}
        <input
          type="text"
          inputMode={inputMode}
          autoComplete="off"
          enterKeyHint="done"
          value={value}
          onChange={(e) => onText(e.target.value)}
          aria-invalid={error ? true : undefined}
          className={input}
        />
        {error && (
          <span role="alert" className={errorText}>
            {error}
          </span>
        )}
      </label>
    );
  };

  // Not a form element: there, the keypad's Done key would save the session.
  return (
    <section aria-labelledby={`${id}-title`} className={`${panel} flex scroll-mt-4 flex-col gap-4 p-5`}>
      <div className="flex min-h-11 items-center justify-between">
        <h2 id={`${id}-title`} tabIndex={-1} data-focus="finish" className={`${sectionTitle} outline-none`}>
          Time and burn
        </h2>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Back to the sets"
            className="-mr-2 grid size-11 place-items-center rounded-full text-muted hover:bg-sunken hover:text-ink"
          >
            <CloseIcon size={20} />
          </button>
        )}
      </div>
      {otherDay !== null && (
        <p className="text-sm font-bold">This session will be saved on {formatLongDay(otherDay)}.</p>
      )}
      <div className="grid grid-cols-2 gap-2">
        {field('minutes', 'Minutes', 'numeric', minutesText, (text) => onType({ minutes: text }))}
        {field('kcal', 'Burnt (kcal)', 'decimal', kcal, (text) => onType({ kcal: text }))}
      </div>
      <p className={noteText}>
        {estimate === undefined
          ? 'You can leave the energy blank. It is then estimated from your weight.'
          : `Estimated at ${formatEnergy(estimate, 'kcal')} now. Leave the energy blank to estimate it again from your weight.`}
      </p>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="pb-1.5 text-sm font-semibold text-muted">Effort</legend>
        <div className="grid grid-cols-2 gap-1 rounded-full bg-sunken p-1">
          {[false, true].map((option) => (
            <label
              key={String(option)}
              className="relative flex min-h-11 cursor-pointer items-center justify-center rounded-full text-base font-bold text-muted has-checked:bg-panel has-checked:text-ink has-checked:shadow-[0_1px_3px_rgba(11,27,43,0.12)] has-focus-visible:outline-2 has-focus-visible:outline-ink"
            >
              <input
                type="radio"
                name={`${id}-effort`}
                checked={hard === option}
                onChange={() => onType({ hard: option })}
                className="sr-only"
              />
              {option ? 'Hard' : 'Normal'}
            </label>
          ))}
        </div>
      </fieldset>
      {unticked > 0 && (
        <p className="text-sm font-bold">
          {unticked === 1 ? "1 set isn't ticked" : `${unticked} sets aren't ticked`} and won&apos;t be saved.
        </p>
      )}
      <div className="flex flex-col gap-2">
        {blocked && <p className={errorText}>{blocked}</p>}
        <button type="button" onClick={save} disabled={blocked !== null || submit.disabled} className={`${primaryButton} w-full`}>
          {submit.label}
        </button>
      </div>
    </section>
  );
}
