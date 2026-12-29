import type { ReactNode } from 'react';
import type { EnergyUnit } from '@/domain/energy';
import { MACRO_KEYS, type DayFibre, type Macros } from '@/domain/macros';
import { EnergyText } from './energy-text';
import { fibreRow, gapLines, macroRow } from './macro-text';
import { noteText, panel, sectionTitle } from './ui';

/** One line of the panel: its figure, a bar, and what is left or over. */
function Row({
  label,
  figure,
  meter,
  valueText,
  now,
  max,
  fill,
  bad = false,
  end,
}: {
  label: string;
  figure: string;
  /** The bar's name for a screen reader. */
  meter: string;
  /** What a screen reader says instead of the bare number. */
  valueText?: string;
  now: number;
  max: number;
  fill: number;
  bad?: boolean;
  end: string | null;
}) {
  return (
    <li className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3 text-[0.9375rem]">
        <span className="font-bold">{label}</span>
        <span className="font-semibold text-muted">{figure}</span>
      </div>
      <div
        role="meter"
        aria-label={meter}
        aria-valuetext={valueText}
        aria-valuenow={Math.round(now)}
        aria-valuemin={0}
        aria-valuemax={Math.round(max)}
        className="h-2 overflow-hidden rounded-full bg-sunken"
      >
        <div className={`h-full rounded-full ${bad ? 'bg-coral' : 'bg-mint'}`} style={{ width: `${fill * 100}%` }} />
      </div>
      {end !== null && <p className={`text-sm font-semibold ${bad ? 'text-coral-ink' : 'text-muted'}`}>{end}</p>}
    </li>
  );
}

/**
 * The day's macros (spec 5.3) and fibre: grams eaten against the day's targets, with what is left
 * or over. Food logged without macros or fibre is called out, as it cannot count here.
 */
export function MacroPanel({
  eaten,
  target,
  fibre,
  fibreTarget,
  kcalWithoutMacros,
  unit,
  children,
}: {
  eaten: Macros;
  target: Macros;
  fibre: DayFibre;
  fibreTarget: number;
  kcalWithoutMacros: number;
  unit: EnergyUnit;
  children?: ReactNode;
}) {
  const fibreLine = fibreRow(fibre, fibreTarget);
  return (
    <section aria-label="Macros" className={`${panel} flex flex-col gap-3 px-5 py-4`}>
      <h2 className={sectionTitle}>Macros</h2>
      <ul className="flex flex-col gap-3">
        {MACRO_KEYS.map((key) => {
          const row = macroRow(key, eaten[key], target[key]);
          return (
            <Row
              key={key}
              label={row.label}
              figure={row.figure}
              meter={`${row.label} ${row.figure.replace(' / ', ' of ')}`}
              now={eaten[key]}
              max={target[key]}
              fill={row.fill}
              bad={row.overIsBad}
              end={row.end}
            />
          );
        })}
        <Row
          {...fibreLine}
          valueText={fibreLine.meter.replace(/^Fibre /, '')}
          now={fibre.fibreG}
          max={fibreTarget}
        />
      </ul>
      {gapLines(kcalWithoutMacros, fibre).map((gap) => (
        <p key={gap.text} className={noteText}>
          <EnergyText kcal={gap.kcal} unit={unit} /> {gap.text}
        </p>
      ))}
      {children}
    </section>
  );
}
