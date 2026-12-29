import { describe, expect, it, vi } from 'vitest';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import { boxed } from './form-fields';

describe('boxed', () => {
  it('tells an empty box from a missing one', () => {
    const form = new FormData();
    form.set('empty', ' ');
    form.set('comma', '10,7');
    form.set('odd', 'abc');
    expect(boxed(form, 'gone')).toBeUndefined();
    expect(boxed(form, 'empty')).toBeNull();
    expect(boxed(form, 'comma')).toBe(10.7);
    expect(boxed(form, 'odd')).toBeNaN();
  });
});
