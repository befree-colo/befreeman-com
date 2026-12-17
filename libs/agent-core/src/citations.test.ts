import type { CorpusChunk } from '@befreeman/content';
import { describe, expect, it } from 'vitest';
import { CitationParser } from './citations';

const chunk = (type: CorpusChunk['entity']['type'], id: string, n = 1): CorpusChunk => ({
  id: `${type}:${id}#${n}`,
  entity: { type, id },
  title: `${type} ${id}`,
  text: '…',
  url: `/${type}/${id}`,
});

const chunks = new Map(
  [
    chunk('achievement', 'vue-3-migration'),
    chunk('achievement', 'vue-3-migration', 2),
    chunk('patent', 'us-1'),
    chunk('skill', 'typescript'),
  ].map((c) => [c.id, c]),
);

/** Feed `deltas` through a parser, returning all text and the citations' chunk ids. */
function run(deltas: string[]) {
  const parser = new CitationParser(chunks);
  let text = '';
  const cited: string[] = [];
  for (const d of [...deltas.map((x) => parser.push(x)), parser.end()]) {
    text += d.text;
    cited.push(...d.citations.map((c) => c.chunkId));
  }
  return { text, cited, rejected: parser.rejected, parser };
}

describe('citation parser', () => {
  it('strips a marker and sends its citation', () => {
    const r = run(['Brian led the Vue 3 migration [[cite:achievement:vue-3-migration#1]].']);
    expect(r.text).toBe('Brian led the Vue 3 migration.');
    expect(r.cited).toEqual(['achievement:vue-3-migration#1']);
    expect(r.parser.citations[0]).toEqual({
      chunkId: 'achievement:vue-3-migration#1',
      entity: { type: 'achievement', id: 'vue-3-migration' },
      title: 'achievement vue-3-migration',
      url: '/achievement/vue-3-migration',
    });
  });

  it('handles markers split across deltas at every position', () => {
    const whole =
      'He holds a patent [[cite:patent:us-1#1]] and knows TypeScript [[cite:skill:typescript#1]].';
    for (let i = 1; i < whole.length; i++) {
      for (const j of [i + 1, i + 7, whole.length]) {
        const r = run([whole.slice(0, i), whole.slice(i, j), whole.slice(j)]);
        expect(r.text, `split at ${i},${j}`).toBe('He holds a patent and knows TypeScript.');
        expect(r.cited).toEqual(['patent:us-1#1', 'skill:typescript#1']);
      }
    }
  });

  it('drops unknown ids and counts them', () => {
    const r = run([
      'Made up [[cite:achievement:nope#1]], also [[cite:not a marker id]]. Real [[cite:skill:typescript#1]].',
    ]);
    expect(r.text).toBe('Made up, also. Real.');
    expect(r.cited).toEqual(['skill:typescript#1']);
    expect(r.rejected).toBe(2);
  });

  it('cites each entity once, even through different chunks', () => {
    const r = run([
      'A [[cite:achievement:vue-3-migration#1]]. B [[cite:achievement:vue-3-migration#2]]. C [[cite:achievement:vue-3-migration#1]].',
    ]);
    expect(r.cited).toEqual(['achievement:vue-3-migration#1']);
    expect(r.rejected).toBe(0);
    expect(r.text).toBe('A. B. C.');
  });

  it('leaves [[ that is not a marker as text', () => {
    expect(run(['Arrays like [[1, 2]] and [[x', ']] stay.']).text).toBe(
      'Arrays like [[1, 2]] and [[x]] stay.',
    );
    expect(run(['ends with [', '[']).text).toBe('ends with [[');
    expect(run(['an open [[cite:skill:typescript#1 never closes']).text).toBe(
      'an open [[cite:skill:typescript#1 never closes',
    );
  });

  it('gives up on a marker too long to be an id without waiting for the end', () => {
    const parser = new CitationParser(chunks);
    const out = parser.push(`x [[cite:${'a'.repeat(400)}`);
    expect(out.text.startsWith('x [[cite:')).toBe(true);
  });

  it('holds back a possible marker start instead of sending it early', () => {
    const parser = new CitationParser(chunks);
    expect(parser.push('Done [[ci').text).toBe('Done');
    const rest = parser.push('te:skill:typescript#1]].');
    expect(rest.text).toBe('.');
    expect(rest.citations.map((c) => c.chunkId)).toEqual(['skill:typescript#1']);
  });
});
