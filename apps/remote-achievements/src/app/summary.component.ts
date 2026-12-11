import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { STORE } from './store';

/**
 * The home page's Achievements section: the featured achievements as plain links. It loads no JavaScript, so
 * it uses no `bf-*` elements, and every link is a real anchor.
 */
@Component({
  selector: 'bf-achievements-summary',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section aria-labelledby="achievements-summary-heading" data-testid="achievements-summary">
      <header class="mb-10 max-w-3xl">
        <p class="mb-3 font-mono text-sm uppercase tracking-[0.2em] text-accent">Selected work</p>
        <h2 id="achievements-summary-heading" class="font-display text-3xl font-bold">Achievements</h2>
        <p class="mt-4 text-lg text-ink-muted">Outcomes I delivered, with the evidence behind them.</p>
      </header>
      <ul class="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        @for (a of store.featured(); track a.id) {
          <li [attr.data-entity-id]="a.id">
            <a
              class="group flex h-full flex-col rounded-lg bg-surface-raised p-6 text-ink no-underline shadow-md ring-1 ring-border transition-transform duration-token-base ease-standard hover:-translate-y-1 hover:ring-accent"
              [attr.href]="'/achievements/' + a.id"
            >
              <h3 class="font-display text-xl font-bold group-hover:text-accent">{{ a.title }}</h3>
              @if (store.roles().get(a.role); as role) {
                <p class="mt-1 text-sm text-ink-muted">{{ role.title }} · {{ role.company }}</p>
              }
              <p class="mt-3 text-ink-muted">{{ a.summary }}</p>
              <ul class="mt-auto flex flex-wrap gap-2 pt-4" aria-label="Technologies">
                @let chips = store.cardChips(a);
                @for (id of chips.shown; track id) {
                  <li class="rounded-pill bg-surface-sunken px-3 py-1 text-xs text-ink">{{ store.skills().get(id)?.name ?? id }}</li>
                }
                @if (chips.more) {
                  <li class="rounded-pill bg-surface-sunken px-3 py-1 text-xs text-ink">+{{ chips.more }} more</li>
                }
              </ul>
            </a>
          </li>
        }
      </ul>
      <p class="mt-8"><a href="/achievements">See all achievements →</a></p>
    </section>
  `,
})
export class AchievementsSummaryComponent {
  readonly store = inject(STORE);
}
