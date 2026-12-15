import type { EnergyUnit } from '@/domain/energy';
import type { Nutrition } from '@/domain/nutrition';
import { EnergyText } from '../energy-text';
import { noteText, panel, sectionTitle } from '../ui';

const grams = (g: number) => `${Math.round(g)} g`;

function Macros({ n }: { n: Nutrition }) {
  return (
    <p className="text-sm font-semibold text-muted">
      P {grams(n.proteinG)} · C {grams(n.carbsG)} · F {grams(n.fatG)}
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
}: {
  total: Nutrition;
  perPortion: Nutrition;
  portions: number;
  needsFixing: string[];
  unit: EnergyUnit;
}) {
  return (
    <section aria-label="Nutrition" className={`${panel} flex flex-col gap-3 px-5 py-4`}>
      <dl className="grid grid-cols-2 gap-4">
        <div className="flex flex-col gap-1">
          <dt className={sectionTitle}>Per portion</dt>
          <dd className="text-xl font-extrabold">
            <EnergyText kcal={perPortion.kcal} unit={unit} />
          </dd>
          <dd>
            <Macros n={perPortion} />
          </dd>
        </div>
        <div className="flex flex-col gap-1">
          <dt className={sectionTitle}>Whole meal ({portions === 1 ? '1 portion' : `${portions} portions`})</dt>
          <dd className="text-xl font-extrabold">
            <EnergyText kcal={total.kcal} unit={unit} />
          </dd>
          <dd>
            <Macros n={total} />
          </dd>
        </div>
      </dl>
      {needsFixing.length > 0 && <p className={noteText}>Not counted until fixed: {needsFixing.join(', ')}</p>}
    </section>
  );
}
