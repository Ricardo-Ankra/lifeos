import { formatEnergy, type EnergyUnit } from '@/domain/energy';

/** An energy amount in the owner's unit, such as "1,250 kcal" or "5,230 kJ". */
export function EnergyText({
  kcal,
  unit,
  roundTo = 1,
  className,
}: {
  kcal: number;
  unit: EnergyUnit;
  roundTo?: 1 | 10;
  className?: string;
}) {
  return <span className={className}>{formatEnergy(kcal, unit, roundTo)}</span>;
}
