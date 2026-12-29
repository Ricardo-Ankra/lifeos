import { MACRO_KEYS, type WeekMacroSummary } from '@/domain/macros';
import { emptyDaysText, soFarTitle, weekFibreLine, weekMacroLine } from '../macro-text';
import { noteText, panel, sectionTitle } from '../ui';

function Row({ line }: { line: { label: string; average: string; onTarget: string | null } }) {
  return (
    <li className="flex flex-col gap-0.5 text-[0.9375rem]">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-bold">{line.label}</span>
        <span className="text-right font-semibold text-muted">{line.average}</span>
      </div>
      {line.onTarget !== null && <p className="text-sm font-semibold text-muted">{line.onTarget}</p>}
    </li>
  );
}

/**
 * The week so far (spec 5.4): the daily average of each macro and of fibre against its target, and
 * on how many days it was on target. Days with nothing logged are left out of the averages and named below.
 */
export function WeekMacros({ summary }: { summary: WeekMacroSummary }) {
  if (summary.counted.length === 0) return null;
  const empty = emptyDaysText(summary.empty);
  return (
    <section aria-label="Macros so far" className={`${panel} flex flex-col gap-3 px-5 py-4`}>
      <h2 className={sectionTitle}>{soFarTitle(summary.counted)}</h2>
      <ul className="flex flex-col gap-3">
        {MACRO_KEYS.map((key) => {
          const row = summary.rows.find((r) => r.key === key)!;
          return <Row key={key} line={weekMacroLine(row, summary.counted.length)} />;
        })}
        <Row line={weekFibreLine(summary.fibre, summary.counted.length)} />
      </ul>
      {empty && <p className={noteText}>{empty}</p>}
    </section>
  );
}
