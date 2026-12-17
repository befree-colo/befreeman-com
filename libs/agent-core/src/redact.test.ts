import { describe, expect, it } from 'vitest';
import { redact } from './redact';

describe('redact', () => {
  it.each([
    ['Email me at jane@example.com please', 'Email me at [email] please'],
    ['Call +1 303 555 0100 today', 'Call [phone] today'],
    ['Call (303) 555-0100 today', 'Call [phone] today'],
    ['or 303-555-0100.', 'or [phone].'],
    ['or 303.555.0100', 'or [phone]'],
    ['first.last+tag@sub.example.co.uk, thanks', '[email], thanks'],
  ])('%s', (input, output) => {
    expect(redact(input)).toBe(output);
  });

  it.each([
    'Did he use Vue 3.2.1 or Node 22.22.3?',
    'He started in 2019 and left in 2023.',
    'From 2019-2023, about 40 people.',
    'Section 4.2 of RFC 7231',
  ])('leaves %s untouched', (input) => {
    expect(redact(input)).toBe(input);
  });
});
