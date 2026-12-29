import type { EnergyUnit } from '@/domain/energy';
import type { Nutrition } from '@/domain/nutrition';
import { EnergyText } from '../energy-text';
import { fibreText } from '../macro-text';
import { noteText, panel, sectionTitle } from '../ui';

const grams = (g: number) => `${Math.round(g)} g`;

function Macros({ n }: { n: Nutrition }) {
  return (
    <p className="text-sm font-semibold text-muted">
      P {grams(n.proteinG)} · C {grams(n.carbsG)} · F {grams(n.fatG)} · {fibreText(n)}
    </p>
  );
}

/** Total and per-portion figures, and which lines are not yet counted. */
export function NutritionSummary({
  total,
  perPortion,
  portions,
  needsFixing,
  unit,
  single = false,
}: {
  total: Nutrition;
  perPortion: Nutrition;
  portions: number;
  needsFixing: string[];
  unit: EnergyUnit;
  /** One figure labelled Total, for a one-off meal with no portions. */
  single?: boolean;
}) {
  return (
    <section aria-label="Nutrition" className={`${panel} flex flex-col gap-3 px-5 py-4`}>
      <dl className={single ? 'flex flex-col' : 'grid grid-cols-2 gap-4'}>
        {!single && (
          <div className="flex flex-col gap-1">
            <dt className={sectionTitle}>Per portion</dt>
            <dd className="text-xl font-extrabold">
              <EnergyText kcal={perPortion.kcal} unit={unit} />
            </dd>
            <dd>
              <Macros n={perPortion} />
            </dd>
          </div>
        )}
        <div className="flex flex-col gap-1">
          <dt className={sectionTitle}>{single ? 'Total' : `Whole meal (${portions === 1 ? '1 portion' : `${portions} portions`})`}</dt>
          <dd className="text-xl font-extrabold">
            <EnergyText kcal={total.kcal} unit={unit} />
          </dd>
          <dd>
            <Macros n={total} />
          </dd>
        </div>
      </dl>
      {needsFixing.length > 0 && (
        <p className={noteText}>
          Not counted until fixed: {needsFixing.join(', ')}
          {single ? '. Log it waits until these are fixed.' : ''}
        </p>
      )}
    </section>
  );
}
