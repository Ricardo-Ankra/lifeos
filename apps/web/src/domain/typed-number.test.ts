import { describe, expect, it } from 'vitest';
import { numberOrNull, typedNumber } from './typed-number';

describe('typedNumber', () => {
  it('reads a decimal comma, as an iPhone set to South Africa types it', () => {
    expect(typedNumber('1,5')).toBe(1.5);
    expect(typedNumber('82,3')).toBe(82.3);
    expect(typedNumber(',5')).toBe(0.5);
  });

  it('reads a decimal point and whole numbers', () => {
    expect(typedNumber('1.5')).toBe(1.5);
    expect(typedNumber('150')).toBe(150);
    expect(typedNumber('  150 ')).toBe(150);
    expect(typedNumber('12.')).toBe(12);
    expect(typedNumber('-0,5')).toBe(-0.5);
  });

  it('gives NaN for blank or anything that is not a plain number', () => {
    for (const raw of ['', '  ', 'abc', '1,2,3', '1.2.3', '1,2.3', '1e3', 'Infinity', '0x10', '.', ',', '1 000']) {
      expect(typedNumber(raw), raw).toBeNaN();
    }
  });
});

describe('numberOrNull', () => {
  it('gives null for a blank box and NaN for an odd one', () => {
    expect(numberOrNull(' ')).toBeNull();
    expect(numberOrNull('0')).toBe(0);
    expect(numberOrNull('10,7')).toBe(10.7);
    expect(numberOrNull('abc')).toBeNaN();
  });
});
