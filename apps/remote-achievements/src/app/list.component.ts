import {
  CUSTOM_ELEMENTS_SCHEMA,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  effect,
  inject,
} from '@angular/core';
import type { ChipPickerChangeDetail, ChipToggleDetail } from '@befreeman/ui-components/types';
import { STORE } from './store';

@Component({
  selector: 'bf-achievement-list',
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="mb-10 max-w-3xl">
      <p class="mb-3 font-mono text-sm uppercase tracking-[0.2em] text-accent">Selected work</p>
      <h1 id="achievements-heading" class="font-display text-4xl font-bold">Achievements</h1>
      <p class="mt-4 text-lg text-ink-muted">Outcomes I delivered, with the evidence behind them.</p>
    </header>
    <div class="mb-8 space-y-4" [attr.role]="store.server ? null : 'group'" [attr.aria-label]="store.server ? null : 'Filter achievements'">
      @if (store.server) {
        <!-- The filters need JavaScript: hold their place with the same chips, invisible and out of reach. -->
        <div class="invisible flex flex-wrap items-center gap-2" aria-hidden="true" data-testid="filter-placeholder">
          <span class="mr-1 font-mono text-xs uppercase tracking-widest">Technology</span>
          @for (t of store.topTechs(); track t.skill.id) {
            <bf-chip
              ><span>{{ t.skill.name }} <span class="font-normal">{{ t.count }}</span></span></bf-chip
            >
          }
          @if (store.technologies().length > store.topTechs().length) {
            <span class="inline-flex items-center px-3 py-1 text-sm font-semibold">More technologies</span>
          }
        </div>
        <div class="invisible flex flex-wrap items-center gap-2" aria-hidden="true" data-testid="filter-placeholder">
          <span class="mr-1 font-mono text-xs uppercase tracking-widest">Role</span>
          @for (r of store.content().roles; track r.id) {
            <bf-chip>{{ r.company }}</bf-chip>
          }
        </div>
      } @else {
        <bf-chip-picker
          class="block"
          label="Technology"
          more-label="More technologies"
          search-label="Search technologies"
          count-noun="achievements"
          count-noun-one="achievement"
          empty-label="No technologies match"
          [options]="store.pickerOptions()"
          [inline]="store.pickerInline()"
          [groups]="store.pickerGroups()"
          [selected]="store.selectedTechs()"
          (bf-change)="onTechs($event)"
        ></bf-chip-picker>
        <div class="flex flex-wrap items-center gap-2">
          <span class="mr-1 font-mono text-xs uppercase tracking-widest text-ink-muted">Role</span>
          @for (r of store.content().roles; track r.id) {
            <bf-chip interactive [value]="r.id" [selected]="store.roleFilter() === r.id" (bf-toggle)="onRole($event)">{{ r.company }}</bf-chip>
          }
        </div>
      }
      <p class="text-sm text-ink-muted" aria-live="polite" data-testid="result-count">
        Showing {{ store.visible().length }} of {{ store.content().achievements.length }} achievements
      </p>
    </div>
    <ul class="grid gap-6 sm:grid-cols-2 lg:grid-cols-3" data-testid="achievement-list">
      @for (a of store.visible(); track a.id) {
        <li [attr.data-entity-id]="a.id" [attr.data-focused]="store.isFocused(a) ? 'true' : null">
          <bf-card class="block h-full" variant="raised" [href]="'/achievements/' + a.id" [highlighted]="store.isFocused(a)" (click)="store.navigate('/achievements/' + a.id, $event)">
            @if (store.server) {
              <a slot="heading" class="text-ink no-underline hover:text-accent" [attr.href]="'/achievements/' + a.id">{{ a.title }}</a>
            } @else {
              <span slot="heading">{{ a.title }}</span>
            }
            @if (store.roles().get(a.role); as role) {
              <span class="block text-sm">{{ role.title }} · {{ role.company }}</span>
            }
            <span class="mt-3 block">{{ a.summary }}</span>
            <span slot="footer" class="flex flex-wrap gap-2">
              @let chips = store.cardChips(a);
              @for (id of chips.shown; track id) {
                <bf-chip>{{ store.skills().get(id)?.name ?? id }}</bf-chip>
              }
              @if (chips.more) {
                <bf-chip data-testid="more-chips">+{{ chips.more }} more</bf-chip>
              }
            </span>
          </bf-card>
        </li>
      } @empty {
        <li class="col-span-full rounded-lg bg-surface-sunken p-8 text-center text-ink-muted">
          No achievements match these filters.
          <button type="button" class="ml-2 font-semibold text-accent underline" (click)="clear()">Clear filters</button>
        </li>
      }
    </ul>
  `,
})
export class AchievementListComponent {
  readonly store = inject(STORE);
  private readonly host = inject(ElementRef<HTMLElement>);

  constructor() {
    effect(() => {
      const f = this.store.focus();
      if (!f) return;
      const target = this.store.visible().find((a) => this.store.isFocused(a));
      if (!target) return;
      queueMicrotask(() =>
        (this.host.nativeElement as HTMLElement)
          .querySelector(`[data-entity-id="${target.id}"]`)
          ?.scrollIntoView({ block: 'center', behavior: this.store.scrollBehavior() }),
      );
    });
  }

  onTechs(e: CustomEvent<ChipPickerChangeDetail>): void {
    this.store.setTechs(e.detail.selected);
  }

  onRole(e: CustomEvent<ChipToggleDetail>): void {
    this.store.setRole(e.detail.selected ? (e.detail.value ?? null) : null);
  }

  clear(): void {
    this.store.clearFilters();
  }
}
