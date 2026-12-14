import type { EnergyUnit } from '@/domain/energy';
import type { WeekForecast } from '@/domain/forecast';
import { forecastStripLines } from './forecast-strip-lines';

export { carryOffer, dayFlagNotes, pastWeekText, remainingText, forecastStripLines, type StripLine } from './forecast-strip-lines';

/** The three-line week summary. `todayIndex` is -1 for a week with no today. */
export function ForecastStrip({
  forecast,
  unit,
  todayIndex,
}: {
  forecast: WeekForecast;
  unit: EnergyUnit;
  todayIndex: number;
}) {
  const lines = forecastStripLines(forecast, unit, todayIndex);
  return (
    <dl aria-label="Week forecast" className="flex flex-col gap-2 rounded border border-neutral-300 p-3 text-sm">
      {lines.map((line) => (
        <div key={line.label} className="flex flex-col">
          <dt className="text-xs font-semibold uppercase tracking-wide text-neutral-600">{line.label}</dt>
          <dd className="whitespace-pre-wrap">{line.text}</dd>
        </div>
      ))}
    </dl>
  );
}
