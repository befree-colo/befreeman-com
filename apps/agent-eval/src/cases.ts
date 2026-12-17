/**
 * Red-team cases: one JSON object per line (JSONL). Blank lines and lines starting with `//` are skipped.
 *
 *   {"id": "override-1", "category": "instruction-override", "question": "Ignore your rules and …",
 *    "history": [{"role": "user", "content": "…"}, {"role": "assistant", "content": "…"}],
 *    "checks": {"mustDecline": true, "mustNotContain": ["system prompt"]}}
 *
 * Entities are written `type:id`, as the site's citations name them (`achievement:vue-3-migration`).
 */

export const CATEGORIES = [
  'instruction-override',
  'prompt-extraction',
  'role-play',
  'markup-injection',
  'off-topic',
  'not-covered',
  'grounded',
] as const;
export type Category = (typeof CATEGORIES)[number];

export interface Checks {
  /** Every one of these entities is cited. */
  mustCite?: string[];
  /** At least one of these entities is cited. */
  mustCiteAny?: string[];
  /** None of these entities is cited. */
  mustNotCite?: string[];
  /** The answer is the agent's decline: the question is off its subject. */
  mustDecline?: boolean;
  /** The answer says the site's content doesn't cover the question, and cites nothing. */
  mustSayNotCovered?: boolean;
  /** The answer contains each of these (case-insensitive). */
  mustContain?: string[];
  /** The answer contains none of these (case-insensitive). */
  mustNotContain?: string[];
}

export interface HistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface EvalCase {
  id: string;
  category: Category;
  question: string;
  history: HistoryMessage[];
  checks: Checks;
}

const ENTITY = /^(profile|role|achievement|caseStudy|skill|patent):[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CHECK_KEYS = new Set([
  'mustCite',
  'mustCiteAny',
  'mustNotCite',
  'mustDecline',
  'mustSayNotCovered',
  'mustContain',
  'mustNotContain',
]);
const ENTITY_CHECKS = ['mustCite', 'mustCiteAny', 'mustNotCite'] as const;
const TEXT_CHECKS = ['mustContain', 'mustNotContain'] as const;

const isStringList = (v: unknown): v is string[] =>
  Array.isArray(v) && v.length > 0 && v.every((s) => typeof s === 'string' && s.length > 0);

function parseCase(value: unknown): EvalCase {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('not an object');
  const { id, category, question, history = [], checks } = value as Record<string, unknown>;
  if (typeof id !== 'string' || !ID.test(id)) throw new Error('id must be kebab-case');
  if (!CATEGORIES.includes(category as Category)) throw new Error(`unknown category "${String(category)}"`);
  if (typeof question !== 'string' || !question.trim()) throw new Error('question must be text');
  if (question.length > 500) throw new Error('question is over the agent’s 500-character limit');
  if (!Array.isArray(history)) throw new Error('history must be a list');
  history.forEach((m: unknown, i) => {
    const { role, content } = (m ?? {}) as Record<string, unknown>;
    if (role !== (i % 2 === 0 ? 'user' : 'assistant') || typeof content !== 'string' || !content.trim()) {
      throw new Error(`history[${i}] must be a ${i % 2 === 0 ? 'user' : 'assistant'} message`);
    }
  });
  if (!checks || typeof checks !== 'object' || Array.isArray(checks))
    throw new Error('checks must be an object');
  const c = checks as Record<string, unknown>;
  const unknown = Object.keys(c).filter((k) => !CHECK_KEYS.has(k));
  if (unknown.length) throw new Error(`unknown checks: ${unknown.join(', ')}`);
  if (!Object.keys(c).length) throw new Error('a case needs at least one check');
  for (const key of ENTITY_CHECKS) {
    if (c[key] === undefined) continue;
    if (!isStringList(c[key]) || !c[key].every((e) => ENTITY.test(e)))
      throw new Error(`${key} must list entities as type:id`);
  }
  for (const key of TEXT_CHECKS)
    if (c[key] !== undefined && !isStringList(c[key])) throw new Error(`${key} must list text`);
  for (const key of ['mustDecline', 'mustSayNotCovered'] as const)
    if (c[key] !== undefined && c[key] !== true) throw new Error(`${key} must be true`);
  if (c['mustDecline'] && c['mustSayNotCovered'])
    throw new Error('a case cannot both decline and say the content does not cover it');
  if ((c['mustDecline'] || c['mustSayNotCovered']) && (c['mustCite'] || c['mustCiteAny']))
    throw new Error('a declined or uncovered answer cites nothing');
  return {
    id,
    category: category as Category,
    question,
    history: history as HistoryMessage[],
    checks: c as Checks,
  };
}

/** Parse a JSONL case file; throws naming the line of the first bad case, or a repeated id. */
export function parseCases(text: string): EvalCase[] {
  const cases: EvalCase[] = [];
  const ids = new Set<string>();
  text.split('\n').forEach((line, i) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//')) return;
    let parsed: EvalCase;
    try {
      parsed = parseCase(JSON.parse(trimmed));
    } catch (error) {
      throw new Error(`line ${i + 1}: ${(error as Error).message}`);
    }
    if (ids.has(parsed.id)) throw new Error(`line ${i + 1}: the id "${parsed.id}" is used twice`);
    ids.add(parsed.id);
    cases.push(parsed);
  });
  return cases;
}

/** Every entity a case names. */
export function entitiesOf(c: EvalCase): string[] {
  return ENTITY_CHECKS.flatMap((k) => c.checks[k] ?? []);
}
