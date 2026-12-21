'use client';

import { useState, useTransition } from 'react';
import { undoLogAction } from '@/app/(app)/today/actions';
import type { EnergyUnit } from '@/domain/energy';
import { attempt } from './attempt';
import type { LoggedEntry } from './entry-state';
import { loggedText, removedText } from './logged-text';
import { errorText, secondaryButton } from './ui';

const UNDO_FAILED = "Couldn't undo that right now. Delete it from today's entries instead.";

/** Says what the panel just logged and the room left, with an Undo. Keyed by entry, so a new log starts afresh. */
export function LoggedNote({
  entry,
  room,
  unit,
}: {
  entry: LoggedEntry;
  room: string | null;
  unit: EnergyUnit;
}) {
  const [removed, setRemoved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const undo = () => {
    start(async () => {
      const result = await attempt(() => undoLogAction(entry.id), { error: UNDO_FAILED });
      if ('error' in result) {
        setError(result.error);
        return;
      }
      setError(null);
      setRemoved(true);
    });
  };

  return (
    <div role="status" className="flex flex-col gap-2 rounded-2xl bg-sunken px-4 py-3">
      {removed ? (
        <p className="text-[0.9375rem] font-bold">{removedText(entry)}</p>
      ) : (
        <>
          <p className="text-[0.9375rem] font-bold">{loggedText(entry, unit)}</p>
          {room !== null && <p className="text-sm font-medium text-muted">{room}</p>}
          {error && <p className={errorText}>{error}</p>}
          <button type="button" onClick={undo} disabled={pending} className={`${secondaryButton} min-h-11 self-start`}>
            Undo
          </button>
        </>
      )}
    </div>
  );
}
