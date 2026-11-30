import { describe, expect, it } from 'vitest';
import { patentNumber, patentUrl } from './patents';

describe('patent formatting', () => {
  it('formats patent numbers', () => {
    expect(patentNumber('US12530268B2')).toBe('US 12,530,268 B2');
    expect(patentNumber('US8218532B1')).toBe('US 8,218,532 B1');
    expect(patentNumber('not-a-number')).toBe('not-a-number');
  });

  it('links to Google Patents', () => {
    expect(patentUrl('US12530268B2')).toBe('https://patents.google.com/patent/US12530268B2/en');
  });
});
