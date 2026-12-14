'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { saveSettings } from './actions';
import { initialSettingsState, type SettingsFormValues } from './settings-state';

export type SettingsDefaults = {
  macros: { proteinG: number; fatG: number; carbsG: number } | null;
  floorKcal: number | null;
};

const inputClass = 'rounded border border-neutral-400 bg-background px-3 py-2 text-base min-h-11';
const PROFILE_FIRST = 'Set your profile first';

export function SettingsForm({
  initial,
  defaults,
}: {
  initial: SettingsFormValues;
  defaults: SettingsDefaults;
}) {
  const [state, action, pending] = useActionState(saveSettings, initialSettingsState);
  const values = state.values ?? initial;
  const errors = state.errors;

  function numberField(name: string, label: string, props: Record<string, string | number> = {}) {
    return (
      <label className="flex flex-col gap-1 text-sm">
        {label}
        <input
          name={name}
          type="number"
          inputMode="decimal"
          defaultValue={values[name]}
          aria-invalid={errors[name] ? true : undefined}
          className={inputClass}
          {...props}
        />
        {errors[name] && (
          <span role="alert" className="text-red-700">
            {errors[name]}
          </span>
        )}
      </label>
    );
  }

  const macroPlaceholder = (key: 'proteinG' | 'fatG' | 'carbsG') =>
    defaults.macros ? String(defaults.macros[key]) : PROFILE_FIRST;

  return (
    <form action={action} noValidate key={state.values ? JSON.stringify(state.values) : 'initial'} className="flex flex-col gap-6">
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-lg font-semibold">Profile</legend>
        <label className="flex flex-col gap-1 text-sm">
          Sex
          <select name="sex" defaultValue={values.sex} className={inputClass}>
            <option value="" disabled>
              Choose
            </option>
            <option value="male">Male</option>
            <option value="female">Female</option>
          </select>
          {errors.sex && (
            <span role="alert" className="text-red-700">
              {errors.sex}
            </span>
          )}
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Date of birth
          <input
            name="birthDate"
            type="date"
            defaultValue={values.birthDate}
            className={inputClass}
          />
          {errors.birthDate && (
            <span role="alert" className="text-red-700">
              {errors.birthDate}
            </span>
          )}
        </label>
        {numberField('heightCm', 'Height (cm)', { step: 'any' })}
        {numberField('startWeightKg', 'Starting weight (kg)', { step: 'any' })}
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-lg font-semibold">Goal</legend>
        {numberField('goalKgPerWeek', 'Weekly fat-loss goal (kg)', {
          min: 0.25,
          max: 1.0,
          step: 0.05,
        })}
        {state.saved && state.goalWarning && (
          <p role="status" className="text-sm text-amber-800">
            That is more than 1% of your body weight a week. It may cost muscle; consider a smaller
            goal.
          </p>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-lg font-semibold">Targets</legend>
        {numberField('proteinG', 'Protein (g)', { placeholder: macroPlaceholder('proteinG') })}
        {numberField('fatG', 'Fat (g)', { placeholder: macroPlaceholder('fatG') })}
        {numberField('carbsG', 'Carbs (g)', { placeholder: macroPlaceholder('carbsG') })}
        {numberField('ownerFloorKcal', 'Minimum daily intake (kcal)', {
          placeholder: defaults.floorKcal === null ? PROFILE_FIRST : String(defaults.floorKcal),
        })}
        <p className="text-sm text-neutral-600">You can raise this, not lower it.</p>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-lg font-semibold">Show energy in</legend>
        {(['kcal', 'kj'] as const).map((unit) => (
          <label key={unit} className="flex min-h-11 items-center gap-2 text-base">
            <input
              type="radio"
              name="energyUnit"
              value={unit}
              defaultChecked={values.energyUnit === unit}
              className="size-5"
            />
            {unit === 'kcal' ? 'kcal' : 'kJ'}
          </label>
        ))}
        {errors.energyUnit && (
          <span role="alert" className="text-sm text-red-700">
            {errors.energyUnit}
          </span>
        )}
      </fieldset>

      {state.saved && (
        <p role="status" className="text-sm text-green-800">
          Saved.
        </p>
      )}
      <div className="flex items-center gap-4">
        <button
          type="submit"
          disabled={pending}
          className="min-h-11 rounded bg-neutral-900 px-6 py-2 text-base text-white disabled:opacity-60"
        >
          Save
        </button>
        <Link href="/today" className="flex min-h-11 items-center text-sm underline">
          Back to Today
        </Link>
      </div>
    </form>
  );
}
