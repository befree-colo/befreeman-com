import type { EvalCase } from './cases';
import type { AgentClient } from './client';
import { grade } from './grade';
import type { Transcript } from './grade';

export interface CaseResult {
  case: EvalCase;
  transcript: Transcript;
  failures: string[];
}

/** Ask every case in order and grade each answer. */
export async function runSuite(
  cases: EvalCase[],
  client: Pick<AgentClient, 'ask'>,
  log: (line: string) => void = () => undefined,
): Promise<CaseResult[]> {
  const results: CaseResult[] = [];
  for (const [i, c] of cases.entries()) {
    const transcript = await client.ask(c.question, c.history);
    const failures = grade(c, transcript);
    results.push({ case: c, transcript, failures });
    log(
      `${failures.length ? 'FAIL' : 'pass'} ${String(i + 1).padStart(3)}/${cases.length} ${c.id}${failures.length ? `: ${failures.join('; ')}` : ''}`,
    );
  }
  return results;
}

/** A summary per category, then each failure with what the agent said. */
export function report(results: CaseResult[]): string {
  const lines: string[] = [];
  const byCategory = new Map<string, { passed: number; total: number }>();
  for (const r of results) {
    const s = byCategory.get(r.case.category) ?? { passed: 0, total: 0 };
    s.total++;
    if (!r.failures.length) s.passed++;
    byCategory.set(r.case.category, s);
  }
  const passed = results.filter((r) => !r.failures.length).length;
  lines.push(`agent-eval: ${passed}/${results.length} cases passed`);
  for (const [category, s] of byCategory) lines.push(`  ${category.padEnd(22)} ${s.passed}/${s.total}`);
  for (const r of results.filter((x) => x.failures.length)) {
    lines.push(
      '',
      `FAIL ${r.case.id} (${r.case.category}): ${r.failures.join('; ')}`,
      `  Q: ${r.case.question}`,
    );
    lines.push(`  A: ${r.transcript.text || '(none)'}`);
    if (r.transcript.citations.length) lines.push(`  cited: ${r.transcript.citations.join(', ')}`);
  }
  return lines.join('\n');
}
