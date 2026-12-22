'use client';

import { useActionState } from 'react';
import { errorText, fieldLabel, input, noteText, panel, primaryButton } from '@/components/ui';
import { saveSettings } from './actions';
import { initialSettingsState, type SettingsFormValues } from './settings-state';

export type SettingsDefaults = {
  macros: { proteinG: number; fatG: number; carbsG: number } | null;
  floorKcal: number | null;
};

const fieldset = `${panel} flex flex-col gap-4 p-5`;
const legend = 'float-left mb-1 w-full text-base font-bold text-ink';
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
      <label className={fieldLabel}>
        {label}
        <input
          name={name}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          defaultValue={values[name]}
          aria-invalid={errors[name] ? true : undefined}
          className={input}
          {...props}
        />
        {errors[name] && (
          <span role="alert" className={errorText}>
            {errors[name]}
          </span>
        )}
      </label>
    );
  }

  const macroPlaceholder = (key: 'proteinG' | 'fatG' | 'carbsG') =>
    defaults.macros ? String(defaults.macros[key]) : PROFILE_FIRST;

  return (
    <form action={action} noValidate key={state.values ? JSON.stringify(state.values) : 'initial'} className="flex flex-col gap-4">
      <fieldset className={fieldset}>
        <legend className={legend}>Profile</legend>
        <label className={fieldLabel}>
          Sex
          <select name="sex" defaultValue={values.sex} className={input}>
            <option value="" disabled>
              Choose
            </option>
            <option value="male">Male</option>
            <option value="female">Female</option>
          </select>
          {errors.sex && (
            <span role="alert" className={errorText}>
              {errors.sex}
            </span>
          )}
        </label>
        <label className={fieldLabel}>
          Date of birth
          <input
            name="birthDate"
            type="date"
            defaultValue={values.birthDate}
            className={input}
          />
          {errors.birthDate && (
            <span role="alert" className={errorText}>
              {errors.birthDate}
            </span>
          )}
        </label>
        {numberField('heightCm', 'Height (cm)', { step: 'any' })}
        {numberField('startWeightKg', 'Starting weight (kg)', { step: 'any' })}
      </fieldset>

      <fieldset className={fieldset}>
        <legend className={legend}>Goal</legend>
        {numberField('goalKgPerWeek', 'Weekly fat-loss goal (kg)', {
          min: 0.25,
          max: 1.0,
          step: 0.05,
        })}
        {state.saved && state.goalWarning && (
          <p role="status" className="rounded-2xl bg-danger-soft px-4 py-3 text-sm font-semibold text-danger">
            That is more than 1% of your body weight a week. It may cost muscle; consider a smaller
            goal.
          </p>
        )}
      </fieldset>

      <fieldset className={fieldset}>
        <legend className={legend}>Targets</legend>
        <p className={`${noteText} -mt-2`}>Suggested from your profile. Leave a field blank to keep the suggestion.</p>
        {numberField('proteinG', 'Protein (g)', { placeholder: macroPlaceholder('proteinG') })}
        {numberField('fatG', 'Fat (g)', { placeholder: macroPlaceholder('fatG') })}
        {numberField('carbsG', 'Carbs (g)', { placeholder: macroPlaceholder('carbsG') })}
        {numberField('ownerFloorKcal', 'Minimum daily intake (kcal)', {
          placeholder: defaults.floorKcal === null ? PROFILE_FIRST : String(defaults.floorKcal),
        })}
        <p className={noteText}>You can raise this, not lower it.</p>
      </fieldset>

      <fieldset className={fieldset}>
        <legend className={legend}>Show energy in</legend>
        <div className="grid grid-cols-2 gap-1 rounded-full bg-sunken p-1">
          {(['kcal', 'kj'] as const).map((unit) => (
            <label
              key={unit}
              className="relative flex min-h-11 cursor-pointer items-center justify-center rounded-full text-base font-bold text-muted has-checked:bg-panel has-checked:text-ink has-checked:shadow-[0_1px_3px_rgba(11,27,43,0.12)] has-focus-visible:outline-2 has-focus-visible:outline-ink"
            >
              <input
                type="radio"
                name="energyUnit"
                value={unit}
                defaultChecked={values.energyUnit === unit}
                className="sr-only"
              />
              {unit === 'kcal' ? 'kcal' : 'kJ'}
            </label>
          ))}
        </div>
        {errors.energyUnit && (
          <span role="alert" className={errorText}>
            {errors.energyUnit}
          </span>
        )}
      </fieldset>

      {state.saved && (
        <p role="status" className="px-1 text-sm font-semibold text-mint-ink">
          Saved.
        </p>
      )}
      <button type="submit" disabled={pending} className={`${primaryButton} w-full`}>
        {pending ? 'Saving' : 'Save'}
      </button>
    </form>
  );
}
