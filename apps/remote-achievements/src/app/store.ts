import { InjectionToken, computed, signal } from '@angular/core';
import type { Achievement, CareerContentBundle, Role, Skill } from '@befreeman/content';
import type { EventBus, RemoteContext, RemoteRoute } from '@befreeman/mfe-contract';
import { prefersReducedMotion } from '@befreeman/design-system';
import type { ChipPickerGroup, ChipPickerOption } from '@befreeman/ui-components/types';

export type View = 'summary' | 'list' | 'detail';

/**
 * Technology chips a list card shows before collapsing the rest into "+N more". A card with one chip
 * over the limit shows them all, since "+1 more" would take the same room as the chip it hides.
 */
export const CARD_CHIP_LIMIT = 5;

/** Technologies the filter row shows before "More technologies": the ones used on the most achievements. */
export const TOP_TECH_LIMIT = 8;

/** A technology the filter offers, with the number of achievements that use it. */
export interface TechOption {
  skill: Skill;
  count: number;
}

/** A skill category's technologies, as the "More technologies" panel groups them. */
export interface TechGroup {
  id: string;
  name: string;
  techs: TechOption[];
}

/** Parse `?tech=` into ids: comma-separated, trimmed, de-duplicated, in order. Unknown ids are left to the caller. */
export function parseTechs(value: string | null): string[] {
  if (!value) return [];
  return [
    ...new Set(
      value
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  ];
}

export interface Focus {
  type: string;
  id: string;
}

export interface StoreOptions {
  /** Rendering on the server: links are plain anchors, because shared elements only link once defined. */
  server?: boolean;
  /** Play entrance animations; off when the remote takes over markup that is already on screen. */
  entrance?: boolean;
}

/** All remote state as signals, fed from the shell's mount context. Zoneless-friendly. */
export class AchievementsStore {
  readonly content = signal<CareerContentBundle>(null as unknown as CareerContentBundle);
  readonly path = signal('/');
  readonly subPath = signal('');
  readonly query = signal(new URLSearchParams());
  readonly focus = signal<Focus | null>(null);

  private readonly mounted = signal<RemoteContext['view']>('page');

  readonly server: boolean;
  readonly entrance: boolean;

  readonly view = computed<View>(() =>
    this.mounted() === 'summary' ? 'summary' : this.subPath() ? 'detail' : 'list',
  );
  readonly roles = computed(() => new Map<string, Role>(this.content().roles.map((r) => [r.id, r])));
  readonly skills = computed(() => new Map<string, Skill>(this.content().skills.map((s) => [s.id, s])));
  readonly roleFilter = computed(() => this.query().get('role'));

  /**
   * How many achievements use each technology, over all achievements. It doesn't follow the filters, so the
   * short list and the counts stay put while a visitor picks.
   */
  readonly techCounts = computed(() => {
    const counts = new Map<string, number>();
    for (const a of this.content().achievements)
      for (const id of new Set(a.skills)) counts.set(id, (counts.get(id) ?? 0) + 1);
    return counts;
  });

  /** Technologies that appear on at least one achievement, in skills list order, with their counts. */
  readonly technologies = computed<TechOption[]>(() => {
    const counts = this.techCounts();
    return this.content().skills.flatMap((skill) => {
      const count = counts.get(skill.id);
      return count ? [{ skill, count }] : [];
    });
  });

  /** The `TOP_TECH_LIMIT` most-used technologies; ties keep skills list order (the sort is stable). */
  readonly topTechs = computed(() =>
    [...this.technologies()].sort((a, b) => b.count - a.count).slice(0, TOP_TECH_LIMIT),
  );

  /** Every used technology under its skill category, in skills list order; categories with none are dropped. */
  readonly techGroups = computed<TechGroup[]>(() => {
    const byId = new Map(this.technologies().map((t) => [t.skill.id, t]));
    return this.content()
      .skillCategories.map((c) => ({
        id: c.id,
        name: c.name,
        techs: c.skills.flatMap((id) => byId.get(id) ?? []),
      }))
      .filter((g) => g.techs.length > 0);
  });

  /** The Technology picker's options: every used technology with its count and category, in skills list order. */
  readonly pickerOptions = computed<ChipPickerOption[]>(() =>
    this.technologies().map(({ skill, count }) => ({
      value: skill.id,
      label: skill.name,
      count,
      group: skill.category,
    })),
  );

  /** The picker's inline chips: the most-used technologies. */
  readonly pickerInline = computed(() => this.topTechs().map((t) => t.skill.id));

  /** The picker's panel headings: the skill categories that have a used technology. */
  readonly pickerGroups = computed<ChipPickerGroup[]>(() =>
    this.techGroups().map((g) => ({ id: g.id, label: g.name })),
  );

  /** The selected technology ids from `?tech=a,b`, keeping only technologies used on an achievement. */
  readonly selectedTechs = computed(() => {
    const used = this.techCounts();
    return parseTechs(this.query().get('tech')).filter((id) => used.has(id));
  });

  readonly visible = computed<Achievement[]>(() => {
    const all = this.content().achievements;
    const techs = this.selectedTechs();
    const role = this.roleFilter();
    return all.filter(
      (a) => (techs.length === 0 || techs.some((t) => a.skills.includes(t))) && (!role || a.role === role),
    );
  });

  /** The achievements the home page summary shows. */
  readonly featured = computed<Achievement[]>(() => this.content().achievements.filter((a) => a.featured));

  /**
   * The technology chips a card shows: at most `CARD_CHIP_LIMIT`, with the selected technologies it has
   * first (in the card's own order) so a filtered card always shows why it matched. `more` counts the rest
   * (the detail page lists all).
   */
  cardChips(a: Achievement): { shown: string[]; more: number } {
    const selected = new Set(this.selectedTechs());
    const ordered = selected.size
      ? [...a.skills.filter((s) => selected.has(s)), ...a.skills.filter((s) => !selected.has(s))]
      : a.skills;
    if (ordered.length <= CARD_CHIP_LIMIT + 1) return { shown: ordered, more: 0 };
    return { shown: ordered.slice(0, CARD_CHIP_LIMIT), more: ordered.length - CARD_CHIP_LIMIT };
  }

  readonly current = computed(() => this.content().achievements.find((a) => a.id === this.subPath()) ?? null);

  private offFocus: (() => void) | null = null;

  constructor(
    readonly bus: EventBus,
    opts: StoreOptions = {},
  ) {
    this.server = opts.server ?? false;
    this.entrance = opts.entrance ?? true;
    this.offFocus = bus.subscribe('entity:focus', (f) => this.focus.set(f));
  }

  apply(ctx: RemoteContext<CareerContentBundle>): void {
    this.content.set(ctx.content);
    this.mounted.set(ctx.view);
    this.path.set(ctx.route.path);
    this.subPath.set(ctx.route.subPath);
    this.query.set(new URLSearchParams(ctx.route.query));
  }

  isFocused(a: Achievement): boolean {
    const f = this.focus();
    if (!f) return false;
    return (
      (f.type === 'achievement' && f.id === a.id) ||
      (f.type === 'role' && f.id === a.role) ||
      (f.type === 'skill' && a.skills.includes(f.id))
    );
  }

  navigate(path: string, event?: Event): void {
    event?.preventDefault();
    this.bus.publish('nav:request', { path });
  }

  /** Set or clear the role filter. */
  setRole(value: string | null): void {
    this.writeQuery((q) => (value ? q.set('role', value) : q.delete('role')));
  }

  /** Remove every technology and role filter. */
  clearFilters(): void {
    this.writeQuery((q) => {
      q.delete('tech');
      q.delete('role');
    });
  }

  /** Replace the technology selection (the picker's `bf-change`); an empty list removes `tech` and keeps `role`. */
  setTechs(ids: string[]): void {
    this.writeQuery((q) => (ids.length ? q.set('tech', ids.join(',')) : q.delete('tech')));
  }

  /**
   * Update the query locally and reflect it in the URL (replace, no re-route). Commas stay literal, so a
   * selection reads `?tech=vue,angular` rather than `?tech=vue%2Cangular`.
   */
  private writeQuery(change: (q: URLSearchParams) => void): void {
    const next = new URLSearchParams(this.query());
    change(next);
    this.query.set(next);
    const qs = next.toString().replace(/%2C/gi, ',');
    this.bus.publish('nav:request', { path: `${this.path()}${qs ? `?${qs}` : ''}`, replace: true });
  }

  scrollBehavior(): ScrollBehavior {
    return prefersReducedMotion() ? 'auto' : 'smooth';
  }

  dispose(): void {
    this.offFocus?.();
    this.offFocus = null;
  }
}

/** A bus for server rendering, where nothing listens and nothing is published. */
const silentBus: EventBus = { publish: () => false, subscribe: () => () => undefined };

/** The store the server-render entry uses: fixed content and route, no bus, plain links. */
export function createServerStore(
  content: CareerContentBundle,
  view: 'summary' | 'page',
  route: RemoteRoute,
): AchievementsStore {
  const store = new AchievementsStore(silentBus, { server: true });
  store.apply({
    content,
    route,
    view,
    bus: silentBus,
    theme: 'light',
    meta: { name: 'achievements', version: 'ssr', framework: 'angular' },
  });
  return store;
}

export const STORE = new InjectionToken<AchievementsStore>('AchievementsStore');
