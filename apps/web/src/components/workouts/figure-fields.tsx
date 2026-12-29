import { fieldLabel, input } from '../ui';
import { FieldError } from '../week/plan-parts';

/** A workout's minutes and burn, side by side. A blank burn shows the estimate it stands for as "about N". */
export function FigureFields({
  minutes,
  kcal,
  estimate,
  errors,
  onChange,
}: {
  minutes: string;
  kcal: string;
  /** In kcal; null when there is none that would be saved. */
  estimate: number | null;
  errors: { minutes?: string; kcal?: string };
  onChange: (change: { minutes?: string; kcal?: string }) => void;
}) {
  return (
    <div className="grid grid-cols-2 items-start gap-2">
      <label className={fieldLabel}>
        Minutes
        <input
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={minutes}
          onChange={(e) => onChange({ minutes: e.target.value })}
          aria-invalid={errors.minutes ? true : undefined}
          className={input}
        />
        <FieldError message={errors.minutes} />
      </label>
      <label className={fieldLabel}>
        Burnt (kcal)
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={kcal}
          placeholder={estimate === null ? undefined : `about ${estimate}`}
          onChange={(e) => onChange({ kcal: e.target.value })}
          aria-invalid={errors.kcal ? true : undefined}
          className={input}
        />
        <FieldError message={errors.kcal} />
      </label>
    </div>
  );
}
