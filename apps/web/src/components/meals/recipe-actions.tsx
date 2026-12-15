'use client';

import Link from 'next/link';
import { useState } from 'react';
import { deleteRecipeAction, duplicateRecipeAction } from '@/app/(app)/meals/actions';
import { dangerButton, noteText, quietButton } from '../ui';

/** What deleting does to the meal's planned meals, if it has any. */
function plannedCopy(planned: number): string | null {
  if (planned <= 0) return null;
  if (planned === 1) return "It's planned once. That planned meal goes too.";
  return `It's planned ${planned} times. Those planned meals go too.`;
}

/**
 * Edit, Duplicate and Delete for one meal. Delete asks once more before it does anything,
 * and says how many planned meals go with it.
 */
export function RecipeActions({ id, planned }: { id: string; planned: number }) {
  const plannedNote = plannedCopy(planned);
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-1">
        <Link href={`/meals/${id}?edit=1`} className={quietButton}>
          Edit
        </Link>
        <form action={duplicateRecipeAction}>
          <input type="hidden" name="id" value={id} />
          <button type="submit" className={quietButton}>
            Duplicate
          </button>
        </form>
        {!confirming && (
          <button type="button" onClick={() => setConfirming(true)} className={dangerButton}>
            Delete
          </button>
        )}
      </div>
      {confirming && (
        <form action={deleteRecipeAction} className="flex flex-col gap-1 rounded-2xl bg-danger-soft p-3">
          <input type="hidden" name="id" value={id} />
          <p className={noteText}>This removes the meal. Food you have logged from it stays as it is.</p>
          {plannedNote && <p className={noteText}>{plannedNote}</p>}
          <div className="flex gap-1">
            <button type="submit" className={dangerButton}>
              Delete for good
            </button>
            <button type="button" onClick={() => setConfirming(false)} className={quietButton}>
              Keep it
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
