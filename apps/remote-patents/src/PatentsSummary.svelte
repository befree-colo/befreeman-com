<script lang="ts">
  import { formatDate } from '@befreeman/page-templates';
  import { patentNumber } from '@befreeman/content';
  import type { PatentsView } from './view.svelte';

  let { view }: { view: PatentsView } = $props();

  /** How many patents the home page preview shows. */
  const PREVIEW_COUNT = 3;

  // Content delivers patents newest issue date first.
  const patents = $derived(view.content.patents);
  const newest = $derived(patents.slice(0, PREVIEW_COUNT));
  const count = $derived(`${patents.length} issued U.S. patent${patents.length === 1 ? '' : 's'}`);
</script>

<section aria-labelledby="patents-summary-heading" data-testid="patents-summary">
  <header class="mb-10 max-w-3xl">
    <p class="mb-3 font-mono text-sm uppercase tracking-[0.2em] text-accent">Inventions</p>
    <h2 id="patents-summary-heading" class="font-display text-3xl font-bold">Patents</h2>
    <p class="mt-4 text-lg text-ink-muted" data-testid="patents-count">{count}, newest first.</p>
  </header>
  {#if newest.length}
    <ol class="grid gap-6 md:grid-cols-3">
      {#each newest as p (p.id)}
        <li data-entity-id={p.id} class="rounded-lg bg-surface-raised p-6 shadow-md ring-1 ring-border">
          <h3 class="font-display text-lg font-bold"><a href="/patents#{p.id}">{p.title}</a></h3>
          <p class="mt-2 font-mono text-sm text-ink-muted">
            {patentNumber(p.number)} · <time datetime={p.issued}>{formatDate(p.issued)}</time>
          </p>
        </li>
      {/each}
    </ol>
  {/if}
  <p class="mt-8"><a href="/patents">See all patents →</a></p>
</section>
