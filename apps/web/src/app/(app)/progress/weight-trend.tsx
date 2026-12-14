export type TrendPoint = { day: string; average: number };

const W = 320;
const H = 120;
const PAD = 12;

/** A plain SVG line of the 7-day average weight, scaled to the data. */
export function WeightTrend({ points }: { points: TrendPoint[] }) {
  if (points.length < 2) {
    return <p className="text-sm text-neutral-600">Log weigh-ins on two different days to see the trend.</p>;
  }
  const values = points.map((p) => p.average);
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (max - min < 0.2) {
    min -= 0.1;
    max += 0.1;
  }
  const first = points[0];
  const last = points[points.length - 1];
  const t = (day: string) => Date.parse(`${day}T00:00:00Z`);
  const span = Math.max(1, t(last.day) - t(first.day));
  const x = (day: string) => PAD + ((t(day) - t(first.day)) / span) * (W - 2 * PAD);
  const y = (v: number) => PAD + (1 - (v - min) / (max - min)) * (H - 2 * PAD);
  const path = points.map((p) => `${x(p.day).toFixed(1)},${y(p.average).toFixed(1)}`).join(' ');
  const title = `Seven-day average weight, from ${first.average.toFixed(1)} kg on ${first.day} to ${last.average.toFixed(1)} kg on ${last.day}.`;
  return (
    <svg role="img" aria-labelledby="trend-title" viewBox={`0 0 ${W} ${H}`} className="w-full rounded border border-neutral-300">
      <title id="trend-title">{title}</title>
      <polyline points={path} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      {points.map((p) => (
        <circle key={p.day} cx={x(p.day)} cy={y(p.average)} r="3" fill="currentColor" />
      ))}
      <text x={PAD} y={H - 2} fontSize="10" fill="currentColor">
        {min.toFixed(1)} kg
      </text>
      <text x={PAD} y={10} fontSize="10" fill="currentColor">
        {max.toFixed(1)} kg
      </text>
    </svg>
  );
}
