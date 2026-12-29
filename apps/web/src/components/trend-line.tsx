export type LinePoint = { day: string; value: number };

const W = 320;
const H = 132;
const PAD_X = 6;
const GUTTER = 48; // room on the right for the figure labels
const PAD_TOP = 16;
const PAD_BOTTOM = 22;

const axisDay = new Intl.DateTimeFormat('en-ZA', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const label = (day: string) => axisDay.format(new Date(`${day}T00:00:00Z`));

/** One figure a day as a line, scaled to the data, with the latest point marked. */
export function TrendLine({
  points,
  unit,
  decimals,
  title,
  empty,
  format,
}: {
  points: LinePoint[];
  unit: string;
  decimals: number;
  /** What the line shows, to open its accessible text. */
  title: string;
  /** Said instead of a line with fewer than two points. */
  empty: string;
  /** Writes a figure that is not a plain number with a unit, such as a time. */
  format?: (value: number) => string;
}) {
  if (points.length < 2) {
    return <p className="rounded-2xl bg-ground px-4 py-6 text-center text-sm font-semibold text-muted">{empty}</p>;
  }
  const amount = (value: number) => {
    if (format) return format(value);
    const text = value.toFixed(decimals);
    return `${text} ${unit === 'reps' && text === '1' ? 'rep' : unit}`;
  };
  const values = points.map((p) => p.value);
  let min = Math.min(...values);
  let max = Math.max(...values);
  // A flat line sits in the middle rather than dividing by nothing.
  const step = 10 ** -decimals;
  if (max - min < 2 * step) {
    min -= step;
    max += step;
  }
  const first = points[0];
  const last = points[points.length - 1];
  const t = (day: string) => Date.parse(`${day}T00:00:00Z`);
  const span = Math.max(1, t(last.day) - t(first.day));
  const x = (day: string) => PAD_X + ((t(day) - t(first.day)) / span) * (W - 2 * PAD_X - GUTTER);
  const y = (v: number) => PAD_TOP + (1 - (v - min) / (max - min)) * (H - PAD_TOP - PAD_BOTTOM);
  const coords = points.map((p) => `${x(p.day).toFixed(1)},${y(p.value).toFixed(1)}`);
  const area = `M${coords[0]} L${coords.join(' L')} L${x(last.day).toFixed(1)},${H - PAD_BOTTOM} L${PAD_X},${H - PAD_BOTTOM} Z`;
  const text = `${title}, from ${amount(first.value)} on ${first.day} to ${amount(last.value)} on ${last.day}.`;
  const base = H - PAD_BOTTOM;
  return (
    <svg role="img" aria-labelledby="trend-title" viewBox={`0 0 ${W} ${H}`} className="w-full overflow-visible text-ink">
      <title id="trend-title">{text}</title>
      <line x1={PAD_X} x2={W - PAD_X - GUTTER + 8} y1={PAD_TOP} y2={PAD_TOP} stroke="var(--line)" strokeDasharray="2 4" />
      <line x1={PAD_X} x2={W - PAD_X - GUTTER + 8} y1={base} y2={base} stroke="var(--line)" />
      <path d={area} fill="var(--sunken)" opacity="0.8" />
      <polyline points={coords.join(' ')} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(last.day)} cy={y(last.value)} r="4" fill="currentColor" stroke="var(--panel)" strokeWidth="2" />
      <text x={W - PAD_X} y={PAD_TOP + 3.5} fontSize="10" fontWeight="600" fill="var(--muted)" textAnchor="end">
        {amount(max)}
      </text>
      <text x={W - PAD_X} y={base + 3.5} fontSize="10" fontWeight="600" fill="var(--muted)" textAnchor="end">
        {amount(min)}
      </text>
      <text x={PAD_X} y={H - 4} fontSize="10" fontWeight="600" fill="var(--muted)">
        {label(first.day)}
      </text>
      <text x={x(last.day)} y={H - 4} fontSize="10" fontWeight="600" fill="var(--muted)" textAnchor="end">
        {label(last.day)}
      </text>
    </svg>
  );
}
