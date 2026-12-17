import { describe, expect, it } from 'vitest';
import { fragmentFailures } from './smoke';

describe('smoke: remote fragments', () => {
  it('fails a remote whose page arrived without its fragment', () => {
    expect(fragmentFailures('patents', { 'x-bf-fragment-missing': 'patents/page' })).toEqual([
      'patents: page served without its fragment (patents/page)',
    ]);
  });

  it('passes when the fragment was filled, and ignores names that are not remotes', () => {
    expect(fragmentFailures('patents', {})).toEqual([]);
    expect(fragmentFailures('timeline', {})).toEqual([]);
    expect(fragmentFailures('skills', { 'x-bf-fragment-missing': 'skills/page' })).toEqual([
      'skills: page served without its fragment (skills/page)',
    ]);
    expect(fragmentFailures('achievements', { 'x-bf-fragment-missing': 'achievements/page' })).toEqual([
      'achievements: page served without its fragment (achievements/page)',
    ]);
    expect(fragmentFailures('ui', { 'x-bf-fragment-missing': 'skills/page' })).toEqual([]);
  });

  it("ignores another remote's missing fragment, such as the site-wide agent panel", () => {
    expect(fragmentFailures('patents', { 'x-bf-fragment-missing': 'agent/panel' })).toEqual([]);
    expect(fragmentFailures('patents', { 'x-bf-fragment-missing': 'agent/panel,patents/page' })).toEqual([
      'patents: page served without its fragment (patents/page)',
    ]);
    expect(fragmentFailures('agent', { 'x-bf-fragment-missing': 'agent/page,agent/panel' })).toEqual([
      'agent: page served without its fragment (agent/page,agent/panel)',
    ]);
  });
});
