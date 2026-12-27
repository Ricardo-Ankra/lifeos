'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId, useState, useTransition } from 'react';
import { attempt, TRY_AGAIN } from '@/components/attempt';
import { optionText, weeksAway } from '@/components/goal-text';
import { MoreDetail } from '@/components/more-detail';
import { errorText, fieldLabel, input, noteText, panel, primaryButton, secondaryButton, sectionTitle } from '@/components/ui';
import { useOnline } from '@/components/use-online';
import { daysBetween, formatDate, formatShortDay } from '@/domain/dates';
import { formatEnergy, type EnergyUnit } from '@/domain/energy';
import { planFatLoss, type PlanOption } from '@/domain/goal-plan';
import { typedNumber } from '@/domain/typed-number';
import type { GoalScreen } from '@/server/goals';
import { saveGoalAction, type GoalErrors } from './actions';
import { GOAL_SOURCES } from './sources';

const OLD_WEIGH_IN_DAYS = 14;

/** Both plans, redrawn as the boxes change. Nothing is saved until one is chosen. */
export function GoalForm({ screen }: { screen: GoalScreen }) {
  const { context, current, weighedOn, energyUnit: unit } = screen;
  const { today } = context;
  const router = useRouter();
  const online = useOnline();
  const id = useId();
  const keepsDate = current?.paceKind === 'fixed' && current.targetDay !== null && current.targetDay > today;
  const [targetWeight, setTargetWeight] = useState(current?.targetWeightKg?.toString() ?? '');
  const [targetDay, setTargetDay] = useState(keepsDate ? (current.targetDay ?? '') : '');
  const [refused, setRefused] = useState<GoalErrors>({});
  const [saving, start] = useTransition();

  const plan = planFatLoss(context, {
    targetWeightKg: targetWeight.trim() === '' ? null : typedNumber(targetWeight),
    targetDay: targetDay === '' ? null : targetDay,
  });
  const targetError = plan.targetError ?? refused.targetWeightKg;
  const dateError = plan.dateError?.text ?? refused.targetDay;
  const offer = plan.dateError?.offer ?? null;
  const bothAtMinimum = plan.recommended?.atMinimum && plan.own?.atMinimum;
  const { proteinG, fatG, carbsG } = context.typed;
  const hasTyped = proteinG !== null || fatG !== null || carbsG !== null;
  const weighInAge = weighedOn === null ? null : daysBetween(weighedOn, today);

  const change = (set: (value: string) => void) => (value: string) => {
    set(value);
    setRefused({});
  };
  const changeDay = change(setTargetDay);
  const changeWeight = change(setTargetWeight);

  const save = (choice: 'recommended' | 'own') => {
    setRefused({});
    start(async () => {
      const result = await attempt(() => saveGoalAction({ choice, targetWeight, targetDay }), {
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
        <h2 id={`${id}-title`} className={sectionTitle}>
          Lose fat
        </h2>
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
            Target weight (kg)
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={targetWeight}
              onChange={(e) => changeWeight(e.target.value)}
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
        <div className="flex flex-col gap-1.5">
          <label className={fieldLabel}>
            My date (optional)
            <input
              type="date"
              value={targetDay}
              onChange={(e) => changeDay(e.target.value)}
              aria-invalid={dateError ? true : undefined}
              aria-describedby={dateError ? `${id}-date-error` : undefined}
              className={input}
            />
          </label>
          {plan.own !== null && !dateError && <p className={noteText}>{weeksAway(today, targetDay)}</p>}
          {dateError && (
            <p id={`${id}-date-error`} aria-live="polite" className={errorText}>
              {dateError}
            </p>
          )}
          {offer !== null && (
            <button type="button" onClick={() => changeDay(offer)} className={`${secondaryButton} self-start`}>
              Use {formatDate(offer)}
            </button>
          )}
        </div>
      </section>

      {plan.recommended && (
        <PlanCard title="Recommended" option={plan.recommended} {...card} button="Use recommended" primary onUse={() => save('recommended')} />
      )}
      {plan.own && <PlanCard title="Your date" option={plan.own} {...card} button="Use my date" onUse={() => save('own')} />}

      {refused.form && (
        <p role="alert" className={`${errorText} px-1`}>
          {refused.form}
        </p>
      )}
      {!online && <p className={`${noteText} px-1`}>Setting a goal needs a connection.</p>}

      {plan.recommended && (
        <div className="flex flex-col gap-2 px-1">
          {bothAtMinimum && (
            <p className={noteText}>
              Both plans eat the same because food is already at your minimum of{' '}
              {formatEnergy(context.minimumKcal, unit, 10)}. The difference is all exercise.
            </p>
          )}
          <p className={noteText}>These are the figures to start with. They come down as your weight does.</p>
          {hasTyped && <p className={noteText}>Protein, fat or carbs you typed in Settings are used here.</p>}
        </div>
      )}

      <div className="px-1">
        <MoreDetail summary="Where these figures come from" open={false}>
          <ul className="flex flex-col gap-4">
            {GOAL_SOURCES.map((source) => (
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
            The evidence is strongest for protein. The pace figures come from small trials and expert reviews, so they are
            good defaults and not settled facts.
          </p>
        </MoreDetail>
      </div>
    </>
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
}: {
  title: string;
  option: PlanOption;
  unit: EnergyUnit;
  button: string;
  primary?: boolean;
  disabled: boolean;
  saving: boolean;
  onUse: () => void;
}) {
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
        <Row label="Deficit" value={text.deficit} strong />
        <Row label="from food" value={text.food} inset />
        <Row label="from exercise" value={text.exercise} inset />
        <Row label="Exercise" value={text.weekly} strong />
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
