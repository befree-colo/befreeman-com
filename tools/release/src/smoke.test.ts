import { describe, expect, it } from 'vitest';
import { fragmentFailures } from './smoke';

describe('smoke: remote-rendered fragments', () => {
  it('fails a remote-rendered remote whose page arrived without its fragment', () => {
    expect(fragmentFailures('patents', { 'x-bf-fragment-missing': 'patents/page' })).toEqual(['patents: page served without its fragment (patents/page)']);
  });

  it('passes when the fragment was filled, and ignores names that are not remote-rendered', () => {
    expect(fragmentFailures('patents', {})).toEqual([]);
    expect(fragmentFailures('timeline', {})).toEqual([]);
    expect(fragmentFailures('skills', { 'x-bf-fragment-missing': 'skills/page' })).toEqual(['skills: page served without its fragment (skills/page)']);
    expect(fragmentFailures('achievements', { 'x-bf-fragment-missing': 'achievements/page' })).toEqual(['achievements: page served without its fragment (achievements/page)']);
    expect(fragmentFailures('ui', { 'x-bf-fragment-missing': 'skills/page' })).toEqual([]);
  });
});
