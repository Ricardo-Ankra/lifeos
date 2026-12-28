'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId, useState, useTransition } from 'react';
import { attempt, TRY_AGAIN } from '@/components/attempt';
import { burnAdjustNote, holdText, optionText, startingFiguresNote, weeksAway } from '@/components/goal-text';
import { MoreDetail } from '@/components/more-detail';
import { errorText, fieldLabel, input, noteText, panel, primaryButton, secondaryButton, sectionTitle } from '@/components/ui';
import { useOnline } from '@/components/use-online';
import { daysBetween, formatDate, formatShortDay } from '@/domain/dates';
import { formatEnergy, type EnergyUnit } from '@/domain/energy';
import { GOAL_KINDS, type GoalKind } from '@/domain/goal';
import { planFatLoss, planMaintenance, planMuscleGain, type HoldPlan, type PlanOption } from '@/domain/goal-plan';
import { typedNumber } from '@/domain/typed-number';
import type { GoalScreen } from '@/server/goals';
import { saveGoalAction, type GoalErrors } from './actions';
import { goalSources } from './sources';

const OLD_WEIGH_IN_DAYS = 14;

const KIND_LABELS: Record<GoalKind, string> = {
  fat_loss: 'Lose fat',
  maintenance: 'Maintain',
  muscle_gain: 'Build muscle',
};

type Boxes = { targetWeight: string; targetDay: string };

/** The plans for the goal picked, redrawn as the boxes change. Nothing is saved until one is chosen. */
export function GoalForm({ screen }: { screen: GoalScreen }) {
  const { context, current, weighedOn, energyUnit: unit } = screen;
  const { today } = context;
  const router = useRouter();
  const online = useOnline();
  const id = useId();
  const keepsDate = current?.paceKind === 'fixed' && current.targetDay !== null && current.targetDay > today;
  const [kind, setKind] = useState<GoalKind>(current?.kind ?? 'fat_loss');
  // Each goal keeps its own boxes, so what was typed is still there after a look at another.
  const [boxes, setBoxes] = useState<Record<GoalKind, Boxes>>(() => {
    const empty = { targetWeight: '', targetDay: '' };
    const start = { fat_loss: empty, maintenance: { ...empty, targetWeight: `${context.weightKg}` }, muscle_gain: empty };
    if (!current || current.targetWeightKg === null) return start;
    const targetDay = keepsDate ? (current.targetDay ?? '') : '';
    return { ...start, [current.kind]: { targetWeight: `${current.targetWeightKg}`, targetDay } };
  });
  const { targetWeight, targetDay } = boxes[kind];
  const [refused, setRefused] = useState<GoalErrors>({});
  const [saving, start] = useTransition();

  const targetWeightKg = targetWeight.trim() === '' ? null : typedNumber(targetWeight);
  const holdPlan = kind === 'maintenance' ? planMaintenance(context, targetWeightKg) : null;
  const plan =
    kind === 'maintenance'
      ? null
      : (kind === 'muscle_gain' ? planMuscleGain : planFatLoss)(context, {
          targetWeightKg,
          targetDay: targetDay === '' ? null : targetDay,
        });
  const hold = holdPlan?.hold ?? null;
  const recommended = plan?.recommended ?? null;
  const own = plan?.own ?? null;
  const targetError = (holdPlan ?? plan)?.targetError ?? refused.targetWeightKg;
  const dateError = plan?.dateError?.text ?? refused.targetDay;
  const offer = plan?.dateError?.offer ?? null;
  const minimum = formatEnergy(context.minimumKcal, unit, 10);
  const minimumNote =
    kind === 'fat_loss'
      ? recommended?.atMinimum && own?.atMinimum
        ? `Both plans eat the same because food is already at your minimum of ${minimum}. The difference is all exercise.`
        : null
      : recommended?.atMinimum || (hold !== null && hold.eatKcal > hold.burnKcal)
        ? `Your minimum of ${minimum} is above this goal, so what you eat is your minimum.`
        : null;
  const { proteinG, fatG, carbsG } = context.typed;
  const hasTyped = proteinG !== null || fatG !== null || carbsG !== null;
  const burnNote = burnAdjustNote(current?.burnAdjustKcal ?? 0, unit);
  const weighInAge = weighedOn === null ? null : daysBetween(weighedOn, today);

  const change = (over: Partial<Boxes>) => {
    setBoxes((all) => ({ ...all, [kind]: { ...all[kind], ...over } }));
    setRefused({});
  };
  const pick = (next: GoalKind) => {
    setKind(next);
    setRefused({});
  };

  const save = (choice: 'recommended' | 'own') => {
    setRefused({});
    start(async () => {
      const result = await attempt(() => saveGoalAction({ kind, choice, targetWeight, targetDay }), {
        errors: { form: TRY_AGAIN },
      });
      if ('errors' in result) setRefused(result.errors);
      else router.push('/progress');
    });
  };

  const card = { unit, disabled: saving || !online, saving };
  return (
    <>
      <section aria-labelledby={`${id}-title`} className={`${panel} flex flex-col gap-4 p-5`}>
        <div role="radiogroup" aria-labelledby={`${id}-title`} className="flex flex-col gap-3">
          <h2 id={`${id}-title`} className={sectionTitle}>
            I want to
          </h2>
          <div className="flex gap-1 rounded-full bg-sunken p-1">
            {GOAL_KINDS.map((k) => (
              <label
                key={k}
                className="relative flex min-h-11 flex-auto cursor-pointer items-center justify-center rounded-full px-2 text-sm font-bold whitespace-nowrap text-muted has-checked:bg-panel has-checked:text-ink has-checked:shadow-[0_1px_3px_rgba(11,27,43,0.12)] has-focus-visible:outline-2 has-focus-visible:outline-ink"
              >
                <input
                  type="radio"
                  name={`${id}-kind`}
                  value={k}
                  checked={kind === k}
                  onChange={() => pick(k)}
                  className="sr-only"
                />
                {KIND_LABELS[k]}
              </label>
            ))}
          </div>
        </div>
        <p className="text-[0.9375rem] leading-6 font-semibold text-muted">
          Weight now <span className="font-bold text-ink">{context.weightKg} kg</span>{' '}
          {weighedOn === null ? '(your starting weight)' : `(weighed ${formatShortDay(weighedOn)})`}
        </p>
        {weighInAge !== null && weighInAge > OLD_WEIGH_IN_DAYS && (
          <p className={noteText}>
            Your last weigh-in was {weighInAge} days ago. A new one makes this plan more accurate.{' '}
            <Link href="/progress" className="inline-flex min-h-11 items-center font-bold text-ink underline">
              Add a weigh-in
            </Link>
          </p>
        )}
        <div className="flex flex-col gap-1.5">
          <label className={fieldLabel}>
            {kind === 'maintenance' ? 'Weight to hold (kg)' : 'Target weight (kg)'}
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={targetWeight}
              onChange={(e) => change({ targetWeight: e.target.value })}
              aria-invalid={targetError ? true : undefined}
              aria-describedby={targetError ? `${id}-target-error` : undefined}
              className={input}
            />
          </label>
          {targetError && (
            <p id={`${id}-target-error`} aria-live="polite" className={errorText}>
              {targetError}
            </p>
          )}
        </div>
        {plan !== null && (
          <div className="flex flex-col gap-1.5">
            <label className={fieldLabel}>
              My date (optional)
              <input
                type="date"
                value={targetDay}
                onChange={(e) => change({ targetDay: e.target.value })}
                aria-invalid={dateError ? true : undefined}
                aria-describedby={dateError ? `${id}-date-error` : undefined}
                className={input}
              />
            </label>
            {own !== null && !dateError && <p className={noteText}>{weeksAway(today, targetDay)}</p>}
            {dateError && (
              <p id={`${id}-date-error`} aria-live="polite" className={errorText}>
                {dateError}
              </p>
            )}
            {offer !== null && (
              <button type="button" onClick={() => change({ targetDay: offer })} className={`${secondaryButton} self-start`}>
                Use {formatDate(offer)}
              </button>
            )}
          </div>
        )}
      </section>

      {hold !== null && targetWeightKg !== null && (
        <HoldCard hold={hold} weightKg={targetWeightKg} {...card} onUse={() => save('recommended')} />
      )}
      {recommended && (
        <PlanCard title="Recommended" option={recommended} {...card} button="Use recommended" primary onUse={() => save('recommended')} />
      )}
      {own && <PlanCard title="Your date" option={own} {...card} button="Use my date" onUse={() => save('own')} />}

      {refused.form && (
        <p role="alert" className={`${errorText} px-1`}>
          {refused.form}
        </p>
      )}
      {!online && <p className={`${noteText} px-1`}>Setting a goal needs a connection.</p>}

      {(recommended ?? hold) && (
        <div className="flex flex-col gap-2 px-1">
          {minimumNote && <p className={noteText}>{minimumNote}</p>}
          {kind === 'muscle_gain' && (
            <p className={noteText}>The surplus only builds muscle alongside strength training.</p>
          )}
          {kind !== 'fat_loss' && <p className={noteText}>Workouts add to what you can eat that day.</p>}
          {recommended && <p className={noteText}>{startingFiguresNote(recommended.kind, own !== null)}</p>}
          {burnNote && <p className={noteText}>{burnNote}</p>}
          {hasTyped && <p className={noteText}>Protein, fat or carbs you typed in Settings are used here.</p>}
        </div>
      )}

      <div className="px-1">
        <MoreDetail summary="Where these figures come from" open={false}>
          <ul className="flex flex-col gap-4">
            {goalSources(kind).map((source) => (
              <li key={source.figure}>
                <p className="text-sm leading-5 font-bold">{source.figure}</p>
                <p className={noteText}>{source.why}</p>
                <p className="flex flex-wrap gap-x-4">
                  {source.links.map((link) => (
                    <a
                      key={link.href}
                      href={link.href}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-11 items-center text-sm font-bold text-ink underline"
                    >
                      {link.label}
                    </a>
                  ))}
                </p>
              </li>
            ))}
          </ul>
          <p className={noteText}>
            The evidence is strongest for protein.
            {plan !== null &&
              ' The pace figures come from small trials and expert reviews, so they are good defaults and not settled facts.'}
          </p>
        </MoreDetail>
      </div>
    </>
  );
}

type CardProps = { unit: EnergyUnit; disabled: boolean; saving: boolean; onUse: () => void };

/** Maintenance has one plan: eat what is burnt. */
function HoldCard({
  hold,
  weightKg,
  unit,
  disabled,
  saving,
  onUse,
}: CardProps & { hold: NonNullable<HoldPlan['hold']>; weightKg: number }) {
  const id = useId();
  const text = holdText(hold, unit);
  return (
    <section aria-labelledby={id} className={`${panel} flex flex-col gap-4 p-5`}>
      <div>
        <h2 id={id} className="text-sm leading-5 font-semibold text-muted">
          Maintain
        </h2>
        <p className="text-xl leading-7 font-bold tracking-[-0.01em]">Hold {weightKg} kg</p>
      </div>
      <dl className="flex flex-col gap-1 border-t border-line pt-3">
        <Row label="Burn" value={text.burn} strong />
        <Row label="Eat" value={text.eat} strong />
      </dl>
      <p className="text-sm leading-5 font-semibold">{text.macros}</p>
      <button type="button" disabled={disabled} onClick={onUse} className={`${primaryButton} w-full`}>
        {saving ? 'Saving' : 'Use this goal'}
      </button>
    </section>
  );
}

function PlanCard({
  title,
  option,
  unit,
  button,
  primary = false,
  disabled,
  saving,
  onUse,
}: CardProps & { title: string; option: PlanOption; button: string; primary?: boolean }) {
  const id = useId();
  const text = optionText(option, unit);
  return (
    <section aria-labelledby={id} className={`${panel} flex flex-col gap-4 p-5`}>
      <div>
        <h2 id={id} className="text-sm leading-5 font-semibold text-muted">
          {title}
        </h2>
        <p className="text-xl leading-7 font-bold tracking-[-0.01em]">{text.pace}</p>
        <p className="text-[0.9375rem] leading-6 font-semibold text-muted">{text.by}</p>
      </div>
      <dl className="flex flex-col gap-1 border-t border-line pt-3">
        <Row label="Eat" value={text.eat} strong />
        {text.surplus !== null ? (
          <Row label="Surplus" value={text.surplus} strong />
        ) : (
          <>
            <Row label="Deficit" value={text.deficit} strong />
            <Row label="from food" value={text.food} inset />
            <Row label="from exercise" value={text.exercise} inset />
            <Row label="Exercise" value={text.weekly} strong />
          </>
        )}
      </dl>
      <p className="text-sm leading-5 font-semibold">{text.macros}</p>
      {text.warning && (
        <p className="rounded-2xl bg-coral-soft px-4 py-3 text-sm leading-5 font-semibold text-coral-ink">{text.warning}</p>
      )}
      <button type="button" disabled={disabled} onClick={onUse} className={`${primary ? primaryButton : secondaryButton} w-full`}>
        {saving ? 'Saving' : button}
      </button>
    </section>
  );
}

function Row({ label, value, strong = false, inset = false }: { label: string; value: string; strong?: boolean; inset?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 text-[0.9375rem] leading-6 ${inset ? 'pl-4' : ''}`}>
      <dt className={strong ? 'font-bold' : 'font-semibold text-muted'}>{label}</dt>
      <dd className={`text-right ${strong ? 'font-bold' : 'font-semibold text-muted'}`}>{value}</dd>
    </div>
  );
}
