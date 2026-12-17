import { html, nothing } from 'lit';
import { property, query, state } from 'lit/decorators.js';
import { live } from 'lit/directives/live.js';
import { BfElement } from '../base';
import type { ChipToggleDetail } from './chip';

/** One option the picker offers. */
export interface ChipPickerOption {
  value: string;
  label: string;
  /** Shown after the label, e.g. how many items the option matches. */
  count?: number;
  /** The id of the group (see `groups`) the option is listed under in the "More" panel. */
  group?: string;
}

/** A heading in the "More" panel, in display order. */
export interface ChipPickerGroup {
  id: string;
  label: string;
}

export interface ChipPickerChangeDetail {
  /** The selected values, in the order they were selected. */
  selected: string[];
}

const LABEL = 'font-mono text-xs uppercase tracking-widest text-ink-muted';
const LINK =
  'inline-flex cursor-pointer items-center rounded-pill px-3 py-1 text-sm font-semibold text-accent underline-offset-4 hover:underline';

/**
 * @tagname bf-chip-picker
 * Multi-select chip filter. The options named in `inline` show as toggle chips; a "More" button opens a panel
 * listing every option under its group, with a search box. Selected options show in a "Selected" line with a remove
 * button each and Clear. The picker updates its own `selected` when the visitor acts and fires `bf-change`; setting
 * `selected` from the host fires nothing.
 * @fires bf-change - CustomEvent<ChipPickerChangeDetail> when the visitor changes the selection
 * @csspart picker - the picker's outer element
 */
export class BfChipPicker extends BfElement {
  /** Every option, in the panel's display order. */
  @property({ attribute: false }) options: ChipPickerOption[] = [];
  /** Values shown as inline chips, in order. Unset: every option is inline and there's no "More" button. */
  @property({ attribute: false }) inline: string[] | undefined;
  /** The panel's group headings, in order. Options with no (known) group go under one unlabelled section. */
  @property({ attribute: false }) groups: ChipPickerGroup[] = [];
  /** The selected values, in selection order. */
  @property({ attribute: false }) selected: string[] = [];

  /** Visible name of the picker, shown before the inline chips. */
  @property() label = 'Filter';
  @property({ attribute: 'more-label' }) moreLabel = 'More';
  @property({ attribute: 'search-label' }) searchLabel = 'Search';
  @property({ attribute: 'selected-label' }) selectedLabel = 'Selected';
  @property({ attribute: 'clear-label' }) clearLabel = 'Clear';
  /** Read after each count by screen readers, e.g. "achievements". Omitted, the count reads as a bare number. */
  @property({ attribute: 'count-noun' }) countNoun: string | undefined;
  /** The singular of `count-noun`, read after a count of one, e.g. "achievement". Omitted, `count-noun` is used. */
  @property({ attribute: 'count-noun-one' }) countNounOne: string | undefined;
  @property({ attribute: 'empty-label' }) emptyLabel = 'No matches';

  @state() private panelOpen = false;
  @state() private search = '';

  @query('#more') private moreButton!: HTMLButtonElement | null;
  @query('#search') private searchInput!: HTMLInputElement | null;

  private emit(selected: string[]): void {
    this.selected = selected;
    this.dispatchEvent(
      new CustomEvent<ChipPickerChangeDetail>('bf-change', {
        detail: { selected },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private onToggle = (e: CustomEvent<ChipToggleDetail>) => {
    // The picker reports one bf-change; its inner chips' events stay inside.
    e.stopPropagation();
    const value = e.detail.value;
    if (value === undefined) return;
    const has = this.selected.includes(value);
    if (e.detail.selected === has) return;
    this.emit(has ? this.selected.filter((v) => v !== value) : [...this.selected, value]);
  };

  /**
   * Remove one selected value, then keep keyboard focus in the picker, since the button that had it is gone:
   * the next remove button, else Clear; if nothing is left selected, the first inline chip, else More.
   */
  private async removeValue(value: string): Promise<void> {
    const index = this.selected.indexOf(value);
    this.emit(this.selected.filter((v) => v !== value));
    await this.updateComplete;
    const removeButtons = [...this.renderRoot.querySelectorAll<HTMLButtonElement>('[data-value] > button')];
    (
      removeButtons[index] ??
      this.renderRoot.querySelector<HTMLButtonElement>('#clear') ??
      this.firstControl()
    )?.focus();
  }

  private async clear(): Promise<void> {
    if (!this.selected.length) return;
    this.emit([]);
    await this.updateComplete;
    this.firstControl()?.focus();
  }

  /** The first inline chip's button, else the More button. */
  private firstControl(): HTMLElement | null {
    const chip = this.renderRoot.querySelector('bf-chip');
    return chip?.shadowRoot?.querySelector('button') ?? this.moreButton;
  }

  private async openPanel(): Promise<void> {
    this.panelOpen = true;
    await this.updateComplete;
    this.searchInput?.focus();
  }

  private async closePanel(): Promise<void> {
    if (!this.panelOpen) return;
    this.panelOpen = false;
    this.search = '';
    await this.updateComplete;
    this.moreButton?.focus();
  }

  private onKeydown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && this.panelOpen) {
      e.preventDefault();
      void this.closePanel();
    }
  };

  private inlineOptions(): ChipPickerOption[] {
    if (!this.inline) return this.options;
    const byValue = new Map(this.options.map((o) => [o.value, o]));
    return this.inline.flatMap((v) => byValue.get(v) ?? []);
  }

  /** The panel's sections: known groups in order, then options with no known group; empty ones dropped. */
  private sections(): { group: ChipPickerGroup | null; options: ChipPickerOption[] }[] {
    const q = this.search.trim().toLowerCase();
    const shown = q ? this.options.filter((o) => o.label.toLowerCase().includes(q)) : this.options;
    const known = new Set(this.groups.map((g) => g.id));
    return [
      ...this.groups.map((group) => ({ group, options: shown.filter((o) => o.group === group.id) })),
      { group: null, options: shown.filter((o) => !o.group || !known.has(o.group)) },
    ].filter((s) => s.options.length > 0);
  }

  /**
   * An option chip. With a count, screen readers get one hidden name ("Vue, 6 achievements") and the visible
   * "Vue 6" is hidden from them: split hidden spans would be read with extra breaks between them.
   */
  private chip(o: ChipPickerOption) {
    const selected = live(this.selected.includes(o.value));
    if (o.count === undefined)
      return html`<bf-chip interactive .value=${o.value} .selected=${selected}>${o.label}</bf-chip>`;
    const noun = o.count === 1 && this.countNounOne ? this.countNounOne : this.countNoun;
    const name = `${o.label}, ${o.count}${noun ? ` ${noun}` : ''}`;
    return html`<bf-chip interactive .value=${o.value} .selected=${selected}
      ><span class="sr-only">${name}</span><span aria-hidden="true">${o.label} <span class="font-normal opacity-80">${o.count}</span></span></bf-chip
    >`;
  }

  override render() {
    const inline = this.inlineOptions();
    const moreCount = this.inline ? this.options.length - inline.length : 0;
    const labels = new Map(this.options.map((o) => [o.value, o.label]));
    return html`<div part="picker" role="group" aria-label=${this.label} class="space-y-4" @keydown=${this.onKeydown} @bf-toggle=${this.onToggle}>
      <div class="flex flex-wrap items-center gap-2">
        <span class="mr-1 ${LABEL}" aria-hidden="true">${this.label}</span>
        ${inline.map((o) => this.chip(o))}
        ${
          this.inline && moreCount > 0
            ? html`<button
              id="more"
              type="button"
              class=${LINK}
              aria-controls=${this.panelOpen ? 'panel' : nothing}
              aria-expanded=${this.panelOpen ? 'true' : 'false'}
              @click=${() => (this.panelOpen ? this.closePanel() : this.openPanel())}
            >
              ${this.moreLabel}
            </button>`
            : nothing
        }
      </div>
      ${this.panelOpen ? this.renderPanel() : nothing}
      ${
        this.selected.length
          ? html`<div class="flex flex-wrap items-center gap-2" part="selected">
            <span class="mr-1 ${LABEL}">${this.selectedLabel}</span>
            ${this.selected.map((v) => {
              const label = labels.get(v) ?? v;
              return html`<span data-value=${v} class="inline-flex items-center gap-1 rounded-pill bg-accent py-1 pr-1 pl-3 text-sm font-medium text-accent-ink"
                >${label}<button
                  type="button"
                  class="inline-flex size-5 cursor-pointer items-center justify-center rounded-pill hover:bg-accent-ink/20"
                  aria-label="Remove ${label}"
                  @click=${() => void this.removeValue(v)}
                >
                  <span aria-hidden="true">×</span>
                </button></span
              >`;
            })}
            <button id="clear" type="button" class="ml-1 cursor-pointer text-sm font-semibold text-accent underline" @click=${() => void this.clear()}>
              ${this.clearLabel}
            </button>
          </div>`
          : nothing
      }
    </div>`;
  }

  private renderPanel() {
    const sections = this.sections();
    return html`<div id="panel" class="space-y-4 rounded-lg bg-surface-raised p-4 shadow-md ring-1 ring-border">
      <div>
        <label for="search" class="mb-1 block text-sm font-medium text-ink">${this.searchLabel}</label>
        <input
          id="search"
          type="search"
          autocomplete="off"
          class="w-full max-w-sm rounded-md bg-surface px-3 py-2 text-ink ring-1 ring-border focus:ring-2 focus:ring-accent focus:outline-none"
          .value=${live(this.search)}
          @input=${(e: Event) => (this.search = (e.target as HTMLInputElement).value)}
        />
      </div>
      ${
        sections.length
          ? sections.map(
              ({
                group,
                options,
              }) => html`<section aria-labelledby=${group ? `group-${group.id}` : nothing} data-group=${group?.id ?? ''}>
              ${group ? html`<h3 id="group-${group.id}" class="mb-2 ${LABEL}">${group.label}</h3>` : nothing}
              <div class="flex flex-wrap gap-2">${options.map((o) => this.chip(o))}</div>
            </section>`,
            )
          : html`<p id="empty" class="text-sm text-ink-muted" role="status">${this.emptyLabel}</p>`
      }
    </div>`;
  }
}
