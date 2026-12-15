'use client';

import { useActionState } from 'react';
import { saveRecipeAction } from '@/app/(app)/meals/actions';
import { initialEntryState } from '../entry-state';
import { MoreDetail } from '../entry-forms';
import { errorText, fieldLabel, input, noteText, primaryButton } from '../ui';

export type RecipeFormValues = { id: string; name: string; portions: string; text: string; notes: string };

export const emptyRecipe: RecipeFormValues = { id: '', name: '', portions: '1', text: '', notes: '' };

/** Name, portions and the ingredient text. Working it out can take a few seconds. */
export function RecipeForm({ initial = emptyRecipe }: { initial?: RecipeFormValues }) {
  const [state, action, pending] = useActionState(saveRecipeAction, initialEntryState);
  const values = state.values ?? initial;
  const error = (name: string) =>
    state.errors[name] && (
      <span role="alert" className={errorText}>
        {state.errors[name]}
      </span>
    );

  return (
    <form
      action={action}
      aria-label="Meal"
      noValidate
      key={state.values ? JSON.stringify(state.values) : 'fresh'}
      className="flex flex-col gap-4"
    >
      <input type="hidden" name="id" value={initial.id} />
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
          enterKeyHint="next"
          defaultValue={values.name}
          aria-invalid={state.errors.name ? true : undefined}
          className={input}
        />
        {error('name')}
      </label>
      <label className={fieldLabel}>
        Makes
        <input
          name="portions"
          type="number"
          inputMode="numeric"
          step={1}
          min={1}
          defaultValue={values.portions}
          aria-invalid={state.errors.portions ? true : undefined}
          className={input}
        />
        {error('portions')}
      </label>
      <label className={fieldLabel}>
        Ingredients
        <textarea
          name="text"
          rows={6}
          placeholder="200 g chicken breast, 100 g basmati rice"
          defaultValue={values.text}
          aria-invalid={state.errors.text ? true : undefined}
          className={`${input} min-h-36 py-3`}
        />
        {error('text')}
        <span className={noteText}>Type them as you would say them, separated by commas or new lines.</span>
      </label>
      <MoreDetail summary="Notes" open={Boolean(state.errors.notes) || values.notes !== ''}>
        <label className={fieldLabel}>
          Notes
          <textarea
            name="notes"
            rows={3}
            defaultValue={values.notes}
            aria-invalid={state.errors.notes ? true : undefined}
            className={`${input} py-3`}
          />
          {error('notes')}
        </label>
      </MoreDetail>
      <button type="submit" disabled={pending} className={`${primaryButton} w-full`}>
        {pending ? 'Working it out' : 'Work it out'}
      </button>
    </form>
  );
}
