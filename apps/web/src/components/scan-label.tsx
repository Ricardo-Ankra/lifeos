'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition, type ChangeEvent } from 'react';
import { scanLabelAction } from '@/app/(app)/meals/foods/actions';
import type { EnergyUnit } from '@/domain/energy';
import type { LabelDraft } from '@/server/photo';
import { attempt } from './attempt';
import { LabelFood } from './label-food';
import { PhotoShrinkError, shrinkPhoto } from './photo-shrink';
import { errorText, noteText, secondaryButton } from './ui';
import { useOnline } from './use-online';

const SCAN_FAILED = "Couldn't work that out right now. Try again in a moment.";
const SCAN_UNREADABLE = "Couldn't use that photo. Try taking it again from the camera.";

type ScanResult = Awaited<ReturnType<typeof scanLabelAction>>;

/** Scan a nutrition label and save it to My foods ahead of time. */
export function ScanLabel({ unit }: { unit: EnergyUnit }) {
  const router = useRouter();
  const [label, setLabel] = useState<LabelDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [reading, setReading] = useState(false);
  const online = useOnline();
  const fileInput = useRef<HTMLInputElement>(null);

  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Reset at once, so picking the same photo again still fires onChange.
    e.target.value = '';
    if (!file) return;
    // Set outside the transition: updates made inside an async action are held until it settles.
    setReading(true);
    setError(null);
    start(async () => {
      try {
        const result = await attempt<ScanResult>(async () => {
          let photo: Blob;
          try {
            photo = await shrinkPhoto(file);
          } catch (err) {
            if (err instanceof PhotoShrinkError) return { error: SCAN_UNREADABLE };
            throw err;
          }
          const form = new FormData();
          form.set('photo', photo, 'photo.jpg');
          return scanLabelAction(form);
        }, { error: SCAN_FAILED });
        if ('error' in result) {
          setError(result.error);
          return;
        }
        setError(null);
        setLabel(result.label);
      } finally {
        setReading(false);
      }
    });
  };

  if (label !== null) {
    return (
      <LabelFood
        draft={label}
        unit={unit}
        mode={{
          kind: 'save',
          onSaved: (id) => {
            router.push('/meals/foods?saved=' + id);
            setLabel(null);
          },
          onCancel: () => setLabel(null),
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <input ref={fileInput} type="file" accept="image/*" aria-label="Photo of a nutrition label" onChange={pick} className="hidden" />
      <button type="button" onClick={() => fileInput.current?.click()} disabled={pending || !online} className={`${secondaryButton} w-full`}>
        {reading ? 'Reading the label' : 'Scan a label'}
      </button>
      {!online && <p className={noteText}>Needs a connection</p>}
      {error && (
        <p role="alert" className={errorText}>
          {error}
        </p>
      )}
    </div>
  );
}
