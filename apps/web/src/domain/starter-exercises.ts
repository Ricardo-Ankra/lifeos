import type { ExerciseKind } from './strength';

const WEIGHTED = [
  'Bench press',
  'Incline bench press',
  'Dumbbell bench press',
  'Incline dumbbell press',
  'Chest fly',
  'Cable crossover',
  'Overhead press',
  'Dumbbell shoulder press',
  'Lateral raise',
  'Rear delt fly',
  'Face pull',
  'Shrug',
  'Back squat',
  'Front squat',
  'Goblet squat',
  'Leg press',
  'Leg extension',
  'Leg curl',
  'Walking lunge',
  'Bulgarian split squat',
  'Hip thrust',
  'Calf raise',
  'Deadlift',
  'Romanian deadlift',
  'Sumo deadlift',
  'Kettlebell swing',
  'Barbell row',
  'Dumbbell row',
  'Seated cable row',
  'Lat pulldown',
  'Barbell curl',
  'Dumbbell curl',
  'Hammer curl',
  'Tricep pushdown',
  'Skull crusher',
  'Assisted pull-up',
];

const BODYWEIGHT = [
  'Pull-up',
  'Chin-up',
  'Dip',
  'Push-up',
  'Sit-up',
  'Hanging leg raise',
];

export const STARTER_EXERCISES: { name: string; kind: ExerciseKind }[] = [
  ...WEIGHTED.map((name) => ({ name, kind: 'weighted' as const })),
  ...BODYWEIGHT.map((name) => ({ name, kind: 'bodyweight' as const })),
];
