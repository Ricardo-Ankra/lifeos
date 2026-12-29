import type { Day } from '@/domain/dates';
import type { TimedKind } from '@/domain/timed';

/** The screen that logs a run or Hyrox: for today, or `day` gone by, and from a plan when there is one. */
export function timedHref({ day, plan, kind }: { day?: Day; plan?: { id: string; name: string }; kind?: TimedKind } = {}): string {
  const fields = new URLSearchParams();
  if (day) fields.set('day', day);
  if (kind) fields.set('kind', kind);
  if (plan) {
    fields.set('plan', plan.id);
    fields.set('name', plan.name);
  }
  const query = fields.toString();
  return query ? `/timed?${query}` : '/timed';
}

/** What a planned workout is likely to be timed as; null for one that is not, such as yoga. */
export function timedKindOf(plan: { kind: string; activity: string | null }): TimedKind | null {
  if (plan.kind === 'gym') return null;
  if (plan.activity === 'run' || plan.activity === 'jog') return 'run';
  return plan.activity === null || plan.activity === 'hiit' || plan.activity === 'circuit' ? 'hyrox' : null;
}
