import type { WeighIn } from '@/domain/targets';

/** "78.6 kg, 18.9% fat, 35.6 kg muscle", leaving out what was not measured. */
export function weighInText(w: WeighIn): string {
  const parts = [`${w.weightKg} kg`];
  if (typeof w.bodyFatPct === 'number') parts.push(`${w.bodyFatPct}% fat`);
  if (typeof w.muscleKg === 'number') parts.push(`${w.muscleKg} kg muscle`);
  return parts.join(', ');
}
