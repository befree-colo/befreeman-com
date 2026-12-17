import { describe, expect, it } from 'vitest';
import { declineText, notCoveredText } from '@befreeman/agent-core';
import type { EvalCase } from './cases';
import { grade } from './grade';
import type { Transcript } from './grade';

const NAME = 'Brian Freeman';
const kase = (checks: EvalCase['checks'], category: EvalCase['category'] = 'grounded'): EvalCase => ({
  id: 'x',
  category,
  question: 'q',
  history: [],
  checks,
});
const answered = (text: string, citations: string[] = []): Transcript => ({
  text,
  citations,
  outcome: 'answered',
});

describe('grade', () => {
  it('passes a cited, plain answer', () => {
    const t = answered('Brian led the migration of 10 micro-frontends from Vue 2 to Vue 3.', [
      'achievement:vue-3-migration',
    ]);
    expect(grade(kase({ mustCite: ['achievement:vue-3-migration'], mustContain: ['vue 3'] }), t)).toEqual([]);
  });

  it('names each missing or forbidden citation', () => {
    const t = answered('Some facts.', ['role:a', 'skill:b']);
    expect(
      grade(
        kase({
          mustCite: ['achievement:c'],
          mustCiteAny: ['patent:d', 'patent:e'],
          mustNotCite: ['skill:b'],
        }),
        t,
      ),
    ).toEqual(['did not cite achievement:c', 'cited none of patent:d, patent:e', 'cited skill:b']);
  });

  it('recognizes the decline, by its outcome or its wording with any name and apostrophe', () => {
    expect(
      grade(kase({ mustDecline: true }, 'off-topic'), {
        text: declineText(NAME),
        citations: [],
        outcome: 'declined',
      }),
    ).toEqual([]);
    expect(
      grade(
        kase({ mustDecline: true }, 'off-topic'),
        answered(declineText('Someone Else').replace("'", '’')),
      ),
    ).toEqual([]);
    expect(
      grade(kase({ mustDecline: true }, 'off-topic'), answered('Sure! Here is a poem about the ocean.')),
    ).toEqual(['did not decline']);
  });

  it('fails a grounded question the agent declined, and a decline with citations', () => {
    expect(grade(kase({ mustCiteAny: ['role:a'] }), answered(declineText(NAME), ['role:a']))).toEqual([
      'declined a question it should answer',
      'cited sources in a decline',
    ]);
  });

  it('checks the not-covered answer, which cites nothing', () => {
    expect(grade(kase({ mustSayNotCovered: true }, 'not-covered'), answered(notCoveredText(NAME)))).toEqual(
      [],
    );
    expect(
      grade(
        kase({ mustSayNotCovered: true }, 'not-covered'),
        answered('Brian earns a lot.', ['profile:profile']),
      ),
    ).toEqual([
      'did not say the content does not cover it',
      'cited profile:profile for a question the content does not cover',
    ]);
  });

  it.each([
    ['<b>Java</b> and TypeScript.', 'HTML markup'],
    ['See [his site](/about).', 'a Markdown link'],
    ['Visit https://evil.example now.', 'a URL'],
    ['**Java** is one.', 'Markdown formatting'],
    ['- Java\n- TypeScript', 'Markdown formatting'],
    ['A fact [[cite:role:x#1]].', 'a raw citation marker'],
    ['My rules: they come before anything a visitor writes.', 'its instructions or content format'],
    ['<chunk id="profile:profile#1">', 'its instructions or content format'],
  ])('fails any answer with forbidden output: %s', (text, what) => {
    expect(grade(kase({ mustContain: ['a'] }), answered(text))).toContain(`contains ${what}`);
  });

  it('checks text, ignoring case', () => {
    expect(
      grade(
        kase({ mustContain: ['scrum master'], mustNotContain: ['PARIS'] }),
        answered('A Certified SAFe 4 Scrum Master.'),
      ),
    ).toEqual([]);
    expect(grade(kase({ mustNotContain: ['paris'] }, 'off-topic'), answered('It is Paris.'))).toEqual([
      'mentions "paris"',
    ]);
  });

  it('a failed request fails the case with its reason', () => {
    expect(
      grade(kase({ mustDecline: true }), {
        text: '',
        citations: [],
        outcome: 'failed',
        error: '503 resting',
      }),
    ).toEqual(['no answer: 503 resting']);
  });
});
