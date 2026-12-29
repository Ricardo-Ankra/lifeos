'use client';

import { useActionState, useState } from 'react';
import { deleteFoodAction, updateFoodAction } from '@/app/(app)/meals/foods/actions';
import type { FoodView } from '@/server/my-foods';
import { kjToKcal, type EnergyUnit } from '@/domain/energy';
import { energyMismatch } from '@/domain/nutrition';
import { typedNumber } from '@/domain/typed-number';
import { initialEntryState } from '../entry-state';
import { labelStart } from '../meals/line-list';
import { dangerButton, errorText, fieldLabel, input, noteText, primaryButton, quietButton } from '../ui';

type FoodFormValues = {
  name: string;
  value: string;
  proteinG: string;
  carbsG: string;
  fatG: string;
  fibreG: string;
  servingG: string;
  servingName: string;
};

/** Edit one saved food, and delete it unless a meal uses it. */
export function FoodForm({
  food,
  unit,
  usedInMessage,
}: {
  food: FoodView;
  unit: EnergyUnit;
  usedInMessage: string | null;
}) {
  const id = food.id;
  const initial: FoodFormValues = {
    name: food.name,
    ...labelStart(food.per100g, unit),
    servingG: food.servingG === null ? '' : String(food.servingG),
    servingName: food.servingName ?? '',
  };
  const [state, action, pending] = useActionState(updateFoodAction, initialEntryState);
  const [removal, removeAction, removing] = useActionState(deleteFoodAction, initialEntryState);
  const [confirming, setConfirming] = useState(false);
  const values = (state.values ?? initial) as FoodFormValues;
  const energyUnit = unit === 'kj' ? 'kJ' : 'kcal';
  const [typed, setTyped] = useState({
    value: values.value,
    proteinG: values.proteinG,
    carbsG: values.carbsG,
    fatG: values.fatG,
  });
  const figure = typedNumber;
  const typedEnergy = figure(typed.value);
  const mismatch =
    [typed.value, typed.proteinG, typed.carbsG, typed.fatG].every((s) => s.trim() !== '' && Number.isFinite(figure(s))) &&
    energyMismatch({
      kcal: unit === 'kj' ? kjToKcal(typedEnergy) : typedEnergy,
      proteinG: figure(typed.proteinG),
      carbsG: figure(typed.carbsG),
      fatG: figure(typed.fatG),
    });
  const error = (name: string) =>
    state.errors[name] && (
      <span role="alert" className={errorText}>
        {state.errors[name]}
      </span>
    );
  const number = (name: keyof FoodFormValues, label: string, mode: 'decimal' | 'numeric' = 'decimal') => (
    <label className={fieldLabel}>
      {label}
      <input
        name={name}
        type="text"
        inputMode={mode}
        autoComplete="off"
        defaultValue={values[name]}
        aria-invalid={state.errors[name] ? true : undefined}
        className={input}
      />
      {error(name)}
    </label>
  );

  return (
    <>
      <form
        action={action}
        aria-label="Food"
        noValidate
        key={state.values ? JSON.stringify(state.values) : 'fresh'}
        onChange={(e) => {
          const form = new FormData(e.currentTarget);
          const read = (k: string) => String(form.get(k) ?? '');
          setTyped({ value: read('value'), proteinG: read('proteinG'), carbsG: read('carbsG'), fatG: read('fatG') });
        }}
        className="flex flex-col gap-4"
      >
        <input type="hidden" name="id" value={id} />
        {state.errors.form && (
          <p role="alert" className={errorText}>
            {state.errors.form}
          </p>
        )}
        <label className={fieldLabel}>
          Name
          <input
            name="name"
            type="text"
            autoComplete="off"
            defaultValue={values.name}
            aria-invalid={state.errors.name ? true : undefined}
            className={input}
          />
          {error('name')}
        </label>
        {number('value', `Energy per 100 g (${energyUnit})`, 'numeric')}
        {mismatch && (
          <p role="note" className={noteText}>
            Check the energy against the label.
          </p>
        )}
        {number('proteinG', 'Protein (g)')}
        {number('carbsG', 'Carbs (g)')}
        {number('fatG', 'Fat (g)')}
        {number('fibreG', 'Fibre (g)')}
        {number('servingG', 'Serving size (g)')}
        <label className={fieldLabel}>
          Serving name
          <input
            name="servingName"
            type="text"
            autoComplete="off"
            placeholder="1 bowl"
            defaultValue={values.servingName}
            aria-invalid={state.errors.servingName ? true : undefined}
            className={input}
          />
          {error('servingName')}
        </label>
        <button type="submit" disabled={pending} className={`${primaryButton} w-full`}>
          Save
        </button>
      </form>

      {usedInMessage ? (
        <p className={noteText}>{usedInMessage}</p>
      ) : (
        <div className="flex flex-col gap-1">
          {removal.errors.form && (
            <p role="alert" className={errorText}>
              {removal.errors.form}
            </p>
          )}
          {!confirming && (
            <button type="button" onClick={() => setConfirming(true)} className={`${dangerButton} self-start`}>
              Delete food
            </button>
          )}
          {confirming && (
            <form action={removeAction} className="flex flex-col gap-1 rounded-2xl bg-danger-soft p-3">
              <input type="hidden" name="id" value={id} />
              <p className={noteText}>This removes the food. Food you have logged from it stays as it is.</p>
              <div className="flex gap-1">
                <button type="submit" disabled={removing} className={dangerButton}>
                  Delete for good
                </button>
                <button type="button" onClick={() => setConfirming(false)} className={quietButton}>
                  Keep it
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </>
  );
}
