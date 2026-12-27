import { TrendLine } from '@/components/trend-line';

export type TrendPoint = { day: string; average: number };

/** The 7-day average weight as one line. */
export function WeightTrend({ points }: { points: TrendPoint[] }) {
  return (
    <TrendLine
      points={points.map(({ day, average }) => ({ day, value: average }))}
      unit="kg"
      decimals={1}
      title="Seven-day average weight"
      empty="Log weigh-ins on two different days to see the trend."
    />
  );
}
