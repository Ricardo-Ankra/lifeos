import type { InputHTMLAttributes, ReactNode } from 'react';
import { DIVISION_NAMES, DIVISIONS, type Division } from '@/domain/timed';
import { typedTime } from '@/domain/timed-text';
import { fieldLabel, input } from '../ui';
import { FieldError } from '../week/plan-parts';

type BoxProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & {
  label: ReactNode;
  value: string;
  error?: string;
  onChange: (value: string) => void;
};

export function Box({ label, value, error, onChange, ...props }: BoxProps) {
  return (
    <label className={fieldLabel}>
      <span>{label}</span>
      <input
        type="text"
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        className={input}
        {...props}
      />
      <FieldError message={error} />
    </label>
  );
}

/** Digits only, as a phone's number pad has no colon: 2431 becomes 24:31. */
export function TimeBox({ onChange, ...props }: BoxProps) {
  return <Box inputMode="numeric" placeholder="0:00" onChange={(value) => onChange(typedTime(value))} {...props} />;
}

export function DivisionChoice({ value, error, onChange }: { value: Division | ''; error?: string; onChange: (division: Division | '') => void }) {
  return (
    <label className={fieldLabel}>
      Division
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as Division | '')}
        aria-invalid={error ? true : undefined}
        className={input}
      >
        <option value="">Choose a division</option>
        {DIVISIONS.map((d) => (
          <option key={d} value={d}>
            {DIVISION_NAMES[d]}
          </option>
        ))}
      </select>
      <FieldError message={error} />
    </label>
  );
}
