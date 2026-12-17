import { describe, expect, it } from 'vitest';
import { photoEntryName } from './photo-text';

describe('photoEntryName', () => {
  it('uses the trimmed note when there is one', () => {
    expect(photoEntryName('  curry ', ['rice'])).toBe('curry');
  });
  it('joins the line names when the note is empty', () => {
    expect(photoEntryName('', ['egg', 'bread'])).toBe('egg, bread');
    expect(photoEntryName('   ', ['egg', 'bread'])).toBe('egg, bread');
  });
  it('cuts to 200 characters', () => {
    expect(photoEntryName('x'.repeat(300), [])).toHaveLength(200);
    expect(photoEntryName('', ['y'.repeat(300)])).toHaveLength(200);
  });
});
