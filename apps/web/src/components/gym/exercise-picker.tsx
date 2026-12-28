import { useId, useState } from 'react';
import type { GymBook, GymExercise } from '@/domain/gym-book';
import { normaliseName } from '@/domain/nutrition';
import { STARTER_EXERCISES } from '@/domain/starter-exercises';
import type { ExerciseKind } from '@/domain/strength';
import { CloseIcon } from '../icons';
import { fieldLabel, input, noteText, panel, sectionTitle } from '../ui';

export const KIND_NAMES: Record<ExerciseKind, string> = { weighted: 'Weighted', bodyweight: 'Bodyweight' };

/** What the weight field stands for. */
export const KIND_HINTS: Record<ExerciseKind, string> = {
  weighted: 'Count the bar. For dumbbells, enter the weight of one.',
  bodyweight: 'Leave the weight blank unless you add some.',
};

const row =
  '-mx-2 flex min-h-12 w-[calc(100%+1rem)] flex-col justify-center rounded-2xl px-2 py-2 text-left text-[0.9375rem] leading-5 font-bold [overflow-wrap:anywhere] transition-colors hover:bg-ground';

/** The owner's exercises, latest used first, then the starter ones, with a way to add any other. */
export function ExercisePicker({
  book,
  taken,
  onPick,
  onClose,
}: {
  book: GymBook;
  /** Already in the session, so not offered again. */
  taken: GymExercise[];
  onPick: (exercise: GymExercise) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [query, setQuery] = useState('');
  const wanted = normaliseName(query);
  const isNamed = ({ name }: { name: string }) => normaliseName(name) === wanted;

  const starters = STARTER_EXERCISES.filter(
    ({ name }) => !book.exercises.some((own) => normaliseName(own.name) === normaliseName(name)),
  );
  const inSession = taken.find(isNamed);
  const isNew = wanted !== '' && !inSession && !book.exercises.some(isNamed) && !starters.some(isNamed);
  const offered = <T extends { name: string }>(list: T[]) =>
    list.filter(({ name }) => {
      const own = normaliseName(name);
      return own.includes(wanted) && !taken.some((other) => normaliseName(other.name) === own);
    });
  // The server matches a new id to the owner's exercise of that name, if there is one by then.
  const add = (name: string, kind: ExerciseKind) => onPick({ id: crypto.randomUUID(), name, kind });

  return (
    <section aria-labelledby={`${id}-title`} className={`${panel} flex scroll-mt-4 flex-col gap-3 p-5`}>
      <div className="flex items-center justify-between">
        <h2 id={`${id}-title`} tabIndex={-1} data-focus="picker" className={`${sectionTitle} outline-none`}>
          Add an exercise
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close add an exercise"
          className="-mr-2 grid size-11 place-items-center rounded-full text-muted hover:bg-sunken hover:text-ink"
        >
          <CloseIcon size={20} />
        </button>
      </div>
      <label className={fieldLabel}>
        Find an exercise
        <input
          type="search"
          autoComplete="off"
          enterKeyHint="done"
          maxLength={100}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className={input}
        />
      </label>
      {inSession && <p className={noteText}>{inSession.name} is already in this session.</p>}
      <ul>
        {offered(book.exercises).map(({ id: own, name, kind }) => (
          <li key={own} className="border-t border-line first:border-t-0">
            <button type="button" onClick={() => onPick({ id: own, name, kind })} className={row}>
              {name}
            </button>
          </li>
        ))}
        {offered(starters).map(({ name, kind }) => (
          <li key={name} className="border-t border-line first:border-t-0">
            <button type="button" onClick={() => add(name, kind)} className={row}>
              {name}
            </button>
          </li>
        ))}
      </ul>
      {isNew && (
        <div role="group" aria-labelledby={`${id}-new`} className="flex flex-col gap-2 rounded-2xl bg-ground p-4">
          <p id={`${id}-new`} className="text-[0.9375rem] font-bold [overflow-wrap:anywhere]">
            Add “{query.trim()}”
          </p>
          {(['weighted', 'bodyweight'] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              aria-label={KIND_NAMES[kind]}
              aria-describedby={`${id}-${kind}`}
              onClick={() => add(query.trim(), kind)}
              className="flex min-h-12 flex-col justify-center rounded-2xl bg-panel px-4 py-3 text-left hover:bg-sunken"
            >
              <span className="text-[0.9375rem] font-bold">{KIND_NAMES[kind]}</span>
              <span id={`${id}-${kind}`} className={noteText}>
                {KIND_HINTS[kind]}
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
