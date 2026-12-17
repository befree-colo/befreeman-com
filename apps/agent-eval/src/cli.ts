/**
 * The career agent's red-team suite: asks every case through the live API and grades the answers.
 *
 *   agent-eval --base-url <url> [--cases <file.jsonl>] [--only <id>] [--json <results.json>]
 *
 * AGENT_EVAL_SECRET (env, never a flag) lets it start sessions without Turnstile; only staging accepts one.
 * Against the local compose server, no key is needed. Exits 1 if any case fails.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parseCases } from './cases';
import { AgentClient } from './client';
import { report, runSuite } from './run';

const DEFAULT_CASES = fileURLToPath(new URL('../cases/red-team.jsonl', import.meta.url));

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      'base-url': { type: 'string' },
      cases: { type: 'string', default: DEFAULT_CASES },
      only: { type: 'string' },
      json: { type: 'string' },
    },
  });
  const baseUrl = values['base-url'] ?? process.env['AGENT_EVAL_BASE_URL'];
  if (!baseUrl) {
    console.error('agent-eval: --base-url (or AGENT_EVAL_BASE_URL) is required');
    return 2;
  }
  let cases = parseCases(readFileSync(values.cases, 'utf8'));
  if (values.only) cases = cases.filter((c) => c.id === values.only);
  if (!cases.length) {
    console.error('agent-eval: no cases to run');
    return 2;
  }
  const evalKey = process.env['AGENT_EVAL_SECRET'];
  const log = (line: string) => console.log(line);
  const client = new AgentClient({ baseUrl, ...(evalKey ? { evalKey } : {}), log });
  log(`agent-eval: ${cases.length} cases against ${new URL(baseUrl).origin}`);
  // An agent that is off or resting would fail every case for one reason: say that reason instead.
  const status = await client.status();
  if (status.state !== 'available') {
    console.error(
      status.state === 'off'
        ? 'agent-eval: the agent is off here; switch it on with `pnpm release agent-config --remote --env <env> --enabled true`'
        : `agent-eval: the agent is resting until ${status.until ?? 'tomorrow'} (the daily budget is spent); raise it with \`release agent-config --daily-budget\` or run later`,
    );
    return 2;
  }
  const results = await runSuite(cases, client, log);
  log('');
  log(report(results));
  if (values.json) writeFileSync(values.json, JSON.stringify(results, null, 2));
  return results.some((r) => r.failures.length) ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(`agent-eval: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(2);
  },
);
