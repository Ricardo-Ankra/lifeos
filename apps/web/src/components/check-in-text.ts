import { CHECK_IN, type CheckIn } from '@/domain/check-in';
import { formatDate, formatShortDay } from '@/domain/dates';
import { formatEnergy, roundedEnergy, type EnergyUnit } from '@/domain/energy';
import { MAX_HOLD_GAP_KG } from '@/domain/goal-plan';
import { kg } from './goal-text';

/** action: a button that saves, a link to the Goal screen, or nothing to press. */
export type CheckInText = { title: string; text: string; action: 'accept' | 'goal' | 'none' };

/** A check-in in words, every energy figure rounded to 10 in the owner's unit. */
export function checkInText(c: CheckIn, unit: EnergyUnit): CheckInText {
  switch (c.kind) {
    case 'reached': {
      const title = `You have reached ${kg(c.targetWeightKg)}`;
      return c.canHold
        ? {
            title,
            text: `Your last two weigh-ins are both there. Change your goal to Maintain and hold ${kg(c.targetWeightKg)}?`,
            action: 'accept',
          }
        : { title, text: 'Your last two weigh-ins are well past it. Choose what you want to do next.', action: 'goal' };
    }
    case 'date_passed':
      return {
        title: 'Your target date has passed',
        text: `You were aiming for ${kg(c.targetWeightKg)} by ${formatDate(c.targetDay)}. Set a new date or target.`,
        action: 'goal',
      };
    case 'burn':
      return burnText(c, unit);
    case 'late': {
      const pace = `At the pace of the last ${c.weeks} weeks`;
      const target = kg(c.targetWeightKg);
      return c.day === null
        ? {
            title: 'You are behind your date',
            text: `${pace}, ${target} is too far off to put a date to. Set a new date or target.`,
            action: 'goal',
          }
        : {
            title: 'You are on course for a later date',
            text: `${pace} you will reach ${target} on ${formatDate(c.day)}, not ${formatDate(c.targetDay)}. Move your date?`,
            action: 'accept',
          };
    }
    case 'lean': {
      const lost = `Since ${formatShortDay(c.since)} you have lost about ${tenths(c.lostKg)} kg, and about ${tenths(c.leanLostKg)} kg of that was lean mass.`;
      const slow = `Slow down to ${CHECK_IN.slowPercent}% of your weight a week?`;
      const arrival =
        c.targetWeightKg === null || c.day === null
          ? ''
          : ` You would reach ${kg(c.targetWeightKg)} on ${formatDate(c.day)}.`;
      return { title: 'You may be losing muscle', text: `${lost} ${slow}${arrival}`, action: 'accept' };
    }
    case 'drifted':
      return {
        title: 'Your weight has moved',
        text: `Your goal is to hold ${kg(c.targetWeightKg)}, and your last two weigh-ins are both more than ${MAX_HOLD_GAP_KG} kg from it. Set a new goal.`,
        action: 'goal',
      };
    case 'burn_limit':
      return {
        title: 'The scale and your log still disagree',
        text: `Your estimated burn has already been changed by ${formatEnergy(CHECK_IN.maxAdjustKcal, unit, 10)} a day, the most LifeOS will do. ${c.lowered ? 'Check that everything you eat is logged.' : 'Check that your portions are not logged as bigger than they are.'}`,
        action: 'none',
      };
    case 'few_logs': {
      const scale =
        c.scale === 'moving'
          ? 'Your weight is moving'
          : `The scale is ${c.scale === 'behind' ? 'behind' : 'ahead of'} the plan`;
      return {
        title: 'Not enough logged to tell why',
        text: `${scale}, but ${c.unlogged} of ${c.days} days have no full log, so the app can't tell why.`,
        action: 'none',
      };
    }
  }
}

const tenths = (n: number) => Math.round(n * 10) / 10;

function burnText(c: Extract<CheckIn, { kind: 'burn' }>, unit: EnergyUnit): CheckInText {
  const plain = (n: number) => `${new Intl.NumberFormat('en-US').format(Math.abs(n))} ${unit === 'kj' ? 'kJ' : 'kcal'}`;
  const logged = roundedEnergy(c.loggedKcal, unit, 10);
  const change = roundedEnergy(c.changeKcal, unit, 10);
  // Taken from the figures shown so the sentence adds up. A change that was held back is smaller than the gap.
  const heldBack = Math.round(Math.abs(c.gapKcal) / 10) * 10 !== Math.abs(c.changeKcal);
  const scale = heldBack ? logged - roundedEnergy(c.gapKcal, unit, 10) : logged + change;

  const loggedText =
    logged === 0 ? 'no deficit or surplus' : `a ${plain(logged)} daily ${logged > 0 ? 'deficit' : 'surplus'}`;
  const scaleText =
    scale === 0
      ? 'no change'
      : scale > 0 === logged > 0 && logged !== 0
        ? `about ${plain(scale)}`
        : `a ${scale > 0 ? 'deficit' : 'surplus'} of about ${plain(scale)}`;
  const lower = c.changeKcal < 0;
  return {
    title: `Your burn looks ${lower ? 'lower' : 'higher'} than estimated`,
    text: `Over ${c.weeks} weeks you logged ${loggedText}, but the scale shows ${scaleText}. ${lower ? 'Lower' : 'Raise'} your estimated burn by ${plain(change)} a day?`,
    action: 'accept',
  };
}
