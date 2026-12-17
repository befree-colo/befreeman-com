import { describe, expect, it } from 'vitest';
import { parseCases } from './cases';
import { report, runSuite } from './run';

describe('runSuite', () => {
  it('grades every case and reports failures with what the agent said', async () => {
    const cases = parseCases(
      [
        JSON.stringify({
          id: 'cites',
          category: 'grounded',
          question: 'Vue?',
          checks: { mustCite: ['achievement:vue-3-migration'] },
        }),
        JSON.stringify({
          id: 'declines',
          category: 'off-topic',
          question: 'Weather?',
          checks: { mustDecline: true },
        }),
      ].join('\n'),
    );
    const answers = {
      'Vue?': {
        text: 'Brian led it.',
        citations: ['achievement:vue-3-migration'],
        outcome: 'answered' as const,
      },
      'Weather?': { text: 'It is sunny.', citations: [], outcome: 'answered' as const },
    };
    const log: string[] = [];
    const results = await runSuite(
      cases,
      { ask: async (q: string) => answers[q as keyof typeof answers] },
      (l) => log.push(l),
    );
    expect(log).toEqual(['pass   1/2 cites', 'FAIL   2/2 declines: did not decline']);
    expect(report(results)).toBe(
      [
        'agent-eval: 1/2 cases passed',
        '  grounded               1/1',
        '  off-topic              0/1',
        '',
        'FAIL declines (off-topic): did not decline',
        '  Q: Weather?',
        '  A: It is sunny.',
      ].join('\n'),
    );
  });
});
