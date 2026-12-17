import type { CorpusChunk, EntityType } from '@befreeman/content';
import { CITE_CLOSE, CITE_OPEN } from './prompt';

/** A checked citation: a chunk that exists in the live corpus, reduced to what the panel links to. */
export interface Citation {
  chunkId: string;
  entity: { type: EntityType; id: string };
  title: string;
  url: string;
}

export interface ParsedDelta {
  /** Answer text with every marker removed. */
  text: string;
  /** Citations for entities not cited earlier in this answer. */
  citations: Citation[];
}

/** Longest id we accept inside a marker; anything longer is plain text, not a marker. */
const MAX_ID = 160;
const ID = /^[A-Za-z]+:[^\s#\]]+#\d+$/;

/**
 * Checks `[[cite:<chunk id>]]` markers as the answer streams. It holds back text that might be the start of a
 * marker until it knows, sends a citation for each id found in the corpus (once per entity), drops ids that
 * aren't in it and counts them, and removes every marker from the text.
 */
export class CitationParser {
  private pending = '';
  private readonly seen = new Set<string>();
  /** Markers whose id matched no chunk. */
  rejected = 0;
  /** Every citation sent, in order. */
  readonly citations: Citation[] = [];

  constructor(private readonly chunks: ReadonlyMap<string, CorpusChunk>) {}

  push(delta: string): ParsedDelta {
    this.pending += delta;
    return this.drain(false);
  }

  /** Flush what's left at the end of the answer: a marker that never closed is plain text. */
  end(): ParsedDelta {
    return this.drain(true);
  }

  private drain(final: boolean): ParsedDelta {
    let text = '';
    const citations: Citation[] = [];
    for (;;) {
      const start = this.pending.indexOf('[[');
      if (start < 0) {
        // A single trailing `[` might start a marker.
        const keep = !final && this.pending.endsWith('[') ? 1 : 0;
        text += this.pending.slice(0, this.pending.length - keep);
        this.pending = this.pending.slice(this.pending.length - keep);
        break;
      }
      text += this.pending.slice(0, start);
      this.pending = this.pending.slice(start);
      const head = this.pending.slice(0, CITE_OPEN.length);
      if (!CITE_OPEN.startsWith(head) || (head.length === CITE_OPEN.length && head !== CITE_OPEN)) {
        // `[[` that isn't a marker: let the first `[` through and look again.
        text += this.pending[0];
        this.pending = this.pending.slice(1);
        continue;
      }
      if (head.length < CITE_OPEN.length) {
        if (final) {
          text += this.pending;
          this.pending = '';
        }
        break;
      }
      const close = this.pending.indexOf(CITE_CLOSE, CITE_OPEN.length);
      if (close < 0) {
        if (final || this.pending.length > CITE_OPEN.length + MAX_ID + CITE_CLOSE.length) {
          // Never closed, or too long to be an id: it was text after all.
          text += this.pending[0];
          this.pending = this.pending.slice(1);
          continue;
        }
        break;
      }
      const id = this.pending.slice(CITE_OPEN.length, close).trim();
      this.pending = this.pending.slice(close + CITE_CLOSE.length);
      const chunk = ID.test(id) ? this.chunks.get(id) : undefined;
      if (!chunk) {
        this.rejected++;
        continue;
      }
      const key = `${chunk.entity.type}:${chunk.entity.id}`;
      if (this.seen.has(key)) continue;
      this.seen.add(key);
      const citation: Citation = {
        chunkId: chunk.id,
        entity: { ...chunk.entity },
        title: chunk.title,
        url: chunk.url,
      };
      citations.push(citation);
      this.citations.push(citation);
    }
    if (!final) {
      // Hold back trailing spaces: if a marker comes next, the space before it may belong before punctuation.
      const spaces = /[ ]+$/.exec(text)?.[0] ?? '';
      if (spaces) {
        text = text.slice(0, -spaces.length);
        this.pending = spaces + this.pending;
      }
    }
    return { text: tidy(text), citations };
  }
}

/** A removed marker leaves spaces behind: `it [[cite:x]].` → `it .`, `a [[cite:x]] b` → `a  b`. */
function tidy(text: string): string {
  return text.replace(/ {2,}/g, ' ').replace(/ +([.,;:!?])/g, '$1');
}
