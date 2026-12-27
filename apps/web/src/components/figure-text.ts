import { formatEnergy, formatEnergyNumber, type EnergyUnit } from '@/domain/energy';

/** Splits a strip line's bold lead from the muted part after it. */
export const STRIP_GAP = '   ';

/** A rounded-to-10 figure with no unit, always positive. */
export function figure(kcal: number, unit: EnergyUnit): string {
  return formatEnergyNumber(Math.abs(kcal), unit, 10);
}

/** A rounded-to-10 figure with its unit. */
export function withUnit(kcal: number, unit: EnergyUnit): string {
  return formatEnergy(kcal, unit, 10);
}

export const unitNameOf = (unit: EnergyUnit) => (unit === 'kj' ? 'kJ' : 'kcal');
