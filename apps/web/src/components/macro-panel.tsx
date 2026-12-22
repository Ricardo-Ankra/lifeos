import type { ReactNode } from 'react';
import type { EnergyUnit } from '@/domain/energy';
import { MACRO_KEYS, type Macros } from '@/domain/macros';
import { EnergyText } from './energy-text';
import { macroRow } from './macro-text';
import { noteText, panel, sectionTitle } from './ui';

/**
 * The day's macros (spec 5.3): grams eaten against the day's target for protein, fat and carbs,
 * with what is left or over. Food logged without macros is called out, as it cannot count here.
 */
export function MacroPanel({
  eaten,
  target,
  kcalWithoutMacros,
  unit,
  children,
}: {
  eaten: Macros;
  target: Macros;
  kcalWithoutMacros: number;
  unit: EnergyUnit;
  children?: ReactNode;
}) {
  return (
    <section aria-label="Macros" className={`${panel} flex flex-col gap-3 px-5 py-4`}>
      <h2 className={sectionTitle}>Macros</h2>
      <ul className="flex flex-col gap-3">
        {MACRO_KEYS.map((key) => {
          const row = macroRow(key, eaten[key], target[key]);
          return (
            <li key={key} className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between gap-3 text-[0.9375rem]">
                <span className="font-bold">{row.label}</span>
                <span className="font-semibold text-muted">{row.figure}</span>
              </div>
              <div
                role="meter"
                aria-label={`${row.label} ${row.figure.replace(' / ', ' of ')}`}
                aria-valuenow={Math.round(eaten[key])}
                aria-valuemin={0}
                aria-valuemax={Math.round(target[key])}
                className="h-2 overflow-hidden rounded-full bg-sunken"
              >
                <div
                  className={`h-full rounded-full ${row.overIsBad ? 'bg-coral' : 'bg-mint'}`}
                  style={{ width: `${row.fill * 100}%` }}
                />
              </div>
              <p className={`text-sm font-semibold ${row.overIsBad ? 'text-coral-ink' : 'text-muted'}`}>{row.end}</p>
            </li>
          );
        })}
      </ul>
      {kcalWithoutMacros > 0 && (
        <p className={noteText}>
          <EnergyText kcal={kcalWithoutMacros} unit={unit} /> logged without macros
        </p>
      )}
      {children}
    </section>
  );
}
