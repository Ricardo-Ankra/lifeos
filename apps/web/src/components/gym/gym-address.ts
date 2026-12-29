import type { Day } from '@/domain/dates';

/** The planned workout a session is started from, as the address carries it. */
export type PlanAsked = { id: string; name: string };

/**
 * The session screen: the session in progress or a new one. With `day`, one for a day gone by. With
 * `plan`, one started from that plan. With `fix`, the refused session of that id, and nothing else.
 */
export function gymHref({ day, fix, plan }: { day?: Day; fix?: string; plan?: PlanAsked } = {}): string {
  const fields = new URLSearchParams();
  if (fix) fields.set('fix', fix);
  else {
    if (day) fields.set('day', day);
    if (plan) {
      fields.set('plan', plan.id);
      fields.set('name', plan.name);
    }
  }
  const query = fields.toString();
  return query ? `/gym?${query}` : '/gym';
}

export function planAsked(search: string): PlanAsked | null {
  const fields = new URLSearchParams(search);
  const id = fields.get('plan');
  return id ? { id, name: fields.get('name') ?? '' } : null;
}

/** The same address without the plan, so loading it again starts nothing. */
export function withoutPlan(search: string): string {
  const fields = new URLSearchParams(search);
  fields.delete('plan');
  fields.delete('name');
  const query = fields.toString();
  return query ? `?${query}` : '';
}
