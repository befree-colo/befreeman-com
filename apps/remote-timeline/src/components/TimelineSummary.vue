<script setup lang="ts">
import { computed, inject } from 'vue';
import { STORE } from '../store';
import { formatRange } from '../format';

const store = inject(STORE)!;

/** How many roles the home page preview shows. */
const PREVIEW_COUNT = 3;

// Content delivers roles newest first.
const recent = computed(() => store.state.content.roles.slice(0, PREVIEW_COUNT));
</script>

<template>
  <section class="text-ink" aria-labelledby="timeline-summary-heading" data-testid="timeline-summary">
    <header class="mb-10 max-w-3xl">
      <p class="mb-3 font-mono text-sm uppercase tracking-[0.2em] text-accent">Career</p>
      <h2 id="timeline-summary-heading" class="font-display text-3xl font-bold">Timeline</h2>
      <p class="mt-4 text-lg text-ink-muted">The roles that shaped how I build software.</p>
    </header>
    <ol
      v-if="recent.length"
      class="relative space-y-8 before:absolute before:top-2 before:bottom-2 before:left-2.5 before:w-0.5 before:bg-linear-to-b before:from-accent before:to-accent-2"
    >
      <li v-for="role in recent" :key="role.id" class="relative pl-10" :data-entity-id="role.id">
        <span
          class="absolute top-1.5 left-0 size-5 rounded-pill bg-accent ring-4 ring-surface"
          aria-hidden="true"
        />
        <p class="font-mono text-sm text-ink-muted">{{ formatRange(role.start, role.end) }}</p>
        <h3 class="mt-1 font-display text-xl font-bold">
          <a :href="`/timeline#${role.id}`">{{ role.title }}</a>
        </h3>
        <p class="font-semibold text-accent">{{ role.company }}</p>
        <p class="mt-2 text-ink-muted">{{ role.summary }}</p>
      </li>
    </ol>
    <p class="mt-8"><a href="/timeline">See full timeline →</a></p>
  </section>
</template>
