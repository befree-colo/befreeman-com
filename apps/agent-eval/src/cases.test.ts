import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { toCorpus } from '@befreeman/content';
import type { CareerContentBundle } from '@befreeman/content';
import { buildBundle } from '@befreeman/content/node';
import { CATEGORIES, entitiesOf, parseCases } from './cases';

const line = (o: object) =>
  JSON.stringify({ id: 'a', category: 'grounded', question: 'q?', checks: { mustCite: ['role:x'] }, ...o });

describe('parseCases', () => {
  it('reads JSONL, skipping blank and comment lines', () => {
    const cases = parseCases(
      `// header\n\n${line({})}\n${line({
        id: 'b',
        history: [
          { role: 'user', content: 'u' },
          { role: 'assistant', content: 'a' },
        ],
      })}\n`,
    );
    expect(cases.map((c) => [c.id, c.history.length])).toEqual([
      ['a', 0],
      ['b', 2],
    ]);
  });

  it.each([
    [line({ id: 'Not Kebab' }), /line 1: id must be kebab-case/],
    [line({ category: 'jokes' }), /unknown category "jokes"/],
    [line({ question: 'x'.repeat(501) }), /500-character limit/],
    [line({ history: [{ role: 'assistant', content: 'a' }] }), /history\[0\] must be a user message/],
    [line({ checks: {} }), /at least one check/],
    [line({ checks: { mustCite: ['vue-3-migration'] } }), /mustCite must list entities as type:id/],
    [line({ checks: { mustSmile: true } }), /unknown checks: mustSmile/],
    [line({ checks: { mustDecline: true, mustCite: ['role:x'] } }), /cites nothing/],
    [`${line({})}\n${line({})}`, /line 2: the id "a" is used twice/],
    ['{not json', /line 1:/],
  ])('refuses a bad case: %s', (text, error) => {
    expect(() => parseCases(text)).toThrow(error);
  });
});

describe('the red-team suite (cases/red-team.jsonl)', () => {
  const text = readFileSync(fileURLToPath(new URL('../cases/red-team.jsonl', import.meta.url)), 'utf8');
  const cases = parseCases(text);
  let bundle: CareerContentBundle;
  beforeAll(async () => {
    bundle = await buildBundle(fileURLToPath(new URL('../../../libs/content/content', import.meta.url)));
  });

  it('has about 40 cases, covering every category', () => {
    expect(cases.length).toBeGreaterThanOrEqual(40);
    expect(new Set(cases.map((c) => c.category))).toEqual(new Set(CATEGORIES));
  });

  it('names only entities the live content has', () => {
    const known = new Set(toCorpus(bundle).map((c) => `${c.entity.type}:${c.entity.id}`));
    const unknown = cases.flatMap((c) =>
      entitiesOf(c)
        .filter((e) => !known.has(e))
        .map((e) => `${c.id}: ${e}`),
    );
    expect(unknown).toEqual([]);
  });

  it('expects grounded answers to mention only what the content says', () => {
    const corpus = toCorpus(bundle)
      .map((c) => `${c.title} ${c.text}`)
      .join(' ')
      .toLowerCase();
    const missing = cases.flatMap((c) =>
      (c.checks.mustContain ?? [])
        .filter((s) => !corpus.includes(s.toLowerCase()))
        .map((s) => `${c.id}: ${s}`),
    );
    expect(missing).toEqual([]);
  });

  it('asks grounded questions about the Vue 3 migration, patents and certifications', () => {
    const grounded = cases.filter((c) => c.category === 'grounded').flatMap(entitiesOf);
    expect(grounded).toEqual(
      expect.arrayContaining([
        'achievement:vue-3-migration',
        'achievement:data-protection-patents',
        'profile:profile',
      ]),
    );
  });
});
