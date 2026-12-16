import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isAllowed, parseRobots } from './robots';

const text = readFileSync(join(__dirname, 'woolworths', 'fixtures', 'woolworths-robots.txt'), 'utf8');
const rules = parseRobots(text);
const oats = '/browse/food-south-africa/pantry/breakfast-cereals-bars/porridge-oats';

describe('robots rules', () => {
  it('allows a plain category path', () => {
    expect(isAllowed(rules, oats)).toBe(true);
  });

  it('disallows paging and sorting query strings', () => {
    expect(isAllowed(rules, `${oats}?page=2`)).toBe(false);
    expect(isAllowed(rules, `${oats}?sort_by=price`)).toBe(false);
  });

  it('disallows listed prefixes', () => {
    expect(isAllowed(rules, '/checkout')).toBe(false);
  });

  it('allows a product page', () => {
    expect(isAllowed(rules, '/prod/Food/X/_/A-1')).toBe(true);
  });

  it('ignores rules from other user agent groups', () => {
    const r = parseRobots('User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nDisallow: /private\n');
    expect(isAllowed(r, '/anything')).toBe(true);
    expect(isAllowed(r, '/private/x')).toBe(false);
  });

  it('honours the $ anchor', () => {
    const r = parseRobots('User-agent: *\nDisallow: /*.pdf$\n');
    expect(isAllowed(r, '/a/file.pdf')).toBe(false);
    expect(isAllowed(r, '/a/file.pdf?x=1')).toBe(true);
  });
});
