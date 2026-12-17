import { describe, expect, it } from 'vitest';
import { CSP, TURNSTILE_ORIGIN } from '../src/headers';

const directives = () =>
  new Map(CSP.split('; ').map((d) => [d.split(' ')[0], d.split(' ').slice(1)] as const));

describe('content security policy', () => {
  it('allows scripts from this origin and Turnstile only', () => {
    expect(TURNSTILE_ORIGIN).toBe('https://challenges.cloudflare.com');
    expect(directives().get('script-src')).toEqual(["'self'", 'https://challenges.cloudflare.com']);
  });

  it('allows frames from Turnstile only, and is framed by nobody', () => {
    expect(directives().get('frame-src')).toEqual(['https://challenges.cloudflare.com']);
    expect(directives().get('frame-ancestors')).toEqual(["'none'"]);
  });

  it('keeps everything else same-origin', () => {
    for (const d of ['default-src', 'connect-src', 'font-src', 'base-uri', 'form-action'])
      expect(directives().get(d), d).toEqual(["'self'"]);
    expect(directives().get('object-src')).toEqual(["'none'"]);
  });
});
