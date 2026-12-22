'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { undoLogAction } from '@/app/(app)/today/actions';
import type { EnergyUnit } from '@/domain/energy';
import { attempt } from './attempt';
import { UNDO_FAILED, type LoggedEntry } from './entry-state';
import { loggedText, removedText } from './logged-text';
import { scrollBehavior } from './scroll-behavior';
import { errorText, secondaryButton } from './ui';

/** Says what the panel just logged and the room left, with an Undo. Keyed by entry, so a new log starts afresh. */
export function LoggedNote({
  entry,
  room,
  unit,
  defaultDay,
  undo: undoCall,
  extra = null,
}: {
  entry: LoggedEntry;
  /** The room line Today shows; only said when the log landed on the panel's own day. */
  room: string | null;
  defaultDay: string;
  unit: EnergyUnit;
  /** What Undo calls; defaults to deleting the entry. */
  undo?: () => Promise<{ ok: true } | { error: string }>;
  /** A line after what was logged, such as which planned meal it replaced. */
  extra?: string | null;
}) {
  const [removed, setRemoved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const box = useRef<HTMLDivElement>(null);

  // A new note may mount above the viewport when the form that logged it sits low in the panel.
  useEffect(() => {
    box.current?.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() });
  }, []);

  // The Undo button unmounts, so hand focus to the note rather than lose it to the page.
  useEffect(() => {
    if (removed) box.current?.focus({ preventScroll: true });
  }, [removed]);

  const undo = () => {
    start(async () => {
      const result = await attempt(undoCall ?? (() => undoLogAction(entry.id)), { error: UNDO_FAILED });
      if ('error' in result) {
        setError(result.error);
        return;
      }
      setError(null);
      setRemoved(true);
    });
  };

  return (
    <div ref={box} tabIndex={-1} className="flex scroll-mt-4 flex-col gap-2 rounded-2xl bg-sunken px-4 py-3 outline-none">
      {removed ? (
        <p className="text-[0.9375rem] font-bold">{removedText(entry)}</p>
      ) : (
        <>
          <p className="text-[0.9375rem] font-bold">{loggedText(entry, unit, defaultDay)}</p>
          {extra && <p className="text-sm font-medium text-muted">{extra}</p>}
          {room !== null && entry.day === defaultDay && <p className="text-sm font-medium text-muted">{room}</p>}
          {error && <p className={errorText}>{error}</p>}
          <button type="button" onClick={undo} disabled={pending} className={`${secondaryButton} min-h-11 self-start`}>
            Undo
          </button>
        </>
      )}
    </div>
  );
}
