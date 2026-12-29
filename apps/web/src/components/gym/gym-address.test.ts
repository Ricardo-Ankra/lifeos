import { describe, expect, it } from 'vitest';
import { gymHref, planAsked, withoutPlan } from './gym-address';

describe('the address of the session screen', () => {
  it('makes each address and reads the plan back', () => {
    expect(gymHref()).toBe('/gym');
    expect(gymHref({ fix: 'a' })).toBe('/gym?fix=a');
    expect(gymHref({ day: '2026-12-14' })).toBe('/gym?day=2026-12-14');
    const href = gymHref({ day: '2026-12-14', plan: { id: 'p1', name: 'Legs & core' } });
    const { pathname, search } = new URL(href, 'http://x');
    expect([pathname, planAsked(search)]).toEqual(['/gym', { id: 'p1', name: 'Legs & core' }]);
    expect(withoutPlan(search)).toBe('?day=2026-12-14');
    expect(withoutPlan('?plan=p1&name=Legs')).toBe('');
    expect(planAsked('?day=2026-12-14')).toBeNull();
  });

  it('asks for no plan without an id, and takes one without a name', () => {
    expect(planAsked('')).toBeNull();
    expect(planAsked('?plan=&name=Legs')).toBeNull();
    expect(planAsked('?plan=p1')).toEqual({ id: 'p1', name: '' });
  });
});
