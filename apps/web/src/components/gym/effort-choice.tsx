import { useId } from 'react';

/** Normal or hard: the two efforts a gym session's burn is estimated from. */
export function EffortChoice({ hard, onChange }: { hard: boolean; onChange: (hard: boolean) => void }) {
  const name = useId();
  return (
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
              name={name}
              checked={hard === option}
              onChange={() => onChange(option)}
              className="sr-only"
            />
            {option ? 'Hard' : 'Normal'}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
