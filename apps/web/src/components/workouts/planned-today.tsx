import type { Day } from '@/domain/dates';
import type { EnergyUnit } from '@/domain/energy';
import type { PlannedWorkoutView } from '@/server/planned-workouts';
import { panel, sectionTitle } from '../ui';
import { OfflineNote } from '../week/plan-parts';
import { PlannedRow } from './planned-row';

/** The planned workouts of the day on Today, or nothing without any. `offlineNote` is for when no panel above has it. */
export function PlannedWorkouts({
  items,
  unit,
  today,
  drawnAt,
  offlineNote,
}: {
  items: PlannedWorkoutView[];
  unit: EnergyUnit;
  today: Day;
  /** When the page was drawn, by the server's clock. */
  drawnAt: number;
  offlineNote: boolean;
}) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="planned-workouts-title" className={`${panel} px-5 pt-4 pb-2`}>
      <h2 id="planned-workouts-title" className={`${sectionTitle} pb-1`}>
        Planned workouts
      </h2>
      {offlineNote && <OfflineNote text="You're offline. Start, Mark done and Skip still work." />}
      <ul>
        {items.map((item) => (
          // Keyed by status too, so a change of it closes what was open on the row.
          <PlannedRow key={`${item.id}:${item.status}`} item={item} unit={unit} today={today} drawnAt={drawnAt} />
        ))}
      </ul>
    </section>
  );
}
